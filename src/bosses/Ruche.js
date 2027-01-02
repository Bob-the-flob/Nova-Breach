// src/bosses/Ruche.js
import Boss from './Boss.js';
import { state, GameState, triggerShake } from '../state.js';
import { sound } from '../audio.js';
import Bullet from '../entities/Bullet.js';
import Invader from '../entities/Invader.js';
import PowerUp from '../entities/PowerUp.js';
import Shockwave from '../fx/Shockwave.js';
import { applyEliteBuff, rollElite } from '../elite.js';
import { isShieldProtected, releaseSapeurShield } from '../sapeur.js';
import { addScore, applyPlayerLaserDamage, createParticles, updateHearts, updateHud } from '../main.js';

// --- Tuning constants (starting values) ---
// The 6 orbiting cells are the whole fight (x3 HP). The queen is not a damage
// target: when the last cell falls she flees, and the fight ends.
export const RUCHE_MAX_HP = 1500;
export const RUCHE_QUEEN_MAX_HP = 320;
export const RUCHE_CELL_HP = { couvain: 210, aiguillon: 255, miel: 285 };
export const RUCHE_ORBIT_R = 150;
export const RUCHE_CELL_R = 34;
export const RUCHE_QUEEN_R = 48;
export const RUCHE_INTRO_FRAMES = 150;
// Aiguillon volleys 1.5× as often as the original 150-frame cycle.
export const RUCHE_STINGER_COOLDOWN = 100;
export const RUCHE_STINGER_TELEGRAPH = 35;
// Couvain hatch twice as often as the original 420-frame cycle.
// There is no lifetime brood budget — only the on-screen alive cap.
export const RUCHE_HATCH_COOLDOWN = 210;
export const RUCHE_HATCH_COUNT = 3;
// Miel shields three times as often as the original 900-frame cycle.
export const RUCHE_MIEL_COOLDOWN = 300;
export const RUCHE_MIEL_SHIELD_DURATION = 150;
export const RUCHE_ALIVE_CAP_P1 = 10;
export const RUCHE_ALIVE_CAP_P2 = 14;
export const RUCHE_ALIVE_CAP_ABS = 18;
export const RUCHE_ENEMY_BULLET_CAP = 220;
export const RUCHE_PHASE2_FAN_COOLDOWN = 300;
export const RUCHE_PHASE2_BATTERY_DELAY = 900;
export const RUCHE_PHASE2_SPAWN_COOLDOWN = 180; // 3 seconds at 60 simulation steps/s.
export const RUCHE_HEALER_INTERVAL = 200;
export const RUCHE_HEALER_AMOUNT = 4;
export const RUCHE_PHASE2_FAST_MULT = 0.75;
export const RUCHE_RAGE_ORBIT_SPEED = 0.02; // radians per simulation step (clockwise)
export const RUCHE_RAGE_ORBIT_TRANSITION_FRAMES = 48;
export const RUCHE_CELL_SCORE = 400;
export const RUCHE_DAMAGE_DISABLE = 999999;
// Upward launch when the queen abandons the hive. Accelerates each frame.
export const RUCHE_ESCAPE_SPEED = 1.6;
export const RUCHE_ESCAPE_ACCEL = 0.12;

const RUCHE_PHASE2_SPAWN_TYPES = ['healer', 'splitter', 'tracker'];

export const RUCHE_DRONE_TUNING = {
    mini_drone: { hp: 1, speedY: 2.1 },
    splitter: { hp: 8, speedY: 0.95 },
    healer: { hp: 10, speedY: 0.75 },
    battery: { hp: 14, speedY: 0.7 },
    // Trackers use their standard HP and dedicated movement speed.
    tracker: {}
};

export const RUCHE_ROLE_COLORS = {
    base: '#ffb300',
    couvain: '#76ff03',
    aiguillon: '#ff00aa',
    miel: '#ffff33'
};

const TAU = Math.PI * 2;
const RUCHE_RAGE_FRONT_ANGLE = Math.PI / 2; // initially faces down toward the player
const RUCHE_RAGE_ORBIT_OFFSETS = [0, TAU / 3, TAU * 2 / 3];

function angleDifference(to, from) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function makeCell(id, role, angle, unfoldIndex, timers) {
    const maxHp = RUCHE_CELL_HP[role];
    return {
        id,
        role,
        angle,
        hp: maxHp,
        maxHp,
        shieldTimer: 0,
        unfoldIndex,
        dormant: false,
        hatchTimer: timers.hatchTimer,
        stingerCooldown: timers.stingerCooldown,
        mielCooldown: timers.mielCooldown
    };
}

