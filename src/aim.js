// src/aim.js
// Enemy aiming helpers. Kept free of DOM/game-state imports so they can be
// unit-tested in isolation (see tests/aim.test.mjs).

const OCTANT = Math.PI / 4; // 45° — one of the 8 compass directions

// Snap the direction from (dx, dy: target minus shooter) to the nearest of the
// 8 compass directions. Each direction owns a 45° sector centred on it, so a
// target within 22.5° of straight down stays "straight down", and anything
// further off-axis becomes diagonal / sideways / upwards accordingly.
export function snapToOctant(dx, dy) {
    const angle = Math.atan2(dy, dx);
    return Math.round(angle / OCTANT) * OCTANT;
}

// Exact angle from a shooter at (fromX, fromY) to a target at (toX, toY).
// Used by the Perturbateur, whose EMP bullets always fly straight at the player.
export function aimAtTarget(fromX, fromY, toX, toY) {
    return Math.atan2(toY - fromY, toX - fromX);
}
