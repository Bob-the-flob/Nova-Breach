// src/entities/Player.js
import { state, isScreenLimitDestroyed, triggerShake } from '../state.js';
import { sound } from '../audio.js';
import Bullet from './Bullet.js';
import { createParticles, updateHearts, endGame } from '../main.js';
import { CADRAN_SKINS, DESTRIER_SKINS, RANDOM_UPGRADE_POOL, SHIP_SKINS } from '../config.js';

// Per-class hull tuning. Cadran is a full-screen duellist: its base speed
// beats the Destrier's 10 while its fire interval sits between Nova and
// Destrier, because every volley shoots both ahead of and behind the ship.
const BASE_SPEEDS = { nova: 10, destrier: 10, cadran: 12 };
const BASE_FIRE_INTERVALS = { nova: 11, destrier: 16, cadran: 13 };

// Class: Cadran's Sweep special. The clock-hand beam rotates SWEEP_SPIN
// radians per frame. Its duration is the base 180 frames plus one extra
// semi-circuit (π radians) of rotation before the sweep finishes.
const SWEEP_SPIN = 0.06;
const SWEEP_BASE_FRAMES = 180;
const SWEEP_EXTRA_SEMI_CIRCUITS = 1;

export default class PlayerShip {
    constructor() {
        this.x = state.width / 2;
        this.y = state.height - 52;
        this.radius = 22;
        this.shipType = state.selectedShip;
        this.baseSpeed = BASE_SPEEDS[this.shipType] ?? 10;
        this.speed = this.baseSpeed;
        this.health = 3;
        this.maxHealth = 3;
        this.invulnerableTimer = 0;
        this.fireTimer = 0;
        this.tick = 0;
        this.baseFireInterval = BASE_FIRE_INTERVALS[this.shipType] ?? 11;
        this.tripleShotTimer = 0;
        this.rapidFireTimer = 0;
        this.shieldTimer = 0;
        this.empTimer = 0;
        this.skinIndex = 0;
        this.skinIndexes = { nova: 0, destrier: 0, cadran: 0 };
        this.upgrades = {};
        this.damageLevel = 1;
        this.pierceLevel = 0;
        this.tripleChance = 0;
        this.batterySpawnBonus = 0;
        this.slowAura = 0;
        this.passiveShieldInterval = 0;
        this.passiveShieldTimer = 0;
        this.comboBonusTime = 0;
        this.novaCharge = 0;
        this.laserTimer = 0;
        // Class: Cadran — the 3rd (rotating) cannon and the Sweep special.
        // The sweep beam is drawn sweepWidth wide, so its hitbox radius is
        // exactly sweepWidth / 2 (plus the target's own radius) — see
        // applyPlayerSweepDamage() in main.js.
        this.cannonAngle = -Math.PI / 2;
        this.sweepTimer = 0;
        this.sweepDuration = SWEEP_BASE_FRAMES
            + Math.round(SWEEP_EXTRA_SEMI_CIRCUITS * Math.PI / SWEEP_SPIN);
        this.sweepAngle = -Math.PI / 2;
        this.sweepWidth = 18;
        this.sweepMinLength = 120;
        this.sweepMaxLength = Math.max(state.width, state.height);
        this.sweepLength = this.sweepMinLength;
    }

    get rotatingCannonAngle() {
        return this.cannonAngle;
    }

    set rotatingCannonAngle(angle) {
        this.cannonAngle = angle;
    }

    cannonOrbitRadius() {
        return 30 + this.skinIndex * 1.2;
    }

    cannonPosition() {
        const radius = this.cannonOrbitRadius();
        return {
            x: this.x + Math.cos(this.cannonAngle) * radius,
            y: this.y + Math.sin(this.cannonAngle) * radius,
            angle: this.cannonAngle,
            radius
        };
    }

    sweepSegment() {
        const length = this.sweepLength || this.sweepMinLength;
        return {
            x1: this.x,
            y1: this.y,
            x2: this.x + Math.cos(this.sweepAngle) * length,
            y2: this.y + Math.sin(this.sweepAngle) * length,
            angle: this.sweepAngle,
            length,
            radius: length,
            width: this.sweepWidth
        };
    }