class Ruche extends Boss {
    constructor() {
        super(state.width / 2, Math.max(140, state.height * 0.28), RUCHE_MAX_HP, 0.6);
        this.type = 'ruche';
        this.tick = 0;
        this.introTimer = RUCHE_INTRO_FRAMES;
        this.cells = [
            // Opening staggers keep the original fraction of each role's cycle.
            makeCell('couvain-ll', 'couvain', Math.PI * 0.75, 3, { hatchTimer: 120, stingerCooldown: 0, mielCooldown: 0 }),
            makeCell('couvain-lr', 'couvain', Math.PI * 0.25, 4, { hatchTimer: RUCHE_HATCH_COOLDOWN, stingerCooldown: 0, mielCooldown: 0 }),
            makeCell('aiguillon-ul', 'aiguillon', -Math.PI * 0.75, 1, { hatchTimer: 0, stingerCooldown: 80, mielCooldown: 0 }),
            makeCell('aiguillon-ur', 'aiguillon', -Math.PI * 0.25, 2, { hatchTimer: 0, stingerCooldown: 130, mielCooldown: 0 }),
            makeCell('miel-top', 'miel', -Math.PI / 2, 0, { hatchTimer: 0, stingerCooldown: 0, mielCooldown: 100 }),
            makeCell('miel-bottom', 'miel', Math.PI / 2, 5, { hatchTimer: 0, stingerCooldown: 0, mielCooldown: 200 })
        ];
        this.queenHp = RUCHE_QUEEN_MAX_HP;
        this.queenMaxHp = RUCHE_QUEEN_MAX_HP;
        this.phase2Triggered = false;
        this.phase3Triggered = false;
        this.phase2Timer = 0;
        this.rageOrbitStarted = false;
        this.rageOrbitAngle = RUCHE_RAGE_FRONT_ANGLE;
        this.rageOrbitProgress = 0;
        this.fanCooldown = RUCHE_PHASE2_FAN_COOLDOWN;
        this.fanVolley = 0;
        this.batteryPorteuseSpawned = false;
        this.escaping = false;
        this.escaped = false;
        this.escapeVy = 0;
        this.cutsceneDetonated = false;
        // Queen HP is not part of the pool — she is never fought.
        this.hp = this.cells.reduce((total, cell) => total + cell.hp, 0);
        this.maxHp = this.hp;
    }

    scale() {
        return Math.min(1, Math.max(0.45, (state.width - 48) / 720));
    }

    orbitRadius() {
        return RUCHE_ORBIT_R * this.scale();
    }

    cellRadius() {
        return RUCHE_CELL_R * this.scale();
    }

    queenRadius() {
        return RUCHE_QUEEN_R * this.scale();
    }

    pulseScale() {
        return 1 + 0.02 * Math.sin(this.tick * 0.03);
    }

    cellPosition(cell) {
        const radius = this.orbitRadius();
        return {
            x: this.x + Math.cos(cell.angle) * radius,
            y: this.y + Math.sin(cell.angle) * radius
        };
    }

    livingCells() {
        return this.cells.filter((cell) => cell.hp > 0);
    }

    livingCellCount() {
        let count = 0;
        for (const cell of this.cells) if (cell.hp > 0) count++;
        return count;
    }

    getPhase() {
        const living = this.livingCellCount();
        // Phase 3 is "cells gone" — the queen flees, she is not fought.
        if (living === 0) return 3;
        if (living <= 3) return 2;
        return 1;
    }

    isQueenExposed() {
        // The queen is never a target. Empty cells mean she is fleeing, not exposed.
        return false;
    }

    getAliveCap() {
        const phase = this.getPhase();
        if (phase === 3) return 0;
        if (phase === 2) return RUCHE_ALIVE_CAP_P2;
        return RUCHE_ALIVE_CAP_P1;
    }

    recomputeHp() {
        let total = 0;
        for (const cell of this.cells) total += Math.max(0, cell.hp);
        this.hp = total;
        return this.hp;
    }

    damageCell(cell, amount) {
        if (!cell || cell.hp <= 0 || this.defeated) return false;
        cell.hp = Math.max(0, cell.hp - amount);
        this.recomputeHp();
        return cell.hp === 0;
    }

    damageQueen(_amount) {
        // The queen is not fought. Destroying every cell makes her flee instead.
        return false;
    }

