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
const { state } = await import('../src/state.js');
const { default: Invader } = await import('../src/entities/Invader.js');
const { updateRucheFight } = await import('../src/bosses/Ruche.js');
const { createHelpSpriteEntity, getHelpSpriteExtent } = await import('../src/help-sprites.js');
const {
    SAPEUR_MAX_PER_WAVE,
    SAPEUR_RANGE,
    SAPEUR_SWITCH_INTERVAL,
    findSapeurTargets,
    hasProjectedShield,
    isShieldProtected,
    releaseSapeurShield,
    sapeurCountForWave,
    updateSapeurShield
} = await import('../src/sapeur.js');

function assertClose(actual, expected, message = '') {
    assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: expected ${expected}, got ${actual}`);
}

test('sapeur stats follow the spec: slow 0.6x drop and HP 3 + 0.25xwave', () => {
    const wave8 = new Invader(400, 200, 'sapeur', 8);
    const baseDrop8 = 0.42 + Math.min(8 * 0.025, 0.65);
    assert.equal(wave8.maxHp, 5);
    assert.equal(wave8.hp, 5);
    assertClose(wave8.speedY, baseDrop8 * 0.6, 'wave 8 drop');
    assert.equal(wave8.color, '#ffffff', 'white hull');
    assert.equal(wave8.radius, 16);
    assert.equal(wave8.points, 300);

    assert.equal(new Invader(400, 200, 'sapeur', 9).maxHp, 5.25);
    assert.equal(new Invader(400, 200, 'sapeur', 12).maxHp, 6);
    assert.equal(new Invader(400, 200, 'sapeur', 16).maxHp, 7);

    const normal = new Invader(400, 200, 'sapeur', 8);
    const elite = new Invader(400, 200, 'sapeur', 8, true);
    assert.equal(elite.color, normal.color, 'elite keeps the white/gold identity');
    assert.equal(elite.maxHp, normal.maxHp * 1.5);
    assertClose(elite.speedY, normal.speedY * 1.1, 'elite drop');
    assert.equal(elite.points, normal.points * 1.5);
});

test('per-wave sapeur count builds up every two waves from wave 8, capped at 4', () => {
    assert.equal(sapeurCountForWave(7), 0);
    assert.equal(sapeurCountForWave(8), 1);
    assert.equal(sapeurCountForWave(9), 1);
    assert.equal(sapeurCountForWave(10), 2);
    assert.equal(sapeurCountForWave(11), 2);
    assert.equal(sapeurCountForWave(12), 3);
    assert.equal(sapeurCountForWave(13), 3);
    assert.equal(sapeurCountForWave(14), 4);
    assert.equal(sapeurCountForWave(20), SAPEUR_MAX_PER_WAVE);
    assert.equal(sapeurCountForWave(1000), SAPEUR_MAX_PER_WAVE);
});

test('wave spawns respect the ramp and never exceed 4 sapeurs', (t) => {
    t.mock.method(Math, 'random', () => 0.999);
    initGame();
    for (const [wave, expected] of [[7, 0], [8, 1], [9, 1], [10, 2], [11, 2], [12, 3], [13, 3], [14, 4], [20, 4]]) {
        state.invaders = [];
        startWave(wave);
        assert.equal(
            state.invaders.filter((invader) => invader.type === 'sapeur').length,
            expected,
            `wave ${wave}`
        );
    }
});

test('target detection picks the 2 closest eligible allies within 160 px', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const otherSapeur = new Invader(430, 300, 'sapeur', 10);
    const closest = new Invader(400, 360, 'scout', 10); // 60 px
    const second = new Invader(470, 300, 'tank', 10); // 70 px
    const third = new Invader(400, 200, 'scout', 10); // 100 px, in range but not in pair
    const far = new Invader(400, 470, 'scout', 10); // 170 px, out of range
    const dead = new Invader(410, 300, 'scout', 10); // 10 px but destroyed
    dead.hp = 0;
    const invaders = [sapeur, otherSapeur, third, far, dead, second, closest];

    assert.deepEqual(findSapeurTargets(sapeur, invaders), [closest, second]);
    assert.ok(!findSapeurTargets(sapeur, invaders).includes(otherSapeur), 'sapeurs are never eligible');
    assert.equal(SAPEUR_RANGE, 160);
});

test('the shield alternates between the pair every 5 seconds (300 steps)', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const closest = new Invader(400, 360, 'tank', 10);
    const second = new Invader(470, 300, 'scout', 10);
    const invaders = [sapeur, closest, second];

    // The constructor zeroes the timer, so the first upkeep already shields
    // the closest ally.
    assert.equal(updateSapeurShield(sapeur, invaders), true);
    assert.equal(sapeur.projectedTarget, closest);
    assert.equal(hasProjectedShield(closest), true);
    assert.equal(hasProjectedShield(second), false);
    assert.equal(isShieldProtected(closest), true);

    for (let i = 0; i < SAPEUR_SWITCH_INTERVAL - 1; i++) updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, closest, 'still on the first ally just before 5 s');

    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, second, 'switches to the other ally at 5 s');
    assert.equal(hasProjectedShield(closest), false);
    assert.equal(hasProjectedShield(second), true);

    sapeur.shieldSwitchTimer = 1;
    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, closest, 'alternates back to the first ally');
});

test('a lone ally in range keeps the shield across switches', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const tank = new Invader(400, 350, 'tank', 10);
    const farSapeur = new Invader(430, 300, 'sapeur', 10);
    const invaders = [sapeur, tank, farSapeur];

    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, tank);

    sapeur.shieldSwitchTimer = 1;
    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, tank, 'no second ally to alternate to');
    assert.equal(hasProjectedShield(farSapeur), false, 'the other sapeur stays unshielded');
});

test('a shielded ally that drifts out of range (or dies) loses the shield at once', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const closest = new Invader(400, 360, 'scout', 10);
    const second = new Invader(470, 300, 'scout', 10);
    const invaders = [sapeur, closest, second];

    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, closest);

    closest.y = 300 + SAPEUR_RANGE + 1; // drifts out of projector range
    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, null, 'shield drops immediately, no early handover');
    assert.equal(hasProjectedShield(closest), false);
    assert.equal(hasProjectedShield(second), false, 'the other ally waits for the next switch');

    sapeur.shieldSwitchTimer = 1;
    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, second, 'next switch re-detects the pair in range');

    second.hp = 0;
    updateSapeurShield(sapeur, invaders);
    assert.equal(sapeur.projectedTarget, null, 'a destroyed holder drops the shield');
});

test('no eligible ally means no shield, and a sapeur is never shielded', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const otherSapeur = new Invader(430, 300, 'sapeur', 10);
    const invaders = [sapeur, otherSapeur];

    updateSapeurShield(sapeur, invaders);
    updateSapeurShield(otherSapeur, invaders);
    assert.equal(sapeur.projectedTarget, null);
    assert.equal(otherSapeur.projectedTarget, null);
    assert.equal(isShieldProtected(sapeur), false);
    assert.equal(isShieldProtected(otherSapeur), false);
});

test('projected shield stacks on tanks independently of their self-shield cycle', () => {
    const sapeur = new Invader(400, 300, 'sapeur', 10);
    const tank = new Invader(400, 350, 'tank', 10);
    const invaders = [sapeur, tank];

    assert.equal(isShieldProtected(tank), false);
    tank.shieldActive = true;
    assert.equal(isShieldProtected(tank), true, 'own cyan shield still protects');
    tank.shieldActive = false;

    updateSapeurShield(sapeur, invaders);
    assert.equal(tank.shieldActive, false, 'projected shield does not touch the self-shield cycle');
    assert.equal(isShieldProtected(tank), true, 'projected shield protects on its own');
});

test('releasing or losing a sapeur drops only its own shield', () => {
    const sapeurA = new Invader(400, 300, 'sapeur', 10);
    const sapeurB = new Invader(480, 300, 'sapeur', 10);
    const scout = new Invader(440, 300, 'scout', 10); // closest ally of both sapeurs
    const invaders = [sapeurA, sapeurB, scout];

    updateSapeurShield(sapeurA, invaders);
    updateSapeurShield(sapeurB, invaders);
    assert.equal(scout.projectedShieldSources.size, 2);
    assert.equal(hasProjectedShield(scout), true);

    releaseSapeurShield(sapeurA);
    assert.equal(hasProjectedShield(scout), true, 'still covered by the second sapeur');

    sapeurB.hp = 0; // destroyed without an explicit release
    assert.equal(hasProjectedShield(scout), false, 'a dead projector stops protecting');
});

test('sapeur rendering is a white hexagon with a gold antenna; holders draw the cyan ring', () => {
    const strokeStyles = [];
    const fillStyles = [];
    const gradient = { addColorStop() {} };
    const ctx = new Proxy({}, {
        get(target, prop) {
            if (prop === 'createRadialGradient') return () => gradient;
            return () => {};
        },
        set(target, prop, value) {
            if (prop === 'strokeStyle') strokeStyles.push(value);
            if (prop === 'fillStyle') fillStyles.push(value);
            target[prop] = value;
            return true;
        }
    });
    const previousCtx = state.ctx;
    state.ctx = ctx;
    try {
        const sapeur = new Invader(400, 300, 'sapeur', 10);
        const scout = new Invader(400, 360, 'scout', 10);
        state.invaders = [sapeur, scout];
        updateSapeurShield(sapeur, state.invaders);

        sapeur.draw();
        assert.ok(strokeStyles.includes('#ffffff'), 'white hull stroke');
        assert.ok(strokeStyles.includes('#ffd700'), 'gold antenna/accent stroke');
        assert.ok(fillStyles.includes('#ffd700'), 'gold antenna tip');

        strokeStyles.length = 0;
        scout.draw();
        assert.ok(strokeStyles.includes('#00f0ff'), 'shielded ally draws the cyan ring');

        const unshielded = new Invader(400, 360, 'scout', 10);
        strokeStyles.length = 0;
        unshielded.draw();
        assert.ok(!strokeStyles.includes('#00f0ff'), 'no ring without a projector');
    } finally {
        state.ctx = previousCtx;
        state.invaders = [];
    }
});

test('a bullet hitting a sapeur-shielded drone is blocked in the Ruche fight loop', (t) => {
    t.mock.method(Math, 'random', () => 0);
    initGame();
    startWave(60);
    const boss = state.boss;
    boss.introTimer = 0;
    for (let i = 0; i < 3; i++) boss.damageCell(boss.cells[i], boss.cells[i].maxHp);
    updateRucheFight();
    state.invaders = [];
    state.player = null;
    boss.introTimer = 100;

    const target = boss.spawnDrone('splitter', 400, 400, false, false);
    const sapeur = new Invader(400, 460, 'sapeur', 60, false);
    state.invaders.push(sapeur);
    assert.equal(updateSapeurShield(sapeur, state.invaders), true);
    assert.equal(hasProjectedShield(target), true);

    const hpBefore = target.hp;
    state.bullets = [{ x: 400, y: 400, radius: 5, damage: 1, pierce: 0, life: 100, update() {} }];
    state.enemyBullets = [];
    state.powerups = [];
    updateRucheFight();

    assert.equal(target.hp, hpBefore, 'ordinary bullet is absorbed by the projected shield');
    assert.equal(state.bullets.length, 0, 'the bullet is spent on the shield');
});

test('the briefing preview builds a real sapeur with its own extent', () => {
    const sapeur = createHelpSpriteEntity('enemy', 'sapeur');
    assert.equal(sapeur.type, 'sapeur');
    assert.equal(sapeur.color, '#ffffff');
    assert.notDeepEqual(
        getHelpSpriteExtent('enemy', 'sapeur'),
        getHelpSpriteExtent('enemy', 'scout'),
        'the antenna needs its own bounding box'
    );
});
