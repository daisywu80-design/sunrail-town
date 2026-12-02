/**
 * Sunrail Town — AoE2-Style A* Pathfinding, Smooth Hill/Stair Climbing,
 * Walkable Village Market & Train Station, 52-Model Character Picker & Hat/Hair Attachment
 * Chapter 2, Step 5A Upgrade
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { townContext, getBuiltinEditables } from './town.js';
import { on } from './state.js';

const CHARACTER_CATALOG_URL = './data/character_catalog.json';
const AVATAR_SAVE_KEY = 'sunrail_player_avatar';
const TARGET_CHAR_HEIGHT = 1.75;
const WALK_SPEED = 7.0;
const PLAYER_RADIUS = 0.48;
const MAX_CLIMB_PER_STEP = 1.25;
const MAX_GRID_DELTA_Y = 2.2;
const CONNECTOR_MAX_DELTA_Y = 3.6;
const GROUND_RAY_ORIGIN_OFFSET = 3.5;
const WAYPOINT_ARRIVAL_RADIUS = 0.65;
const FINAL_ARRIVAL_RADIUS = 0.35;
const MIN_WATER_Y = -0.15;
const DEFAULT_SKIN_HEX = '#f2c29b';
const DRAG_THRESHOLD_PX = 7;
const DOUBLE_TAP_MS = 320;
const SPAWN_POS = Object.freeze({ x: 0, y: 0.1, z: 4 });

// 1.0-unit resolution A* navigation grid covering the 96 x 84 island
const GRID_MIN_X = -48;
const GRID_MIN_Z = -42;
const GRID_COLS = 96;
const GRID_ROWS = 84;
const GRID_CELL_SIZE = 1.0;

// Major enterable buildings (ready for Step 5B pocket room interiors)
const ENTERABLE_BUILDINGS = Object.freeze([
  { pattern: /(^|\/)house\.gltf$/i, label: 'Cozy Home', interiorId: 'home' },
  { pattern: /(^|\/)house\s*1\.glb$/i, label: 'Plaza Townhouse', interiorId: 'house_1' },
  { pattern: /(^|\/)house\s*2\.glb$/i, label: 'Village Cottage', interiorId: 'house_2' },
  { pattern: /(^|\/)cafe\.glb$/i, label: 'Town Cafe', interiorId: 'cafe' },
  { pattern: /(^|\/)library\.glb$/i, label: 'Sunrail Library', interiorId: 'library' },
  { pattern: /(^|\/)train\s*station\.glb$/i, label: 'Sunrail Station', interiorId: 'train_station' }
]);

// Curated cozy Miyazaki swatch palettes (null = keep original model colors/textures)
const COLOR_SWATCHES = Object.freeze({
  skin: [
    { label: 'Porcelain', hex: '#fde0c8' },
    { label: 'Warm Peach', hex: '#f2c29b' },
    { label: 'Golden Tan', hex: '#d99b66' },
    { label: 'Olive', hex: '#b87d4b' },
    { label: 'Deep Brown', hex: '#6e4228' },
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
const ANIMAL_FILE_REGEX = /(^|[\s/_-])(pug|cow|dog|cat|sheep|pig|chicken|horse|wolf|fox|bear|deer|duck|bird|bunny|rabbit|frog|bull|alpaca|donkey|goat|llama|stag|husky|shiba|fox|panda|lion|tiger|elephant|monkey|penguin|owl|turtle)([\s/_.-]|$)/i;
const WALKABLE_BUILDING_REGEX = /(village[\s_-]*market|train[\s_-]*station)/i;
const WALKABLE_DECK_REGEX = /(bridge|harbor|pier|boardwalk|dock|ramp|step|stair|jetty|plank|quay|apron|market|station|platform)/i;
const CONNECTOR_SURFACE_REGEX = /(stair|stairs|step|steps|stepping|landing|bridge|ramp|pier|boardwalk|dock|jetty|plank|train[\s_-]*station|platform)/i;

const ACCESSORY_REGEX = /(hat|cap|helmet|beanie|beret|crown|glasses|shades|goggle|backpack|bag|pack|satchel|cape|cloak|scarf|prop|tool|umbrella|wing|bow)/i;
const SKIN_EXCLUDE_REGEX = /(eye|pupil|iris|sclera|mouth|teeth|tongue|lash|brow|glasses|hair|hat|cap|helmet|hood|shirt|jacket|coat|pant|shoe|boot|glove|armor|armour|metal|belt|bag|pack)/i;
const SLOT_REGEX = Object.freeze({
  skin: /(skin|flesh|face|hand|hands|neck|ear|ears|head|peach|beige|tan)/i,
  hair: /(hair|hat|cap|helmet|beanie|beret|headgear|hood|ponytail|bangs|eyebrow|head_acc)/i,
  top: /(shirt|top|torso|jacket|coat|dress|vest|sweater|apron|outfit|cloth|tunic|hoodie|suit|robe|chest|upper)/i,
  accent: /(pant|leg|trouser|short|skirt|shoe|boot|foot|feet|belt|scarf|tie|glove|sleeve|trim|accent|bag|pack|cape|lower)/i
});

// Dedicated LoadingManager so missing external character textures log cleanly without crashing
const loggedMissingCharTex = new Set();
const charLoadingManager = new THREE.LoadingManager();
charLoadingManager.onError = (url) => {
  if (loggedMissingCharTex.has(url)) return;
  loggedMissingCharTex.add(url);
  console.warn(`[Sunrail Player] Missing external character resource (continuing safely): ${url}`);
};

const charLoader = new GLTFLoader(charLoadingManager);
const charTemplateCache = new Map();

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const downDir = new THREE.Vector3(0, -1, 0);
const tmpVecA = new THREE.Vector3();
const tmpVecB = new THREE.Vector3();
const tmpNorm = new THREE.Vector3();
const tmpMat3 = new THREE.Matrix3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();

const playerState = {
  initialized: false,
  catalog: [], // [{ name, path, category: 'People' | 'Animals' | 'Hats/Hair' }]
  headgearCatalog: [],
  filterCategory: 'All', // 'All' | 'People' | 'Animals' | 'Hats/Hair'
  searchQuery: '',
  avatarConfig: loadSavedAvatarConfig(),

  root: null,
  visualPivot: null,
  activeModel: null,
  headAnchor: null,
  attachedHeadgear: null,
  headgearMaterials: [],
  mixer: null,
  actions: { idle: null, walk: null, wave: null },
  currentAnim: 'idle',
  waveTimer: 0,
  walkPhase: 0,
  hasSkeletalWalk: false,
  slotMaterials: { skin: [], top: [], hair: [], accent: [] },
  accessories: [],

  // A* Pathfinding Grid & Active Route
  navGrid: {
    built: false,
    cellY: new Float32Array(GRID_COLS * GRID_ROWS),
    cellWalkable: new Uint8Array(GRID_COLS * GRID_ROWS),
    cellIsConnector: new Uint8Array(GRID_COLS * GRID_ROWS),
    rebuildTimeout: null
  },
  pathQueue: [], // Array<THREE.Vector3>
  stuckTimer: 0,
  pathLine: null,
  pathDots: null,
  pendingBuilding: null,
  activeDoorPrompt: null,
  targetRings: [],
  colliders: [],

  // Camera follow & focus
  followCamera: false,
  cameraCenterAnim: null,
  lastPlayerTapTime: 0,

  // Pointer tracking
  activePointers: new Set(),
  pointerDownPos: null,
  pointerDownId: null,
  pointerWasMultiTouch: false,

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
    colors: { skin: DEFAULT_SKIN_HEX, top: null, hair: null, accent: null },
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
    return {
      modelPath: typeof parsed.modelPath === 'string' ? parsed.modelPath : null,
      headgearPath: typeof parsed.headgearPath === 'string' ? parsed.headgearPath : null,
      colors: {
        skin: hasSkinKey
          ? (typeof parsed.colors.skin === 'string' ? parsed.colors.skin : null)
          : DEFAULT_SKIN_HEX,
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
   Name Sanitizer (Fixes PowerShell Case-Insensitive Spacing)
   & Character Catalog Classifier (People / Animals / Hats/Hair)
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

/**
 * Sanitizes broken PowerShell-spaced names like "B as eC ha ra ct er" -> "Base Character"
 * by detecting fragmented short tokens and re-deriving cleanly from the filename with
 * a strict case-sensitive CamelCase splitter.
 */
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
        if (typeof item === 'string') {
          pushEntry(item, null);
        } else if (item && typeof item === 'object') {
          const p = item.path || item.modelPath || item.file || item.url || item.src;
          if (p) {
            pushEntry(p, item.name || item.label || item.id);
          } else {
            walk(item);
          }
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
   Stylized Low-Poly Fallback Avatar & GLTF Loader
   ========================================================= */

function createFallbackAvatar() {
  const group = new THREE.Group();
  group.name = 'fallback-sunrail-traveler';

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf6d3b5, roughness: 0.78, flatShading: true });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xd46b48, roughness: 0.82, flatShading: true });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x3d5875, roughness: 0.85, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x4f3526, roughness: 0.85, flatShading: true });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xe3c378, roughness: 0.82, flatShading: true });
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x7b563c, roughness: 0.88, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 0.3, metalness: 0.3 });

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

  const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.08), glassMat);
  glasses.name = 'Accessory_Glasses';
  glasses.position.set(0, 1.41, 0.22);
  group.add(glasses);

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

  const promise = new Promise((resolve) => {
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
  });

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
    if (r > 0.02 || g > 0.02 || b > 0.02) {
      return false;
    }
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

      // Disable pitch-black / all-zero vertex colors that darken glTF characters
      if ('vertexColors' in m) {
        if (vertColorsAllBlack) {
          m.vertexColors = false;
        } else if (hasVertColors) {
          m.vertexColors = true;
        }
      }

      // Fix high-metalness glTF exports that render pitch-black without an HDR env map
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

    if (Array.isArray(child.material)) {
      child.material = child.material.map(cloneMat);
    } else if (child.material) {
      child.material = cloneMat(child.material);
    }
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
      const s = TARGET_CHAR_HEIGHT / rawSize.y;
      model.scale.multiplyScalar(s);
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
   Standalone Hat / Hair Attachment onto Character Head Bone
   ========================================================= */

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

  // Measure raw headgear bounds & normalize cleanly around its bottom-center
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

  // Target world width for hats/hair on a 1.75u stylized character (~0.52u wide)
  const isHair = /hair/i.test(chosen);
  const desiredWorldWidth = isHair ? 0.50 : 0.56;
  const maxHoriz = Math.max(gSize.x, gSize.z, 0.05);
  const worldScale = THREE.MathUtils.clamp(desiredWorldWidth / maxHoriz, 0.05, 12);

  const headBone = findCharacterHeadBone(playerState.activeModel);
  playerState.activeModel.updateMatrixWorld(true);
  const charBox = new THREE.Box3().setFromObject(playerState.activeModel);
  const charTopY = charBox.isEmpty() ? TARGET_CHAR_HEIGHT : charBox.max.y;

  if (headBone && headBone.isBone) {
    // Convert desired world scale into headBone's local coordinate space
    const boneWorldScale = new THREE.Vector3();
    headBone.getWorldScale(boneWorldScale);
    const invScale = 1 / Math.max(0.001, (boneWorldScale.x + boneWorldScale.y + boneWorldScale.z) / 3);
    gearHolder.scale.setScalar(worldScale * invScale);

    // Seat cleanly atop the head bone (converting top-of-head world point into bone local space)
    const headWorldPos = new THREE.Vector3();
    headBone.getWorldPosition(headWorldPos);
    const seatWorldY = isHair ? (charTopY - 0.30) : (charTopY - 0.14);
    const seatWorld = new THREE.Vector3(headWorldPos.x, seatWorldY, headWorldPos.z);
    const localSeat = headBone.worldToLocal(seatWorld);
    gearHolder.position.copy(localSeat);

    headBone.add(gearHolder);
  } else {
    // Unrigged fallback: attach directly to top of activeModel wrapper
    gearHolder.scale.setScalar(worldScale);
    gearHolder.position.set(0, isHair ? (charTopY - 0.32) : (charTopY - 0.15), 0);
    playerState.activeModel.add(gearHolder);
  }

  playerState.attachedHeadgear = gearHolder;
  playerState.headgearMaterials = gearMats;
  applyAvatarColorsToModel();
  syncCustomizerUI();
}

