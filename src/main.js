// src/main.js
import { GameState, SCREEN_LIMIT_BREAK_WAVE, isScreenLimitDestroyed, state, triggerShake } from './state.js';
import { sound } from './audio.js';
import { CADRAN_SKINS, CADRAN_STYLE_UPGRADE, DESTRIER_SKINS, DESTRIER_STYLE_UPGRADE, SHIP_SKINS, STYLE_UPGRADE, RANDOM_UPGRADE_POOL } from './config.js';
import PlayerShip from './entities/Player.js';
import Invader from './entities/Invader.js';
import PowerUp from './entities/PowerUp.js';
import Particle from './fx/Particle.js';
import Shockwave from './fx/Shockwave.js';
import { startBossFight, updateBossFight, drawBoss, startBossVictoryCutscene, updateBossVictoryCutscene } from './bosses/Destrier.js';
import { startEnsembleFight, updateEnsembleFight, drawEnsembleBoss, startEnsembleVictoryCutscene, updateEnsembleVictoryCutscene } from './bosses/Ensemble.js';
import { startCadranFight, updateCadranFight, drawCadranBoss, startCadranVictoryCutscene, updateCadranVictoryCutscene } from './bosses/Cadran.js';
import { startRucheFight, updateRucheFight, drawRucheBoss, startRucheVictoryCutscene, updateRucheVictoryCutscene, handleRucheCellDeath } from './bosses/Ruche.js';
import { startUpdateChecks, checkForUpdate } from './update.js';
import { initInstallButton } from './pwa.js';
import { startHelpSprites, stopHelpSprites } from './help-sprites.js';
import { rollElite } from './elite.js';
import { SAPEUR_MIN_WAVE, isShieldProtected, releaseSapeurShield, sapeurCountForWave } from './sapeur.js';
import { GAME_VERSION } from './version.js';

/* ==============================================================
   INITIALISATION ET CONTRÔLES HORIZONTAUX
   ============================================================== */
state.canvas = document.getElementById('gameCanvas');
state.ctx = state.canvas.getContext('2d');
const breachFlash = document.getElementById('breach-flash');
const touchNovaBtn = document.getElementById('touch-nova-btn');
const mobileJoystick = document.getElementById('mobile-joystick');
const joystickKnob = document.getElementById('joystick-knob');
let joystickTouchId = null;
let startupTarget = null;
let startupCheckpoints = [];
let startupBossRewardActive = false;
let helpReturnToPause = false;
let helpPreferredDevice = 'desktop';
let tutorialHintTimer = null;
let seenTutorialHintsCache = null;

const TOP_RUNS_KEY = 'neon_invaders_top_runs';
const BOSS_DEFEATED_KEY = 'neon_invaders_boss_defeated';
const ENSEMBLE_DEFEATED_KEY = 'neon_invaders_ensemble_defeated';
const CADRAN_DEFEATED_KEY = 'neon_invaders_cadran_defeated';
const RUCHE_DEFEATED_KEY = 'neon_invaders_ruche_defeated';
const UNLOCKED_SHIPS_KEY = 'neon_invaders_unlocked_ships';
const SELECTED_SHIP_KEY = 'neon_invaders_selected_ship';
const HELP_BUTTON_STORAGE_KEY = 'neon_invaders_show_help_button';
const TUTORIAL_HINTS_KEY = 'neon_invaders_tutorial_hints_v1';
let shipSelectionContext = 'start';
let startWaveSelection = 1;

/* ==============================================================
   SCREEN MANAGER (1.4.0)
   Every overlay screen goes through these helpers instead of scattered
   classList toggles: showing one screen hides the others, hidden screens
   leave the tab order (visibility + inert), and focus moves into the
   newly shown screen (and back out when it closes). All helpers are
   null-safe so the node test mocks (no DOM elements) keep working.
   ============================================================== */
const OVERLAY_SCREEN_IDS = [
    'start-screen',
    'settings-screen',
    'help-screen',
    'developer-screen',
    'pause-screen',
    'levelup-screen',
    'pregame-screen',
    'gameover-screen',
    'victory-screen'
];
let lastFocusedElement = null;

export function hideScreen(id) {
    const el = document.getElementById(id);
    if (!el) return;
    if (id === 'help-screen') stopHelpSprites();
    el.classList.add('hidden');
    try { el.inert = true; } catch { /* older engines: visibility still applies */ }
}

export function showScreen(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    try {
        const active = document.activeElement;
        if (active && active !== document.body && !el.contains?.(active)) lastFocusedElement = active;
    } catch { /* ignore */ }
    OVERLAY_SCREEN_IDS.forEach((otherId) => {
        if (otherId !== id) hideScreen(otherId);
    });
    el.classList.remove('hidden');
    try { el.inert = false; } catch { /* ignore */ }
    try {
        const target = el.querySelector?.('[data-autofocus]')
            || el.querySelector?.('button:not(:disabled), input:not(:disabled), summary, [tabindex]');
        target?.focus?.({ preventScroll: true });
    } catch { /* ignore */ }
    return el;
}

export function hideAllScreens() {
    OVERLAY_SCREEN_IDS.forEach((id) => hideScreen(id));
    try { lastFocusedElement?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    lastFocusedElement = null;
}

export function getVisibleScreenId() {
    return OVERLAY_SCREEN_IDS.find((id) => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
    }) || null;
}

/* ==============================================================
   HELP / MISSION BRIEFING
   The main-menu and pause entry buttons share one persisted
   visibility preference. Settings is intentionally always able to
   bring them back, so hiding the shortcut can never strand a player.
   ============================================================== */