    startRageOrbit() {
        if (this.rageOrbitStarted) return;
        const cells = this.livingCells();
        if (cells.length === 0) return;
        this.rageOrbitStarted = true;
        this.rageOrbitAngle = RUCHE_RAGE_FRONT_ANGLE;
        this.rageOrbitProgress = 0;

        // Match the survivors to the nearest trio of slots without reversing their
        // order. This avoids crossings even when the survivors start clustered.
        cells.sort((a, b) => angleDifference(a.angle, this.rageOrbitAngle)
            - angleDifference(b.angle, this.rageOrbitAngle));
        let bestShift = 0;
        let bestCost = Infinity;
        for (let shift = 0; shift < RUCHE_RAGE_ORBIT_OFFSETS.length; shift++) {
            let cost = 0;
            for (let i = 0; i < cells.length; i++) {
                const offset = RUCHE_RAGE_ORBIT_OFFSETS[(shift + i) % RUCHE_RAGE_ORBIT_OFFSETS.length];
                const delta = angleDifference(this.rageOrbitAngle + offset, cells[i].angle);
                cost += delta * delta;
            }
            if (cost < bestCost) {
                bestCost = cost;
                bestShift = shift;
            }
        }
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            cell.rageOrbitOffset = RUCHE_RAGE_ORBIT_OFFSETS[(bestShift + i) % RUCHE_RAGE_ORBIT_OFFSETS.length];
            cell.rageOrbitStartAngle = cell.angle;
            cell.rageOrbitAngleChange = angleDifference(this.rageOrbitAngle + cell.rageOrbitOffset, cell.angle);
        }
    }

    updateRageOrbit() {
        if (!this.rageOrbitStarted || this.introTimer > 0 || this.escaping || this.getPhase() !== 2) return;
        if (this.rageOrbitProgress < RUCHE_RAGE_ORBIT_TRANSITION_FRAMES) {
            this.rageOrbitProgress++;
        } else {
            this.rageOrbitAngle += RUCHE_RAGE_ORBIT_SPEED;
        }
        const progress = this.rageOrbitProgress / RUCHE_RAGE_ORBIT_TRANSITION_FRAMES;
        const eased = progress * progress * (3 - 2 * progress);
        const rotation = this.rageOrbitAngle - RUCHE_RAGE_FRONT_ANGLE;
        for (const cell of this.livingCells()) {
            cell.angle = cell.rageOrbitStartAngle + cell.rageOrbitAngleChange * eased + rotation;
        }
    }

    updateMotion() {
        this.tick++;
        const margin = this.orbitRadius() + this.cellRadius() + 16;
        if (state.width <= margin * 2) {
            this.x = state.width / 2;
        } else {
            this.x += this.dir * this.speed;
            if (this.x < margin || this.x > state.width - margin) {
                this.dir *= -1;
                this.x = Math.max(margin, Math.min(state.width - margin, this.x));
            }
        }
        this.y = Math.max(140, state.height * 0.28) + Math.sin(this.tick * 0.013) * 12;
        this.updateRageOrbit();
    }

    spawnDrone(type, x, y, _consumeBudget = true, elite) {
        const tuning = RUCHE_DRONE_TUNING[type];
        if (!tuning) return null;
        const drone = new Invader(x, y, type, state.wave);
        if (tuning.hp !== undefined) {
            drone.maxHp = tuning.hp;
            drone.hp = tuning.hp;
        }
        if (tuning.speedY !== undefined) drone.speedY = tuning.speedY;

        // Ruche's ordinary summons can be elite. Mini drones are the exception:
        // they stay normal unless a splitter explicitly passes its elite flag.
        const shouldBeElite = elite === undefined
            ? type !== 'mini_drone' && rollElite(state.wave)
            : elite === true;
        if (shouldBeElite) applyEliteBuff(drone);

        drone.shootCooldown = RUCHE_DAMAGE_DISABLE;
        drone.baseX = Math.max(drone.radius + 6, Math.min(state.width - drone.radius - 6, x));
        drone.x = drone.baseX;
        drone.y = y;
        // Ruche-spawned enemies hunt the player like a tracker enemy.
        drone.homing = true;
        drone.angle = Math.atan2((state.player ? state.player.y : state.height) - y,
            (state.player ? state.player.x : state.width / 2) - x);
        if (type === 'healer') {
            drone.healCooldown = RUCHE_DAMAGE_DISABLE;
            drone.rucheHealTimer = RUCHE_HEALER_INTERVAL;
        }
        if (type === 'mini_drone') {
            drone.wobble = Math.random() * TAU;
        }
        state.invaders.push(drone);
        return drone;
    }

    canHiveSpawn(count = 1) {
        if (this.introTimer > 0 || this.escaping || this.defeated) return false;
        if (this.getPhase() === 3) return false;
        if (state.invaders.length + count > this.getAliveCap()) return false;
        if (state.invaders.length + count > RUCHE_ALIVE_CAP_ABS) return false;
        return true;
    }

    tryHatchFromCell(cell) {
        if (!cell || cell.role !== 'couvain' || cell.hp <= 0) return false;
        if (cell.dormant || this.introTimer > 0 || this.escaping || this.getPhase() === 3) return false;
        const count = RUCHE_HATCH_COUNT;
        if (state.invaders.length + count > this.getAliveCap()) return false;
        if (state.invaders.length + count > RUCHE_ALIVE_CAP_ABS) return false;
        const pos = this.cellPosition(cell);
        for (let i = 0; i < count; i++) {
            const offsetX = (i - (count - 1) / 2) * 18;
            this.spawnDrone('mini_drone', pos.x + offsetX, pos.y + 10, true, false);
        }
        createParticles(pos.x, pos.y, RUCHE_ROLE_COLORS.couvain, 8);
        sound.playAbility();
        return true;
    }

    fireStingerSpread(cell) {
        if (!state.player) return;
        if (state.enemyBullets.length >= RUCHE_ENEMY_BULLET_CAP) return;
        const pos = this.cellPosition(cell);
        const aim = Math.atan2(state.player.y - pos.y, state.player.x - pos.x);
        for (const offset of [-0.18, 0, 0.18]) {
            state.enemyBullets.push(new Bullet(pos.x, pos.y, aim + offset, RUCHE_ROLE_COLORS.aiguillon, true, false));
        }
        sound.playAbility();
    }

    throwMielShield(cell) {
        const living = this.livingCells();
        if (living.length === 0) return false;
        const unshielded = living.filter((target) => target.shieldTimer <= 0);
        const pool = unshielded.length > 0 ? unshielded : living;
        const target = pool[Math.floor(Math.random() * pool.length)];
        target.shieldTimer = RUCHE_MIEL_SHIELD_DURATION;
        const pos = this.cellPosition(target);
        createParticles(pos.x, pos.y, '#00f0ff', 12);
        sound.playAbility();
        return true;
    }

    fireQueenFan() {
        if (state.enemyBullets.length >= RUCHE_ENEMY_BULLET_CAP) return;
        const gapA = this.fanVolley % 9;
        const gapB = (this.fanVolley + 4) % 9;
        for (let i = 0; i < 9; i++) {
            if (i === gapA || i === gapB) continue;
            const angle = Math.PI / 6 + (i * (Math.PI * 2 / 3)) / 8;
            state.enemyBullets.push(new Bullet(this.x, this.y, angle, RUCHE_ROLE_COLORS.base, true, false));
        }
        this.fanVolley++;
        sound.playAbility();
    }

    updateCells() {
        const phase = this.getPhase();
        const fastMult = phase === 2 ? RUCHE_PHASE2_FAST_MULT : 1;
        for (const cell of this.cells) {
            if (cell.hp <= 0) continue;
            if (cell.shieldTimer > 0) cell.shieldTimer--;
            if (this.introTimer > 0) continue;
            if (phase === 3) continue;

            if (cell.role === 'couvain') {
                if (cell.dormant) continue;
                cell.hatchTimer--;
                if (cell.hatchTimer <= 0) {
                    const hatched = this.tryHatchFromCell(cell);
                    // Alive-cap misses retry soon; there is no lifetime brood cap to park on.
                    cell.hatchTimer = hatched
                        ? Math.round(RUCHE_HATCH_COOLDOWN * fastMult)
                        : 30;
                }
            } else if (cell.role === 'aiguillon') {
                cell.stingerCooldown--;
                if (cell.stingerCooldown <= 0) {
                    this.fireStingerSpread(cell);
                    cell.stingerCooldown = Math.round(RUCHE_STINGER_COOLDOWN * fastMult);
                }
            } else if (cell.role === 'miel') {
                cell.mielCooldown--;
                if (cell.mielCooldown <= 0) {
                    this.throwMielShield(cell);
                    cell.mielCooldown = Math.round(RUCHE_MIEL_COOLDOWN * fastMult);
                }
            }
        }
    }

    updateQueenAttacks() {
        if (this.introTimer > 0 || this.escaping || this.defeated) return;
        // The queen's fan and summons run only in phase 2; she is never fought.
        if (this.getPhase() !== 2) return;
        this.fanCooldown--;
        if (this.fanCooldown <= 0) {
            this.fireQueenFan();
            this.fanCooldown = RUCHE_PHASE2_FAN_COOLDOWN;
        }
        // A full hive skips this slot without shifting later summons.
        if (this.phase2Timer > 0 && this.phase2Timer % RUCHE_PHASE2_SPAWN_COOLDOWN === 0
            && this.canHiveSpawn(1)) {
            const type = RUCHE_PHASE2_SPAWN_TYPES[Math.floor(Math.random() * RUCHE_PHASE2_SPAWN_TYPES.length)];
            this.spawnDrone(type, this.x, this.y + 20, true);
            createParticles(this.x, this.y + 20, RUCHE_ROLE_COLORS.base, 8);
            sound.playAbility();
        }
    }

    updateHealerDrones() {
        if (this.introTimer > 0) return;
        if (this.getPhase() === 3) return;
        for (const drone of state.invaders) {
            if (drone.type !== 'healer') continue;
            if (drone.rucheHealTimer === undefined) drone.rucheHealTimer = RUCHE_HEALER_INTERVAL;
            drone.rucheHealTimer--;
            if (drone.rucheHealTimer > 0) continue;
            drone.rucheHealTimer = RUCHE_HEALER_INTERVAL;
            const living = this.livingCells();
            if (living.length === 0) continue;
            let mostDamaged = null;
            let lowestRatio = 1;
            for (const cell of living) {
                const ratio = cell.hp / cell.maxHp;
                if (ratio < lowestRatio) {
                    lowestRatio = ratio;
                    mostDamaged = cell;
                }
            }
            if (mostDamaged && mostDamaged.hp < mostDamaged.maxHp) {
                mostDamaged.hp = Math.min(mostDamaged.maxHp, mostDamaged.hp + RUCHE_HEALER_AMOUNT);
                this.recomputeHp();
                const pos = this.cellPosition(mostDamaged);
                createParticles(pos.x, pos.y, RUCHE_ROLE_COLORS.miel, 10);
                createParticles(drone.x, drone.y, RUCHE_ROLE_COLORS.miel, 6);
                sound.playAbility();
                updateHud();
            }
        }
    }
}

