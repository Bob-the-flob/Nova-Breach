import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';

// Load the browser modules without starting the UI, animation loop or update checks.
const canvas = { style: {}, getContext: () => ({}) };
globalThis.window = { innerWidth: 800, innerHeight: 600, addEventListener() {} };
globalThis.document = {
    readyState: 'loading', addEventListener() {}, querySelector: () => null,
    getElementById: id => id === 'gameCanvas' ? canvas : null
};
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: key => { store.delete(key); }
    }
});
globalThis.location = { search: '' };
mock.method(globalThis, 'setTimeout', () => {});
mock.method(globalThis, 'setInterval', () => {});
after(() => mock.restoreAll());

const {
    applyPlayerLaserDamage, getUnlockedShips, initGame, markCadranDefeated,
    startWave, triggerNova
} = await import('../src/main.js');
const { state } = await import('../src/state.js');
const { CADRAN_SKINS, CADRAN_STYLE_UPGRADE } = await import('../src/config.js');

const CADRAN_DEFEATED_KEY = 'neon_invaders_cadran_defeated';
const UNLOCKED_SHIPS_KEY = 'neon_invaders_unlocked_ships';

function angleDelta(a, b) {
    return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function bulletAngle(bullet) {
    return Math.atan2(bullet.vy, bullet.vx);
}

function makeCadranPlayer() {
    store.clear();
    localStorage.setItem(CADRAN_DEFEATED_KEY, 'true');
    state.selectedShip = 'cadran';
    initGame();
    assert.equal(state.player.shipType, 'cadran');
    state.bullets = [];
    state.enemyBullets = [];
    state.invaders = [];
    state.powerups = [];
    state.particles = [];
    state.shockwaves = [];
    return state.player;
}

function fakeInvader(x, y, hp = 999) {
    return { x, y, radius: 14, hp, maxHp: hp, type: 'scout', points: 100, color: '#00e5ff' };
}

test('defeating Le Cadran unlocks Class: Cadran and keeps earlier classes', () => {
    store.clear();
    assert.deepEqual(getUnlockedShips(), ['nova']);

    markCadranDefeated();
    assert.equal(localStorage.getItem(CADRAN_DEFEATED_KEY), 'true');
    assert.deepEqual(JSON.parse(localStorage.getItem(UNLOCKED_SHIPS_KEY)), ['nova', 'destrier', 'cadran']);
    assert.deepEqual(getUnlockedShips(), ['nova', 'destrier', 'cadran']);

    state.selectedShip = 'cadran';
    initGame();
    assert.equal(state.player.shipType, 'cadran');

    // Without the unlock recorded, a stored Cadran selection falls back to Nova.
    store.clear();
    state.selectedShip = 'cadran';
    initGame();
    assert.equal(state.player.shipType, 'nova');
});

test('cadran hull tuning: faster than Destrier, own skin progression', () => {
    const player = makeCadranPlayer();
    assert.equal(player.speed, 12);
    assert.equal(CADRAN_SKINS.length, 10);
    assert.equal(CADRAN_STYLE_UPGRADE.id, 'cadran_skin');

    player.skinIndex = 4;
    player.sweepTimer = 50;
    player.setShipType('destrier');
    assert.equal(player.speed, 10);
    assert.equal(player.sweepTimer, 0);
    player.setShipType('cadran');
    assert.equal(player.speed, 12);
    assert.equal(player.skinIndex, 4);

    CADRAN_STYLE_UPGRADE.apply(player);
    assert.equal(player.skinIndex, 5);
});

test('base attack fires opposite cyan/gold needles respecting damage and pierce', () => {
    const player = makeCadranPlayer();
    player.damageLevel = 2.5;
    player.pierceLevel = 2;
    player.autoShoot();

    assert.equal(state.bullets.length, 2);
    const [forward, backward] = state.bullets;
    assert.equal(forward.color, '#00f0ff');
    assert.ok(Math.abs(forward.vx) < 1e-9 && forward.vy < 0, 'forward needle points straight up');
    assert.equal(backward.color, '#ffea00');
    assert.ok(Math.abs(backward.vx) < 1e-9 && backward.vy > 0, 'rear needle points straight down');
    for (const bullet of state.bullets) {
        assert.equal(bullet.damage, 2.5);
        assert.equal(bullet.pierce, 2);
    }
});

test('3x boost adds a rotating bezel cannon bolt along its current angle', () => {
    const player = makeCadranPlayer();
    player.tripleShotTimer = 480;

    const seenAngles = [];
    for (let shot = 0; shot < 5; shot++) {
        const angleBefore = player.cannonAngle;
        const orbitRadius = player.cannonOrbitRadius();
        player.autoShoot();
        assert.equal(state.bullets.length, 3);
        const bolt = state.bullets[2];
        assert.equal(bolt.color, '#00ff66');
        assert.ok(Math.abs(angleDelta(bulletAngle(bolt), angleBefore)) < 1e-9);
        const muzzleDistance = Math.hypot(bolt.x - player.x, bolt.y - player.y);
        assert.ok(Math.abs(muzzleDistance - orbitRadius) < 1e-9);
        seenAngles.push(angleBefore);
        if (shot > 0) {
            assert.ok(Math.abs(angleDelta(seenAngles[shot], seenAngles[shot - 1])) > 0.05,
                'the cannon clicks to a new angle each shot cycle');
        }
        state.bullets = [];
    }

    // The cannon also sweeps continuously between shots while time passes,
    // and the passive triple upgrade triggers the same third bolt.
    const beforeUpdates = player.cannonAngle;
    state.targetX = player.x;
    state.targetY = player.y;
    for (let i = 0; i < 10; i++) player.update();
    assert.ok(Math.abs(angleDelta(player.cannonAngle, beforeUpdates)) > 0.2);

    player.tripleShotTimer = 0;
    player.tripleChance = 1;
    state.bullets = [];
    player.autoShoot();
    assert.equal(state.bullets.length, 3);
});

test('sweep grows and spins from the centre, with linear damage falloff', () => {
    const player = makeCadranPlayer();
    player.x = 400;
    player.y = 300;
    state.targetX = 400;
    state.targetY = 300;
    player.novaCharge = 100;

    triggerNova();
    assert.equal(player.sweepTimer, player.sweepDuration);
    assert.equal(player.sweepLength, player.sweepMinLength);
    assert.ok(state.shockwaves.length >= 1, 'activation throws a shockwave');

    const startSegment = player.sweepSegment();
    assert.equal(startSegment.x1, player.x);
    assert.equal(startSegment.y1, player.y);
    assert.ok(Math.abs(startSegment.x2 - player.x) < 1e-9 && startSegment.y2 < player.y);

    const startAngle = player.sweepAngle;
    // The sweep now runs its base 180 frames plus one extra semi-circuit
    // (π radians at 0.06 rad/frame) of rotation before finishing.
    const sweepFrames = 90;
    for (let i = 0; i < sweepFrames; i++) {
        player.fireTimer = 0;
        player.update();
    }
    assert.equal(player.sweepTimer, player.sweepDuration - sweepFrames);
    assert.ok(player.sweepLength > 300 && player.sweepLength < 400,
        `beam grew from ${startSegment.length} to ${player.sweepLength}`);
    assert.ok(Math.abs(angleDelta(player.sweepAngle, startAngle + sweepFrames * 0.06)) < 1e-9);

    // Park the beam pointing up with a known length, then compare falloff.
    player.sweepAngle = -Math.PI / 2;
    player.sweepLength = 400;
    const near = fakeInvader(400, 250);
    const far = fakeInvader(400, -50);
    const offBeam = fakeInvader(500, 200);
    state.invaders = [near, far, offBeam];
    applyPlayerLaserDamage();

    const nearDamage = near.hp === 999 ? 0 : 999 - near.hp;
    const farDamage = far.hp === 999 ? 0 : 999 - far.hp;
    assert.ok(nearDamage > farDamage && farDamage > 0,
        `near ${nearDamage} should beat far ${farDamage} but both should hurt`);
    assert.equal(offBeam.hp, 999);
});

test('sweep clears enemy bullets on the beam with cyan/gold sparks, no skipping', () => {
    const player = makeCadranPlayer();
    player.x = 400;
    player.y = 300;
    player.sweepTimer = 100;
    player.sweepAngle = -Math.PI / 2;
    player.sweepLength = 400;

    const onBeamA = { x: 400, y: 250, radius: 4.5 };
    const onBeamB = { x: 400, y: 150, radius: 4.5 };
    const offBeam = { x: 600, y: 150, radius: 4.5 };
    state.enemyBullets = [onBeamA, onBeamB, offBeam];
    state.particles = [];

    applyPlayerLaserDamage();
    assert.deepEqual(state.enemyBullets, [offBeam]);
    assert.ok(state.particles.length > 0);
    assert.ok(state.particles.some(p => p.color === '#00f0ff' || p.color === '#ffea00'));
});

test('sweep kills weakened invaders for score and damages bosses', () => {
    const player = makeCadranPlayer();
    player.x = 400;
    player.y = 300;
    player.sweepTimer = 100;
    player.sweepAngle = -Math.PI / 2;
    player.sweepLength = 400;

    const victim = fakeInvader(400, 250, 0.5);
    state.invaders = [victim];
    const killsBefore = state.kills;
    applyPlayerLaserDamage();
    assert.equal(state.invaders.length, 0);
    assert.equal(state.kills, killsBefore + 1);
    assert.ok(state.score > 0);

    // Against Le Cadran itself the same dispatch damages the boss.
    const cadranPlayer = makeCadranPlayer();
    startWave(45);
    const boss = state.boss;
    cadranPlayer.x = boss.x;
    cadranPlayer.y = boss.y + 232;
    cadranPlayer.sweepTimer = 100;
    cadranPlayer.sweepAngle = -Math.PI / 2;
    cadranPlayer.sweepLength = 400;
    const hpBefore = boss.hp;
    applyPlayerLaserDamage();
    assert.ok(boss.hp < hpBefore);
});

test('cadran flies the whole unlocked arena above the old midline', () => {
    const player = makeCadranPlayer();
    state.wave = 46;
    player.x = 400;
    player.y = state.height / 2;
    state.targetX = 400;
    state.targetY = player.y;
    state.keys.up = true;
    player.update();
    state.keys.up = false;
    assert.equal(player.y, state.height / 2 - player.speed);
});

test('all ten cadran forms draw cleanly, including sweep and 3x cannon', () => {
    const player = makeCadranPlayer();
    state.ctx = new Proxy({}, {
        get: () => () => {},
        set: () => true
    });
    player.sweepTimer = 100;
    player.sweepLength = 300;
    player.tripleShotTimer = 100;
    for (let form = 0; form < 10; form++) {
        player.skinIndex = form;
        assert.doesNotThrow(() => player.draw(), `form ${form + 1} should render`);
    }
    player.sweepTimer = 0;
    player.tripleShotTimer = 0;
    assert.doesNotThrow(() => player.draw());
});
