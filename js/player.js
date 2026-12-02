/**
 * Sunrail Town — Landmark & Bench Travel, Hover Highlights, Bench Focus Sitting,
 * Smooth Auto Zoom-In & 52-Model Avatar Customizer
 * Chapter 2, Step 5A (Landmark & Bench Travel Pivot)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { townContext, getBuiltinEditables } from './town.js';
import { isInteriorActive, isEnterableInteriorId, enterInterior } from './interiors.js';
import { on, startTimer, selectPreset, state as gameState, getTimerSnapshot } from './state.js';

const CHARACTER_CATALOG_URL = './data/character_catalog.json';
const AVATAR_SAVE_KEY = 'sunrail_player_avatar';
const TARGET_CHAR_HEIGHT = 1.75;
const WALK_SPEED = 8.4;
const DRAG_THRESHOLD_PX = 7;
const DOUBLE_TAP_MS = 320;
const SPAWN_POS = Object.freeze({ x: 0, y: 0.1, z: 4.5 });
const DEFAULT_SKIN_HEX = '#f2c29b';
const DEFAULT_EYE_HEX = '#1a1a1a';
const DEFAULT_MOUTH_HEX = '#d94e4e';
const AUTO_ZOOM_TRAVEL_DISTANCE = 23.5;
const BENCH_FOCUS_ZOOM_DISTANCE = 17.5;

// Curated cozy Miyazaki swatch palettes
const COLOR_SWATCHES = Object.freeze({
  skin: [
    { label: 'Porcelain', hex: '#fde0c8' },
    { label: 'Warm Peach', hex: '#f2c29b' },
    { label: 'Golden Tan', hex: '#d99b66' },
    { label: 'Olive', hex: '#b87d4b' },
    { label: 'Deep Brown', hex: '#6e4228' },
    { label: 'Original', hex: null }
  ],
  eye: [
    { label: 'Deep Black', hex: '#1a1a1a' },
    { label: 'Espresso', hex: '#3d281e' },
    { label: 'Ocean Blue', hex: '#2e6fa3' },
    { label: 'Forest Green', hex: '#2f7d57' },
    { label: 'Amber', hex: '#c87d28' },
    { label: 'Violet', hex: '#6c4b9e' }
  ],
  mouth: [
    { label: 'Warm Red', hex: '#d94e4e' },
    { label: 'Rose Pink', hex: '#e07284' },
    { label: 'Coral', hex: '#e26a54' },
    { label: 'Berry', hex: '#9e3b52' },
    { label: 'Soft Peach', hex: '#d98a74' },
    { label: 'Original', hex: null }
  ],
  top: [
    { label: 'Original', hex: null },
    { label: 'Terracotta', hex: '#d46b48' },
    { label: 'Forest Sage', hex: '#4a8569' },
    { label: 'Sky Linen', hex: '#5da9d6' },
    { label: 'Sunburst', hex: '#e5a93c' },
    { label: 'Berry', hex: '#b8546a' },
    { label: 'Cream', hex: '#f4ead8' },
    { label: 'Navy', hex: '#374c6b' }
  ],
  hair: [
    { label: 'Original', hex: null },
    { label: 'Chestnut', hex: '#5e3c28' },
    { label: 'Espresso', hex: '#2c221e' },
    { label: 'Honey Gold', hex: '#d9a44b' },
    { label: 'Copper', hex: '#b85732' },
    { label: 'Sakura', hex: '#e69ab5' },
    { label: 'Silver', hex: '#cfd6dc' },
    { label: 'Straw Hat', hex: '#e3c378' }
  ],
  accent: [
    { label: 'Original', hex: null },
    { label: 'Denim', hex: '#446282' },
    { label: 'Warm Khaki', hex: '#b89b72' },
    { label: 'Charcoal', hex: '#3a3e45' },
    { label: 'Moss', hex: '#54734d' },
    { label: 'Rust', hex: '#a34a36' },
    { label: 'Plum', hex: '#6c4b6e' },
    { label: 'Sand', hex: '#dfd1b8' }
  ]
});

const HEADGEAR_FILE_REGEX = /(hat|hair|helmet|cap|crown|beret|beanie)/i;
const ANIMAL_FILE_REGEX = /(^|[\s/_-])(pug|cow|dog|cat|sheep|pig|chicken|horse|wolf|fox|bear|deer|duck|bird|bunny|rabbit|frog|bull|alpaca|donkey|goat|llama|stag|husky|shiba|panda|lion|tiger|elephant|monkey|penguin|owl|turtle)([\s/_.-]|$)/i;
const ACCESSORY_REGEX = /(hat|cap|helmet|beanie|beret|crown|glasses|shades|goggle|backpack|bag|pack|satchel|cape|cloak|scarf|prop|tool|umbrella|wing|bow)/i;
const EYE_REGEX = /(^|[_:.\-\s])(eye|eyes|pupil|iris|sclera|eyelash|lash)([_:.\-\s0-9]|$)/i;
const MOUTH_REGEX = /(^|[_:.\-\s])(mouth|lip|lips|tongue)([_:.\-\s0-9]|$)/i;
const SKIN_EXCLUDE_REGEX = /(eye|eyes|pupil|iris|sclera|mouth|lip|lips|teeth|tongue|lash|eyelash|brow|glasses|hair|hat|cap|helmet|hood|shirt|jacket|coat|pant|shoe|boot|glove|armor|armour|metal|belt|bag|pack)/i;

const SLOT_REGEX = Object.freeze({
  skin: /(skin|flesh|face|hand|hands|neck|ear|ears|head|peach|beige|tan)/i,
  hair: /(hair|hat|cap|helmet|beanie|beret|headgear|hood|ponytail|bangs|eyebrow|head_acc)/i,
  top: /(shirt|top|torso|jacket|coat|dress|vest|sweater|apron|outfit|cloth|tunic|hoodie|suit|robe|chest|upper)/i,
  accent: /(pant|leg|trouser|short|skirt|shoe|boot|foot|feet|belt|scarf|tie|glove|sleeve|trim|accent|bag|pack|cape|lower)/i
});

const ROLE_META = Object.freeze({
  myHouse:       { label: 'My House',        icon: '🏡', action: 'Enter My House',      kind: 'building', interiorId: 'my_house' },
  npcHouse:      { label: 'NPC House',       icon: '🏘️', action: 'Visit NPC House',     kind: 'building', interiorId: 'npc_house' },
  shop:          { label: 'Shop',            icon: '🛍️', action: 'Enter Shop',          kind: 'building', interiorId: 'shop' },
  trainStation:  { label: 'Train Station',   icon: '🚂', action: 'Enter Train Station', kind: 'building', interiorId: 'train_station' },
  villageMarket: { label: 'Village Market',  icon: '🧺', action: 'Explore Market',      kind: 'building', interiorId: 'village_market' },
  barn:          { label: 'Farm Barn',       icon: '🏚️', action: 'Enter Barn',          kind: 'building', interiorId: 'barn' },
  library:       { label: 'Sunrail Library', icon: '📖', action: 'Enter Library',       kind: 'building', interiorId: 'library' },
  cafe:          { label: 'Town Cafe',       icon: '☕', action: 'Enter Cafe',          kind: 'building', interiorId: 'cafe' },
  bellTower:     { label: 'Bell Tower',      icon: '🕰️', action: 'Inspect Bell Tower',  kind: 'building', interiorId: 'bell_tower' },
  harborShack:   { label: 'Harbor Shack',    icon: '⚓', action: 'Enter Harbor Shack',  kind: 'building', interiorId: 'harbor_shack' },
  plazaBuilding: { label: 'Plaza Building',  icon: '🏠', action: 'Enter Building',      kind: 'building', interiorId: 'plaza_building' },
  bench:         { label: 'Study Bench',     icon: '🪑', action: 'Sit & Focus',         kind: 'bench',    interiorId: null }
});

// Strict whitelist of approved circled visitable roles (unapproved targets do NOT trigger movement)
const APPROVED_VISITABLE_ROLES = new Set([
  'myHouse',
  'npcHouse',
  'shop',
  'trainStation',
  'villageMarket',
  'barn',
  'library',
  'cafe',
  'bellTower',
  'harborShack',
  'plazaBuilding',
  'bench'
]);

const PLAYER_COLLIDER_RADIUS = 0.46;

/* =========================================================
   Fixed Waypoint Graph (Road, Bridge & Stair Spine)
   Directly follows the centerlines of roads, staircases,
   wooden river bridges (live-synced to bridge positions!),
   and stepping-stone trails so movement is 100% smooth & bug-free.
   ========================================================= */

export const WAYPOINT_NODES = Object.freeze([
  // Central Plaza Loop (rings the Fountain at -1, 2 along cobblestone road centerlines)
  { id: 'plaza_n',          zone: 'plaza',    x: -1.0,  y: 0.08, z: -4.6 },
  { id: 'plaza_w',          zone: 'plaza',    x: -8.2,  y: 0.08, z:  2.0 },
  { id: 'plaza_s',          zone: 'plaza',    x: -1.0,  y: 0.08, z: 10.8 },
  { id: 'plaza_e',          zone: 'plaza',    x: 10.6,  y: 0.08, z:  2.0 },
  { id: 'plaza_nw',         zone: 'plaza',    x: -6.0,  y: 0.08, z: -10.8 },
  { id: 'plaza_market_bot', zone: 'plaza',    x: -12.4, y: 0.08, z: -5.0 },
  { id: 'plaza_sw',         zone: 'plaza',    x: -11.6, y: 0.08, z: 11.2 },
  { id: 'plaza_se',         zone: 'plaza',    x: 11.6,  y: 0.08, z: 11.2 },

  // Upper Terrace & Train Station (main central staircase -> terrace -> Train Station center)
  { id: 'station_stairs_mid', zone: 'station_stairs', x: -6.0,  y: 4.30, z: -15.0 },
  { id: 'station_stairs_top', zone: 'station',        x: -6.0,  y: 8.55, z: -19.2 },
  { id: 'station_center',     zone: 'station',        x: -13.2, y: 8.55, z: -19.6 },
  { id: 'station_west',       zone: 'station',        x: -24.5, y: 8.55, z: -19.4 },

  // Mid-Left Village Market (Market stairs -> Village Market courtyard center + north stairs)
  { id: 'market_stairs_mid',  zone: 'market_stairs',  x: -16.1, y: 2.30, z: -5.0 },
  { id: 'market_stairs_top',  zone: 'market',         x: -20.4, y: 4.58, z: -5.0 },
  { id: 'market_center',      zone: 'market',         x: -28.5, y: 4.58, z: -6.0 },
  { id: 'market_north',       zone: 'market',         x: -24.5, y: 4.58, z: -14.2 },
  { id: 'market_station_mid', zone: 'market_stairs',  x: -24.5, y: 6.50, z: -16.8 },

  // Southwest Barn & Farm (South Plaza road -> Farm road -> Barn & Farm-edge bench)
  { id: 'farm_gate',  zone: 'farm',  x: -17.2, y: 0.08, z: 11.2 },
  { id: 'farm_road',  zone: 'farm',  x: -23.5, y: 0.08, z: 14.5 },
  { id: 'farm_barn',  zone: 'farm',  x: -27.6, y: 0.08, z: 17.6 },
  { id: 'farm_south', zone: 'plaza', x: -8.5,  y: 0.08, z: 24.5 },

  // Upper & Lower Wooden River Bridges (live-synced to exact bridge centerlines in buildNavGraph!)
  { id: 'upper_bridge_w', zone: 'plaza',     x: 13.8, y: 0.30, z: 12.5 },
  { id: 'upper_bridge_m', zone: 'bridge',    x: 18.6, y: 1.25, z: 12.5 },
  { id: 'upper_bridge_e', zone: 'east_hill', x: 23.4, y: 0.55, z: 12.5 },

  { id: 'lower_bridge_w', zone: 'plaza',     x: 11.8, y: 0.08, z: 22.6 },
  { id: 'lower_bridge_m', zone: 'bridge',    x: 16.9, y: 1.37, z: 22.8 },
  { id: 'lower_bridge_e', zone: 'harbor',    x: 22.2, y: 0.30, z: 23.0 },

  // East Bank, Harbor Peninsula & Top-Right House Stepping-Stone Trail
  { id: 'harbor_peninsula', zone: 'harbor',    x: 26.2, y: 0.30,  z: 24.2 },
  { id: 'east_stones_bot',  zone: 'east_hill', x: 25.2, y: 1.45,  z:  9.4 },
  { id: 'east_stones_mid',  zone: 'east_hill', x: 29.8, y: 5.40,  z:  0.8 },
  { id: 'east_stones_top',  zone: 'east_hill', x: 31.5, y: 10.60, z: -9.8 },
  { id: 'my_house_front',   zone: 'east_hill', x: 32.2, y: 11.55, z: -17.5 }
]);

export const WAYPOINT_EDGES = Object.freeze([
  // Central Plaza Loop around Fountain
  ['plaza_n', 'plaza_nw'],
  ['plaza_n', 'plaza_w'],
  ['plaza_n', 'plaza_e'],
  ['plaza_w', 'plaza_s'],
  ['plaza_w', 'plaza_market_bot'],
  ['plaza_w', 'plaza_sw'],
  ['plaza_s', 'plaza_sw'],
  ['plaza_s', 'plaza_se'],
  ['plaza_s', 'farm_south'],
  ['plaza_e', 'plaza_se'],
  ['plaza_nw', 'plaza_market_bot'],

  // Main Central Staircase <-> Train Station Platform
  ['plaza_nw', 'station_stairs_mid'],
  ['station_stairs_mid', 'station_stairs_top'],
  ['station_stairs_top', 'station_center'],
  ['station_center', 'station_west'],

  // Market Staircase <-> Village Market <-> Left Station Staircase
  ['plaza_market_bot', 'market_stairs_mid'],
  ['market_stairs_mid', 'market_stairs_top'],
  ['market_stairs_top', 'market_center'],
  ['market_center', 'market_north'],
  ['market_north', 'market_station_mid'],
  ['market_station_mid', 'station_west'],

  // South Plaza <-> SW Farm Road <-> Barn
  ['plaza_sw', 'farm_gate'],
  ['farm_gate', 'farm_road'],
  ['farm_road', 'farm_barn'],

  // East/South Plaza <-> Upper Wooden Bridge <-> East Bank
  ['plaza_e', 'upper_bridge_w'],
  ['plaza_se', 'upper_bridge_w'],
  ['upper_bridge_w', 'upper_bridge_m'],
  ['upper_bridge_m', 'upper_bridge_e'],
  ['upper_bridge_e', 'east_stones_bot'],

  // SE Plaza <-> Lower Wooden Bridge <-> Harbor Peninsula <-> East Bank
  ['plaza_se', 'lower_bridge_w'],
  ['farm_south', 'lower_bridge_w'],
  ['lower_bridge_w', 'lower_bridge_m'],
  ['lower_bridge_m', 'lower_bridge_e'],
  ['lower_bridge_e', 'harbor_peninsula'],
  ['harbor_peninsula', 'upper_bridge_e'],

  // East Bank Stepping-Stones <-> Top-Right House (My House)
  ['east_stones_bot', 'east_stones_mid'],
  ['east_stones_mid', 'east_stones_top'],
  ['east_stones_top', 'my_house_front']
]);

