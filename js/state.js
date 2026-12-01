/**
 * Sunrail Town — Core Game State, Auto-Save, Focus Timer & JSON Data Loader
 * Chapter 1, Micro-Step 1
 */

const SAVE_KEY = 'sunrail_town_save_v1';

export const TIMER_PRESETS = Object.freeze({
  '15s': { id: '15s', label: '15s', seconds: 15, coinReward: 15, isTest: true },
  '25m': { id: '25m', label: '25m', seconds: 25 * 60, coinReward: 50, isTest: false },
  '50m': { id: '50m', label: '50m', seconds: 50 * 60, coinReward: 110, isTest: false },
  '90m': { id: '90m', label: '90m', seconds: 90 * 60, coinReward: 220, isTest: false }
});

const DEFAULT_UNLOCKED_ZONES = [
  'town_plaza',
  'harvest_farm',
  'sunrail_station',
  'carpenter_yard',
  'azure_harbor'
];

function createDefaultState() {
  return {
    version: 1,
    coins: 50,
    totalFocusSeconds: 0,
    sessionsCompleted: 0,
    selectedPreset: '25m',
    inventory: {},
    unlockedZones: [...DEFAULT_UNLOCKED_ZONES],
    lastSavedAt: null
  };
}

// Reactive event bus so future modules (town.js, editor.js, etc.) can subscribe cleanly
const eventBus = new EventTarget();

export function on(eventName, handler) {
  eventBus.addEventListener(eventName, handler);
  return () => eventBus.removeEventListener(eventName, handler);
}

function emit(eventName, detail = {}) {
  eventBus.dispatchEvent(new CustomEvent(eventName, { detail }));
}

// Live mutable game state
export const state = loadSavedState();

// External JSON data cache (loaded safely via fetch)
export const gameData = {
  items: null,
  npcs: null,
  missions: null,
  townLayout: null,
  loaded: false,
  errors: []
};

// Focus Timer runtime state
const timerRuntime = {
  status: 'idle', // 'idle' | 'running' | 'paused'
  presetId: state.selectedPreset in TIMER_PRESETS ? state.selectedPreset : '25m',
  totalMs: TIMER_PRESETS[state.selectedPreset]?.seconds * 1000 || 25 * 60 * 1000,
  remainingMs: TIMER_PRESETS[state.selectedPreset]?.seconds * 1000 || 25 * 60 * 1000,
  endTimestamp: null,
  intervalId: null
};

let toastTimeoutId = null;

/* =========================================================
   Persistence (localStorage Auto-Save)
   ========================================================= */

function loadSavedState() {
  const defaults = createDefaultState();
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return defaults;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    return {
      ...defaults,
      ...parsed,
      coins: Number.isFinite(parsed.coins) ? Math.max(0, Math.floor(parsed.coins)) : defaults.coins,
      totalFocusSeconds: Number.isFinite(parsed.totalFocusSeconds)
        ? Math.max(0, Math.floor(parsed.totalFocusSeconds))
        : defaults.totalFocusSeconds,
      sessionsCompleted: Number.isFinite(parsed.sessionsCompleted)
        ? Math.max(0, Math.floor(parsed.sessionsCompleted))
        : defaults.sessionsCompleted,
      selectedPreset: parsed.selectedPreset in TIMER_PRESETS ? parsed.selectedPreset : defaults.selectedPreset,
      inventory: parsed.inventory && typeof parsed.inventory === 'object' ? { ...parsed.inventory } : {},
      unlockedZones: Array.isArray(parsed.unlockedZones) && parsed.unlockedZones.length > 0
        ? Array.from(new Set(parsed.unlockedZones))
        : [...DEFAULT_UNLOCKED_ZONES]
    };
  } catch (err) {
    console.warn('[Sunrail] Could not read localStorage save; using fresh defaults.', err);
    return defaults;
  }
}