function showRucheBanner(text, duration = 2100) {
    const banner = document.getElementById('wave-banner');
    if (banner) {
        banner.textContent = text;
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), duration);
    }
}

export function handleRucheCellDeath(boss, cell) {
    const pos = boss.cellPosition(cell);
    const color = RUCHE_ROLE_COLORS[cell.role] || RUCHE_ROLE_COLORS.base;
    sound.playExplosion(false);
    triggerShake(8);
    createParticles(pos.x, pos.y, color, 26);
    createParticles(pos.x, pos.y, '#ffffff', 10);
    state.shockwaves.push(new Shockwave(pos.x, pos.y, 120, color));
    addScore(RUCHE_CELL_SCORE);
    if (cell.role === 'miel') {
        state.powerups.push(new PowerUp(pos.x, pos.y, 'battery'));
    }
    updateHearts();
    updateHud();
}

function spawnPhase2ScriptedWave(boss) {
    const couvainAlive = boss.cells.filter((cell) => cell.role === 'couvain' && cell.hp > 0);
    const origins = couvainAlive.length > 0
        ? couvainAlive.map((cell) => boss.cellPosition(cell))
        : [{ x: boss.x, y: boss.y }];
    let originIndex = 0;
    const nextOrigin = () => {
        const origin = origins[originIndex % origins.length];
        originIndex++;
        return origin;
    };
    const trySpawn = (type) => {
        if (!boss.canHiveSpawn(1)) return false;
        if (type === 'healer' && state.invaders.some((inv) => inv.type === 'healer')) return false;
        const origin = nextOrigin();
        boss.spawnDrone(type, origin.x, origin.y + 12, true);
        return true;
    };
    trySpawn('splitter');
    trySpawn('healer');
    for (let i = 0; i < 3; i++) trySpawn('mini_drone');
}