function readStorageValue(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorageValue(key, value) {
    try { localStorage.setItem(key, value); } catch { /* storage may be unavailable */ }
}

function removeStorageValue(key) {
    try { localStorage.removeItem(key); } catch { /* storage may be unavailable */ }
}

export function isHelpButtonVisible() {
    return readStorageValue(HELP_BUTTON_STORAGE_KEY) !== 'false';
}

export function applyHelpButtonVisibility(visible = isHelpButtonVisible()) {
    const isVisible = Boolean(visible);
    ['open-help-btn', 'pause-help-btn'].forEach((id) => {
        document.getElementById(id)?.classList.toggle('hidden', !isVisible);
    });

    const setting = document.getElementById('show-help-button-setting');
    if (setting) setting.checked = isVisible;

    const status = document.getElementById('help-visibility-status');
    if (status) {
        status.textContent = isVisible
            ? 'Le bouton Comment jouer est visible dans le menu principal et la pause.'
            : 'Le bouton Comment jouer est masqué. Recochez cette option à tout moment pour le faire réapparaître immédiatement.';
        status.classList.toggle('is-hidden', !isVisible);
    }
}

export function setHelpButtonVisible(visible) {
    const isVisible = Boolean(visible);
    writeStorageValue(HELP_BUTTON_STORAGE_KEY, String(isVisible));
    applyHelpButtonVisibility(isVisible);
}

function getSpecialLabel(shipType = state.player?.shipType || state.selectedShip) {
    if (shipType === 'destrier') return 'LASER';
    if (shipType === 'cadran') return 'BALAYAGE';
    return 'NOVA';
}

function isCoarsePointer() {
    try {
        return typeof window.matchMedia === 'function'
            && window.matchMedia('(pointer: coarse)').matches;
    } catch {
        return false;
    }
}

function applyHelpDevicePanel(device) {
    helpPreferredDevice = device === 'touch' ? 'touch' : 'desktop';
    const isTouch = helpPreferredDevice === 'touch';
    document.getElementById('help-controls-touch')?.classList.toggle('hidden', !isTouch);
    document.getElementById('help-controls-desktop')?.classList.toggle('hidden', isTouch);
    const touchBtn = document.getElementById('help-device-touch-btn');
    const desktopBtn = document.getElementById('help-device-desktop-btn');
    if (touchBtn) touchBtn.setAttribute('aria-pressed', String(isTouch));
    if (desktopBtn) desktopBtn.setAttribute('aria-pressed', String(!isTouch));
}

function renderHelpControls() {
    applyHelpDevicePanel(helpPreferredDevice);

    const mode = state.touchControlMode === 'joystick' ? 'joystick' : 'drag';
    const badge = document.getElementById('help-touch-mode-badge');
    if (badge) badge.textContent = `Mode tactile actuel : ${mode === 'joystick' ? 'Joystick' : 'Glisser'}`;

    const moveText = document.getElementById('help-touch-move-text');
    if (moveText) {
        moveText.textContent = mode === 'joystick'
            ? 'Inclinez le pouce dans le cercle virtuel pour déplacer le vaisseau.'
            : 'Glissez le doigt pour piloter. Le vaisseau suit le déplacement du doigt sans rester collé dessous.';
    }

    // The control example stays on the Nova class so the guide never
    // advertises classes the player has not unlocked yet.
    const specialLabel = 'NOVA';
    const touchSpecialLabel = document.getElementById('help-touch-special-label');
    if (touchSpecialLabel) touchSpecialLabel.textContent = specialLabel;
    const previewNova = document.getElementById('help-preview-nova');
    if (previewNova) previewNova.textContent = specialLabel;

    const closeBtn = document.getElementById('close-help-btn');
    if (closeBtn) closeBtn.textContent = helpReturnToPause ? 'RETOUR À LA PAUSE' : 'RETOUR';
}

export function openHelpScreen(fromPause = false) {
    helpReturnToPause = Boolean(fromPause || state.current === GameState.PAUSED);
    helpPreferredDevice = isCoarsePointer() ? 'touch' : 'desktop';
    renderHelpControls();
    showScreen('help-screen');
    // Paint the real in-game sprites (batteries, enemies, ships…) into the
    // briefing canvases and keep them animating while the screen is open.
    startHelpSprites(document.getElementById('help-screen'));
}

export function closeHelpScreen() {
    hideScreen('help-screen');
    if (helpReturnToPause || state.current === GameState.PAUSED) {
        updatePauseSummary();
        showScreen('pause-screen');
    } else {
        showScreen('start-screen');
    }
}

/* One-time, non-blocking coaching shown at the moment a mechanic matters. */
function getSeenTutorialHints() {
    if (seenTutorialHintsCache) return seenTutorialHintsCache;
    try {
        const parsed = JSON.parse(readStorageValue(TUTORIAL_HINTS_KEY) || '[]');
        seenTutorialHintsCache = new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
    } catch {
        seenTutorialHintsCache = new Set();
    }
    return seenTutorialHintsCache;
}

function markTutorialHintSeen(id) {
    const seen = getSeenTutorialHints();
    seen.add(id);
    writeStorageValue(TUTORIAL_HINTS_KEY, JSON.stringify([...seen]));
}

export function hideTutorialHint() {
    document.getElementById('tutorial-hint')?.classList.add('hidden');
    if (tutorialHintTimer) {
        clearTimeout(tutorialHintTimer);
        tutorialHintTimer = null;
    }
}

export function showTutorialHint(id, icon, text, duration = 6500) {
    const hint = document.getElementById('tutorial-hint');
    if (!hint || getSeenTutorialHints().has(id)) return false;

    markTutorialHintSeen(id);
    const iconEl = document.getElementById('tutorial-hint-icon');
    const textEl = document.getElementById('tutorial-hint-text');
    if (iconEl) iconEl.textContent = icon;
    if (textEl) textEl.textContent = text;
    hint.classList.remove('hidden');

    if (tutorialHintTimer) clearTimeout(tutorialHintTimer);
    tutorialHintTimer = setTimeout(hideTutorialHint, duration);
    return true;
}

export function resetTutorialHints() {
    seenTutorialHintsCache = new Set();
    removeStorageValue(TUTORIAL_HINTS_KEY);
    hideTutorialHint();
}

function getMovementHintText() {
    if (isCoarsePointer()) {
        return state.touchControlMode === 'joystick'
            ? 'Inclinez le joystick pour piloter. '
            : 'Glissez pour piloter le vaisseau. ';
    }
    return 'Déplacez-vous avec les flèches, ZQSD/WASD ou la souris. ';
}

function maybeShowContextualTutorialHints() {
    if (!state.player) return;

    if (state.powerups?.some((powerup) => powerup.type === 'battery')) {
        showTutorialHint(
            'battery-spawn',
            '⚡',
            'Batterie violette repérée : touchez-la avec votre vaisseau pour charger le spécial.',
            6000
        );
    }

    if (state.powerups?.some((powerup) => powerup.type !== 'battery')) {
        showTutorialHint(
            'capsule',
            '◎',
            'Tirez dans la capsule ronde pour l’activer à distance.',
            6000
        );
    }

    if (state.warnings?.length > 0) {
        showTutorialHint(
            'tracker',
            '▲',
            'Traqueur en approche : il va vous poursuivre.',
            5000
        );
    }

    if (state.player.novaCharge >= 98) {
        showTutorialHint(
            'special-ready',
            '⚡',
            isCoarsePointer()
                ? `Spécial prêt — touchez le gros bouton ${getSpecialLabel()} lumineux.`
                : `Spécial prêt — ${getSpecialLabel()} : Espace, E ou clic droit.`,
            6500
        );
    }
}

const SHIP_DEFS = [
    {
        id: 'nova', icon: '✦', accent: '#00f0ff', name: 'Classe : Nova', shortName: 'Nova',
        weapon: 'Cadence rapide et équilibrée — le vaisseau polyvalent pour apprendre le périmètre.',
        ability: 'Spécial NOVA : efface les tirs ennemis et inflige de lourds dégâts de zone.',
        unlockHint: ''
    },
    {
        id: 'destrier', icon: '♞', accent: '#ff007f', name: 'Classe : Destrier', shortName: 'Destrier',
        weapon: 'Cadence plus lente, tirs dévastateurs et coque héritée du boss de la vague 15.',
        ability: 'Spécial LASER : faisceau continu maintenu qui perce toute la ligne ennemie.',
        unlockHint: '🔒 Vaincre le noble Destrier (vague 15) pour débloquer cette classe.'
    },
    {
        id: 'cadran', icon: '🕐', accent: '#ffea00', name: 'Classe : Cadran', shortName: 'Cadran',
        weapon: 'Double aiguille avant/arrière et canon rotatif en mode 3X : frappe devant et derrière.',
        ability: 'Spécial BALAYAGE : faisceau tournant qui balaie tout le périmètre autour du vaisseau.',
        unlockHint: '🔒 Vaincre Cadran (vague 45) pour débloquer cette classe.'
    }
];

function getShipDef(shipType) {
    return SHIP_DEFS.find((def) => def.id === shipType) || SHIP_DEFS[0];
}

function getTopRuns() {
    const savedRuns = localStorage.getItem(TOP_RUNS_KEY);
    if (!savedRuns) return [];

    try {
        const runs = JSON.parse(savedRuns);
        if (!Array.isArray(runs)) return [];
        return runs.filter(run => run
            && Number.isFinite(run.score)
            && Number.isFinite(run.wave)
            && Number.isFinite(run.kills)
            && Number.isFinite(run.time))
            .sort((a, b) => b.score - a.score || b.wave - a.wave || b.kills - a.kills)
            .slice(0, 5);
    } catch (error) {
        console.warn('Unable to read saved top runs.', error);
        return [];
    }
}

function renderTopRuns() {
    const section = document.getElementById('top-runs');
    const list = document.getElementById('top-runs-list');
    if (!section || !list) return;

    const runs = getTopRuns();
    list.innerHTML = '';
    runs.forEach((run, index) => {
        const item = document.createElement('li');
        item.className = 'top-run-row';
        const rank = document.createElement('span');
        rank.className = 'top-run-rank';
        rank.textContent = `#${index + 1}`;
        const score = document.createElement('span');
        score.className = 'top-run-score';
        score.textContent = run.score.toLocaleString();
        const meta = document.createElement('span');
        meta.className = 'top-run-meta';
        meta.textContent = `Vague ${run.wave} · ${run.kills} ✦ · ${formatTime(run.time)}`;
        item.append(rank, score, meta);
        list.appendChild(item);
    });
    section.classList.toggle('hidden', runs.length === 0);
}

function updateStartOptions() {
    const startButton = document.getElementById('start-btn');
    const postBossButton = document.getElementById('post-boss-start-btn');
    const postEnsembleButton = document.getElementById('post-ensemble-start-btn');
    const postCadranButton = document.getElementById('post-cadran-start-btn');
    const postRucheButton = document.getElementById('post-ruche-start-btn');
    const checkpointGrid = document.getElementById('checkpoint-grid');
    const bossDefeated = localStorage.getItem(BOSS_DEFEATED_KEY) === 'true';
    const ensembleDefeated = localStorage.getItem(ENSEMBLE_DEFEATED_KEY) === 'true';
    const cadranDefeated = localStorage.getItem(CADRAN_DEFEATED_KEY) === 'true';
    const rucheDefeated = localStorage.getItem(RUCHE_DEFEATED_KEY) === 'true';
    if (startButton) startButton.textContent = bossDefeated ? 'COMMENCER VAGUE 1' : 'ENGAGER LE COMBAT';
    postBossButton?.classList.toggle('hidden', !bossDefeated);
    postEnsembleButton?.classList.toggle('hidden', !ensembleDefeated);
    postCadranButton?.classList.toggle('hidden', !cadranDefeated);
    postRucheButton?.classList.toggle('hidden', !rucheDefeated);
    checkpointGrid?.classList.toggle('hidden', !(bossDefeated || ensembleDefeated || cadranDefeated || rucheDefeated));
    const versionEl = document.getElementById('menu-version');
    if (versionEl) versionEl.textContent = `Version ${GAME_VERSION}`;
    renderTopRuns();
}

export function getUnlockedShips() {
    const bossDefeated = localStorage.getItem(BOSS_DEFEATED_KEY) === 'true';
    const cadranDefeated = localStorage.getItem(CADRAN_DEFEATED_KEY) === 'true';
    let stored = [];
    try {
        const parsed = JSON.parse(localStorage.getItem(UNLOCKED_SHIPS_KEY) || '["nova"]');
        if (Array.isArray(parsed)) {
            stored = parsed.filter((shipType) => ['nova', 'destrier', 'cadran'].includes(shipType));
        }
    } catch (error) {
        console.warn('Unable to read saved ship unlocks.', error);
    }
    // Defeating a later boss implies every earlier class stays unlocked.
    const unlocked = new Set(['nova', ...stored]);
    if (bossDefeated || cadranDefeated) unlocked.add('destrier');
    if (cadranDefeated) unlocked.add('cadran');
    return ['nova', 'destrier', 'cadran'].filter((shipType) => unlocked.has(shipType));
}

function saveSelectedShip(shipType) {
    state.selectedShip = shipType;
    localStorage.setItem(SELECTED_SHIP_KEY, shipType);
}

function saveTopRun() {
    const runs = getTopRuns();
    runs.push({
        score: state.score,
        wave: state.wave,
        kills: state.kills,
        time: Math.floor(state.totalPlaySeconds)
    });
    runs.sort((a, b) => b.score - a.score || b.wave - a.wave || b.kills - a.kills);
    localStorage.setItem(TOP_RUNS_KEY, JSON.stringify(runs.slice(0, 5)));
    renderTopRuns();
}

function markBossDefeated() {
    localStorage.setItem(BOSS_DEFEATED_KEY, 'true');
    localStorage.setItem(UNLOCKED_SHIPS_KEY, JSON.stringify(getUnlockedShips()));
    updateStartOptions();
}

export function markCadranDefeated() {
    localStorage.setItem(CADRAN_DEFEATED_KEY, 'true');
    localStorage.setItem(UNLOCKED_SHIPS_KEY, JSON.stringify(getUnlockedShips()));
    updateStartOptions();
}

export function markRucheDefeated() {
    localStorage.setItem(RUCHE_DEFEATED_KEY, 'true');
    updateStartOptions();
}

function startActiveBossVictoryCutscene() {
    if (state.boss?.type === 'ruche') startRucheVictoryCutscene();
    else if (state.boss?.type === 'cadran') startCadranVictoryCutscene();
    else if (state.boss?.type === 'ensemble') startEnsembleVictoryCutscene();
    else startBossVictoryCutscene();
}

function updateDeveloperModeIndicator() {
    document.getElementById('developer-mode-indicator')?.classList.toggle('hidden', !state.developerMode);
}

function resetJoystick() {
    joystickTouchId = null;
    state.keys.left = false;
    state.keys.right = false;
    state.keys.up = false;
    state.keys.down = false;
    joystickKnob?.style.setProperty('--stick-x', '0px');
    joystickKnob?.style.setProperty('--stick-y', '0px');
}

function updateJoystick(touch) {
    if (!mobileJoystick || !joystickKnob) return;
    const bounds = mobileJoystick.getBoundingClientRect();
    const maxDistance = (bounds.width - joystickKnob.offsetWidth) / 2 - 4;
    let dx = touch.clientX - (bounds.left + bounds.width / 2);
    let dy = touch.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.hypot(dx, dy);
    if (distance > maxDistance) {
        dx = (dx / distance) * maxDistance;
        dy = (dy / distance) * maxDistance;
    }

    joystickKnob.style.setProperty('--stick-x', `${dx}px`);
    joystickKnob.style.setProperty('--stick-y', `${dy}px`);
    state.keys.left = dx < -maxDistance * 0.2;
    state.keys.right = dx > maxDistance * 0.2;
    state.keys.up = dy < -maxDistance * 0.2;
    state.keys.down = dy > maxDistance * 0.2;
}

mobileJoystick?.addEventListener('touchstart', (e) => {
    e.preventDefault();
    sound.init();
    if (state.touchControlMode !== 'joystick' || joystickTouchId !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    joystickTouchId = touch.identifier;
    updateJoystick(touch);
}, { passive: false });
mobileJoystick?.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const touch = Array.from(e.touches).find(({ identifier }) => identifier === joystickTouchId);
    if (touch) updateJoystick(touch);
}, { passive: false });
mobileJoystick?.addEventListener('touchend', (e) => {
    if (Array.from(e.changedTouches).some(({ identifier }) => identifier === joystickTouchId)) resetJoystick();
});
mobileJoystick?.addEventListener('touchcancel', resetJoystick);

export function resize() {
    state.dpr = window.devicePixelRatio || 1;
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    state.canvas.width = Math.floor(state.width * state.dpr);
    state.canvas.height = Math.floor(state.height * state.dpr);
    state.canvas.style.width = state.width + 'px';
    state.canvas.style.height = state.height + 'px';
}
window.addEventListener('resize', resize);
resize();

function updatePauseSummary() {
    const el = document.getElementById('pause-run-summary');
    if (!el) return;
    const shipLabel = getShipDef(state.player?.shipType || state.selectedShip).shortName;
    el.textContent = `Score ${state.score.toLocaleString()} · Vague ${state.wave} · ${formatTime(Math.floor(state.totalPlaySeconds))} · Classe ${shipLabel} · ${state.kills} destructions`;
}

function setPauseQuitConfirmVisible(visible) {
    document.getElementById('pause-quit-confirm')?.classList.toggle('hidden', !visible);
    document.getElementById('pause-actions')?.classList.toggle('hidden', visible);
    if (visible) {
        try { document.getElementById('pause-quit-cancel-btn')?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    }
}

export function togglePause() {
    if ([GameState.PLAYING, GameState.BOSS_FIGHT, GameState.BOSS_CUTSCENE].includes(state.current)) {
        state.pausedFromState = state.current;
        state.current = GameState.PAUSED;

        setPauseQuitConfirmVisible(false);
        updatePauseSummary();
        showScreen('pause-screen');

        const pauseBtn = document.getElementById('pause-btn');
        if (pauseBtn) pauseBtn.textContent = 'REPRENDRE';
    } else if (state.current === GameState.PAUSED) {
        state.current = state.pausedFromState || GameState.PLAYING;
        state.pausedFromState = null;

        hideScreen('pause-screen');
        setPauseQuitConfirmVisible(false);

        const pauseBtn = document.getElementById('pause-btn');
        if (pauseBtn) pauseBtn.textContent = 'PAUSE';
    }
}

export function returnToMainMenu() {
    state.current = GameState.MENU;
    state.pausedFromState = null;
    state.developerMode = false;
    state.developerStartWave = 1;
    startupTarget = null;
    startupCheckpoints = [];
    startupBossRewardActive = false;
    updateDeveloperModeIndicator();
    state.bossActive = false;
    state.boss = null;
    state.bullets = [];
    state.enemyBullets = [];
    state.invaders = [];
    state.powerups = [];
    state.particles = [];
    state.shockwaves = [];
    state.warnings = [];
    state.trackerQueue = [];

    setPauseQuitConfirmVisible(false);
    hideTutorialHint();
    document.getElementById('boss-health')?.classList.add('hidden');
    showScreen('start-screen');
    updateStartOptions();

    const pauseBtn = document.getElementById('pause-btn');
    if (pauseBtn) pauseBtn.textContent = 'PAUSE';

    updateHud();
    // A pending update is applied now that the player is on the main menu.
    checkForUpdate();
}

// Input Listeners
window.addEventListener('keydown', (e) => {
    sound.init();
    // Level-up cards are real buttons: keys 1-4 pick a card directly.
    if (/^Digit[1-4]$/.test(e.code) || /^Numpad[1-4]$/.test(e.code)) {
        if (getVisibleScreenId() === 'levelup-screen') {
            const cards = document.querySelectorAll('#upgrades-container .upgrade-card:not(.maxed):not(:disabled)');
            const card = cards[Number(e.code.slice(-1)) - 1];
            if (card) {
                e.preventDefault();
                card.click();
                return;
            }
        }
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
        const helpScreen = document.getElementById('help-screen');
        if (helpScreen && !helpScreen.classList.contains('hidden')) {
            if (e.code === 'Escape') closeHelpScreen();
            return;
        }
        const settingsScreen = document.getElementById('settings-screen');
        if (settingsScreen && !settingsScreen.classList.contains('hidden')) {
            if (e.code === 'Escape') document.getElementById('close-settings-btn')?.click();
            return;
        }
        if (e.code === 'Escape') {
            const quitConfirm = document.getElementById('pause-quit-confirm');
            if (quitConfirm && !quitConfirm.classList.contains('hidden')) {
                setPauseQuitConfirmVisible(false);
                return;
            }
            if (getVisibleScreenId() === 'pregame-screen') {
                handlePregameBack();
                return;
            }
            const developerScreen = document.getElementById('developer-screen');
            if (developerScreen && !developerScreen.classList.contains('hidden')) {
                document.getElementById('developer-cancel-btn')?.click();
                return;
            }
        }
        togglePause();
        return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyQ') state.keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') state.keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') state.keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') state.keys.down = true;
    if (e.code === 'Space' || e.key === ' ' || e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (state.current === GameState.PLAYING || state.current === GameState.BOSS_FIGHT) {
            triggerNova();
        }
    }
});
window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyQ') state.keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') state.keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') state.keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') state.keys.down = false;
});
window.addEventListener('touchstart', (e) => {
    sound.init();
    if (e.target && e.target.closest && e.target.closest('#touch-nova-btn')) return;
    if (state.touchControlMode === 'joystick') return;
    if (e.touches.length > 0) {
        state.isTouching = true;
        state.lastTouchX = e.touches[0].clientX;
        state.lastTouchY = e.touches[0].clientY;
    }
}, { passive: true });
window.addEventListener('touchmove', (e) => {
    if (state.touchControlMode === 'joystick') return;
    if (e.touches.length > 0 && state.isTouching) {
        const touchX = e.touches[0].clientX;
        const touchY = e.touches[0].clientY;
        state.targetX += (touchX - state.lastTouchX);
        state.targetY += (touchY - state.lastTouchY);
        state.lastTouchX = touchX;
        state.lastTouchY = touchY;
    }
}, { passive: true });
window.addEventListener('touchend', () => {
    state.isTouching = false;
});
window.addEventListener('mousemove', (e) => {
    if (!state.keys.left && !state.keys.right && !state.keys.up && !state.keys.down) {
        state.targetX += e.movementX;
        state.targetY += e.movementY;
    }
});
window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (state.current === GameState.PLAYING || state.current === GameState.BOSS_FIGHT) triggerNova();
});