export function saveState() {
  try {
    state.lastSavedAt = new Date().toISOString();
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('[Sunrail] Auto-save failed (storage unavailable or full).', err);
  }
}

export function resetSave() {
  stopTimer(false);
  const fresh = createDefaultState();
  Object.assign(state, fresh);
  saveState();
  selectPreset(state.selectedPreset);
  renderHUD();
  emit('state:change', { state });
}

/* =========================================================
   Economy, Inventory & Progression Helpers
   ========================================================= */

export function getFocusHours() {
  return state.totalFocusSeconds / 3600;
}

export function addCoins(amount) {
  const delta = Math.floor(Number(amount) || 0);
  if (delta <= 0) return state.coins;
  state.coins += delta;
  saveState();
  renderHUD();
  emit('state:change', { reason: 'coins', delta, coins: state.coins });
  return state.coins;
}

export function spendCoins(amount) {
  const cost = Math.floor(Number(amount) || 0);
  if (cost <= 0 || state.coins < cost) return false;
  state.coins -= cost;
  saveState();
  renderHUD();
  emit('state:change', { reason: 'coins', delta: -cost, coins: state.coins });
  return true;
}

export function addItem(itemId, quantity = 1) {
  const qty = Math.floor(Number(quantity) || 0);
  if (!itemId || qty <= 0) return 0;
  state.inventory[itemId] = (state.inventory[itemId] || 0) + qty;
  saveState();
  emit('state:change', { reason: 'inventory', itemId, count: state.inventory[itemId] });
  return state.inventory[itemId];
}

export function removeItem(itemId, quantity = 1) {
  const qty = Math.floor(Number(quantity) || 0);
  const current = state.inventory[itemId] || 0;
  if (!itemId || qty <= 0 || current < qty) return false;
  const next = current - qty;
  if (next === 0) {
    delete state.inventory[itemId];
  } else {
    state.inventory[itemId] = next;
  }
  saveState();
  emit('state:change', { reason: 'inventory', itemId, count: next });
  return true;
}

export function getItemCount(itemId) {
  return state.inventory[itemId] || 0;
}

export function isZoneUnlocked(zoneId) {
  return state.unlockedZones.includes(zoneId);
}

export function unlockZone(zoneId) {
  if (!zoneId || isZoneUnlocked(zoneId)) return false;
  state.unlockedZones.push(zoneId);
  saveState();
  emit('state:change', { reason: 'zone', zoneId });
  return true;
}

/* =========================================================
   Safe JSON Data Fetcher (./data/*.json with fallbacks)
   ========================================================= */