function checkRuchePhaseTransitions(boss) {
    const living = boss.livingCellCount();
    if (!boss.phase2Triggered && living <= 3 && living > 0) {
        boss.phase2Triggered = true;
        boss.phase2Timer = 0;
        boss.startRageOrbit();
        boss.fanCooldown = 120;
        boss.batteryPorteuseSpawned = false;
        state.enemyBullets = [];
        triggerShake(12);
        sound.playAbility();
        showRucheBanner("FUREUR DE L'ESSAIM");
        spawnPhase2ScriptedWave(boss);
    }
    if (!boss.phase3Triggered && living === 0) {
        boss.phase3Triggered = true;
        startRucheVictoryCutscene();
    }
}

export function startRucheFight() {
    state.bossActive = true;
    state.boss = new Ruche();
    state.current = GameState.BOSS_FIGHT;
    state.invaders = [];
    state.enemyBullets = [];
    state.bullets = [];
    state.powerups = [];
    state.warnings = [];
    state.trackerQueue = [];
    updateHearts();
    updateHud();
    showRucheBanner('LA RUCHE');
}

function killRucheDroneAt(index, awardScore = true) {
    const inv = state.invaders[index];
    if (!inv) return;
    sound.playExplosion(inv.type === 'battery');
    createParticles(inv.x, inv.y, inv.color, 22);
    if (awardScore) {
        addScore(inv.points);
        state.kills++;
    }
    if (inv.type === 'splitter' && state.boss && state.boss.getPhase() !== 3) {
        if (state.invaders.length - 1 + 2 <= RUCHE_ALIVE_CAP_ABS
            && state.invaders.length - 1 + 2 <= Math.max(state.boss.getAliveCap(), 2)) {
            const boss = state.boss;
            boss.spawnDrone('mini_drone', inv.x - 16, inv.y, false, inv.elite === true);
            boss.spawnDrone('mini_drone', inv.x + 16, inv.y, false, inv.elite === true);
            const spawned = state.invaders.slice(-2);
            if (spawned[0]) spawned[0].wobble = 0;
            if (spawned[1]) spawned[1].wobble = Math.PI;
        }
    }
    if (inv.type === 'battery') {
        state.powerups.push(new PowerUp(inv.x, inv.y, 'battery'));
    } else if (Math.random() < 0.18) {
        state.powerups.push(new PowerUp(inv.x, inv.y));
    }
    releaseSapeurShield(inv);
    state.invaders.splice(index, 1);
}

