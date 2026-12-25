import Boss from './Boss.js';
import { state, GameState, triggerShake } from '../state.js';
import { sound } from '../audio.js';
import Bullet from '../entities/Bullet.js';
import Shockwave from '../fx/Shockwave.js';
import { applyPlayerLaserDamage, createParticles, updateHearts, updateHud } from '../main.js';

const TAU = Math.PI * 2;
const RING_SEGMENTS = 10;

function angleDifference(a, b) {
    return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function pointNearSegment(px, py, ax, ay, bx, by, radius) {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= radius;
}

class Cadran extends Boss {
    constructor() {
        super(state.width / 2, Math.max(140, state.height * 0.28), 460, 0.55);
        this.type = 'cadran';
        this.rotation = 0;
        this.rotationDir = 1;
        this.tick = 0;
        this.pendulumCooldown = 54;
        this.chimeCooldown = 260;
        this.chimeStagger = 0;
        this.laserCooldown = 290;
        this.laserWarning = 0;
        this.laserActive = 0;
        this.screenLimitBreakDuration = 90;
        this.screenLimitBreakTimer = 0;
        this.cutsceneDetonated = false;
        this.detachedSegments = [];
    }

    scale() {
        return Math.min(1, Math.max(0.45, (state.width - 48) / 720));
    }

    outerRadius() {
        return 68 * this.scale();
    }

    coreRadius() {
        return 22 * this.scale();
    }

    gapAngle() {
        return this.rotation + Math.PI / RING_SEGMENTS;
    }

    handSegments() {
        return [0, 1].map((hand) => {
            const angle = this.rotation * (hand === 0 ? 1 : -0.72) + (hand ? Math.PI / 2 : 0);
            const length = this.outerRadius() * (hand ? 0.62 : 0.82);
            return {
                angle,
                x: this.x + Math.cos(angle) * length,
                y: this.y + Math.sin(angle) * length
            };
        });
    }

    shieldSegments(phaseTwo) {
        const hands = this.handSegments();
        const shieldHands = phaseTwo ? hands : [hands[0]];
        return shieldHands.map((hand) => {
            const thickness = (phaseTwo ? 20 : 14) * this.scale();
            const length = (phaseTwo ? 62 : 42) * this.scale();
            const angle = hand.angle + Math.PI / 2;
            const halfLength = length / 2;
            const shieldCenterRadius = this.outerRadius() + thickness / 2;
            const shieldX = this.x + Math.cos(hand.angle) * shieldCenterRadius;
            const shieldY = this.y + Math.sin(hand.angle) * shieldCenterRadius;
            return {
                angle: hand.angle,
                length,
                thickness,
                x1: shieldX - Math.cos(angle) * halfLength,
                y1: shieldY - Math.sin(angle) * halfLength,
                x2: shieldX + Math.cos(angle) * halfLength,
                y2: shieldY + Math.sin(angle) * halfLength
            };
        });
    }

    gapOpenForBullet(bullet, useApproachAngle = false) {
        const angle = useApproachAngle || Math.hypot(bullet.x - this.x, bullet.y - this.y) <= this.coreRadius()
            ? Math.atan2(-bullet.vy, -bullet.vx)
            : Math.atan2(bullet.y - this.y, bullet.x - this.x);
        return Math.abs(angleDifference(angle, this.gapAngle())) < 0.34;
    }

    updateMotion(phaseTwo) {
        const rotationSpeed = (phaseTwo ? 0.027 : 0.02) * this.rotationDir;
        this.rotation = (this.rotation + rotationSpeed + TAU) % TAU;
        this.tick++;

        const margin = this.outerRadius() + 16;
        if (state.width <= margin * 2) {
            this.x = state.width / 2;
            return;
        }
        this.x += this.dir * this.speed;
        if (this.x < margin || this.x > state.width - margin) {
            this.dir *= -1;
            this.x = Math.max(margin, Math.min(state.width - margin, this.x));
        }
        this.y = Math.max(140, state.height * 0.28) + Math.sin(this.tick * 0.013) * 12;
    }

    beginLaserSweep(phaseTwo) {
        this.laserWarning = 75;
        this.laserActive = 0;
        this.laserPhaseTwo = phaseTwo;
        sound.playAbility();
    }

    laserSegments(phaseTwo = this.laserPhaseTwo ?? (this.hp < this.maxHp * 0.5)) {
        const hands = this.handSegments();
        const laserHands = phaseTwo ? hands : [hands[0]];
        const length = Math.hypot(state.width, state.height) * 1.5;
        const lasers = laserHands.map((hand) => ({
            x1: hand.x,
            y1: hand.y,
            x2: hand.x + Math.cos(hand.angle) * length,
            y2: hand.y + Math.sin(hand.angle) * length,
            width: 22,
            color: phaseTwo ? '#ffea00' : '#00f0ff'
        }));

        if (lasers.length === 2) {
            const cross = (ax, ay, bx, by) => ax * by - ay * bx;
            const first = lasers[0];
            const second = lasers[1];
            const ux = Math.cos(this.handSegments()[0].angle);
            const uy = Math.sin(this.handSegments()[0].angle);
            const secondHand = this.handSegments()[1];
            const vx = Math.cos(secondHand.angle);
            const vy = Math.sin(secondHand.angle);
            const wx = second.x1 - first.x1;
            const wy = second.y1 - first.y1;
            const denominator = cross(ux, uy, vx, vy);

            if (Math.abs(denominator) > 0.0001) {
                const firstDistance = cross(wx, wy, vx, vy) / denominator;
                const secondDistance = cross(wx, wy, ux, uy) / denominator;
                if (firstDistance > 0 && secondDistance > 0) {
                    const gap = 8;
                    const safeFirstDistance = Math.max(0, firstDistance - gap);
                    const safeSecondDistance = Math.max(0, secondDistance - gap);
                    first.x2 = first.x1 + ux * Math.min(length, safeFirstDistance);
                    first.y2 = first.y1 + uy * Math.min(length, safeFirstDistance);
                    second.x2 = second.x1 + vx * Math.min(length, safeSecondDistance);
                    second.y2 = second.y1 + vy * Math.min(length, safeSecondDistance);
                }
            }
        }

        return lasers;
    }

    firePendulumSpiral(phaseTwo) {
        const countPerNozzle = phaseTwo ? 3 : 2;
        for (let nozzle = 0; nozzle < 4; nozzle++) {
            const angle = this.rotation + (nozzle * TAU) / 4;
            const x = this.x + Math.cos(angle) * this.outerRadius() * 0.78;
            const y = this.y + Math.sin(angle) * this.outerRadius() * 0.78;
            for (let spread = 0; spread < countPerNozzle; spread++) {
                const offset = (spread - (countPerNozzle - 1) / 2) * 0.13;
                state.enemyBullets.push(new Bullet(x, y, angle + offset, '#00f0ff', true));
            }
        }
        this.pendulumCooldown = phaseTwo ? 42 : 64;
    }

    fireChimeRing(offset = 0) {
        for (let i = 0; i < 12; i++) {
            const angle = this.rotation + offset + (i * TAU) / 12;
            state.enemyBullets.push(new Bullet(
                this.x,
                this.y,
                angle,
                '#00f0ff',
                true
            ));
        }
    }

    updateAttacks(phaseTwo) {
        if (this.chimeStagger > 0) {
            this.chimeStagger--;
            if (this.chimeStagger === 0) this.fireChimeRing(Math.PI / 12);
        }

        if (this.laserWarning > 0) {
            this.laserWarning--;
            if (this.laserWarning === 0) {
                this.laserActive = 110;
            }
        } else if (this.laserActive > 0) {
            for (const laser of this.laserSegments()) {
                if (state.player && pointNearSegment(
                    state.player.x,
                    state.player.y,
                    laser.x1,
                    laser.y1,
                    laser.x2,
                    laser.y2,
                    laser.width / 2 + state.player.radius * 0.6
                )) {
                    state.player.takeDamage();
                    if (state.current === GameState.GAMEOVER) return;
                }
            }
            this.laserActive--;
        } else {
            this.laserCooldown--;
            if (this.laserCooldown <= 0) {
                this.beginLaserSweep(phaseTwo);
                this.laserCooldown = phaseTwo ? 250 : 330;
            }
        }

        if (this.laserWarning === 0 && this.laserActive === 0) {
            this.pendulumCooldown--;
            if (this.pendulumCooldown <= 0) this.firePendulumSpiral(phaseTwo);
        }

        this.chimeCooldown--;
        if (this.chimeCooldown <= 0) {
            sound.playAbility();
            state.shockwaves.push(new Shockwave(
                this.x,
                this.y,
                this.outerRadius() * 2.5,
                '#ffea00'
            ));
            this.rotationDir *= -1;
            this.fireChimeRing();
            if (phaseTwo) this.chimeStagger = 18;
            this.chimeCooldown = phaseTwo ? 195 : 260;
        }
    }
}

export function startCadranFight() {
    state.bossActive = true;
    state.boss = new Cadran();
    state.cadranScreenLimitDestroyed = true;
    state.boss.screenLimitBreakTimer = state.boss.screenLimitBreakDuration;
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
        banner.textContent = 'CADRAN';
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 2100);
    }
}