/* =========================================================
   Material Slot Classification, Coloring & Accessory Toggles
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

function isLikelyPeachOrSkinColor(mat) {
  if (!mat?.color || mat.map) return false;
  const r = mat.color.r;
  const g = mat.color.g;
  const b = mat.color.b;
  // Detect warm light/peach/tan human skin tones exported in glTF materials
  return r > 0.45 && g > 0.25 && b > 0.12 && r >= g && g >= b && (r - b) > 0.08 && (r - g) < 0.42;
}

function isNearBlackColor(hex) {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return r < 22 && g < 22 && b < 22;
}

function isCurrentCharacterAnimal() {
  const p = playerState.avatarConfig.modelPath || '';
  const entry = playerState.catalog.find((c) => c.path === p);
  return entry?.category === 'Animals';
}

function indexCharacterSlotsAndAccessories(wrapper) {
  const slots = { skin: new Set(), top: new Set(), hair: new Set(), accent: new Set() };
  const unassignedMeshes = [];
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
      if (!accMap.has(key)) {
        accMap.set(key, { key, label, nodes: [] });
      }
      const alreadyChild = accMap.get(key).nodes.some((n) => isDescendantOf(node, n));
      if (!alreadyChild) {
        accMap.get(key).nodes.push(node);
      }
    }

    if (!node.isMesh || !node.material) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    const meshContextName = `${node.name || ''} ${node.parent?.name || ''}`;
    const mb = new THREE.Box3().setFromObject(node);
    const midY = mb.isEmpty() ? fullMinY + fullH * 0.5 : (mb.min.y + mb.max.y) * 0.5;
    const relY = (midY - fullMinY) / fullH;

    // Classify EACH material independently (critical for multi-material glTF characters like Quaternius!)
    mats.forEach((m) => {
      if (!m?.color) return;
      const matName = String(m.name || '');
      const fullName = `${matName} ${meshContextName}`;

      // Keep eyes, pupils, teeth & mouth crisp and untinted
      if (/(eye|pupil|iris|sclera|mouth|teeth|tongue|eyelash|black_eye)/i.test(matName)) {
        return;
      }

      // 1. Hair / Hat slot
      if (SLOT_REGEX.hair.test(matName) || (!matName && SLOT_REGEX.hair.test(meshContextName))) {
        slots.hair.add(m);
        return;
      }

      // 2. Skin slot (Skin, Face, Head, Hands, Neck, or peach/skin tones on Body/Head meshes)
      const matMatchesSkin = SLOT_REGEX.skin.test(matName) && !SKIN_EXCLUDE_REGEX.test(matName);
      const meshMatchesSkin = SLOT_REGEX.skin.test(meshContextName) && !SKIN_EXCLUDE_REGEX.test(fullName);
      const bodyPeachSkin = !isAnimal && /(body|skin|head|face|hand|neck|char)/i.test(fullName) && isLikelyPeachOrSkinColor(m);
      const darkUntexturedSkin = !isAnimal && !m.map && isNearBlackColor(m.userData.baseColorHex) &&
        /(skin|face|head|hand|neck)/i.test(fullName) && !SKIN_EXCLUDE_REGEX.test(matName);

      if (matMatchesSkin || meshMatchesSkin || bodyPeachSkin || darkUntexturedSkin) {
        m.userData.isSkinMat = true;
        slots.skin.add(m);
        return;
      }

      // 3. Top / Outfit slot
      if (SLOT_REGEX.top.test(matName) || SLOT_REGEX.top.test(meshContextName)) {
        slots.top.add(m);
        return;
      }

      // 4. Accent / Pants slot
      if (SLOT_REGEX.accent.test(matName) || SLOT_REGEX.accent.test(meshContextName)) {
        slots.accent.add(m);
        return;
      }

      // Fallback bucket for generic material names
      unassignedMeshes.push({ relY, mat: m });
    });
  });

  for (const item of unassignedMeshes) {
    let targetSlot = 'top';
    if (!isAnimal && slots.skin.size === 0 && isLikelyPeachOrSkinColor(item.mat)) {
      targetSlot = 'skin';
    } else if (item.relY >= 0.72 && slots.hair.size === 0) {
      targetSlot = 'hair';
    } else if (item.relY <= 0.38 && slots.accent.size === 0) {
      targetSlot = 'accent';
    }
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
    top: Array.from(slots.top),
    hair: Array.from(slots.hair),
    accent: Array.from(slots.accent)
  };
  playerState.accessories = Array.from(accMap.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function applyAvatarColorsToModel() {
  const isAnimal = isCurrentCharacterAnimal();

  for (const slotKey of ['skin', 'top', 'hair', 'accent']) {
    const chosenHex = playerState.avatarConfig.colors?.[slotKey] ?? null;
    const mats = slotKey === 'hair'
      ? [...(playerState.slotMaterials.hair || []), ...(playerState.headgearMaterials || [])]
      : (playerState.slotMaterials[slotKey] || []);

    for (const mat of mats) {
      if (!mat?.color) continue;

      if (slotKey === 'skin') {
        if (isAnimal) {
          // Keep natural fur colors on animals unless they somehow had a pitch-black skin mat
          if (typeof mat.userData.baseColorHex === 'number') {
            mat.color.setHex(mat.userData.baseColorHex);
          }
        } else if (chosenHex) {
          mat.color.set(chosenHex);
        } else if (typeof mat.userData.baseColorHex === 'number' && !isNearBlackColor(mat.userData.baseColorHex)) {
          mat.color.setHex(mat.userData.baseColorHex);
        } else {
          // Guarantee warm natural peach skin instead of pitch black
          mat.color.set(DEFAULT_SKIN_HEX);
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
   Skeletal AnimationMixer Setup & Smooth Crossfading
   ========================================================= */

