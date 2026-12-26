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
const { state, GameState } = await import('../src/state.js');
const { default: Invader } = await import('../src/entities/Invader.js');
const {
    updateRucheFight,
    updateRucheVictoryCutscene,
    RUCHE_HATCH_COOLDOWN,
    RUCHE_MIEL_COOLDOWN,
    RUCHE_STINGER_COOLDOWN,
    RUCHE_MIEL_SHIELD_DURATION,
    RUCHE_PHASE2_SPAWN_COOLDOWN
} = await import('../src/bosses/Ruche.js');

function startRuche() {
    initGame();
    startWave(60);
    const boss = state.boss;
    assert.equal(boss.type, 'ruche');
    boss.introTimer = 0;
    return boss;
}

function enterPhase2() {
    const boss = startRuche();
    for (const cell of boss.cells.slice(0, 3)) boss.damageCell(cell, cell.maxHp);
    updateRucheFight();
    assert.equal(boss.getPhase(), 2);
    state.invaders = [];
    state.player = null;
    return boss;
}

test('damageCell recomputes the total pool like Ensemble damagePart', () => {
    const boss = startRuche();
    assert.equal(boss.maxHp, 1500);
    assert.equal(boss.hp, 1500);
    assert.equal(boss.queenHp, 320);
    assert.equal(boss.livingCellCount(), 6);

    const couvain = boss.cells.find((cell) => cell.role === 'couvain');
    assert.equal(couvain.maxHp, 210);
    assert.equal(boss.damageCell(couvain, 20), false);
    assert.equal(couvain.hp, 190);
    assert.equal(boss.hp, 1480);

    assert.equal(boss.damageCell(couvain, 190), true);
    assert.equal(couvain.hp, 0);
    assert.equal(boss.hp, 1290);

    // Damaging a dead cell reports no new kill and leaves the pool alone.
    assert.equal(boss.damageCell(couvain, 10), false);
    assert.equal(boss.hp, 1290);
});

test('queen is never a damage target, even after every cell is destroyed', () => {
    const boss = startRuche();
    assert.equal(boss.isQueenExposed(), false);

    assert.equal(boss.damageQueen(100), false);
    assert.equal(boss.queenHp, 320);
    assert.equal(boss.hp, 1500);

    for (const cell of boss.cells) {
        boss.damageCell(cell, cell.maxHp);
    }
    assert.equal(boss.livingCellCount(), 0);
    assert.equal(boss.isQueenExposed(), false);
    assert.equal(boss.hp, 0);
    assert.equal(boss.damageQueen(999), false);
    assert.equal(boss.queenHp, 320);
    assert.equal(boss.defeated, false);
});

test('phase 2 triggers at 3 living cells with a scripted brood wave', () => {
    const boss = startRuche();
    assert.equal(boss.getPhase(), 1);

    for (let i = 0; i < 3; i++) {
        boss.damageCell(boss.cells[i], boss.cells[i].maxHp);
    }
    assert.equal(boss.livingCellCount(), 3);

    updateRucheFight();

    assert.equal(boss.phase2Triggered, true);
    assert.equal(boss.getPhase(), 2);
    assert.deepEqual(state.enemyBullets, []);
    // Scripted wave: 1 splitter + 1 healer + 3 bourdons. No lifetime brood cap.
    assert.equal(state.invaders.length, 5);
    assert.equal(state.invaders.filter((inv) => inv.type === 'healer').length, 1);
    assert.equal(state.invaders.filter((inv) => inv.type === 'splitter').length, 1);
    assert.equal(state.invaders.filter((inv) => inv.type === 'mini_drone').length, 3);
    // Boss-tuned HP, never Wave-60-scaled values.
    for (const inv of state.invaders) {
        if (inv.type === 'mini_drone') assert.equal(inv.maxHp, 1);
        if (inv.type === 'splitter') assert.equal(inv.maxHp, 8);
        if (inv.type === 'healer') assert.equal(inv.maxHp, 10);
        assert.ok(inv.shootCooldown > 10000, 'drones never shoot; cells are the shooters');
    }
});