    // Linear falloff: full damage at the ship's centre, easing down to 35%
    // at the beam tip (distance relative to the beam's current length).
    sweepDamageAt(distance) {
        const length = Math.max(1, this.sweepLength || this.sweepMinLength);
        const t = Math.max(0, Math.min(1, distance / length));
        return 0.9 * this.damageLevel * (1 - 0.65 * t);
    }

    setShipType(shipType) {
        if (shipType === this.shipType) return;
        this.skinIndexes[this.shipType] = this.skinIndex;
        this.shipType = shipType;
        this.skinIndex = this.skinIndexes[shipType] ?? 0;
        this.baseSpeed = BASE_SPEEDS[shipType] ?? 10;
        this.speed = this.baseSpeed + (this.upgrades.thruster_speed || 0) * 1.5;
        this.laserTimer = 0;
        this.sweepTimer = 0;
        const fireRateUpgrade = RANDOM_UPGRADE_POOL.find(({ id }) => id === 'fire_rate');
        if (fireRateUpgrade) fireRateUpgrade.apply(this, this.upgrades.fire_rate || 0);
        const tierEl = document.getElementById('hud-tier');
        const skins = this.shipType === 'destrier'
            ? DESTRIER_SKINS
            : this.shipType === 'cadran' ? CADRAN_SKINS : SHIP_SKINS;
        if (tierEl) tierEl.textContent = skins[this.skinIndex].name;
    }
    
    update() {
        const currentSpeed = this.empTimer > 0 ? this.speed * 0.45 : this.speed;
        
        let dx = 0;
        let dy = 0;
        if (state.keys.left) dx -= 1;
        if (state.keys.right) dx += 1;
        if (state.keys.up) dy -= 1;
        if (state.keys.down) dy += 1;

        if (dx !== 0 || dy !== 0) {
            const length = Math.hypot(dx, dy);
            this.x += (dx / length) * currentSpeed;
            this.y += (dy / length) * currentSpeed;
            state.targetX = this.x;
            state.targetY = this.y;
        } else {
            const smoothFactor = this.empTimer > 0 ? 0.12 : 0.28;
            this.x += (state.targetX - this.x) * smoothFactor;
            this.y += (state.targetY - this.y) * smoothFactor;
        }
        
        const limitDestroyed = isScreenLimitDestroyed();
        const minY = limitDestroyed
            ? this.radius + 8
            : state.height * 0.5;
        const maxY = limitDestroyed
            ? state.height - this.radius - 8
            : state.height - 52;
        
        this.x = Math.max(this.radius + 8, Math.min(state.width - this.radius - 8, this.x));
        this.y = Math.max(minY, Math.min(maxY, this.y));
        
        state.targetX = Math.max(this.radius + 8, Math.min(state.width - this.radius - 8, state.targetX));
        state.targetY = Math.max(minY, Math.min(maxY, state.targetY));
        
        if (this.invulnerableTimer > 0) this.invulnerableTimer--;
        if (this.tripleShotTimer > 0) this.tripleShotTimer--;
        if (this.rapidFireTimer > 0) this.rapidFireTimer--;
        if (this.shieldTimer > 0) this.shieldTimer--;
        if (this.empTimer > 0) this.empTimer--;
        if (this.laserTimer > 0) this.laserTimer--;
        this.tick++;
        // The Cadran bezel cannon sweeps around the hull non-stop (see
        // drawCadranShip) so its next bolt can be timed visually.
        this.cannonAngle += 0.03;
        if (this.sweepTimer > 0) {
            this.sweepTimer--;
            this.sweepAngle += SWEEP_SPIN;
            this.sweepMaxLength = Math.max(state.width, state.height);
            const sweepProgress = Math.max(0, Math.min(1, 1 - Math.max(0, this.sweepTimer) / this.sweepDuration));
            this.sweepLength = this.sweepMinLength
                + (this.sweepMaxLength - this.sweepMinLength) * sweepProgress;
        }
        
        if (this.passiveShieldInterval > 0) {
            this.passiveShieldTimer++;
            if (this.passiveShieldTimer >= this.passiveShieldInterval) {
                this.passiveShieldTimer = 0;
                this.shieldTimer = Math.max(this.shieldTimer, 300);
                sound.playAbility();
                createParticles(this.x, this.y, '#00f0ff', 12);
            }
        }
        
        this.fireTimer++;
        let effectiveInterval = this.baseFireInterval;
        if (this.rapidFireTimer > 0) effectiveInterval = Math.max(3, Math.floor(effectiveInterval * 0.5));
        if (this.empTimer > 0) effectiveInterval = Math.floor(effectiveInterval * 1.7);
        
        if (this.fireTimer >= effectiveInterval) {
            this.fireTimer = 0;
            this.autoShoot();
        }
    }
    
