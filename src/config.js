// src/config.js
import { sound } from './audio.js';
import { createParticles, updateHearts } from './main.js';

export const SHIP_SKINS = [
    { name: 'MK-I SCOUT', color: '#00f0ff', accent: '#0088ff' },
    { name: 'MK-II VIPÈRE', color: '#00ffcc', accent: '#00aa77' },
    { name: 'MK-III INTERCEPTEUR', color: '#ff00bb', accent: '#990077' },
    { name: 'MK-IV SPECTRE', color: '#b042ff', accent: '#5c10b0' },
    { name: 'MK-V CUIRASSÉ PHŒNIX', color: '#ffea00', accent: '#ff6600' },
    { name: 'MK-VI STEALTH VALKYRIE', color: '#33ff55', accent: '#009933' },
    { name: 'MK-VII CYBER TITAN', color: '#ff5500', accent: '#ff0033' },
    { name: 'MK-VIII ÉCLIPSE CHRONO', color: '#ffffff', accent: '#00f0ff' },
    { name: 'MK-IX HYPER NOVA', color: '#ff0055', accent: '#ffea00' },
    { name: 'MK-X MONARQUE DIVIN', color: '#ffd700', accent: '#ffffff' }
];

export const DESTRIER_SKINS = [
    { name: 'DESTRIER — AUBE', color: '#ff007f', accent: '#ff2a2a' },
    { name: 'DESTRIER — NÉBULEUSE', color: '#b042ff', accent: '#ff00bb' },
    { name: 'DESTRIER — AZUR', color: '#00f0ff', accent: '#0088ff' },
    { name: 'DESTRIER — SOLAIRE', color: '#ffea00', accent: '#ff6600' },
    { name: 'DESTRIER — TOXIQUE', color: '#55ff77', accent: '#00aa55' },
    { name: 'DESTRIER — SPECTRE', color: '#b9c9ff', accent: '#6677ff' },
    { name: 'DESTRIER — BRAISE', color: '#ff6633', accent: '#ff0055' },
    { name: 'DESTRIER — GLACIER', color: '#ffffff', accent: '#00f0ff' },
    { name: 'DESTRIER — ÉCLIPSE', color: '#ff00bb', accent: '#ffea00' },
    { name: 'DESTRIER — MONARQUE', color: '#ffd700', accent: '#ffffff' }
];

export const STYLE_UPGRADE = {
    id: 'ship_skin',
    name: 'Style & Évolution Châssis',
    icon: '✨',
    baseDesc: 'Fait évoluer le châssis, la signature néon et les réacteurs',
    getDesc: (currentLvl) => {
        if (currentLvl >= SHIP_SKINS.length - 1) {
            return `Niveau Max atteint : ${SHIP_SKINS[SHIP_SKINS.length - 1].name} (Suprématie totale)`;
        }
        const next = SHIP_SKINS[currentLvl + 1];
        return `Évolution vers [${next.name}] : Châssis blindé néon + Ailes vectorielles`;
    },
    apply: (player) => {
        if (player && player.skinIndex < SHIP_SKINS.length - 1) {
            player.skinIndex++;
            const tierEl = document.getElementById('hud-tier');
            if (tierEl) tierEl.textContent = SHIP_SKINS[player.skinIndex].name;
            sound.playLevelUp();
            createParticles(player.x, player.y, SHIP_SKINS[player.skinIndex].color, 45);
        }
    }
};

// Class: Cadran — the timepiece hull taken from Le Cadran (Wave 45 boss).
// The palette stays locked to the boss's gold / cyan / core-green identity;
// the ten forms only shift which of those three colours leads.
export const CADRAN_SKINS = [
    { name: 'CADRAN — AIGUILLE', color: '#00f0ff', accent: '#ffea00' },
    { name: 'CADRAN — BALANCIER', color: '#00f0ff', accent: '#00ff66' },
    { name: 'CADRAN — MINUTE', color: '#ffea00', accent: '#00f0ff' },
    { name: 'CADRAN — HEURE', color: '#ffea00', accent: '#00ff66' },
    { name: 'CADRAN — PENDULE', color: '#00ff66', accent: '#ffea00' },
    { name: 'CADRAN — ASTROLABE', color: '#00f0ff', accent: '#ffea00' },
    { name: 'CADRAN — ZODIAQUE', color: '#ffea00', accent: '#00f0ff' },
    { name: 'CADRAN — ORRERIE', color: '#00ff66', accent: '#00f0ff' },
    { name: 'CADRAN — ÉTERNEL', color: '#ffd700', accent: '#00f0ff' },
    { name: 'CADRAN — MONARQUE TEMPOREL', color: '#ffea00', accent: '#00ff66' }
];

export const DESTRIER_STYLE_UPGRADE = {
    id: 'destrier_skin',
    name: 'Style du Destrier',
    icon: '✨',
    getDesc: (currentLvl) => currentLvl >= DESTRIER_SKINS.length - 1
        ? `Style maximum atteint : ${DESTRIER_SKINS[DESTRIER_SKINS.length - 1].name}`
        : `Style suivant : ${DESTRIER_SKINS[currentLvl + 1].name}`,
    apply: (player) => {
        if (player && player.skinIndex < DESTRIER_SKINS.length - 1) {
            player.skinIndex++;
            const tierEl = document.getElementById('hud-tier');
            if (tierEl) tierEl.textContent = DESTRIER_SKINS[player.skinIndex].name;
            sound.playLevelUp();
            createParticles(player.x, player.y, DESTRIER_SKINS[player.skinIndex].color, 45);
        }
    }
};