export function updateCadranFight() {
    const boss = state.boss;
    if (!boss) return;

    if (boss.screenLimitBreakTimer > 0) boss.screenLimitBreakTimer--;

    if (state.player) {
        state.player.update();
        if (applyPlayerLaserDamage() || state.current !== GameState.BOSS_FIGHT) return;
    }

    const phaseTwo = boss.hp < boss.maxHp * 0.5;
    boss.updateMotion(phaseTwo);
    boss.updateAttacks(phaseTwo);
    if (boss.hp <= 0) {
        startCadranVictoryCutscene();
        return;
    }

    const activeShields = boss.laserActive === 0 ? boss.shieldSegments(phaseTwo) : [];
    if (state.player) {
        for (const shield of activeShields) {
            if (pointNearSegment(
                state.player.x,
                state.player.y,
                shield.x1,
                shield.y1,
                shield.x2,
                shield.y2,
                shield.thickness / 2 + state.player.radius * 0.6
            )) {
                state.player.takeDamage();
                if (state.current === GameState.GAMEOVER) return;
            }
        }
        if (Math.hypot(state.player.x - boss.x, state.player.y - boss.y)
            <= boss.outerRadius() + state.player.radius) {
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

        const blockedByShield = activeShields.some((shield) => pointNearSegment(
            bullet.x,
            bullet.y,
            shield.x1,
            shield.y1,
            shield.x2,
            shield.y2,
            shield.thickness / 2 + bullet.radius
        ));
        if (blockedByShield) {
            createParticles(bullet.x, bullet.y, '#00f0ff', 4);
            state.bullets.splice(i, 1);
            continue;
        }

        const distance = Math.hypot(bullet.x - boss.x, bullet.y - boss.y);
        const coreRadius = boss.coreRadius() + bullet.radius;
        const outerRadius = boss.outerRadius() + bullet.radius;
        if (distance <= coreRadius) {
            const weakPointHit = boss.gapOpenForBullet(bullet, true);
            boss.takeDamage(bullet.damage * (weakPointHit ? 1.75 : 1));
            createParticles(
                bullet.x,
                bullet.y,
                weakPointHit ? '#00ff66' : '#ffea00',
                weakPointHit ? 10 : 6
            );
            state.bullets.splice(i, 1);
            updateHearts();
            updateHud();
            if (boss.hp <= 0) {
                startCadranVictoryCutscene();
                return;
            }
            continue;
        }

        if (distance <= outerRadius && !boss.gapOpenForBullet(bullet)) {
            boss.takeDamage(bullet.damage);
            createParticles(bullet.x, bullet.y, '#ffea00', 6);
            state.bullets.splice(i, 1);
            updateHearts();
            updateHud();
            if (boss.hp <= 0) {
                startCadranVictoryCutscene();
                return;
            }
        }
    }

    if (state.player) {
        for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
            const bullet = state.enemyBullets[i];
            bullet.update();
            if (bullet.life <= 0 || bullet.y > state.height + 30
                || bullet.x < -30 || bullet.x > state.width + 30) {
                state.enemyBullets.splice(i, 1);
                continue;
            }
            const blockedByShield = activeShields.some((shield) => pointNearSegment(
                bullet.x,
                bullet.y,
                shield.x1,
                shield.y1,
                shield.x2,
                shield.y2,
                shield.thickness / 2 + bullet.radius
            ));
            if (blockedByShield) {
                state.enemyBullets.splice(i, 1);
                createParticles(bullet.x, bullet.y, '#ffea00', 4);
                continue;
            }
            if (Math.hypot(bullet.x - state.player.x, bullet.y - state.player.y)
                < bullet.radius + state.player.radius) {
                state.enemyBullets.splice(i, 1);
                state.player.takeDamage();
                if (state.current === GameState.GAMEOVER) return;
            }
        }
    } else {
        for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
            const bullet = state.enemyBullets[i];
            bullet.update();
            if (bullet.life <= 0 || bullet.y > state.height + 30
                || bullet.x < -30 || bullet.x > state.width + 30) {
                state.enemyBullets.splice(i, 1);
            } else if (activeShields.some((shield) => pointNearSegment(
                bullet.x,
                bullet.y,
                shield.x1,
                shield.y1,
                shield.x2,
                shield.y2,
                shield.thickness / 2 + bullet.radius
            ))) {
                state.enemyBullets.splice(i, 1);
                createParticles(bullet.x, bullet.y, '#ffea00', 4);
            }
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

export function startCadranVictoryCutscene() {
    const boss = state.boss;
    if (!boss || (boss.defeated && state.current === GameState.BOSS_CUTSCENE)) return;

    boss.hp = 0;
    boss.defeated = true;
    boss.stopped = true;
    boss.laserWarning = 0;
    boss.laserActive = 0;
    boss.cutsceneDetonated = false;
    boss.detachedSegments = [];
    state.current = GameState.BOSS_CUTSCENE;
    state.victoryCutsceneTimer = 0;
    state.victoryBossType = boss.type;
    state.enemyBullets = [];
    state.bullets = [];
    updateHud();

    sound.playExplosion(true);
    triggerShake(16);
    createParticles(boss.x, boss.y, '#00f0ff', 24);
    const banner = document.getElementById('wave-banner');
    if (banner) {
        banner.textContent = 'CADRAN ARRÊTÉ';
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 2400);
    }
}

export function updateCadranVictoryCutscene() {
    const boss = state.boss;
    if (!boss) return true;

    if (boss.screenLimitBreakTimer > 0) boss.screenLimitBreakTimer--;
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

    if (!boss.cutsceneDetonated && state.victoryCutsceneTimer <= 50) {
        boss.rotation += (0.18 + state.victoryCutsceneTimer * 0.012) * boss.rotationDir;
        if (state.victoryCutsceneTimer % 4 === 0) {
            const angle = Math.random() * TAU;
            const radius = Math.random() * boss.outerRadius();
            createParticles(
                boss.x + Math.cos(angle) * radius,
                boss.y + Math.sin(angle) * radius,
                Math.random() < 0.5 ? '#00f0ff' : '#ffea00',
                3
            );
        }
        if (state.victoryCutsceneTimer === 50) {
            boss.cutsceneDetonated = true;
            sound.playExplosion(true);
            sound.playNova();
            triggerShake(24);
            state.shockwaves.push(new Shockwave(
                boss.x,
                boss.y,
                Math.max(state.width, state.height) * 0.8,
                '#ffea00'
            ));
            createParticles(boss.x, boss.y, '#00ff66', 50);
            createParticles(boss.x, boss.y, '#00f0ff', 45);
            createParticles(boss.x, boss.y, '#ffffff', 30);

            for (let i = 0; i < RING_SEGMENTS; i++) {
                const angle = boss.rotation + (i * TAU) / RING_SEGMENTS;
                const radius = boss.outerRadius();
                boss.detachedSegments.push({
                    x: boss.x + Math.cos(angle) * radius,
                    y: boss.y + Math.sin(angle) * radius,
                    vx: Math.cos(angle) * 0.8,
                    vy: 1.4 + Math.sin(angle) * 0.6,
                    angle,
                    spin: (i % 2 === 0 ? 1 : -1) * 0.025
                });
            }
        }
        return false;
    }

    let allOffScreen = boss.detachedSegments.length > 0;
    for (const segment of boss.detachedSegments) {
        segment.x += segment.vx;
        segment.vy += 0.12;
        segment.y += segment.vy;
        segment.angle += segment.spin;
        if (segment.y < state.height + boss.outerRadius()) allOffScreen = false;
    }

    return allOffScreen && state.shockwaves.length === 0;
}

export function drawCadranBoss() {
    const boss = state.boss;
    const ctx = state.ctx;
    if (!boss || !state.bossActive || !ctx) return;

    const scale = boss.scale();
    const outerRadius = boss.outerRadius();
    const coreRadius = boss.coreRadius();

    if (boss.screenLimitBreakTimer > 0) {
        const progress = 1 - boss.screenLimitBreakTimer / boss.screenLimitBreakDuration;
        const targetX = state.width * progress;
        const targetY = state.height * 0.5;
        ctx.save();
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.18)';
        ctx.beginPath();
        ctx.moveTo(targetX, targetY);
        ctx.lineTo(state.width, targetY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#00f0ff';
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(boss.x, boss.y);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 24;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 7 + Math.sin(progress * Math.PI * 18) * 2, 0, TAU);
        ctx.fill();
        ctx.restore();
    }

    if (!boss.defeated && boss.laserWarning > 0) {
        ctx.save();
        ctx.setLineDash([8, 10]);
        ctx.lineWidth = 3;
        for (const laser of boss.laserSegments()) {
            ctx.strokeStyle = laser.color === '#ffea00'
                ? 'rgba(255, 234, 0, 0.4)'
                : 'rgba(0, 240, 255, 0.45)';
            ctx.beginPath();
            ctx.moveTo(laser.x1, laser.y1);
            ctx.lineTo(laser.x2, laser.y2);
            ctx.stroke();
        }
        ctx.restore();
    }

    if (!boss.defeated && boss.laserActive > 0) {
        ctx.save();
        for (const laser of boss.laserSegments()) {
            ctx.strokeStyle = laser.color;
            ctx.shadowColor = laser.color;
            ctx.shadowBlur = 20;
            ctx.lineWidth = laser.width;
            ctx.beginPath();
            ctx.moveTo(laser.x1, laser.y1);
            ctx.lineTo(laser.x2, laser.y2);
            ctx.stroke();
        }
        ctx.restore();
    }

    if (boss.cutsceneDetonated) {
        for (const segment of boss.detachedSegments) {
            ctx.save();
            ctx.translate(segment.x, segment.y);
            ctx.rotate(segment.angle);
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.shadowBlur = 16;
            ctx.lineWidth = Math.max(4, 8 * scale);
            ctx.beginPath();
            ctx.moveTo(-12 * scale, 0);
            ctx.lineTo(12 * scale, 0);
            ctx.stroke();
            ctx.restore();
        }
        return;
    }

    const jitterX = boss.defeated ? (Math.random() - 0.5) * 10 : 0;
    const jitterY = boss.defeated ? (Math.random() - 0.5) * 10 : 0;
    const centerX = boss.x + jitterX;
    const centerY = boss.y + jitterY;
    const segmentAngle = TAU / RING_SEGMENTS;

    ctx.save();
    ctx.lineWidth = Math.max(4, 8 * scale);
    ctx.strokeStyle = '#ffea00';
    ctx.shadowColor = '#ffea00';
    ctx.shadowBlur = 20;
    for (let i = 0; i < RING_SEGMENTS - 1; i++) {
        const start = boss.gapAngle() + segmentAngle / 2 + segmentAngle * i;
        ctx.beginPath();
        ctx.arc(centerX, centerY, outerRadius, start, start + segmentAngle - 0.07);
        ctx.stroke();
    }

    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.strokeStyle = '#00f0ff';
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 16;
    for (const hand of boss.handSegments()) {
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(hand.x + jitterX, hand.y + jitterY);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(
            hand.x + jitterX,
            hand.y + jitterY,
            Math.max(3, 5 * scale),
            0,
            TAU
        );
        ctx.stroke();
    }

    if (!boss.defeated && boss.laserActive === 0) {
        const phaseTwo = boss.hp < boss.maxHp * 0.5;
        for (const shield of boss.shieldSegments(phaseTwo)) {
            ctx.save();
            ctx.translate((shield.x1 + shield.x2) / 2, (shield.y1 + shield.y2) / 2);
            ctx.rotate(shield.angle + Math.PI / 2);
            ctx.fillStyle = 'rgba(0, 240, 255, 0.2)';
            ctx.strokeStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 14;
            ctx.lineWidth = Math.max(1.5, 2 * scale);
            ctx.beginPath();
            ctx.roundRect(
                -shield.length / 2,
                -shield.thickness / 2,
                shield.length,
                shield.thickness,
                shield.thickness / 2
            );
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    }

    const pulse = Math.sin(boss.tick * 0.12) * 1.5;
    ctx.fillStyle = 'rgba(0, 255, 102, 0.9)';
    ctx.strokeStyle = '#00ff66';
    ctx.shadowColor = '#00ff66';
    ctx.shadowBlur = 24;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.arc(centerX, centerY, coreRadius + pulse, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(centerX, centerY, coreRadius * 0.58 + pulse / 2, 0, TAU);
    ctx.stroke();
    ctx.restore();
}
