// src/entities/Player.js
import { state, triggerShake } from '../state.js';
import { sound } from '../audio.js';
import Bullet from './Bullet.js';
import { createParticles, updateHearts, endGame } from '../main.js';
import { DESTRIER_SKINS, RANDOM_UPGRADE_POOL, SHIP_SKINS } from '../config.js';

export default class PlayerShip {
    constructor() {
        this.x = state.width / 2;
        this.y = state.height - 52;
        this.radius = 22;
        this.shipType = state.selectedShip;
        this.speed = 10;
        this.health = 3;
        this.maxHealth = 3;
        this.invulnerableTimer = 0;
        this.fireTimer = 0;
        this.baseFireInterval = this.shipType === 'destrier' ? 16 : 11;
        this.tripleShotTimer = 0;
        this.rapidFireTimer = 0;
        this.shieldTimer = 0;
        this.empTimer = 0;
        this.skinIndex = 0;
        this.skinIndexes = { nova: 0, destrier: 0 };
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
    }

    setShipType(shipType) {
        if (shipType === this.shipType) return;
        this.skinIndexes[this.shipType] = this.skinIndex;
        this.shipType = shipType;
        this.skinIndex = this.skinIndexes[shipType];
        this.laserTimer = 0;
        const fireRateUpgrade = RANDOM_UPGRADE_POOL.find(({ id }) => id === 'fire_rate');
        if (fireRateUpgrade) fireRateUpgrade.apply(this, this.upgrades.fire_rate || 0);
        const tierEl = document.getElementById('hud-tier');
        const skins = this.shipType === 'destrier' ? DESTRIER_SKINS : SHIP_SKINS;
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
        
        const minY = state.height * 0.5;
        const maxY = state.height - 52;
        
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
            if (this.tripleShotTimer > 0) {
                state.bullets.push(new Bullet(this.x, this.y - 29, -Math.PI / 2, bulletColor, false, false, this.damageLevel * 0.75, this.pierceLevel));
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
    
    draw() {
        state.ctx.save();
        state.ctx.translate(this.x, this.y);
        if (this.invulnerableTimer > 0 && Math.floor(this.invulnerableTimer / 4) % 2 === 0) {
            state.ctx.globalAlpha = 0.4;
        }
        if (this.shieldTimer > 0 && this.shipType === 'destrier') {
            state.ctx.fillStyle = 'rgba(7, 15, 30, 0.95)';
            state.ctx.strokeStyle = DESTRIER_SKINS[this.skinIndex].color;
            state.ctx.shadowColor = DESTRIER_SKINS[this.skinIndex].color;
            state.ctx.shadowBlur = 14;
            state.ctx.lineWidth = 2;
            for (let i = 0; i < 4; i++) {
                const angle = Math.PI * i / 2 + Math.PI / 4;
                const x = Math.cos(angle) * 38;
                const y = Math.sin(angle) * 38;
                state.ctx.beginPath();
                for (let point = 0; point < 6; point++) {
                    const hexAngle = point * Math.PI / 3;
                    const hx = x + Math.cos(hexAngle) * 9;
                    const hy = y + Math.sin(hexAngle) * 9;
                    if (point === 0) state.ctx.moveTo(hx, hy);
                    else state.ctx.lineTo(hx, hy);
                }
                state.ctx.closePath();
                state.ctx.fill();
                state.ctx.stroke();
            }
        } else if (this.shieldTimer > 0) {
            state.ctx.strokeStyle = '#00f0ff';
            state.ctx.shadowColor = '#00f0ff';
            state.ctx.shadowBlur = 18;
            state.ctx.lineWidth = 3;
            state.ctx.beginPath();
            state.ctx.arc(0, 0, this.radius + 15, 0, Math.PI * 2);
            state.ctx.stroke();
        }
        
        const currentSkin = this.shipType === 'destrier' ? DESTRIER_SKINS[this.skinIndex] : SHIP_SKINS[this.skinIndex];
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
