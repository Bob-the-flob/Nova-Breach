// src/help-sprites.js
// Live in-game previews for the "Comment jouer" briefing (and the ship
// picker). Instead of hand-drawn look-alikes, every <canvas data-help-sprite>
// is painted by the game's own entity draw() code — PlayerShip, Invader
// and PowerUp — so the briefing always shows exactly what the player
// sees in a run, and can never drift out of sync with the sprites.
//
// Usage: canvases carry data-help-sprite="enemy|powerup|ship" and
// data-variant="<type>" (e.g. data-variant="tank"). startHelpSprites()
// builds a real entity per canvas, sizes it for devicePixelRatio, draws
// it once immediately, then keeps it animating (thruster flicker, battery
// pulse, Cadran core…) on a single requestAnimationFrame loop while the
// screen is open. stopHelpSprites() cancels the loop; main.js calls it
// whenever the help / pre-game screen is hidden.
//
// Everything here is null-safe: without a DOM canvas or a 2d context
// (node tests, very old engines) the previews simply stay blank.

import { state } from './state.js';
import PlayerShip from './entities/Player.js';
import Invader from './entities/Invader.js';
import PowerUp from './entities/PowerUp.js';

// Bounding box of each sprite in game units, glow included, centred on
// the entity origin (cx/cy = box centre). Used only to fit the sprite
// into its canvas — the pixels themselves come from draw().
const ENEMY_EXTENTS = {
    scout: { width: 48, height: 56, cx: 0, cy: -4.5 },
    dart: { width: 36, height: 44, cx: 0, cy: 1.8 },
    tank: { width: 72, height: 72, cx: 0, cy: 0 },
    splitter: { width: 50, height: 60, cx: 0, cy: -4.5 },
    mini_drone: { width: 34, height: 34, cx: 0, cy: 0 },
    disruptor: { width: 48, height: 58, cx: 0, cy: -4.5 },
    phantom: { width: 46, height: 56, cx: 0, cy: -4.5 },
    healer: { width: 80, height: 68, cx: 0, cy: 5.5 },
    sapeur: { width: 72, height: 64, cx: 0, cy: -5 },
    tracker: { width: 48, height: 60, cx: 0, cy: -3 },
    battery: { width: 56, height: 62, cx: 0, cy: -5 }
};
const CAPSULE_EXTENT = { width: 52, height: 52, cx: 0, cy: 0 };
const BATTERY_PICKUP_EXTENT = { width: 40, height: 48, cx: 0, cy: -1.5 };
const SHIP_EXTENTS = {
    nova: { width: 52, height: 68, cx: 0, cy: 4 },
    destrier: { width: 92, height: 52, cx: 0, cy: -10 },
    cadran: { width: 42, height: 64, cx: 0, cy: 0 }
};
const FALLBACK_EXTENT = { width: 48, height: 48, cx: 0, cy: 0 };

export function getHelpSpriteExtent(kind, variant) {
    if (kind === 'enemy') return ENEMY_EXTENTS[variant] || ENEMY_EXTENTS.scout;
    if (kind === 'powerup') return variant === 'battery' ? BATTERY_PICKUP_EXTENT : CAPSULE_EXTENT;
    if (kind === 'ship') return SHIP_EXTENTS[variant] || SHIP_EXTENTS.nova;
    return FALLBACK_EXTENT;
}

// Build the real entity a preview shows, parked at the origin so its
// draw() paints around (0, 0). Global state touched by the constructors
// is restored before returning.
export function createHelpSpriteEntity(kind, variant) {
    if (kind === 'enemy') {
        const enemy = new Invader(0, 0, variant || 'scout', 1);
        // The briefing explains the cyan shield ring on tanks; show the
        // tank with its ring up so the two can be matched at a glance.
        if (variant === 'tank') enemy.shieldActive = true;
        return enemy;
    }
    if (kind === 'powerup') {
        return new PowerUp(0, 0, variant || 'triple');
    }
    if (kind === 'ship') {
        const shipType = SHIP_EXTENTS[variant] ? variant : 'nova';
        const prevShip = state.selectedShip;
        const prevWidth = state.width;
        const prevHeight = state.height;
        try {
            state.selectedShip = shipType;
            state.width = 200;
            state.height = 200;
            const ship = new PlayerShip();
            ship.x = 0;
            ship.y = 0;
            ship.skinIndex = 0;
            ship.invulnerableTimer = 0;
            ship.shieldTimer = 0;
            ship.laserTimer = 0;
            ship.sweepTimer = 0;
            return ship;
        } finally {
            state.selectedShip = prevShip;
            state.width = prevWidth;
            state.height = prevHeight;
        }
    }
    return null;
}