if (touchNovaBtn) {
    touchNovaBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        sound.init();
        if (state.current === GameState.PLAYING || state.current === GameState.BOSS_FIGHT) {
            triggerNova();
        }
    }, { passive: false });
    touchNovaBtn.addEventListener('click', () => {
        sound.init();
        if (state.current === GameState.PLAYING || state.current === GameState.BOSS_FIGHT) {
            triggerNova();
        }
    });
}

/* ==============================================================
   GAME LOGIC & HELPERS
   ============================================================== */
export function triggerBreachWarning() {
    if (breachFlash) {
        breachFlash.style.opacity = '1';
        setTimeout(() => {
            breachFlash.style.opacity = '0';
        }, 250);
    }
}

export function createParticles(x, y, color, count = 20) {
    if (state.particles.length > 120) count = Math.min(count, 5);
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spd = Math.random() * 4.5 + 1.2;
        state.particles.push(new Particle(
            x, y,
            Math.cos(angle) * spd,
            Math.sin(angle) * spd,
            Math.random() * 2.5 + 1.2,
            color,
            Math.floor(Math.random() * 16 + 12)
        ));
    }
}

export function triggerNova() {
    if (state.player && state.player.novaCharge >= 98) {
        state.player.novaCharge = 0;
        if (state.player.shipType === 'destrier') {
            state.player.laserTimer = 180;
            sound.playAbility();
            return;
        }
        if (state.player.shipType === 'cadran') {
            // Sweep: a clock-hand beam grows and spins from the ship's centre.
            // It runs the base 180 frames plus one extra semi-circuit (π) of
            // rotation before finishing — longer than the Destrier's 180-frame
            // laser.
            state.player.sweepTimer = state.player.sweepDuration;
            state.player.sweepAngle = -Math.PI / 2;
            state.player.sweepLength = state.player.sweepMinLength || 120;
            sound.playAbility();
            triggerShake(8);
            state.shockwaves.push(new Shockwave(
                state.player.x,
                state.player.y,
                Math.max(state.width, state.height) * 0.6,
                '#ffea00'
            ));
            createParticles(state.player.x, state.player.y, '#00f0ff', 16);
            createParticles(state.player.x, state.player.y, '#ffea00', 16);
            return;
        }
        sound.playNova();
        triggerShake(20);
        state.shockwaves.push(new Shockwave(state.player.x, state.player.y, Math.max(state.width, state.height)));
        
        for (let eb of state.enemyBullets) {
            createParticles(eb.x, eb.y, '#ff0055', 6);
        }
        state.enemyBullets = [];

        if (state.current === GameState.BOSS_FIGHT && state.boss?.type === 'ruche' && !state.boss.defeated) {
            const boss = state.boss;
            for (let i = state.invaders.length - 1; i >= 0; i--) {
                const inv = state.invaders[i];
                if (inv.type !== 'mini_drone') continue;
                createParticles(inv.x, inv.y, inv.color, 18);
                addScore(inv.points);
                state.kills++;
                state.invaders.splice(i, 1);
            }
            if (boss.introTimer <= 0) {
                for (const cell of boss.livingCells()) {
                    if (cell.shieldTimer > 0) continue;
                    const died = boss.damageCell(cell, cell.maxHp * 0.12);
                    const pos = boss.cellPosition(cell);
                    createParticles(pos.x, pos.y, '#ff00bb', 10);
                    if (died) handleRucheCellDeath(boss, cell);
                }
                updateHearts();
                updateHud();
                if (boss.livingCellCount() === 0) {
                    startRucheVictoryCutscene();
                }
            }
            return;
        }
        
        if (state.current === GameState.BOSS_FIGHT && state.boss && !state.boss.defeated) {
            const burstDamage = state.boss.maxHp / 5;
            state.boss.takeDamage(burstDamage);
            createParticles(state.boss.x, state.boss.y, '#ff00bb', 32);
            updateHearts();
            updateHud();
            if (state.boss.hp <= 0) {
                startActiveBossVictoryCutscene();
            }
            return;
        }
        
        for (let i = state.invaders.length - 1; i >= 0; i--) {
            const inv = state.invaders[i];
            inv.hp -= (5 + state.player.damageLevel);
            if (inv.hp <= 0) {
                sound.playExplosion(inv.type === 'tank' || inv.type === 'battery');
                createParticles(inv.x, inv.y, inv.color, 24);
                addScore(inv.points);
                if (inv.type === 'battery') {
                    state.powerups.push(new PowerUp(inv.x, inv.y, 'battery'));
                }
                releaseSapeurShield(inv);
                state.invaders.splice(i, 1);
                state.kills++;
            }
        }
        updateHud();
    }
}

export function addScore(pts) {
    // Points scale with the active game-speed multiplier, so playing at a
    // faster pace earns proportionally more score.
    state.score += Math.round(pts * state.combo * state.gameSpeed);
    state.combo = Math.min(4.0, +(state.combo + 0.1).toFixed(1));
    state.comboTimer = 160 + (state.player ? state.player.comboBonusTime : 0);
    updateHud();
}

export function pointNearSegment(px, py, ax, ay, bx, by, radius) {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= radius;
}

// A destroyed splitter bursts into two mini drones. Elite splitters pass
// their elite status on; normal splitters always produce normal mini drones.
export function spawnSplitterDrones(invader) {
    const elite = invader.elite === true;
    const drone1 = new Invader(invader.x - 16, invader.y, 'mini_drone', state.wave, elite);
    const drone2 = new Invader(invader.x + 16, invader.y, 'mini_drone', state.wave, elite);
    state.invaders.push(drone1, drone2);
    return [drone1, drone2];
}

// Class: Cadran's Sweep. Runs once per frame while sweepTimer is active
// (dispatched from applyPlayerLaserDamage, like every boss fight does):
// enemy bullets touching the beam are cleared, invaders and bosses take
// distance-falloff damage, and a boss kill reports back like the laser.
export function applyPlayerSweepDamage() {
    const player = state.player;
    if (!player || player.shipType !== 'cadran' || player.sweepTimer <= 0) return false;

    // Real PlayerShip instances carry the beam helpers; plain-object
    // players get the same beam derived from their fields.
    const fallbackLength = Math.max(1, player.sweepLength || player.sweepMinLength || 120);
    const fallbackAngle = player.sweepAngle || 0;
    const segment = typeof player.sweepSegment === 'function'
        ? player.sweepSegment()
        : {
            x1: player.x,
            y1: player.y,
            x2: player.x + Math.cos(fallbackAngle) * fallbackLength,
            y2: player.y + Math.sin(fallbackAngle) * fallbackLength,
            length: fallbackLength,
            width: player.sweepWidth || 18
        };
    const sweepDamageAt = (distance) => typeof player.sweepDamageAt === 'function'
        ? player.sweepDamageAt(distance)
        : 0.9 * (player.damageLevel || 1) * (1 - 0.65 * Math.max(0, Math.min(1, distance / fallbackLength)));
    const beamHalfWidth = segment.width / 2;

    // Bullet clearing: walk backwards so splicing cannot skip a bullet.
    for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
        const eb = state.enemyBullets[i];
        if (pointNearSegment(eb.x, eb.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + eb.radius)) {
            const distance = Math.hypot(eb.x - player.x, eb.y - player.y);
            createParticles(eb.x, eb.y, distance < segment.length / 2 ? '#00f0ff' : '#ffea00', 5);
            state.enemyBullets.splice(i, 1);
        }
    }

    for (let i = state.invaders.length - 1; i >= 0; i--) {
        const invader = state.invaders[i];
        if (!pointNearSegment(invader.x, invader.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + invader.radius)) continue;

        const distance = Math.hypot(invader.x - player.x, invader.y - player.y);
        invader.hp -= sweepDamageAt(distance);
        if (player.sweepTimer % 12 === 0) createParticles(invader.x, invader.y, '#00f0ff', 2);
        if (invader.hp > 0) continue;

        sound.playExplosion(invader.type === 'tank' || invader.type === 'battery');
        createParticles(invader.x, invader.y, invader.color, 18);
        addScore(invader.points);
        state.kills++;
        if (invader.type === 'battery') {
            state.powerups.push(new PowerUp(invader.x, invader.y, 'battery'));
        } else if (Math.random() < 0.18) {
            state.powerups.push(new PowerUp(invader.x, invader.y));
        }
        if (invader.type === 'splitter') spawnSplitterDrones(invader);
        releaseSapeurShield(invader);
        state.invaders.splice(i, 1);
    }

    const boss = state.boss;
    if (state.current === GameState.BOSS_FIGHT && boss && !boss.defeated) {
        if (boss.type === 'ensemble') {
            let hitPart = false;
            for (const part of boss.parts) {
                if (part.hp <= 0) continue;
                const pos = boss.partPosition(part);
                if (!pointNearSegment(pos.x, pos.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + 42)) continue;
                boss.damagePart(part, sweepDamageAt(Math.hypot(pos.x - player.x, pos.y - player.y)));
                createParticles(pos.x, pos.y, part.color, 4);
                hitPart = true;
            }
            if (hitPart) {
                updateHearts();
                updateHud();
                return boss.defeated;
            }
            return false;
        }
        if (boss.type === 'cadran') {
            const bossRadius = typeof boss.outerRadius === 'function' ? boss.outerRadius() : 68;
            if (pointNearSegment(boss.x, boss.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + bossRadius)) {
                boss.takeDamage(sweepDamageAt(Math.hypot(boss.x - player.x, boss.y - player.y)));
                if (player.sweepTimer % 12 === 0) createParticles(boss.x, boss.y, '#00ff66', 3);
                updateHearts();
                updateHud();
                if (boss.hp <= 0) {
                    startCadranVictoryCutscene();
                    return true;
                }
            }
            return false;
        }
        if (boss.type === 'ruche') {
            if (boss.introTimer > 0) return false;
            let hitCell = false;
            const cellR = typeof boss.cellRadius === 'function' ? boss.cellRadius() : 34;
            for (const cell of boss.livingCells()) {
                if (cell.shieldTimer > 0) continue;
                const pos = boss.cellPosition(cell);
                if (!pointNearSegment(pos.x, pos.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + cellR)) continue;
                const died = boss.damageCell(cell, sweepDamageAt(Math.hypot(pos.x - player.x, pos.y - player.y)));
                createParticles(pos.x, pos.y, '#ffb300', 4);
                hitCell = true;
                if (died) handleRucheCellDeath(boss, cell);
            }
            if (hitCell) {
                updateHearts();
                updateHud();
                if (boss.livingCellCount() === 0) {
                    startRucheVictoryCutscene();
                    return true;
                }
                return boss.defeated;
            }
            return false;
        }
        // Generic boss (Le noble Destrier): strike through its central body.
        if (pointNearSegment(boss.x, boss.y, segment.x1, segment.y1, segment.x2, segment.y2, beamHalfWidth + 64)) {
            boss.takeDamage(sweepDamageAt(Math.hypot(boss.x - player.x, boss.y - player.y)));
            if (player.sweepTimer % 12 === 0) createParticles(boss.x, boss.y, '#00ff66', 3);
            updateHearts();
            updateHud();
            if (boss.hp <= 0) {
                startActiveBossVictoryCutscene();
                return true;
            }
        }
        return false;
    }
    return false;
}

