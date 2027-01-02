// src/entities/Invader.js
import { state } from '../state.js';
import { sound } from '../audio.js';
import Bullet from './Bullet.js';
import { aimAtTarget, snapToOctant } from '../aim.js';
import { applyEliteBuff, ELITE_OUTLINE } from '../elite.js';
import { isShieldProtected, updateSapeurShield } from '../sapeur.js';
import { createParticles, updateHud } from '../main.js';

export default class Invader {
    constructor(x, y, type, wave, elite = false) {
        this.baseX = x;
        this.x = x;
        this.y = y;
        this.type = type;
        this.wave = wave;
        this.wobble = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.025 + Math.random() * 0.015;
        const baseDrop = 0.42 + Math.min(wave * 0.025, 0.65);
        
        switch (this.type) {
            case 'battery':
                this.radius = 23;
                this.maxHp = 4 + Math.floor(wave * 0.35);
                this.speedY = baseDrop * 0.65;
                this.color = '#d580ff';
                this.points = 320;
                this.pulse = Math.random() * Math.PI * 2;
                this.shieldActive = false;
                this.shieldCooldown = 220;
                this.shieldDuration = 0;
                break;
            case 'dart':
                this.radius = 12;
                this.maxHp = 1 + Math.floor(wave * 0.15);
                this.speedY = baseDrop * 1.35;
                this.color = '#00ffea';
                this.points = 120;
                this.dashTimer = Math.floor(Math.random() * 120) + 180;
                this.isDashing = false;
                this.dashDuration = 0;
                break;
            case 'tank':
                this.radius = 23;
                this.maxHp = 4 + Math.floor(wave * 0.35);
                this.speedY = baseDrop * 0.65;
                this.color = '#ff9900';
                this.points = 320;
                this.shieldActive = false;
                this.shieldCooldown = 220;
                this.shieldDuration = 0;
                break;
            case 'splitter':
                this.radius = 17;
                this.maxHp = 2 + Math.floor(wave * 0.22);
                this.speedY = baseDrop * 0.9;
                this.color = '#33ff55';
                this.points = 210;
                break;
            case 'mini_drone':
                this.radius = 9;
                this.maxHp = 1;
                this.speedY = baseDrop * 3.4;
                this.wobbleSpeed = 0.09;
                this.color = '#76ff03';
                this.points = 80;
                break;
            case 'disruptor':
                this.radius = 16;
                this.maxHp = 2 + Math.floor(wave * 0.25);
                this.speedY = baseDrop * 0.8;
                this.color = '#ff00aa';
                this.points = 240;
                break;
            case 'phantom':
                this.radius = 15;
                this.maxHp = 2 + Math.floor(wave * 0.2);
                this.speedY = baseDrop * 0.85;
                this.color = '#b042ff';
                this.points = 260;
                this.teleportCooldown = Math.floor(Math.random() * 90) + 190;
                break;
            case 'healer':
                this.radius = 16;
                this.maxHp = 2 + Math.floor(wave * 0.22);
                this.speedY = baseDrop * 0.75;
                this.color = '#ffff33';
                this.points = 270;
                this.healCooldown = 180;
                break;
            case 'sapeur':
                // Shield Projector: slow white hexagon, HP 3 + 0.25×wave.
                // Its shield logic lives in update() via sapeur.js; the
                // switch timer (zeroed below) makes the first update()
                // already shield the closest ally.
                this.radius = 16;
                this.maxHp = 3 + wave * 0.25;
                this.speedY = baseDrop * 0.6;
                this.color = '#ffffff';
                this.points = 300;
                this.pulse = Math.random() * Math.PI * 2;
                break;
            case 'tracker':
                this.radius = 16;
                this.maxHp = 3 + Math.floor(wave * 0.25);
                this.speed = baseDrop * 4.2;
                this.speedY = 0; 
                this.angle = Math.PI / 2;
                this.color = '#ff3300';
                this.points = 350;
                this.retreatTimer = 0;
                this.retreating = false;
                break;
            default:
                this.radius = 14;
                this.maxHp = 1 + Math.floor(wave * 0.2);
                this.speedY = baseDrop;
                this.color = '#00e5ff';
                this.points = 100;
                break;
        }
        this.hp = this.maxHp;
        // Sapeur shield bookkeeping (only meaningful for sapeurs and their
        // targets): every invader can hold projected shields, and every
        // sapeur tracks the pair it detected plus its current holder.
        this.projectedShieldSources = new Set();
        this.projectedTarget = null;
        this.lastShieldTarget = null;
        this.shieldTargets = [];
        this.shieldSwitchTimer = 0;
        this.elite = false;
        this.elitePulse = 0;
        if (elite === true) applyEliteBuff(this);
        const baseCooldown = Math.max(90, 220 - wave * 4);
        this.shootCooldown = Math.floor(Math.random() * baseCooldown) + baseCooldown;
    }