async function fetchJsonSafe(url, fallback) {
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} (${response.statusText || 'Request failed'})`);
    }
    const data = await response.json();
    return { ok: true, data, url };
  } catch (err) {
    console.warn(`[Sunrail] Fallback active for ${url}:`, err.message);
    return { ok: false, data: fallback, url, error: err.message };
  }
}

export async function loadGameData() {
  const [itemsRes, npcsRes, missionsRes, layoutRes] = await Promise.all([
    fetchJsonSafe('./data/items.json', { items: [] }),
    fetchJsonSafe('./data/npcs.json', { npcs: [] }),
    fetchJsonSafe('./data/missions.json', { missions: [] }),
    fetchJsonSafe('./data/town_layout.json', { placements: [] })
  ]);

  gameData.items = itemsRes.data;
  gameData.npcs = npcsRes.data;
  gameData.missions = missionsRes.data;
  gameData.townLayout = layoutRes.data;
  gameData.loaded = true;
  gameData.errors = [itemsRes, npcsRes, missionsRes, layoutRes]
    .filter((res) => !res.ok)
    .map((res) => ({ url: res.url, error: res.error }));

  console.info('[Sunrail] Data load complete:', {
    items: itemsRes.ok ? 'loaded' : 'fallback',
    npcs: npcsRes.ok ? 'loaded' : 'fallback',
    missions: missionsRes.ok ? 'loaded' : 'fallback',
    townLayout: layoutRes.ok ? 'loaded' : 'fallback'
  });

  emit('data:loaded', { gameData });
  return gameData;
}

/* =========================================================
   Focus Timer Engine (Drift-Free via Date.now())
   ========================================================= */

export function getTimerSnapshot() {
  const progress = timerRuntime.totalMs > 0
    ? Math.min(1, Math.max(0, 1 - timerRuntime.remainingMs / timerRuntime.totalMs))
    : 0;

  return {
    status: timerRuntime.status,
    presetId: timerRuntime.presetId,
    remainingMs: timerRuntime.remainingMs,
    totalMs: timerRuntime.totalMs,
    progress
  };
}

export function selectPreset(presetId) {
  if (timerRuntime.status !== 'idle') return false;
  const preset = TIMER_PRESETS[presetId];
  if (!preset) return false;

  timerRuntime.presetId = preset.id;
  timerRuntime.totalMs = preset.seconds * 1000;
  timerRuntime.remainingMs = preset.seconds * 1000;
  state.selectedPreset = preset.id;
  saveState();
  renderHUD();
  return true;
}

export function startTimer() {
  if (timerRuntime.status === 'running') return;

  if (timerRuntime.status === 'idle') {
    const preset = TIMER_PRESETS[timerRuntime.presetId] || TIMER_PRESETS['25m'];
    timerRuntime.totalMs = preset.seconds * 1000;
    timerRuntime.remainingMs = preset.seconds * 1000;
  }

  timerRuntime.status = 'running';
  timerRuntime.endTimestamp = Date.now() + timerRuntime.remainingMs;

  document.body.classList.add('focus-active');
  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = window.setInterval(tickTimer, 250);

  renderHUD();
  emit('timer:start', getTimerSnapshot());
}

export function pauseTimer() {
  if (timerRuntime.status !== 'running') return;

  timerRuntime.remainingMs = Math.max(0, timerRuntime.endTimestamp - Date.now());
  timerRuntime.endTimestamp = null;
  timerRuntime.status = 'paused';
  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = null;

  renderHUD();
  emit('timer:pause', getTimerSnapshot());
}

export function resumeTimer() {
  if (timerRuntime.status !== 'paused') return;
  startTimer();
}

export function stopTimer(notify = true) {
  const wasActive = timerRuntime.status !== 'idle';
  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = null;
  timerRuntime.endTimestamp = null;
  timerRuntime.status = 'idle';

  const preset = TIMER_PRESETS[timerRuntime.presetId] || TIMER_PRESETS['25m'];
  timerRuntime.totalMs = preset.seconds * 1000;
  timerRuntime.remainingMs = preset.seconds * 1000;

  document.body.classList.remove('focus-active');
  renderHUD();

  if (wasActive) {
    emit('timer:cancel', getTimerSnapshot());
    if (notify) {
      showToast('Session ended early. Inventory is safe.');
    }
  }
}

function tickTimer() {
  if (timerRuntime.status !== 'running' || timerRuntime.endTimestamp === null) return;

  const remaining = Math.max(0, timerRuntime.endTimestamp - Date.now());
  timerRuntime.remainingMs = remaining;

  renderTimerDisplay();
  emit('timer:tick', getTimerSnapshot());

  if (remaining <= 0) {
    completeTimer();
  }
}

function completeTimer() {
  const preset = TIMER_PRESETS[timerRuntime.presetId] || TIMER_PRESETS['25m'];

  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = null;
  timerRuntime.endTimestamp = null;
  timerRuntime.status = 'idle';
  timerRuntime.totalMs = preset.seconds * 1000;
  timerRuntime.remainingMs = preset.seconds * 1000;

  document.body.classList.remove('focus-active');

  // Award coins & focus time
  state.coins += preset.coinReward;
  state.totalFocusSeconds += preset.seconds;
  state.sessionsCompleted += 1;
  saveState();

  renderHUD();
  showToast(`Focus complete! +${preset.coinReward} Coins`);

  emit('timer:complete', {
    preset,
    coinsAwarded: preset.coinReward,
    secondsAdded: preset.seconds,
    totalCoins: state.coins,
    totalFocusHours: getFocusHours()
  });
  emit('state:change', { reason: 'session_complete' });
}

/* =========================================================
   HUD Rendering & UI Binding
   ========================================================= */

function formatClock(ms) {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatFocusHours(totalSeconds) {
  if (totalSeconds <= 0) return '0.0h';
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const hours = totalSeconds / 3600;
  return hours >= 10 ? `${hours.toFixed(1)}h` : `${hours.toFixed(2)}h`;
}

function renderTimerDisplay() {
  const elDisplay = document.getElementById('timer-display');
  if (!elDisplay) return;
  const formatted = formatClock(timerRuntime.remainingMs);
  if (elDisplay.textContent !== formatted) {
    elDisplay.textContent = formatted;
  }
}

function renderHUD() {
  const elCoins = document.getElementById('hud-coins');
  const elHours = document.getElementById('hud-hours');
  const elHoursWrap = document.getElementById('hud-hours-wrap');
  const btnStart = document.getElementById('btn-timer-start');
  const btnPause = document.getElementById('btn-timer-pause');
  const btnStop = document.getElementById('btn-timer-stop');

  if (elCoins) elCoins.textContent = state.coins.toLocaleString();
  if (elHours) elHours.textContent = formatFocusHours(state.totalFocusSeconds);
  if (elHoursWrap) {
    elHoursWrap.title = `Total Focus: ${getFocusHours().toFixed(2)}h (${state.sessionsCompleted} sessions)`;
  }

  renderTimerDisplay();

  // Sync preset buttons
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.preset === timerRuntime.presetId);
  });

  // Sync action buttons
  if (btnStart && btnPause && btnStop) {
    const isIdle = timerRuntime.status === 'idle';
    const isPaused = timerRuntime.status === 'paused';

    btnStart.hidden = !isIdle;
    btnPause.hidden = isIdle;
    btnStop.hidden = isIdle;
    btnPause.textContent = isPaused ? 'Resume' : 'Pause';
  }
}

function showToast(message) {
  const toast = document.getElementById('session-toast');
  if (!toast) return;

  window.clearTimeout(toastTimeoutId);
  toast.textContent = message;
  toast.hidden = false;

  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });

  toastTimeoutId = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => {
      toast.hidden = true;
    }, 280);
  }, 3400);
}

function bindHUDControls() {
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectPreset(btn.dataset.preset);
    });
  });

  const btnStart = document.getElementById('btn-timer-start');
  const btnPause = document.getElementById('btn-timer-pause');
  const btnStop = document.getElementById('btn-timer-stop');

  btnStart?.addEventListener('click', () => startTimer());

  btnPause?.addEventListener('click', () => {
    if (timerRuntime.status === 'running') {
      pauseTimer();
    } else if (timerRuntime.status === 'paused') {
      resumeTimer();
    }
  });

  btnStop?.addEventListener('click', () => stopTimer(true));

  // Keep timer accurate when returning from background tab/mobile sleep
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && timerRuntime.status === 'running') {
      tickTimer();
    }
  });
}

/* =========================================================
   Initialization
   ========================================================= */

export async function initState() {
  bindHUDControls();
  renderHUD();

  // Expose a clean debug handle for F12 console testing
  window.SunrailState = {
    state,
    gameData,
    getFocusHours,
    getTimerSnapshot,
    selectPreset,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    addCoins,
    spendCoins,
    addItem,
    removeItem,
    getItemCount,
    unlockZone,
    isZoneUnlocked,
    resetSave,
    on
  };

  await loadGameData();
  return { state, gameData };
}