// Dedicated LoadingManager so missing external character textures log cleanly once
const loggedMissingCharTex = new Set();
const charLoadingManager = new THREE.LoadingManager();
charLoadingManager.onError = (url) => {
  if (loggedMissingCharTex.has(url)) return;
  loggedMissingCharTex.add(url);
  console.warn(`[Sunrail Player] Missing external character resource (continuing safely): ${url}`);
};

const charLoader = new GLTFLoader(charLoadingManager);
charLoader.setMeshoptDecoder(MeshoptDecoder);
const charTemplateCache = new Map();

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const downDir = new THREE.Vector3(0, -1, 0);
const tmpVecA = new THREE.Vector3();
const tmpVecB = new THREE.Vector3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();

const playerState = {
  initialized: false,
  catalog: [],
  headgearCatalog: [],
  filterCategory: 'All',
  searchQuery: '',
  avatarConfig: loadSavedAvatarConfig(),

  // Character 3D rig & animations
  root: null,
  visualPivot: null,
  activeModel: null,
  attachedHeadgear: null,
  headgearMaterials: [],
  mixer: null,
  actions: { idle: null, walk: null, sit: null, wave: null },
  currentAnim: 'idle',
  waveTimer: 0,
  walkPhase: 0,
  hasSkeletalWalk: false,
  hasSkeletalSit: false,
  slotMaterials: { skin: [], eye: [], mouth: [], top: [], hair: [], accent: [] },
  accessories: [],

  // Interactive Landmark & Bench Targets + Hover Highlight
  interactiveTargets: [], // [{ id, role, kind, label, icon, action, interiorId, object, box, center, size, rotY, entryPos, facePos, seatPos, seatRotY }]
  solidWallColliders: [], // [{ id, role, cx, cz, halfW, halfD, cosR, sinR, minY, maxY, approxR }]
  hoveredTarget: null,
  hoverHighlightGroup: null,
  navGraph: { nodes: new Map(), adj: new Map() },

  // Waypoint Travel & Bench Sitting State
  pathQueue: [],
  stallTimer: 0,
  pathLine: null,
  targetRings: [],
  activeTravelTarget: null,
  activeDoorPrompt: null,
  isSitting: false,
  seatedBench: null,

  // Smart Auto Zoom-In + Free User Override Camera
  followCamera: false,
  userCameraOverride: false,
  autoZoomActive: false,
  autoZoomDesiredDist: AUTO_ZOOM_TRAVEL_DISTANCE,
  cameraCenterAnim: null,
  lastPlayerTapTime: 0,

  // Pointer tracking
  activePointers: new Set(),
  pointerDownPos: null,
  pointerDownId: null,
  pointerWasMultiTouch: false,
  lastHoverCheckTs: 0,

  drawerOpen: false,
  ui: {}
};

/* =========================================================
   Persistence (localStorage: sunrail_player_avatar)
   ========================================================= */

function createDefaultAvatarConfig() {
  return {
    modelPath: null,
    headgearPath: null,
    colors: {
      skin: DEFAULT_SKIN_HEX,
      eye: DEFAULT_EYE_HEX,
      mouth: DEFAULT_MOUTH_HEX,
      top: null,
      hair: null,
      accent: null
    },
    hiddenAccessories: []
  };
}

function loadSavedAvatarConfig() {
  const defaults = createDefaultAvatarConfig();
  try {
    const raw = window.localStorage.getItem(AVATAR_SAVE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const hasSkinKey = parsed.colors && Object.prototype.hasOwnProperty.call(parsed.colors, 'skin');
    const hasEyeKey = parsed.colors && Object.prototype.hasOwnProperty.call(parsed.colors, 'eye');
    const hasMouthKey = parsed.colors && Object.prototype.hasOwnProperty.call(parsed.colors, 'mouth');
    return {
      modelPath: typeof parsed.modelPath === 'string' ? parsed.modelPath : null,
      headgearPath: typeof parsed.headgearPath === 'string' ? parsed.headgearPath : null,
      colors: {
        skin: hasSkinKey
          ? (typeof parsed.colors.skin === 'string' ? parsed.colors.skin : null)
          : DEFAULT_SKIN_HEX,
        eye: hasEyeKey
          ? (typeof parsed.colors.eye === 'string' ? parsed.colors.eye : null)
          : DEFAULT_EYE_HEX,
        mouth: hasMouthKey
          ? (typeof parsed.colors.mouth === 'string' ? parsed.colors.mouth : null)
          : DEFAULT_MOUTH_HEX,
        top: typeof parsed.colors?.top === 'string' ? parsed.colors.top : null,
        hair: typeof parsed.colors?.hair === 'string' ? parsed.colors.hair : null,
        accent: typeof parsed.colors?.accent === 'string' ? parsed.colors.accent : null
      },
      hiddenAccessories: Array.isArray(parsed.hiddenAccessories)
        ? parsed.hiddenAccessories.filter((k) => typeof k === 'string')
        : []
    };
  } catch {
    return defaults;
  }
}

function saveAvatarConfig() {
  try {
    window.localStorage.setItem(AVATAR_SAVE_KEY, JSON.stringify(playerState.avatarConfig));
  } catch (err) {
    console.warn('[Sunrail Player] Could not save avatar settings:', err?.message || err);
  }
}

/* =========================================================
   Name Sanitizer & 52-Model Character Catalog Loader
   ========================================================= */

function safeDecodeURI(str) {
  try {
    return decodeURI(String(str || ''));
  } catch {
    return String(str || '');
  }
}

function normalizeModelPath(rawPath) {
  const str = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!str) return '';
  if (/^https?:\/\//i.test(str)) return str;
  if (str.startsWith('./')) return str;
  if (str.startsWith('/')) return `.${str}`;
  return `./${str}`;
}

function sanitizeCharacterDisplayName(pathStr, explicitName) {
  const rawName = typeof explicitName === 'string' ? explicitName.trim() : '';
  const tokens = rawName ? rawName.split(/\s+/).filter(Boolean) : [];
  const shortTokens = tokens.filter((t) => t.length <= 2).length;
  const avgLen = tokens.length > 0 ? tokens.reduce((s, t) => s + t.length, 0) / tokens.length : 0;
  const looksCorrupted =
    !rawName ||
    (tokens.length >= 3 && (shortTokens / tokens.length >= 0.45 || avgLen < 3.0)) ||
    /[a-z]\s+[a-z]{1,2}\s+[a-z]/i.test(rawName);

  const source = looksCorrupted
    ? safeDecodeURI(String(pathStr || '').split('/').pop() || 'Traveler')
    : rawName;

  return source
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/\s+by\s+(poly\s+by\s+google|anonymous|quaternius)\s*-\s*[\w-]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyCharacterCategory(pathStr, displayName) {
  const combined = `${safeDecodeURI(pathStr)} ${displayName}`;
  if (HEADGEAR_FILE_REGEX.test(combined)) return 'Hats/Hair';
  if (ANIMAL_FILE_REGEX.test(combined)) return 'Animals';
  return 'People';
}

function parseCharacterCatalogJson(raw) {
  const results = [];
  const seen = new Set();

  function pushEntry(pathVal, nameVal) {
    const path = normalizeModelPath(pathVal);
    if (!path || !/\.(glb|gltf)(\?.*)?$/i.test(path)) return;
    const dedupe = safeDecodeURI(path).toLowerCase();
    if (seen.has(dedupe)) return;
    seen.add(dedupe);

    const name = sanitizeCharacterDisplayName(path, nameVal);
    const category = classifyCharacterCategory(path, name);
    results.push({ name, category, path });
  }

  function walk(node) {
    if (!node) return;
    if (typeof node === 'string') {
      pushEntry(node, null);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string') pushEntry(item, null);
        else if (item && typeof item === 'object') {
          const p = item.path || item.modelPath || item.file || item.url || item.src;
          if (p) pushEntry(p, item.name || item.label || item.id);
          else walk(item);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      for (const listKey of ['characters', 'assets', 'models', 'items']) {
        if (Array.isArray(node[listKey])) {
          walk(node[listKey]);
          return;
        }
      }
      if (node.categories && typeof node.categories === 'object') {
        walk(node.categories);
        return;
      }
      const skip = new Set(['version', 'generatedAt', 'total', 'count', 'basePath']);
      for (const [k, v] of Object.entries(node)) {
        if (skip.has(k)) continue;
        walk(v);
      }
    }
  }

  walk(raw);
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

async function fetchCharacterCatalog() {
  try {
    const res = await fetch(CHARACTER_CATALOG_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const parsed = parseCharacterCatalogJson(json);
    if (parsed.length > 0) {
      playerState.catalog = parsed;
      playerState.headgearCatalog = parsed.filter((c) => c.category === 'Hats/Hair');
      console.info(
        `[Sunrail Player] Loaded ${parsed.length} character catalog models (${playerState.headgearCatalog.length} Hats/Hair).`
      );
      return parsed;
    }
  } catch (err) {
    console.warn(`[Sunrail Player] Character catalog fallback active (${err.message}).`);
  }

  playerState.catalog = [{ name: 'Sunrail Traveler', category: 'People', path: '__fallback__' }];
  playerState.headgearCatalog = [];
  return playerState.catalog;
}

/* =========================================================
   Stylized Fallback Avatar, GLTF Material Fix & Skin Tone Tinting
   ========================================================= */

function createFallbackAvatar() {
  const group = new THREE.Group();
  group.name = 'fallback-sunrail-traveler';

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf2c29b, roughness: 0.85, metalness: 0.05, flatShading: true });
  skinMat.name = 'Skin';
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xd46b48, roughness: 0.85, metalness: 0.05, flatShading: true });
  shirtMat.name = 'Outfit_Shirt';
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x3d5875, roughness: 0.85, metalness: 0.05, flatShading: true });
  pantsMat.name = 'Pants';
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x4f3526, roughness: 0.85, metalness: 0.05, flatShading: true });
  hairMat.name = 'Hair';
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xe3c378, roughness: 0.85, metalness: 0.05, flatShading: true });
  hatMat.name = 'Hat';
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x7b563c, roughness: 0.85, metalness: 0.05, flatShading: true });

  [-0.14, 0.14].forEach((lx, idx) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.62, 7), pantsMat);
    leg.name = `Pants_Leg_${idx + 1}`;
    leg.position.set(lx, 0.31, 0);
    leg.castShadow = true;
    group.add(leg);
  });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.62, 8), shirtMat);
  torso.name = 'Outfit_Shirt';
  torso.position.y = 0.9;
  torso.castShadow = true;
  group.add(torso);

  [-0.31, 0.31].forEach((ax, idx) => {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.5, 6), shirtMat);
    arm.name = `Outfit_Sleeve_${idx + 1}`;
    arm.position.set(ax, 0.9, 0);
    arm.rotation.z = idx === 0 ? 0.18 : -0.18;
    arm.castShadow = true;
    group.add(arm);
  });

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), skinMat);
  head.name = 'Head_Skin';
  head.position.y = 1.4;
  head.castShadow = true;
  group.add(head);

  const hair = new THREE.Mesh(new THREE.IcosahedronGeometry(0.255, 1), hairMat);
  hair.name = 'Hair_Cap';
  hair.position.set(0, 1.45, -0.04);
  hair.scale.set(1.02, 0.85, 1.02);
  hair.castShadow = true;
  group.add(hair);

  const hatGroup = new THREE.Group();
  hatGroup.name = 'Accessory_Hat';
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 12), hatMat);
  brim.position.y = 1.59;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.16, 10), hatMat);
  crown.position.y = 1.67;
  hatGroup.add(brim, crown);
  hatGroup.traverse((c) => { if (c.isMesh) { c.name = 'Hat_Mesh'; c.castShadow = true; } });
  group.add(hatGroup);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.18), bagMat);
  backpack.name = 'Accessory_Backpack';
  backpack.position.set(0, 0.94, -0.26);
  backpack.castShadow = true;
  group.add(backpack);

  return { scene: group, animations: [] };
}

function loadCharacterAsset(modelPath) {
  if (!modelPath || modelPath === '__fallback__') {
    return Promise.resolve(createFallbackAvatar());
  }

  const normalized = normalizeModelPath(modelPath);
  const url = encodeURI(safeDecodeURI(normalized));
  if (charTemplateCache.has(url)) {
    return charTemplateCache.get(url);
  }

  const promise = Promise.resolve(MeshoptDecoder?.ready).catch(() => {}).then(() => new Promise((resolve) => {
    charLoader.load(
      url,
      (gltf) => {
        const scene = gltf.scene || gltf.scenes?.[0];
        if (!scene) {
          resolve(createFallbackAvatar());
          return;
        }
        resolve({ scene, animations: gltf.animations || [] });
      },
      undefined,
      (err) => {
        console.warn(`[Sunrail Player] Failed to load "${normalized}":`, err?.message || err);
        resolve(createFallbackAvatar());
      }
    );
  }));

  charTemplateCache.set(url, promise);
  return promise;
}

function isVertexColorAttrBlack(colorAttr) {
  if (!colorAttr || !colorAttr.array || colorAttr.count === 0) return false;
  const itemSize = colorAttr.itemSize || 3;
  const stride = Math.max(1, Math.floor(colorAttr.count / 128));
  for (let i = 0; i < colorAttr.count; i += stride) {
    const r = colorAttr.getX(i);
    const g = itemSize > 1 ? colorAttr.getY(i) : r;
    const b = itemSize > 2 ? colorAttr.getZ(i) : r;
    if (r > 0.02 || g > 0.02 || b > 0.02) return false;
  }
  return true;
}

