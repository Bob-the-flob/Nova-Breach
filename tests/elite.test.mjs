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

const { initGame, startWave, spawnSplitterDrones } = await import('../src/main.js');
const { state } = await import('../src/state.js');
const { default: Invader } = await import('../src/entities/Invader.js');
const { updateRucheFight } = await import('../src/bosses/Ruche.js');
const { ELITE_CHANCE, ELITE_OUTLINE, rollElite } = await import('../src/elite.js');

function assertClose(actual, expected, message = '') {
    assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: expected ${expected}, got ${actual}`);
}

test('elite rolls begin at wave 5 and use a chance inside the requested band', (t) => {
    let random = 0.999;
    t.mock.method(Math, 'random', () => random);
    assert.ok(ELITE_CHANCE >= 0.05 && ELITE_CHANCE <= 0.08);
    assert.equal(rollElite(4), false);
    assert.equal(rollElite(5), false);
    random = 0;
    assert.equal(rollElite(5), true);
    assert.equal(rollElite(60), true);
});

test('every enemy type keeps its color and receives the elite stat multipliers', () => {
    for (const type of ['scout', 'dart', 'tank', 'splitter', 'mini_drone', 'disruptor', 'phantom', 'healer', 'sapeur', 'tracker', 'battery']) {
        const normal = new Invader(400, 200, type, 10);
        const elite = new Invader(400, 200, type, 10, true);
        assert.equal(elite.elite, true, type);
        assert.equal(elite.color, normal.color, `${type} keeps its body color`);
        assert.equal(elite.maxHp, normal.maxHp * 1.5, `${type} HP`);
        assert.equal(elite.hp, elite.maxHp, `${type} starts at full elite HP`);
        assert.equal(elite.speedY, normal.speedY * 1.1, `${type} vertical speed`);
        assert.equal(elite.points, normal.points * 1.5, `${type} score`);
        if (type === 'tracker') assert.equal(elite.speed, normal.speed * 1.1, 'tracker homing speed');
    }
});

test('only elite splitters pass elite status to their mini drones', (t) => {
    t.mock.method(Math, 'random', () => 0);
    state.wave = 10;
    state.invaders = [];
    const normalSplitter = new Invader(400, 200, 'splitter', 10, false);
    const normalDrones = spawnSplitterDrones(normalSplitter);
    assert.equal(normalDrones.length, 2);
    for (const drone of normalDrones) {
        assert.equal(drone.elite, false, 'a normal splitter never rolls an elite mini');
        assert.equal(drone.maxHp, 1);
        assert.equal(drone.points, 80);
    }

    state.invaders = [];
    const eliteSplitter = new Invader(400, 200, 'splitter', 10, true);
    const eliteDrones = spawnSplitterDrones(eliteSplitter);
    assert.equal(eliteDrones.length, 2);
    const normalMini = new Invader(400, 200, 'mini_drone', 10);
    for (const drone of eliteDrones) {
        assert.equal(drone.elite, true);
        assert.equal(drone.maxHp, normalMini.maxHp * 1.5);
        assert.equal(drone.speedY, normalMini.speedY * 1.1);
        assert.equal(drone.points, normalMini.points * 1.5);
    }
});

test('wave spawns respect the wave-5 elite threshold', (t) => {
    let random = 0.999;
    t.mock.method(Math, 'random', () => random);
    initGame();
    state.invaders = [];
    startWave(4);
    assert.ok(state.invaders.length > 0);
    assert.ok(state.invaders.every(invader => invader.elite === false));

    state.invaders = [];
    random = 0;
    startWave(5);
    assert.ok(state.invaders.length > 0);
    assert.ok(state.invaders.every(invader => invader.elite === true));
});

test('elite rendering keeps the body color and adds a gold aura and outline', () => {
    const strokeStyles = [];
    const gradientStops = [];
    const gradient = { addColorStop: (...args) => gradientStops.push(args) };
    const ctx = new Proxy({}, {
        get(target, prop) {
            if (prop === 'createRadialGradient') return () => gradient;
            if (prop in target) return target[prop];
            return () => {};
        },
        set(target, prop, value) {
            if (prop === 'strokeStyle') strokeStyles.push(value);
            target[prop] = value;
            return true;
        }
    });
    const previousCtx = state.ctx;
    state.ctx = ctx;
    try {
        const normal = new Invader(400, 200, 'scout', 10);
        const elite = new Invader(400, 200, 'scout', 10, true);
        elite.draw();
        assert.ok(strokeStyles.includes(normal.color), 'the original body stroke is still used');
        assert.ok(strokeStyles.includes(ELITE_OUTLINE), 'the elite hull gets a gold outline');
        assert.ok(gradientStops.some(([, color]) => color.includes('255, 215, 0')), 'the aura is golden');
    } finally {
        state.ctx = previousCtx;
    }
});

test('Ruche splitter deaths inherit elite status from the parent only', (t) => {
    t.mock.method(Math, 'random', () => 0);
    const killSplitter = (elite) => {
        initGame();
        startWave(60);
        const boss = state.boss;
        boss.introTimer = 0;
        for (let i = 0; i < 3; i++) boss.damageCell(boss.cells[i], boss.cells[i].maxHp);
        updateRucheFight();
        state.invaders = [];
        state.player = null;
        boss.introTimer = 100;
        const splitter = boss.spawnDrone('splitter', 400, 400, false, elite);
        splitter.hp = 0.1;
        state.bullets = [{ x: 400, y: 400, radius: 5, damage: 1, pierce: 0, life: 100, update() {} }];
        state.enemyBullets = [];
        state.powerups = [];
        updateRucheFight();
        return state.invaders.filter(invader => invader.type === 'mini_drone');
    };

    const normalDrones = killSplitter(false);
    assert.equal(normalDrones.length, 2);
    assert.ok(normalDrones.every(drone => drone.elite === false));
    const eliteDrones = killSplitter(true);
    assert.equal(eliteDrones.length, 2);
    assert.ok(eliteDrones.every(drone => drone.elite === true));
});

test('Ruche hatches normal minis while its ordinary summons can be elite', (t) => {
    t.mock.method(Math, 'random', () => 0);
    initGame();
    startWave(60);
    const boss = state.boss;
    boss.introTimer = 0;
    state.invaders = [];
    const nursery = boss.cells.find(cell => cell.role === 'couvain' && cell.hp > 0);
    assert.equal(boss.tryHatchFromCell(nursery), true);
    assert.equal(state.invaders.length, 3);
    for (const drone of state.invaders) {
        assert.equal(drone.type, 'mini_drone');
        assert.equal(drone.elite, false, 'directly hatched minis never roll elite');
        assert.equal(drone.maxHp, 1);
        assertClose(drone.speedY, 2.1);
    }

    state.invaders = [];
    const summoned = boss.spawnDrone('splitter', 400, 200, false);
    assert.equal(summoned.elite, true, 'Ruche boss minions are eligible');
    assert.equal(summoned.maxHp, 12, 'the elite multiplier applies after Ruche tuning');
    assert.equal(summoned.hp, 12);
    assertClose(summoned.speedY, 0.95 * 1.1);
    assert.equal(summoned.points, 315);
    assert.equal(summoned.color, '#33ff55');
});