function setupCharacterAnimations(wrapper, clips) {
  if (playerState.mixer) {
    playerState.mixer.stopAllAction();
    playerState.mixer = null;
  }
  playerState.actions = { idle: null, walk: null, wave: null };
  playerState.hasSkeletalWalk = false;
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
  const waveClip = findClip([/\b(wave|interact|greet|hello)\b/i, /(wave|interact|cheer|yes|emote|jump)/i]);

  if (idleClip) {
    playerState.actions.idle = mixer.clipAction(idleClip);
    playerState.actions.idle.play();
  }
  if (walkClip && walkClip !== idleClip) {
    playerState.actions.walk = mixer.clipAction(walkClip);
    playerState.hasSkeletalWalk = true;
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
  const nextAction = playerState.actions[nextState];
  playerState.currentAnim = nextState;

  if (!playerState.mixer || !nextAction) return;
  if (prevAction && prevAction !== nextAction) {
    prevAction.fadeOut(0.2);
  }
  nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.2).play();
}

function triggerWaveEmote() {
  if (!playerState.actions.wave) return;
  playerState.waveTimer = 1.4;
  transitionAnim('wave');
}

/* =========================================================
   Swap Active Character Model (Hot-Swap + Re-Attach Headgear)
   ========================================================= */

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
  if (playerState.avatarConfig.modelPath && playerState.avatarConfig.modelPath !== chosen && save) {
    return;
  }

  const { wrapper, animations } = prepareCharacterInstance(loaded);
  playerState.activeModel = wrapper;
  playerState.visualPivot.add(wrapper);

  indexCharacterSlotsAndAccessories(wrapper);
  applyAvatarColorsToModel();
  applyAvatarAccessoriesToModel();
  setupCharacterAnimations(wrapper, animations);

  // Re-attach saved standalone hat/hair smoothly onto new character's head
  if (playerState.avatarConfig.headgearPath) {
    await equipHeadgear(playerState.avatarConfig.headgearPath, { save: false });
  } else {
    renderAccessoryTogglesUI();
    syncCustomizerUI();
  }
}

/* =========================================================
   Walkable Surface Raycasting (Ground + Village Market + Train Station)
   & Smart Sub-Mesh Obstacle Colliders
   ========================================================= */

function isObjectVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function getAllWalkableRaycastTargets() {
  const base = townContext.groundMeshes || [];
  const structs = townContext.walkableStructureMeshes || [];
  return structs.length > 0 ? [...base, ...structs] : base;
}

function getWorldHitNormalY(hit) {
  if (!hit?.face) return 1.0;
  tmpMat3.getNormalMatrix(hit.object.matrixWorld);
  tmpNorm.copy(hit.face.normal).applyMatrix3(tmpMat3).normalize();
  return tmpNorm.y;
}

function isWalkableStructureHit(hit) {
  return Boolean(hit.object?.userData?.isWalkableStructure);
}

/**
 * Samples walkable floor/deck height at (x, z) from `fromY` downward.
 * - Filters out roofs of Village Market / Train Station (only accepts upward-facing floor/platform surfaces
 *   near terrain elevation, never snapping onto canopies or rooftops).
 * - Blocks deep ocean water (y < -0.15) unless on a bridge/pier/boardwalk deck.
 */
function sampleTerrainAt(x, z, fromY = 26, { maxStructureHeightAboveBase = 2.0 } = {}) {
  const targets = getAllWalkableRaycastTargets();
  if (targets.length === 0) return null;

  raycaster.set(tmpVecA.set(x, fromY, z), downDir);
  const hits = raycaster.intersectObjects(targets, true);
  if (hits.length === 0) return null;

  // Find highest true terrain mesh hit first as a baseline reference (so roofs above buildings are ignored)
  let baseGroundHit = null;
  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    if (isWalkableStructureHit(h)) continue;
    const meshName = `${h.object.name || ''} ${h.object.parent?.name || ''}`;
    const isWalkableDeck = WALKABLE_DECK_REGEX.test(meshName);
    if (h.point.y < MIN_WATER_Y && !isWalkableDeck) continue;
    baseGroundHit = h;
    break;
  }

  // Check if a walkable structure deck/floor (Train Station platform or Village Market floor) sits cleanly at floor level
  let bestHit = baseGroundHit;
  const baseY = baseGroundHit ? baseGroundHit.point.y : -99;

  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    if (!isWalkableStructureHit(h)) continue;
    if (getWorldHitNormalY(h) < 0.62) continue; // Reject vertical walls/posts
    if (h.point.y < MIN_WATER_Y) continue;

    // Reject elevated roofs/canopies above the ground floor / station platform
    if (baseGroundHit && h.point.y > baseY + maxStructureHeightAboveBase) continue;
    if (!bestHit || h.point.y > bestHit.point.y) {
      bestHit = h;
    }
  }

  if (!bestHit) return null;
  const ancestryNames = [
    bestHit.object.name || '',
    bestHit.object.parent?.name || '',
    bestHit.object.parent?.parent?.name || '',
    bestHit.object.userData?.walkableParentPath || ''
  ].join(' ');
  const isConnector = CONNECTOR_SURFACE_REGEX.test(ancestryNames) || isWalkableStructureHit(bestHit);
  return {
    y: bestHit.point.y,
    isWalkableDeck: WALKABLE_DECK_REGEX.test(ancestryNames) || isWalkableStructureHit(bestHit),
    isConnector,
    mesh: bestHit.object
  };
}