export function applyPlayerLaserDamage() {
    const player = state.player;
    if (player?.shipType === 'cadran') return applyPlayerSweepDamage();
    if (!player || player.shipType !== 'destrier' || player.laserTimer <= 0) return false;

    const beamWidth = 7;
    for (let i = state.invaders.length - 1; i >= 0; i--) {
        const invader = state.invaders[i];
        if (invader.y > player.y || Math.abs(invader.x - player.x) > invader.radius + beamWidth) continue;

        invader.hp -= 0.45 * player.damageLevel;
        if (player.laserTimer % 12 === 0) createParticles(player.x, invader.y, '#ff007f', 2);
        if (invader.hp > 0) continue;

        sound.playExplosion(invader.type === 'tank' || invader.type === 'battery');
        createParticles(invader.x, invader.y, invader.color, 18);
        addScore(invader.points);
        state.kills++;
        if (invader.type === 'battery') {
            state.powerups.push(new PowerUp(invader.x, invader.y, 'battery'));
        } else if (Math.random() < 0.18) {
            state.powerups.push(new PowerUp(invader.x, invader.y));
        }
        if (invader.type === 'splitter') spawnSplitterDrones(invader);
        releaseSapeurShield(invader);
        state.invaders.splice(i, 1);
    }

    const boss = state.boss;
    if (state.current === GameState.BOSS_FIGHT && boss?.type === 'ensemble' && !boss.defeated) {
        const target = boss.beamTargetAt(player.x, player.y);
        if (target) {
            boss.damagePart(target, 0.45 * player.damageLevel);
            if (player.laserTimer % 12 === 0) createParticles(player.x, target.y, target.color, 3);
            updateHearts();
            updateHud();
            return boss.defeated;
        }
        return false;
    }
    if (state.current === GameState.BOSS_FIGHT && boss?.type === 'cadran' && !boss.defeated) {
        if (boss.y < player.y
            && Math.abs(boss.x - player.x) < boss.outerRadius() + beamWidth / 2) {
            boss.takeDamage(0.45 * player.damageLevel);
            if (player.laserTimer % 12 === 0) createParticles(player.x, boss.y, '#00ff66', 3);
            updateHearts();
            updateHud();
            if (boss.hp <= 0) {
                startCadranVictoryCutscene();
                return true;
            }
        }
        return false;
    }
    if (state.current === GameState.BOSS_FIGHT && boss?.type === 'ruche' && !boss.defeated) {
        if (boss.introTimer > 0) return false;
        const cellR = typeof boss.cellRadius === 'function' ? boss.cellRadius() : 34;
        let lowest = null;
        let lowestY = -Infinity;
        for (const cell of boss.livingCells()) {
            const pos = boss.cellPosition(cell);
            if (pos.y > player.y) continue;
            if (Math.abs(pos.x - player.x) > cellR + beamWidth / 2) continue;
            if (pos.y > lowestY) {
                lowestY = pos.y;
                lowest = { cell, pos };
            }
        }
        if (lowest) {
            if (lowest.cell.shieldTimer > 0) {
                if (player.laserTimer % 12 === 0) createParticles(player.x, lowest.pos.y, '#00f0ff', 3);
                return false;
            }
            const died = boss.damageCell(lowest.cell, 0.45 * player.damageLevel);
            if (player.laserTimer % 12 === 0) createParticles(player.x, lowest.pos.y, '#ffb300', 3);
            updateHearts();
            updateHud();
            if (died) handleRucheCellDeath(boss, lowest.cell);
            if (boss.livingCellCount() === 0) {
                startRucheVictoryCutscene();
                return true;
            }
            return boss.defeated;
        }
        return false;
    }
    if (state.current === GameState.BOSS_FIGHT && boss && !boss.defeated
        && Math.abs(boss.x - player.x) < 60) {
        const intercepted = (boss.shields || []).some(shield =>
            Math.abs(shield.x - player.x) < shield.radius + beamWidth
            && shield.y < player.y
            && shield.y > boss.y - 80
        );
        if (!intercepted) {
            boss.takeDamage(0.45 * player.damageLevel);
            if (player.laserTimer % 12 === 0) createParticles(player.x, boss.y + 35, '#ff007f', 3);
            updateHearts();
            updateHud();
            if (boss.hp <= 0) {
                startActiveBossVictoryCutscene();
                return true;
            }
        }
    }
    return false;
}

/* ==============================================================
   UI, HUD, AND SCREENS
   ============================================================== */
const hudScore = document.getElementById('hud-score');
const hudCombo = document.getElementById('hud-combo');
const hudWave = document.getElementById('hud-wave');
const hudSpeed = document.getElementById('hud-speed');
const hudNovaFill = document.getElementById('hud-nova-fill');
const hudHearts = document.getElementById('hud-hearts');
const hudStatus = document.getElementById('hud-status');
const bossHealthEl = document.getElementById('boss-health');
const bossHealthFillEl = document.getElementById('boss-health-fill');
const bossHealthTextEl = document.getElementById('boss-health-text');
const bossHealthTrackEl = document.querySelector('.boss-health-track');
const ensembleHealthEl = document.getElementById('ensemble-health');
const ensembleVioletFillEl = document.getElementById('ensemble-violet-fill');
const ensembleRoseFillEl = document.getElementById('ensemble-rose-fill');
const rucheHealthEl = document.getElementById('ruche-health');

export function updateHud() {
    if (hudScore) hudScore.textContent = state.score.toLocaleString();
    if (hudCombo) hudCombo.textContent = `x${state.combo.toFixed(1)} Combo`;
    if (hudSpeed) hudSpeed.textContent = `${state.gameSpeed % 1 === 0 ? state.gameSpeed : state.gameSpeed.toFixed(2)}x`;
    if (hudWave) {
        hudWave.textContent = state.bossActive
            ? (state.boss?.type === 'ensemble'
                ? 'ENSEMBLE'
                : state.boss?.type === 'cadran'
                    ? 'CADRAN'
                    : state.boss?.type === 'ruche' ? 'LA RUCHE' : 'Le noble Destrier')
            : state.wave;
    }
    if (hudStatus) {
        if (state.player && state.player.empTimer > 0) hudStatus.classList.remove('hidden');
        else hudStatus.classList.add('hidden');
    }
    if (hudNovaFill) {
        hudNovaFill.style.width = `${state.player ? state.player.novaCharge : 0}%`;
    }
    if (touchNovaBtn) {
        const abilityLabel = touchNovaBtn.querySelector('span');
        if (abilityLabel) abilityLabel.textContent = state.player?.shipType === 'destrier'
            ? 'LASER'
            : state.player?.shipType === 'cadran' ? 'SWEEP' : 'NOVA';
        touchNovaBtn.classList.remove('boss-disabled');
        if (state.player && state.player.novaCharge >= 98) {
            touchNovaBtn.classList.add('ready');
        } else {
            touchNovaBtn.classList.remove('ready');
        }
    }
    if (bossHealthEl && bossHealthFillEl) {
        if (state.bossActive && state.boss && !state.boss.defeated) {
            bossHealthEl.classList.remove('hidden');
            const isEnsemble = state.boss.type === 'ensemble';
            const isRuche = state.boss.type === 'ruche';
            bossHealthTrackEl?.classList.toggle('hidden', isEnsemble);
            ensembleHealthEl?.classList.toggle('hidden', !isEnsemble);
            rucheHealthEl?.classList.toggle('hidden', !isRuche);
            if (isEnsemble) {
                const [violet, rose] = state.boss.parts;
                if (bossHealthTextEl) {
                    bossHealthTextEl.textContent = state.boss.parts.some((part) => part.rage)
                        ? `ENSEMBLE — ${state.boss.parts.find((part) => part.rage)?.name} EN RAGE`
                        : 'ENSEMBLE';
                }
                if (ensembleVioletFillEl) ensembleVioletFillEl.style.width = `${(violet.hp / violet.maxHp) * 100}%`;
                if (ensembleRoseFillEl) ensembleRoseFillEl.style.width = `${(rose.hp / rose.maxHp) * 100}%`;
            } else if (isRuche) {
                if (bossHealthTextEl) bossHealthTextEl.textContent = 'LA RUCHE';
                const pct = Math.max(0, Math.min(100, (state.boss.hp / state.boss.maxHp) * 100));
                bossHealthFillEl.style.width = `${pct}%`;
                const fills = rucheHealthEl?.querySelectorAll('.ruche-health-fill');
                if (fills && state.boss.cells) {
                    state.boss.cells.forEach((cell, index) => {
                        const fill = fills[index];
                        if (!fill) return;
                        fill.style.width = `${Math.max(0, Math.min(100, (cell.hp / cell.maxHp) * 100))}%`;
                        fill.parentElement?.classList.toggle('dead', cell.hp <= 0);
                    });
                }
            } else {
                if (bossHealthTextEl) {
                    bossHealthTextEl.textContent = state.boss.type === 'cadran'
                        ? 'CADRAN'
                        : 'Le noble Destrier';
                }
                const pct = Math.max(0, Math.min(100, (state.boss.hp / state.boss.maxHp) * 100));
                bossHealthFillEl.style.width = `${pct}%`;
            }
        } else {
            bossHealthEl.classList.add('hidden');
            bossHealthTrackEl?.classList.remove('hidden');
            ensembleHealthEl?.classList.add('hidden');
            rucheHealthEl?.classList.add('hidden');
        }
    }
}

function getActiveStyleUpgrade() {
    return state.player?.shipType === 'destrier'
        ? DESTRIER_STYLE_UPGRADE
        : state.player?.shipType === 'cadran' ? CADRAN_STYLE_UPGRADE : STYLE_UPGRADE;
}

function getActiveShipSkins() {
    return state.player?.shipType === 'destrier'
        ? DESTRIER_SKINS
        : state.player?.shipType === 'cadran' ? CADRAN_SKINS : SHIP_SKINS;
}

function createUpgradeCard({ icon, iconStyle = '', name, badge, desc, descStyle = '', variantClass = '', maxed = false, disabled = false, shortcutIndex = null, onSelect = null }) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'upgrade-card' + (variantClass ? ` ${variantClass}` : '') + (maxed ? ' maxed' : '');
    card.disabled = disabled;
    const keyBadge = shortcutIndex !== null ? `<span class="upgrade-key" aria-hidden="true">${shortcutIndex}</span>` : '';
    card.innerHTML = `
       <div class="upgrade-icon" ${iconStyle ? `style="${iconStyle}"` : ''}>${icon}</div>
       <div class="upgrade-info">
          <div class="upgrade-title">
             <span>${name}</span>
             <span><span class="upgrade-level-badge">${badge}</span> ${keyBadge}</span>
          </div>
          <div class="upgrade-desc" ${descStyle ? `style="${descStyle}"` : ''}>${desc}</div>
       </div>`;
    if (onSelect && !disabled) {
        card.addEventListener('click', onSelect);
    }
    return card;
}

function createActiveStyleCard(shortcutIndex = null) {
    const styleUpgrade = getActiveStyleUpgrade();
    const skins = getActiveShipSkins();
    const currentSkinIdx = state.player ? state.player.skinIndex : 0;
    const isMaxed = currentSkinIdx >= skins.length - 1;
    return createUpgradeCard({
        icon: styleUpgrade.icon,
        iconStyle: 'background: rgba(255, 234, 0, 0.15); border-color: #ffea00;',
        name: styleUpgrade.name,
        badge: isMaxed ? 'MAX' : `Châssis ${currentSkinIdx + 2}/10`,
        desc: styleUpgrade.getDesc(currentSkinIdx),
        descStyle: 'color: #f1f5f9;',
        variantClass: 'style-card',
        maxed: isMaxed,
        disabled: isMaxed,
        shortcutIndex,
        onSelect: () => {
            styleUpgrade.apply(state.player);
            closeUpgradeScreen();
        }
    });
}

export function updateHearts() {
    if (!hudHearts || !state.player) return;
    if (state.bossActive) {
        hudHearts.innerHTML = `
            <div class="player-health-bar">
                <div class="player-health-fill" style="width:${Math.max(0, Math.min(100, (state.player.health / state.player.maxHealth) * 100))}%"></div>
            </div>
        `;
        return;
    }
    hudHearts.innerHTML = '';
    for (let i = 0; i < state.player.maxHealth; i++) {
        const h = document.createElement('span');
        h.className = 'heart' + (i >= state.player.health ? ' lost' : '');
        h.textContent = '♥';
        hudHearts.appendChild(h);
    }
}

/* --- Level Up & Rewards --- */
export function presentLevelUpChoices() {
    state.current = GameState.UPGRADING;
    sound.playLevelUp();
    const container = document.getElementById('upgrades-container');
    if (!container) return;
    container.innerHTML = '';
    container.classList.remove('upgrades-container--grid');

    container.appendChild(createActiveStyleCard(1));

    const shuffled = [...RANDOM_UPGRADE_POOL].sort(() => Math.random() - 0.5);
    const choices = shuffled.slice(0, 3);
    choices.forEach((upg, index) => {
        const currentLvl = (state.player && state.player.upgrades[upg.id]) || 0;
        const nextLvl = currentLvl + 1;
        container.appendChild(createUpgradeCard({
            icon: upg.icon,
            name: upg.name,
            badge: `Niv. ${nextLvl}`,
            desc: upg.getDesc(nextLvl),
            shortcutIndex: index + 2,
            onSelect: () => selectRandomUpgrade(upg)
        }));
    });

    const subTitle = document.getElementById('levelup-subtitle');
    if (subTitle) subTitle.textContent = `FIN DE LA VAGUE ${state.wave} — AMÉLIORATION DISPONIBLE`;
    showScreen('levelup-screen');
    document.getElementById('change-ship-btn')?.classList.remove('hidden');
}
 
export function selectRandomUpgrade(upg) {
    if (!state.player) return;
    state.player.upgrades[upg.id] = (state.player.upgrades[upg.id] || 0) + 1;
    upg.apply(state.player, state.player.upgrades[upg.id]);
    sound.playPowerup();
    closeUpgradeScreen();
}
 
export function closeUpgradeScreen() {
    hideScreen('levelup-screen');
    if (state.current === GameState.BOSS_REWARDS) return;
    if (state.wave === 15 && state.bossActive) return;

    if (startupTarget !== null) {
        continueStartupPreparation();
        return;
    }

    startWave(state.wave + 1);
    state.current = GameState.PLAYING;
}