    // Tracker-style steering used by Ruche-spawned drones. The drone keeps
    // its own type/HP/speedY; speedY doubles as its homing speed.
    steerTowardsPlayer(slowFactor) {
        const homingSpeed = this.speedY || 0;
        if (this.angle === undefined) this.angle = Math.PI / 2;
        if (!state.player) {
            this.y += homingSpeed * slowFactor;
            return;
        }
        const targetAngle = Math.atan2(state.player.y - this.y, state.player.x - this.x);
        let diff = targetAngle - this.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.angle += Math.sign(diff) * Math.min(Math.abs(diff), 0.035);
        this.x += Math.cos(this.angle) * homingSpeed * slowFactor;
        this.y += Math.sin(this.angle) * homingSpeed * slowFactor;
    }

    update() {
        if (this.elite) this.elitePulse += 0.09;
        const slowFactor = state.player ? (1 - state.player.slowAura) : 1;
        const effectiveSpeedY = this.speedY * slowFactor;

        if (this.type === 'dart') {
            if (this.isDashing) {
                this.y += effectiveSpeedY * 3.0;
                this.dashDuration--;
                if (this.dashDuration <= 0) {
                    this.isDashing = false;
                    this.dashTimer = Math.floor(Math.random() * 140) + 200;
                }
            } else {
                this.y += effectiveSpeedY;
                this.dashTimer--;
                if (this.dashTimer <= 0 && this.y > 40 && this.y < state.height - 200) {
                    this.isDashing = true;
                    this.dashDuration = 22;
                    createParticles(this.x, this.y, '#00ffea', 8);
                }
            }
        } else if (this.type === 'tank' || this.type === 'battery') {
            if (!this.homing) this.y += effectiveSpeedY;
            if (this.type === 'battery') {
                this.pulse += 0.1;
            }
            if (this.shieldActive) {
                this.shieldDuration--;
                if (this.shieldDuration <= 0) {
                    this.shieldActive = false;
                    this.shieldCooldown = 260;
                }
            } else {
                this.shieldCooldown--;
                if (this.shieldCooldown <= 0) {
                    this.shieldActive = true;
                    this.shieldDuration = 120;
                    sound.playAbility();
                }
            }
        } else if (this.type === 'phantom') {
            this.y += effectiveSpeedY;
            this.teleportCooldown--;
            if (this.teleportCooldown <= 0 && this.y > 50 && this.y < state.height - 120) {
                createParticles(this.x, this.y, '#b042ff', 12);
                const shift = (Math.random() - 0.5) * 160;
                this.baseX = Math.max(this.radius + 15, Math.min(state.width - this.radius - 15, this.baseX + shift));
                createParticles(this.baseX, this.y, '#ffffff', 12);
                this.teleportCooldown = Math.floor(Math.random() * 100) + 200;
                sound.playAbility();
            }
        } else if (this.type === 'healer') {
            if (!this.homing) this.y += effectiveSpeedY;
            this.healCooldown--;
            if (this.healCooldown <= 0) {
                this.healCooldown = 200;
                let healedAny = false;
                for (let other of state.invaders) {
                    if (other !== this && Math.hypot(other.x - this.x, other.y - this.y) < 140) {
                        if (other.hp < other.maxHp) {
                            other.hp = Math.min(other.maxHp, other.hp + 1);
                            createParticles(other.x, other.y, '#ffff33', 6);
                            healedAny = true;
                        }
                    }
                }
                if (healedAny) sound.playAbility();
            }
            if (this.homing) this.steerTowardsPlayer(slowFactor);
        } else if (this.type === 'sapeur') {
            if (this.homing) {
                this.steerTowardsPlayer(slowFactor);
            } else {
                this.y += effectiveSpeedY;
            }
            this.pulse += 0.08;
            if (updateSapeurShield(this, state.invaders)) sound.playAbility();
        } else if (this.type === 'tracker' || this.homing) {
            // Ruche drones keep their own type/HP, but steer like a tracker.
            // Their tuned speedY is their homing speed (phase 3 boosts it too).
            const trackSpeed = this.type === 'tracker' ? this.speed : (this.speedY || 0);
            if (this.angle === undefined) this.angle = Math.PI / 2;
            const isOnlyEnemy = this.type === 'tracker'
                && state.invaders.length === 1 && state.trackerQueue.length === 0 && !state.waveSpawning;
            
            if (isOnlyEnemy && state.player && !this.retreating) {
                this.retreatTimer++;
                if (this.retreatTimer >= 900) {
                    this.retreating = true;
                    sound.playAbility();
                }
            } else if (this.type === 'tracker' && !isOnlyEnemy) {
                this.retreatTimer = 0;
            }

            if (this.type === 'tracker' && this.retreating) {
                this.angle = -Math.PI / 2;
                this.y -= this.speed * 2.5;
                if (Math.random() < 0.5) {
                    createParticles(this.x, this.y + this.radius, '#ffffff', 1);
                }
                
                if (this.y < -50) {
                    state.combo = 1.0;
                    state.comboTimer = 0;
                    updateHud();
                    const idx = state.invaders.indexOf(this);
                    if (idx > -1) state.invaders.splice(idx, 1);
                }
            } else if (state.player) {
                const targetAngle = Math.atan2(state.player.y - this.y, state.player.x - this.x);
                let diff = targetAngle - this.angle;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                
                this.angle += Math.sign(diff) * Math.min(Math.abs(diff), 0.035);
                this.x += Math.cos(this.angle) * trackSpeed * slowFactor;
                this.y += Math.sin(this.angle) * trackSpeed * slowFactor;
                
                if (this.type === 'tracker' && Math.random() < 0.25) {
                    createParticles(this.x, this.y, '#ff4400', 1);
                }
            } else {
                this.y += trackSpeed * slowFactor;
            }
        } else {
            this.y += effectiveSpeedY;
        }

        if (this.type !== 'tracker' && !this.homing) {
            this.wobble += this.wobbleSpeed;
            const amp = (this.type === 'mini_drone' ? 36 : 18);
            this.x = this.baseX + Math.sin(this.wobble) * amp;
        }

        const minX = this.radius + 6;
        const maxX = state.width - this.radius - 6;
        if (this.x < minX) {
            this.x = minX;
            if (this.type !== 'tracker' && !this.homing) this.baseX = minX + (this.type === 'mini_drone' ? 36 : 18);
        } else if (this.x > maxX) {
            this.x = maxX;
            if (this.type !== 'tracker' && !this.homing) this.baseX = maxX - (this.type === 'mini_drone' ? 36 : 18);
        }

        if (this.type !== 'mini_drone' && this.type !== 'tracker' && this.type !== 'battery') {
            this.shootCooldown--;
            if (this.shootCooldown <= 0 && this.y > 60 && this.y < state.height - 100) {
                // Every shooting enemy always fires towards the player's octant
                // (nearest of the 8 compass directions). The Perturbateur is the
                // exception: its EMP bullets always fly straight at the player.
                const angle = this.type === 'disruptor'
                    ? aimAtTarget(this.x, this.y, state.player.x, state.player.y)
                    : snapToOctant(state.player.x - this.x, state.player.y - this.y);

                if (this.type === 'disruptor') {
                    state.enemyBullets.push(new Bullet(this.x, this.y, angle, '#ff00aa', true, true));
                } else {
                    state.enemyBullets.push(new Bullet(this.x, this.y, angle, '#ff0055', true, false));
                }
                const baseCooldown = Math.max(90, 220 - this.wave * 4);
                this.shootCooldown = Math.floor(Math.random() * baseCooldown) + baseCooldown;
            }
        }
    }

