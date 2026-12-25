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

const { initGame, startWave } = await import('../src/main.js');
const { state, isScreenLimitDestroyed } = await import('../src/state.js');

function angleDelta(a, b) {
    return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function near(actual, expected) {
    assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
}

test('phase two: the hands sweep through a whole-turn boundary in both directions with their lasers', () => {
    initGame();
    startWave(45);
    const boss = state.boss;
    boss.hp = boss.maxHp * 0.4;
    boss.beginLaserSweep(true);
    // Cross a full turn just after the warning, then cross back after a chime.
    const speed = 0.027;
    boss.rotation = 2 * Math.PI - (boss.laserWarning + 5) * speed;
    boss.chimeCooldown = boss.laserWarning + 15;

    let hit = false;
    let firingFrames = 0;
    state.player.takeDamage = () => { hit = true; };
    for (let frame = 0; frame < 190; frame++) {
        const previous = boss.handSegments();
        const step = speed * boss.rotationDir;
        boss.updateMotion(true);
        const hands = boss.handSegments();
        near(angleDelta(hands[0].angle, previous[0].angle), step);
        near(angleDelta(hands[1].angle, previous[1].angle), -0.72 * step);

        // Put the player in the short hand's path. Only a visible, live beam can hit.
        state.player.x = hands[1].x + 100 * Math.cos(hands[1].angle);
        state.player.y = hands[1].y + 100 * Math.sin(hands[1].angle);
        hit = false;
        boss.updateAttacks(true);
        assert.equal(hit, boss.laserActive > 0);
        if (hit) firingFrames++;
        if (!boss.laserWarning && !boss.laserActive) continue;

        const beams = boss.laserSegments();
        assert.equal(beams.length, 2);
        beams.forEach(({ x1, y1, x2, y2 }, i) => {
            near(x1, hands[i].x);
            near(y1, hands[i].y);
            near(angleDelta(Math.atan2(y2 - y1, x2 - x1), hands[i].angle), 0);
            assert.ok(Math.hypot(x2 - x1, y2 - y1) >= Math.hypot(state.width, state.height));
        });
    }
    assert.equal(firingFrames, 110);
});

test('crossing half health during a phase-one warning does not add an unwarned beam', () => {
    initGame();
    startWave(45);
    const boss = state.boss;
    boss.beginLaserSweep(false);
    boss.hp = boss.maxHp * 0.4;
    const warningFrames = boss.laserWarning;
    for (let i = 0; i < warningFrames; i++) boss.updateAttacks(true);
    assert.ok(boss.laserActive > 0);
    assert.equal(boss.laserSegments().length, 1);
});

function checkMidline(destroyed) {
    assert.equal(isScreenLimitDestroyed(), destroyed);
    const middle = state.height / 2;
    state.player.y = middle;
    state.keys.up = true;
    state.player.update();
    state.keys.up = false;
    assert.equal(state.player.y, destroyed ? middle - state.player.speed : middle);
    assert.equal(state.targetY, state.player.y);
}

test('Cadran opens the arena on wave 45 without replaying the cut on an already broken divider', () => {
    initGame();
    startWave(44);
    checkMidline(false);
    startWave(45);
    assert.ok(state.boss.screenLimitBreakTimer > 90, 'the opening cut lasts longer than the old 90 frames');
    checkMidline(true);

    startWave(45);
    assert.equal(state.boss.screenLimitBreakTimer, 0);
});

test('late starts skip the divider even during upgrade prep; early runs restore it', () => {
    for (const wave of [46, 60]) {
        initGame(wave);
        assert.ok(state.wave < 45, 'late starts first visit earlier upgrade checkpoints');
        checkMidline(true);
    }
    initGame(1);
    checkMidline(false);
    // The wave itself must suffice, even without a recorded break in this run.
    startWave(46);
    checkMidline(true);
});
