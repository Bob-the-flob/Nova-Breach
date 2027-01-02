import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { readFile } from 'node:fs/promises';

// The briefing previews must be painted by the game's own entity draw()
// code. These tests load the real modules against a fake DOM and assert the
// canvases are backed by real entities and that global state is left alone.

class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...names) { names.forEach((name) => this.values.add(name)); }
    remove(...names) { names.forEach((name) => this.values.delete(name)); }
    contains(name) { return this.values.has(name); }
}

class FakeElement {
    constructor() {
        this.classList = new FakeClassList();
        this.style = {};
        this.textContent = '';
        this.listeners = new Map();
    }
    addEventListener(type, handler) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(handler);
    }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    setAttribute() {}
    focus() {}
    contains() { return false; }
}

// 2d-context stand-in: records every drawing call, tolerates any method the
// entity draw() code uses, and returns a usable gradient stub.
function createFakeContext(log) {
    const gradient = { addColorStop() {} };
    return new Proxy({}, {
        get(target, prop) {
            if (prop === 'measureText') return () => ({ width: 10 });
            if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
            if (prop === 'getImageData') return () => ({ data: [] });
            if (prop in target) return target[prop];
            return (...args) => { log.push(prop); return undefined; };
        },
        set(target, prop, value) { target[prop] = value; return true; }
    });
}

class FakeCanvas {
    constructor(kind, variant, cssSize = 44) {
        this.dataset = { helpSprite: kind, variant };
        this.width = 0;
        this.height = 0;
        this.clientWidth = cssSize;
        this.clientHeight = cssSize;
        this.drawLog = [];
        this.ctx = createFakeContext(this.drawLog);
    }
    getContext(kind) { return kind === '2d' ? this.ctx : null; }
    getAttribute(name) {
        if (name === 'width') return String(this.clientWidth);
        if (name === 'height') return String(this.clientHeight);
        return null;
    }
}

const elements = new Map();
function elementFor(id) {
    if (!elements.has(id)) elements.set(id, new FakeElement());
    return elements.get(id);
}

const rafQueue = new Map();
let nextRafId = 1;
const cancelledRaf = [];

globalThis.window = {
    innerWidth: 900,
    innerHeight: 700,
    devicePixelRatio: 2,
    addEventListener() {},
    matchMedia: () => ({ matches: false })
};
globalThis.document = {
    readyState: 'loading',
    body: new FakeElement(),
    activeElement: null,
    getElementById: (id) => id === 'gameCanvas' ? { style: {}, getContext: () => ({}) } : elementFor(id),
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => []
};
globalThis.requestAnimationFrame = (callback) => {
    const id = nextRafId++;
    rafQueue.set(id, callback);
    return id;
};
globalThis.cancelAnimationFrame = (id) => { cancelledRaf.push(id); rafQueue.delete(id); };
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); }
    }
});
globalThis.location = { search: '' };
mock.method(globalThis, 'setTimeout', () => 0);
mock.method(globalThis, 'setInterval', () => 0);
after(() => mock.restoreAll());

const {
    createHelpSpriteEntity,
    getActiveHelpSpriteCount,
    getHelpSpriteExtent,
    startHelpSprites,
    stopHelpSprites
} = await import('../src/help-sprites.js');
const { state } = await import('../src/state.js');

const read = path => readFile(new URL(path, new URL('../', import.meta.url)), 'utf8');

test('the briefing shows live previews instead of hand-drawn look-alikes', async () => {
    const html = await read('index.html');
    const helpScreen = html.slice(html.indexOf('id="help-screen"'), html.indexOf('class="help-footer"'));
    assert.ok(helpScreen.length > 100);

    const variants = [...helpScreen.matchAll(/data-help-sprite="([^"]+)" data-variant="([^"]+)"/g)]
        .map(([, kind, variant]) => `${kind}:${variant}`);
    for (const expected of [
        'powerup:battery',
        'enemy:scout',
        'ship:nova',
        'powerup:triple',
        'powerup:rapid',
        'powerup:shield',
        'enemy:tank',
        'enemy:dart',
        'enemy:splitter',
        'enemy:mini_drone',
        'enemy:disruptor',
        'enemy:phantom',
        'enemy:healer',
        'enemy:sapeur',
        'enemy:tracker',
        'enemy:battery'
    ]) {
        assert.ok(variants.includes(expected), `missing live preview ${expected}`);
    }
    // The briefing only previews the starter Nova ship: later classes stay hidden.
    assert.equal(variants.includes('ship:destrier'), false, 'no Destrier preview in the spoiler-free briefing');
    assert.equal(variants.includes('ship:cadran'), false, 'no Cadran preview in the spoiler-free briefing');
    assert.equal(helpScreen.includes('<svg'), false, 'no inline SVG stand-ins in the briefing');
    assert.equal(helpScreen.includes('help-battery-glyph'), false, 'no CSS battery glyph in the briefing');
});