    // Re-stroke the current shape path with the elite gold outline. Called
    // right after each hull path is filled/stroked, while it is still current.
    strokeEliteOutline() {
        if (!this.elite) return;
        state.ctx.save();
        state.ctx.strokeStyle = ELITE_OUTLINE;
        state.ctx.lineWidth = 3.2;
        state.ctx.shadowColor = ELITE_OUTLINE;
        state.ctx.shadowBlur = 9;
        state.ctx.stroke();
        state.ctx.restore();
    }

    draw() {
        state.ctx.save();
        state.ctx.translate(this.x, this.y);

        // Elites carry a slight golden aura; the body keeps its type color.
        if (this.elite) {
            const pulse = 0.72 + 0.28 * Math.sin(this.elitePulse);
            const auraRadius = this.radius * (2.1 + 0.25 * Math.sin(this.elitePulse));
            const gradient = state.ctx.createRadialGradient(0, 0, this.radius * 0.4, 0, 0, auraRadius);
            gradient.addColorStop(0, `rgba(255, 215, 0, ${(0.20 * pulse).toFixed(3)})`);
            gradient.addColorStop(0.65, `rgba(255, 215, 0, ${(0.09 * pulse).toFixed(3)})`);
            gradient.addColorStop(1, 'rgba(255, 215, 0, 0)');
            state.ctx.fillStyle = gradient;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
            state.ctx.fill();
        }

        state.ctx.strokeStyle = this.color;
        state.ctx.fillStyle = 'rgba(15, 8, 28, 0.85)';
        state.ctx.lineWidth = 2.2;
        
        if (isShieldProtected(this)) {
            state.ctx.save();
            state.ctx.strokeStyle = '#00f0ff';
            state.ctx.lineWidth = 3;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, this.radius + 9, 0, Math.PI * 2);
            state.ctx.stroke();
            state.ctx.restore();
        }
        if (this.type === 'healer') {
            state.ctx.save();
            state.ctx.strokeStyle = 'rgba(255, 255, 100, 0.35)';
            state.ctx.setLineDash([4, 4]);
            state.ctx.beginPath();
            state.ctx.arc(0, 0, 36, 0, Math.PI * 2);
            state.ctx.stroke();
            state.ctx.restore();
        }