    autoShoot() {
        sound.playShoot();
        triggerShake(1.2);
        if (this.shipType === 'destrier') {
            const bulletColor = DESTRIER_SKINS[this.skinIndex].color;
            state.bullets.push(new Bullet(this.x - 26, this.y - 13, -Math.PI / 2, bulletColor, false, false, this.damageLevel * 0.75, this.pierceLevel));
            state.bullets.push(new Bullet(this.x + 26, this.y - 13, -Math.PI / 2, bulletColor, false, false, this.damageLevel * 0.75, this.pierceLevel));
            if (this.tripleShotTimer > 0 || (this.tripleChance > 0 && Math.random() < this.tripleChance)) {
                state.bullets.push(new Bullet(this.x, this.y - 29, -Math.PI / 2, bulletColor, false, false, this.damageLevel * 0.75, this.pierceLevel));
            }
            return;
        }
        if (this.shipType === 'cadran') {
            // Clock hands: one cyan needle ahead, one gold needle behind.
            state.bullets.push(new Bullet(this.x, this.y - 20, -Math.PI / 2, '#00f0ff', false, false, this.damageLevel, this.pierceLevel));
            state.bullets.push(new Bullet(this.x, this.y + 20, Math.PI / 2, '#ffea00', false, false, this.damageLevel, this.pierceLevel));
            if (this.tripleShotTimer > 0 || (this.tripleChance > 0 && Math.random() < this.tripleChance)) {
                // 3x boost: the bezel cannon fires along its current angle,
                // then clicks one clean clock-hand step toward the next tick.
                const cannon = this.cannonPosition();
                state.bullets.push(new Bullet(cannon.x, cannon.y, cannon.angle, '#00ff66', false, false, this.damageLevel, this.pierceLevel));
                this.cannonAngle += 0.12;
            }
            return;
        }
        const topY = this.y - 18;
        const isTriple = (this.tripleShotTimer > 0) || (Math.random() < this.tripleChance);
        const bulletColor = this.damageLevel > 2 ? '#ff00bb' : (this.damageLevel > 1.4 ? '#00ffea' : '#00f0ff');
        
        if (isTriple) {
            state.bullets.push(new Bullet(this.x, topY, -Math.PI / 2, bulletColor, false, false, this.damageLevel, this.pierceLevel));
            state.bullets.push(new Bullet(this.x - 14, topY, -Math.PI / 2 - 0.12, bulletColor, false, false, this.damageLevel, this.pierceLevel));
            state.bullets.push(new Bullet(this.x + 14, topY, -Math.PI / 2 + 0.12, bulletColor, false, false, this.damageLevel, this.pierceLevel));
        } else {
            state.bullets.push(new Bullet(this.x, topY, -Math.PI / 2, bulletColor, false, false, this.damageLevel, this.pierceLevel));
        }
    }
    
    // End-of-wave recovery: the player regains one hull point when a wave
    // ends (applied via startWave for the next wave), but never past their
    // current maximum health.
    healOneAtWaveEnd() {
        if (this.health < this.maxHealth) {
            this.health = Math.min(this.maxHealth, this.health + 1);
            updateHearts();
        }
    }

    takeDamage() {
        if (this.invulnerableTimer > 0) return false;
        if (this.shieldTimer > 0) {
            this.shieldTimer = 0;
            this.invulnerableTimer = 35;
            sound.playHit();
            createParticles(this.x, this.y, '#00f0ff', 16);
            return false;
        }
        
        this.health--;
        this.invulnerableTimer = 65;
        sound.playHit();
        triggerShake(12);
        createParticles(this.x, this.y, '#ff0055', 25);
        updateHearts();
        
        if (this.health <= 0) {
            endGame();
        }
        return true;
    }