export function updateRucheFight() {
    const boss = state.boss;
    if (!boss || boss.type !== 'ruche') return;

    if (state.player) {
        state.player.update();
        if (applyPlayerLaserDamage() || state.current !== GameState.BOSS_FIGHT) return;
    }

    boss.updateMotion();
    if (boss.introTimer > 0) boss.introTimer--;
    if (boss.phase2Triggered && !boss.phase3Triggered) {
        boss.phase2Timer++;
        if (!boss.batteryPorteuseSpawned && boss.phase2Timer >= RUCHE_PHASE2_BATTERY_DELAY) {
            boss.batteryPorteuseSpawned = true;
            if (boss.canHiveSpawn(1)) {
                boss.spawnDrone('battery', boss.x, boss.y + 20, true);
                sound.playAbility();
            }
        }
    }

    checkRuchePhaseTransitions(boss);
    if (boss.defeated || state.current !== GameState.BOSS_FIGHT) return;

    boss.updateCells();
    boss.updateQueenAttacks();
    boss.updateHealerDrones();

    if (boss.defeated || boss.livingCellCount() === 0) {
        startRucheVictoryCutscene();
        return;
    }

    if (state.player) {
        const cellR = boss.cellRadius();
        for (const cell of boss.livingCells()) {
            const pos = boss.cellPosition(cell);
            if (Math.hypot(state.player.x - pos.x, state.player.y - pos.y) <= cellR + state.player.radius) {
                state.player.takeDamage();
                if (state.current === GameState.GAMEOVER) return;
                break;
            }
        }
        if (state.current === GameState.BOSS_FIGHT
            && Math.hypot(state.player.x - boss.x, state.player.y - boss.y) <= boss.queenRadius() + state.player.radius) {
            state.player.takeDamage();
            if (state.current === GameState.GAMEOVER) return;
        }
    }

    for (let i = state.bullets.length - 1; i >= 0; i--) {
        const bullet = state.bullets[i];
        bullet.update();
        if (bullet.life <= 0 || bullet.y < -20 || bullet.y > state.height + 20
            || bullet.x < -20 || bullet.x > state.width + 20) {
            state.bullets.splice(i, 1);
            continue;
        }

        let bulletRemoved = false;
        for (let ebIdx = state.enemyBullets.length - 1; ebIdx >= 0; ebIdx--) {
            const eb = state.enemyBullets[ebIdx];
            if (Math.hypot(bullet.x - eb.x, bullet.y - eb.y) < bullet.radius + eb.radius + 4) {
                sound.playBulletIntercept();
                createParticles((bullet.x + eb.x) / 2, (bullet.y + eb.y) / 2, '#ffffff', 8);
                createParticles(eb.x, eb.y, eb.color || '#ff0055', 6);
                state.enemyBullets.splice(ebIdx, 1);
                if (bullet.pierce <= 0) {
                    state.bullets.splice(i, 1);
                    bulletRemoved = true;
                } else {
                    bullet.pierce--;
                }
                break;
            }
        }
        if (bulletRemoved) continue;

        for (let pIdx = state.powerups.length - 1; pIdx >= 0; pIdx--) {
            const p = state.powerups[pIdx];
            if (p.type === 'battery') continue;
            if (Math.hypot(bullet.x - p.x, bullet.y - p.y) < bullet.radius + p.radius) {
                sound.playPowerup();
                createParticles(p.x, p.y, p.color, 20);
                if (p.type === 'triple') {
                    state.player.tripleShotTimer = 480;
                } else if (p.type === 'rapid') {
                    state.player.rapidFireTimer = 420;
                } else if (p.type === 'shield') {
                    state.player.shieldTimer = 550;
                }
                state.powerups.splice(pIdx, 1);
                state.bullets.splice(i, 1);
                bulletRemoved = true;
                break;
            }
        }
        if (bulletRemoved) continue;

        let hitDrone = false;
        for (let j = state.invaders.length - 1; j >= 0; j--) {
            const inv = state.invaders[j];
            if (Math.hypot(bullet.x - inv.x, bullet.y - inv.y) >= bullet.radius + inv.radius) continue;
            if (isShieldProtected(inv)) {
                state.bullets.splice(i, 1);
                createParticles(bullet.x, bullet.y, '#00f0ff', 6);
                sound.playBulletIntercept();
                bulletRemoved = true;
                break;
            }
            inv.hp -= bullet.damage;
            createParticles(bullet.x, bullet.y, inv.color, 5);
            if (bullet.pierce <= 0) {
                state.bullets.splice(i, 1);
                bulletRemoved = true;
            } else {
                bullet.pierce--;
            }
            if (inv.hp <= 0) {
                killRucheDroneAt(j, true);
            }
            hitDrone = true;
            break;
        }
        if (bulletRemoved || hitDrone) {
            if (hitDrone && !bulletRemoved) {
                continue;
            }
            if (bulletRemoved) continue;
        }

        let hitCell = false;
        const cellR = boss.cellRadius();
        for (const cell of boss.livingCells()) {
            const pos = boss.cellPosition(cell);
            if (Math.hypot(bullet.x - pos.x, bullet.y - pos.y) > bullet.radius + cellR) continue;
            hitCell = true;
            if (boss.introTimer > 0 || cell.shieldTimer > 0) {
                createParticles(bullet.x, bullet.y, cell.shieldTimer > 0 ? '#00f0ff' : RUCHE_ROLE_COLORS.base, 6);
                sound.playBulletIntercept();
                state.bullets.splice(i, 1);
                bulletRemoved = true;
                break;
            }
            const died = boss.damageCell(cell, bullet.damage);
            createParticles(bullet.x, bullet.y, RUCHE_ROLE_COLORS[cell.role] || '#ffb300', 6);
            state.bullets.splice(i, 1);
            bulletRemoved = true;
            updateHearts();
            updateHud();
            if (died) {
                handleRucheCellDeath(boss, cell);
                checkRuchePhaseTransitions(boss);
                if (boss.defeated || state.current !== GameState.BOSS_FIGHT) return;
            }
            break;
        }
        if (bulletRemoved || hitCell) continue;

        const queenR = boss.queenRadius();
        if (Math.hypot(bullet.x - boss.x, bullet.y - boss.y) <= bullet.radius + queenR) {
            // The queen is never a target. Shots splash off her hull.
            createParticles(bullet.x, bullet.y, '#ffb300', 6);
            sound.playBulletIntercept();
            state.bullets.splice(i, 1);
        }
    }

    if (state.player) {
        for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
            const eb = state.enemyBullets[i];
            eb.update();
            if (eb.life <= 0 || eb.y > state.height + 30 || eb.y < -30 || eb.x < -30 || eb.x > state.width + 30) {
                state.enemyBullets.splice(i, 1);
                continue;
            }
            if (Math.hypot(eb.x - state.player.x, eb.y - state.player.y) < eb.radius + state.player.radius) {
                if (eb.isEmp) {
                    state.player.empTimer = 180;
                    createParticles(state.player.x, state.player.y, '#ff00aa', 15);
                    updateHud();
                }
                state.enemyBullets.splice(i, 1);
                state.player.takeDamage();
                if (state.current === GameState.GAMEOVER) return;
            }
        }
    } else {
        for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
            const eb = state.enemyBullets[i];
            eb.update();
            if (eb.life <= 0 || eb.y > state.height + 30 || eb.y < -30 || eb.x < -30 || eb.x > state.width + 30) {
                state.enemyBullets.splice(i, 1);
            }
        }
    }

    for (let i = state.invaders.length - 1; i >= 0; i--) {
        const inv = state.invaders[i];
        inv.update();
        if (state.height > 100 && inv.y > state.height + inv.radius + 10 && inv.y > 0) {
            createParticles(inv.x, state.height - 12, inv.color, 10);
            releaseSapeurShield(inv);
            state.invaders.splice(i, 1);
            continue;
        }
        if (state.player && Math.hypot(inv.x - state.player.x, inv.y - state.player.y) < inv.radius + state.player.radius) {
            state.player.takeDamage();
            createParticles(inv.x, inv.y, inv.color, 20);
            releaseSapeurShield(inv);
            state.invaders.splice(i, 1);
            if (state.current === GameState.GAMEOVER) return;
            continue;
        }
    }

    for (let i = state.powerups.length - 1; i >= 0; i--) {
        const p = state.powerups[i];
        p.update();
        if (p.type === 'battery' && state.player) {
            if (Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.radius + state.player.radius) {
                sound.playPowerup();
                createParticles(p.x, p.y, '#b042ff', 22);
                state.player.novaCharge = Math.min(100, state.player.novaCharge + 33.34);
                updateHud();
                state.powerups.splice(i, 1);
                continue;
            }
        }
        if (p.life <= 0 || p.y > state.height + 30) state.powerups.splice(i, 1);
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
        const particle = state.particles[i];
        particle.update();
        if (particle.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
        const shockwave = state.shockwaves[i];
        shockwave.update();
        if (shockwave.finished) state.shockwaves.splice(i, 1);
    }
}