function cloneAndFixMaterials(root) {
  const clonedList = [];
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false;

    const colorAttr = child.geometry?.attributes?.color;
    const hasVertColors = Boolean(colorAttr);
    const vertColorsAllBlack = hasVertColors && isVertexColorAttrBlack(colorAttr);

    const cloneMat = (srcMat) => {
      if (!srcMat) return srcMat;
      const m = srcMat.clone();
      if ('vertexColors' in m) {
        if (vertColorsAllBlack) m.vertexColors = false;
        else if (hasVertColors) m.vertexColors = true;
      }
      if ('metalness' in m) m.metalness = 0.05;
      if ('roughness' in m) m.roughness = 0.85;
      if ('metalnessMap' in m && m.metalnessMap) m.metalnessMap = null;
      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.needsUpdate = true;
      }
      if (m.emissiveMap) {
        m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        m.emissiveMap.needsUpdate = true;
      }
      m.userData.baseColorHex = typeof srcMat.userData?.baseColorHex === 'number'
        ? srcMat.userData.baseColorHex
        : (m.color ? m.color.getHex() : 0xffffff);
      m.needsUpdate = true;
      clonedList.push(m);
      return m;
    };

    if (Array.isArray(child.material)) child.material = child.material.map(cloneMat);
    else if (child.material) child.material = cloneMat(child.material);
  });
  return clonedList;
}

function prepareCharacterInstance(loaded) {
  const model = loaded.scene;
  cloneAndFixMaterials(model);

  if (!model.userData.__origScale) {
    model.userData.__origScale = model.scale.clone();
  }

  const wrapper = new THREE.Group();
  wrapper.name = 'player-character-wrapper';
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.copy(model.userData.__origScale);
  wrapper.add(model);

  wrapper.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(wrapper);
  if (!rawBox.isEmpty()) {
    const rawSize = rawBox.getSize(new THREE.Vector3());
    if (rawSize.y > 0.05 && rawSize.y < 1000) {
      model.scale.multiplyScalar(TARGET_CHAR_HEIGHT / rawSize.y);
    }
    wrapper.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(wrapper);
    const center = scaledBox.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= scaledBox.min.y;
  }

  return { wrapper, animations: loaded.animations || [] };
}

/* =========================================================
   Standalone Hat / Hair Attachment & Material Slot Coloring
   ========================================================= */

function isDescendantOf(obj, ancestor) {
  if (!ancestor) return false;
  let cur = obj;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

function findCharacterHeadBone(wrapper) {
  let bestBone = null;
  let fallbackNode = null;
  wrapper.traverse((node) => {
    const name = String(node.name || '');
    if (node.isBone && /(^|[_:.\-\s])head($|[_:.\-\s0-9])/i.test(name) && !/end|top|tip/i.test(name)) {
      bestBone = node;
    } else if (!fallbackNode && /(^|[_:.\-\s])head/i.test(name) && !/hair|hat|helmet/i.test(name)) {
      fallbackNode = node;
    }
  });
  return bestBone || fallbackNode;
}

function removeAttachedHeadgear() {
  if (playerState.attachedHeadgear?.parent) {
    playerState.attachedHeadgear.parent.remove(playerState.attachedHeadgear);
  }
  playerState.attachedHeadgear = null;
  playerState.headgearMaterials = [];
}

async function equipHeadgear(headgearPath, { save = true } = {}) {
  const chosen = headgearPath && headgearPath !== 'none' ? normalizeModelPath(headgearPath) : null;
  if (save) {
    playerState.avatarConfig.headgearPath = chosen;
    saveAvatarConfig();
  }

  removeAttachedHeadgear();
  if (!chosen || !playerState.activeModel) {
    applyAvatarColorsToModel();
    syncCustomizerUI();
    return;
  }

  const loaded = await loadCharacterAsset(chosen);
  if (playerState.avatarConfig.headgearPath !== chosen && save) return;
  if (!playerState.activeModel) return;

  const gearClone = loaded.scene.clone(true);
  const gearMats = cloneAndFixMaterials(gearClone);

  gearClone.position.set(0, 0, 0);
  gearClone.rotation.set(0, 0, 0);
  gearClone.scale.set(1, 1, 1);
  gearClone.updateMatrixWorld(true);

  const gBox = new THREE.Box3().setFromObject(gearClone);
  const gSize = gBox.isEmpty() ? new THREE.Vector3(0.5, 0.4, 0.5) : gBox.getSize(new THREE.Vector3());
  const gCenter = gBox.isEmpty() ? new THREE.Vector3() : gBox.getCenter(new THREE.Vector3());

  const gearHolder = new THREE.Group();
  gearHolder.name = 'attached-headgear-holder';
  gearClone.position.set(-gCenter.x, -gBox.min.y, -gCenter.z);
  gearHolder.add(gearClone);

  const isHair = /hair/i.test(chosen);
  const desiredWorldWidth = isHair ? 0.50 : 0.56;
  const maxHoriz = Math.max(gSize.x, gSize.z, 0.05);
  const worldScale = THREE.MathUtils.clamp(desiredWorldWidth / maxHoriz, 0.05, 12);

  const headBone = findCharacterHeadBone(playerState.activeModel);
  playerState.activeModel.updateMatrixWorld(true);
  const charBox = new THREE.Box3().setFromObject(playerState.activeModel);
  const charTopY = charBox.isEmpty() ? TARGET_CHAR_HEIGHT : charBox.max.y;

  if (headBone && headBone.isBone) {
    const boneWorldScale = new THREE.Vector3();
    headBone.getWorldScale(boneWorldScale);
    const invScale = 1 / Math.max(0.001, (boneWorldScale.x + boneWorldScale.y + boneWorldScale.z) / 3);
    gearHolder.scale.setScalar(worldScale * invScale);

    const headWorldPos = new THREE.Vector3();
    headBone.getWorldPosition(headWorldPos);
    const seatWorldY = isHair ? (charTopY - 0.30) : (charTopY - 0.14);
    const localSeat = headBone.worldToLocal(new THREE.Vector3(headWorldPos.x, seatWorldY, headWorldPos.z));
    gearHolder.position.copy(localSeat);
    headBone.add(gearHolder);
  } else {
    gearHolder.scale.setScalar(worldScale);
    gearHolder.position.set(0, isHair ? (charTopY - 0.32) : (charTopY - 0.15), 0);
    playerState.activeModel.add(gearHolder);
  }

  playerState.attachedHeadgear = gearHolder;
  playerState.headgearMaterials = gearMats;
  applyAvatarColorsToModel();
  syncCustomizerUI();
}

function isLikelyPeachOrSkinColor(mat) {
  if (!mat?.color || mat.map) return false;
  const { r, g, b } = mat.color;
  return r > 0.45 && g > 0.25 && b > 0.12 && r >= g && g >= b && (r - b) > 0.08 && (r - g) < 0.42;
}

function isNearBlackColor(hex) {
  return ((hex >> 16) & 255) < 22 && ((hex >> 8) & 255) < 22 && (hex & 255) < 22;
}

function isCurrentCharacterAnimal() {
  const p = playerState.avatarConfig.modelPath || '';
  return playerState.catalog.find((c) => c.path === p)?.category === 'Animals';
}

function indexCharacterSlotsAndAccessories(wrapper) {
  const slots = { skin: new Set(), eye: new Set(), mouth: new Set(), top: new Set(), hair: new Set(), accent: new Set() };
  const unassigned = [];
  const accMap = new Map();
  const isAnimal = isCurrentCharacterAnimal();

  wrapper.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(wrapper);
  const fullMinY = fullBox.isEmpty() ? 0 : fullBox.min.y;
  const fullH = Math.max(0.2, fullBox.isEmpty() ? TARGET_CHAR_HEIGHT : (fullBox.max.y - fullBox.min.y));

  wrapper.traverse((node) => {
    if (playerState.attachedHeadgear && isDescendantOf(node, playerState.attachedHeadgear)) return;

    const nodeName = String(node.name || '');
    if (node !== wrapper && ACCESSORY_REGEX.test(nodeName)) {
      const m = nodeName.match(ACCESSORY_REGEX);
      const key = m ? m[1].toLowerCase() : nodeName.toLowerCase();
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      if (!accMap.has(key)) accMap.set(key, { key, label, nodes: [] });
      if (!accMap.get(key).nodes.some((n) => isDescendantOf(node, n))) {
        accMap.get(key).nodes.push(node);
      }
    }

    if (!node.isMesh || !node.material) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    const meshContextName = `${node.name || ''} ${node.parent?.name || ''}`;
    const mb = new THREE.Box3().setFromObject(node);
    const midY = mb.isEmpty() ? fullMinY + fullH * 0.5 : (mb.min.y + mb.max.y) * 0.5;
    const relY = (midY - fullMinY) / fullH;

    mats.forEach((m) => {
      if (!m?.color) return;
      const matName = String(m.name || '');
      const fullName = `${matName} ${meshContextName}`;

      // Separate eyes & mouth/lips strictly from skin so skin tinting never recolors eyes or mouth
      const isEye = EYE_REGEX.test(matName) || (!matName && EYE_REGEX.test(meshContextName));
      const isMouth = MOUTH_REGEX.test(matName) || (!matName && MOUTH_REGEX.test(meshContextName));
      if (isEye) {
        slots.eye.add(m);
        return;
      }
      if (isMouth) {
        slots.mouth.add(m);
        return;
      }
      if (/(teeth|eyelash|black_eye)/i.test(fullName)) return;

      if (SLOT_REGEX.hair.test(matName) || (!matName && SLOT_REGEX.hair.test(meshContextName))) {
        slots.hair.add(m);
        return;
      }

      const matMatchesSkin = SLOT_REGEX.skin.test(matName) && !SKIN_EXCLUDE_REGEX.test(matName);
      const meshMatchesSkin = SLOT_REGEX.skin.test(meshContextName) && !SKIN_EXCLUDE_REGEX.test(fullName);
      const bodyPeachSkin = !isAnimal && /(body|skin|head|face|hand|neck|char)/i.test(fullName) && isLikelyPeachOrSkinColor(m);
      const darkUntexturedSkin = !isAnimal && !m.map && isNearBlackColor(m.userData.baseColorHex) &&
        /(skin|face|head|hand|neck)/i.test(fullName) && !SKIN_EXCLUDE_REGEX.test(matName);

      if (matMatchesSkin || meshMatchesSkin || bodyPeachSkin || darkUntexturedSkin) {
        slots.skin.add(m);
        return;
      }

      if (SLOT_REGEX.top.test(matName) || SLOT_REGEX.top.test(meshContextName)) {
        slots.top.add(m);
        return;
      }
      if (SLOT_REGEX.accent.test(matName) || SLOT_REGEX.accent.test(meshContextName)) {
        slots.accent.add(m);
        return;
      }
      unassigned.push({ relY, mat: m });
    });
  });

  for (const item of unassigned) {
    let targetSlot = 'top';
    if (!isAnimal && slots.skin.size === 0 && isLikelyPeachOrSkinColor(item.mat)) targetSlot = 'skin';
    else if (item.relY >= 0.72 && slots.hair.size === 0) targetSlot = 'hair';
    else if (item.relY <= 0.38 && slots.accent.size === 0) targetSlot = 'accent';
    slots[targetSlot].add(item.mat);
  }

  if (slots.skin.size === 0 && slots.top.size === 0 && slots.hair.size === 0 && slots.accent.size === 0) {
    wrapper.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => { if (m?.color) slots.top.add(m); });
    });
  }

  playerState.slotMaterials = {
    skin: Array.from(slots.skin),
    eye: Array.from(slots.eye),
    mouth: Array.from(slots.mouth),
    top: Array.from(slots.top),
    hair: Array.from(slots.hair),
    accent: Array.from(slots.accent)
  };
  playerState.accessories = Array.from(accMap.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function applyAvatarColorsToModel() {
  const isAnimal = isCurrentCharacterAnimal();
  for (const slotKey of ['skin', 'eye', 'mouth', 'top', 'hair', 'accent']) {
    const chosenHex = playerState.avatarConfig.colors?.[slotKey] ?? null;
    const mats = slotKey === 'hair'
      ? [...(playerState.slotMaterials.hair || []), ...(playerState.headgearMaterials || [])]
      : (playerState.slotMaterials[slotKey] || []);

    for (const mat of mats) {
      if (!mat?.color) continue;
      if (slotKey === 'skin') {
        if (isAnimal) {
          if (typeof mat.userData.baseColorHex === 'number') mat.color.setHex(mat.userData.baseColorHex);
        } else if (chosenHex) {
          mat.color.set(chosenHex);
        } else if (typeof mat.userData.baseColorHex === 'number' && !isNearBlackColor(mat.userData.baseColorHex)) {
          mat.color.setHex(mat.userData.baseColorHex);
        } else {
          mat.color.set(DEFAULT_SKIN_HEX);
        }
      } else if (slotKey === 'eye') {
        if (chosenHex) {
          mat.color.set(chosenHex);
        } else if (typeof mat.userData.baseColorHex === 'number') {
          mat.color.setHex(mat.userData.baseColorHex);
        } else {
          mat.color.set(DEFAULT_EYE_HEX);
        }
      } else if (slotKey === 'mouth') {
        if (chosenHex) {
          mat.color.set(chosenHex);
        } else if (typeof mat.userData.baseColorHex === 'number') {
          mat.color.setHex(mat.userData.baseColorHex);
        } else {
          mat.color.set(DEFAULT_MOUTH_HEX);
        }
      } else if (chosenHex) {
        mat.color.set(chosenHex);
      } else if (typeof mat.userData.baseColorHex === 'number') {
        mat.color.setHex(mat.userData.baseColorHex);
      }
      mat.needsUpdate = true;
    }
  }
}

function applyAvatarAccessoriesToModel() {
  const hiddenSet = new Set(playerState.avatarConfig.hiddenAccessories || []);
  for (const acc of playerState.accessories) {
    const visible = !hiddenSet.has(acc.key);
    acc.nodes.forEach((node) => { node.visible = visible; });
  }
}

/* =========================================================
   Skeletal AnimationMixer (Idle / Walk / Sit / Wave)
   ========================================================= */

function setupCharacterAnimations(wrapper, clips) {
  if (playerState.mixer) {
    playerState.mixer.stopAllAction();
    playerState.mixer = null;
  }
  playerState.actions = { idle: null, walk: null, sit: null, wave: null };
  playerState.hasSkeletalWalk = false;
  playerState.hasSkeletalSit = false;
  playerState.currentAnim = 'idle';

  if (!Array.isArray(clips) || clips.length === 0) return;

  const mixer = new THREE.AnimationMixer(wrapper);
  const findClip = (regexList) => {
    for (const rx of regexList) {
      const hit = clips.find((c) => rx.test(c.name || ''));
      if (hit) return hit;
    }
    return null;
  };

  const idleClip = findClip([/\b(idle|stand)\b/i, /(idle|stand|breath|rest|wait)/i]) || clips[0];
  const walkClip = findClip([/\bwalk\b/i, /(walk)/i, /\b(run|jog)\b/i, /(run|jog|move|locomot|stride)/i]);
  const sitClip = findClip([/\b(sit|sitting|seat|chair)\b/i, /(sit|seat)/i]);
  const waveClip = findClip([/\b(wave|interact|greet|hello)\b/i, /(wave|interact|cheer|yes|emote|jump)/i]);

  if (idleClip) {
    playerState.actions.idle = mixer.clipAction(idleClip);
    playerState.actions.idle.play();
  }
  if (walkClip && walkClip !== idleClip) {
    playerState.actions.walk = mixer.clipAction(walkClip);
    playerState.hasSkeletalWalk = true;
  }
  if (sitClip && sitClip !== idleClip) {
    playerState.actions.sit = mixer.clipAction(sitClip);
    playerState.hasSkeletalSit = true;
  }
  if (waveClip && waveClip !== idleClip && waveClip !== walkClip) {
    playerState.actions.wave = mixer.clipAction(waveClip);
    playerState.actions.wave.setLoop(THREE.LoopOnce, 1);
    playerState.actions.wave.clampWhenFinished = false;
  }

  playerState.mixer = mixer;
}

function transitionAnim(nextState) {
  if (playerState.currentAnim === nextState) return;
  const prevAction = playerState.actions[playerState.currentAnim];
  const nextAction = playerState.actions[nextState] || (nextState === 'sit' ? playerState.actions.idle : null);
  playerState.currentAnim = nextState;

  if (!playerState.mixer || !nextAction) return;
  if (prevAction && prevAction !== nextAction) prevAction.fadeOut(0.2);
  nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.2).play();
}