function matchEnterableBuilding(modelPath, name = '') {
  const norm = safeDecodeURI(normalizeModelPath(modelPath));
  for (const def of ENTERABLE_BUILDINGS) {
    if (def.pattern.test(norm)) return def;
  }
  const lower = `${norm} ${name}`.toLowerCase();
  if (/(train\s*station|library|cafe|house\s*1|house\s*2)/.test(lower)) {
    const clean = sanitizeCharacterDisplayName(norm, name);
    return { label: clean, interiorId: clean.toLowerCase().replace(/\s+/g, '_') };
  }
  return null;
}

function rebuildObstacleColliders() {
  const colliders = [];

  // 1. Placed .glb/.gltf objects from Map Builder / town_layout.json
  const placedItems = window.SunrailEditor?.editorState?.placedItems || [];
  for (const item of placedItems) {
    if (!item?.object || !isObjectVisibleInHierarchy(item.object)) continue;
    const p = safeDecodeURI(item.modelPath || '').toLowerCase();

    // Skip flat ground props, tracks, flowers, crops, carpets, bridges
    if (/(track|rail|road|path|tile|grass|flower|crop|carpet|rug|pad|bridge|platform)/.test(p)) continue;

    item.object.updateMatrixWorld(true);
    tmpBox.setFromObject(item.object);
    if (tmpBox.isEmpty()) continue;
    tmpBox.getSize(tmpSize);
    tmpBox.getCenter(tmpCenter);

    // Special Handling: Village Market & Train Station are OPEN walkable structures!
    // Never add a giant outer bounding box — only collide with individual inner stall counters / closed ticket cabin.
    if (WALKABLE_BUILDING_REGEX.test(p)) {
      const baseMinY = tmpBox.min.y;
      const wholeFootprint = Math.max(tmpSize.x, tmpSize.z);
      const subBox = new THREE.Box3();
      const subSize = new THREE.Vector3();
      const subCenter = new THREE.Vector3();
      let addedSubCount = 0;

      item.object.traverse((child) => {
        if (!child.isMesh || !child.visible) return;
        const cname = String(child.name || '').toLowerCase();
        // Skip roofs, canopies, awnings, floors, decks, stairs, signs
        if (/(roof|canopy|awning|floor|ground|deck|platform|stair|step|rail|sign|lamp|light)/.test(cname)) return;

        subBox.setFromObject(child);
        if (subBox.isEmpty()) return;
        subBox.getSize(subSize);
        subBox.getCenter(subCenter);

        const subHoriz = Math.max(subSize.x, subSize.z);
        // Only register compact floor-level counters/cabins (never the whole outer hull or overhead canopy)
        if (subBox.min.y > baseMinY + 1.35) return; // Overhead canopy/roof
        if (subSize.y < 0.55) return; // Flat floor slab
        if (subHoriz < 0.55 || subHoriz > wholeFootprint * 0.58) return; // Skip tiny trim or whole merged outer mesh

        colliders.push({
          x: subCenter.x,
          z: subCenter.z,
          radius: Math.min(subHoriz * 0.38, 2.2),
          minY: subBox.min.y,
          maxY: subBox.max.y,
          object: child
        });
        addedSubCount++;
      });

      // If Train Station is a single merged mesh with no separate cabin sub-mesh,
      // add a compact inner ticket-cabin core on the rear half while leaving the platform deck wide open
      if (addedSubCount === 0 && /train[\s_-]*station/.test(p)) {
        const backDir = new THREE.Vector3(0, 0, -1).applyAxisAngle(
          new THREE.Vector3(0, 1, 0),
          item.object.rotation.y || 0
        );
        const cabinR = Math.min(Math.min(tmpSize.x, tmpSize.z) * 0.24, 1.8);
        colliders.push({
          x: tmpCenter.x + backDir.x * (tmpSize.z * 0.16),
          z: tmpCenter.z + backDir.z * (tmpSize.z * 0.16),
          radius: cabinR,
          minY: baseMinY,
          maxY: tmpBox.max.y,
          object: item.object
        });
      }
      continue;
    }

    if (tmpSize.y < 0.7 || Math.max(tmpSize.x, tmpSize.z) < 0.65) continue;

    const footprintR = Math.min(Math.max(tmpSize.x, tmpSize.z) * 0.4, 6.2);
    colliders.push({
      x: tmpCenter.x,
      z: tmpCenter.z,
      radius: footprintR,
      minY: tmpBox.min.y,
      maxY: tmpBox.max.y,
      object: item.object
    });
  }

  // 2. Solid Hero Landmarks (walkable structures like bridges, pier, stairs, viaduct stay open)
  const SOLID_BUILTIN_IDS = new Set([
    'landmark_fountain',
    'landmark_clocktower',
    'landmark_greenhouse',
    'landmark_lighthouse',
    'landmark_harbor_shack',
    'landmark_seaplane'
  ]);

  for (const b of getBuiltinEditables()) {
    if (!b?.object || b.deleted || !isObjectVisibleInHierarchy(b.object)) continue;
    if (!SOLID_BUILTIN_IDS.has(b.id)) continue;

    b.object.updateMatrixWorld(true);
    tmpBox.setFromObject(b.object);
    if (tmpBox.isEmpty()) continue;
    tmpBox.getSize(tmpSize);
    tmpBox.getCenter(tmpCenter);

    colliders.push({
      x: tmpCenter.x,
      z: tmpCenter.z,
      radius: Math.min(Math.max(tmpSize.x, tmpSize.z) * 0.42, 5.0),
      minY: tmpBox.min.y,
      maxY: tmpBox.max.y,
      object: b.object
    });
  }

  playerState.colliders = colliders;
}

function isPointBlockedByCollider(x, z, y, margin = 0) {
  for (const c of playerState.colliders) {
    if (y + TARGET_CHAR_HEIGHT < c.minY + 0.15 || y > c.maxY + 0.25) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    const r = c.radius + PLAYER_RADIUS + margin;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

function resolveSlidingCollision(nextX, nextZ, playerY) {
  let x = nextX;
  let z = nextZ;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of playerState.colliders) {
      if (playerY + TARGET_CHAR_HEIGHT < c.minY + 0.15 || playerY > c.maxY + 0.25) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      const minDist = c.radius + PLAYER_RADIUS;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const dist = Math.sqrt(dSq) || 0.001;
        const push = minDist - dist + 0.02;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      }
    }
  }
  return { x, z };
}

/* =========================================================
   1.0-Unit Resolution A* Pathfinding Grid + String-Pulling Smoothing
   ========================================================= */

function worldToGrid(x, z) {
  return {
    gx: Math.floor((x - GRID_MIN_X) / GRID_CELL_SIZE),
    gz: Math.floor((z - GRID_MIN_Z) / GRID_CELL_SIZE)
  };
}

function gridToWorld(gx, gz) {
  return {
    x: GRID_MIN_X + (gx + 0.5) * GRID_CELL_SIZE,
    z: GRID_MIN_Z + (gz + 0.5) * GRID_CELL_SIZE
  };
}