export const CADRAN_STYLE_UPGRADE = {
    id: 'cadran_skin',
    name: 'Style du Cadran',
    icon: '✨',
    getDesc: (currentLvl) => currentLvl >= CADRAN_SKINS.length - 1
        ? `Style maximum atteint : ${CADRAN_SKINS[CADRAN_SKINS.length - 1].name}`
        : `Style suivant : ${CADRAN_SKINS[currentLvl + 1].name}`,
    apply: (player) => {
        if (player && player.skinIndex < CADRAN_SKINS.length - 1) {
            player.skinIndex++;
            const tierEl = document.getElementById('hud-tier');
            if (tierEl) tierEl.textContent = CADRAN_SKINS[player.skinIndex].name;
            sound.playLevelUp();
            createParticles(player.x, player.y, CADRAN_SKINS[player.skinIndex].color, 45);
        }
    }
};

export const RANDOM_UPGRADE_POOL = [
    {
        id: 'fire_rate',
        name: 'Cadence Accélérée',
        icon: '⚡',
        baseDesc: 'Réduit le délai entre chaque tir',
        getDesc: (lvl) => `Augmente la cadence de tir de ${(lvl * 8)}%`,
        apply: (player, lvl) => {
            const baseInterval = player.shipType === 'destrier' ? 16 : player.shipType === 'cadran' ? 13 : 11;
            const minInterval = player.shipType === 'destrier' ? 8 : player.shipType === 'cadran' ? 6 : 5;
            player.baseFireInterval = Math.max(minInterval, baseInterval - Math.floor(lvl * 0.7));
        }
    },
    {
        id: 'bullet_pierce',
        name: 'Perforation Plasma',
        icon: '🗡️',
        baseDesc: 'Les tirs traversent un ennemi supplémentaire',
        getDesc: (lvl) => `Chaque laser traverse jusqu'à ${lvl + 1} cibles`,
        apply: (player, lvl) => { player.pierceLevel = lvl; }
    },
    {
        id: 'bullet_damage',
        name: 'Lasers Lourds',
        icon: '💥',
        baseDesc: 'Augmente la puissance des tirs',
        getDesc: (lvl) => `Dégâts accrus : ${1 + +(lvl * 0.45).toFixed(2)} dégâts par tir`,
        apply: (player, lvl) => { player.damageLevel = 1 + lvl * 0.45; }
    },
    {
        id: 'thruster_speed',
        name: 'Propulsion Cyber',
        icon: '🚀',
        baseDesc: 'Augmente la vitesse de déplacement',
        getDesc: (lvl) => `Mobilité accrue de +${lvl * 15}%`,
        apply: (player, lvl) => {
            const baseSpeed = player.baseSpeed ?? (player.shipType === 'cadran' ? 12 : 10);
            player.speed = baseSpeed + lvl * 1.5;
        }
    },
    {
        id: 'hull_repair',
        name: 'Régénération Coque',
        icon: '💖',
        baseDesc: 'Répare 1 PV et augmente la santé max si plein',
        getDesc: (lvl) => `Restaure 1 cœur et renforce le bouclier max (+${lvl})`,
        apply: (player, lvl) => {
            if (player.health < player.maxHealth) {
                player.health++;
            } else {
                player.maxHealth++;
                player.health = player.maxHealth;
            }
            updateHearts();
        }
    },
    {
        id: 'perm_spread',
        name: 'Canon Triple Passif',
        icon: '🔱',
        baseDesc: 'Chance d’activer des canons latéraux à chaque tir',
        getDesc: (lvl) => `${Math.min(75, lvl * 14)}% de chance de tir triple à chaque salve`,
        apply: (player, lvl) => { player.tripleChance = Math.min(0.75, lvl * 0.14); }
    },
    {
        id: 'nova_flow',
        name: 'Traqueur de Batteries',
        icon: '🔮',
        baseDesc: 'Augmente légèrement la fréquence d’apparition des transporteurs de batterie',
        getDesc: (lvl) => `Probabilité d'apparition de Batteries accrue de +${Math.min(35, lvl * 5)}%`,
        apply: (player, lvl) => { player.batterySpawnBonus = Math.min(0.35, lvl * 0.05); }
    },
    {
        id: 'emp_aura',
        name: 'Ralentisseur Graviton',
        icon: '🌀',
        baseDesc: 'Ralentit la chute des envahisseurs',
        getDesc: (lvl) => `Vitesse de descente ennemie réduite de ${Math.min(45, lvl * 9)}%`,
        apply: (player, lvl) => { player.slowAura = Math.min(0.45, lvl * 0.09); }
    },
    {
        id: 'energy_shield',
        name: 'Dôme Protecteur',
        icon: '🛡️',
        baseDesc: 'Restaure une barrière d’énergie périodiquement',
        getDesc: (lvl) => `Barrière protectrice restaurée toutes les ${Math.max(10, 24 - lvl * 3)}s`,
        apply: (player, lvl) => { player.passiveShieldInterval = Math.max(600, (24 - lvl * 3) * 60); }
    },
    {
        id: 'hyper_combo',
        name: 'Aimant Cyber-Combo',
        icon: '💎',
        baseDesc: 'Maintient le multiplicateur combo actif plus longtemps',
        getDesc: (lvl) => `Durée du multiplicateur combo augmentée de +${lvl * 40}%`,
        apply: (player, lvl) => { player.comboBonusTime = lvl * 60; }
    }
];