function continueStartupPreparation() {
    if (startupCheckpoints.length === 0) {
        const targetWave = startupTarget;
        startupTarget = null;
        startupBossRewardActive = false;
        state.current = GameState.PLAYING;
        startWave(targetWave);
        return;
    }

    const checkpoint = startupCheckpoints.shift();
    state.wave = checkpoint;
    startupBossRewardActive = checkpoint === 15 || checkpoint === 30 || checkpoint === 45 || checkpoint === 60;
    state.invaders = [];
    state.enemyBullets = [];
    state.bullets = [];
    state.trackerQueue = [];
    updateHud();

    if (startupBossRewardActive) {
        state.bossRewardStage = 0;
        state.current = GameState.BOSS_REWARDS;
        openBossRewards();
    } else {
        presentLevelUpChoices();
    }
}

/* --- Victory Logic --- */
function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function showVictoryScreen() {
    state.current = GameState.BOSS_REWARDS;
    markBossDefeated();
    if (state.victoryBossType === 'cadran') {
        markCadranDefeated();
    }
    if (state.victoryBossType === 'ruche') {
        markRucheDefeated();
    }
    const timeEl = document.getElementById('victory-time');
    const subtitleEl = document.getElementById('victory-subtitle');
    const unlockEl = document.getElementById('victory-unlock');
    if (state.victoryBossType === 'ensemble') {
        localStorage.setItem(ENSEMBLE_DEFEATED_KEY, 'true');
        updateStartOptions();
    }
    if (subtitleEl) {
        subtitleEl.textContent = state.victoryBossType === 'ensemble'
            ? 'Ensemble est vaincu !'
            : state.victoryBossType === 'cadran'
                ? 'Cadran est arrêté !'
                : state.victoryBossType === 'ruche'
                    ? 'La reine s\'est enfuie !'
                    : 'Le noble Destrier est vaincu !';
    }
    if (unlockEl) {
        unlockEl.textContent = state.victoryBossType === 'ensemble'
            ? '🏆 Départ débloqué : VAGUE 31 — Après Ensemble !'
            : state.victoryBossType === 'cadran'
                ? '🏆 Classe Cadran débloquée ! Départ débloqué : VAGUE 46 — le périmètre est brisé !'
                : state.victoryBossType === 'ruche'
                    ? '🏆 Départ débloqué : VAGUE 61 — Après La Ruche !'
                    : '🏆 Classe Destrier débloquée ! Départ débloqué : VAGUE 16 !';
    }
    showScreen('victory-screen');
    if (timeEl) timeEl.textContent = formatTime(state.totalPlaySeconds);
}

export function continueFromVictory() {
    hideScreen('victory-screen');
    state.bossRewardStage = 0;
    openBossRewards();
}

export function applyBossReward(upgrade) {
    if (!state.player) return;
    state.player.upgrades[upgrade.id] = (state.player.upgrades[upgrade.id] || 0) + 1;
    upgrade.apply(state.player, state.player.upgrades[upgrade.id]);
    sound.playPowerup();
    state.bossRewardStage++;
    
    if (state.bossRewardStage < 2) {
       openBossRewards();
    } else {
       openStyleReward();
    }
}

export function openBossRewards() {
    const screen = document.getElementById('levelup-screen');
    const container = document.getElementById('upgrades-container');
    const subtitle = document.getElementById('levelup-subtitle');
    if (!screen || !container || !subtitle) return;

    container.innerHTML = '';
    container.classList.add('upgrades-container--grid');
    document.getElementById('change-ship-btn')?.classList.remove('hidden');
    subtitle.textContent = state.bossRewardStage === 0
        ? 'RÉCOMPENSE BOSS — CHOISISSEZ VOTRE 1ER AMÉLIORATION'
        : 'RÉCOMPENSE BOSS — CHOISISSEZ VOTRE 2E AMÉLIORATION';

    RANDOM_UPGRADE_POOL.forEach((upg, index) => {
        const currentLvl = (state.player && state.player.upgrades[upg.id]) || 0;
        const nextLvl = currentLvl + 1;
        container.appendChild(createUpgradeCard({
            icon: upg.icon,
            name: upg.name,
            badge: `Niv. ${nextLvl}`,
            desc: upg.getDesc(nextLvl),
            shortcutIndex: index < 4 ? index + 1 : null,
            onSelect: () => applyBossReward(upg)
        }));
    });

    showScreen('levelup-screen');
}

export function openStyleReward() {
    const screen = document.getElementById('levelup-screen');
    const container = document.getElementById('upgrades-container');
    const subtitle = document.getElementById('levelup-subtitle');
    if (!screen || !container || !subtitle) return;

    container.innerHTML = '';
    container.classList.remove('upgrades-container--grid');
    document.getElementById('change-ship-btn')?.classList.remove('hidden');
    subtitle.textContent = 'RÉCOMPENSE BOSS — CHOISISSEZ VOTRE STYLE GRATUIT';
    const styleUpgrade = getActiveStyleUpgrade();
    const skins = getActiveShipSkins();
    const maxed = state.player.skinIndex >= skins.length - 1;

    const card = createUpgradeCard({
        icon: styleUpgrade.icon,
        iconStyle: 'background: rgba(255, 234, 0, 0.15); border-color: #ffea00;',
        name: styleUpgrade.name,
        badge: maxed ? 'MAX' : `Châssis ${state.player.skinIndex + 2}/10`,
        desc: styleUpgrade.getDesc(state.player.skinIndex),
        descStyle: 'color: #f1f5f9;',
        variantClass: 'style-card',
        maxed,
        // Not disabled when maxed: clicking it is how the player confirms
        // and leaves the boss-reward flow.
        shortcutIndex: 1,
        onSelect: () => {
            if (!maxed) styleUpgrade.apply(state.player);
            hideScreen('levelup-screen');
            state.bossRewardStage = 0;

            if (state.player) {
                state.player.maxHealth = Math.max(3, state.player.maxHealth);
                if (state.player.health < 3) state.player.health = 3;
                updateHearts();
            }

            if (startupBossRewardActive) {
                continueStartupPreparation();
                return;
            }

            const banner = document.getElementById('wave-banner');
            if (banner) {
                banner.textContent = 'COMBAT TERMINÉ';
                banner.classList.add('active');
            }
            state.current = GameState.PLAYING;
            if (state.victoryBossType === 'ensemble' || state.victoryBossType === 'cadran' || state.victoryBossType === 'ruche') {
                state.bossActive = false;
                state.boss = null;
                state.finalVictory = false;
                state.waveSpawning = false;
                startWave(state.victoryBossType === 'cadran'
                    ? SCREEN_LIMIT_BREAK_WAVE
                    : state.victoryBossType === 'ruche' ? 61 : 31);
            } else {
                startWave(16);
            }
        }
    });
    container.appendChild(card);
    showScreen('levelup-screen');
}

document.addEventListener('click', (event) => {
    if (event.target && event.target.id === 'victory-continue-btn') {
        continueFromVictory();
    }
});

/* ==============================================================
   GAME FLOW
   ============================================================== */
export function endGame() {
    if (state.current === GameState.GAMEOVER) return;
    state.current = GameState.GAMEOVER;
    hideTutorialHint();
    sound.playExplosion(true);
    saveTopRun();
    const isNewRecord = state.score > state.highScore && state.score > 0;
    if (isNewRecord) {
        state.highScore = state.score;
        localStorage.setItem('neon_invaders_high', state.highScore.toString());
    }
    const goScore = document.getElementById('go-score');
    const goBest = document.getElementById('go-best');
    const goWave = document.getElementById('go-wave');
    const goKills = document.getElementById('go-kills');
    const goSpeed = document.getElementById('go-speed');
    const goRecordBadge = document.getElementById('go-record-badge');
    if (goRecordBadge) goRecordBadge.classList.toggle('hidden', !isNewRecord);
    if (goScore) goScore.textContent = state.score.toLocaleString();
    if (goBest) goBest.textContent = state.highScore.toLocaleString();
    if (goWave) goWave.textContent = state.wave;
    if (goKills) goKills.textContent = state.kills;
    if (goSpeed) goSpeed.textContent = `${state.gameSpeed % 1 === 0 ? state.gameSpeed : state.gameSpeed.toFixed(2)}x`;

    showScreen('gameover-screen');
}

export function initGame(startAtWave = null) {
    const startingWave = state.developerMode
        ? state.developerStartWave
        : (startAtWave ?? 1);
    resize();
    sound.init();
    if (!getUnlockedShips().includes(state.selectedShip)) saveSelectedShip('nova');
    state.player = new PlayerShip();
    state.bullets = [];
    state.enemyBullets = [];
    state.invaders = [];
    state.powerups = [];
    state.particles = [];
    state.shockwaves = [];
    state.warnings = [];
    state.trackerQueue = [];
    state.targetX = state.width / 2;
    state.targetY = state.height - 52;
    state.keys.left = false;
    state.keys.right = false;
    state.keys.up = false;
    state.keys.down = false;
    state.isTouching = false;
    state.totalPlaySeconds = 0;
    state.bossActive = false;
    state.boss = null;
    state.cadranScreenLimitDestroyed = startingWave >= SCREEN_LIMIT_BREAK_WAVE;
    state.bossRewardStage = 0;
    state.victoryBossType = null;
    state.finalVictory = false;
    state.victoryCutsceneTimer = 0;
    
    const tierEl = document.getElementById('hud-tier');
    if (tierEl && SHIP_SKINS.length > 0) {
        tierEl.textContent = state.player.shipType === 'destrier'
            ? DESTRIER_SKINS[0].name
            : state.player.shipType === 'cadran' ? CADRAN_SKINS[0].name : SHIP_SKINS[0].name;
    }
    state.score = 0;
    state.combo = 1.0;
    state.comboTimer = 0;
    state.kills = 0;
    
    updateHearts();
    
    hideAllScreens();
    hideTutorialHint();
    setPauseQuitConfirmVisible(false);
    state.pausedFromState = null;
    document.getElementById('boss-health')?.classList.add('hidden');
    
    const pauseBtn = document.getElementById('pause-btn');
    if (pauseBtn) pauseBtn.textContent = 'PAUSE';
    
    state.current = GameState.PLAYING;
    updateDeveloperModeIndicator();
    if (state.developerMode || startingWave > 1) {
        startupTarget = startingWave;
        startupCheckpoints = [];
        for (let checkpoint = 5; checkpoint < startingWave; checkpoint += 5) {
            startupCheckpoints.push(checkpoint);
        }
        startupBossRewardActive = false;
        continueStartupPreparation();
    } else {
        startupTarget = null;
        startupCheckpoints = [];
        startupBossRewardActive = false;
        startWave(1);
    }
}

export function startWave(waveNum) {
    state.wave = waveNum;
    state.waveSpawning = true;
    state.warnings = [];
    state.trackerQueue = [];

    // End-of-wave recovery: each wave completed restores one hull point
    // (capped at the player's maximum health). The first wave has no
    // preceding wave to recover from, so skip it.
    if (waveNum > 1 && state.player && state.player.healOneAtWaveEnd) {
        state.player.healOneAtWaveEnd();
    }
    const banner = document.getElementById('wave-banner');
    if (banner) {
        banner.textContent = `VAGUE ${state.wave}`;
        banner.classList.add('active');
        setTimeout(() => banner.classList.remove('active'), 1800);
    }

    if (waveNum === 1 && !state.developerMode) {
        showTutorialHint(
            'started',
            '✥',
            `${getMovementHintText()}Le tir est automatique — empêchez tout ennemi de franchir la ligne du bas.`,
            8000
        );
    }

    if (waveNum === 15) {
        startBossFight();
        return;
    }
    if (waveNum === 30) {
        startEnsembleFight();
        return;
    }
    if (waveNum === 45) {
        startCadranFight();
        return;
    }
    if (waveNum === 60) {
        startRucheFight();
        return;
    }

    const cols = Math.min(7, Math.max(4, Math.floor(state.width / 80)));
    const rows = Math.min(5, 2 + Math.floor((state.wave - 1) / 3));
    const colSpacing = Math.min(85, (state.width - 70) / cols);
    const startX = (state.width - (cols - 1) * colSpacing) / 2;
    
    const availableTypes = ['scout'];
    if (state.wave >= 2) availableTypes.push('dart');
    if (state.wave >= 3) availableTypes.push('tank');
    if (state.wave >= 4) availableTypes.push('splitter');
    if (state.wave >= 5) availableTypes.push('disruptor');
    if (state.wave >= 6) availableTypes.push('phantom');
    if (state.wave >= 7) availableTypes.push('healer');
    
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            let type = availableTypes[Math.floor(Math.random() * availableTypes.length)];
            if (r === 0 && state.wave >= 3 && Math.random() < 0.4) {
                type = (state.wave >= 5 && Math.random() < 0.5) ? 'disruptor' : 'tank';
            }
            const x = startX + c * colSpacing;
            const y = -60 - r * 55;
            state.invaders.push(new Invader(x, y, type, state.wave, rollElite(state.wave)));
        }
    }

    // Spawn 0 to 3 battery enemies starting on Wave 2
    if (state.wave >= 2) {
        const spawnBonus = state.player ? (state.player.batterySpawnBonus || 0) : 0;
        const biasedRandom = Math.min(0.999, Math.random() + spawnBonus * 0.4);
        const batteryCount = Math.floor(biasedRandom * 4); // 0, 1, 2, or 3

        const candidateIndices = [];
        for (let idx = 0; idx < state.invaders.length; idx++) {
            candidateIndices.push(idx);
        }
        candidateIndices.sort(() => Math.random() - 0.5);

        for (let b = 0; b < Math.min(batteryCount, candidateIndices.length); b++) {
            const targetIdx = candidateIndices[b];
            const oldInv = state.invaders[targetIdx];
            state.invaders[targetIdx] = new Invader(oldInv.baseX, oldInv.y, 'battery', state.wave, rollElite(state.wave));
        }
    }

    // Sapeurs (Shield Projectors) from Wave 8: they replace formation slots
    // (like the battery carriers above) so the wave size stays put, building
    // up 1 → 2 → 3 → 4 every two waves and never exceeding 4 per wave.
    // Converted after the battery carriers, and never overwriting one.
    if (state.wave >= SAPEUR_MIN_WAVE) {
        const candidateIndices = [];
        for (let idx = 0; idx < state.invaders.length; idx++) {
            if (state.invaders[idx].type !== 'battery') candidateIndices.push(idx);
        }
        candidateIndices.sort(() => Math.random() - 0.5);

        const sapeurCount = Math.min(sapeurCountForWave(state.wave), candidateIndices.length);
        for (let s = 0; s < sapeurCount; s++) {
            const targetIdx = candidateIndices[s];
            const oldInv = state.invaders[targetIdx];
            const sapeur = new Invader(oldInv.baseX, oldInv.y, 'sapeur', state.wave, rollElite(state.wave));
            // Stagger the first switch by up to a second so several sapeurs
            // spawning together do not alternate (and blip) in lockstep.
            sapeur.shieldSwitchTimer = Math.floor(Math.random() * 60);
            state.invaders[targetIdx] = sapeur;
        }
    }

    let trackerCount = 0;
    if (state.wave >= 4) {
        if (state.wave < 30) {
            trackerCount = Math.min(3, Math.floor(state.wave / 4));
        } else {
            trackerCount = 3 + Math.floor((state.wave - 15) / 15);
        }
    }
    for (let i = 0; i < trackerCount; i++) {
        const spawnTimer = 400 + i * 450; 
        const spawnX = Math.random() < 0.5 ? 50 : state.width - 50;
        state.trackerQueue.push({ timer: spawnTimer, x: spawnX, warned: false });
    }

    state.waveSpawning = false;
    updateHud();
}