export function startRucheVictoryCutscene() {
    const boss = state.boss;
    if (!boss || boss.type !== 'ruche') return;
    if (boss.defeated && state.current === GameState.BOSS_CUTSCENE) return;

    boss.hp = 0;
    // She leaves at full health. The fight is over because the cells are gone.
    boss.queenHp = boss.queenMaxHp || RUCHE_QUEEN_MAX_HP;
    boss.escaping = true;
    boss.escaped = false;
    boss.escapeVy = RUCHE_ESCAPE_SPEED;
    boss.defeated = true;
    boss.stopped = true;
    boss.cutsceneDetonated = false;
    boss.phase3Triggered = true;
    state.current = GameState.BOSS_CUTSCENE;
    state.victoryCutsceneTimer = 0;
    state.victoryBossType = boss.type;
    state.enemyBullets = [];
    state.bullets = [];
    state.powerups = [];
    updateHud();

    sound.playAbility();
    triggerShake(8);
    createParticles(boss.x, boss.y + 18, RUCHE_ROLE_COLORS.base, 16);
    showRucheBanner("LA REINE S'ÉCHAPPE", 2400);
}

export function updateRucheVictoryCutscene() {
    const boss = state.boss;
    if (!boss) return true;

    state.victoryCutsceneTimer++;
    if (state.player) {
        state.player.fireTimer = 0;
        state.player.invulnerableTimer = 10;
        state.player.update();
        state.bullets = [];
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
        const particle = state.particles[i];
        particle.update();
        if (particle.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
        const shockwave = state.shockwaves[i];
        shockwave.update();
        if (shockwave.finished) state.shockwaves.splice(i, 1);
    }

    if (!boss.escaped) {
        boss.escapeVy = (boss.escapeVy || RUCHE_ESCAPE_SPEED) + RUCHE_ESCAPE_ACCEL;
        boss.y -= boss.escapeVy;
        if (state.victoryCutsceneTimer % 2 === 0) {
            const trailY = boss.y + boss.queenRadius() * 0.9;
            createParticles(boss.x, trailY, RUCHE_ROLE_COLORS.base, 3);
            createParticles(boss.x, trailY + 8, '#ffffff', 1);
        }
        if (boss.y + boss.queenRadius() < -24) {
            boss.escaped = true;
            sound.playNova();
            triggerShake(6);
        }
    }

    if (state.victoryCutsceneTimer % 6 === 0 && state.invaders.length > 0) {
        const inv = state.invaders.shift();
        if (inv) {
            sound.playExplosion(false);
            createParticles(inv.x, inv.y, inv.color, 16);
        }
    }

    if (boss.escaped && !boss.cutsceneDetonated && state.victoryCutsceneTimer >= 12) {
        while (state.invaders.length > 0) {
            const inv = state.invaders.shift();
            if (inv) createParticles(inv.x, inv.y, inv.color, 12);
        }
        boss.cutsceneDetonated = true;
        // Departure ripple at the top edge — she is gone, not destroyed.
        state.shockwaves.push(new Shockwave(
            boss.x,
            8,
            Math.max(180, Math.min(state.width, state.height) * 0.45),
            RUCHE_ROLE_COLORS.base
        ));
    }

    return boss.escaped
        && boss.cutsceneDetonated
        && state.victoryCutsceneTimer >= 70
        && state.shockwaves.length === 0;
}

function drawHexagon(ctx, x, y, radius, rotation = 0) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = rotation + (i * TAU) / 6;
        const px = x + Math.cos(angle) * radius;
        const py = y + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
}