function triggerWaveEmote() {
  if (!playerState.actions.wave) return;
  playerState.waveTimer = 1.3;
  transitionAnim('wave');
}

async function equipCharacter(modelPath, { save = true } = {}) {
  const chosen = modelPath || playerState.catalog.find((c) => c.category !== 'Hats/Hair')?.path || '__fallback__';
  if (save) {
    playerState.avatarConfig.modelPath = chosen;
    saveAvatarConfig();
  }

  removeAttachedHeadgear();
  if (playerState.activeModel && playerState.visualPivot) {
    playerState.visualPivot.remove(playerState.activeModel);
    playerState.activeModel = null;
  }

  const loaded = await loadCharacterAsset(chosen);
  if (playerState.avatarConfig.modelPath && playerState.avatarConfig.modelPath !== chosen && save) return;

  const { wrapper, animations } = prepareCharacterInstance(loaded);
  playerState.activeModel = wrapper;
  playerState.visualPivot.add(wrapper);

  indexCharacterSlotsAndAccessories(wrapper);
  applyAvatarColorsToModel();
  applyAvatarAccessoriesToModel();
  setupCharacterAnimations(wrapper, animations);

  if (playerState.avatarConfig.headgearPath) {
    await equipHeadgear(playerState.avatarConfig.headgearPath, { save: false });
  } else {
    renderAccessoryTogglesUI();
    syncCustomizerUI();
  }
}

/* =========================================================
   Terrain Height Sampling (Safe, Fast, Non-Blocking)
   ========================================================= */

function isObjectVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function sampleGroundHeight(x, z, fromY = 26) {
  const groundList = townContext.groundMeshes || [];
  if (groundList.length === 0) return null;
  raycaster.set(tmpVecA.set(x, fromY, z), downDir);
  const hits = raycaster.intersectObjects(groundList, true);
  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    return h.point.y;
  }
  return null;
}

/* =========================================================
   Interactive Landmarks & Benches Registry
   Auto-tags:
     - Top-right house (East Sakura Hill) -> My House
     - House to the left of Library -> NPC House
     - Shop/building in front of Library -> Shop
     - Train Station, Library, Cafe, Bell Tower, Benches & other buildings
   (Respects manual Build Mode re-tags saved in item.role!)
   ========================================================= */

/* =========================================================
   Backrest-Aware Forward Bench Sitting & Seat Alignment
   ========================================================= */

function detectBenchForwardAndSeat(benchObj, box, center, size) {
  benchObj.updateMatrixWorld(true);
  const invMat = new THREE.Matrix4().copy(benchObj.matrixWorld).invert();
  const vLocal = new THREE.Vector3();

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  const localVerts = [];

  benchObj.traverse((child) => {
    if (!child.isMesh || !child.visible || !child.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(pos.count / 240));
    const toLocal = new THREE.Matrix4().multiplyMatrices(invMat, child.matrixWorld);
    for (let i = 0; i < pos.count; i += stride) {
      vLocal.fromBufferAttribute(pos, i).applyMatrix4(toLocal);
      if (vLocal.x < minX) minX = vLocal.x;
      if (vLocal.x > maxX) maxX = vLocal.x;
      if (vLocal.y < minY) minY = vLocal.y;
      if (vLocal.y > maxY) maxY = vLocal.y;
      if (vLocal.z < minZ) minZ = vLocal.z;
      if (vLocal.z > maxZ) maxZ = vLocal.z;
      localVerts.push(vLocal.x, vLocal.y, vLocal.z);
    }
  });

  const spanX = Math.max(0.1, maxX - minX);
  const spanY = Math.max(0.1, maxY - minY);
  const spanZ = Math.max(0.1, maxZ - minZ);
  const midX = (minX + maxX) * 0.5;
  const midZ = (minZ + maxZ) * 0.5;

  const depthIsZ = spanZ <= spanX;
  const upperThresholdY = minY + spanY * 0.56;

  let upperSum = 0;
  let upperCount = 0;
  let seatYSum = 0;
  let seatYCount = 0;

  for (let i = 0; i < localVerts.length; i += 3) {
    const vx = localVerts[i];
    const vy = localVerts[i + 1];
    const vz = localVerts[i + 2];
    if (vy >= upperThresholdY) {
      upperSum += depthIsZ ? (vz - midZ) : (vx - midX);
      upperCount++;
    } else if (vy >= minY + spanY * 0.28 && vy <= minY + spanY * 0.58) {
      seatYSum += vy;
      seatYCount++;
    }
  }

  const worldQuat = new THREE.Quaternion();
  benchObj.getWorldQuaternion(worldQuat);

  const depthSpan = depthIsZ ? spanZ : spanX;
  let localForward = depthIsZ ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  let detectedBackrest = false;

  if (upperCount >= 4) {
    const backrestOffset = upperSum / upperCount;
    if (Math.abs(backrestOffset) > depthSpan * 0.05) {
      const sign = backrestOffset > 0 ? -1 : 1; // Strictly face AWAY from the backrest
      localForward = depthIsZ ? new THREE.Vector3(0, 0, sign) : new THREE.Vector3(sign, 0, 0);
      detectedBackrest = true;
    }
  }

  const worldFaceDir = localForward.clone().applyQuaternion(worldQuat);
  worldFaceDir.y = 0;
  if (worldFaceDir.lengthSq() < 0.0001) worldFaceDir.set(0, 0, 1);
  else worldFaceDir.normalize();

  if (!detectedBackrest) {
    const sideA = worldFaceDir.clone();
    const sideB = worldFaceDir.clone().negate();
    const scoreSide = (dir) => {
      const tx = center.x + dir.x * 1.6;
      const tz = center.z + dir.z * 1.6;
      const g = sampleGroundHeight(tx, tz, box.min.y + 4);
      let sc = (g !== null && Math.abs(g - box.min.y) < 1.2) ? 0 : -80;
      sc -= Math.hypot(tx - (-1), tz - 2) * 0.08;
      return sc;
    };
    if (scoreSide(sideB) > scoreSide(sideA)) {
      worldFaceDir.copy(sideB);
    }
  }

  const worldDepth = Math.min(size.x, size.z);
  const forwardSeatOffset = detectedBackrest ? Math.min(0.28, worldDepth * 0.18) : 0.06;
  const seatWorldX = center.x + worldFaceDir.x * forwardSeatOffset;
  const seatWorldZ = center.z + worldFaceDir.z * forwardSeatOffset;

  const worldScale = new THREE.Vector3();
  benchObj.getWorldScale(worldScale);
  const avgScaleY = Math.abs(worldScale.y) || 1;
  const localSeatH = seatYCount > 0 ? ((seatYSum / seatYCount) - minY) * avgScaleY : size.y * 0.44;
  const clampedSeatH = THREE.MathUtils.clamp(localSeatH, 0.34, 0.54);
  const baseFloorY = sampleGroundHeight(center.x, center.z, box.min.y + 3.0) ?? box.min.y;

  const seatPos = new THREE.Vector3(seatWorldX, baseFloorY + clampedSeatH, seatWorldZ);
  const seatRotY = Math.atan2(worldFaceDir.x, worldFaceDir.z);

  const approachDist = Math.max(0.95, worldDepth * 0.5 + 0.85);
  const entryX = center.x + worldFaceDir.x * approachDist;
  const entryZ = center.z + worldFaceDir.z * approachDist;
  const entryY = sampleGroundHeight(entryX, entryZ, baseFloorY + 4.0) ?? baseFloorY;

  return {
    entryPos: new THREE.Vector3(entryX, entryY, entryZ),
    facePos: new THREE.Vector3(center.x, entryY, center.z),
    seatPos,
    seatRotY
  };
}

/* =========================================================
   Interactive Town Buildings & Benches Registration
   Includes ALL 4 Central Plaza buildings + Train Station (center),
   Village Market (center), Barn, Top-Right House, Harbor Shack & Benches
   ========================================================= */

function isBenchCandidate(modelPath, name) {
  const s = `${safeDecodeURI(modelPath || '')} ${name || ''}`.toLowerCase();
  return /(bench|park[\s_-]*seat|wooden[\s_-]*seat)/.test(s) && !/(table[\s_-]*only|lamp|tree|bush|fence)/.test(s);
}

function isDisallowedPropName(modelPath, name) {
  const s = `${safeDecodeURI(modelPath || '')} ${name || ''}`.toLowerCase();
  return /(windmill|tower[\s_-]*windmill|lighthouse|greenhouse|well|tree|pine|oak|sakura|bush|grass|flower|rock|boulder|fence|lamp|post|road|path|track|rail|car|van|truck|train(?!\s*station)|locomotive|carriage|wagon|cart|barrel|crate|sign|crop|wheat|pumpkin|animal|character|tower\s*by\s*anonymous)/.test(s);
}

function isBuildingCandidate(modelPath, name, size, center) {
  const s = `${safeDecodeURI(modelPath || '')} ${name || ''}`.toLowerCase();
  if (isDisallowedPropName(modelPath, name)) return false;

  if (/(house|cottage|villa|cabin|home|cafe|coffee|bakery|library|train[\s_-]*station|bell[\s_-]*tower|clock[\s_-]*tower|shop|store|village[\s_-]*market|barn|big[\s_-]*barn|boathouse|shack|building|inn|tavern|hall|apartment|office|townhouse)/.test(s)) {
    return true;
  }

  // Guarantee ALL 4 buildings around the Central Plaza fountain are detected regardless of filename!
  const inCentralPlaza =
    center.y < 3.5 &&
    center.x >= -16 && center.x <= 15 &&
    center.z >= -13 && center.z <= 13;
  if (inCentralPlaza && size.y >= 2.2 && Math.max(size.x, size.z) >= 2.2) {
    return true;
  }

  if (/(assets\/house\/|assets\/town\/|assets\/city builder\/)/.test(s)) {
    return size.y >= 2.6 && Math.max(size.x, size.z) >= 2.4;
  }
  return false;
}

function computeInteractionPoints(obj, role, kind, box, center, size) {
  if (kind === 'bench') {
    return detectBenchForwardAndSeat(obj, box, center, size);
  }

  const rotY = obj.rotation.y || 0;
  const baseFloorY = box.min.y;

  // CENTER MEET POINTS for Train Station (middle of platform) & Village Market (middle of courtyard)
  if (role === 'trainStation' || role === 'villageMarket') {
    const sampledY = sampleGroundHeight(center.x, center.z, baseFloorY + 3.0);
    const meetY = sampledY !== null && Math.abs(sampledY - baseFloorY) < 2.2 ? sampledY : (baseFloorY + 0.08);
    const entryPos = new THREE.Vector3(center.x, meetY, center.z);
    const facePos = new THREE.Vector3(center.x, meetY, center.z + 4.0);
    return { entryPos, facePos, seatPos: null, seatRotY: 0 };
  }

  const standOff = Math.max(size.x, size.z) * 0.5 + 1.55;
  const dirs = [
    new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY)
  ];

  let roadAnchor = new THREE.Vector3(-1.0, 0.08, 2.0);
  if (role === 'myHouse') roadAnchor.set(32.2, 11.55, -17.5);
  else if (role === 'barn') roadAnchor.set(-25.5, 0.08, 16.5);
  else if (role === 'harborShack') roadAnchor.set(25.5, 0.30, 24.0);

  let bestDoor = null;
  let bestScore = Infinity;

  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i];
    const tx = center.x + dir.x * standOff;
    const tz = center.z + dir.z * standOff;
    const gy = sampleGroundHeight(tx, tz, baseFloorY + 4.5);
    if (gy === null || gy < -0.12 || Math.abs(gy - baseFloorY) > 2.2) continue;

    if (center.x < 14.5 && tx > 13.4) continue;

    const score = Math.hypot(tx - roadAnchor.x, tz - roadAnchor.z) + i * 1.2 + Math.abs(gy - baseFloorY) * 3.0;
    if (score < bestScore) {
      bestScore = score;
      bestDoor = new THREE.Vector3(tx, gy, tz);
    }
  }

  const fallbackX = center.x + dirs[0].x * standOff;
  const fallbackZ = center.z + dirs[0].z * standOff;
  const fallbackY = sampleGroundHeight(fallbackX, fallbackZ, baseFloorY + 4.5) ?? baseFloorY;
  const doorPos = bestDoor || new THREE.Vector3(fallbackX, fallbackY, fallbackZ);

  return {
    entryPos: doorPos,
    facePos: new THREE.Vector3(center.x, doorPos.y, center.z),
    seatPos: null,
    seatRotY: 0
  };
}