function gridIdx(gx, gz) {
  return gz * GRID_COLS + gx;
}

function inGridBounds(gx, gz) {
  return gx >= 0 && gx < GRID_COLS && gz >= 0 && gz < GRID_ROWS;
}

export function rebuildNavGrid() {
  rebuildObstacleColliders();

  const { cellY, cellWalkable, cellIsConnector } = playerState.navGrid;
  cellY.fill(NaN);
  cellWalkable.fill(0);
  cellIsConnector.fill(0);

  let walkableCount = 0;
  let connectorCount = 0;
  for (let gz = 0; gz < GRID_ROWS; gz++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const { x, z } = gridToWorld(gx, gz);
      const hit = sampleTerrainAt(x, z, 28);
      const idx = gridIdx(gx, gz);
      if (!hit) continue;

      cellY[idx] = hit.y;

      // Explicitly keep staircases, steps, bridges, ramps & train station platform walkable
      if (hit.isConnector) {
        cellIsConnector[idx] = 1;
        // On Train Station / Village Market, still respect inner ticket-cabin / counter colliders
        const isStruct = Boolean(hit.mesh?.userData?.isWalkableStructure);
        if (!isStruct || !isPointBlockedByCollider(x, z, hit.y, -0.15)) {
          cellWalkable[idx] = 1;
          walkableCount++;
          connectorCount++;
        }
        continue;
      }

      if (!isPointBlockedByCollider(x, z, hit.y, -0.05)) {
        cellWalkable[idx] = 1;
        walkableCount++;
      }
    }
  }

  playerState.navGrid.built = true;
  console.info(
    `[Sunrail Nav] A* grid ready (${GRID_COLS}x${GRID_ROWS}, ${walkableCount} walkable cells, ${connectorCount} stair/bridge/station cells, ${playerState.colliders.length} colliders).`
  );
}

function scheduleNavGridRebuild(delayMs = 180) {
  window.clearTimeout(playerState.navGrid.rebuildTimeout);
  playerState.navGrid.rebuildTimeout = window.setTimeout(() => {
    rebuildNavGrid();
  }, delayMs);
}