export function drawRucheBoss() {
    const boss = state.boss;
    const ctx = state.ctx;
    if (!boss || boss.type !== 'ruche' || !state.bossActive || !ctx) return;

    const scale = boss.scale();
    const pulse = boss.pulseScale();
    const orbitR = boss.orbitRadius();
    const baseCellR = boss.cellRadius();
    const baseQueenR = boss.queenRadius();
    const phase = boss.getPhase();

    if (boss.escaped || boss.cutsceneDetonated) return;

    const fleeing = boss.escaping && !boss.escaped;
    const jitterX = boss.defeated && !fleeing ? (Math.random() - 0.5) * 10 : 0;
    const jitterY = boss.defeated && !fleeing ? (Math.random() - 0.5) * 10 : 0;

    for (const cell of boss.cells) {
        if (cell.hp <= 0) continue;
        const pos = boss.cellPosition(cell);
        let unfold = 1;
        if (boss.introTimer > 0) {
            const elapsed = RUCHE_INTRO_FRAMES - boss.introTimer - cell.unfoldIndex * 12;
            unfold = Math.max(0.05, Math.min(1, elapsed / 30));
        }
        const cellR = baseCellR * pulse * unfold;
        if (cellR <= 1) continue;
        const cx = pos.x + jitterX * 0.5;
        const cy = pos.y + jitterY * 0.5;
        const roleColor = RUCHE_ROLE_COLORS[cell.role] || RUCHE_ROLE_COLORS.base;

        ctx.save();
        ctx.strokeStyle = RUCHE_ROLE_COLORS.base;
        ctx.fillStyle = 'rgba(24, 14, 2, 0.92)';
        ctx.shadowColor = RUCHE_ROLE_COLORS.base;
        ctx.shadowBlur = 16;
        ctx.lineWidth = Math.max(2, 3 * scale);
        drawHexagon(ctx, cx, cy, cellR);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = roleColor;
        ctx.shadowColor = roleColor;
        ctx.shadowBlur = 12;
        ctx.lineWidth = Math.max(1.5, 2 * scale);
        drawHexagon(ctx, cx, cy, cellR * 0.72, Math.PI / 6);
        ctx.stroke();

        if (cell.role === 'couvain') {
            const charge = 1 - Math.max(0, Math.min(1, cell.hatchTimer / RUCHE_HATCH_COOLDOWN));
            const eggCount = cell.dormant ? 0 : Math.min(3, 1 + Math.floor(charge * 3));
            const throb = 1 + Math.sin(boss.tick * 0.15) * 0.2;
            ctx.fillStyle = roleColor;
            ctx.shadowColor = roleColor;
            ctx.shadowBlur = 10;
            for (let e = 0; e < eggCount; e++) {
                const ex = cx + (e - (eggCount - 1) / 2) * cellR * 0.4;
                const ey = cy + Math.sin(boss.tick * 0.1 + e * 1.3) * 2;
                ctx.beginPath();
                ctx.arc(ex, ey, Math.max(2, cellR * 0.12 * throb), 0, TAU);
                ctx.fill();
            }
        } else if (cell.role === 'aiguillon') {
            const charging = cell.stingerCooldown <= RUCHE_STINGER_TELEGRAPH;
            const intensity = charging
                ? 1 - Math.max(0, cell.stingerCooldown) / RUCHE_STINGER_TELEGRAPH
                : 0.25;
            ctx.save();
            ctx.globalAlpha = 0.35 + intensity * 0.65;
            ctx.fillStyle = roleColor;
            ctx.strokeStyle = '#ffffff';
            ctx.shadowColor = roleColor;
            ctx.shadowBlur = 8 + intensity * 18;
            ctx.lineWidth = 1.5;
            const triR = cellR * 0.42;
            ctx.beginPath();
            ctx.moveTo(cx, cy - triR);
            ctx.lineTo(cx + triR * 0.9, cy + triR * 0.7);
            ctx.lineTo(cx - triR * 0.9, cy + triR * 0.7);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        } else if (cell.role === 'miel') {
            const fillRatio = 1 - Math.max(0, Math.min(1, cell.mielCooldown / RUCHE_MIEL_COOLDOWN));
            ctx.save();
            ctx.globalAlpha = 0.25 + fillRatio * 0.6;
            ctx.fillStyle = roleColor;
            ctx.shadowColor = roleColor;
            ctx.shadowBlur = 12;
            drawHexagon(ctx, cx, cy, cellR * 0.5 * (0.4 + fillRatio * 0.6), Math.PI / 6);
            ctx.fill();
            ctx.restore();
        }

        if (cell.hp < cell.maxHp * 0.5) {
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.shadowBlur = 0;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx - cellR * 0.5, cy - cellR * 0.3);
            ctx.lineTo(cx - cellR * 0.1, cy - cellR * 0.05);
            ctx.lineTo(cx - cellR * 0.25, cy + cellR * 0.35);
            ctx.moveTo(cx + cellR * 0.45, cy - cellR * 0.4);
            ctx.lineTo(cx + cellR * 0.15, cy + cellR * 0.05);
            ctx.lineTo(cx + cellR * 0.35, cy + cellR * 0.4);
            ctx.stroke();
            ctx.restore();
        }

        if (cell.shieldTimer > 0) {
            ctx.save();
            ctx.strokeStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 16;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cx, cy, cellR + 9, 0, TAU);
            ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }

    const qx = boss.x + jitterX;
    const qy = boss.y + jitterY;
    const queenR = baseQueenR * (fleeing ? 1.04 : pulse);
    const outerColor = fleeing ? '#ffe082' : RUCHE_ROLE_COLORS.base;

    if (fleeing) {
        const flame = queenR * 0.7 + (boss.escapeVy || 0) * 3;
        ctx.save();
        ctx.fillStyle = RUCHE_ROLE_COLORS.base;
        ctx.shadowColor = '#ffea00';
        ctx.shadowBlur = 18;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.moveTo(qx - queenR * 0.32, qy + queenR * 0.55);
        ctx.lineTo(qx + queenR * 0.32, qy + queenR * 0.55);
        ctx.lineTo(qx, qy + queenR * 0.55 + flame);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = outerColor;
    ctx.fillStyle = 'rgba(26, 10, 20, 0.94)';
    ctx.shadowColor = outerColor;
    ctx.shadowBlur = phase === 3 ? 28 : 20;
    ctx.lineWidth = Math.max(3, 4 * scale);
    drawHexagon(ctx, qx, qy, queenR);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 179, 0, 0.8)';
    ctx.shadowBlur = 8;
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    for (let s = -1; s <= 1; s++) {
        ctx.beginPath();
        ctx.moveTo(qx - queenR * 0.7, qy + s * queenR * 0.32);
        ctx.lineTo(qx + queenR * 0.7, qy + s * queenR * 0.32);
        ctx.stroke();
    }

    const corePulse = Math.sin(boss.tick * 0.12) * 2;
    const coreColor = fleeing ? '#ffe082' : RUCHE_ROLE_COLORS.base;
    ctx.fillStyle = fleeing ? 'rgba(255, 224, 130, 0.85)' : 'rgba(255, 179, 0, 0.55)';
    ctx.strokeStyle = coreColor;
    ctx.shadowColor = coreColor;
    ctx.shadowBlur = fleeing ? 22 : 14;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.arc(qx, qy, queenR * 0.34 + corePulse, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(qx, qy, queenR * 0.18 + corePulse / 2, 0, TAU);
    ctx.stroke();
    ctx.restore();
}