    // Class: Cadran hull. Symmetrical double-ended diamond (a needle in
    // both directions) that grows an astrolabe around itself across the
    // ten style forms:
    //   forms 1-3   bare diamond, green core, one gold rear bezel line
    //   forms 4-6   + mirrored tail emitter fins, rotating gold tick ring
    //   forms 7-9   + partial astrolabe ring, notches, counter-rotating
    //                 triangle markers
    //   form 10     full concentric counter-rotating gold/cyan astrolabe
    // Called from draw() with the context already translated to the ship.
    drawCadranShip() {
        const ctx = state.ctx;
        const skin = CADRAN_SKINS[this.skinIndex];
        const idx = this.skinIndex;
        const TAU = Math.PI * 2;
        const halfLength = 24 + idx * 1.1;
        const halfWidth = 13 + idx * 0.9;
        const ringRadius = this.cannonOrbitRadius();

        // Sweep special: the rotating clock-hand beam, drawn under the hull.
        // The outermost stroke is exactly this.sweepWidth wide, matching
        // the sweepWidth / 2 hitbox used by applyPlayerSweepDamage().
        if (this.sweepTimer > 0) {
            const endX = Math.cos(this.sweepAngle) * this.sweepLength;
            const endY = Math.sin(this.sweepAngle) * this.sweepLength;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(endX, endY);
            ctx.strokeStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 18;
            ctx.lineWidth = this.sweepWidth;
            ctx.stroke();
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.lineWidth = this.sweepWidth * 0.55;
            ctx.stroke();
            ctx.strokeStyle = '#ffffff';
            ctx.shadowBlur = 10;
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.fillStyle = '#00ff66';
            ctx.shadowColor = '#00ff66';
            ctx.shadowBlur = 16;
            ctx.beginPath();
            ctx.arc(endX, endY, 6, 0, TAU);
            ctx.fill();
            ctx.restore();
        }

        // Forms 4+: faint gold tick-mark ring turning behind the ship.
        if (idx >= 3) {
            ctx.save();
            ctx.globalAlpha = 0.55;
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.shadowBlur = 8;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let i = 0; i < 12; i++) {
                const angle = this.tick * 0.015 + (i * TAU) / 12;
                const tickLength = idx >= 6 ? 5 : 4;
                ctx.moveTo(Math.cos(angle) * ringRadius, Math.sin(angle) * ringRadius);
                ctx.lineTo(
                    Math.cos(angle) * (ringRadius + tickLength),
                    Math.sin(angle) * (ringRadius + tickLength)
                );
            }
            ctx.stroke();
            ctx.restore();
        }

