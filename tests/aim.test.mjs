import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';

// Load the browser modules without starting the UI, animation loop or update checks.
const canvas = { style: {}, getContext: () => ({}) };
globalThis.window = { innerWidth: 800, innerHeight: 600, addEventListener() {} };
globalThis.document = {
    readyState: 'loading', addEventListener() {}, querySelector: () => null,
    getElementById: id => id === 'gameCanvas' ? canvas : null
};
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
globalThis.location = { search: '' };
mock.method(globalThis, 'setTimeout', () => {});
mock.method(globalThis, 'setInterval', () => {});
after(() => mock.restoreAll());

const { snapToOctant, aimAtTarget } = await import('../src/aim.js');
const { state } = await import('../src/state.js');
const { default: Invader } = await import('../src/entities/Invader.js');

const HALF_PI = Math.PI / 2;
const QUARTER_PI = Math.PI / 4;

function assertAngle(actual, expected, message = '') {
    const delta = Math.atan2(Math.sin(actual - expected), Math.cos(actual - expected));
    assert.ok(Math.abs(delta) < 1e-8, `${message}: expected ${expected}, got ${actual}`);
}

test('snapToOctant picks the nearest of the 8 compass directions', () => {
    const cases = [
        // [dx, dy, expected angle]
        [0, 100, HALF_PI],                      // straight below → straight down
        [10, 500, HALF_PI],                     // slightly off → still straight down
        [100, 100, QUARTER_PI],                 // diagonal down-right (canvas y grows down)
        [100, 0, 0],                            // straight right
        [-100, 0, Math.PI],                     // straight left
        [0, -100, -HALF_PI],                    // straight up
        [-100, -100, -HALF_PI - QUARTER_PI],    // diagonal up-left
        [100, -100, -QUARTER_PI],               // diagonal up-right
        [-100, 100, HALF_PI + QUARTER_PI]       // diagonal down-left
    ];
    for (const [dx, dy, expected] of cases) {
        assertAngle(snapToOctant(dx, dy), expected, `snapToOctant(${dx}, ${dy})`);
    }
});

test('snapToOctant uses 45° sectors centred on each direction', () => {
    // Just inside vs just outside the 22.5° (= QUARTER_PI / 2) boundary around straight down.
    const halfSector = QUARTER_PI / 2;
    const justInside = HALF_PI - (halfSector - 0.01);
    const justOutside = HALF_PI - (halfSector + 0.01);
    assertAngle(snapToOctant(Math.cos(justInside) * 100, Math.sin(justInside) * 100), HALF_PI, 'inside cone');
    assertAngle(
        snapToOctant(Math.cos(justOutside) * 100, Math.sin(justOutside) * 100),
        QUARTER_PI,
        'outside cone'
    );
});

test('aimAtTarget returns the exact angle to the target', () => {
    assertAngle(aimAtTarget(0, 0, 0, 100), HALF_PI);
    assertAngle(aimAtTarget(50, 20, 123, 57), Math.atan2(37, 73));
});

test('shooting enemies always fire towards the player octant', () => {
    for (const type of ['scout', 'dart', 'tank', 'splitter', 'phantom', 'healer']) {
        for (const [px, py] of [[400, 500], [600, 300], [300, 300], [400, 150]]) {
            state.width = 800;
            state.height = 600;
            state.invaders = [];
            state.enemyBullets = [];
            state.player = { x: px, y: py, radius: 12, slowAura: 0 };
            const inv = new Invader(400, 200, type, 10);
            inv.shootCooldown = 1;
            inv.update();
            assert.equal(state.enemyBullets.length, 1, `${type} should have fired`);
            const bullet = state.enemyBullets[0];
            const angle = Math.atan2(bullet.vy, bullet.vx);
            assertAngle(
                angle,
                snapToOctant(px - inv.x, py - inv.y),
                `${type} firing at player (${px}, ${py}) from (${inv.x}, ${inv.y})`
            );
        }
    }
});

test('the Perturbateur aims exactly at the player, not at an octant', () => {
    state.width = 800;
    state.height = 600;
    state.invaders = [];
    state.enemyBullets = [];
    state.player = { x: 512, y: 333, radius: 12, slowAura: 0 };
    const inv = new Invader(400, 200, 'disruptor', 10);
    inv.shootCooldown = 1;
    inv.update();
    assert.equal(state.enemyBullets.length, 1);
    const bullet = state.enemyBullets[0];
    assert.equal(bullet.isEmp, true, 'Perturbateur bullets are EMP bullets');
    const angle = Math.atan2(bullet.vy, bullet.vx);
    assertAngle(angle, aimAtTarget(inv.x, inv.y, 512, 333), 'exact aim');
});
