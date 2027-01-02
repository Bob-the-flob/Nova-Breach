// src/elite.js
// Elite variants — from wave 5 onward, any non-boss enemy can spawn as an
// elite: ×1.5 HP, +10% speed, +50% score, a gold outline and a slight golden
// aura. Elites add no new behavior; they only rescale existing stats.

export const ELITE_MIN_WAVE = 5;
export const ELITE_CHANCE = 0.065; // 6.5%, within the requested 5–8% band
export const ELITE_HP_MULT = 1.5;
export const ELITE_SPEED_MULT = 1.1;
export const ELITE_SCORE_MULT = 1.5;
export const ELITE_OUTLINE = '#ffd700';

// Each enemy rolls independently. Keeping the chance fixed also avoids
// consuming extra random values that other spawn systems use for placement.
export function rollElite(wave) {
    return Number.isFinite(wave) && wave >= ELITE_MIN_WAVE && Math.random() < ELITE_CHANCE;
}

// Apply the elite multipliers to a fully constructed invader. Call this after
// any spawn-specific tuning so ×1.5 HP applies to the final max HP (La Ruche
// overrides drone HP after the constructor runs). The guard makes this safe
// to reuse if a spawn path has already applied the buff.
export function applyEliteBuff(invader) {
    if (invader.elite === true) return invader;
    invader.elite = true;
    invader.maxHp *= ELITE_HP_MULT;
    invader.hp = invader.maxHp;
    invader.points *= ELITE_SCORE_MULT;
    if (Number.isFinite(invader.speedY)) invader.speedY *= ELITE_SPEED_MULT;
    if (Number.isFinite(invader.speed)) invader.speed *= ELITE_SPEED_MULT;
    invader.elitePulse = 0;
    return invader;
}