test('queen summons one random healer, splitter or tracker every 180 phase-2 frames', (t) => {
    const boss = enterPhase2();
    assert.equal(RUCHE_PHASE2_SPAWN_COOLDOWN, 180);
    assert.equal(boss.phase2Timer, 0);
    let roll = 0;
    t.mock.method(Math, 'random', () => roll);

    for (const [index, type] of ['healer', 'splitter', 'tracker'].entries()) {
        roll = [0, 0.5, 0.999][index];
        for (let frame = 1; frame < RUCHE_PHASE2_SPAWN_COOLDOWN; frame++) {
            updateRucheFight();
            assert.equal(state.invaders.length, 0, `no summon before the ${index + 1}st interval`);
        }
        updateRucheFight();
        assert.equal(state.invaders.length, 1);
        const drone = state.invaders[0];
        assert.equal(drone.type, type);
        assert.equal(drone.x, boss.x);
        const movement = type === 'tracker' ? drone.speed : drone.speedY;
        assert.equal(drone.y, boss.y + 20 + movement, 'spawned at the queen, then moved one frame');
        assert.equal(drone.homing, true);
        assert.ok(drone.shootCooldown > 10000);
        assert.equal(boss.phase2Timer, (index + 1) * RUCHE_PHASE2_SPAWN_COOLDOWN);
        state.invaders = [];
    }
});

test('queen does not summon in phase 1, during intro or after the cells are gone', () => {
    const boss = startRuche();
    boss.phase2Timer = RUCHE_PHASE2_SPAWN_COOLDOWN;
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, 0);

    boss.introTimer = 1;
    for (const cell of boss.cells.slice(0, 3)) boss.damageCell(cell, cell.maxHp);
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, 0);

    boss.introTimer = 0;
    updateRucheFight();
    assert.equal(boss.phase2Triggered, true);
    state.invaders = [];
    boss.phase2Timer = RUCHE_PHASE2_SPAWN_COOLDOWN;
    for (const cell of boss.livingCells()) boss.damageCell(cell, cell.maxHp);
    updateRucheFight();
    assert.equal(state.current, GameState.BOSS_CUTSCENE);
    assert.equal(boss.getPhase(), 3);
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, 0);
});

test('queen summons respect the hive cap and resume on the next scheduled interval', (t) => {
    const boss = enterPhase2();
    t.mock.method(Math, 'random', () => 0.999);
    state.invaders = Array.from({ length: boss.getAliveCap() }, () => ({ type: 'mini_drone' }));
    boss.phase2Timer = RUCHE_PHASE2_SPAWN_COOLDOWN;
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, boss.getAliveCap());

    state.invaders.pop();
    boss.phase2Timer++;
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, boss.getAliveCap() - 1, 'no immediate catch-up summon');
    boss.phase2Timer = RUCHE_PHASE2_SPAWN_COOLDOWN * 2;
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, boss.getAliveCap());
    assert.equal(state.invaders.at(-1).type, 'tracker');
});

test('queen can summon another healer while one is still alive', (t) => {
    const boss = enterPhase2();
    t.mock.method(Math, 'random', () => 0);
    const original = boss.spawnDrone('healer', boss.x, boss.y + 20);
    boss.phase2Timer = RUCHE_PHASE2_SPAWN_COOLDOWN;
    boss.updateQueenAttacks();
    assert.equal(state.invaders.length, 2);
    assert.equal(state.invaders[0], original);
    assert.equal(state.invaders[1].type, 'healer');
    assert.notEqual(state.invaders[1], original);
});