test('startHelpSprites builds one real entity per canvas and draws it', () => {
    stopHelpSprites();
    const canvases = [
        new FakeCanvas('enemy', 'scout'),
        new FakeCanvas('powerup', 'triple', 36),
        new FakeCanvas('ship', 'cadran', 52)
    ];
    const root = { querySelectorAll: () => canvases };

    const count = startHelpSprites(root);
    assert.equal(count, 3);
    assert.equal(getActiveHelpSpriteCount(), 3);

    for (const canvas of canvases) {
        // Sized for the device pixel ratio, not the raw CSS size.
        assert.equal(canvas.width, canvas.clientWidth * 2);
        assert.equal(canvas.height, canvas.clientHeight * 2);
        // The entity's own draw() reached the canvas.
        assert.ok(canvas.drawLog.includes('clearRect'));
        assert.ok(canvas.drawLog.includes('save'));
        assert.ok(canvas.drawLog.includes('restore'));
        assert.ok(canvas.drawLog.length > 5);
    }
    stopHelpSprites();
    assert.equal(getActiveHelpSpriteCount(), 0);
});

test('previews leave the game state untouched', () => {
    stopHelpSprites();
    state.selectedShip = 'destrier';
    state.width = 800;
    state.height = 600;
    const prevCtx = state.ctx;
    const canvas = new FakeCanvas('ship', 'cadran', 52);
    startHelpSprites({ querySelectorAll: () => [canvas] });

    assert.equal(state.selectedShip, 'destrier', 'ship preview must not change the selected class');
    assert.equal(state.width, 800);
    assert.equal(state.height, 600);
    // drawHelpSprite swaps state.ctx per canvas and puts it back.
    assert.equal(state.ctx, prevCtx);
    stopHelpSprites();
});

test('the animation loop is cancelled with the previews', () => {
    stopHelpSprites();
    cancelledRaf.length = 0;
    startHelpSprites({ querySelectorAll: () => [new FakeCanvas('enemy', 'dart')] });
    assert.equal(rafQueue.size, 1);
    stopHelpSprites();
    assert.equal(rafQueue.size, 0);
    assert.ok(cancelledRaf.length >= 1);
    assert.equal(getActiveHelpSpriteCount(), 0);
});

test('extent lookup falls back to a sane box for unknown variants', () => {
    assert.deepEqual(getHelpSpriteExtent('enemy', 'nope'), getHelpSpriteExtent('enemy', 'scout'));
    assert.deepEqual(getHelpSpriteExtent('ship', 'nope'), getHelpSpriteExtent('ship', 'nova'));
    assert.deepEqual(getHelpSpriteExtent('powerup', 'nope'), getHelpSpriteExtent('powerup', 'triple'));
    assert.notDeepEqual(getHelpSpriteExtent('powerup', 'battery'), getHelpSpriteExtent('powerup', 'triple'));
    assert.deepEqual(getHelpSpriteExtent('other', 'x'), { width: 48, height: 48, cx: 0, cy: 0 });
});

test('forced power-up types match the in-game palette', () => {
    const triple = createHelpSpriteEntity('powerup', 'triple');
    assert.equal(triple.type, 'triple');
    assert.equal(triple.color, '#00ffea');
    const battery = createHelpSpriteEntity('powerup', 'battery');
    assert.equal(battery.type, 'battery');
    assert.equal(battery.color, '#b042ff');
});

test('the tank preview shows its cyan shield ring', () => {
    const tank = createHelpSpriteEntity('enemy', 'tank');
    assert.equal(tank.shieldActive, true);
    const scout = createHelpSpriteEntity('enemy', 'scout');
    assert.notEqual(scout.shieldActive, true);
});
