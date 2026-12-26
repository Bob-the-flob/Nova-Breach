// src/state.js

export const GameState = {
    MENU: 0,
    PLAYING: 1,
    UPGRADING: 2,
    GAMEOVER: 3,
    PAUSED: 4,
    BOSS_FIGHT: 5,
    BOSS_CUTSCENE: 6,
    BOSS_REWARDS: 7
};

export const state = {
    current: GameState.MENU,
    pausedFromState: null,
    
    // Canvas & Screen
    canvas: null,
    ctx: null,
    width: window.innerWidth || 800,
    height: window.innerHeight || 600,
    dpr: 1,
    
    // Inputs
    keys: { left: false, right: false, up: false, down: false },
    isTouching: false,
    targetX: (window.innerWidth || 800) / 2,
    targetY: (window.innerHeight || 600) - 52,
    lastTouchX: 0,
    lastTouchY: 0,
    touchControlMode: localStorage.getItem('neon_invaders_touch_control') === 'joystick' ? 'joystick' : 'drag',
    
    // Game Entities
    player: null,
    selectedShip: localStorage.getItem('neon_invaders_selected_ship') === 'destrier'
        ? 'destrier'
        : localStorage.getItem('neon_invaders_selected_ship') === 'cadran' ? 'cadran' : 'nova',
    bullets: [],
    enemyBullets: [],
    invaders: [],
    powerups: [],
    particles: [],
    shockwaves: [],
    warnings: [],
    trackerQueue: [],
    
    // Progress & Stats
    score: 0,
    combo: 1.0,
    comboTimer: 0,
    // Game speed multiplier (0.25x – 4x). 1.0 = normal 60fps-equivalent pace.
    // Score is scaled by this multiplier so faster runs earn more points.
    gameSpeed: 1.0,
    wave: 1,
    developerMode: false,
    developerStartWave: 1,
    kills: 0,
    shake: 0,
    waveSpawning: false,
    highScore: parseInt(localStorage.getItem('neon_invaders_high') || '0', 10),
    
    // Boss State
    totalPlaySeconds: 0,
    bossActive: false,
    boss: null,
    cadranScreenLimitDestroyed: false,
    bossRewardStage: 0,
    victoryBossType: null,
    finalVictory: false,
    victoryCutsceneTimer: 0
};

// Cadran shatters the mid-screen limit for good: from this wave on, the
// playfield is never split in half again (even on a fresh run starting there).
export const SCREEN_LIMIT_BREAK_WAVE = 46;

export function isScreenLimitDestroyed() {
    return state.cadranScreenLimitDestroyed || state.wave >= SCREEN_LIMIT_BREAK_WAVE;
}

export function triggerShake(amt) {
    state.shake = Math.max(state.shake, amt);
}