/* ==============================================================
   MAIN LOOP
   ============================================================== */
function update() {
    if (state.current === GameState.GAMEOVER || state.current === GameState.MENU) return;

    if (state.current === GameState.PLAYING || state.current === GameState.BOSS_FIGHT) {
        maybeShowContextualTutorialHints();
    }
    
    if (state.current === GameState.BOSS_FIGHT) {
        if (state.boss?.type === 'ensemble') updateEnsembleFight();
        else if (state.boss?.type === 'cadran') updateCadranFight();
        else if (state.boss?.type === 'ruche') updateRucheFight();
        else updateBossFight();
        return;
    }
    
    if (state.current === GameState.BOSS_CUTSCENE) {
        const finished = state.boss?.type === 'ensemble'
            ? updateEnsembleVictoryCutscene()
            : state.boss?.type === 'cadran'
                ? updateCadranVictoryCutscene()
                : state.boss?.type === 'ruche'
                    ? updateRucheVictoryCutscene()
                    : updateBossVictoryCutscene();
        if (finished) {
            state.boss = null;
            state.bossActive = false;
            updateHearts();
            updateHud();
            showVictoryScreen();
        }
        return;
    }
    if (state.current === GameState.BOSS_REWARDS) return;
    
    if (state.current === GameState.PLAYING) {
        // Combo Timer
        if (state.comboTimer > 0) state.comboTimer--;
        else if (state.combo > 1.0) {
            state.combo = +(state.combo - 0.05).toFixed(1);
            state.comboTimer = 30;
            updateHud();
        }
        
        state.player.update();
        applyPlayerLaserDamage();
        if (hudNovaFill) hudNovaFill.style.width = `${state.player.novaCharge}%`;
        
        if (touchNovaBtn) {
            if (state.player.novaCharge >= 98) touchNovaBtn.classList.add('ready');
            else touchNovaBtn.classList.remove('ready');
        }

        if (!state.waveSpawning && state.invaders.length === 0 && state.trackerQueue.length > 0) {
            if (state.trackerQueue[0].timer > 120) {
                state.trackerQueue[0].timer = 120;
            }
        }
        
        for (let i = state.trackerQueue.length - 1; i >= 0; i--) {
            const tq = state.trackerQueue[i];
            tq.timer--;
            if (tq.timer <= 120 && !tq.warned) {
                tq.warned = true;
                state.warnings.push({ x: tq.x, life: 120, maxLife: 120 });
            }
            if (tq.timer <= 0) {
                state.invaders.push(new Invader(tq.x, -20, 'tracker', state.wave, rollElite(state.wave)));
                state.trackerQueue.splice(i, 1);
            }
        }

        for (let i = state.warnings.length - 1; i >= 0; i--) {
            state.warnings[i].life--;
            if (state.warnings[i].life <= 0) state.warnings.splice(i, 1);
        }
        
        if (!state.waveSpawning && state.invaders.length === 0 && state.trackerQueue.length === 0) {
            if (state.finalVictory) return;
            if (state.wave % 5 === 0) {
                presentLevelUpChoices();
            } else {
                startWave(state.wave + 1);
            }
            return;
        }

        // Update Bullets
        for (let i = state.bullets.length - 1; i >= 0; i--) {
            const b = state.bullets[i];
            b.update();
            if (b.life <= 0 || b.y < -20 || b.x < 0 || b.x > state.width) {
                state.bullets.splice(i, 1);
                continue;
            }
            
            // Player bullet vs Enemy Bullet
            let bulletRemoved = false;
            for (let ebIdx = state.enemyBullets.length - 1; ebIdx >= 0; ebIdx--) {
                const eb = state.enemyBullets[ebIdx];
                const distEB = Math.hypot(b.x - eb.x, b.y - eb.y);
                if (distEB < b.radius + eb.radius + 4) {
                    sound.playBulletIntercept();
                    createParticles((b.x + eb.x) / 2, (b.y + eb.y) / 2, '#ffffff', 8);
                    createParticles(eb.x, eb.y, '#ff0055', 6);
                    state.enemyBullets.splice(ebIdx, 1);
                    if (b.pierce <= 0) {
                        state.bullets.splice(i, 1);
                        bulletRemoved = true;
                    } else {
                        b.pierce--;
                    }
                    break;
                }
            }
            if (bulletRemoved) continue;
            
            // Player Bullet vs Powerups (Batteries ignore player bullets)
            for (let pIdx = state.powerups.length - 1; pIdx >= 0; pIdx--) {
                const p = state.powerups[pIdx];
                if (p.type === 'battery') continue;
                const distP = Math.hypot(b.x - p.x, b.y - p.y);
                if (distP < b.radius + p.radius) {
                    sound.playPowerup();
                    createParticles(p.x, p.y, p.color, 20);
                    if (p.type === 'triple') {
                        state.player.tripleShotTimer = 480;
                    } else if (p.type === 'rapid') {
                        state.player.rapidFireTimer = 420;
                    } else if (p.type === 'shield') {
                        state.player.shieldTimer = 550;
                    }
                    state.powerups.splice(pIdx, 1);
                    state.bullets.splice(i, 1);
                    bulletRemoved = true;
                    break;
                }
            }
            if (bulletRemoved) continue;

            // Player bullet vs Invaders
            for (let j = state.invaders.length - 1; j >= 0; j--) {
                const inv = state.invaders[j];
                const dist = Math.hypot(b.x - inv.x, b.y - inv.y);
                if (dist < b.radius + inv.radius) {
                    if (isShieldProtected(inv)) {
                        state.bullets.splice(i, 1);
                        createParticles(b.x, b.y, '#00f0ff', 6);
                        sound.playBulletIntercept();
                        break;
                    }
                    inv.hp -= b.damage;
                    createParticles(b.x, b.y, inv.color, 5);
                    if (b.pierce <= 0) state.bullets.splice(i, 1);
                    else b.pierce--;
                    
                    if (inv.hp <= 0) {
                        sound.playExplosion(inv.type === 'tank' || inv.type === 'battery');
                        createParticles(inv.x, inv.y, inv.color, 22);
                        addScore(inv.points);
                        state.kills++;
                        
                        if (inv.type === 'splitter') {
                            const [drone1, drone2] = spawnSplitterDrones(inv);
                            drone1.wobble = 0;
                            drone2.wobble = Math.PI;
                        }
                        if (inv.type === 'battery') {
                            state.powerups.push(new PowerUp(inv.x, inv.y, 'battery'));
                        } else if (Math.random() < 0.18) {
                            state.powerups.push(new PowerUp(inv.x, inv.y));
                        }
                        releaseSapeurShield(inv);
                        state.invaders.splice(j, 1);
                    }
                    break;
                }
            }
        }

        // Update Enemy Bullets
        for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
            const eb = state.enemyBullets[i];
            eb.update();
            if (eb.y > state.height + 20) {
                state.enemyBullets.splice(i, 1);
                continue;
            }
            const distPlayer = Math.hypot(eb.x - state.player.x, eb.y - state.player.y);
            if (distPlayer < eb.radius + state.player.radius) {
                if (eb.isEmp) {
                    state.player.empTimer = 180;
                    createParticles(state.player.x, state.player.y, '#ff00aa', 15);
                    updateHud();
                }
                state.enemyBullets.splice(i, 1);
                state.player.takeDamage();
            }
        }

        // Update Invaders
        for (let i = state.invaders.length - 1; i >= 0; i--) {
            const inv = state.invaders[i];
            inv.update();
            if (state.height > 100 && inv.y > state.height + inv.radius + 10 && inv.y > 0) {
                sound.playBreach();
                triggerBreachWarning();
                triggerShake(10);
                if (state.player) state.player.takeDamage();
                releaseSapeurShield(inv);
                state.invaders.splice(i, 1);
                continue;
            }
            const distPlayer = Math.hypot(inv.x - state.player.x, inv.y - state.player.y);
            if (distPlayer < inv.radius + state.player.radius) {
                state.player.takeDamage();
                createParticles(inv.x, inv.y, inv.color, 20);
                releaseSapeurShield(inv);
                state.invaders.splice(i, 1);
                continue;
            }
        }
        
        // Effects & Powerups update loop (including physical ship pickup for batteries)
        for (let i = state.powerups.length - 1; i >= 0; i--) {
            const p = state.powerups[i];
            p.update();

            if (p.type === 'battery' && state.player) {
                const distPlayer = Math.hypot(p.x - state.player.x, p.y - state.player.y);
                if (distPlayer < p.radius + state.player.radius) {
                    sound.playPowerup();
                    createParticles(p.x, p.y, '#b042ff', 22);
                    state.player.novaCharge = Math.min(100, state.player.novaCharge + 33.34);
                    if (state.player.novaCharge >= 98) {
                        showTutorialHint('special-ready', '⚡', `Batterie récupérée : spécial ${getSpecialLabel()} prêt !`, 6500);
                    } else {
                        showTutorialHint('battery-picked-up', '⚡', 'Batterie récupérée : environ trois batteries remplissent la jauge du spécial.', 6000);
                    }
                    updateHud();
                    state.powerups.splice(i, 1);
                    continue;
                }
            }

            if (p.life <= 0 || p.y > state.height + 30) state.powerups.splice(i, 1);
        }
        for (let i = state.particles.length - 1; i >= 0; i--) {
            const pt = state.particles[i];
            pt.update();
            if (pt.life <= 0) state.particles.splice(i, 1);
        }
        for (let i = state.shockwaves.length - 1; i >= 0; i--) {
            const sw = state.shockwaves[i];
            sw.update();
            if (sw.finished) state.shockwaves.splice(i, 1);
        }
    }
}

function draw() {
    state.ctx.save();
    state.ctx.scale(state.dpr, state.dpr);
    
    if (state.shake > 0) {
        const rx = (Math.random() - 0.5) * state.shake;
        const ry = (Math.random() - 0.5) * state.shake;
        state.ctx.translate(rx, ry);
        state.shake *= 0.88;
        if (state.shake < 0.2) state.shake = 0;
    }
    
    state.ctx.fillStyle = '#03030a';
    state.ctx.fillRect(0, 0, state.width, state.height);
    
    state.ctx.save();
    state.ctx.strokeStyle = 'rgba(0, 240, 255, 0.035)';
    state.ctx.lineWidth = 1;
    const step = 55;
    for (let x = 0; x < state.width; x += step) {
        state.ctx.beginPath();
        state.ctx.moveTo(x, 0);
        state.ctx.lineTo(x, state.height);
        state.ctx.stroke();
    }
    for (let y = 0; y < state.height; y += step) {
        state.ctx.beginPath();
        state.ctx.moveTo(0, y);
        state.ctx.lineTo(state.width, y);
        state.ctx.stroke();
    }
    state.ctx.restore();

    state.ctx.save();
    state.ctx.strokeStyle = 'rgba(255, 0, 85, 0.25)';
    state.ctx.setLineDash([8, 8]);
    state.ctx.lineWidth = 2;
    state.ctx.beginPath();
    state.ctx.moveTo(0, state.height - 16);
    state.ctx.lineTo(state.width, state.height - 16);
    state.ctx.stroke();
    state.ctx.restore();

    if (!isScreenLimitDestroyed()) {
        state.ctx.save();
        state.ctx.strokeStyle = 'rgba(0, 240, 255, 0.15)';
        state.ctx.setLineDash([8, 8]);
        state.ctx.lineWidth = 1;
        state.ctx.beginPath();
        state.ctx.moveTo(0, state.height * 0.5);
        state.ctx.lineTo(state.width, state.height * 0.5);
        state.ctx.stroke();
        state.ctx.restore();
    }

    for (let w of state.warnings) {
        const alpha = 0.4 + 0.6 * Math.abs(Math.sin(w.life * 0.15));
        state.ctx.save();
        state.ctx.globalAlpha = alpha;
        state.ctx.fillStyle = '#ff0033';
        state.ctx.shadowColor = '#ff0033';
        state.ctx.shadowBlur = 15;
        state.ctx.beginPath();
        state.ctx.moveTo(w.x, 30);
        state.ctx.lineTo(w.x - 14, 10);
        state.ctx.lineTo(w.x + 14, 10);
        state.ctx.closePath();
        state.ctx.fill();
        state.ctx.restore();
    }

    for (let sw of state.shockwaves) sw.draw();
    for (let pt of state.particles) pt.draw();
    for (let p of state.powerups) p.draw();
    for (let b of state.bullets) b.draw();
    for (let eb of state.enemyBullets) eb.draw();
    for (let inv of state.invaders) inv.draw();
    if (state.bossActive) {
        if (state.boss?.type === 'ensemble') drawEnsembleBoss();
        else if (state.boss?.type === 'cadran') drawCadranBoss();
        else if (state.boss?.type === 'ruche') drawRucheBoss();
        else drawBoss();
    }
    
    if (state.player && (state.current === GameState.PLAYING || state.current === GameState.UPGRADING || state.current === GameState.PAUSED || state.current === GameState.BOSS_FIGHT || state.current === GameState.BOSS_CUTSCENE)) {
        state.player.draw();
    }
    state.ctx.restore();
}