function findNearestWalkableCell(gx, gz, maxRadius = 5) {
  const { cellWalkable } = playerState.navGrid;
  if (inGridBounds(gx, gz) && cellWalkable[gridIdx(gx, gz)]) {
    return { gx, gz };
  }
  let best = null;
  let bestD2 = Infinity;
  for (let r = 1; r <= maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = gx + dx;
        const nz = gz + dz;
        if (!inGridBounds(nx, nz)) continue;
        if (cellWalkable[gridIdx(nx, nz)]) {
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { gx: nx, gz: nz };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

// Fast binary min-heap for A* open set
class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(node) {
    this.items.push(node);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const len = this.items.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < len && this.items[l].f < this.items[smallest].f) smallest = l;
        if (r < len && this.items[r].f < this.items[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = this.items[i];
        this.items[i] = this.items[smallest];
        this.items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

const NEIGHBORS_8 = [
  [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
  [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]
];

function hasClearWalkableLine(a, b) {
  const { cellY, cellWalkable, cellIsConnector } = playerState.navGrid;
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(2, Math.ceil(dist / 0.55));
  let prevY = a.y;
  let prevConnector = false;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = THREE.MathUtils.lerp(a.x, b.x, t);
    const z = THREE.MathUtils.lerp(a.z, b.z, t);
    const { gx, gz } = worldToGrid(x, z);
    if (!inGridBounds(gx, gz)) return false;
    const idx = gridIdx(gx, gz);
    if (!cellWalkable[idx]) return false;

    const y = cellY[idx];
    if (!Number.isFinite(y)) return false;
    const isConn = Boolean(cellIsConnector[idx]);
    // Avoid string-pulling long shortcuts across stairways so character climbs straight up stairs
    if (isConn && dist > 3.5) return false;
    const allowedDy = (isConn || prevConnector) ? CONNECTOR_MAX_DELTA_Y : MAX_CLIMB_PER_STEP;
    if (Math.abs(y - prevY) > allowedDy) return false;
    if (!isConn && isPointBlockedByCollider(x, z, y, 0.02)) return false;
    prevY = y;
    prevConnector = isConn;
  }
  return true;
}

function smoothPathStringPull(rawPoints) {
  if (rawPoints.length <= 2) return rawPoints;
  const smoothed = [rawPoints[0]];
  let anchorIdx = 0;

  while (anchorIdx < rawPoints.length - 1) {
    let furthest = anchorIdx + 1;
    // Test furthest visible waypoint for crisp natural AoE2 paths
    for (let testIdx = rawPoints.length - 1; testIdx > anchorIdx + 1; testIdx--) {
      if (hasClearWalkableLine(rawPoints[anchorIdx], rawPoints[testIdx])) {
        furthest = testIdx;
        break;
      }
    }
    smoothed.push(rawPoints[furthest]);
    anchorIdx = furthest;
  }
  return smoothed;
}

function computeAStarPath(startWorld, goalWorld) {
  if (!playerState.navGrid.built) rebuildNavGrid();
  const { cellY, cellWalkable, cellIsConnector } = playerState.navGrid;

  const sRaw = worldToGrid(startWorld.x, startWorld.z);
  const gRaw = worldToGrid(goalWorld.x, goalWorld.z);

  const startCell = findNearestWalkableCell(sRaw.gx, sRaw.gz, 4);
  const goalCell = findNearestWalkableCell(gRaw.gx, gRaw.gz, 5);
  if (!startCell || !goalCell) return [];

  const totalCells = GRID_COLS * GRID_ROWS;
  const startIdx = gridIdx(startCell.gx, startCell.gz);
  const goalIdx = gridIdx(goalCell.gx, goalCell.gz);

  if (startIdx === goalIdx) {
    return [new THREE.Vector3(goalWorld.x, cellY[goalIdx] || goalWorld.y, goalWorld.z)];
  }

  const gScore = new Float32Array(totalCells);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(totalCells);
  cameFrom.fill(-1);
  const closed = new Uint8Array(totalCells);

  const heuristic = (ax, az) => {
    const dx = Math.abs(ax - goalCell.gx);
    const dz = Math.abs(az - goalCell.gz);
    return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
  };

  const open = new MinHeap();
  gScore[startIdx] = 0;
  open.push({ idx: startIdx, gx: startCell.gx, gz: startCell.gz, f: heuristic(startCell.gx, startCell.gz) });

  let bestReachedIdx = startIdx;
  let bestHeuristic = heuristic(startCell.gx, startCell.gz);
  let found = false;

  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;

    if (cur.idx === goalIdx) {
      found = true;
      break;
    }

    const curH = heuristic(cur.gx, cur.gz);
    if (curH < bestHeuristic) {
      bestHeuristic = curH;
      bestReachedIdx = cur.idx;
    }

    const curY = cellY[cur.idx];
    const curG = gScore[cur.idx];

    for (let n = 0; n < 8; n++) {
      const [dx, dz, stepCost] = NEIGHBORS_8[n];
      const nx = cur.gx + dx;
      const nz = cur.gz + dz;
      if (!inGridBounds(nx, nz)) continue;

      const nIdx = gridIdx(nx, nz);
      if (closed[nIdx] || !cellWalkable[nIdx]) continue;

      const nY = cellY[nIdx];
      const isConnectorEdge = Boolean(cellIsConnector[cur.idx] || cellIsConnector[nIdx]);
      const dy = Math.abs(nY - curY);

      // Never block staircases, bridges, ramps, or Train Station platform for steep Δy;
      // allow hills/slopes up to maxDeltaY = 2.2 units between adjacent 1.0u grid cells
      const maxAllowedDy = isConnectorEdge ? CONNECTOR_MAX_DELTA_Y : MAX_GRID_DELTA_Y;
      if (dy > maxAllowedDy) continue;

      // Prevent diagonal corner cutting across blocked cells or sheer cliff walls
      if (dx !== 0 && dz !== 0) {
        const c1 = gridIdx(cur.gx + dx, cur.gz);
        const c2 = gridIdx(cur.gx, cur.gz + dz);
        if (!cellWalkable[c1] || !cellWalkable[c2]) continue;
        const c1Max = (cellIsConnector[c1] || cellIsConnector[cur.idx]) ? CONNECTOR_MAX_DELTA_Y : MAX_GRID_DELTA_Y;
        const c2Max = (cellIsConnector[c2] || cellIsConnector[cur.idx]) ? CONNECTOR_MAX_DELTA_Y : MAX_GRID_DELTA_Y;
        if (Math.abs(cellY[c1] - curY) > c1Max || Math.abs(cellY[c2] - curY) > c2Max) continue;
      }

      // Prefer staircases, bridges & smooth level paths naturally
      const slopePenalty = isConnectorEdge ? dy * 0.08 : dy * 0.22;
      const tentativeG = curG + stepCost + slopePenalty;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        cameFrom[nIdx] = cur.idx;
        open.push({ idx: nIdx, gx: nx, gz: nz, f: tentativeG + heuristic(nx, nz) });
      }
    }
  }

  const endIdx = found ? goalIdx : bestReachedIdx;
  if (endIdx === startIdx) return [];

  const rawPoints = [];
  let trace = endIdx;
  while (trace !== -1 && trace !== startIdx) {
    const gz = Math.floor(trace / GRID_COLS);
    const gx = trace - gz * GRID_COLS;
    const { x, z } = gridToWorld(gx, gz);
    rawPoints.push(new THREE.Vector3(x, cellY[trace], z));
    trace = cameFrom[trace];
  }
  rawPoints.push(new THREE.Vector3(startWorld.x, startWorld.y, startWorld.z));
  rawPoints.reverse();

  // Snap exact final point to clicked destination if reachable cleanly
  if (found && !isPointBlockedByCollider(goalWorld.x, goalWorld.z, goalWorld.y)) {
    rawPoints[rawPoints.length - 1].set(goalWorld.x, goalWorld.y, goalWorld.z);
  }

  const smoothed = smoothPathStringPull(rawPoints);
  return smoothed.slice(1); // Drop current starting position
}

/* =========================================================
   Subtle Path Preview Line + Pulsing AoE2 Target Ring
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
    new THREE.Vector3(playerState.root.position.x, playerState.root.position.y + 0.14, playerState.root.position.z)
  ];

  // Sample intermediate terrain heights along long smoothed legs so the preview hugs hills & stairs!
  let prev = playerState.root.position;
  for (const wp of playerState.pathQueue) {
    const dist = Math.hypot(wp.x - prev.x, wp.z - prev.z);
    const segs = Math.max(1, Math.ceil(dist / 1.4));
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const sx = THREE.MathUtils.lerp(prev.x, wp.x, t);
      const sz = THREE.MathUtils.lerp(prev.z, wp.z, t);
      const g = sampleTerrainAt(sx, sz, Math.max(prev.y, wp.y) + 3.0);
      const sy = g ? g.y : THREE.MathUtils.lerp(prev.y, wp.y, t);
      pts.push(new THREE.Vector3(sx, sy + 0.14, sz));
    }
    prev = wp;
  }

  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color: playerState.pendingBuilding ? 0xf6c945 : 0x56f0a5,
    dashSize: 0.55,
    gapSize: 0.35,
    transparent: true,
    opacity: 0.72,
    depthWrite: false
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  line.renderOrder = 45;
  townContext.scene.add(line);
  playerState.pathLine = line;
}

function spawnTargetRing(worldPt, isDoor = false) {
  if (!townContext.scene || !worldPt) return;

  const group = new THREE.Group();
  group.position.set(worldPt.x, worldPt.y + 0.1, worldPt.z);

  const outerMat = new THREE.MeshBasicMaterial({
    color: isDoor ? 0xf6c945 : 0x3be891,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.68, 28), outerMat);
  outerRing.rotation.x = -Math.PI / 2;

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xffe484,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.28, 20), innerMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.01;

  group.add(outerRing, innerRing);
  group.renderOrder = 50;
  townContext.scene.add(group);

  playerState.targetRings.push({ group, outerMat, innerMat, age: 0, duration: 0.85 });
}

function updateTargetRings(delta) {
  for (let i = playerState.targetRings.length - 1; i >= 0; i--) {
    const r = playerState.targetRings[i];
    r.age += delta;
    const t = Math.min(1, r.age / r.duration);
    const scale = 0.65 + t * 1.15;
    r.group.scale.set(scale, 1, scale);
    const alpha = (1 - t) * (1 - t);
    r.outerMat.opacity = alpha * 0.92;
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
   Interactive Building Door Prep (Ready for Step 5B)
   ========================================================= */

function raycastEnterableBuilding(clientX, clientY) {
  if (!townContext.camera) return null;
  const placedItems = window.SunrailEditor?.editorState?.placedItems || [];
  const candidates = [];

  for (const item of placedItems) {
    if (!item?.object || !isObjectVisibleInHierarchy(item.object)) continue;
    const enterDef = matchEnterableBuilding(item.modelPath, item.name);
    if (enterDef) candidates.push({ item, enterDef });
  }
  if (candidates.length === 0) return null;

  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);

  const hits = raycaster.intersectObjects(candidates.map((c) => c.item.object), true);
  if (hits.length === 0) return null;

  const hit = hits[0];
  let cur = hit.object;
  while (cur) {
    const match = candidates.find((c) => c.item.object === cur);
    if (match) return { ...match, hit };
    cur = cur.parent;
  }
  return null;
}

function computeBuildingFrontEntrance(item) {
  const obj = item.object;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const standOff = Math.max(size.x, size.z) * 0.5 + 1.4;

  const rotY = obj.rotation.y || 0;
  const dirs = [
    new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY)
  ];

  const baseFloorY = box.min.y;
  for (const dir of dirs) {
    const tx = center.x + dir.x * standOff;
    const tz = center.z + dir.z * standOff;
    const ground = sampleTerrainAt(tx, tz, baseFloorY + 4.0);
    if (ground && Math.abs(ground.y - baseFloorY) < 1.8) {
      return {
        doorPos: new THREE.Vector3(tx, ground.y, tz),
        facePos: new THREE.Vector3(center.x, ground.y, center.z)
      };
    }
  }

  return {
    doorPos: new THREE.Vector3(center.x + dirs[0].x * standOff, baseFloorY, center.z + dirs[0].z * standOff),
    facePos: new THREE.Vector3(center.x, baseFloorY, center.z)
  };
}

function showEnterBuildingPill(buildingInfo) {
  playerState.activeDoorPrompt = buildingInfo;
  const pill = playerState.ui.enterPill;
  const label = playerState.ui.enterLabel;
  if (!pill || !label) return;
  label.textContent = `Enter ${buildingInfo.label}`;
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

/* =========================================================
   Smart Camera Centering & Follow Toggle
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
  if (playerState.followCamera) centerCameraOnPlayer(true);
}

/* =========================================================
   Canvas Pointer Interaction (AoE2 Click/Tap to Walk + A* Route)
   ========================================================= */

function isBuildModeOn() {
  return Boolean(window.SunrailEditor?.editorState?.active);
}

function isFocusModeOn() {
  return document.body.classList.contains('focus-active');
}

function raycastPlayerCharacter(clientX, clientY) {
  if (!playerState.root || !townContext.camera) return false;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  return raycaster.intersectObject(playerState.root, true).length > 0;
}

function raycastWalkableTerrain(clientX, clientY) {
  const targets = getAllWalkableRaycastTargets();
  if (!townContext.camera || targets.length === 0) return null;

  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);

  const hits = raycaster.intersectObjects(targets, true);
  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    const isStruct = isWalkableStructureHit(h);
    if (isStruct) {
      // If clicking on a Village Market awning or Train Station roof, project straight down onto its floor/platform!
      const floorHit = sampleTerrainAt(h.point.x, h.point.z, h.point.y + 0.5);
      if (floorHit) return new THREE.Vector3(h.point.x, floorHit.y, h.point.z);
      continue;
    }
    const meshName = `${h.object.name || ''} ${h.object.parent?.name || ''}`;
    const isWalkableDeck = WALKABLE_DECK_REGEX.test(meshName);
    if (h.point.y < MIN_WATER_Y && !isWalkableDeck) return null;
    return h.point.clone();
  }
  return null;
}