        // Forms 7+: partial outer astrolabe ring with geometric notches,
        // counter-rotating against the tick ring.
        if (idx >= 6) {
            const outerRadius = ringRadius + 6;
            const ringOffset = -this.tick * 0.02;
            ctx.save();
            ctx.lineWidth = 2;
            ctx.shadowBlur = 12;
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.beginPath();
            ctx.arc(0, 0, outerRadius, ringOffset, ringOffset + Math.PI * 1.35);
            ctx.stroke();
            ctx.strokeStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.beginPath();
            ctx.arc(0, 0, outerRadius, ringOffset + Math.PI, ringOffset + Math.PI * 1.75);
            ctx.stroke();
            // Notches: short radial blocks cut into the partial ring.
            ctx.strokeStyle = '#ffea00';
            ctx.lineWidth = 3;
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
                const angle = ringOffset + (i * Math.PI) / 4;
                ctx.moveTo(Math.cos(angle) * (outerRadius - 3), Math.sin(angle) * (outerRadius - 3));
                ctx.lineTo(Math.cos(angle) * (outerRadius + 3), Math.sin(angle) * (outerRadius + 3));
            }
            ctx.stroke();
            ctx.restore();
        }

        // Form 10: full ornate astrolabe — a complete gold ring outside a
        // counter-rotating cyan ring, with radial tick marks all around.
        if (idx >= 9) {
            ctx.save();
            ctx.shadowBlur = 16;
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.beginPath();
            ctx.arc(0, 0, ringRadius + 11, 0, TAU);
            ctx.stroke();
            ctx.strokeStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, ringRadius + 7, -this.tick * 0.03, -this.tick * 0.03 + Math.PI * 0.8);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, ringRadius + 7, -this.tick * 0.03 + Math.PI, -this.tick * 0.03 + Math.PI * 1.8);
            ctx.stroke();
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let i = 0; i < 24; i++) {
                const angle = this.tick * 0.01 + (i * TAU) / 24;
                const inner = i % 2 === 0 ? ringRadius + 11 : ringRadius + 8;
                ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
                ctx.lineTo(Math.cos(angle) * (ringRadius + 14), Math.sin(angle) * (ringRadius + 14));
            }
            ctx.stroke();
            ctx.restore();
        }

        // Mirrored tail emitter fins (forms 4+), at the rear gold needle.
        if (idx >= 3) {
            ctx.save();
            ctx.fillStyle = '#080d24';
            ctx.strokeStyle = skin.accent;
            ctx.shadowColor = skin.accent;
            ctx.shadowBlur = 10;
            ctx.lineWidth = 1.8;
            for (const side of [-1, 1]) {
                ctx.beginPath();
                ctx.moveTo(side * halfWidth * 0.5, halfLength * 0.42);
                ctx.lineTo(side * (halfWidth + 7), halfLength * 0.74);
                ctx.lineTo(side * halfWidth * 0.18, halfLength * 0.96);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            ctx.restore();
        }

        // Wing extensions framing the hull at form 10.
        if (idx >= 9) {
            ctx.save();
            ctx.fillStyle = '#080d24';
            ctx.strokeStyle = skin.color;
            ctx.shadowColor = skin.color;
            ctx.shadowBlur = 12;
            ctx.lineWidth = 2;
            for (const side of [-1, 1]) {
                ctx.beginPath();
                ctx.moveTo(side * halfWidth * 0.6, -halfLength * 0.25);
                ctx.lineTo(side * (halfWidth + 11), halfLength * 0.16);
                ctx.lineTo(side * halfWidth * 0.55, halfLength * 0.48);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            ctx.restore();
        }

        // The double-ended diamond hull itself.
        ctx.save();
        ctx.fillStyle = '#080d24';
        ctx.strokeStyle = skin.color;
        ctx.shadowColor = skin.color;
        ctx.shadowBlur = 16 + idx * 1.5;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, -halfLength);
        ctx.lineTo(halfWidth, 0);
        ctx.lineTo(0, halfLength);
        ctx.lineTo(-halfWidth, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Clock-hand spine: cyan toward the front needle, gold toward the rear.
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#00f0ff';
        ctx.beginPath();
        ctx.moveTo(0, -halfLength + 5);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.strokeStyle = '#ffea00';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, halfLength - 5);
        ctx.stroke();

        // The single thin gold rear bezel line (present from form 1).
        ctx.strokeStyle = '#ffea00';
        ctx.shadowColor = '#ffea00';
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-halfWidth * 0.55, halfLength * 0.55);
        ctx.lineTo(halfWidth * 0.55, halfLength * 0.55);
        ctx.stroke();
        ctx.restore();

        // Emitter tips: cyan at the front needle, gold at the rear needle.
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#00f0ff';
        ctx.shadowColor = '#00f0ff';
        ctx.beginPath();
        ctx.arc(0, -halfLength + 3, 2.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffea00';
        ctx.shadowColor = '#ffea00';
        ctx.beginPath();
        ctx.arc(0, halfLength - 3, 2.5, 0, TAU);
        ctx.fill();
        ctx.restore();

        // Counter-rotating mini triangle markers riding the bezel (forms 7+).
        if (idx >= 6) {
            ctx.save();
            ctx.lineWidth = 1.5;
            for (let i = 0; i < 4; i++) {
                const angle = -this.tick * 0.025 + (i * Math.PI) / 2;
                const markerRadius = ringRadius + 2;
                const cx = Math.cos(angle) * markerRadius;
                const cy = Math.sin(angle) * markerRadius;
                const tipX = cx + Math.cos(angle) * 5;
                const tipY = cy + Math.sin(angle) * 5;
                const perpX = -Math.sin(angle) * 4;
                const perpY = Math.cos(angle) * 4;
                ctx.fillStyle = i % 2 === 0 ? '#ffea00' : '#00f0ff';
                ctx.strokeStyle = i % 2 === 0 ? '#ffea00' : '#00f0ff';
                ctx.shadowColor = ctx.fillStyle;
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.moveTo(tipX, tipY);
                ctx.lineTo(cx + perpX, cy + perpY);
                ctx.lineTo(cx - perpX, cy - perpY);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            ctx.restore();
        }

        // Vivid green core — always the boss's core green, brightest at form 10.
        const coreRadius = 3 + idx * 0.25 + Math.sin(this.tick * 0.12) * 0.7;
        ctx.save();
        ctx.fillStyle = '#00ff66';
        ctx.shadowColor = '#00ff66';
        ctx.shadowBlur = idx >= 9 ? 24 : 14;
        ctx.beginPath();
        ctx.arc(0, 0, coreRadius, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.2, coreRadius * 0.35), 0, TAU);
        ctx.fill();
        ctx.restore();

        // 3x boost: highlight the rotating bezel cannon on the outer ring,
        // with a spoke back to the core so its sweep can be timed.
        if (this.tripleShotTimer > 0 || this.tripleChance > 0) {
            const cannonX = Math.cos(this.cannonAngle) * ringRadius;
            const cannonY = Math.sin(this.cannonAngle) * ringRadius;
            ctx.save();
            ctx.strokeStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.shadowBlur = 10;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(cannonX, cannonY);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.translate(cannonX, cannonY);
            ctx.rotate(this.cannonAngle);
            ctx.fillStyle = '#080d24';
            ctx.strokeStyle = '#00ff66';
            ctx.shadowColor = '#00ff66';
            ctx.shadowBlur = this.tripleShotTimer > 0 ? 22 : 12;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, 6, 0, TAU);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffea00';
            ctx.shadowColor = '#ffea00';
            ctx.fillRect(3, -2.5, 11, 5);
            ctx.fillStyle = '#00ff66';
            ctx.beginPath();
            ctx.arc(14, 0, 3, 0, TAU);
            ctx.fill();
            ctx.restore();
        }
    }

    draw() {
        state.ctx.save();
        state.ctx.translate(this.x, this.y);
        if (this.invulnerableTimer > 0 && Math.floor(this.invulnerableTimer / 4) % 2 === 0) {
            state.ctx.globalAlpha = 0.4;
        }
        if (this.shieldTimer > 0 && this.shipType === 'destrier') {
            state.ctx.strokeStyle = '#0088ff';
            state.ctx.shadowColor = '#0088ff';
            state.ctx.shadowBlur = 18;
            state.ctx.lineWidth = 3;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, 52, 0, Math.PI * 2);
            state.ctx.stroke();
        } else if (this.shieldTimer > 0) {
            state.ctx.strokeStyle = this.shipType === 'cadran' ? '#ffea00' : '#00f0ff';
            state.ctx.shadowColor = this.shipType === 'cadran' ? '#ffea00' : '#00f0ff';
            state.ctx.shadowBlur = 18;
            state.ctx.lineWidth = 3;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, this.radius + 15, 0, Math.PI * 2);
            state.ctx.stroke();
        }
        
        const currentSkin = this.shipType === 'destrier'
            ? DESTRIER_SKINS[this.skinIndex]
            : this.shipType === 'cadran' ? CADRAN_SKINS[this.skinIndex] : SHIP_SKINS[this.skinIndex];
        if (this.shipType === 'destrier') {
            state.ctx.fillStyle = '#080d24';
            state.ctx.strokeStyle = currentSkin.color;
            state.ctx.shadowColor = currentSkin.color;
            state.ctx.shadowBlur = 16 + this.skinIndex * 1.5;
            state.ctx.lineWidth = 2.5;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, 17, 0, Math.PI * 2);
            state.ctx.fill();
            state.ctx.stroke();
            state.ctx.beginPath();
            state.ctx.rect(-39, -8, 24, 16);
            state.ctx.rect(15, -8, 24, 16);
            state.ctx.fillStyle = '#080d24';
            state.ctx.fill();
            state.ctx.stroke();
            state.ctx.fillStyle = currentSkin.accent;
            state.ctx.fillRect(-32, -19, 7, 12);
            state.ctx.fillRect(25, -19, 7, 12);
            state.ctx.fillRect(-3, -28, 6, 14);
            state.ctx.strokeStyle = currentSkin.accent;
            state.ctx.lineWidth = 1.5;
            state.ctx.beginPath();
            state.ctx.moveTo(-14, 0); state.ctx.lineTo(14, 0);
            state.ctx.moveTo(0, -15); state.ctx.lineTo(0, 10);
            if (this.skinIndex >= 3) {
                state.ctx.moveTo(-38, -5); state.ctx.lineTo(-18, 5);
                state.ctx.moveTo(18, 5); state.ctx.lineTo(38, -5);
            }
            if (this.skinIndex >= 6) state.ctx.arc(0, 0, 22, Math.PI, 0);
            state.ctx.stroke();
            state.ctx.fillStyle = currentSkin.color;
            state.ctx.shadowBlur = 12;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, 5, 0, Math.PI * 2);
            state.ctx.fill();

            if (this.laserTimer > 0) {
                state.ctx.strokeStyle = currentSkin.color;
                state.ctx.shadowColor = currentSkin.color;
                state.ctx.shadowBlur = 18;
                state.ctx.lineWidth = 12;
                state.ctx.beginPath();
                state.ctx.moveTo(0, -28);
                state.ctx.lineTo(0, -state.height);
                state.ctx.stroke();
                state.ctx.strokeStyle = '#ffffff';
                state.ctx.shadowBlur = 10;
                state.ctx.lineWidth = 3;
                state.ctx.stroke();
            }
            state.ctx.restore();
            return;
        }
        if (this.shipType === 'cadran') {
            this.drawCadranShip();
            state.ctx.restore();
            return;
        }
        const flameColor = this.rapidFireTimer > 0 ? '#ffea00' : currentSkin.color;
        const thrusterCount = this.skinIndex >= 6 ? 3 : (this.skinIndex >= 3 ? 2 : 1);
        
        state.ctx.fillStyle = flameColor;
        state.ctx.shadowColor = flameColor;
        state.ctx.shadowBlur = 12;
        
        const fH = 8 + Math.random() * 8;
        if (thrusterCount === 1) {
            state.ctx.beginPath();
            state.ctx.moveTo(-6, 14); state.ctx.lineTo(0, 14 + fH); state.ctx.lineTo(6, 14);
            state.ctx.fill();
        } else if (thrusterCount === 2) {
            state.ctx.beginPath();
            state.ctx.moveTo(-14, 14); state.ctx.lineTo(-10, 14 + fH); state.ctx.lineTo(-6, 14);
            state.ctx.moveTo(6, 14); state.ctx.lineTo(10, 14 + fH); state.ctx.lineTo(14, 14);
            state.ctx.fill();
        } else {
            state.ctx.beginPath();
            state.ctx.moveTo(-16, 14); state.ctx.lineTo(-12, 14 + fH * 0.8); state.ctx.lineTo(-8, 14);
            state.ctx.moveTo(-5, 14); state.ctx.lineTo(0, 14 + fH * 1.3); state.ctx.lineTo(5, 14);
            state.ctx.moveTo(8, 14); state.ctx.lineTo(12, 14 + fH * 0.8); state.ctx.lineTo(16, 14);
            state.ctx.fill();
        }
        
        state.ctx.fillStyle = '#080d24';
        state.ctx.strokeStyle = currentSkin.color;
        state.ctx.shadowColor = currentSkin.color;
        state.ctx.shadowBlur = 16 + this.skinIndex * 1.5;
        state.ctx.lineWidth = 2.5;
        state.ctx.beginPath();
        
        switch (this.skinIndex) {
            case 0:
                state.ctx.moveTo(0, -22);
                state.ctx.lineTo(18, 14);
                state.ctx.lineTo(6, 9);
                state.ctx.lineTo(-6, 9);
                state.ctx.lineTo(-18, 14);
                break;
            case 1:
                state.ctx.moveTo(0, -26);
                state.ctx.lineTo(12, -4);
                state.ctx.lineTo(24, 14);
                state.ctx.lineTo(0, 11);
                state.ctx.lineTo(-24, 14);
                state.ctx.lineTo(-12, -4);
                break;
            case 2:
                state.ctx.moveTo(-8, -25);
                state.ctx.lineTo(-3, -12);
                state.ctx.lineTo(0, -18);
                state.ctx.lineTo(3, -12);
                state.ctx.lineTo(8, -25);
                state.ctx.lineTo(24, 12);
                state.ctx.lineTo(0, 8);
                state.ctx.lineTo(-24, 12);
                break;
            case 3:
                state.ctx.moveTo(0, -27);
                state.ctx.lineTo(26, 2);
                state.ctx.lineTo(16, 15);
                state.ctx.lineTo(0, 9);
                state.ctx.lineTo(-16, 15);
                state.ctx.lineTo(-26, 2);
                break;
            case 4:
                state.ctx.moveTo(-10, -25);
                state.ctx.lineTo(10, -25);
                state.ctx.lineTo(26, -4);
                state.ctx.lineTo(28, 15);
                state.ctx.lineTo(12, 10);
                state.ctx.lineTo(0, 15);
                state.ctx.lineTo(-12, 10);
                state.ctx.lineTo(-28, 15);
                state.ctx.lineTo(-26, -4);
                break;
            case 5:
                state.ctx.moveTo(0, -28);
                state.ctx.lineTo(28, 6);
                state.ctx.lineTo(22, 15);
                state.ctx.lineTo(6, 6);
                state.ctx.lineTo(-6, 6);
                state.ctx.lineTo(-22, 15);
                state.ctx.lineTo(-28, 6);
                break;
            case 6:
                state.ctx.moveTo(0, -30);
                state.ctx.lineTo(12, -10);
                state.ctx.lineTo(32, 4);
                state.ctx.lineTo(22, 16);
                state.ctx.lineTo(6, 11);
                state.ctx.lineTo(-6, 11);
                state.ctx.lineTo(-22, 16);
                state.ctx.lineTo(-32, 4);
                state.ctx.lineTo(-12, -10);
                break;
            case 7:
                state.ctx.moveTo(0, -32);
                state.ctx.lineTo(16, -14);
                state.ctx.lineTo(28, 8);
                state.ctx.lineTo(14, 16);
                state.ctx.lineTo(0, 9);
                state.ctx.lineTo(-14, 16);
                state.ctx.lineTo(-28, 8);
                state.ctx.lineTo(-16, -14);
                break;
            case 8:
                state.ctx.moveTo(0, -34);
                state.ctx.lineTo(10, -14);
                state.ctx.lineTo(34, -4);
                state.ctx.lineTo(20, 16);
                state.ctx.lineTo(0, 10);
                state.ctx.lineTo(-20, 16);
                state.ctx.lineTo(-34, -4);
                state.ctx.lineTo(-10, -14);
                break;
            case 9:
                state.ctx.moveTo(0, -36);
                state.ctx.lineTo(8, -20);
                state.ctx.lineTo(24, -16);
                state.ctx.lineTo(36, 12);
                state.ctx.lineTo(16, 12);
                state.ctx.lineTo(0, 18);
                state.ctx.lineTo(-16, 12);
                state.ctx.lineTo(-36, 12);
                state.ctx.lineTo(-24, -16);
                state.ctx.lineTo(-8, -20);
                break;
        }
        
        state.ctx.closePath();
        state.ctx.fill();
        state.ctx.stroke();
        
        state.ctx.strokeStyle = currentSkin.accent;
        state.ctx.lineWidth = 1.6;
        state.ctx.beginPath();
        if (this.skinIndex >= 2) {
            state.ctx.moveTo(-10, 8); state.ctx.lineTo(0, -12); state.ctx.lineTo(10, 8);
        }
        if (this.skinIndex >= 5) {
            state.ctx.moveTo(-20, 10); state.ctx.lineTo(-8, -4);
            state.ctx.moveTo(20, 10); state.ctx.lineTo(8, -4);
        }
        if (this.skinIndex >= 8) {
            state.ctx.moveTo(-16, -10); state.ctx.lineTo(0, -26); state.ctx.lineTo(16, -10);
        }
        state.ctx.stroke();
        
        state.ctx.beginPath();
        state.ctx.arc(0, -3, 4 + Math.min(this.skinIndex * 0.4, 3), 0, Math.PI * 2);
        state.ctx.fillStyle = currentSkin.color;
        state.ctx.shadowBlur = 12;
        state.ctx.fill();
        
        state.ctx.restore();
    }
}