test('last cell makes the queen escape instead of opening a queen fight', () => {
    const boss = startRuche();
    for (let i = 0; i < 3; i++) {
        boss.damageCell(boss.cells[i], boss.cells[i].maxHp);
    }
    updateRucheFight();
    assert.equal(boss.getPhase(), 2);

    const speedBefore = state.invaders.map((inv) => inv.speedY);
    for (const cell of boss.livingCells()) {
        boss.damageCell(cell, cell.maxHp);
    }
    assert.equal(boss.livingCellCount(), 0);
    updateRucheFight();
    const yAtEscape = boss.y;

    assert.equal(state.current, GameState.BOSS_CUTSCENE);
    assert.equal(boss.phase3Triggered, true);
    assert.equal(boss.escaping, true);
    assert.equal(boss.escaped, false);
    assert.equal(boss.isQueenExposed(), false);
    assert.equal(boss.queenHp, 320);
    assert.equal(boss.defeated, true);
    assert.deepEqual(state.enemyBullets, []);
    assert.equal(boss.canHiveSpawn(1), false);
    // Survivors are not turned kamikaze — the fight is already over.
    state.invaders.forEach((inv, index) => {
        assert.equal(inv.speedY, speedBefore[index]);
    });

    updateRucheVictoryCutscene();
    assert.ok(boss.y < yAtEscape, 'queen climbs away instead of staying to be fought');
    assert.equal(boss.queenHp, 320);

    for (let i = 0; i < 200 && !boss.escaped; i++) updateRucheVictoryCutscene();
    assert.equal(boss.escaped, true);
    assert.ok(boss.y + boss.queenRadius() < 0, 'queen leaves the screen');
});

test('couvain keep hatching with no lifetime summon cap', () => {
    const boss = startRuche();
    const couvain = boss.cells.find((cell) => cell.role === 'couvain' && cell.hp > 0);

    for (let i = 0; i < 40; i++) {
        state.invaders = [];
        assert.equal(boss.tryHatchFromCell(couvain), true);
    }
    assert.equal(state.invaders.length, 3);
    assert.equal(couvain.dormant, false);

    const fresh = startRuche();
    const nursery = fresh.cells.find((cell) => cell.role === 'couvain');
    nursery.hatchTimer = 1;
    nursery.dormant = false;
    fresh.updateCells();
    assert.equal(state.invaders.length, 3);
    assert.equal(nursery.hatchTimer, RUCHE_HATCH_COOLDOWN);
    assert.equal(nursery.dormant, false);
});

test('drone alive-cap enforcement blocks hatches in both phases', () => {
    const boss = startRuche();
    const couvain = boss.cells.find((cell) => cell.role === 'couvain');
    assert.equal(boss.getAliveCap(), 10);

    for (let i = 0; i < 10; i++) state.invaders.push({ type: 'mini_drone' });
    assert.equal(boss.tryHatchFromCell(couvain), false);
    assert.equal(state.invaders.length, 10);
    assert.equal(couvain.dormant, false);

    // Phase 2 raises the cap to 14 but still blocks a full hive.
    state.invaders = [];
    for (let i = 0; i < 3; i++) {
        boss.damageCell(boss.cells[i], boss.cells[i].maxHp);
    }
    updateRucheFight();
    assert.equal(boss.getPhase(), 2);
    assert.equal(boss.getAliveCap(), 14);
    state.invaders = [];
    for (let i = 0; i < 14; i++) state.invaders.push({ type: 'mini_drone' });
    const nursery = boss.livingCells().find((cell) => cell.role === 'couvain') || couvain;
    assert.equal(boss.canHiveSpawn(1), false);
    if (nursery.hp > 0) {
        assert.equal(boss.tryHatchFromCell(nursery), false);
        assert.equal(state.invaders.length, 14);
    }

    // The absolute cap holds even if the phase cap would allow more.
    state.invaders = [];
    for (let i = 0; i < 18; i++) state.invaders.push({ type: 'mini_drone' });
    assert.equal(boss.canHiveSpawn(1), false);
});

