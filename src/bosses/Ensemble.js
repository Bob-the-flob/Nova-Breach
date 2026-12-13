import Boss from './Boss.js';
import { state, GameState, triggerShake } from '../state.js';
import { sound } from '../audio.js';
import Bullet from '../entities/Bullet.js';
import Shockwave from '../fx/Shockwave.js';
import { applyPlayerLaserDamage, createParticles, updateHearts, updateHud } from '../main.js';

const INITIAL_ORBIT_ANGLE = Math.atan2(64, 128);

class CurvedBullet extends Bullet {
    constructor(x, y, angle, color, targetX, targetY, initialOffset) {
        super(x, y, angle + initialOffset, color, true);
        this.targetX = targetX;
        this.targetY = targetY;
        this.turnRate = 0.022;
    }

    update() {
        const dx = this.targetX - this.x;
        const dy = this.targetY - this.y;
        if (Math.hypot(dx, dy) > this.speed * 2) {
            const targetAngle = Math.atan2(dy, dx);
            const currentAngle = Math.atan2(this.vy, this.vx);
            const difference = Math.atan2(
                Math.sin(targetAngle - currentAngle),
                Math.cos(targetAngle - currentAngle)
            );
            const turn = Math.max(-this.turnRate, Math.min(this.turnRate, difference));
            const angle = currentAngle + turn;
            this.vx = Math.cos(angle) * this.speed;
            this.vy = Math.sin(angle) * this.speed;
        }
        super.update();
    }
}

class Ensemble extends Boss {
    constructor() {
        super(state.width / 2, Math.max(140, state.height * 0.28), 400, 1.5);
        this.type = 'ensemble';
        this.parts = [
            { id: 'violet', name: 'VIOLET', color: '#9d00ff', accent: '#ff007f', hp: 200, maxHp: 200, rage: false, cooldown: 115 },
            { id: 'rose', name: 'ROSE', color: '#ff007f', accent: '#9d00ff', hp: 200, maxHp: 200, rage: false, cooldown: 24 }
        ];
        this.orbitAngle = INITIAL_ORBIT_ANGLE;
        this.rageTicks = 0;
        this.rageTransition = 0;
        this.cutsceneFinished = false;
        this.tick = 0;
    }

    orbitRadius() {
        return Math.min(94, Math.max(46, (state.width - 96) * 0.22));
    }

    partPosition(part) {
        let angle = this.orbitAngle + (part.id === 'violet' ? Math.PI : 0);
        let radius = this.orbitRadius();
        let centerX = this.x;
        let centerY = this.y;
        if (part.rage) {
            const t = this.rageTicks;
            angle += 0.22 * Math.sin(t * 0.071) + 0.12 * Math.sin(t * 0.19);
            radius *= 1 + 0.11 * Math.sin(t * 0.053) + 0.045 * Math.sin(t * 0.15);
            centerX += 12 * Math.sin(t * 0.093) + 6 * Math.sin(t * 0.21);
            centerY += 9 * Math.sin(t * 0.071) + 5 * Math.sin(t * 0.17);
        }
        return {
            x: centerX + Math.cos(angle) * radius,
            y: centerY + Math.sin(angle) * radius,
            angle,
            orientation: angle - INITIAL_ORBIT_ANGLE
        };
    }

    targetAt(x, y) {
        for (const part of this.parts) {
            if (part.hp <= 0) continue;
            const pos = this.partPosition(part);
            const dx = x - pos.x;
            const dy = y - pos.y;
            const localX = Math.cos(pos.orientation) * dx + Math.sin(pos.orientation) * dy;
            const localY = -Math.sin(pos.orientation) * dx + Math.cos(pos.orientation) * dy;
            if (Math.abs(localX) / 42 + Math.abs(localY) / 42 <= 1) return part;
        }
        return null;
    }

    beamTargetAt(x, bottomY) {
        return this.parts.find((part) => {
            if (part.hp <= 0) return false;
            const pos = this.partPosition(part);
            return pos.y < bottomY && Math.abs(x - pos.x) <= 42;
        }) || null;
    }