function pickEntryNodeForTarget(role, entryPos) {
  if (role === 'trainStation') return 'station_center';
  if (role === 'villageMarket') return 'market_center';
  if (role === 'myHouse') return 'my_house_front';
  if (role === 'barn') return 'farm_barn';
  if (role === 'harborShack') return 'harbor_peninsula';
  return findNearestWaypointId(entryPos, detectIslandZone(entryPos));
}

export function rebuildInteractiveTargets() {
  const targets = [];
  const placedItems = window.SunrailEditor?.editorState?.placedItems || [];

  const rawBuildings = [];
  const rawBenches = [];

  for (const item of placedItems) {
    if (!item?.object || !isObjectVisibleInHierarchy(item.object)) continue;
    const manualRole = item.role || item.object.userData?.buildingRole || '';
    if (manualRole === 'none') continue;

    item.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(item.object);
    if (box.isEmpty()) continue;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    if (manualRole === 'bench' || (!manualRole && isBenchCandidate(item.modelPath, item.name))) {
      rawBenches.push({ item, box, size, center, manualRole });
    } else if (manualRole || isBuildingCandidate(item.modelPath, item.name, size, center)) {
      rawBuildings.push({ item, box, size, center, manualRole });
    }
  }

  const assignedRoles = new Map();
  const claimedUnique = new Set();

  for (const b of rawBuildings) {
    if (b.manualRole && APPROVED_VISITABLE_ROLES.has(b.manualRole)) {
      assignedRoles.set(b.item.id, b.manualRole);
      if (['myHouse', 'npcHouse', 'shop', 'library', 'trainStation', 'villageMarket', 'cafe', 'bellTower'].includes(b.manualRole)) {
        claimedUnique.add(b.manualRole);
      }
      continue;
    }

    const p = `${safeDecodeURI(b.item.modelPath || '')} ${b.item.name || ''}`.toLowerCase();
    if (/train[\s_-]*station/.test(p)) {
      assignedRoles.set(b.item.id, 'trainStation');
      claimedUnique.add('trainStation');
    } else if (/village[\s_-]*market/.test(p)) {
      assignedRoles.set(b.item.id, 'villageMarket');
      claimedUnique.add('villageMarket');
    } else if (/(big[\s_-]*barn|\bbarn\b)/.test(p)) {
      assignedRoles.set(b.item.id, 'barn');
    } else if (/library/.test(p)) {
      assignedRoles.set(b.item.id, 'library');
      claimedUnique.add('library');
    } else if (/(bell[\s_-]*tower|clock[\s_-]*tower)/.test(p)) {
      assignedRoles.set(b.item.id, 'bellTower');
      claimedUnique.add('bellTower');
    } else if (/cafe|coffee/.test(p)) {
      assignedRoles.set(b.item.id, 'cafe');
      claimedUnique.add('cafe');
    }
  }

  // 1. Top-Right House on East Sakura Hill -> My House
  if (!claimedUnique.has('myHouse')) {
    let bestMyHouse = null;
    let bestScore = -Infinity;
    for (const b of rawBuildings) {
      if (assignedRoles.has(b.item.id)) continue;
      if (b.center.x > 16 && b.center.z < 6) {
        const p = `${safeDecodeURI(b.item.modelPath || '')} ${b.item.name || ''}`.toLowerCase();
        if (/(lighthouse|tower|windmill)/.test(p)) continue;
        const score = (/(house|cottage|home|cabin|villa|building)/.test(p) ? 100 : 0) + b.center.x - b.center.z;
        if (score > bestScore) {
          bestScore = score;
          bestMyHouse = b;
        }
      }
    }
    if (bestMyHouse) {
      assignedRoles.set(bestMyHouse.item.id, 'myHouse');
      claimedUnique.add('myHouse');
    }
  }

  const libraryEntry = rawBuildings.find((b) => assignedRoles.get(b.item.id) === 'library');
  const libPos = libraryEntry ? libraryEntry.center : new THREE.Vector3(3.5, 0.06, -7.5);

  // 2. Upper-left yellow 3-story townhouse (left of main staircase / plaza north-west) -> NPC House
  if (!claimedUnique.has('npcHouse')) {
    let bestNpc = null;
    let bestScore = Infinity;
    for (const b of rawBuildings) {
      if (assignedRoles.has(b.item.id)) continue;
      if (b.center.y < 3.5 && b.center.x < libPos.x - 1.0 && b.center.x > -16 && b.center.z < 1.5) {
        const sc = Math.abs(b.center.z - (-6.5)) * 1.4 + Math.abs(b.center.x - (-8.5));
        if (sc < bestScore) {
          bestScore = sc;
          bestNpc = b;
        }
      }
    }
    if (bestNpc) {
      assignedRoles.set(bestNpc.item.id, 'npcHouse');
      claimedUnique.add('npcHouse');
    }
  }

  // 3. Lower-left blue-grey Plaza building -> Shop
  if (!claimedUnique.has('shop')) {
    let bestShop = null;
    let bestScore = Infinity;
    for (const b of rawBuildings) {
      if (assignedRoles.has(b.item.id)) continue;
      if (b.center.y < 3.5 && b.center.x >= -16 && b.center.x < 1.5 && b.center.z >= -1.5 && b.center.z <= 12) {
        const sc = Math.hypot(b.center.x - (-9.0), b.center.z - 5.5);
        if (sc < bestScore) {
          bestScore = sc;
          bestShop = b;
        }
      }
    }
    if (bestShop) {
      assignedRoles.set(bestShop.item.id, 'shop');
      claimedUnique.add('shop');
    }
  }

  // 4. Lower-right teal/terracotta cottage (right side of fountain) & any remaining Central Plaza buildings
  for (const b of rawBuildings) {
    if (assignedRoles.has(b.item.id)) continue;
    const inCentralPlaza =
      b.center.y < 3.5 &&
      b.center.x >= -16 && b.center.x <= 15 &&
      b.center.z >= -13 && b.center.z <= 13;
    if (inCentralPlaza) {
      const isRightCottage = b.center.x > 3.5 && b.center.z >= -2.5 && b.center.z <= 10.0;
      assignedRoles.set(b.item.id, isRightCottage ? 'cafe' : 'plazaBuilding');
    }
  }

  for (const b of rawBuildings) {
    const role = assignedRoles.get(b.item.id);
    if (!role || !APPROVED_VISITABLE_ROLES.has(role)) continue;

    const meta = ROLE_META[role] || ROLE_META.plazaBuilding;
    const displayLabel = role === 'plazaBuilding'
      ? sanitizeCharacterDisplayName(b.item.modelPath, b.item.name)
      : meta.label;
    const actionText = role === 'plazaBuilding' ? `Enter ${displayLabel}` : meta.action;
    const pts = computeInteractionPoints(b.item.object, role, 'building', b.box, b.center, b.size);

    targets.push({
      id: b.item.id,
      role,
      kind: 'building',
      label: displayLabel,
      icon: meta.icon,
      action: actionText,
      interiorId: meta.interiorId || b.item.id,
      modelPath: b.item.modelPath,
      object: b.item.object,
      box: b.box,
      center: b.center,
      size: b.size,
      rotY: b.item.object.rotation.y || 0,
      entryNodeId: pickEntryNodeForTarget(role, pts.entryPos),
      ...pts
    });
  }

  rawBenches.forEach((bn, idx) => {
    const pts = computeInteractionPoints(bn.item.object, 'bench', 'bench', bn.box, bn.center, bn.size);
    const zoneName = classifyZoneLabel(bn.center);
    targets.push({
      id: bn.item.id,
      role: 'bench',
      kind: 'bench',
      label: `${zoneName} Bench`,
      icon: '🪑',
      action: 'Sit & Start Focus',
      interiorId: null,
      modelPath: bn.item.modelPath,
      object: bn.item.object,
      box: bn.box,
      center: bn.center,
      size: bn.size,
      rotY: bn.item.object.rotation.y || 0,
      benchIndex: idx + 1,
      entryNodeId: pickEntryNodeForTarget('bench', pts.entryPos),
      ...pts
    });
  });

  // Register Harbor Shack (circled hero landmark)
  for (const b of getBuiltinEditables()) {
    if (!b?.object || b.deleted || !isObjectVisibleInHierarchy(b.object)) continue;
    if (b.id !== 'landmark_harbor_shack') continue;

    b.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(b.object);
    if (box.isEmpty()) continue;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const pts = computeInteractionPoints(b.object, 'harborShack', 'building', box, center, size);
    const meta = ROLE_META.harborShack;

    targets.push({
      id: b.id,
      role: 'harborShack',
      kind: 'building',
      label: meta.label,
      icon: meta.icon,
      action: meta.action,
      interiorId: meta.interiorId,
      modelPath: '',
      object: b.object,
      box,
      center,
      size,
      rotY: b.object.rotation.y || 0,
      entryNodeId: 'harbor_peninsula',
      ...pts
    });
  }

  playerState.interactiveTargets = targets;
  buildNavGraph();
  console.info(`[Sunrail Travel] Registered ${targets.length} clickable destinations (${rawBenches.length} benches) on Fixed Waypoint Spine.`);
}

function classifyZoneLabel(pos) {
  if (pos.z < -16 && pos.x < 12 && pos.y > 5.5) return 'Station';
  if (pos.x > 19 && pos.z < 12) return 'Sakura Hill';
  if (pos.x < -19 && pos.z > -16 && pos.z < 6 && pos.y > 2.2) return 'Market';
  if (pos.x < -16 && pos.z >= 7) return 'Farm';
  if (pos.x > 19 && pos.z >= 12) return 'Harbor';
  return 'Plaza';
}

/* =========================================================
   Fixed Waypoint Spine Graph Builder (Live-Synced to Bridges & Targets)
   & Clean Shortest-Path Dijkstra Router
   ========================================================= */

function syncBridgeCenterlineNodes(nodes, bridgeBuiltinId, westId, midId, eastId) {
  const bridgeRec = getBuiltinEditables().find((b) => b.id === bridgeBuiltinId && !b.deleted && b.object?.visible);
  if (!bridgeRec?.object) return;

  const obj = bridgeRec.object;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;

  const center = box.getCenter(new THREE.Vector3());
  const rotY = obj.rotation.y || 0;
  const spanAxis = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).normalize();
  if (spanAxis.x < 0) spanAxis.negate();

  const halfSpan = Math.max(4.6, (box.max.x - box.min.x) * 0.5 + 0.9);
  const wx = center.x - spanAxis.x * halfSpan;
  const wz = center.z - spanAxis.z * halfSpan;
  const ex = center.x + spanAxis.x * halfSpan;
  const ez = center.z + spanAxis.z * halfSpan;

  const wy = sampleGroundHeight(wx, wz, box.max.y + 3.0) ?? box.min.y;
  const my = sampleGroundHeight(center.x, center.z, box.max.y + 3.0) ?? (box.min.y + 0.8);
  const ey = sampleGroundHeight(ex, ez, box.max.y + 3.0) ?? box.min.y;

  if (nodes.has(westId)) nodes.get(westId).pos.set(wx, wy, wz);
  if (nodes.has(midId)) nodes.get(midId).pos.set(center.x, my, center.z);
  if (nodes.has(eastId)) nodes.get(eastId).pos.set(ex, ey, ez);
}

function buildNavGraph() {
  const nodes = new Map();
  const adj = new Map();

  for (const def of WAYPOINT_NODES) {
    const gy = sampleGroundHeight(def.x, def.z, def.y + 4.5);
    const snappedY = gy !== null && Math.abs(gy - def.y) < 3.0 ? gy : def.y;
    nodes.set(def.id, { ...def, pos: new THREE.Vector3(def.x, snappedY, def.z) });
    adj.set(def.id, []);
  }

  // Snap bridge spine nodes to the exact live centerline of BOTH wooden bridges!
  syncBridgeCenterlineNodes(nodes, 'struct_bridge_upper', 'upper_bridge_w', 'upper_bridge_m', 'upper_bridge_e');
  syncBridgeCenterlineNodes(nodes, 'struct_bridge_lower', 'lower_bridge_w', 'lower_bridge_m', 'lower_bridge_e');

  // Snap Train Station, Village Market, Barn & My House spine anchors to their live placements
  for (const t of playerState.interactiveTargets) {
    if (t.role === 'trainStation' && nodes.has('station_center')) {
      nodes.get('station_center').pos.copy(t.entryPos);
    } else if (t.role === 'villageMarket' && nodes.has('market_center')) {
      nodes.get('market_center').pos.copy(t.entryPos);
    } else if (t.role === 'barn' && nodes.has('farm_barn')) {
      nodes.get('farm_barn').pos.copy(t.entryPos);
    } else if (t.role === 'myHouse' && nodes.has('my_house_front')) {
      nodes.get('my_house_front').pos.copy(t.entryPos);
    }
  }

  for (const [aId, bId] of WAYPOINT_EDGES) {
    const a = nodes.get(aId);
    const b = nodes.get(bId);
    if (!a || !b) continue;
    const w = a.pos.distanceTo(b.pos);
    adj.get(aId).push({ to: bId, cost: w });
    adj.get(bId).push({ to: aId, cost: w });
  }

  playerState.navGraph = { nodes, adj };
}

function detectIslandZone(pos) {
  if (pos.x > 19.5 && pos.z < 14.5) return 'east_hill';
  if (pos.z < -16.5 && pos.x < 12 && pos.y > 5.8) return 'station';
  if (pos.x < -19.5 && pos.z > -16.5 && pos.z < 5.5 && pos.y > 2.4) return 'market';
  if (pos.x < -16.5 && pos.z >= 7.0) return 'farm';
  if (pos.x > 19.5 && pos.z >= 14.5) return 'harbor';
  return 'plaza';
}