// Fixed-timestep simulation. The world always advances in discrete 1/60s
// steps regardless of display refresh rate, so game speed is identical on
// 60Hz, 120Hz, 144Hz, etc. (Previously update() ran once per rAF, so the
// game ran 2x fast on 120Hz displays and slow-motion under lag.)
// The accumulator is scaled by state.gameSpeed (0.25x–4x, set via the
// settings slider), which is what makes the game run faster or slower.
const STEP_SECONDS = 1 / 60;
const MAX_STEPS_PER_FRAME = 5; // spiral-of-death guard after hitches/tab switches
let lastFrameTime = 0;
let accumulator = 0;

function gameLoop(now = performance.now()) {
    requestAnimationFrame(gameLoop);

    if (!lastFrameTime) lastFrameTime = now;
    let frameDelta = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    // Clamp huge gaps (tab switch, debugger pause) so we don't burst-simulate.
    if (frameDelta > 0.25) frameDelta = 0.25;

    // Play time tracks real elapsed time, not simulated steps, so it stays
    // accurate at any speed multiplier or refresh rate.
    if ([GameState.PLAYING, GameState.BOSS_FIGHT, GameState.BOSS_CUTSCENE].includes(state.current)) {
        state.totalPlaySeconds += frameDelta;
    }

    accumulator += frameDelta * state.gameSpeed;
    let steps = 0;
    while (accumulator >= STEP_SECONDS && steps < MAX_STEPS_PER_FRAME) {
        update();
        accumulator -= STEP_SECONDS;
        steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) accumulator = 0; // drop backlog rather than spiral

    draw();
}

/* ==============================================================
   PRÉ-PARTIE : VITESSE DE SIMULATION
   La vitesse ne peut être réglée qu'avant une partie (après le choix de
   la classe), jamais pendant le jeu : le curseur a donc quitté l'écran
   PARAMÈTRES pour cet écran dédié.
   ============================================================== */
const GAME_SPEED_MIN = 0.25;
const GAME_SPEED_MAX = 4;
const GAME_SPEED_STORAGE_KEY = 'neon_invaders_game_speed';

function formatGameSpeed(speed) {
    return `${speed % 1 === 0 ? speed : speed.toFixed(2)}x`;
}

function getStoredGameSpeed() {
    const saved = Number(localStorage.getItem(GAME_SPEED_STORAGE_KEY));
    return Number.isFinite(saved) && saved >= GAME_SPEED_MIN && saved <= GAME_SPEED_MAX
        ? saved
        : 1.0;
}

export function setGameSpeed(speed) {
    const clamped = Math.max(GAME_SPEED_MIN, Math.min(GAME_SPEED_MAX, speed));
    state.gameSpeed = clamped;
    localStorage.setItem(GAME_SPEED_STORAGE_KEY, String(clamped));
    updateHud();
    return clamped;
}

let pregameStep = 1;

function syncSpeedPresets() {
    const slider = document.getElementById('speed-selection-slider');
    const current = slider ? parseFloat(slider.value) : NaN;
    document.querySelectorAll?.('.speed-preset').forEach((btn) => {
        btn.classList.toggle('active', Number.isFinite(current) && parseFloat(btn.dataset?.speed) === current);
    });
}

function updatePregameSummary() {
    const el = document.getElementById('pregame-summary');
    if (!el) return;
    const slider = document.getElementById('speed-selection-slider');
    const speed = slider ? parseFloat(slider.value) : getStoredGameSpeed();
    const def = getShipDef(state.selectedShip);
    el.textContent = `${def.name} · Départ : vague ${startWaveSelection} · Vitesse : ${formatGameSpeed(Number.isFinite(speed) ? speed : 1)}`;
    syncSpeedPresets();
}

function setPregameStep(step) {
    pregameStep = step;
    const isUpgrade = shipSelectionContext === 'upgrade';
    const shipPanel = document.getElementById('pregame-ship-panel');
    const speedPanel = document.getElementById('pregame-speed-panel');
    const stepsEl = document.getElementById('pregame-steps');
    const shipPill = document.getElementById('pregame-step-ship-pill');
    const speedPill = document.getElementById('pregame-step-speed-pill');
    const titleEl = document.getElementById('pregame-title');
    const subtitleEl = document.getElementById('pregame-subtitle');
    const continueBtn = document.getElementById('pregame-continue-btn');
    const cancelBtn = document.getElementById('pregame-cancel-btn');

    shipPanel?.classList.toggle('hidden', step !== 1);
    speedPanel?.classList.toggle('hidden', step !== 2 || isUpgrade);
    stepsEl?.classList.toggle('hidden', isUpgrade);
    shipPill?.classList.toggle('active', step === 1);
    shipPill?.classList.toggle('done', step === 2);
    speedPill?.classList.toggle('active', step === 2);
    if (step === 2) {
        speedPill?.setAttribute?.('aria-current', 'step');
        shipPill?.removeAttribute?.('aria-current');
    } else {
        shipPill?.setAttribute?.('aria-current', 'step');
        speedPill?.removeAttribute?.('aria-current');
    }
    if (titleEl) titleEl.textContent = isUpgrade ? 'CHANGEZ DE VAISSEAU' : 'PRÉPARATION';
    if (subtitleEl) subtitleEl.textContent = isUpgrade
        ? 'LE NOUVEAU VAISSEAU REMPLACE L\'ACTUEL'
        : shipSelectionContext === 'developer'
            ? 'CLASSE, VITESSE ET DÉPART PERSONNALISÉ'
            : 'CLASSE PUIS VITESSE';
    continueBtn?.classList.toggle('hidden', isUpgrade);
    if (cancelBtn) cancelBtn.textContent = isUpgrade ? 'RETOUR SANS CHANGER' : 'ANNULER';
    updatePregameSummary();
}

function renderPregameShipCards() {
    const options = document.getElementById('ship-selection-options');
    if (!options) return;
    options.innerHTML = '';
    const unlocked = getUnlockedShips();
    SHIP_DEFS.forEach((def) => {
        const isUnlocked = unlocked.includes(def.id);
        const isSelected = isUnlocked && state.selectedShip === def.id;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ship-card' + (isSelected ? ' selected' : '') + (!isUnlocked ? ' locked' : '');
        button.disabled = !isUnlocked;
        button.setAttribute('aria-pressed', String(isSelected));
        if (!isUnlocked) button.setAttribute('aria-label', `${def.name} — verrouillée`);
        button.style.setProperty('--ship-accent', def.accent);
        button.innerHTML = `
            <span class="ship-card-icon" aria-hidden="true">${isUnlocked ? def.icon : '🔒'}</span>
            <span class="ship-card-info">
                <span class="ship-card-name">${def.name}</span>
                <span class="ship-card-desc" style="display:block">${def.weapon}</span>
                <span class="${isUnlocked ? 'ship-card-ability' : 'ship-card-desc'}" style="display:block">${isUnlocked ? def.ability : def.unlockHint}</span>
            </span>
            ${isSelected ? '<span class="ship-card-selected-badge">SÉLECTIONNÉE</span>' : ''}`;
        if (isUnlocked) {
            button.addEventListener('click', () => {
                sound.init();
                saveSelectedShip(def.id);
                if (shipSelectionContext === 'upgrade') {
                    state.player?.setShipType(def.id);
                    updateHud();
                    const subtitle = document.getElementById('levelup-subtitle');
                    if (state.current === GameState.BOSS_REWARDS && subtitle?.textContent.includes('STYLE GRATUIT')) {
                        openStyleReward();
                    } else {
                        if (state.current === GameState.UPGRADING) {
                            const styleCard = document.querySelector('#upgrades-container .style-card');
                            styleCard?.replaceWith(createActiveStyleCard(
                                Array.from(document.querySelectorAll('#upgrades-container .upgrade-card')).indexOf(styleCard) + 1 || null
                            ));
                        }
                        showScreen('levelup-screen');
                    }
                } else {
                    renderPregameShipCards();
                    updatePregameSummary();
                }
            });
        }
        options.appendChild(button);
    });
}