    damagePart(part, amount) {
        if (!part || part.hp <= 0 || this.defeated) return;
        part.hp = Math.max(0, part.hp - amount);
        this.hp = this.parts.reduce((total, current) => total + current.hp, 0);

        if (part.hp === 0) {
            const survivor = this.parts.find((current) => current.hp > 0);
            if (survivor) {
                survivor.rage = true;
                this.rageTicks = 0;
                this.rageTransition = 48;
                state.enemyBullets = [];
                sound.playAbility();
                triggerShake(8);
                createParticles(this.x, this.y, survivor.color, 24);
                const banner = document.getElementById('wave-banner');
                if (banner) {
                    banner.textContent = `${survivor.name} EN RAGE`;
                    banner.classList.add('active');
                    setTimeout(() => banner.classList.remove('active'), 1500);
                }
            } else {
                this.defeated = true;
                const finalPosition = this.partPosition(part);
                this.victoryPart = {
                    x: finalPosition.x,
                    y: finalPosition.y,
                    color: part.color
                };
            }
        }
    }

    updateAttacks() {
        for (const part of this.parts) {
            if (part.hp <= 0) continue;
            part.cooldown--;
            if (part.cooldown > 0) continue;

            const origin = this.partPosition(part);
            const aim = Math.atan2(state.player.y - origin.y, state.player.x - origin.x);
            if (part.id === 'violet') {
                const minCount = part.rage ? 10 : 6;
                const maxCount = part.rage ? 20 : 10;
                const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
                const spread = part.rage ? 0.8 : 0.62;
                for (let i = 0; i < count; i++) {
                    const offset = count === 1 ? 0 : -spread + (2 * spread * i) / (count - 1);
                    state.enemyBullets.push(new Bullet(origin.x, origin.y, aim + offset, part.color, true));
                }
                part.cooldown = part.rage ? 88 : 115;
            } else if (part.rage) {
                for (const offset of [-0.42, 0, 0.42]) {
                    state.enemyBullets.push(new CurvedBullet(
                        origin.x,
                        origin.y,
                        aim,
                        part.color,
                        state.player.x,
                        state.player.y,
                        offset
                    ));
                }
                part.cooldown = 14;
            } else {
                state.enemyBullets.push(new Bullet(origin.x, origin.y, aim, part.color, true));
                part.cooldown = 24;
            }
        }
    }

    updateMotion() {
        this.tick++;
        const survivor = this.parts.find((part) => part.rage && part.hp > 0);
        if (survivor) {
            this.rageTicks++;
            this.orbitAngle += 0.027 + 0.009 * Math.sin(this.rageTicks * 0.12);
        } else {
            this.orbitAngle += 0.018;
        }
        this.orbitAngle %= Math.PI * 2;

        const margin = this.orbitRadius() + 42;
        if (state.width <= margin * 2) {
            this.x = state.width / 2;
            return;
        }
        this.x += this.dir * this.speed * (survivor ? 1.35 : 1);
        if (this.x < margin || this.x > state.width - margin) {
            this.dir *= -1;
            this.x = Math.max(margin, Math.min(state.width - margin, this.x));
        }
    }
}

export function startEnsembleFight() {
    state.bossActive = true;
    state.boss = new Ensemble();
    state.current = GameState.BOSS_FIGHT;
    state.invaders = [];
    state.enemyBullets = [];
    state.bullets = [];
    state.powerups = [];
    state.warnings = [];
    state.trackerQueue = [];
    updateHearts();
    updateHud();

    const banner = document.getElementById('wave-banner');
    if (banner) {
        banner.textContent = 'ENSEMBLE';
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 2100);
    }
}