function findNearestWaypointId(pos, preferredZone = null) {
  const { nodes } = playerState.navGraph;
  let bestId = null;
  let bestScore = Infinity;

  for (const [id, node] of nodes.entries()) {
    const distXZ = Math.hypot(node.pos.x - pos.x, node.pos.z - pos.z);
    const dy = Math.abs(node.pos.y - pos.y);
    const zonePenalty = preferredZone && node.zone !== preferredZone ? 38 : 0;
    const score = distXZ + dy * 4.5 + zonePenalty;
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

function dijkstraWaypoints(startId, goalId) {
  const { nodes, adj } = playerState.navGraph;
  if (!nodes.has(startId) || !nodes.has(goalId)) return [];
  if (startId === goalId) return [nodes.get(startId).pos.clone()];

  const dist = new Map();
  const prev = new Map();
  const visited = new Set();

  for (const id of nodes.keys()) dist.set(id, Infinity);
  dist.set(startId, 0);

  while (visited.size < nodes.size) {
    let u = null;
    let bestD = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < bestD) {
        bestD = d;
        u = id;
      }
    }
    if (!u || bestD === Infinity) break;
    visited.add(u);
    if (u === goalId) break;

    for (const edge of adj.get(u) || []) {
      if (visited.has(edge.to)) continue;
      const alt = bestD + edge.cost;
      if (alt < dist.get(edge.to)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, u);
      }
    }
  }

  if (!prev.has(goalId)) return [];
  const chain = [];
  let cur = goalId;
  while (cur) {
    chain.push(nodes.get(cur).pos.clone());
    cur = prev.get(cur);
  }
  chain.reverse();
  return chain;
}

function computeWaypointRoute(startPos, goalPos, target = null) {
  if (playerState.navGraph.nodes.size === 0) buildNavGraph();

  const startZone = detectIslandZone(startPos);
  const goalZone = detectIslandZone(goalPos);

  const startNodeId = findNearestWaypointId(startPos, startZone);
  const goalNodeId = target?.entryNodeId && playerState.navGraph.nodes.has(target.entryNodeId)
    ? target.entryNodeId
    : findNearestWaypointId(goalPos, goalZone);

  const spinePts = dijkstraWaypoints(startNodeId, goalNodeId);
  const route = [...spinePts];

  const lastNode = route[route.length - 1];
  if (!lastNode || Math.hypot(goalPos.x - lastNode.x, goalPos.z - lastNode.z) > 0.35) {
    route.push(goalPos.clone());
  }

  if (route.length >= 2 && Math.hypot(route[0].x - startPos.x, route[0].z - startPos.z) < 0.9) {
    route.shift();
  }

  return route.length > 0 ? route : [goalPos.clone()];
}

/* =========================================================
   Glowing Ground Hover Highlight & Floating Name Tag
   ========================================================= */

function ensureHoverHighlight() {
  if (playerState.hoverHighlightGroup) return playerState.hoverHighlightGroup;
  if (!townContext.scene) return null;

  const group = new THREE.Group();
  group.name = 'landmark-hover-highlight';
  group.visible = false;

  // 1. Building glowing ground square (fill + bright border frame)
  const sqGroup = new THREE.Group();
  const sqFillMat = new THREE.MeshBasicMaterial({
    color: 0xffd766,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const sqFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sqFillMat);
  sqFill.rotation.x = -Math.PI / 2;

  const borderShape = new THREE.Shape();
  borderShape.moveTo(-0.5, -0.5);
  borderShape.lineTo(0.5, -0.5);
  borderShape.lineTo(0.5, 0.5);
  borderShape.lineTo(-0.5, 0.5);
  borderShape.closePath();

  const innerHole = new THREE.Path();
  innerHole.moveTo(-0.44, -0.44);
  innerHole.lineTo(-0.44, 0.44);
  innerHole.lineTo(0.44, 0.44);
  innerHole.lineTo(0.44, -0.44);
  innerHole.closePath();
  borderShape.holes.push(innerHole);

  const sqBorderGeo = new THREE.ShapeGeometry(borderShape);
  sqBorderGeo.rotateX(-Math.PI / 2);
  const sqBorderMat = new THREE.MeshBasicMaterial({
    color: 0xffe478,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const sqBorder = new THREE.Mesh(sqBorderGeo, sqBorderMat);
  sqBorder.position.y = 0.02;
  sqGroup.add(sqFill, sqBorder);

  // 2. Bench glowing circular ring
  const ringGroup = new THREE.Group();
  const ringFillMat = new THREE.MeshBasicMaterial({
    color: 0x4bf0a8,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const ringFill = new THREE.Mesh(new THREE.CircleGeometry(0.46, 32), ringFillMat);
  ringFill.rotation.x = -Math.PI / 2;

  const ringEdgeMat = new THREE.MeshBasicMaterial({
    color: 0x6bffbe,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const ringEdge = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.52, 32), ringEdgeMat);
  ringEdge.rotation.x = -Math.PI / 2;
  ringEdge.position.y = 0.02;
  ringGroup.add(ringFill, ringEdge);

  group.add(sqGroup, ringGroup);
  group.renderOrder = 60;
  group.userData = { sqGroup, sqFillMat, sqBorderMat, ringGroup, ringFillMat, ringEdgeMat };
  townContext.scene.add(group);
  playerState.hoverHighlightGroup = group;
  return group;
}

function setHoveredTarget(target) {
  playerState.hoveredTarget = target || null;
  const domEl = townContext.renderer?.domElement;
  if (domEl) {
    domEl.style.cursor = target ? 'pointer' : '';
  }

  const hl = ensureHoverHighlight();
  const tag = playerState.ui.hoverTag;

  if (!target) {
    if (hl) hl.visible = false;
    if (tag) tag.hidden = true;
    return;
  }

  // Position glowing ground outline snugly on terrain under the building or bench
  if (hl) {
    const { sqGroup, ringGroup } = hl.userData;
    const groundY = sampleGroundHeight(target.center.x, target.center.z, target.box.min.y + 2.5);
    const y = (groundY !== null ? groundY : target.box.min.y) + 0.13;

    hl.position.set(target.center.x, y, target.center.z);
    hl.rotation.set(0, target.rotY, 0);

    // Clear glowing ground square/rectangle sized to the building or bench footprint
    sqGroup.visible = true;
    ringGroup.visible = false;
    const isBench = target.kind === 'bench';
    const { sqFillMat, sqBorderMat } = hl.userData;
    sqFillMat.color.setHex(isBench ? 0x4bf0a8 : 0xffd766);
    sqBorderMat.color.setHex(isBench ? 0x73ffbe : 0xffe478);

    const pad = isBench ? 1.0 : 1.55;
    const minSize = isBench ? 2.2 : 3.4;
    const w = Math.max(target.size.x + pad, minSize);
    const d = Math.max(target.size.z + pad, minSize);
    sqGroup.scale.set(w, 1, d);
    hl.visible = true;
  }

  if (tag) {
    const titleEl = playerState.ui.hoverTagTitle;
    const subEl = playerState.ui.hoverTagSub;
    if (titleEl) titleEl.textContent = `${target.icon} ${target.label}`;
    if (subEl) subEl.textContent = target.kind === 'bench' ? 'Bench — Sit & Focus' : 'Click to walk here';
    tag.hidden = false;
    updateHoverTagScreenPosition();
  }
}

function updateHoverTagScreenPosition() {
  const target = playerState.hoveredTarget;
  const tag = playerState.ui.hoverTag;
  if (!target || !tag || tag.hidden || !townContext.camera) return;

  tmpVecB.set(target.center.x, target.box.max.y + 1.1, target.center.z);
  tmpVecB.project(townContext.camera);

  if (tmpVecB.z > 1) {
    tag.style.opacity = '0';
    return;
  }

  const x = (tmpVecB.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-tmpVecB.y * 0.5 + 0.5) * window.innerHeight;
  tag.style.opacity = '1';
  tag.style.left = `${Math.min(window.innerWidth - 90, Math.max(90, x))}px`;
  tag.style.top = `${Math.min(window.innerHeight - 60, Math.max(66, y))}px`;
}

/* =========================================================
   Subtle Travel Path Line & Pulsing Target Ring
   ========================================================= */

function clearPathPreview() {
  if (playerState.pathLine && townContext.scene) {
    townContext.scene.remove(playerState.pathLine);
    playerState.pathLine.geometry?.dispose();
    playerState.pathLine.material?.dispose();
    playerState.pathLine = null;
  }
}

function updatePathPreviewVisual() {
  clearPathPreview();
  if (!townContext.scene || !playerState.root || playerState.pathQueue.length === 0) return;

  const pts = [
    new THREE.Vector3(playerState.root.position.x, playerState.root.position.y + 0.16, playerState.root.position.z)
  ];

  let prev = playerState.root.position;
  for (const wp of playerState.pathQueue) {
    const dist = Math.hypot(wp.x - prev.x, wp.z - prev.z);
    const segs = Math.max(1, Math.ceil(dist / 1.6));
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const sx = THREE.MathUtils.lerp(prev.x, wp.x, t);
      const sz = THREE.MathUtils.lerp(prev.z, wp.z, t);
      const interpY = THREE.MathUtils.lerp(prev.y, wp.y, t);
      const gy = sampleGroundHeight(sx, sz, Math.max(prev.y, wp.y) + 3.5);
      const sy = gy !== null && Math.abs(gy - interpY) < 2.6 ? gy : interpY;
      pts.push(new THREE.Vector3(sx, sy + 0.16, sz));
    }
    prev = wp;
  }

  const isBench = playerState.activeTravelTarget?.kind === 'bench';
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color: isBench ? 0x52f2b5 : 0xffd766,
    dashSize: 0.6,
    gapSize: 0.35,
    transparent: true,
    opacity: 0.78,
    depthWrite: false
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  line.renderOrder = 45;
  townContext.scene.add(line);
  playerState.pathLine = line;
}

function spawnTargetRing(worldPt, isBench = false) {
  if (!townContext.scene || !worldPt) return;

  const group = new THREE.Group();
  group.position.set(worldPt.x, worldPt.y + 0.12, worldPt.z);

  const outerMat = new THREE.MeshBasicMaterial({
    color: isBench ? 0x4bf0a8 : 0xffd766,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.76, 28), outerMat);
  outerRing.rotation.x = -Math.PI / 2;

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.3, 20), innerMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.01;

  group.add(outerRing, innerRing);
  group.renderOrder = 55;
  townContext.scene.add(group);
  playerState.targetRings.push({ group, outerMat, innerMat, age: 0, duration: 0.9 });
}

function updateTargetRings(delta) {
  for (let i = playerState.targetRings.length - 1; i >= 0; i--) {
    const r = playerState.targetRings[i];
    r.age += delta;
    const t = Math.min(1, r.age / r.duration);
    const scale = 0.7 + t * 1.15;
    r.group.scale.set(scale, 1, scale);
    const alpha = (1 - t) * (1 - t);
    r.outerMat.opacity = alpha * 0.94;
    r.innerMat.opacity = alpha * 0.85;
    if (t >= 1) {
      townContext.scene?.remove(r.group);
      r.group.traverse((c) => {
        if (c.isMesh) {
          c.geometry?.dispose();
          c.material?.dispose();
        }
      });
      playerState.targetRings.splice(i, 1);
    }
  }
}

/* =========================================================
   Bench Sitting State & Floating Action Cards (Enter / Start Focus)
   ========================================================= */

function standUpFromBench() {
  if (!playerState.isSitting) return;
  const bench = playerState.seatedBench;
  playerState.isSitting = false;
  playerState.seatedBench = null;
  hideBenchFocusCard();

  if (bench && playerState.root) {
    playerState.root.position.copy(bench.entryPos);
  }
  if (playerState.visualPivot) {
    playerState.visualPivot.position.y = 0;
    playerState.visualPivot.rotation.x = 0;
  }
  transitionAnim('idle');
}

function sitOnBench(target) {
  if (!playerState.root || !target) return;
  playerState.isSitting = true;
  playerState.seatedBench = target;
  playerState.root.position.copy(target.seatPos);
  playerState.root.rotation.y = target.seatRotY;
  transitionAnim('sit');

  // Gently zoom in closer to the cozy study bench (unless user overrides)
  if (!playerState.userCameraOverride) {
    playerState.autoZoomActive = true;
    playerState.autoZoomDesiredDist = BENCH_FOCUS_ZOOM_DISTANCE;
  }
  showBenchFocusCard(target);
}

function showEnterBuildingPill(target) {
  hideBenchFocusCard();
  if (!target || !isEnterableInteriorId(target.interiorId)) {
    return;
  }
  playerState.activeDoorPrompt = target;
  const pill = playerState.ui.enterPill;
  const label = playerState.ui.enterLabel;
  if (!pill || !label) return;
  label.textContent = `${target.icon} ${target.action}`;
  pill.hidden = false;
  requestAnimationFrame(() => pill.classList.add('is-visible'));
}

function hideEnterBuildingPill() {
  playerState.activeDoorPrompt = null;
  const pill = playerState.ui.enterPill;
  if (!pill) return;
  pill.classList.remove('is-visible');
  pill.hidden = true;
}

function showBenchFocusCard(benchTarget) {
  hideEnterBuildingPill();
  const card = playerState.ui.benchFocusCard;
  const title = playerState.ui.benchFocusTitle;
  if (!card) return;
  if (title) title.textContent = `🪑 ${benchTarget.label}`;

  // Sync preset pill highlight with state.js selectedPreset
  card.querySelectorAll('.bench-preset-btn').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.preset === gameState.selectedPreset);
  });

  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('is-visible'));
}

function hideBenchFocusCard() {
  const card = playerState.ui.benchFocusCard;
  if (!card) return;
  card.classList.remove('is-visible');
  card.hidden = true;
}

/* =========================================================
   Smart Camera: Center, Follow & Non-Locking Auto Zoom-In
   ========================================================= */

export function centerCameraOnPlayer(smooth = true) {
  if (!playerState.root || !townContext.controls || !townContext.camera) return;

  const target = new THREE.Vector3(
    playerState.root.position.x,
    playerState.root.position.y + 1.1,
    playerState.root.position.z
  );

  const controls = townContext.controls;
  const camera = townContext.camera;
  const offset = camera.position.clone().sub(controls.target);
  const nextCam = target.clone().add(offset);

  if (!smooth) {
    controls.target.copy(target);
    camera.position.copy(nextCam);
    playerState.cameraCenterAnim = null;
    return;
  }

  playerState.cameraCenterAnim = {
    startTarget: controls.target.clone(),
    endTarget: target,
    startCam: camera.position.clone(),
    endCam: nextCam,
    elapsed: 0,
    duration: 0.45
  };
}

export function setFollowCamera(enabled) {
  playerState.followCamera = Boolean(enabled);
  const btn = playerState.ui.btnFollow;
  if (btn) {
    btn.classList.toggle('is-active', playerState.followCamera);
    btn.setAttribute('aria-pressed', String(playerState.followCamera));
  }
  if (playerState.followCamera) {
    playerState.userCameraOverride = false;
    centerCameraOnPlayer(true);
  }
}

