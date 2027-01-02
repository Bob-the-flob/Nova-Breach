// src/sapeur.js
// Sapeur — Shield Projector (wave 8 onward). A slow white/gold hexagon that
// never shields itself (nor any other Sapeur). Every 5 seconds it re-detects
// the two closest eligible allies within 160 px and alternates its single
// cyan shield between them; a lone ally in range keeps the shield. The
// projected shield behaves exactly like the tank/battery self-shield: it
// blocks ordinary bullets (and draws the same cyan ring), but not the
// Cadran laser/sweep or the NOVA special, which bypass every invader shield.
import { state } from './state.js';

export const SAPEUR_MIN_WAVE = 8;
export const SAPEUR_MAX_PER_WAVE = 4;
export const SAPEUR_RANGE = 160;
// 5 seconds at the fixed 60 simulation steps/second pace.
export const SAPEUR_SWITCH_INTERVAL = 300;

// Progressive build-up from wave 8: 1 at waves 8–9, 2 at 10–11, 3 at
// 12–13, then the cap of 4 from wave 14 onward.
export function sapeurCountForWave(wave) {
    if (!Number.isFinite(wave) || wave < SAPEUR_MIN_WAVE) return 0;
    return Math.min(
        SAPEUR_MAX_PER_WAVE,
        1 + Math.floor((wave - SAPEUR_MIN_WAVE) / 2)
    );
}

// Any invader except a Sapeur (itself or another one) can receive the
// projected shield — including tanks/battery carriers, whose own shield
// cycle keeps running independently underneath.
export function isSapeurShieldEligible(sapeur, candidate) {
    if (!sapeur || !candidate || candidate === sapeur) return false;
    if (candidate.type === 'sapeur') return false;
    return candidate.hp === undefined || candidate.hp > 0;
}

// The (up to) two closest eligible allies within range, nearest first.
export function findSapeurTargets(sapeur, invaders, range = SAPEUR_RANGE) {
    if (!sapeur || !Array.isArray(invaders)) return [];
    return invaders
        .filter((candidate) => isSapeurShieldEligible(sapeur, candidate))
        .map((candidate) => ({
            candidate,
            distance: Math.hypot(candidate.x - sapeur.x, candidate.y - sapeur.y)
        }))
        .filter(({ distance }) => distance <= range)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 2)
        .map(({ candidate }) => candidate);
}

// True while `invader` holds a live projected shield. Validation doubles as
// cleanup: a source that died, moved out of range, or whose current target
// is no longer this invader stops protecting it even if its removal site
// forgot to call releaseSapeurShield.
export function hasProjectedShield(invader) {
    const sources = invader?.projectedShieldSources;
    if (!(sources instanceof Set) || sources.size === 0) return false;
    let active = false;
    for (const source of [...sources]) {
        const valid = source
            && source.type === 'sapeur'
            && (source.hp === undefined || source.hp > 0)
            && source.projectedTarget === invader
            && Math.hypot(source.x - invader.x, source.y - invader.y) <= SAPEUR_RANGE;
        if (valid) {
            active = true;
        } else {
            sources.delete(source);
        }
    }
    return active;
}

// One shield check for every damage/draw path: the tank/battery self-shield
// or a shield projected by a Sapeur.
export function isShieldProtected(invader) {
    if (!invader) return false;
    if ((invader.type === 'tank' || invader.type === 'battery') && invader.shieldActive) {
        return true;
    }
    return hasProjectedShield(invader);
}

// Detach the Sapeur's shield from its current target (death/removal). The
// target then keeps any other Sapeur still projecting onto it.
export function releaseSapeurShield(sapeur) {
    if (!sapeur || sapeur.type !== 'sapeur') return;
    const target = sapeur.projectedTarget;
    if (target?.projectedShieldSources instanceof Set) {
        target.projectedShieldSources.delete(sapeur);
    }
    sapeur.projectedTarget = null;
}

// Per-step upkeep, called from Invader.update while the Sapeur lives.
// Drops the shield at once if its holder died, left the wave, or drifted
// out of range; the other ally only takes over at the next 5 s switch.
// Returns true when a shield was newly granted (for the ability sound).
export function updateSapeurShield(sapeur, invaders = state.invaders) {
    if (!sapeur || sapeur.type !== 'sapeur') return false;
    const list = Array.isArray(invaders) ? invaders : [];

    const current = sapeur.projectedTarget;
    if (current) {
        const valid = (current.hp === undefined || current.hp > 0)
            && current.type !== 'sapeur'
            && list.includes(current)
            && Math.hypot(current.x - sapeur.x, current.y - sapeur.y) <= SAPEUR_RANGE;
        if (!valid) releaseSapeurShield(sapeur);
    }

    sapeur.shieldSwitchTimer = (sapeur.shieldSwitchTimer || 0) - 1;
    if (sapeur.shieldSwitchTimer > 0) return false;
    sapeur.shieldSwitchTimer = SAPEUR_SWITCH_INTERVAL;

    // Alternate away from whoever last held the shield; with a fresh pair
    // (or none held before) that is simply the closest ally.
    const lastTarget = sapeur.projectedTarget || sapeur.lastShieldTarget || null;
    releaseSapeurShield(sapeur);

    const targets = findSapeurTargets(sapeur, list);
    sapeur.shieldTargets = targets;
    if (targets.length === 0) return false;

    const next = targets.find((candidate) => candidate !== lastTarget) || targets[0];
    if (!(next.projectedShieldSources instanceof Set)) {
        next.projectedShieldSources = new Set();
    }
    next.projectedShieldSources.add(sapeur);
    sapeur.projectedTarget = next;
    sapeur.lastShieldTarget = next;
    return true;
}