function commandWalkTo(goalWorld, pendingBuilding = null) {
  if (!playerState.root || !goalWorld) return;

  const path = computeAStarPath(playerState.root.position, goalWorld);
  playerState.pendingBuilding = pendingBuilding;
  hideEnterBuildingPill();

  if (path.length === 0) {
    clearPathPreview();
    return;
  }

  playerState.pathQueue = path;
  playerState.stuckTimer = 0;
  const finalPt = path[path.length - 1];
  spawnTargetRing(finalPt, Boolean(pendingBuilding));
  updatePathPreviewVisual();
}

function onCanvasPointerDown(e) {
  playerState.activePointers.add(e.pointerId);
  if (playerState.activePointers.size > 1) {
    playerState.pointerWasMultiTouch = true;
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
  if (isBuildModeOn() || isFocusModeOn()) return;

  // 1. Double-tap character -> center camera + wave emote
  if (raycastPlayerCharacter(e.clientX, e.clientY)) {
    const now = performance.now();
    if (now - playerState.lastPlayerTapTime <= DOUBLE_TAP_MS) {
      centerCameraOnPlayer(true);
      triggerWaveEmote();
      playerState.lastPlayerTapTime = 0;
    } else {
      playerState.lastPlayerTapTime = now;
    }
    return;
  }

  // 2. Check click on an enterable building
  //    For Train Station: if clicking directly on its open platform floor, walk onto the platform!
  //    If clicking on the station building/door or other closed buildings, walk to front entrance & show Enter pill.
  const buildingHit = raycastEnterableBuilding(e.clientX, e.clientY);
  if (buildingHit) {
    const isTrainStation = /train[\s_-]*station/i.test(buildingHit.item.modelPath || '');
    if (isTrainStation && buildingHit.hit) {
      const floorAtClick = sampleTerrainAt(buildingHit.hit.point.x, buildingHit.hit.point.z, buildingHit.hit.point.y + 0.5);
      const clickOnPlatformDeck =
        floorAtClick &&
        getWorldHitNormalY(buildingHit.hit) > 0.7 &&
        Math.abs(buildingHit.hit.point.y - floorAtClick.y) < 0.75;

      if (clickOnPlatformDeck) {
        const dest = new THREE.Vector3(buildingHit.hit.point.x, floorAtClick.y, buildingHit.hit.point.z);
        commandWalkTo(dest, {
          id: buildingHit.item.id,
          modelPath: buildingHit.item.modelPath,
          label: buildingHit.enterDef.label,
          interiorId: buildingHit.enterDef.interiorId,
          doorPos: dest,
          facePos: buildingHit.item.object.position.clone()
        });
        return;
      }
    }

    const { doorPos, facePos } = computeBuildingFrontEntrance(buildingHit.item);
    commandWalkTo(doorPos, {
      id: buildingHit.item.id,
      modelPath: buildingHit.item.modelPath,
      label: buildingHit.enterDef.label,
      interiorId: buildingHit.enterDef.interiorId,
      doorPos,
      facePos
    });
    return;
  }

  // 3. Regular AoE2 A* click-to-walk on any walkable terrain, stairs, bridges, or Village Market floor
  const hitPt = raycastWalkableTerrain(e.clientX, e.clientY);
  if (!hitPt) return;
  commandWalkTo(hitPt, null);
}

function onCanvasPointerCancel(e) {
  playerState.activePointers.delete(e.pointerId);
  if (playerState.pointerDownId === e.pointerId) {
    playerState.pointerDownId = null;
    playerState.pointerDownPos = null;
  }
}

/* =========================================================
   Avatar Customizer Drawer UI (52 Models + Search + Categories + Hat/Hair)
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
  const activeHex = playerState.avatarConfig.colors?.[slotKey] || null;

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
    swatchesSkin, swatchesTop, swatchesHair, swatchesAccent
  } = playerState.ui;

  const activeBodyPath = playerState.avatarConfig.modelPath || '';
  const activeHeadgearPath = playerState.avatarConfig.headgearPath || 'none';

  // 1. Category filter pills (All / People / Animals / Hats/Hair)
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

  // 2. Full character dropdown (People + Animals)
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

  // 3. Scrollable filtered picker list (supports People, Animals & Hats/Hair)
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
          if (isHeadgear) {
            equipHeadgear(entry.path === activeHeadgearPath ? null : entry.path);
          } else {
            equipCharacter(entry.path);
          }
        });
        frag.appendChild(btn);
      });
      modelList.appendChild(frag);
    }
  }

  // 4. Standalone Hat / Hair attachment dropdown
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
    swatchesTop: document.getElementById('avatar-swatches-top'),
    swatchesHair: document.getElementById('avatar-swatches-hair'),
    swatchesAccent: document.getElementById('avatar-swatches-accent'),
    accessoryList: document.getElementById('avatar-accessories-list'),
    btnResetAvatar: document.getElementById('btn-avatar-reset'),
    btnCenterAvatar: document.getElementById('btn-avatar-center'),
    enterPill: document.getElementById('enter-building-pill'),
    enterBtn: document.getElementById('btn-enter-building'),
    enterLabel: document.getElementById('enter-building-label'),
    enterClose: document.getElementById('btn-enter-close')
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
    playerState.avatarConfig.colors = { skin: DEFAULT_SKIN_HEX, top: null, hair: null, accent: null };
    playerState.avatarConfig.hiddenAccessories = [];
    equipHeadgear(null);
    saveAvatarConfig();
    applyAvatarColorsToModel();
    applyAvatarAccessoriesToModel();
    syncCustomizerUI();
  });

  playerState.ui.btnCenterAvatar?.addEventListener('click', () => {
    centerCameraOnPlayer(true);
    triggerWaveEmote();
  });

  playerState.ui.enterClose?.addEventListener('click', () => hideEnterBuildingPill());
  playerState.ui.enterBtn?.addEventListener('click', () => {
    const info = playerState.activeDoorPrompt;
    if (!info) return;
    triggerWaveEmote();
    window.dispatchEvent(new CustomEvent('sunrail:enter-building', { detail: info }));
    showQuickToast(`🚪 ${info.label} interior ready for Step 5B!`);
  });

  on('timer:start', () => {
    setAvatarDrawerOpen(false);
    hideEnterBuildingPill();
    playerState.pathQueue = [];
    clearPathPreview();
  });

  const buildBtn = document.getElementById('btn-build-mode');
  buildBtn?.addEventListener('click', () => {
    window.setTimeout(() => {
      if (isBuildModeOn()) {
        setAvatarDrawerOpen(false);
        hideEnterBuildingPill();
        playerState.pathQueue = [];
        clearPathPreview();
      } else {
        scheduleNavGridRebuild(120);
      }
    }, 0);
  });

  // Rebuild A* grid automatically whenever layout loads, objects change, or terrain sculpts
  window.addEventListener('sunrail:layout-changed', () => scheduleNavGridRebuild(180));
}

/* =========================================================
   Per-Frame A* Path Following, Smooth Hill/Stair Climbing & Animation
   ========================================================= */

function shortestAngleDelta(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updatePlayer(delta, elapsed) {
  if (!playerState.initialized || !playerState.root) return;

  const dt = Math.min(delta, 0.05);
  const root = playerState.root;
  const prevX = root.position.x;
  const prevY = root.position.y;
  const prevZ = root.position.z;

  updateTargetRings(dt);

  // 1. Follow Smoothed A* Waypoint Queue with High-Origin Ground Snap (+3.5) & Anti-Stuck Steering
  let isMoving = false;
  if (playerState.pathQueue.length > 0 && !isBuildModeOn()) {
    const wp = playerState.pathQueue[0];
    const dx = wp.x - root.position.x;
    const dz = wp.z - root.position.z;
    const distXZ = Math.hypot(dx, dz);

    const isIntermediate = playerState.pathQueue.length > 1;
    const arriveDist = isIntermediate ? WAYPOINT_ARRIVAL_RADIUS : FINAL_ARRIVAL_RADIUS;

    if (distXZ <= arriveDist) {
      playerState.pathQueue.shift();
      playerState.stuckTimer = 0;
      if (playerState.pathQueue.length === 0) {
        clearPathPreview();
        if (playerState.pendingBuilding) {
          const b = playerState.pendingBuilding;
          playerState.pendingBuilding = null;
          root.rotation.y = Math.atan2(b.facePos.x - root.position.x, b.facePos.z - root.position.z);
          triggerWaveEmote();
          showEnterBuildingPill(b);
        }
      } else {
        updatePathPreviewVisual();
      }
    } else {
      const step = Math.min(distXZ, WALK_SPEED * dt);
      const desiredX = root.position.x + (dx / distXZ) * step;
      const desiredZ = root.position.z + (dz / distXZ) * step;

      // Cast from high origin (root.y + 3.5) so steep stair risers & sloped hills never clip above the ray!
      const rawTerrain = sampleTerrainAt(desiredX, desiredZ, root.position.y + GROUND_RAY_ORIGIN_OFFSET);
      const onConnector = Boolean(rawTerrain?.isConnector);
      // Avoid collider snagging on narrow stair rails/landings when explicitly on a staircase/bridge connector
      const slid = onConnector
        ? { x: desiredX, z: desiredZ }
        : resolveSlidingCollision(desiredX, desiredZ, root.position.y);

      const terrain = onConnector
        ? rawTerrain
        : sampleTerrainAt(slid.x, slid.z, root.position.y + GROUND_RAY_ORIGIN_OFFSET);

      const deltaY = terrain ? (terrain.y - root.position.y) : 99;
      const maxAllowedStepDy = (terrain?.isConnector || onConnector) ? CONNECTOR_MAX_DELTA_Y : MAX_GRID_DELTA_Y;
      const blockedByCliff = !terrain || Math.abs(deltaY) > maxAllowedStepDy;

      if (!blockedByCliff) {
        const actualMove = Math.hypot(slid.x - root.position.x, slid.z - root.position.z);
        if (actualMove > 0.004) {
          root.position.x = slid.x;
          root.position.z = slid.z;

          // Smooth upward/downward climbing clamped cleanly to maxClimbPerStep = 1.25
          const clampedTargetY = root.position.y + THREE.MathUtils.clamp(deltaY, -MAX_CLIMB_PER_STEP, MAX_CLIMB_PER_STEP);
          root.position.y = THREE.MathUtils.lerp(root.position.y, clampedTargetY, Math.min(1, dt * 18));

          const targetAngle = Math.atan2(slid.x - prevX, slid.z - prevZ);
          root.rotation.y += shortestAngleDelta(root.rotation.y, targetAngle) * Math.min(1, dt * 13);
          isMoving = true;
          playerState.stuckTimer = 0;
        } else {
          playerState.stuckTimer += dt;
        }
      } else {
        playerState.stuckTimer += dt;
      }

      // Gentle anti-stuck recovery: advance past intermediate stair-edge waypoints instead of hanging
      if (playerState.stuckTimer > 0.22) {
        playerState.stuckTimer = 0;
        if (playerState.pathQueue.length > 1) {
          playerState.pathQueue.shift();
          updatePathPreviewVisual();
        } else {
          playerState.pathQueue = [];
          clearPathPreview();
        }
      }
    }
  }

  // 2. Skeletal AnimationMixer + Procedural Walk-Bob Fallback
  if (playerState.waveTimer > 0) {
    playerState.waveTimer = Math.max(0, playerState.waveTimer - dt);
  }

  if (isMoving) {
    playerState.waveTimer = 0;
    transitionAnim('walk');
  } else if (playerState.waveTimer <= 0) {
    transitionAnim('idle');
  }

  if (playerState.mixer) {
    playerState.mixer.update(dt);
  }

  if (playerState.visualPivot) {
    if (isMoving && !playerState.hasSkeletalWalk) {
      playerState.walkPhase += dt * 11.5;
      playerState.visualPivot.position.y = Math.abs(Math.sin(playerState.walkPhase)) * 0.14;
      playerState.visualPivot.rotation.z = Math.sin(playerState.walkPhase) * 0.055;
    } else {
      playerState.visualPivot.position.y = THREE.MathUtils.lerp(playerState.visualPivot.position.y, 0, Math.min(1, dt * 12));
      playerState.visualPivot.rotation.z = THREE.MathUtils.lerp(playerState.visualPivot.rotation.z, 0, Math.min(1, dt * 12));
      if (!playerState.mixer) {
        const breath = 1 + Math.sin(elapsed * 2.4) * 0.014;
        playerState.visualPivot.scale.set(1, breath, 1);
      }
    }
  }

  // 3. Smart Camera Centering & Follow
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

  const groundHit = sampleTerrainAt(SPAWN_POS.x, SPAWN_POS.z, 18);
  const spawnY = groundHit ? groundHit.y : SPAWN_POS.y;
  root.position.set(SPAWN_POS.x, spawnY, SPAWN_POS.z);

  const visualPivot = new THREE.Group();
  visualPivot.name = 'sunrail-player-visual';
  root.add(visualPivot);
  townContext.scene.add(root);

  playerState.root = root;
  playerState.visualPivot = visualPivot;

  bindPlayerUI();
  await fetchCharacterCatalog();

  // Default to saved model or Casual_Male / first full character (never defaulting to a standalone hat)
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

  // Build initial 1.0u A* grid across the 96x84 island
  rebuildNavGrid();

  const domEl = townContext.renderer.domElement;
  domEl.addEventListener('pointerdown', onCanvasPointerDown);
  domEl.addEventListener('pointerup', onCanvasPointerUp);
  domEl.addEventListener('pointercancel', onCanvasPointerCancel);

  playerState.initialized = true;

  window.SunrailPlayer = {
    playerState,
    equipCharacter,
    equipHeadgear,
    rebuildNavGrid,
    centerCameraOnPlayer,
    setFollowCamera,
    setAvatarDrawerOpen,
    triggerWaveEmote
  };

  console.info(`[Sunrail Player] Spawned at (${SPAWN_POS.x}, ${spawnY.toFixed(2)}, ${SPAWN_POS.z}) — A* Pathfinding, 52-Model Picker & Hat Attachment ready.`);
  return playerState;
}