export function updateEnsembleFight() {
    const boss = state.boss;
    if (!boss || !state.player) return;

    state.player.update();
    if (applyPlayerLaserDamage()) {
        startEnsembleVictoryCutscene();
        return;
    }

    boss.updateMotion();
    if (boss.rageTransition > 0) {
        boss.rageTransition--;
    } else {
        boss.updateAttacks();
    }

    for (let i = state.bullets.length - 1; i >= 0; i--) {
        const bullet = state.bullets[i];
        bullet.update();
        if (bullet.life <= 0 || bullet.y < -20 || bullet.x < 0 || bullet.x > state.width) {
            state.bullets.splice(i, 1);
            continue;
        }

        let intercepted = false;
        for (let enemyIndex = state.enemyBullets.length - 1; enemyIndex >= 0; enemyIndex--) {
            const enemyBullet = state.enemyBullets[enemyIndex];
            const distance = Math.hypot(
                bullet.x - enemyBullet.x,
                bullet.y - enemyBullet.y
            );
            if (distance < bullet.radius + enemyBullet.radius + 4 && Math.random() < 0.1) {
                createParticles(
                    (bullet.x + enemyBullet.x) / 2,
                    (bullet.y + enemyBullet.y) / 2,
                    enemyBullet.color,
                    6
                );
                state.enemyBullets.splice(enemyIndex, 1);
                if (bullet.pierce <= 0) {
                    state.bullets.splice(i, 1);
                } else {
                    bullet.pierce--;
                }
                intercepted = true;
                break;
            }
        }
        if (intercepted) continue;

        const target = boss.targetAt(bullet.x, bullet.y);
        if (!target) continue;

        boss.damagePart(target, bullet.damage);
        createParticles(bullet.x, bullet.y, target.color, 6);
        state.bullets.splice(i, 1);
        updateHearts();
        updateHud();
        if (boss.defeated) {
            startEnsembleVictoryCutscene();
            return;
        }
    }

    for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
        const bullet = state.enemyBullets[i];
        bullet.update();
        if (bullet.y > state.height + 30 || bullet.x < -30 || bullet.x > state.width + 30) {
            state.enemyBullets.splice(i, 1);
            continue;
        }
        if (Math.hypot(bullet.x - state.player.x, bullet.y - state.player.y) < bullet.radius + state.player.radius) {
            state.enemyBullets.splice(i, 1);
            state.player.takeDamage();
            if (state.current === GameState.GAMEOVER) return;
        }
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

export function startEnsembleVictoryCutscene() {
    const boss = state.boss;
    if (!boss || !state.player || boss.cutsceneFinished) return;

    boss.hp = 0;
    boss.defeated = true;
    boss.stopped = true;
    boss.cutsceneFinished = false;
    boss.coreX = boss.x;
    boss.coreY = boss.y;
    state.current = GameState.BOSS_CUTSCENE;
    state.victoryCutsceneTimer = 0;
    state.victoryBossType = boss.type;
    state.enemyBullets = [];
    state.bullets = [];
    updateHud();

    sound.playExplosion(true);
    triggerShake(16);
    const remainingHalf = boss.victoryPart || {
        x: boss.x,
        y: boss.y,
        color: '#ff007f'
    };
    createParticles(remainingHalf.x, remainingHalf.y, remainingHalf.color, 40);
    createParticles(remainingHalf.x, remainingHalf.y, '#00ff66', 40);
    const banner = document.getElementById('wave-banner');
    if (banner) {
        banner.textContent = 'ENSEMBLE DÉTRUIT';
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 2400);
    }
}

export function updateEnsembleVictoryCutscene() {
    const boss = state.boss;
    if (!boss) return true;

    state.victoryCutsceneTimer++;
    boss.coreY += 7;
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

    if (state.victoryCutsceneTimer === 45) {
        sound.playExplosion(true);
        sound.playNova();
        triggerShake(24);
        const remainingHalf = boss.victoryPart || {
            x: boss.x,
            y: boss.y,
            color: '#ff007f'
        };
        state.shockwaves.push(new Shockwave(
            remainingHalf.x,
            remainingHalf.y,
            Math.max(state.width, state.height) * 0.8
        ));
        createParticles(remainingHalf.x, remainingHalf.y, remainingHalf.color, 50);
        createParticles(remainingHalf.x, remainingHalf.y, '#ffffff', 35);
        boss.cutsceneFinished = true;
    }

    return boss.cutsceneFinished
        && state.shockwaves.length === 0
        && boss.coreY > state.height + 24;
}