/* =========================================================
   Landmark & Bench Raycasting (Click Buildings & Benches ONLY!)
   ========================================================= */

function isBuildModeOn() {
  return Boolean(window.SunrailEditor?.editorState?.active);
}

function isFocusModeOn() {
  return document.body.classList.contains('focus-active');
}

function raycastInteractiveTarget(clientX, clientY) {
  if (!townContext.camera || playerState.interactiveTargets.length === 0) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);

  // 1. Exact mesh raycast
  const roots = playerState.interactiveTargets.map((t) => t.object);
  const hits = raycaster.intersectObjects(roots, true);
  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    let cur = h.object;
    while (cur) {
      const found = playerState.interactiveTargets.find((t) => t.object === cur);
      if (found) return found;
      cur = cur.parent;
    }
  }

  // 2. Bounding-box ray fallback (effortless hover/click for thin benches & open Village Market/Station)
  let bestTarget = null;
  let bestDistSq = Infinity;
  const camPos = townContext.camera.position;
  const boxHitPt = tmpVecA;

  for (const t of playerState.interactiveTargets) {
    if (!t.box || !isObjectVisibleInHierarchy(t.object)) continue;
    const pad = t.kind === 'bench' ? 0.55 : 0.35;
    tmpBox.copy(t.box).expandByScalar(pad);
    if (raycaster.ray.intersectBox(tmpBox, boxHitPt)) {
      const dSq = camPos.distanceToSquared(boxHitPt);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTarget = t;
      }
    }
  }

  return bestTarget;
}

function raycastPlayerCharacter(clientX, clientY) {
  if (!playerState.root || !townContext.camera) return false;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  return raycaster.intersectObject(playerState.root, true).length > 0;
}

export function travelToTarget(target) {
  if (!playerState.root || !target) return;

  if (playerState.isSitting) {
    if (playerState.seatedBench?.id === target.id) {
      showBenchFocusCard(target);
      return;
    }
    standUpFromBench();
  }

  hideEnterBuildingPill();
  hideBenchFocusCard();

  const route = computeWaypointRoute(playerState.root.position, target.entryPos, target);
  playerState.activeTravelTarget = target;
  playerState.pathQueue = route;
  playerState.stallTimer = 0;

  // Enable gentle cozy auto zoom-in during travel (immediately yields if user manually zooms/orbits!)
  playerState.userCameraOverride = false;
  playerState.cameraCenterAnim = null;
  playerState.autoZoomActive = true;
  playerState.autoZoomDesiredDist = AUTO_ZOOM_TRAVEL_DISTANCE;

  spawnTargetRing(target.entryPos, target.kind === 'bench');
  updatePathPreviewVisual();
}

function onCanvasPointerMove(e) {
  if (isInteriorActive() || isBuildModeOn() || isFocusModeOn()) {
    if (playerState.hoveredTarget) setHoveredTarget(null);
    return;
  }
  if (playerState.activePointers.size > 0) {
    if (playerState.hoveredTarget) setHoveredTarget(null);
    return;
  }

  const now = performance.now();
  if (now - playerState.lastHoverCheckTs < 24) return;
  playerState.lastHoverCheckTs = now;

  const hit = raycastInteractiveTarget(e.clientX, e.clientY);
  if (hit !== playerState.hoveredTarget) {
    setHoveredTarget(hit);
  }
}

function onCanvasPointerLeave() {
  if (playerState.hoveredTarget) setHoveredTarget(null);
}

function onCanvasPointerDown(e) {
  if (isInteriorActive()) return;
  playerState.activePointers.add(e.pointerId);
  if (playerState.activePointers.size > 1) {
    playerState.pointerWasMultiTouch = true;
    playerState.userCameraOverride = true;
    return;
  }
  if (e.button !== 0) return;

  playerState.pointerWasMultiTouch = false;
  playerState.pointerDownId = e.pointerId;
  playerState.pointerDownPos = { x: e.clientX, y: e.clientY };
}

function onCanvasPointerUp(e) {
  playerState.activePointers.delete(e.pointerId);
  if (playerState.pointerDownId !== e.pointerId || !playerState.pointerDownPos) return;
  const downPos = playerState.pointerDownPos;
  playerState.pointerDownId = null;
  playerState.pointerDownPos = null;

  if (playerState.pointerWasMultiTouch) return;
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > DRAG_THRESHOLD_PX) return;
  if (isInteriorActive() || isBuildModeOn() || isFocusModeOn()) return;

  // 1. Double-tap character -> center camera + wave emote
  if (raycastPlayerCharacter(e.clientX, e.clientY)) {
    const now = performance.now();
    if (now - playerState.lastPlayerTapTime <= DOUBLE_TAP_MS) {
      playerState.userCameraOverride = false;
      centerCameraOnPlayer(true);
      triggerWaveEmote();
      playerState.lastPlayerTapTime = 0;
    } else {
      playerState.lastPlayerTapTime = now;
    }
    return;
  }

  // 2. Click on an interactive Building or Bench -> Travel there!
  const target = raycastInteractiveTarget(e.clientX, e.clientY);
  if (target) {
    travelToTarget(target);
    return;
  }

  // 3. Clicking empty ground/water does NOT walk (dismisses open prompt cleanly)
  hideEnterBuildingPill();
}

function onCanvasPointerCancel(e) {
  playerState.activePointers.delete(e.pointerId);
  if (playerState.pointerDownId === e.pointerId) {
    playerState.pointerDownId = null;
    playerState.pointerDownPos = null;
  }
}

/* =========================================================
   Avatar Customizer Drawer UI
   ========================================================= */

function setAvatarDrawerOpen(open) {
  const next = Boolean(open);
  playerState.drawerOpen = next;
  if (playerState.ui.drawer) playerState.ui.drawer.hidden = !next;
  if (playerState.ui.btnAvatar) {
    playerState.ui.btnAvatar.classList.toggle('is-active', next);
    playerState.ui.btnAvatar.setAttribute('aria-pressed', String(next));
  }
  if (next) {
    window.SunrailEditor?.setBuildMode?.(false);
    syncCustomizerUI();
  }
}

function getFilteredCharacterEntries() {
  const cat = playerState.filterCategory;
  const q = playerState.searchQuery;
  return playerState.catalog.filter((entry) => {
    if (cat !== 'All' && entry.category !== cat) return false;
    if (!q) return true;
    return entry.name.toLowerCase().includes(q) || entry.category.toLowerCase().includes(q);
  });
}

function renderColorSwatchRow(container, slotKey) {
  if (!container) return;
  container.innerHTML = '';
  const activeHex = playerState.avatarConfig.colors?.[slotKey] ?? null;

  for (const sw of COLOR_SWATCHES[slotKey]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSelected = activeHex === sw.hex;
    btn.className = `avatar-swatch${isSelected ? ' is-selected' : ''}${sw.hex === null ? ' is-reset' : ''}`;
    btn.title = sw.label;
    btn.setAttribute('aria-label', `${slotKey} color: ${sw.label}`);
    if (sw.hex) btn.style.background = sw.hex;
    else btn.textContent = '↺';

    btn.addEventListener('click', () => {
      playerState.avatarConfig.colors[slotKey] = sw.hex;
      saveAvatarConfig();
      applyAvatarColorsToModel();
      renderColorSwatchRow(container, slotKey);
    });
    container.appendChild(btn);
  }
}

function renderAccessoryTogglesUI() {
  const wrap = playerState.ui.accessoryList;
  if (!wrap) return;
  wrap.innerHTML = '';

  if (playerState.accessories.length === 0) {
    const note = document.createElement('span');
    note.className = 'avatar-empty-note';
    note.textContent = 'No built-in toggles on this model — try a Hat / Hair attachment above!';
    wrap.appendChild(note);
    return;
  }

  const hiddenSet = new Set(playerState.avatarConfig.hiddenAccessories || []);
  for (const acc of playerState.accessories) {
    const isVisible = !hiddenSet.has(acc.key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `avatar-acc-pill${isVisible ? ' is-on' : ''}`;
    btn.textContent = `${isVisible ? '✓ ' : ''}${acc.label}`;
    btn.addEventListener('click', () => {
      const list = new Set(playerState.avatarConfig.hiddenAccessories || []);
      if (list.has(acc.key)) list.delete(acc.key);
      else list.add(acc.key);
      playerState.avatarConfig.hiddenAccessories = Array.from(list);
      saveAvatarConfig();
      applyAvatarAccessoriesToModel();
      renderAccessoryTogglesUI();
    });
    wrap.appendChild(btn);
  }
}

function syncCustomizerUI() {
  const {
    catPills, modelSelect, modelList, headgearSelect,
    swatchesSkin, swatchesEye, swatchesMouth, swatchesTop, swatchesHair, swatchesAccent
  } = playerState.ui;

  const activeBodyPath = playerState.avatarConfig.modelPath || '';
  const activeHeadgearPath = playerState.avatarConfig.headgearPath || 'none';

  if (catPills) {
    catPills.innerHTML = '';
    ['All', 'People', 'Animals', 'Hats/Hair'].forEach((cat) => {
      const count = cat === 'All'
        ? playerState.catalog.length
        : playerState.catalog.filter((c) => c.category === cat).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `avatar-model-pill${playerState.filterCategory === cat ? ' is-active' : ''}`;
      btn.textContent = `${cat} (${count})`;
      btn.addEventListener('click', () => {
        playerState.filterCategory = cat;
        syncCustomizerUI();
      });
      catPills.appendChild(btn);
    });
  }

  if (modelSelect) {
    modelSelect.innerHTML = '';
    const fullChars = playerState.catalog.filter((c) => c.category !== 'Hats/Hair');
    fullChars.forEach((entry) => {
      const opt = document.createElement('option');
      opt.value = entry.path;
      opt.textContent = `${entry.name} (${entry.category})`;
      modelSelect.appendChild(opt);
    });
    if (fullChars.some((c) => c.path === activeBodyPath)) {
      modelSelect.value = activeBodyPath;
    }
  }

  if (modelList) {
    modelList.innerHTML = '';
    const filtered = getFilteredCharacterEntries();
    if (filtered.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'avatar-empty-note';
      empty.textContent = 'No models match your search.';
      modelList.appendChild(empty);
    } else {
      const frag = document.createDocumentFragment();
      filtered.forEach((entry) => {
        const isHeadgear = entry.category === 'Hats/Hair';
        const isActive = isHeadgear ? (entry.path === activeHeadgearPath) : (entry.path === activeBodyPath);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `avatar-list-item${isActive ? ' is-active' : ''}`;
        btn.innerHTML = `<span class="avatar-item-name"></span><span class="avatar-item-tag"></span>`;
        btn.querySelector('.avatar-item-name').textContent = entry.name;
        btn.querySelector('.avatar-item-tag').textContent = entry.category;
        btn.addEventListener('click', () => {
          if (isHeadgear) equipHeadgear(entry.path === activeHeadgearPath ? null : entry.path);
          else equipCharacter(entry.path);
        });
        frag.appendChild(btn);
      });
      modelList.appendChild(frag);
    }
  }

  if (headgearSelect) {
    headgearSelect.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = 'none';
    noneOpt.textContent = 'None';
    headgearSelect.appendChild(noneOpt);

    playerState.headgearCatalog.forEach((entry) => {
      const opt = document.createElement('option');
      opt.value = entry.path;
      opt.textContent = entry.name;
      headgearSelect.appendChild(opt);
    });
    headgearSelect.value = playerState.headgearCatalog.some((h) => h.path === activeHeadgearPath)
      ? activeHeadgearPath
      : 'none';
  }

  renderColorSwatchRow(swatchesSkin, 'skin');
  renderColorSwatchRow(swatchesEye, 'eye');
  renderColorSwatchRow(swatchesMouth, 'mouth');
  renderColorSwatchRow(swatchesTop, 'top');
  renderColorSwatchRow(swatchesHair, 'hair');
  renderColorSwatchRow(swatchesAccent, 'accent');
  renderAccessoryTogglesUI();
}

function showQuickToast(message) {
  const toast = document.getElementById('session-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => { toast.hidden = true; }, 280);
  }, 3000);
}