test('spawned drones use boss-tuned HP and speed, never Wave-60 scaling', () => {
    const boss = startRuche();
    const expectations = {
        mini_drone: { hp: 1, speedY: 2.1 },
        splitter: { hp: 8, speedY: 0.95 },
        healer: { hp: 10, speedY: 0.75 },
        battery: { hp: 14, speedY: 0.7 }
    };
    for (const [type, tuning] of Object.entries(expectations)) {
        state.invaders = [];
        const drone = boss.spawnDrone(type, 400, 200, false);
        assert.equal(drone.maxHp, tuning.hp);
        assert.equal(drone.hp, tuning.hp);
        assert.equal(drone.speedY, tuning.speedY);
        assert.equal(drone.homing, true);
        assert.ok(Number.isFinite(drone.angle));
        assert.ok(drone.shootCooldown > 10000);
    }
});

test('queen-spawned trackers retain normal tracker stats and movement', () => {
    const boss = startRuche();
    state.player.x = 700;
    state.player.y = 200;
    state.player.slowAura = 0;
    const reference = new Invader(200, 200, 'tracker', state.wave);
    const drone = boss.spawnDrone('tracker', 200, 200);
    assert.equal(drone.maxHp, reference.maxHp);
    assert.equal(drone.hp, reference.hp);
    assert.equal(drone.speed, reference.speed);
    assert.equal(drone.speedY, reference.speedY);
    assert.equal(drone.homing, true);
    assert.ok(drone.shootCooldown > 10000);

    drone.update();
    assert.ok(drone.x > 200, 'tracker moves toward the player using its own speed');
    assert.ok(drone.speed > 0);
});

test('narrow-width layout keeps all six cells on screen', () => {
    const boss = startRuche();
    state.width = 360;
    boss.x = state.width / 2;
    boss.updateMotion();
    const cellR = boss.cellRadius();
    for (const cell of boss.cells) {
        const pos = boss.cellPosition(cell);
        assert.ok(pos.x - cellR >= 0, `${cell.id} stays on the left edge`);
        assert.ok(pos.x + cellR <= state.width, `${cell.id} stays on the right edge`);
    }
});

test('cells orbit further from the queen than before', () => {
    const boss = startRuche();
    assert.equal(boss.orbitRadius(), 150);
});

test('spawned drones steer toward the player like trackers', () => {
    const boss = startRuche();
    state.player.x = 700;
    state.player.y = 200;
    state.player.slowAura = 0;

    const drone = boss.spawnDrone('splitter', 200, 200, false);
    drone.angle = Math.PI / 2; // starts pointing straight down, away from the player
    const distanceBefore = Math.hypot(state.player.x - drone.x, state.player.y - drone.y);

    drone.update();
    assert.ok(drone.x > 200, 'drone bends toward the player instead of falling straight down');

    for (let i = 0; i < 30; i++) drone.update();
    const distanceAfter = Math.hypot(state.player.x - drone.x, state.player.y - drone.y);
    assert.ok(distanceAfter < distanceBefore);
});

test('shielders and shooters act on the shorter cycles', () => {
    const boss = startRuche();
    assert.equal(RUCHE_HATCH_COOLDOWN, 210);
    assert.equal(RUCHE_MIEL_COOLDOWN, 300);
    assert.equal(RUCHE_STINGER_COOLDOWN, 100);

    const miel = boss.cells.find((cell) => cell.role === 'miel');
    miel.mielCooldown = 1;
    boss.updateCells();
    // A shield applied to a cell later in the same frame is ticked down once.
    assert.ok(boss.cells.some((cell) => cell.shieldTimer >= RUCHE_MIEL_SHIELD_DURATION - 1));
    assert.equal(miel.mielCooldown, RUCHE_MIEL_COOLDOWN);

    const shooter = boss.cells.find((cell) => cell.role === 'aiguillon');
    shooter.stingerCooldown = 1;
    state.enemyBullets = [];
    boss.updateCells();
    assert.equal(state.enemyBullets.length, 3);
    assert.equal(shooter.stingerCooldown, RUCHE_STINGER_COOLDOWN);
});