export function drawEnsembleBoss() {
    const boss = state.boss;
    if (!boss || !state.bossActive) return;
    const ctx = state.ctx;

    if (boss.parts.every((part) => part.hp > 0)) {
        const rotation = boss.orbitAngle - INITIAL_ORBIT_ANGLE;
        const scale = boss.orbitRadius() / Math.hypot(128, 64);
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const frame = [
            [-128, -128], [64, -64], [192, 64],
            [128, 128], [-64, 64], [-192, -64]
        ].map(([x, y]) => ({
            x: boss.x + (x * cos - y * sin) * scale,
            y: boss.y + (x * sin + y * cos) * scale
        }));
        ctx.save();
        ctx.lineWidth = 2.5;
        ctx.shadowBlur = 18;
        ctx.shadowColor = '#ffea00';
        ctx.strokeStyle = '#ffea00';
        ctx.beginPath();
        frame.forEach((point, index) => {
            if (index === 0) ctx.moveTo(point.x, point.y);
            else ctx.lineTo(point.x, point.y);
        });
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
    }

    ctx.save();
    ctx.lineWidth = 2;
    ctx.shadowBlur = 12;
    ctx.shadowColor = '#ffea00';
    ctx.strokeStyle = 'rgba(255, 234, 0, 0.9)';
    ctx.beginPath();
    for (const part of boss.parts) {
        if (part.hp <= 0) continue;
        const pos = boss.partPosition(part);
        ctx.moveTo(boss.x, boss.y);
        ctx.lineTo(pos.x - Math.cos(pos.angle) * 24, pos.y - Math.sin(pos.angle) * 24);
    }
    ctx.stroke();
    ctx.restore();

    for (const part of boss.parts) {
        if (part.hp <= 0) continue;
        const pos = boss.partPosition(part);
        const radius = 42;
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(pos.orientation);
        ctx.fillStyle = part.color;
        ctx.strokeStyle = part.color;
        ctx.lineWidth = 3;
        ctx.shadowColor = part.color;
        ctx.shadowBlur = part.rage ? 28 : 18;
        ctx.beginPath();
        ctx.moveTo(0, -radius);
        ctx.lineTo(radius, 0);
        ctx.lineTo(0, radius);
        ctx.lineTo(-radius, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        const accentRadius = radius * 0.68;
        ctx.fillStyle = part.accent;
        ctx.strokeStyle = '#ffea00';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -accentRadius);
        ctx.lineTo(accentRadius, 0);
        ctx.lineTo(0, accentRadius);
        ctx.lineTo(-accentRadius, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = part.color;
        ctx.lineWidth = 1.5;
        const innerRadius = radius * 0.34;
        ctx.beginPath();
        ctx.moveTo(0, -innerRadius);
        ctx.lineTo(innerRadius, 0);
        ctx.lineTo(0, innerRadius);
        ctx.lineTo(-innerRadius, 0);
        ctx.closePath();
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, radius + 9 + Math.sin(boss.tick * 0.2) * 3, 0, Math.PI * 2);
        ctx.strokeStyle = part.rage ? '#ffffff' : '#ffea00';
        ctx.stroke();
        ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = 'rgba(0, 255, 102, 0.9)';
    ctx.strokeStyle = '#00ff66';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#00ff66';
    ctx.shadowBlur = 22;
    const coreX = boss.coreX ?? boss.x;
    const coreY = boss.coreY ?? boss.y;
    for (const radius of [19, 15, 11, 7]) {
        ctx.beginPath();
        ctx.arc(coreX, coreY, radius + Math.sin(boss.tick * 0.1) * 1.2, 0, Math.PI * 2);
        ctx.strokeStyle = radius === 19 ? '#ffea00' : '#00ff66';
        if (radius === 7) ctx.fill();
        ctx.stroke();
    }
    ctx.restore();
}