        if (this.type === 'battery') {
            const r = this.radius;

            // Upper hull and two splitting arms
            state.ctx.shadowColor = '#d580ff';
            state.ctx.shadowBlur = 12;
            state.ctx.beginPath();
            state.ctx.moveTo(0, -r);
            state.ctx.lineTo(r * 0.85, -r * 0.35);
            state.ctx.lineTo(r * 0.9, r * 0.85);
            state.ctx.lineTo(r * 0.55, r * 0.95);
            state.ctx.lineTo(r * 0.55, -r * 0.05);
            state.ctx.lineTo(0, -r * 0.25);
            state.ctx.lineTo(-r * 0.55, -r * 0.05);
            state.ctx.lineTo(-r * 0.55, r * 0.95);
            state.ctx.lineTo(-r * 0.9, r * 0.85);
            state.ctx.lineTo(-r * 0.85, -r * 0.35);
            state.ctx.closePath();
            state.ctx.fill();
            state.ctx.stroke();
            this.strokeEliteOutline();

            // Pulsing purple rectangle held between the two arms
            const pulseScale = 1 + Math.sin(this.pulse) * 0.14;
            state.ctx.save();
            state.ctx.translate(0, r * 0.38);
            state.ctx.scale(pulseScale, pulseScale);
            state.ctx.fillStyle = '#b042ff';
            state.ctx.strokeStyle = '#ffffff';
            state.ctx.shadowColor = '#e066ff';
            state.ctx.shadowBlur = 18;
            state.ctx.lineWidth = 1.6;
            state.ctx.beginPath();
            state.ctx.rect(-r * 0.36, -r * 0.45, r * 0.72, r * 0.9);
            state.ctx.fill();
            state.ctx.stroke();
            state.ctx.restore();
        } else {
            state.ctx.beginPath();
            if (this.type === 'dart') {
                state.ctx.moveTo(0, this.radius * 1.3);
                state.ctx.lineTo(-this.radius * 0.7, -this.radius);
                state.ctx.lineTo(0, -this.radius * 0.3);
                state.ctx.lineTo(this.radius * 0.7, -this.radius);
            } else if (this.type === 'tank') {
                const r = this.radius;
                state.ctx.rect(-r, -r * 0.8, r * 2, r * 1.6);
            } else if (this.type === 'splitter') {
                state.ctx.moveTo(0, this.radius);
                state.ctx.lineTo(this.radius, 0);
                state.ctx.lineTo(0, -this.radius);
                state.ctx.lineTo(-this.radius, 0);
            } else if (this.type === 'mini_drone') {
                state.ctx.moveTo(0, this.radius);
                state.ctx.lineTo(-this.radius, -this.radius * 0.8);
                state.ctx.lineTo(this.radius, -this.radius * 0.8);
            } else if (this.type === 'disruptor') {
                const r = this.radius;
                state.ctx.moveTo(-r * 0.5, -r);
                state.ctx.lineTo(r * 0.5, -r);
                state.ctx.lineTo(r, -r * 0.3);
                state.ctx.lineTo(r * 0.5, r);
                state.ctx.lineTo(-r * 0.5, r);
                state.ctx.lineTo(-r, -r * 0.3);
            } else if (this.type === 'phantom') {
                const r = this.radius;
                state.ctx.arc(0, -r * 0.2, r * 0.8, Math.PI, 0, false);
                state.ctx.lineTo(r * 0.8, r);
                state.ctx.lineTo(0, r * 0.5);
                state.ctx.lineTo(-r * 0.8, r);
            } else if (this.type === 'healer') {
                const r = this.radius;
                const w = r * 0.6;
                state.ctx.moveTo(-w / 2, -r);
                state.ctx.lineTo(w / 2, -r);
                state.ctx.lineTo(w / 2, -w / 2);
                state.ctx.lineTo(r, -w / 2);
                state.ctx.lineTo(r, w / 2);
                state.ctx.lineTo(w / 2, w / 2);
                state.ctx.lineTo(w / 2, r);
                state.ctx.lineTo(-w / 2, r);
                state.ctx.lineTo(-w / 2, w / 2);
                state.ctx.lineTo(-r, w / 2);
                state.ctx.lineTo(-r, -w / 2);
                state.ctx.lineTo(-w / 2, -w / 2);
            } else if (this.type === 'sapeur') {
                const r = this.radius;
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 2;
                    const px = Math.cos(angle) * r;
                    const py = Math.sin(angle) * r;
                    if (i === 0) state.ctx.moveTo(px, py);
                    else state.ctx.lineTo(px, py);
                }
            } else if (this.type === 'tracker') {
                state.ctx.save();
                state.ctx.rotate(this.angle - Math.PI / 2);
                state.ctx.moveTo(0, this.radius * 1.2);
                state.ctx.lineTo(-this.radius * 0.8, -this.radius);
                state.ctx.lineTo(0, -this.radius * 0.2);
                state.ctx.lineTo(this.radius * 0.8, -this.radius);
                state.ctx.restore();
            } else {
                state.ctx.moveTo(0, this.radius);
                state.ctx.lineTo(-this.radius, -this.radius);
                state.ctx.lineTo(0, -this.radius * 0.4);
                state.ctx.lineTo(this.radius, -this.radius);
            }
            state.ctx.closePath();
            state.ctx.fill();
            state.ctx.stroke();
            this.strokeEliteOutline();