function bindPlayerUI() {
  playerState.ui = {
    btnFollow: document.getElementById('btn-follow-player'),
    btnAvatar: document.getElementById('btn-avatar-customizer'),
    drawer: document.getElementById('avatar-drawer'),
    btnDrawerClose: document.getElementById('btn-avatar-close'),
    searchInput: document.getElementById('avatar-search'),
    catPills: document.getElementById('avatar-cat-pills'),
    modelSelect: document.getElementById('avatar-model-select'),
    modelList: document.getElementById('avatar-model-list'),
    headgearSelect: document.getElementById('avatar-headgear-select'),
    swatchesSkin: document.getElementById('avatar-swatches-skin'),
    swatchesEye: document.getElementById('avatar-swatches-eye'),
    swatchesMouth: document.getElementById('avatar-swatches-mouth'),
    swatchesTop: document.getElementById('avatar-swatches-top'),
    swatchesHair: document.getElementById('avatar-swatches-hair'),
    swatchesAccent: document.getElementById('avatar-swatches-accent'),
    accessoryList: document.getElementById('avatar-accessories-list'),
    btnResetAvatar: document.getElementById('btn-avatar-reset'),
    btnCenterAvatar: document.getElementById('btn-avatar-center'),
    enterPill: document.getElementById('enter-building-pill'),
    enterBtn: document.getElementById('btn-enter-building'),
    enterLabel: document.getElementById('enter-building-label'),
    enterClose: document.getElementById('btn-enter-close'),
    benchFocusCard: document.getElementById('bench-focus-card'),
    benchFocusTitle: document.getElementById('bench-focus-title'),
    benchStartFocusBtn: document.getElementById('btn-bench-start-focus'),
    benchStandUpBtn: document.getElementById('btn-bench-stand-up'),
    hoverTag: document.getElementById('hover-landmark-tag'),
    hoverTagTitle: document.getElementById('hover-landmark-title'),
    hoverTagSub: document.getElementById('hover-landmark-sub')
  };

  playerState.ui.btnFollow?.addEventListener('click', () => setFollowCamera(!playerState.followCamera));
  playerState.ui.btnAvatar?.addEventListener('click', () => setAvatarDrawerOpen(!playerState.drawerOpen));
  playerState.ui.btnDrawerClose?.addEventListener('click', () => setAvatarDrawerOpen(false));

  playerState.ui.searchInput?.addEventListener('input', (e) => {
    playerState.searchQuery = e.target.value.trim().toLowerCase();
    syncCustomizerUI();
  });

  playerState.ui.modelSelect?.addEventListener('change', (e) => equipCharacter(e.target.value));
  playerState.ui.headgearSelect?.addEventListener('change', (e) => {
    equipHeadgear(e.target.value === 'none' ? null : e.target.value);
  });

  playerState.ui.btnResetAvatar?.addEventListener('click', () => {
    playerState.avatarConfig.colors = { skin: DEFAULT_SKIN_HEX, eye: DEFAULT_EYE_HEX, mouth: DEFAULT_MOUTH_HEX, top: null, hair: null, accent: null };
    playerState.avatarConfig.hiddenAccessories = [];
    equipHeadgear(null);
    saveAvatarConfig();
    applyAvatarColorsToModel();
    applyAvatarAccessoriesToModel();
    syncCustomizerUI();
  });

  playerState.ui.btnCenterAvatar?.addEventListener('click', () => {
    playerState.userCameraOverride = false;
    centerCameraOnPlayer(true);
    triggerWaveEmote();
  });

  playerState.ui.enterClose?.addEventListener('click', () => hideEnterBuildingPill());
  playerState.ui.enterBtn?.addEventListener('click', () => {
    const info = playerState.activeDoorPrompt;
    if (!info || !isEnterableInteriorId(info.interiorId)) return;
    hideEnterBuildingPill();
    setHoveredTarget(null);
    enterInterior(info);
  });

  // Bench Focus Card: preset pills + Start Focus + Stand Up
  playerState.ui.benchFocusCard?.querySelectorAll('.bench-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (getTimerSnapshot().status === 'idle') {
        selectPreset(btn.dataset.preset);
      }
      playerState.ui.benchFocusCard.querySelectorAll('.bench-preset-btn').forEach((b) => {
        b.classList.toggle('is-selected', b.dataset.preset === btn.dataset.preset);
      });
    });
  });

  playerState.ui.benchStartFocusBtn?.addEventListener('click', () => {
    hideBenchFocusCard();
    startTimer();
  });

  playerState.ui.benchStandUpBtn?.addEventListener('click', () => {
    standUpFromBench();
  });

  on('timer:start', () => {
    setAvatarDrawerOpen(false);
    hideEnterBuildingPill();
    hideBenchFocusCard();
    setHoveredTarget(null);
    playerState.pathQueue = [];
    clearPathPreview();
  });

  on('timer:complete', () => {
    if (playerState.isSitting && playerState.seatedBench) {
      showBenchFocusCard(playerState.seatedBench);
    }
  });

  const buildBtn = document.getElementById('btn-build-mode');
  buildBtn?.addEventListener('click', () => {
    window.setTimeout(() => {
      if (isBuildModeOn()) {
        setAvatarDrawerOpen(false);
        hideEnterBuildingPill();
        hideBenchFocusCard();
        setHoveredTarget(null);
        playerState.pathQueue = [];
        clearPathPreview();
      } else {
        buildNavGraph();
        rebuildInteractiveTargets();
      }
    }, 0);
  });

  // Keep interactive landmarks, benches & waypoint heights synced whenever Build Mode edits layout
  window.addEventListener('sunrail:layout-changed', () => {
    buildNavGraph();
    rebuildInteractiveTargets();
  });
}

/* =========================================================
   Per-Frame Waypoint Movement, Hover Pulse, Sitting & Auto Zoom-In
   ========================================================= */

function shortestAngleDelta(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updatePlayer(delta, elapsed) {
  if (!playerState.initialized || !playerState.root || isInteriorActive()) return;

  const dt = Math.min(delta, 0.05);
  const root = playerState.root;
  const prevX = root.position.x;
  const prevY = root.position.y;
  const prevZ = root.position.z;

  updateTargetRings(dt);

  // Animate glowing hover highlight & keep floating name tag aligned as camera orbits
  if (playerState.hoverHighlightGroup?.visible) {
    const pulse = 0.8 + Math.sin(elapsed * 4.5) * 0.16;
    const { sqBorderMat, sqFillMat, ringEdgeMat, ringFillMat } = playerState.hoverHighlightGroup.userData;
    sqBorderMat.opacity = pulse;
    sqFillMat.opacity = 0.16 + Math.sin(elapsed * 4.5) * 0.06;
    ringEdgeMat.opacity = pulse;
    ringFillMat.opacity = 0.18 + Math.sin(elapsed * 4.5) * 0.06;
    updateHoverTagScreenPosition();
  }

  // 1. Clean, Non-Blocking Waypoint Traversal (Never Gets Stuck!)
  let isMoving = false;
  if (playerState.pathQueue.length > 0 && !isBuildModeOn()) {
    const wp = playerState.pathQueue[0];
    const dx = wp.x - root.position.x;
    const dz = wp.z - root.position.z;
    const distXZ = Math.hypot(dx, dz);

    const isLast = playerState.pathQueue.length === 1;
    const arriveDist = isLast ? 0.28 : 0.65;

    if (distXZ <= arriveDist) {
      playerState.pathQueue.shift();
      if (playerState.pathQueue.length === 0) {
        clearPathPreview();
        playerState.autoZoomActive = false;
        const dest = playerState.activeTravelTarget;
        playerState.activeTravelTarget = null;

        if (dest) {
          if (dest.kind === 'bench') {
            sitOnBench(dest);
          } else {
            root.rotation.y = Math.atan2(dest.facePos.x - root.position.x, dest.facePos.z - root.position.z);
            triggerWaveEmote();
            showEnterBuildingPill(dest);
          }
        }
      } else {
        updatePathPreviewVisual();
      }
    } else {
      // Pure Fixed Waypoint Spine traversal: zero obstacle-sliding jitter, never gets stuck on bridge rails or stairs!
      const step = Math.min(distXZ, WALK_SPEED * dt);
      const nextX = root.position.x + (dx / distXZ) * step;
      const nextZ = root.position.z + (dz / distXZ) * step;

      root.position.x = nextX;
      root.position.z = nextZ;

      const ratio = step / Math.max(distXZ, 0.001);
      const fallbackY = THREE.MathUtils.lerp(root.position.y, wp.y, ratio);
      const groundY = sampleGroundHeight(nextX, nextZ, Math.max(root.position.y, wp.y) + 4.5);
      const targetY = (groundY !== null && Math.abs(groundY - fallbackY) < 2.4) ? groundY : fallbackY;
      root.position.y = THREE.MathUtils.lerp(root.position.y, targetY, Math.min(1, dt * 18));

      const targetAngle = Math.atan2(nextX - prevX, nextZ - prevZ);
      root.rotation.y += shortestAngleDelta(root.rotation.y, targetAngle) * Math.min(1, dt * 14);
      isMoving = true;
    }
  }

  // 2. Animations (Walk / Sit / Wave / Idle + Procedural Walk-Bob & Cozy Sit Posture)
  if (playerState.waveTimer > 0) {
    playerState.waveTimer = Math.max(0, playerState.waveTimer - dt);
  }

  if (isMoving) {
    playerState.waveTimer = 0;
    transitionAnim('walk');
  } else if (playerState.isSitting) {
    transitionAnim('sit');
  } else if (playerState.waveTimer <= 0) {
    transitionAnim('idle');
  }

  if (playerState.mixer) {
    playerState.mixer.update(dt);
  }

  if (playerState.visualPivot) {
    if (isMoving && !playerState.hasSkeletalWalk) {
      playerState.walkPhase += dt * 12.0;
      playerState.visualPivot.position.y = Math.abs(Math.sin(playerState.walkPhase)) * 0.14;
      playerState.visualPivot.rotation.z = Math.sin(playerState.walkPhase) * 0.055;
      playerState.visualPivot.rotation.x = THREE.MathUtils.lerp(playerState.visualPivot.rotation.x, 0, Math.min(1, dt * 12));
    } else if (playerState.isSitting) {
      const targetSitOffsetY = playerState.hasSkeletalSit ? -0.06 : -0.18;
      const targetSitLeanX = playerState.hasSkeletalSit ? 0 : -0.04;
      playerState.visualPivot.position.y = THREE.MathUtils.lerp(playerState.visualPivot.position.y, targetSitOffsetY, Math.min(1, dt * 10));
      playerState.visualPivot.rotation.x = THREE.MathUtils.lerp(playerState.visualPivot.rotation.x, targetSitLeanX, Math.min(1, dt * 10));
      playerState.visualPivot.rotation.z = THREE.MathUtils.lerp(playerState.visualPivot.rotation.z, 0, Math.min(1, dt * 10));
    } else {
      playerState.visualPivot.position.y = THREE.MathUtils.lerp(playerState.visualPivot.position.y, 0, Math.min(1, dt * 12));
      playerState.visualPivot.rotation.x = THREE.MathUtils.lerp(playerState.visualPivot.rotation.x, 0, Math.min(1, dt * 12));
      playerState.visualPivot.rotation.z = THREE.MathUtils.lerp(playerState.visualPivot.rotation.z, 0, Math.min(1, dt * 12));
      if (!playerState.mixer) {
        const breath = 1 + Math.sin(elapsed * 2.4) * 0.014;
        playerState.visualPivot.scale.set(1, breath, 1);
      }
    }
  }

  // 3. Smart Camera: Auto Zoom-In While Moving (User Always Overrides Instantly!)
  const controls = townContext.controls;
  const camera = townContext.camera;

  if (playerState.cameraCenterAnim && controls && camera) {
    const anim = playerState.cameraCenterAnim;
    anim.elapsed += dt;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = t * t * (3 - 2 * t);
    controls.target.lerpVectors(anim.startTarget, anim.endTarget, ease);
    camera.position.lerpVectors(anim.startCam, anim.endCam, ease);
    if (t >= 1) playerState.cameraCenterAnim = null;
  } else if (
    (playerState.autoZoomActive || (isMoving && !playerState.userCameraOverride)) &&
    !playerState.userCameraOverride &&
    controls &&
    camera
  ) {
    // Gently steer focus toward the walking/seated character and ease zoom closer without locking controls
    const desiredTarget = tmpVecA.set(root.position.x, root.position.y + 1.25, root.position.z);
    const offset = tmpVecB.copy(camera.position).sub(controls.target);
    const currentDist = offset.length();
    const desiredDist = Math.min(currentDist, playerState.autoZoomDesiredDist);

    const smoothK = Math.min(1, dt * 2.8);
    controls.target.lerp(desiredTarget, smoothK);

    const nextDist = THREE.MathUtils.lerp(currentDist, desiredDist, Math.min(1, dt * 2.4));
    if (currentDist > 0.001) {
      offset.multiplyScalar(nextDist / currentDist);
    }
    camera.position.copy(controls.target).add(offset);

    if (!isMoving && Math.abs(currentDist - desiredDist) < 0.25 && controls.target.distanceTo(desiredTarget) < 0.25) {
      playerState.autoZoomActive = false;
    }
  } else if (playerState.followCamera && controls && camera) {
    const moveDx = root.position.x - prevX;
    const moveDy = root.position.y - prevY;
    const moveDz = root.position.z - prevZ;
    if (Math.abs(moveDx) + Math.abs(moveDy) + Math.abs(moveDz) > 0.0001) {
      controls.target.x += moveDx;
      controls.target.y += moveDy;
      controls.target.z += moveDz;
      camera.position.x += moveDx;
      camera.position.y += moveDy;
      camera.position.z += moveDz;
    }
  }
}

/* =========================================================
   Initialization
   ========================================================= */

export async function initPlayer() {
  if (playerState.initialized) return playerState;
  if (!townContext.initialized || !townContext.scene || !townContext.renderer) {
    console.error('[Sunrail Player] initTown() must run before initPlayer().');
    return null;
  }

  const root = new THREE.Group();
  root.name = 'sunrail-player-root';

  const groundY = sampleGroundHeight(SPAWN_POS.x, SPAWN_POS.z, 18);
  const spawnY = groundY !== null ? groundY : SPAWN_POS.y;
  root.position.set(SPAWN_POS.x, spawnY, SPAWN_POS.z);

  const visualPivot = new THREE.Group();
  visualPivot.name = 'sunrail-player-visual';
  root.add(visualPivot);
  townContext.scene.add(root);

  playerState.root = root;
  playerState.visualPivot = visualPivot;

  bindPlayerUI();
  await fetchCharacterCatalog();

  const fullChars = playerState.catalog.filter((c) => c.category !== 'Hats/Hair');
  const savedPath = playerState.avatarConfig.modelPath;
  const isValidSaved = savedPath && fullChars.some((c) => c.path === savedPath);
  const preferredDefault =
    fullChars.find((c) => /casual[\s_-]*male/i.test(c.path))?.path ||
    fullChars[0]?.path ||
    '__fallback__';

  const initialPath = isValidSaved ? savedPath : preferredDefault;
  playerState.avatarConfig.modelPath = initialPath;

  await equipCharacter(initialPath, { save: false });

  // Build waypoint graph & discover all clickable buildings & benches
  buildNavGraph();
  rebuildInteractiveTargets();

  const domEl = townContext.renderer.domElement;
  domEl.addEventListener('pointermove', onCanvasPointerMove);
  domEl.addEventListener('pointerleave', onCanvasPointerLeave);
  domEl.addEventListener('pointerdown', onCanvasPointerDown);
  domEl.addEventListener('pointerup', onCanvasPointerUp);
  domEl.addEventListener('pointercancel', onCanvasPointerCancel);

  // User Always Overrides Camera: any manual zoom wheel or OrbitControls drag yields immediately
  domEl.addEventListener('wheel', () => {
    playerState.userCameraOverride = true;
    playerState.autoZoomActive = false;
    playerState.cameraCenterAnim = null;
  }, { passive: true });

  townContext.controls?.addEventListener('start', () => {
    playerState.userCameraOverride = true;
    playerState.autoZoomActive = false;
    playerState.cameraCenterAnim = null;
  });

  playerState.initialized = true;

  window.SunrailPlayer = {
    playerState,
    WAYPOINT_NODES,
    WAYPOINT_EDGES,
    equipCharacter,
    equipHeadgear,
    travelToTarget,
    standUpFromBench,
    rebuildInteractiveTargets,
    centerCameraOnPlayer,
    setFollowCamera,
    setAvatarDrawerOpen,
    triggerWaveEmote
  };

  console.info(`[Sunrail Player] Landmark & Bench Travel ready — click any building or bench to walk & focus!`);
  return playerState;
}