function handlePregameBack() {
    if (pregameStep === 2) {
        setPregameStep(1);
        try { document.getElementById('pregame-continue-btn')?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
        return;
    }
    if (shipSelectionContext === 'upgrade') showScreen('levelup-screen');
    else if (shipSelectionContext === 'developer') showScreen('developer-screen');
    else if (shipSelectionContext === 'restart') showScreen('gameover-screen');
    else showScreen('start-screen');
}

function openPregameWizard(context = 'start', startAtWave = 1) {
    shipSelectionContext = context;
    startWaveSelection = startAtWave;
    const screen = document.getElementById('pregame-screen');
    if (!screen) return;
    if (!getUnlockedShips().includes(state.selectedShip)) saveSelectedShip('nova');
    renderPregameShipCards();
    const slider = document.getElementById('speed-selection-slider');
    const valueLabel = document.getElementById('speed-selection-val');
    const stored = getStoredGameSpeed();
    if (slider) slider.value = String(stored);
    if (valueLabel) valueLabel.textContent = formatGameSpeed(stored);
    setPregameStep(1);
    showScreen('pregame-screen');
}

// Legacy wrappers kept so older call sites in bindGameEvents keep working.
function openShipSelection(context, startAtWave = 1) {
    openPregameWizard(context, startAtWave);
}

function openSpeedSelection() {
    openPregameWizard(shipSelectionContext || 'start', startWaveSelection);
    setPregameStep(2);
}

function bindGameEvents() {
    initInstallButton();
    document.getElementById('start-btn')?.addEventListener('click', () => openShipSelection('start'));
    document.getElementById('post-boss-start-btn')?.addEventListener('click', () => {
        if (localStorage.getItem(BOSS_DEFEATED_KEY) === 'true') openShipSelection('start', 16);
    });
    document.getElementById('post-ensemble-start-btn')?.addEventListener('click', () => {
        if (localStorage.getItem(ENSEMBLE_DEFEATED_KEY) === 'true') openShipSelection('start', 31);
    });
    document.getElementById('post-cadran-start-btn')?.addEventListener('click', () => {
        if (localStorage.getItem(CADRAN_DEFEATED_KEY) === 'true') openShipSelection('start', SCREEN_LIMIT_BREAK_WAVE);
    });
    document.getElementById('post-ruche-start-btn')?.addEventListener('click', () => {
        if (localStorage.getItem(RUCHE_DEFEATED_KEY) === 'true') openShipSelection('start', 61);
    });
    document.getElementById('change-ship-btn')?.addEventListener('click', () => openShipSelection('upgrade'));
    document.getElementById('pregame-cancel-btn')?.addEventListener('click', () => {
        sound.init();
        handlePregameBack();
    });
    document.getElementById('pregame-continue-btn')?.addEventListener('click', () => {
        sound.init();
        setPregameStep(2);
        try { document.getElementById('speed-selection-slider')?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    });
    document.getElementById('restart-btn')?.addEventListener('click', () => {
        // Même parcours que les boutons de démarrage : classe puis vitesse.
        // La dernière vitesse utilisée est simplement pré-remplie dans le
        // sélecteur, jamais appliquée silencieusement.
        const startWave = state.developerMode ? state.developerStartWave : 1;
        openShipSelection('restart', startWave);
    });
    document.getElementById('pause-btn')?.addEventListener('click', togglePause);
    document.getElementById('resume-btn')?.addEventListener('click', togglePause);
    document.getElementById('pause-restart-btn')?.addEventListener('click', () => {
        sound.init();
        // Quick restart of a fresh run with the current class/speed;
        // initGame hides the pause screen through the screen manager.
        state.pausedFromState = null;
        setPauseQuitConfirmVisible(false);
        initGame(state.developerMode ? state.developerStartWave : 1);
    });
    document.getElementById('quit-menu-btn')?.addEventListener('click', () => {
        sound.init();
        setPauseQuitConfirmVisible(true);
    });
    document.getElementById('pause-quit-cancel-btn')?.addEventListener('click', () => {
        setPauseQuitConfirmVisible(false);
    });
    document.getElementById('pause-quit-confirm-btn')?.addEventListener('click', () => {
        returnToMainMenu();
    });
    document.getElementById('go-menu-btn')?.addEventListener('click', () => {
        sound.init();
        returnToMainMenu();
    });
    updateStartOptions();

    // Settings Modal
    const settingsScreen = document.getElementById('settings-screen');
    const openSettingsBtn = document.getElementById('open-settings-btn');
    const pauseSettingsBtn = document.getElementById('pause-settings-btn');
    const closeSettingsBtn = document.getElementById('close-settings-btn');
    const openHelpBtn = document.getElementById('open-help-btn');
    const pauseHelpBtn = document.getElementById('pause-help-btn');
    const closeHelpBtn = document.getElementById('close-help-btn');
    const helpOpenSettingsBtn = document.getElementById('help-open-settings-btn');
    const showHelpButtonSetting = document.getElementById('show-help-button-setting');
    const volumeSlider = document.getElementById('setting-volume');
    const volumeVal = document.getElementById('volume-val');
    const controlHeightSlider = document.getElementById('control-height');
    const controlHeightVal = document.getElementById('control-height-val');
    const joystickPositionSetting = document.getElementById('joystick-position-setting');
    const joystickPositionSlider = document.getElementById('joystick-position');
    const joystickPositionVal = document.getElementById('joystick-position-val');
    const posLeftRadio = document.getElementById('nova-pos-left');
    const posRightRadio = document.getElementById('nova-pos-right');
    const dragControlRadio = document.getElementById('control-drag');
    const joystickControlRadio = document.getElementById('control-joystick');
    const developerModeBtn = document.getElementById('developer-mode-btn');
    const developerAccess = document.getElementById('developer-access');
    const developerCode = document.getElementById('developer-code');
    const developerCodeSubmit = document.getElementById('developer-code-submit');
    const developerCodeError = document.getElementById('developer-code-error');
    const developerScreen = document.getElementById('developer-screen');
    const developerWave = document.getElementById('developer-wave');
    const developerWaveError = document.getElementById('developer-wave-error');
    const developerStartBtn = document.getElementById('developer-start-btn');
    const developerCancelBtn = document.getElementById('developer-cancel-btn');
    let settingsReturnToPause = false;

    const updateControlMode = (mode) => {
        state.touchControlMode = mode;
        document.body.classList.toggle('joystick-enabled', mode === 'joystick');
        joystickPositionSetting?.classList.toggle('hidden', mode !== 'joystick');
        localStorage.setItem('neon_invaders_touch_control', mode);
        if (mode !== 'joystick') resetJoystick();
        updateSettingsPreview();
        renderHelpControls();
    };
    updateControlMode(state.touchControlMode);
    openSettingsBtn?.addEventListener('click', () => {
        sound.init();
        settingsReturnToPause = false;
        showScreen('settings-screen');
    });

    pauseSettingsBtn?.addEventListener('click', () => {
        sound.init();
        settingsReturnToPause = true;
        showScreen('settings-screen');
    });

    // Mission briefing entries. The Settings switch below can hide both
    // shortcuts, while this same Settings screen can always restore them.
    applyHelpButtonVisibility();
    openHelpBtn?.addEventListener('click', () => {
        sound.init();
        openHelpScreen(false);
    });
    pauseHelpBtn?.addEventListener('click', () => {
        sound.init();
        openHelpScreen(true);
    });
    closeHelpBtn?.addEventListener('click', () => {
        sound.init();
        closeHelpScreen();
    });
    // Several briefing sections start collapsed, so their canvases measure
    // zero until opened: rebuild the previews when a section toggles.
    const helpScreenEl = document.getElementById('help-screen');
    helpScreenEl?.querySelectorAll?.('details.help-section')?.forEach((section) => {
        section.addEventListener?.('toggle', () => startHelpSprites(helpScreenEl));
    });
    helpOpenSettingsBtn?.addEventListener('click', () => {
        sound.init();
        settingsReturnToPause = helpReturnToPause || state.current === GameState.PAUSED;
        showScreen('settings-screen');
    });
    showHelpButtonSetting?.addEventListener('change', () => {
        setHelpButtonVisible(showHelpButtonSetting.checked);
    });
    document.getElementById('help-device-desktop-btn')?.addEventListener('click', () => {
        applyHelpDevicePanel('desktop');
    });
    document.getElementById('help-device-touch-btn')?.addEventListener('click', () => {
        applyHelpDevicePanel('touch');
    });
    document.getElementById('reset-tutorial-hints-btn')?.addEventListener('click', () => {
        sound.init();
        resetTutorialHints();
        const status = document.getElementById('help-reset-status');
        if (status) status.textContent = 'Astuces réinitialisées : elles réapparaîtront aux moments utiles de votre prochaine partie.';
    });

    closeSettingsBtn?.addEventListener('click', () => {
        hideScreen('settings-screen');
        if (settingsReturnToPause || state.current === GameState.PAUSED) {
            settingsReturnToPause = false;
            updatePauseSummary();
            showScreen('pause-screen');
        } else {
            showScreen('start-screen');
        }
    });

    developerModeBtn?.addEventListener('click', () => {
        developerAccess?.classList.remove('hidden');
        if (developerCodeError) developerCodeError.textContent = '';
        developerCode?.focus();
    });

    developerCodeSubmit?.addEventListener('click', () => {
        if (developerCode?.value.trim() !== '260912') {
            if (developerCodeError) developerCodeError.textContent = 'Code incorrect.';
            return;
        }
        if (developerCodeError) developerCodeError.textContent = '';
        if (developerWaveError) developerWaveError.textContent = '';
        if (developerWave) developerWave.value = '1';
        showScreen('developer-screen');
        developerWave?.focus();
    });

    developerStartBtn?.addEventListener('click', () => {
        const selectedWave = Number(developerWave?.value);
        if (!Number.isSafeInteger(selectedWave) || selectedWave < 1 || selectedWave > 1000) {
            if (developerWaveError) developerWaveError.textContent = 'Choisissez une vague entière entre 1 et 1000.';
            return;
        }
        // Le mode développeur n'est activé qu'au lancement effectif, sinon
        // un simple retour en arrière le laisserait actif pour un run normal.
        openShipSelection('developer', selectedWave);
    });

    developerCancelBtn?.addEventListener('click', () => {
        showScreen('settings-screen');
    });

    volumeSlider?.addEventListener('input', (e) => {
        sound.init();
        const val = parseFloat(e.target.value);
        sound.setVolume(val);
        if (volumeVal) volumeVal.textContent = `${Math.round(val * 100)}%`;
    });

    const updateControlHeight = (height) => {
        const bottom = `${height}px`;
        touchNovaBtn?.style.setProperty('bottom', bottom);
        mobileJoystick?.style.setProperty('bottom', bottom);
        if (controlHeightVal) controlHeightVal.textContent = bottom;
        localStorage.setItem('neon_invaders_control_height', String(height));
        updateSettingsPreview();
    };
    const savedControlHeight = localStorage.getItem('neon_invaders_control_height');
    const parsedControlHeight = Number(savedControlHeight);
    const initialControlHeight = savedControlHeight !== null && Number.isFinite(parsedControlHeight)
        ? Math.max(Number(controlHeightSlider.min), Math.min(Number(controlHeightSlider.max), parsedControlHeight))
        : Number(controlHeightSlider.value);
    controlHeightSlider.value = String(initialControlHeight);
    updateControlHeight(initialControlHeight);
    controlHeightSlider.addEventListener('input', () => {
        updateControlHeight(Number(controlHeightSlider.value));
    });

    const updateJoystickPosition = (position) => {
        if (!mobileJoystick) return;
        const joystickWidth = mobileJoystick.offsetWidth || 116;
        const maxLeft = Math.max(0, window.innerWidth - joystickWidth);
        const inset = Math.min(24, maxLeft / 2);
        const left = inset + (maxLeft - inset * 2) * position / 100;
        mobileJoystick.style.left = `${left}px`;
        if (joystickPositionVal) joystickPositionVal.textContent = `${position}%`;
        localStorage.setItem('neon_invaders_joystick_position', String(position));
        updateSettingsPreview();
    };
    const savedJoystickPosition = localStorage.getItem('neon_invaders_joystick_position');
    const parsedJoystickPosition = Number(savedJoystickPosition);
    const initialJoystickPosition = savedJoystickPosition !== null && Number.isFinite(parsedJoystickPosition)
        ? Math.max(0, Math.min(100, parsedJoystickPosition))
        : Number(joystickPositionSlider.value);
    joystickPositionSlider.value = String(initialJoystickPosition);
    updateJoystickPosition(initialJoystickPosition);
    joystickPositionSlider.addEventListener('input', () => {
        updateJoystickPosition(Number(joystickPositionSlider.value));
    });
    window.addEventListener('resize', () => {
        updateJoystickPosition(Number(joystickPositionSlider.value));
    });

    const updateNovaPos = (pos) => {
        if (!touchNovaBtn) return;
        if (pos === 'left') {
            touchNovaBtn.classList.add('pos-left');
        } else {
            touchNovaBtn.classList.remove('pos-left');
        }
        updateSettingsPreview();
    };

    posLeftRadio?.addEventListener('change', () => {
        if (posLeftRadio.checked) updateNovaPos('left');
    });
    posRightRadio?.addEventListener('change', () => {
        if (posRightRadio.checked) updateNovaPos('right');
    });
    dragControlRadio?.addEventListener('change', () => {
        if (dragControlRadio.checked) updateControlMode('drag');
    });
    joystickControlRadio?.addEventListener('change', () => {
        if (joystickControlRadio.checked) updateControlMode('joystick');
    });
    dragControlRadio.checked = state.touchControlMode === 'drag';
    joystickControlRadio.checked = state.touchControlMode === 'joystick';
    updateNovaPos(posLeftRadio?.checked ? 'left' : 'right');

    // Live preview of the touch controls + reset-to-defaults.
    function updateSettingsPreview() {
        const stage = document.querySelector('.settings-preview-stage');
        const previewJoystick = document.getElementById('settings-preview-joystick');
        const previewNova = document.getElementById('settings-preview-nova');
        const previewDrag = document.getElementById('settings-preview-drag');
        const height = Number(controlHeightSlider?.value ?? 24);
        const bottom = `${8 + Math.min(28, (Number.isFinite(height) ? Math.max(0, height) : 24) / 160 * 28)}px`;
        if (previewJoystick) previewJoystick.style.bottom = bottom;
        if (previewNova) previewNova.style.bottom = bottom;
        if (previewDrag) previewDrag.style.bottom = `calc(${bottom} + 6px)`;
        if (previewJoystick && stage) {
            const pct = Math.max(0, Math.min(100, Number(joystickPositionSlider?.value ?? 0) || 0));
            const stageWidth = stage.clientWidth || 260;
            previewJoystick.style.left = `${8 + (stageWidth - 52) * pct / 100}px`;
        }
        if (previewNova) {
            const novaLeft = document.getElementById('nova-pos-left')?.checked;
            previewNova.style.right = novaLeft ? 'auto' : '10px';
            previewNova.style.left = novaLeft ? '10px' : 'auto';
            if (novaLeft && previewJoystick && stage && document.body.classList.contains('joystick-enabled')) {
                // Keep both previews readable: NOVA stays left, joystick follows its slider.
                previewJoystick.style.zIndex = '1';
            }
        }
    }
    updateSettingsPreview();

    document.getElementById('reset-settings-btn')?.addEventListener('click', () => {
        sound.init();
        if (volumeSlider) {
            volumeSlider.value = '1';
            sound.setVolume(1);
            if (volumeVal) volumeVal.textContent = '100%';
        }
        if (dragControlRadio) dragControlRadio.checked = true;
        updateControlMode('drag');
        if (controlHeightSlider) controlHeightSlider.value = '24';
        updateControlHeight(24);
        if (joystickPositionSlider) joystickPositionSlider.value = '0';
        updateJoystickPosition(0);
        if (posRightRadio) posRightRadio.checked = true;
        updateNovaPos('right');
        setHelpButtonVisible(true);
        updateSettingsPreview();
    });

    // Sélecteur de vitesse pré-partie (après le choix de classe).
    const speedSlider = document.getElementById('speed-selection-slider');
    const speedValueLabel = document.getElementById('speed-selection-val');
    speedSlider?.addEventListener('input', (e) => {
        const speed = parseFloat(e.target.value);
        if (speedValueLabel) speedValueLabel.textContent = formatGameSpeed(speed);
        updatePregameSummary();
    });
    document.querySelectorAll('.speed-preset').forEach((preset) => {
        preset.addEventListener('click', () => {
            sound.init();
            if (!speedSlider) return;
            speedSlider.value = preset.dataset.speed;
            speedSlider.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });
    document.getElementById('speed-launch-btn')?.addEventListener('click', () => {
        setGameSpeed(speedSlider ? parseFloat(speedSlider.value) : getStoredGameSpeed());
        hideScreen('pregame-screen');
        if (shipSelectionContext === 'developer') {
            state.developerMode = true;
            state.developerStartWave = startWaveSelection;
        }
        initGame(startWaveSelection);
    });
    document.getElementById('speed-back-btn')?.addEventListener('click', () => {
        sound.init();
        handlePregameBack();
    });
}

startUpdateChecks();

if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bindGameEvents);
} else {
    bindGameEvents();
}

window.onload = function() {
    resize();
    gameLoop();
};