// Mirror the per-frame animation fields from each entity's update() so
// the previews pulse/flicker exactly like the in-game sprites.
function advanceHelpSprite(entity) {
    if (!entity) return;
    if (typeof entity.pulse === 'number') {
        entity.pulse += entity.type === 'battery' && entity.maxHp !== undefined ? 0.1 : 0.08;
    }
    if (typeof entity.tick === 'number') entity.tick += 1;
    if (typeof entity.cannonAngle === 'number') entity.cannonAngle += 0.03;
    // Invaders sway around their baseX exactly like update() does; only the
    // sway is replayed so the preview never drifts off its canvas.
    if (typeof entity.wobble === 'number' && typeof entity.wobbleSpeed === 'number'
        && entity.type !== 'tracker') {
        entity.wobble += entity.wobbleSpeed;
        const amp = entity.type === 'mini_drone' ? 36 : 18;
        entity.x = entity.baseX + Math.sin(entity.wobble) * amp;
    }
}

function drawHelpSprite(sprite) {
    const { ctx, entity, cssWidth, cssHeight, dpr, extent } = sprite;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const scale = Math.min(cssWidth / extent.width, cssHeight / extent.height);
    const prevCtx = state.ctx;
    state.ctx = ctx;
    try {
        ctx.save();
        ctx.translate(cssWidth / 2 - extent.cx * scale, cssHeight / 2 - extent.cy * scale);
        ctx.scale(scale, scale);
        entity.draw();
        ctx.restore();
    } finally {
        state.ctx = prevCtx;
    }
}

function spriteAttr(canvas, datasetKey, attribute) {
    const fromDataset = canvas.dataset?.[datasetKey];
    if (typeof fromDataset === 'string' && fromDataset) return fromDataset;
    try {
        return canvas.getAttribute?.(attribute) || '';
    } catch {
        return '';
    }
}

let activeSprites = [];
let rafId = null;
let rafRunning = false;

function scheduleFrame() {
    if (rafRunning) return;
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf !== 'function') return;
    rafRunning = true;
    rafId = raf.call(globalThis, frame);
}

function frame() {
    rafId = null;
    rafRunning = false;
    if (!activeSprites.length) return;
    for (const sprite of activeSprites) {
        advanceHelpSprite(sprite.entity);
        drawHelpSprite(sprite);
    }
    scheduleFrame();
}

// (Re)build every preview under `root` (an element, or document by
// default) and start the shared animation loop. Returns how many
// canvases are now animating.
export function startHelpSprites(root) {
    stopHelpSprites();
    const scope = root && typeof root.querySelectorAll === 'function'
        ? root
        : (typeof document !== 'undefined' ? document : null);
    if (!scope) return 0;

    let canvases = [];
    try {
        canvases = Array.from(scope.querySelectorAll('[data-help-sprite]') || []);
    } catch {
        return 0;
    }

    const dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    for (const canvas of canvases) {
        const kind = spriteAttr(canvas, 'helpSprite', 'data-help-sprite');
        const variant = spriteAttr(canvas, 'variant', 'data-variant');
        const entity = createHelpSpriteEntity(kind, variant);
        if (!entity) continue;
        let ctx = null;
        try {
            ctx = canvas.getContext?.('2d');
        } catch {
            ctx = null;
        }
        if (!ctx) continue;
        // Read the CSS size before touching the bitmap size: setting
        // canvas.width updates the width attribute, so the attribute
        // fallback must be captured first (it also covers canvases
        // measured while their screen is still hidden).
        const cssWidth = canvas.clientWidth || Number(canvas.getAttribute?.('width')) || 64;
        const cssHeight = canvas.clientHeight || Number(canvas.getAttribute?.('height')) || 64;
        const bitmapWidth = Math.round(cssWidth * dpr);
        const bitmapHeight = Math.round(cssHeight * dpr);
        if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
        if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
        const sprite = {
            canvas,
            ctx,
            entity,
            cssWidth,
            cssHeight,
            dpr,
            extent: getHelpSpriteExtent(kind, variant)
        };
        activeSprites.push(sprite);
        drawHelpSprite(sprite);
    }

    if (activeSprites.length) scheduleFrame();
    return activeSprites.length;
}

export function stopHelpSprites() {
    activeSprites = [];
    if (rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        try {
            globalThis.cancelAnimationFrame(rafId);
        } catch { /* ignore */ }
    }
    rafId = null;
    rafRunning = false;
}

export function getActiveHelpSpriteCount() {
    return activeSprites.length;
}