            if (this.type === 'sapeur') {
                // Gold antenna on the hexagon's top vertex, tipped with a
                // pulsing beacon, plus a smaller gold hexagon inside.
                const r = this.radius;
                const tipGlow = 0.55 + 0.45 * Math.sin(this.pulse || 0);
                state.ctx.save();
                state.ctx.strokeStyle = '#ffd700';
                state.ctx.shadowColor = '#ffd700';
                state.ctx.lineWidth = 1.6;
                state.ctx.shadowBlur = 6;
                state.ctx.globalAlpha = 0.85;
                state.ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = (Math.PI / 3) * i - Math.PI / 2;
                    const px = Math.cos(angle) * r * 0.55;
                    const py = Math.sin(angle) * r * 0.55;
                    if (i === 0) state.ctx.moveTo(px, py);
                    else state.ctx.lineTo(px, py);
                }
                state.ctx.closePath();
                state.ctx.stroke();
                state.ctx.globalAlpha = 1;
                state.ctx.lineWidth = 2.5;
                state.ctx.shadowBlur = 8;
                state.ctx.beginPath();
                state.ctx.moveTo(0, -r + 2);
                state.ctx.lineTo(0, -r - 9);
                state.ctx.stroke();
                state.ctx.fillStyle = '#ffd700';
                state.ctx.shadowBlur = 12 * tipGlow;
                state.ctx.beginPath();
                state.ctx.arc(0, -r - 11, 3, 0, Math.PI * 2);
                state.ctx.fill();
                state.ctx.restore();
            }
        }

        if (this.maxHp > 1) {
            const barW = this.radius * 2 + 4;
            const barH = 4;
            const barY = -this.radius - 9;
            state.ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            state.ctx.fillRect(-barW / 2, barY, barW, barH);
            const hpRatio = Math.max(0, this.hp / this.maxHp);
            state.ctx.fillStyle = hpRatio > 0.5 ? '#00ffaa' : (hpRatio > 0.25 ? '#ffea00' : '#ff0055');
            state.ctx.fillRect(-barW / 2, barY, barW * hpRatio, barH);
        }
        state.ctx.restore();
    }
}
