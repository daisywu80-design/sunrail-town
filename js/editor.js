/**
 * Sunrail Town — In-Game 3D Map Builder, Terrain Height/Slope Editor & World-Scale Normalizer
 * Chapter 1, Sub-Step 4B Upgrade
 *
 * Additions:
 * 1. Terrain Tab in Map Builder: select any terrain zone (North Ridge, Market Terrace,
 *    East Hill Slope, South-East Headland, SW Farm Valley) and adjust Height (Y) + Slope Tilt X/Z
 *    live with sliders; saves/loads `terrainOverrides` inside `town_layout.json`.
 * 2. Coherent Real-World Asset Scaling: normalizes inconsistent raw `.glb`/`.gltf` sizes across
 *    packs (buildings ~8.5u, stalls ~4.5u, trains ~4.2u, cars ~2.4u, trees ~7.5u, props/bushes ~2.0u)
 *    with bounding-box checks while preserving manual `-`/`+` scaling.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  townContext,
  EDITABLE_TERRAIN_DEFS,
  DEFAULT_SURFACE_TEXTURES,
  applyTerrainOverrides,
  setTerrainZoneTransform,
  getTerrainOverrides,
  applySurfaceTextures,
  getSurfaceTextures,
  getBuiltinEditables,
  applyBuiltinOverrides,
  getBuiltinOverrides,
  setBuiltinDeleted,
  resetAllBuiltins,
  sculptTerrainAt,
  finalizeSculptStroke,
  getTerrainSculptData,
  applyTerrainSculptData,
  resetTerrainSculpt,
  getSculptedVertexCount
} from './town.js';
import { gameData, on } from './state.js';

const CATALOG_URL = './data/asset_catalog.json';
const LAYOUT_URL = './data/town_layout.json';
const STICKERS_SAVE_KEY = 'sunrail_town_stickers_v1';
const TERRAIN_SAVE_KEY = 'sunrail_town_terrain_v1';
const BUILTINS_SAVE_KEY = 'sunrail_town_builtins_v1';
const LEGACY_LANDMARKS_SAVE_KEY = 'sunrail_town_landmarks_v1';
const SURFACES_SAVE_KEY = 'sunrail_town_surfaces_v1';
const SCULPT_SAVE_KEY = 'sunrail_town_sculpt_v4';
const ROLE_OVERRIDES_SAVE_KEY = 'sunrail_town_role_overrides_v1';

const INTERACTIVE_ROLE_OPTIONS = Object.freeze([
  { value: '', label: 'Role: Auto' },
  { value: 'myHouse', label: '🏡 My House' },
  { value: 'npcHouse', label: '🏘️ NPC House' },
  { value: 'shop', label: '🛍️ Shop' },
  { value: 'trainStation', label: '🚂 Train Station' },
  { value: 'villageMarket', label: '🧺 Village Market' },
  { value: 'barn', label: '🏚️ Barn' },
  { value: 'library', label: '📖 Library' },
  { value: 'cafe', label: '☕ Cafe' },
  { value: 'bellTower', label: '🕰️ Bell Tower' },
  { value: 'harborShack', label: '⚓ Harbor Shack' },
  { value: 'bench', label: '🪑 Bench (Focus)' },
  { value: 'none', label: '⛔ Not Visitable' }
]);
const EXTRA_FOLDERS_CACHE_KEY = 'sunrail_town_extra_folders_v3';
const DEFAULT_GITHUB_REPO = 'daisywu80-design/sunrail-town';
const EXTRA_GITHUB_FOLDERS = Object.freeze([
  { folder: 'assets/house', category: 'House' },
  { folder: 'assets/landmarks', category: 'Landmarks' },
  { folder: 'assets/crops', category: 'Crops' }
]);
// Verified Tiny Treats & Landmarks models guaranteed in the left Map Builder bar (strictly lazy-loaded)
const BUILTIN_LANDMARK_ASSETS = Object.freeze([
  { name: 'Bell Tower', category: 'House', path: './assets/house/bell tower.glb' },
  { name: 'Cafe', category: 'House', path: './assets/house/cafe.glb' },
  { name: 'House 1', category: 'House', path: './assets/house/house 1.glb' },
  { name: 'House 2', category: 'House', path: './assets/house/house2.glb' },
  { name: 'Library', category: 'House', path: './assets/house/library.glb' },
  { name: 'Train Station', category: 'House', path: './assets/house/train station.glb' },
  { name: 'Barn', category: 'Landmarks', path: './assets/landmarks/Barn.gltf' },
  { name: 'Big Barn', category: 'Landmarks', path: './assets/landmarks/BigBarn.gltf' },
  { name: 'Lighthouse', category: 'Landmarks', path: './assets/landmarks/Lighthouse by Poly by Google - bk72ChfpGo-.glb' },
  { name: 'Tower', category: 'Landmarks', path: './assets/landmarks/Tower by Anonymous - 9jli-2CSYS-.glb' },
  { name: 'Tower Windmill', category: 'Landmarks', path: './assets/landmarks/TowerWindmill.gltf' },
  { name: 'Village Market', category: 'Landmarks', path: './assets/landmarks/Village Market by Quaternius - 0TsHLxX6CB.glb' },
  { name: 'Well', category: 'Landmarks', path: './assets/landmarks/Well.gltf' },
  { name: 'Windmill (Poly)', category: 'Landmarks', path: './assets/landmarks/Windmill by Poly by Google - aimCZwA8rd6.glb' },
  { name: 'Windmill', category: 'Landmarks', path: './assets/landmarks/Windmill.gltf' }
]);

// Editable Tiny Treats hero placements auto-merged once into layouts that haven't been seeded yet
// (preserves all existing placements; library.glb & house2.glb remain unplaced in Map Builder)
const TINY_TREATS_SEED_PLACEMENTS = Object.freeze([
  {
    id: 'tt_bell_tower',
    name: 'Bell Tower',
    modelPath: './assets/house/bell tower.glb',
    position: { x: 6.8, y: 0.06, z: -7.8 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 }
  },
  {
    id: 'tt_house_1',
    name: 'House 1',
    modelPath: './assets/house/house 1.glb',
    position: { x: 0.4, y: 0.06, z: -8.2 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 }
  },
  {
    id: 'tt_cafe',
    name: 'Cafe',
    modelPath: './assets/house/cafe.glb',
    position: { x: 8.39, y: 0.06, z: 0.464 },
    rotation: { x: 0, y: -1.571, z: 0 },
    scale: { x: 1, y: 1, z: 1 }
  },
  {
    id: 'tt_train_station',
    name: 'Train Station',
    modelPath: './assets/house/train station.glb',
    position: { x: -13.2, y: 8.5, z: -19.6 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 }
  }
]);
const PAGE_SIZE = 60;
const DRAG_THRESHOLD_PX = 7;
const MAX_CACHED_TEMPLATES = 140;

// Verified pack colormap PNG fallbacks (ordered most-specific first)
const PACK_COLORMAP_RULES = Object.freeze([
  { folder: 'assets/mountain/green mountain/', texturePath: './assets/mountain/green mountain/T_Mountains_green_32.png' },
  { folder: 'assets/mountain/desert/', texturePath: './assets/mountain/desert/T_Mountains_desert.png' },
  { folder: 'assets/mountain/ice/', texturePath: './assets/mountain/ice/T_Mountains_winter_32.png' },
  { folder: 'assets/coaster/', texturePath: './assets/coaster/coaster_olormap.png' },
  { folder: 'assets/house/', texturePath: './assets/house/tiny_treats_texture_1.png' },
  { folder: 'assets/train/', texturePath: './assets/train/train colormap.png' },
  { folder: 'assets/mini-forest/', texturePath: './assets/mini-forest/miniforest_colormap.png' },
  { folder: 'assets/car/', texturePath: './assets/car/car_colormap.png' }
]);

// Coherent World-Scale Normalizer targets (world units on the 96 x 84 island)
const WORLD_SCALE_PROFILES = Object.freeze({
  landmark_tall: { targetHeight: 11.5, minH: 9.0, maxH: 15.0 },
  building: { targetHeight: 8.4, minH: 6.8, maxH: 10.5 },
  market_stall: { targetHeight: 4.5, minH: 3.6, maxH: 5.4 },
  train: { targetHeight: 4.2, minH: 3.4, maxH: 5.0 },
  track: { targetWidth: 4.2, minW: 3.6, maxW: 5.0 },
  car: { targetHeight: 2.4, minH: 1.9, maxH: 2.9 },
  tree: { targetHeight: 7.4, minH: 5.8, maxH: 9.4 },
  crop: { targetHeight: 0.9, minH: 0.65, maxH: 1.25 },
  bush_plant: { targetHeight: 1.9, minH: 1.3, maxH: 2.6 },
  furniture: { targetHeight: 2.1, minH: 1.4, maxH: 2.8 },
  mountain: { targetHeight: 11.0, minH: 8.0, maxH: 15.0 },
  prop: { targetHeight: 2.1, minH: 1.4, maxH: 2.8 }
});

const FALLBACK_CATALOG = [
  { name: 'Clocktower', category: 'Buildings', path: './assets/buildings/clocktower.glb' },
  { name: 'Town Cafe', category: 'Buildings', path: './assets/buildings/cafe.glb' },
  { name: 'Sunrail Library', category: 'Buildings', path: './assets/buildings/library.glb' },
  { name: 'Pine Tree', category: 'Nature', path: './assets/nature/pine_tree.glb' },
  { name: 'Stone Fountain', category: 'Props', path: './assets/props/fountain.glb' },
  { name: 'Wooden Bench', category: 'Props', path: './assets/props/bench.glb' }
];

const STICKER_PACK = Object.freeze([
  { id: 'sunrail_train', label: 'Sunrail Express', emoji: '🚂', bg: '#e37752', ring: '#fff5e4' },
  { id: 'cafe_latte', label: 'Cafe Espresso', emoji: '☕', bg: '#b0794c', ring: '#fff8ec' },
  { id: 'first_sprout', label: 'First Sprout', emoji: '🌱', bg: '#67ab5b', ring: '#f2ffe8' },
  { id: 'clocktower', label: 'Clocktower', emoji: '🕰️', bg: '#c95c48', ring: '#fff3e8' },
  { id: 'library_pages', label: 'Quiet Pages', emoji: '📖', bg: '#4e89b8', ring: '#eef8ff' },
  { id: 'golden_wheat', label: 'Harvest Wheat', emoji: '🌾', bg: '#dba034', ring: '#fff9e6' },
  { id: 'lighthouse', label: 'Harbor Light', emoji: '🗼', bg: '#d45a5a', ring: '#fff1f1' },
  { id: 'tabby_cat', label: 'Study Cat', emoji: '🐱', bg: '#e09a58', ring: '#fff6eb' },
  { id: 'sea_compass', label: 'Sky Compass', emoji: '🧭', bg: '#3e8c84', ring: '#ecfffa' }
]);

/* =========================================================
   Pack Colormap Resolver, Texture Cache & LoadingManager
   ========================================================= */

const loggedMissingResources = new Set();
const packTextureCache = new Map();
const packTextureLoader = new THREE.TextureLoader();

function safeDecodeURI(str) {
  try {
    return decodeURI(String(str || ''));
  } catch {
    return String(str || '');
  }
}

function getPackColormapRule(pathOrUrl) {
  const decoded = safeDecodeURI(pathOrUrl).replace(/\\/g, '/').toLowerCase();
  for (const rule of PACK_COLORMAP_RULES) {
    if (decoded.includes(rule.folder)) {
      return rule;
    }
  }
  return null;
}

function loadPackColormapTexture(texturePath) {
  if (!texturePath) return Promise.resolve(null);
  if (packTextureCache.has(texturePath)) {
    return packTextureCache.get(texturePath);
  }

  const encodedUrl = encodeURI(texturePath);
  const promise = new Promise((resolve) => {
    packTextureLoader.load(
      encodedUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => {
        if (!loggedMissingResources.has(encodedUrl)) {
          loggedMissingResources.add(encodedUrl);
          console.warn(`[Sunrail Editor] Pack colormap PNG unavailable (${encodedUrl}):`, err?.message || err);
        }
        resolve(null);
      }
    );
  });

  packTextureCache.set(texturePath, promise);
  return promise;
}

const loadingManager = new THREE.LoadingManager();
loadingManager.setURLModifier((url) => {
  const decoded = safeDecodeURI(url).replace(/\\/g, '/');
  const lower = decoded.toLowerCase();
  if (/\/(textures\/)?colormap\.png(\?.*)?$/i.test(lower)) {
    const rule = getPackColormapRule(decoded);
    if (rule) {
      const idx = lower.indexOf(rule.folder);
      if (idx !== -1) {
        const prefix = decoded.slice(0, idx);
        const relTex = rule.texturePath.replace(/^\.\//, '');
        return encodeURI(`${prefix}${relTex}`);
      }
    }
  }
  return url;
});
loadingManager.onError = (url) => {
  if (loggedMissingResources.has(url)) return;
  loggedMissingResources.add(url);
  console.warn(`[Sunrail Editor] Missing external model texture/resource (applying fallback): ${url}`);
};

const loader = new GLTFLoader(loadingManager);
loader.setMeshoptDecoder(MeshoptDecoder);
const modelCache = new Map();

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

const thumbCache = new Map();
const thumbQueue = [];
const thumbQueuedKeys = new Set();
let thumbProcessing = false;
let thumbRenderer = null;
let thumbScene = null;
let thumbCamera = null;
let thumbObserver = null;

const editorState = {
  active: false,
  extraFoldersSynced: false,
  extraFoldersSyncPromise: null,
  drawerTab: 'assets', // 'assets' | 'terrain'
  selectedTerrainId: EDITABLE_TERRAIN_DEFS[0].id,
  sculptMode: 'off', // 'off' | 'raise' | 'lower' | 'smooth' | 'flatten' | 'bend'
  sculptRadius: 7.0,
  sculptStrength: 0.6,
  isSculpting: false,
  sculptPointerId: null,
  sculptFlattenY: 0,
  sculptPlaneY: 0,
  sculptLastPlanePt: null,
  sculptBrushRing: null,
  sculptUndoStack: [],
  mode: 'select', // 'select' | 'place' | 'move'
  moveLockY: false,
  movePlaneY: 0,
  catalog: [],
  categories: ['All'],
  categoryCounts: new Map(),
  selectedCategory: 'All',
  searchQuery: '',
  visibleLimit: PAGE_SIZE,
  activeAsset: null,
  ghostGroup: null,
  ghostRotationY: 0,
  ghostScale: 1,
  ghostYOffset: 0,
  placedGroup: null,
  placedItems: [],
  selectedItem: null,
  selectionBox: null,
  nextIdCounter: 1,
  isPointerDown: false,
  pointerDownPos: { x: 0, y: 0 },
  stickers: [],
  ui: {}
};

/* =========================================================
   Coherent Real-World Asset Scale Classifier & Normalizer
   ========================================================= */

function classifyWorldScaleProfile(modelPath) {
  const p = safeDecodeURI(modelPath).toLowerCase();

  // Dedicated crops folder (~0.9u target height)
  if (p.includes('assets/crops/')) {
    return WORLD_SCALE_PROFILES.crop;
  }

  // Well prop (~2.4u tall)
  if (/(^|[\/\s_-])well([\s_.-]|$)/.test(p)) {
    return { ...WORLD_SCALE_PROFILES.furniture, targetHeight: 2.4, minH: 1.8, maxH: 3.0 };
  }

  // Tall landmarks across both assets/house/ and assets/landmarks/ (~11.5u tall)
  if (/(bell[\s_-]*tower|clock[\s_-]*tower|tower[\s_-]*windmill|lighthouse|windmill|belltower|church|cathedral|skyscraper)/.test(p)) {
    return WORLD_SCALE_PROFILES.landmark_tall;
  }

  // Dedicated Tiny Treats buildings & village buildings (~7.8u-8.4u tall)
  if (/(train[\s_-]*station|library|cafe|house[\s_-]*1|house[\s_-]*2|big[\s_-]*barn|barn|village[\s_-]*market)/.test(p)) {
    return WORLD_SCALE_PROFILES.building;
  }

  // Dedicated landmarks folder fallback (~11.5u tall, e.g. Tower.glb)
  if (p.includes('assets/landmarks/')) {
    if (/(market)/.test(p)) {
      return WORLD_SCALE_PROFILES.building;
    }
    return WORLD_SCALE_PROFILES.landmark_tall;
  }

  // Market stalls, tents, awnings & kiosks (~4.5 units)
  if (/(stall|tent|awning|booth|stand|kiosk|cart|gazebo|pergola)/.test(p)) {
    return WORLD_SCALE_PROFILES.market_stall;
  }

  // Train tracks / rails / bridges (scaled by width ~4.2 units so tracks match viaduct)
  if (p.includes('assets/train/') || p.includes('assets/coaster/')) {
    if (/(track|rail|straight|curve|turn|switch|cross|ramp|slope|bridge|tunnel|bumper|stop|platform)/.test(p)) {
      return WORLD_SCALE_PROFILES.track;
    }
    return WORLD_SCALE_PROFILES.train;
  }

  // Vehicles / cars / trucks / boats (~2.4 units tall)
  if (p.includes('assets/car/') || /(car|van|truck|bus|taxi|sedan|suv|jeep|tractor|scooter|bike|ambulance|police)/.test(p)) {
    return WORLD_SCALE_PROFILES.car;
  }

  // Mountains / cliffs / rocks (~11 units)
  if (p.includes('assets/mountain/') || /(mountain|cliff|boulder)/.test(p)) {
    return WORLD_SCALE_PROFILES.mountain;
  }

  // Mini-Forest & Nature packs: bridges/platforms/tents (~4.5u), trees (~7.4u), bushes/rocks/flowers (~1.9u)
  if (p.includes('assets/mini-forest/') || p.includes('assets/forest nature/') || p.includes('assets/plants/')) {
    if (/(bridge|platform|deck|dock|pier|arch|gate|cabin|house)/.test(p)) {
      return WORLD_SCALE_PROFILES.market_stall;
    }
    if (/(tree|pine|oak|birch|maple|sakura|cherry|palm|willow|cypress|fir|spruce|redwood)/.test(p)) {
      return WORLD_SCALE_PROFILES.tree;
    }
    return WORLD_SCALE_PROFILES.bush_plant;
  }
  if (/(tree|pine|oak|sakura|palm)/.test(p) && !/(street|planter|pot)/.test(p)) {
    return WORLD_SCALE_PROFILES.tree;
  }

  // Furniture & interior props (~2.1 units)
  if (p.includes('assets/furniture/') || /(chair|table|bench|lamp|post|fence|barrel|crate|box|sign|fountain|well|bush|hedge|flower|crop|wheat|pumpkin|rock|stone)/.test(p)) {
    return WORLD_SCALE_PROFILES.furniture;
  }

  // Buildings & houses (~8.4 units tall)
  if (
    p.includes('assets/town/') ||
    p.includes('assets/city builder/') ||
    p.includes('assets/house/') ||
    /(house|building|shop|cafe|bakery|library|station|barn|greenhouse|cottage|villa|inn|tavern|cabin|hall|roof)/.test(p)
  ) {
    return WORLD_SCALE_PROFILES.building;
  }

  return WORLD_SCALE_PROFILES.prop;
}

function normalizeModelWorldScale(model, modelPath) {
  model.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(model);
  if (rawBox.isEmpty()) return;

  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const profile = classifyWorldScaleProfile(modelPath);

  let scaleFactor = 1;
  if ('targetWidth' in profile) {
    // Track pieces: normalize across horizontal span so rail gauge stays consistent
    const horizSpan = Math.max(rawSize.x, rawSize.z, 0.05);
    scaleFactor = profile.targetWidth / horizSpan;
    const resultingW = horizSpan * scaleFactor;
    if (resultingW < profile.minW) scaleFactor = profile.minW / horizSpan;
    if (resultingW > profile.maxW) scaleFactor = profile.maxW / horizSpan;
  } else {
    // Standard objects: normalize by height, with horizontal footprint safety clamp
    const rawH = Math.max(rawSize.y, 0.05);
    scaleFactor = profile.targetHeight / rawH;
    const resultingH = rawH * scaleFactor;
    if (resultingH < profile.minH) scaleFactor = profile.minH / rawH;
    if (resultingH > profile.maxH) scaleFactor = profile.maxH / rawH;

    // Prevent ultra-flat wide slabs from exploding horizontally
    const maxHoriz = Math.max(rawSize.x, rawSize.z);
    if (maxHoriz * scaleFactor > profile.targetHeight * 2.4) {
      scaleFactor = (profile.targetHeight * 2.4) / Math.max(maxHoriz, 0.05);
    }
  }

  scaleFactor = clamp(scaleFactor, 0.02, 40);
  model.scale.multiplyScalar(scaleFactor);

  // Re-ground bottom center precisely at (0, 0, 0) after world scaling
  model.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(model);
  if (!scaledBox.isEmpty()) {
    const center = scaledBox.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= scaledBox.min.y;
  }
}

/* =========================================================
   Catalog Fetcher, Character Filter & Flexible Normalizer
   ========================================================= */

function cleanDisplayName(pathStr, explicitName) {
  if (explicitName && typeof explicitName === 'string') return explicitName.trim();
  const file = safeDecodeURI(String(pathStr).split('/').pop() || 'Model');
  return file
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/\s+by\s+(poly\s+by\s+google|anonymous|quaternius)\s*-\s*[\w-]+$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferCategoryFromPath(pathStr) {
  const cleaned = String(pathStr).replace(/^\.?\//, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 3 && parts[0].toLowerCase() === 'assets') {
    return parts[1];
  }
  if (parts.length >= 2) {
    return parts[0];
  }
  return 'Uncategorized';
}

export function isWalkableBuildingPath(modelPath) {
  const p = safeDecodeURI(String(modelPath || '')).toLowerCase();
  return /(village[\s_-]*market|train[\s_-]*station)/.test(p);
}

function registerWalkableStructure(obj, modelPath) {
  if (!obj || !isWalkableBuildingPath(modelPath)) return;
  obj.userData.isWalkableStructure = true;
  obj.traverse((child) => {
    if (child.isMesh) {
      child.userData.isWalkableStructure = true;
      child.userData.walkableParentPath = modelPath;
    }
  });
  if (Array.isArray(townContext.walkableStructureMeshes) && !townContext.walkableStructureMeshes.includes(obj)) {
    townContext.walkableStructureMeshes.push(obj);
  }
}

function unregisterWalkableStructure(obj) {
  if (!obj || !Array.isArray(townContext.walkableStructureMeshes)) return;
  const idx = townContext.walkableStructureMeshes.indexOf(obj);
  if (idx >= 0) {
    townContext.walkableStructureMeshes.splice(idx, 1);
  }
}

function notifyLayoutChanged(reason = 'update') {
  window.dispatchEvent(new CustomEvent('sunrail:layout-changed', { detail: { reason } }));
}

function normalizeModelPath(rawPath) {
  const str = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!str) return '';
  if (/^https?:\/\//i.test(str)) return str;
  if (str.startsWith('./')) return str;
  if (str.startsWith('/')) return `.${str}`;
  return `./${str}`;
}

function formatCategoryLabel(cat) {
  const s = String(cat || 'Uncategorized').replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Uncategorized';
}

function isExcludedCharacterAsset(category, pathStr) {
  const catLower = String(category || '').toLowerCase();
  const pathLower = String(pathStr || '').toLowerCase();
  if (/\b(character|characters|npc|npcs)\b/.test(catLower)) return true;
  if (/(^|\/)(character|characters|npc|npcs)(\/|$)/.test(pathLower)) return true;
  return false;
}

function parseCatalogJson(raw) {
  const results = [];
  const seen = new Set();

  function pushEntry(pathVal, categoryVal, nameVal) {
    const path = normalizeModelPath(pathVal);
    if (!path || !/\.(glb|gltf)(\?.*)?$/i.test(path)) return;
    if (seen.has(path)) return;

    const category = formatCategoryLabel(categoryVal || inferCategoryFromPath(path));
    if (isExcludedCharacterAsset(category, path)) return;

    seen.add(path);
    const name = cleanDisplayName(path, nameVal);
    results.push({ name, category, path });
  }

  function walk(node, inheritedCategory = null) {
    if (!node) return;

    if (typeof node === 'string') {
      pushEntry(node, inheritedCategory);
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string') {
          pushEntry(item, inheritedCategory);
        } else if (item && typeof item === 'object') {
          const itemPath = item.path || item.modelPath || item.file || item.url || item.src;
          if (itemPath) {
            pushEntry(
              itemPath,
              item.category || item.folder || item.group || inheritedCategory,
              item.name || item.label || item.id
            );
          } else {
            walk(item, item.category || item.name || inheritedCategory);
          }
        }
      }
      return;
    }

    if (typeof node === 'object') {
      if (Array.isArray(node.assets)) {
        walk(node.assets, inheritedCategory);
        return;
      }
      if (Array.isArray(node.models)) {
        walk(node.models, inheritedCategory);
        return;
      }
      if (Array.isArray(node.items)) {
        walk(node.items, inheritedCategory);
        return;
      }
      if (node.categories && typeof node.categories === 'object') {
        walk(node.categories, inheritedCategory);
        return;
      }

      const skipKeys = new Set(['version', 'generatedAt', 'total', 'count', 'basePath']);
      for (const [key, val] of Object.entries(node)) {
        if (skipKeys.has(key)) continue;
        walk(val, key);
      }
    }
  }

  walk(raw);
  return results;
}

function rebuildCategoryIndex() {
  const counts = new Map();
  counts.set('All', editorState.catalog.length);
  editorState.catalog.forEach((a) => {
    counts.set(a.category, (counts.get(a.category) || 0) + 1);
  });

  editorState.categoryCounts = counts;
  const priorityOrder = ['House', 'Landmarks', 'Crops'];
  const catNames = Array.from(counts.keys())
    .filter((c) => c !== 'All')
    .sort((a, b) => {
      const ia = priorityOrder.indexOf(a);
      const ib = priorityOrder.indexOf(b);
      if (ia !== -1 || ib !== -1) {
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      }
      return a.localeCompare(b);
    });
  editorState.categories = ['All', ...catNames];
}

function mergeCatalogEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return 0;

  const existingByNorm = new Set(
    editorState.catalog.map((item) => safeDecodeURI(normalizeModelPath(item.path)).toLowerCase())
  );

  let added = 0;
  for (const raw of entries) {
    if (!raw?.path) continue;
    const normPath = normalizeModelPath(raw.path);
    if (!/\.(glb|gltf)(\?.*)?$/i.test(normPath)) continue;

    const category = formatCategoryLabel(raw.category || inferCategoryFromPath(normPath));
    if (isExcludedCharacterAsset(category, normPath)) continue;

    const dedupeKey = safeDecodeURI(normPath).toLowerCase();
    if (existingByNorm.has(dedupeKey)) continue;

    existingByNorm.add(dedupeKey);
    editorState.catalog.push({
      name: cleanDisplayName(normPath, raw.name),
      category,
      path: normPath
    });
    added++;
  }

  return added;
}

function resolveGitHubRepoSlug() {
  try {
    const host = window.location.hostname || '';
    if (host.endsWith('.github.io')) {
      const owner = host.replace(/\.github\.io$/i, '');
      const repo = (window.location.pathname || '').split('/').filter(Boolean)[0];
      if (owner && repo) return `${owner}/${repo}`;
    }
  } catch {
    // Fallback to default repo slug
  }
  return DEFAULT_GITHUB_REPO;
}

async function fetchGitHubFolderModels(repoSlug, folder, category) {
  const apiUrl = `https://api.github.com/repos/${repoSlug}/contents/${encodeURI(folder)}`;
  const res = await fetch(apiUrl, {
    headers: { Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const items = await res.json();
  if (!Array.isArray(items)) return [];

  const found = [];
  for (const entry of items) {
    if (entry?.type === 'file' && typeof entry.path === 'string' && /\.(glb|gltf)$/i.test(entry.path)) {
      found.push({
        name: cleanDisplayName(entry.path),
        category,
        path: normalizeModelPath(entry.path)
      });
    }
  }
  return found;
}

/**
 * Lazily discovers newly pushed models in assets/landmarks/ (e.g. Village Market, Windmill,
 * Tower, Lighthouse) and assets/crops/ when Build Mode is opened, so they appear in the left
 * editable bar even if asset_catalog.json hasn't been regenerated yet.
 * Never downloads .glb binaries until a row is visible or clicked.
 */
async function syncExtraGitHubAssetFolders(force = false) {
  if (force) {
    editorState.extraFoldersSynced = false;
    editorState.extraFoldersSyncPromise = null;
    try {
      window.sessionStorage.removeItem(EXTRA_FOLDERS_CACHE_KEY);
    } catch {
      // Ignore sessionStorage errors
    }
  }
  if (editorState.extraFoldersSynced) return 0;
  if (editorState.extraFoldersSyncPromise) return editorState.extraFoldersSyncPromise;

  editorState.extraFoldersSyncPromise = (async () => {
    let discovered = [];

    // 1. Check session cache first (unless forced refresh) to avoid unnecessary GitHub API calls
    if (!force) {
      try {
        const cachedRaw = window.sessionStorage.getItem(EXTRA_FOLDERS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (Array.isArray(cached) && cached.length > 0) {
            discovered = cached;
          }
        }
      } catch {
        // Ignore sessionStorage errors
      }
    }

    // 2. If not cached yet, query lightweight GitHub folder metadata (JSON only, no .glb binaries)
    if (discovered.length === 0) {
      const repoSlug = resolveGitHubRepoSlug();
      const results = await Promise.allSettled(
        EXTRA_GITHUB_FOLDERS.map(({ folder, category }) =>
          fetchGitHubFolderModels(repoSlug, folder, category)
        )
      );

      for (const r of results) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          discovered.push(...r.value);
        }
      }

      if (discovered.length > 0) {
        try {
          window.sessionStorage.setItem(EXTRA_FOLDERS_CACHE_KEY, JSON.stringify(discovered));
        } catch {
          // Ignore sessionStorage write errors
        }
      }
    }

    editorState.extraFoldersSynced = true;
    const added = mergeCatalogEntries(discovered);
    if (added > 0) {
      rebuildCategoryIndex();
      renderCategoryControls();
      if (editorState.active && editorState.drawerTab === 'assets') {
        renderAssetList();
      }
      console.info(`[Sunrail Editor] Auto-discovered ${added} newly added model(s) from GitHub (Landmarks & Crops).`);
    }
    return added;
  })();

  return editorState.extraFoldersSyncPromise;
}

async function loadAssetCatalog({ bustCache = false } = {}) {
  const fetchUrl = bustCache ? `${CATALOG_URL}?t=${Date.now()}` : CATALOG_URL;
  try {
    const res = await fetch(fetchUrl, { cache: bustCache ? 'no-store' : 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const parsed = parseCatalogJson(json);

    if (parsed.length === 0) {
      throw new Error('Catalog JSON parsed to 0 non-character .glb/.gltf models');
    }

    editorState.catalog = parsed;
    console.info(`[Sunrail Editor] Loaded ${parsed.length} buildable 3D models (coherent world scale active).`);
  } catch (err) {
    console.warn(`[Sunrail Editor] Using fallback catalog (${err.message}).`);
    if (editorState.catalog.length === 0) {
      editorState.catalog = [...FALLBACK_CATALOG];
    }
  }

  // Always guarantee verified Tiny Treats & Landmarks assets are selectable (strictly lazy-loaded)
  mergeCatalogEntries(BUILTIN_LANDMARK_ASSETS);
  rebuildCategoryIndex();
  renderCategoryControls();

  // Strictly lazy: only populate asset DOM / observe thumbnails if Build Mode is already open
  if (editorState.active && editorState.drawerTab === 'assets') {
    renderAssetList();
  }
}

export async function refreshAssetCatalog() {
  const btn = editorState.ui.btnRefreshAssets;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Refreshing...';
  }
  updateStatusBanner('Refreshing ./data/asset_catalog.json...');
  try {
    await loadAssetCatalog({ bustCache: true });
    await syncExtraGitHubAssetFolders(true);
    if (!editorState.categories.includes(editorState.selectedCategory)) {
      editorState.selectedCategory = 'All';
    }
    renderCategoryControls();
    if (editorState.active && editorState.drawerTab === 'assets') {
      renderAssetList();
    }
    updateStatusBanner(`Catalog refreshed (${editorState.catalog.length} buildable models)`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '↻ Refresh Assets';
    }
  }
}

/* =========================================================
   GLTFLoader Cache, Pack PNG Fallback & True-Color Materials
   ========================================================= */

function createFallbackMesh(label = 'Model') {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 2.0, 2.0),
    new THREE.MeshStandardMaterial({ color: 0xe38c67, roughness: 0.78, flatShading: true })
  );
  mesh.position.y = 1.0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  group.userData.fallbackLabel = label;
  return group;
}

function isTextureUsable(tex) {
  if (!tex) return false;
  const img = tex.image;
  if (!img) return false;
  if (typeof img.naturalWidth === 'number') {
    return img.naturalWidth > 0 && img.naturalHeight > 0;
  }
  if (typeof img.width === 'number') {
    return img.width > 0 && img.height > 0;
  }
  return true;
}

async function normalizeModelMaterials(root, modelPath) {
  const packRule = getPackColormapRule(modelPath);
  let needsPackFallback = false;

  root.traverse((child) => {
    if (!child.isMesh) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (!isTextureUsable(mat.map)) {
        needsPackFallback = true;
      }
    }
  });

  const packTexture = needsPackFallback && packRule
    ? await loadPackColormapTexture(packRule.texturePath)
    : null;

  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;

    const hasVertexColors = Boolean(child.geometry?.attributes?.color);
    const hasUVs = Boolean(child.geometry?.attributes?.uv);

    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((mat) => {
      if (!mat) return;

      if (hasVertexColors && 'vertexColors' in mat) {
        mat.vertexColors = true;
      }

      if (isTextureUsable(mat.map)) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.needsUpdate = true;
      } else {
        if (mat.map) {
          const key = `${modelPath}::broken-map`;
          if (!loggedMissingResources.has(key)) {
            loggedMissingResources.add(key);
            console.warn(`[Sunrail Editor] Missing/broken texture on "${modelPath}" — assigning fallback.`);
          }
          mat.map = null;
        }

        if (packTexture && hasUVs && 'map' in mat) {
          mat.map = packTexture;
          if (mat.color) {
            mat.color.setHex(0xffffff);
          }
        } else if (!hasVertexColors && mat.color && mat.color.r === 0 && mat.color.g === 0 && mat.color.b === 0) {
          mat.color.setHex(0xd6c7b2);
        }
      }

      if (mat.emissiveMap) {
        if (isTextureUsable(mat.emissiveMap)) {
          mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
          mat.emissiveMap.needsUpdate = true;
        } else {
          mat.emissiveMap = null;
        }
      }

      if (mat.isMeshStandardMaterial && !mat.metalnessMap && mat.metalness > 0.85 && mat.roughness > 0.65) {
        mat.metalness = 0.15;
      }

      mat.needsUpdate = true;
    });
  });
}

function trimModelCacheIfNeeded() {
  if (modelCache.size <= MAX_CACHED_TEMPLATES) return;

  const protectedUrls = new Set();
  if (editorState.activeAsset) {
    protectedUrls.add(encodeURI(safeDecodeURI(normalizeModelPath(editorState.activeAsset.path))));
  }
  editorState.placedItems.forEach((p) => {
    protectedUrls.add(encodeURI(safeDecodeURI(normalizeModelPath(p.modelPath))));
  });

  for (const key of modelCache.keys()) {
    if (modelCache.size <= MAX_CACHED_TEMPLATES - 20) break;
    if (!protectedUrls.has(key)) {
      modelCache.delete(key);
    }
  }
}

function loadModelTemplate(modelPath) {
  const normalized = normalizeModelPath(modelPath);
  const url = encodeURI(safeDecodeURI(normalized));
  if (modelCache.has(url)) {
    return modelCache.get(url);
  }

  trimModelCacheIfNeeded();

  const promise = Promise.resolve(MeshoptDecoder?.ready).catch(() => {}).then(() => new Promise((resolve) => {
    loader.load(
      url,
      async (gltf) => {
        const root = new THREE.Group();
        const model = gltf.scene || gltf.scenes?.[0];

        if (!model) {
          resolve(createFallbackMesh(normalized));
          return;
        }

        // Normalize real-world scale + ground pivot cleanly at (0, 0, 0)
        normalizeModelWorldScale(model, normalized);
        await normalizeModelMaterials(model, normalized);
        root.add(model);
        resolve(root);
      },
      undefined,
      (err) => {
        console.warn(`[Sunrail Editor] Failed to load "${normalized}":`, err?.message || err);
        resolve(createFallbackMesh(normalized));
      }
    );
  }));

  modelCache.set(url, promise);
  return promise;
}

function instantiateFromTemplate(template) {
  return template.clone(true);
}

function createGhostFromTemplate(template) {
  const ghost = template.clone(true);
  ghost.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    child.castShadow = false;
    child.receiveShadow = false;

    const toGhostMat = (srcMat) => {
      const m = srcMat.clone();
      m.transparent = true;
      m.opacity = 0.54;
      m.depthWrite = false;
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      if ('emissive' in m && m.emissive) {
        m.emissive = new THREE.Color(0x2c6e5b);
        m.emissiveIntensity = 0.3;
      }
      m.needsUpdate = true;
      return m;
    };

    child.material = Array.isArray(child.material)
      ? child.material.map(toGhostMat)
      : toGhostMat(child.material);
  });
  return ghost;
}

/* =========================================================
   Auto-Load ./data/town_layout.json (Placements + Terrain Overrides)
   ========================================================= */

function parseVec3(val, fallback = 0) {
  if (Array.isArray(val)) {
    return {
      x: Number(val[0]) || fallback,
      y: Number(val[1]) || fallback,
      z: Number(val[2]) || fallback
    };
  }
  if (val && typeof val === 'object') {
    return {
      x: Number(val.x) || fallback,
      y: Number(val.y) || fallback,
      z: Number(val.z) || fallback
    };
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return { x: val, y: val, z: val };
  }
  return { x: fallback, y: fallback, z: fallback };
}

function loadSavedTerrainOverrides(layoutObj) {
  if (layoutObj?.terrainOverrides && typeof layoutObj.terrainOverrides === 'object') {
    applyTerrainOverrides(layoutObj.terrainOverrides);
    return;
  }
  try {
    const raw = window.localStorage.getItem(TERRAIN_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        applyTerrainOverrides(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistTerrainOverridesLocal() {
  try {
    window.localStorage.setItem(TERRAIN_SAVE_KEY, JSON.stringify(getTerrainOverrides()));
  } catch {
    // Ignore storage write errors
  }
}

function ensureFountainRestored(overridesObj) {
  if (!overridesObj || typeof overridesObj !== 'object') return overridesObj;
  if (overridesObj.landmark_fountain?.deleted) {
    const cleaned = { ...overridesObj };
    delete cleaned.landmark_fountain;
    console.info('[Sunrail Editor] Restored accidentally deleted Town Fountain at Center Plaza (-1, 0.06, 2).');
    return cleaned;
  }
  return overridesObj;
}

function applyTinyTreatsDefaultClocktowerDelete(overridesObj, layoutObj) {
  const next = { ...(overridesObj && typeof overridesObj === 'object' ? overridesObj : {}) };
  // Replace procedural brick clocktower with editable Tiny Treats bell tower.glb by default
  if (!layoutObj?.tinyTreatsSeeded && !next.landmark_clocktower) {
    next.landmark_clocktower = { deleted: true };
  }
  return next;
}

function loadSavedBuiltinOverrides(layoutObj) {
  const hasBuiltin = layoutObj?.builtinOverrides && typeof layoutObj.builtinOverrides === 'object';
  const hasLegacy = layoutObj?.landmarkOverrides && typeof layoutObj.landmarkOverrides === 'object';
  if (hasBuiltin || hasLegacy) {
    const cleanBuiltin = applyTinyTreatsDefaultClocktowerDelete(
      ensureFountainRestored(layoutObj.builtinOverrides || {}),
      layoutObj
    );
    const cleanLegacy = ensureFountainRestored(layoutObj.landmarkOverrides || null);
    applyBuiltinOverrides(cleanBuiltin, cleanLegacy);
    persistBuiltinOverridesLocal();
    return;
  }
  let mergedLocal = {};
  try {
    const raw = window.localStorage.getItem(BUILTINS_SAVE_KEY) || window.localStorage.getItem(LEGACY_LANDMARKS_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        mergedLocal = ensureFountainRestored(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  applyBuiltinOverrides(applyTinyTreatsDefaultClocktowerDelete(mergedLocal, layoutObj));
  persistBuiltinOverridesLocal();
}

function persistBuiltinOverridesLocal() {
  try {
    window.localStorage.setItem(BUILTINS_SAVE_KEY, JSON.stringify(getBuiltinOverrides()));
  } catch {
    // Ignore storage write errors
  }
}

function loadSavedTerrainSculptData(layoutObj) {
  if (layoutObj?.terrainSculptData && typeof layoutObj.terrainSculptData === 'object') {
    applyTerrainSculptData(layoutObj.terrainSculptData);
    return;
  }
  try {
    const raw = window.localStorage.getItem(SCULPT_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        applyTerrainSculptData(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function updateSculptVertexCountUI() {
  if (editorState.ui.sculptVertCount) {
    editorState.ui.sculptVertCount.textContent = String(getSculptedVertexCount());
  }
}

function persistTerrainSculptLocal() {
  updateSculptVertexCountUI();
  try {
    window.localStorage.setItem(SCULPT_SAVE_KEY, JSON.stringify(getTerrainSculptData()));
  } catch {
    // Ignore storage write errors
  }
}

function loadSavedSurfaceTextures(layoutObj) {
  if (layoutObj?.surfaceTextures && typeof layoutObj.surfaceTextures === 'object') {
    applySurfaceTextures(layoutObj.surfaceTextures);
    return;
  }
  try {
    const raw = window.localStorage.getItem(SURFACES_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        applySurfaceTextures(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistSurfaceTexturesLocal() {
  try {
    window.localStorage.setItem(SURFACES_SAVE_KEY, JSON.stringify(getSurfaceTextures()));
  } catch {
    // Ignore storage write errors
  }
}

function loadSavedRoleOverrides() {
  try {
    const raw = window.localStorage.getItem(ROLE_OVERRIDES_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

function persistRoleOverridesLocal() {
  try {
    const map = {};
    for (const item of editorState.placedItems) {
      if (item.role) map[item.id] = item.role;
    }
    window.localStorage.setItem(ROLE_OVERRIDES_SAVE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

async function autoloadTownLayout() {
  let layout = gameData.townLayout;

  if (!layout || (!Array.isArray(layout) && !Array.isArray(layout.placements))) {
    try {
      const res = await fetch(LAYOUT_URL, { cache: 'no-cache' });
      if (res.ok) {
        layout = await res.json();
        gameData.townLayout = layout;
      }
    } catch (err) {
      console.warn('[Sunrail Editor] Could not fetch town_layout.json for autoload:', err.message);
    }
  }

  // Apply terrainOverrides, terrainSculptData, builtinOverrides & surfaceTextures before loading placements
  loadSavedTerrainOverrides(layout);
  loadSavedTerrainSculptData(layout);
  loadSavedBuiltinOverrides(layout);
  loadSavedSurfaceTextures(layout);
  syncTerrainControlsUI();
  syncSurfaceControlsUI();
  updateSculptVertexCountUI();

  const rawPlacements = Array.isArray(layout) ? layout : (Array.isArray(layout?.placements) ? layout.placements : []);
  const placements = [...rawPlacements];

  // Non-destructively ensure the 4 new Tiny Treats buildings are present & editable
  // without wiping any of the user's existing placements in town_layout.json
  if (!layout?.tinyTreatsSeeded) {
    const existingPaths = new Set(
      placements.map((p) => safeDecodeURI(normalizeModelPath(p?.modelPath || p?.path || '')).toLowerCase())
    );
    let seededCount = 0;
    for (const seed of TINY_TREATS_SEED_PLACEMENTS) {
      const key = safeDecodeURI(normalizeModelPath(seed.modelPath)).toLowerCase();
      if (!existingPaths.has(key)) {
        placements.push(seed);
        existingPaths.add(key);
        seededCount++;
      }
    }
    if (seededCount > 0) {
      console.info(`[Sunrail Editor] Auto-merged ${seededCount} editable Tiny Treats building(s) onto existing town_layout.json.`);
    }
  }

  if (placements.length === 0) {
    console.info('[Sunrail Editor] town_layout.json has 0 starter placements; island ready.');
    return;
  }

  const loadTasks = placements.map(async (entry, idx) => {
    const rawPath = entry?.modelPath || entry?.path;
    if (!rawPath) return null;

    const pos = parseVec3(entry.position, 0);
    const modelPath = normalizeModelPath(rawPath);
    const distToFountain = Math.hypot(pos.x - (-1.0), pos.z - 2.0);
    const isMonkeyModel = /(monkey|ape|chimp|gorilla)/i.test(`${modelPath} ${entry.name || ''}`);

    // Remove the monkey / stray prop occupying the center plaza Fountain spot (-1, 2)
    if (isMonkeyModel || (distToFountain < 2.8 && pos.y < 2.5)) {
      console.info(`[Sunrail Editor] Removed "${cleanDisplayName(modelPath, entry.name)}" from Center Plaza Fountain spot.`);
      return null;
    }

    const template = await loadModelTemplate(modelPath);
    const placedObj = instantiateFromTemplate(template);
    const rot = parseVec3(entry.rotation, 0);
    const scl = parseVec3(entry.scale, 1);

    const id = entry.id || `starter_${idx + 1}`;
    placedObj.position.set(round3(pos.x), round3(pos.y), round3(pos.z));
    placedObj.rotation.set(round3(rot.x), round3(rot.y), round3(rot.z));
    placedObj.scale.set(
      clamp(round3(scl.x || 1), 0.05, 20),
      clamp(round3(scl.y || 1), 0.05, 20),
      clamp(round3(scl.z || 1), 0.05, 20)
    );
    const localRoleMap = loadSavedRoleOverrides();
    const resolvedRole = typeof entry.role === 'string' && entry.role
      ? entry.role
      : (typeof localRoleMap[id] === 'string' ? localRoleMap[id] : '');

    placedObj.userData.placementId = id;
    placedObj.userData.modelPath = modelPath;
    if (resolvedRole) placedObj.userData.buildingRole = resolvedRole;

    editorState.placedGroup.add(placedObj);
    registerWalkableStructure(placedObj, modelPath);
    return {
      id,
      name: cleanDisplayName(modelPath, entry.name),
      modelPath,
      role: resolvedRole,
      object: placedObj
    };
  });

  const loaded = (await Promise.all(loadTasks)).filter(Boolean);
  editorState.placedItems.push(...loaded);
  editorState.nextIdCounter = Math.max(editorState.nextIdCounter, editorState.placedItems.length + 1);
  updatePlacedCount();
  console.info(`[Sunrail Editor] Auto-loaded ${loaded.length} placements & terrain settings from ./data/town_layout.json.`);
  notifyLayoutChanged('autoload');
}

/* =========================================================
   Lightweight Cached Asset Thumbnail Previews (Left Bar)
   ========================================================= */

function ensureThumbRenderer() {
  if (!editorState.active) return false;
  if (thumbRenderer) return true;
  try {
    thumbRenderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'low-power'
    });
    thumbRenderer.setSize(88, 88);
    thumbRenderer.setPixelRatio(1);
    thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    thumbRenderer.toneMapping = THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping;
    thumbRenderer.toneMappingExposure = 1.05;

    thumbScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xc4ecff, 0x8ea672, 1.25);
    const key = new THREE.DirectionalLight(0xfff4dc, 1.45);
    key.position.set(4, 7, 5);
    const fill = new THREE.DirectionalLight(0xcbe8ff, 0.55);
    fill.position.set(-4, 3, -3);
    thumbScene.add(hemi, key, fill);

    thumbCamera = new THREE.PerspectiveCamera(34, 1, 0.05, 250);
    return true;
  } catch (err) {
    console.warn('[Sunrail Editor] Thumbnail preview renderer unavailable:', err?.message || err);
    return false;
  }
}

async function renderAssetThumbnail(modelPath) {
  if (!editorState.active) return null;
  const key = normalizeModelPath(modelPath);
  if (thumbCache.has(key)) return thumbCache.get(key);
  if (!ensureThumbRenderer()) return null;

  const template = await loadModelTemplate(key);
  const previewObj = template.clone(true);
  thumbScene.add(previewObj);

  previewObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(previewObj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.5);
  const dist = maxDim * 1.95;

  thumbCamera.near = Math.max(0.01, maxDim * 0.04);
  thumbCamera.far = maxDim * 25;
  thumbCamera.position.set(center.x + dist * 0.72, center.y + dist * 0.52, center.z + dist * 0.76);
  thumbCamera.lookAt(center);
  thumbCamera.updateProjectionMatrix();

  thumbRenderer.clear();
  thumbRenderer.render(thumbScene, thumbCamera);
  const dataUrl = thumbRenderer.domElement.toDataURL('image/png');

  thumbScene.remove(previewObj);
  thumbCache.set(key, dataUrl);
  return dataUrl;
}

function enqueueThumbnail(asset, thumbEl) {
  if (!editorState.active || editorState.drawerTab !== 'assets') return;
  const key = normalizeModelPath(asset.path);
  if (thumbCache.has(key)) {
    applyThumbImage(thumbEl, thumbCache.get(key));
    return;
  }
  if (thumbQueuedKeys.has(key)) return;
  thumbQueuedKeys.add(key);
  thumbQueue.push({ key, asset, thumbEl });
  if (!thumbProcessing) {
    processThumbQueue();
  }
}

function applyThumbImage(thumbEl, dataUrl) {
  if (!thumbEl || !thumbEl.isConnected || !dataUrl) return;
  thumbEl.classList.add('is-loaded');
  thumbEl.innerHTML = `<img src="${dataUrl}" alt="" decoding="async" />`;
}

async function processThumbQueue() {
  if (thumbProcessing) return;
  thumbProcessing = true;

  while (thumbQueue.length > 0 && editorState.active && editorState.drawerTab === 'assets') {
    const job = thumbQueue.shift();
    thumbQueuedKeys.delete(job.key);

    if (!job.thumbEl || !job.thumbEl.isConnected) continue;

    try {
      const dataUrl = await renderAssetThumbnail(job.asset.path);
      if (dataUrl) applyThumbImage(job.thumbEl, dataUrl);
    } catch {
      // Keep placeholder cleanly if preview fails
    }

    await new Promise((r) => window.setTimeout(r, 26));
  }

  thumbProcessing = false;
}

function setupThumbObserver() {
  if (thumbObserver) thumbObserver.disconnect();
  if (!editorState.ui.assetList || typeof IntersectionObserver === 'undefined') return;

  thumbObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const btn = entry.target;
        const thumbEl = btn.querySelector('.asset-thumb');
        const assetPath = btn.dataset.assetPath;
        if (assetPath && thumbEl) {
          enqueueThumbnail({ path: assetPath }, thumbEl);
        }
        thumbObserver.unobserve(btn);
      }
    },
    {
      root: editorState.ui.assetList,
      rootMargin: '90px 0px'
    }
  );
}

/* =========================================================
   Ghost Preview, Placement & Selection
   ========================================================= */

function clearGhost() {
  if (editorState.ghostGroup && townContext.scene) {
    townContext.scene.remove(editorState.ghostGroup);
  }
  editorState.ghostGroup = null;
}

async function startPlacingAsset(asset) {
  editorState.activeAsset = asset;
  editorState.mode = 'place';
  editorState.ghostRotationY = 0;
  editorState.ghostScale = 1;
  editorState.ghostYOffset = 0;
  selectPlacedItem(null);
  clearGhost();
  updateStatusBanner(`Loading ${asset.name}...`);
  renderAssetList();

  const template = await loadModelTemplate(asset.path);
  if (!editorState.active || editorState.mode !== 'place' || editorState.activeAsset?.path !== asset.path) {
    return;
  }

  const ghost = createGhostFromTemplate(template);
  ghost.visible = false;
  townContext.scene.add(ghost);
  editorState.ghostGroup = ghost;

  updateStatusBanner(`Place: ${asset.name} — tap island to place · Q/E rotate · +/- scale`);
  updateInspectorUI();
}

function enterSelectMode() {
  clearGhost();
  editorState.activeAsset = null;
  editorState.mode = 'select';
  updateStatusBanner('Select Mode — tap any placed object to edit, or pick an asset');
  renderAssetList();
  updateInspectorUI();
}

function placeAtPoint(point) {
  if (!editorState.activeAsset) return;
  const asset = editorState.activeAsset;

  loadModelTemplate(asset.path).then((template) => {
    const placedObj = instantiateFromTemplate(template);
    const id = `obj_${Date.now().toString(36)}_${editorState.nextIdCounter++}`;

    placedObj.position.set(
      round3(point.x),
      round3(point.y + editorState.ghostYOffset),
      round3(point.z)
    );
    placedObj.rotation.set(0, editorState.ghostRotationY, 0);
    placedObj.scale.setScalar(editorState.ghostScale);
    placedObj.userData.placementId = id;
    placedObj.userData.modelPath = asset.path;

    editorState.placedGroup.add(placedObj);
    registerWalkableStructure(placedObj, asset.path);

    const record = {
      id,
      name: asset.name,
      modelPath: asset.path,
      role: '',
      object: placedObj
    };
    editorState.placedItems.push(record);
    updatePlacedCount();
    notifyLayoutChanged('place');
  });
}

function selectPlacedItem(record) {
  editorState.selectedItem = record;
  if (editorState.mode === 'move' && !record) {
    editorState.mode = 'select';
  }

  if (editorState.selectionBox && townContext.scene) {
    townContext.scene.remove(editorState.selectionBox);
    editorState.selectionBox.geometry?.dispose();
    editorState.selectionBox = null;
  }

  if (record && townContext.scene) {
    const box = new THREE.BoxHelper(record.object, 0xffe066);
    townContext.scene.add(box);
    editorState.selectionBox = box;
    updateStatusBanner(`Selected: ${record.name}`);
  }

  updateInspectorUI();
}

function refreshSelectionBox() {
  if (editorState.selectionBox && editorState.selectedItem) {
    editorState.selectionBox.update();
  }
}

function mutateSelected({ dRotY = 0, dScale = 0, dX = 0, dY = 0, dZ = 0, resetY = false } = {}) {
  const target = editorState.mode === 'place' ? editorState.ghostGroup : editorState.selectedItem?.object;
  if (!target) return;

  if (dRotY !== 0) {
    if (editorState.mode === 'place') {
      editorState.ghostRotationY = normalizeAngle(editorState.ghostRotationY + dRotY);
      target.rotation.y = editorState.ghostRotationY;
    } else {
      target.rotation.y = normalizeAngle(target.rotation.y + dRotY);
    }
  }

  if (dScale !== 0) {
    const currentScale = editorState.mode === 'place' ? editorState.ghostScale : target.scale.x;
    const nextScale = clamp(round3(currentScale + dScale), 0.15, 6.0);
    if (editorState.mode === 'place') {
      editorState.ghostScale = nextScale;
    }
    target.scale.setScalar(nextScale);
  }

  if (resetY) {
    if (editorState.mode === 'place') {
      editorState.ghostYOffset = 0;
    } else {
      const groundHit = raycastDownToGround(target.position.x, target.position.z);
      target.position.y = groundHit !== null ? round3(groundHit) : 0;
    }
  } else if (dY !== 0) {
    if (editorState.mode === 'place') {
      editorState.ghostYOffset = round3(editorState.ghostYOffset + dY);
    } else {
      target.position.y = round3(target.position.y + dY);
    }
  }

  if ((dX !== 0 || dZ !== 0) && editorState.mode !== 'place') {
    const wp = new THREE.Vector3();
    target.getWorldPosition(wp);
    wp.x = round3(wp.x + dX);
    wp.z = round3(wp.z + dZ);
    setObjectWorldPosition(target, wp);
  }

  if (editorState.selectedItem?.isBuiltinEditable) {
    persistBuiltinOverridesLocal();
  }

  refreshSelectionBox();
  updateInspectorUI();
}

function deleteSelected() {
  const item = editorState.selectedItem;
  if (!item) return;

  if (item.isBuiltinEditable) {
    setBuiltinDeleted(item.id, true);
    persistBuiltinOverridesLocal();
    selectPlacedItem(null);
    updateStatusBanner(`Deleted: ${item.name} (saved in builtinOverrides)`);
    return;
  }

  unregisterWalkableStructure(item.object);
  editorState.placedGroup.remove(item.object);
  editorState.placedItems = editorState.placedItems.filter((p) => p.id !== item.id);
  selectPlacedItem(null);
  updatePlacedCount();
  updateStatusBanner('Object deleted');
  notifyLayoutChanged('delete');
}

/* =========================================================
   Raycasting & Pointer Interaction
   ========================================================= */

function updatePointerNDC(clientX, clientY) {
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
}

function isObjectVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function isDescendantOf(obj, ancestor) {
  if (!ancestor) return false;
  let cur = obj;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

function raycastGround(clientX, clientY, excludeRoot = null) {
  if (!townContext.camera || !townContext.groundMeshes?.length) return null;
  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);
  const validHit = hits.find(
    (h) => isObjectVisibleInHierarchy(h.object) && !isDescendantOf(h.object, excludeRoot)
  );
  return validHit ? validHit.point : null;
}

function getMoveTargetPoint(clientX, clientY, item) {
  if (!item?.object) return null;
  const obj = item.object;
  const worldPos = new THREE.Vector3();
  obj.getWorldPosition(worldPos);
  const planeY = Number.isFinite(editorState.movePlaneY) ? editorState.movePlaneY : worldPos.y;

  // Water/bridge/pier structures or Lock-Y mode glide smoothly on a horizontal plane over both land & ocean
  const isWaterBound =
    item.id === 'landmark_seaplane' ||
    item.id === 'struct_harbor_pier' ||
    item.id === 'struct_bridge_upper' ||
    item.id === 'struct_bridge_lower' ||
    item.id === 'struct_stone_viaduct';

  if (editorState.moveLockY || isWaterBound) {
    const planePt = raycastHorizontalPlane(clientX, clientY, planeY);
    if (planePt) {
      planePt.y = planeY;
      return planePt;
    }
  }

  // Otherwise raycast terrain excluding self, falling back seamlessly to horizontal plane over ocean
  const groundPt = raycastGround(clientX, clientY, obj);
  if (groundPt) return groundPt;
  const fallbackPt = raycastHorizontalPlane(clientX, clientY, planeY);
  if (fallbackPt) fallbackPt.y = planeY;
  return fallbackPt;
}

function raycastDownToGround(x, z) {
  if (!townContext.groundMeshes?.length) return null;
  raycaster.set(new THREE.Vector3(x, 35, z), new THREE.Vector3(0, -1, 0));
  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);
  const validHit = hits.find((h) => isObjectVisibleInHierarchy(h.object));
  return validHit ? validHit.point.y : null;
}

function raycastPlacedObject(clientX, clientY) {
  if (!townContext.camera) return null;

  const activeBuiltins = getBuiltinEditables().filter((b) => !b.deleted && b.object.visible);
  const roots = [
    ...editorState.placedItems.map((p) => p.object),
    ...activeBuiltins.map((b) => b.object)
  ];
  if (roots.length === 0) return null;

  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  const hits = raycaster.intersectObjects(roots, true);
  if (hits.length === 0) return null;

  const firstVisible = hits.find((h) => isObjectVisibleInHierarchy(h.object));
  if (!firstVisible) return null;

  let cur = firstVisible.object;
  while (cur) {
    if (cur.userData?.placementId) {
      return editorState.placedItems.find((p) => p.id === cur.userData.placementId) || null;
    }
    if (cur.userData?.builtinId) {
      return activeBuiltins.find((b) => b.id === cur.userData.builtinId) || null;
    }
    cur = cur.parent;
  }
  return null;
}

function setObjectWorldPosition(obj, worldPt) {
  if (obj.parent) {
    const localPt = obj.parent.worldToLocal(worldPt.clone());
    obj.position.set(round3(localPt.x), round3(localPt.y), round3(localPt.z));
  } else {
    obj.position.set(round3(worldPt.x), round3(worldPt.y), round3(worldPt.z));
  }
  obj.updateMatrixWorld(true);
}

const BRUSH_MODE_COLORS = Object.freeze({
  raise: 0x3be87a,
  lower: 0xff7b54,
  smooth: 0x56ccf2,
  flatten: 0xffd166,
  bend: 0x2ef2e8
});

const _sculptDragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _sculptPlaneHit = new THREE.Vector3();

function isTerrainSculptActive() {
  return editorState.active && editorState.drawerTab === 'terrain' && editorState.sculptMode !== 'off';
}

function ensureSculptBrushRing() {
  if (editorState.sculptBrushRing) return editorState.sculptBrushRing;
  if (!townContext.scene) return null;

  const group = new THREE.Group();
  group.name = 'terrain-sculpt-brush-ring';
  group.visible = false;

  const outerGeo = new THREE.RingGeometry(0.9, 1.0, 40);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: BRUSH_MODE_COLORS.raise,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthTest: false
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);

  const fillGeo = new THREE.CircleGeometry(0.9, 40);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: BRUSH_MODE_COLORS.raise,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthTest: false
  });
  const innerFill = new THREE.Mesh(fillGeo, fillMat);

  group.add(innerFill, outerRing);
  group.renderOrder = 999;
  group.userData = { outerMat, fillMat };
  townContext.scene.add(group);
  editorState.sculptBrushRing = group;
  return group;
}

function updateBrushRingVisual(worldPt) {
  const ring = ensureSculptBrushRing();
  if (!ring) return;

  if (!isTerrainSculptActive() || !worldPt) {
    ring.visible = false;
    return;
  }

  const col = BRUSH_MODE_COLORS[editorState.sculptMode] ?? 0x3be87a;
  ring.userData.outerMat.color.setHex(col);
  ring.userData.fillMat.color.setHex(col);
  ring.scale.set(editorState.sculptRadius, 1, editorState.sculptRadius);
  ring.position.set(worldPt.x, worldPt.y + 0.18, worldPt.z);
  ring.visible = true;
}

function raycastHorizontalPlane(clientX, clientY, planeY) {
  if (!townContext.camera) return null;
  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  _sculptDragPlane.constant = -planeY;
  const hit = raycaster.ray.intersectPlane(_sculptDragPlane, _sculptPlaneHit);
  return hit ? _sculptPlaneHit.clone() : null;
}

function raycastSculptSurface(clientX, clientY) {
  if (!townContext.camera || !townContext.sculptMeshes?.length) return null;
  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  const targets = townContext.sculptMeshes.filter((s) => !s.yLocked && s.mesh.visible).map((s) => s.mesh);
  const hits = raycaster.intersectObjects(targets, false);
  return hits.length > 0 ? hits[0].point : null;
}

function endSculptStroke() {
  if (!editorState.isSculpting) return;
  editorState.isSculpting = false;
  editorState.sculptPointerId = null;
  editorState.sculptLastPlanePt = null;
  if (townContext.controls) {
    townContext.controls.enabled = true;
  }
  finalizeSculptStroke();
  persistTerrainSculptLocal();
  notifyLayoutChanged('sculpt');
}

function onCanvasPointerMove(e) {
  if (!editorState.active) return;

  // Live 3D Brush Sculptor Hover & Drag Stroke
  if (isTerrainSculptActive()) {
    if (editorState.isSculpting) {
      const planePt = raycastHorizontalPlane(e.clientX, e.clientY, editorState.sculptPlaneY);
      const surfacePt = editorState.sculptMode === 'bend' ? planePt : (raycastSculptSurface(e.clientX, e.clientY) || planePt);

      if (surfacePt) {
        let dragDeltaXZ = null;
        if (editorState.sculptMode === 'bend' && planePt && editorState.sculptLastPlanePt) {
          dragDeltaXZ = {
            x: planePt.x - editorState.sculptLastPlanePt.x,
            z: planePt.z - editorState.sculptLastPlanePt.z
          };
        }

        const effectiveMode = e.shiftKey && editorState.sculptMode === 'raise'
          ? 'lower'
          : (e.shiftKey && editorState.sculptMode === 'lower' ? 'raise' : editorState.sculptMode);
        sculptTerrainAt({
          mode: effectiveMode,
          worldPoint: surfacePt,
          dragDeltaXZ,
          radius: editorState.sculptRadius,
          strength: editorState.sculptStrength,
          flattenTargetY: editorState.sculptFlattenY
        });

        updateBrushRingVisual(surfacePt);
        if (planePt) editorState.sculptLastPlanePt = planePt;
      }
      return;
    }

    const hoverPt = raycastSculptSurface(e.clientX, e.clientY) || raycastGround(e.clientX, e.clientY);
    updateBrushRingVisual(hoverPt);
    return;
  } else if (editorState.sculptBrushRing) {
    editorState.sculptBrushRing.visible = false;
  }

  if (editorState.mode === 'place' && editorState.ghostGroup) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) {
      editorState.ghostGroup.visible = true;
      editorState.ghostGroup.position.set(
        round3(pt.x),
        round3(pt.y + editorState.ghostYOffset),
        round3(pt.z)
      );
      editorState.ghostGroup.rotation.y = editorState.ghostRotationY;
      editorState.ghostGroup.scale.setScalar(editorState.ghostScale);
    } else {
      editorState.ghostGroup.visible = false;
    }
  } else if (editorState.mode === 'move' && editorState.selectedItem) {
    const pt = getMoveTargetPoint(e.clientX, e.clientY, editorState.selectedItem);
    if (pt) {
      setObjectWorldPosition(editorState.selectedItem.object, pt);
      refreshSelectionBox();
      updateInspectorUI();
    }
  }
}

function onCanvasPointerDown(e) {
  if (!editorState.active || e.button !== 0) return;

  if (isTerrainSculptActive()) {
    const hitPt = raycastSculptSurface(e.clientX, e.clientY) || raycastGround(e.clientX, e.clientY);
    if (!hitPt) return;

    // Temporarily pause OrbitControls so dragging sculpts terrain smoothly
    if (townContext.controls) {
      townContext.controls.enabled = false;
    }

    // Save undo snapshot (capped at 15 strokes to stay memory-light)
    editorState.sculptUndoStack.push(getTerrainSculptData());
    if (editorState.sculptUndoStack.length > 15) {
      editorState.sculptUndoStack.shift();
    }
    if (editorState.ui.sculptUndoBtn) {
      editorState.ui.sculptUndoBtn.disabled = false;
    }

    editorState.isSculpting = true;
    editorState.sculptPointerId = e.pointerId;
    editorState.sculptFlattenY = hitPt.y;
    editorState.sculptPlaneY = hitPt.y;
    editorState.sculptLastPlanePt = raycastHorizontalPlane(e.clientX, e.clientY, hitPt.y) || hitPt.clone();

    updateBrushRingVisual(hitPt);

    if (editorState.sculptMode !== 'bend') {
      sculptTerrainAt({
        mode: editorState.sculptMode,
        worldPoint: hitPt,
        radius: editorState.sculptRadius,
        strength: editorState.sculptStrength,
        flattenTargetY: editorState.sculptFlattenY
      });
    }
    return;
  }

  editorState.isPointerDown = true;
  editorState.pointerDownPos = { x: e.clientX, y: e.clientY };
}

function onCanvasPointerUp(e) {
  if (!editorState.active) return;

  if (editorState.isSculpting) {
    endSculptStroke();
    return;
  }

  if (!editorState.isPointerDown) return;
  editorState.isPointerDown = false;

  const dx = e.clientX - editorState.pointerDownPos.x;
  const dy = e.clientY - editorState.pointerDownPos.y;
  if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
    return;
  }

  if (editorState.mode === 'place' && editorState.activeAsset) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) placeAtPoint(pt);
    return;
  }

  if (editorState.mode === 'move' && editorState.selectedItem) {
    const pt = getMoveTargetPoint(e.clientX, e.clientY, editorState.selectedItem);
    if (pt) {
      setObjectWorldPosition(editorState.selectedItem.object, pt);
      refreshSelectionBox();
      if (editorState.selectedItem.isBuiltinEditable) {
        persistBuiltinOverridesLocal();
      }
    }
    editorState.mode = 'select';
    updateStatusBanner(`Moved: ${editorState.selectedItem.name}`);
    updateInspectorUI();
    notifyLayoutChanged('move');
    return;
  }

  const hitItem = raycastPlacedObject(e.clientX, e.clientY);
  selectPlacedItem(hitItem);
  if (!hitItem) {
    updateStatusBanner('Select Mode — tap any object, landmark, or structure to edit');
  }
}

function onKeyDown(e) {
  if (!editorState.active) return;

  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const key = e.key.toLowerCase();
  if (key === 'q') {
    e.preventDefault();
    mutateSelected({ dRotY: -Math.PI / 12 });
  } else if (key === 'e') {
    e.preventDefault();
    mutateSelected({ dRotY: Math.PI / 12 });
  } else if (e.key === '+' || e.key === '=') {
    e.preventDefault();
    mutateSelected({ dScale: 0.1 });
  } else if (e.key === '-' || e.key === '_') {
    e.preventDefault();
    mutateSelected({ dScale: -0.1 });
  } else if (key === 'r') {
    e.preventDefault();
    mutateSelected({ dY: 0.25 });
  } else if (key === 'f') {
    e.preventDefault();
    mutateSelected({ dY: -0.25 });
  } else if (e.key === 'ArrowLeft' && editorState.selectedItem) {
    e.preventDefault();
    mutateSelected({ dX: e.shiftKey ? -0.1 : -0.5 });
  } else if (e.key === 'ArrowRight' && editorState.selectedItem) {
    e.preventDefault();
    mutateSelected({ dX: e.shiftKey ? 0.1 : 0.5 });
  } else if (e.key === 'ArrowUp' && editorState.selectedItem) {
    e.preventDefault();
    mutateSelected({ dZ: e.shiftKey ? -0.1 : -0.5 });
  } else if (e.key === 'ArrowDown' && editorState.selectedItem) {
    e.preventDefault();
    mutateSelected({ dZ: e.shiftKey ? 0.1 : 0.5 });
  } else if ((key === 'delete' || key === 'backspace') && editorState.selectedItem) {
    e.preventDefault();
    deleteSelected();
  } else if (key === 'escape') {
    e.preventDefault();
    if (editorState.mode === 'place' || editorState.mode === 'move') {
      enterSelectMode();
    } else if (editorState.selectedItem) {
      selectPlacedItem(null);
    }
  }
}

/* =========================================================
   Minimal One-Tap Draggable 2D Sticker Tray
   ========================================================= */

function createStickerSvgDataUrl(def) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
    <defs>
      <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#1d2f3a" flood-opacity="0.28"/>
      </filter>
    </defs>
    <circle cx="40" cy="40" r="33" fill="${def.ring}" filter="url(#s)"/>
    <circle cx="40" cy="40" r="27" fill="${def.bg}"/>
    <path d="M20 28 A26 26 0 0 1 60 28 A34 20 0 0 0 20 28 Z" fill="rgba(255,255,255,0.28)"/>
    <text x="40" y="51" font-size="30" text-anchor="middle">${def.emoji}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function loadSavedStickers() {
  try {
    const raw = window.localStorage.getItem(STICKERS_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        editorState.stickers = parsed.filter((s) => s && s.stickerId);
        return;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  if (Array.isArray(gameData.townLayout?.stickers)) {
    editorState.stickers = gameData.townLayout.stickers.filter((s) => s && s.stickerId);
  }
}

function saveStickers() {
  try {
    window.localStorage.setItem(STICKERS_SAVE_KEY, JSON.stringify(editorState.stickers));
  } catch {
    // Ignore storage write errors
  }
}

function placeStickerOneTap(stickerId) {
  const spots = [
    [88, 22], [88, 36], [88, 50], [79, 22], [79, 36],
    [14, 82], [24, 82], [76, 76], [86, 76]
  ];
  const idx = editorState.stickers.length % spots.length;
  const jitterX = ((editorState.stickers.length * 7) % 5) - 2;
  const jitterY = ((editorState.stickers.length * 5) % 5) - 2;

  const entry = {
    uid: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    stickerId,
    xPct: clamp(spots[idx][0] + jitterX, 6, 94),
    yPct: clamp(spots[idx][1] + jitterY, 12, 88)
  };

  editorState.stickers.push(entry);
  saveStickers();
  renderPlacedStickers();
  updateStatusBanner('Sticker placed — drag it anywhere in Build Mode');
}

function removePlacedSticker(uid) {
  editorState.stickers = editorState.stickers.filter((s) => s.uid !== uid);
  saveStickers();
  renderPlacedStickers();
}

function clearAllStickers() {
  if (editorState.stickers.length === 0) return;
  editorState.stickers = [];
  saveStickers();
  renderPlacedStickers();
  updateStatusBanner('Cleared all stickers');
}

function renderPlacedStickers() {
  const layer = editorState.ui.stickerLayer;
  if (!layer) return;

  layer.innerHTML = '';
  const frag = document.createDocumentFragment();

  editorState.stickers.forEach((entry) => {
    const def = STICKER_PACK.find((s) => s.id === entry.stickerId);
    if (!def) return;

    const el = document.createElement('div');
    el.className = 'placed-sticker';
    el.style.left = `${entry.xPct}%`;
    el.style.top = `${entry.yPct}%`;
    el.dataset.uid = entry.uid;
    el.title = def.label;

    const img = document.createElement('img');
    img.src = createStickerSvgDataUrl(def);
    img.alt = def.label;
    img.draggable = false;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'sticker-remove-btn';
    delBtn.setAttribute('aria-label', `Remove ${def.label}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removePlacedSticker(entry.uid);
    });

    el.addEventListener('pointerdown', (e) => {
      if (!editorState.active || e.button !== 0) return;
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-dragging');

      const onMove = (ev) => {
        const xPct = clamp((ev.clientX / Math.max(window.innerWidth, 1)) * 100, 4, 96);
        const yPct = clamp((ev.clientY / Math.max(window.innerHeight, 1)) * 100, 8, 92);
        entry.xPct = round3(xPct);
        entry.yPct = round3(yPct);
        el.style.left = `${entry.xPct}%`;
        el.style.top = `${entry.yPct}%`;
      };

      const onUp = (ev) => {
        el.classList.remove('is-dragging');
        el.releasePointerCapture?.(ev.pointerId);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        saveStickers();
      };

      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    });

    el.appendChild(img);
    el.appendChild(delBtn);
    frag.appendChild(el);
  });

  layer.appendChild(frag);
  if (editorState.ui.btnClearStickers) {
    editorState.ui.btnClearStickers.hidden = editorState.stickers.length === 0;
  }
}

/* =========================================================
   Export town_layout.json (Placements + TerrainOverrides + Stickers)
   ========================================================= */

function exportTownLayout() {
  const existing = gameData.townLayout && typeof gameData.townLayout === 'object' ? gameData.townLayout : {};
  const sample = Array.isArray(existing.placements) ? existing.placements[0] : null;
  const useArrays = Array.isArray(sample?.position);

  const vecOut = (x, y, z) =>
    useArrays
      ? [round3(x), round3(y), round3(z)]
      : { x: round3(x), y: round3(y), z: round3(z) };

  const placements = editorState.placedItems.map((item) => {
    const obj = item.object;
    return {
      id: item.id,
      modelPath: item.modelPath,
      ...(item.role ? { role: item.role } : {}),
      position: vecOut(obj.position.x, obj.position.y, obj.position.z),
      rotation: vecOut(obj.rotation.x, obj.rotation.y, obj.rotation.z),
      scale: vecOut(obj.scale.x, obj.scale.y, obj.scale.z)
    };
  });

  const payload = {
    ...existing,
    tinyTreatsSeeded: true,
    terrainOverrides: getTerrainOverrides(),
    terrainSculptData: getTerrainSculptData(),
    builtinOverrides: getBuiltinOverrides(),
    surfaceTextures: getSurfaceTextures(),
    placements,
    stickers: editorState.stickers
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'town_layout.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  const sculptVerts = getSculptedVertexCount();
  updateStatusBanner(`Exported town_layout.json (${placements.length} items + ${sculptVerts} sculpted terrain verts)`);
}

/* =========================================================
   Build Mode UI Construction (Assets Tab + Terrain Height/Slope Tab)
   ========================================================= */

function switchDrawerTab(tabName) {
  editorState.drawerTab = tabName === 'terrain' ? 'terrain' : 'assets';
  const isTerrain = editorState.drawerTab === 'terrain';

  editorState.ui.tabAssets?.classList.toggle('is-active', !isTerrain);
  editorState.ui.tabTerrain?.classList.toggle('is-active', isTerrain);
  if (editorState.ui.assetsPane) editorState.ui.assetsPane.hidden = isTerrain;
  if (editorState.ui.terrainPane) editorState.ui.terrainPane.hidden = !isTerrain;

  endSculptStroke();
  if (isTerrain) {
    clearGhost();
    syncTerrainControlsUI();
    syncSurfaceControlsUI();
    updateStatusBanner('Terrain Sculpt & Surfaces — pick a brush or adjust zones/textures');
  } else {
    if (editorState.sculptBrushRing) editorState.sculptBrushRing.visible = false;
    renderAssetList();
    updateStatusBanner('Select Mode — tap any object, landmark, or structure to edit');
  }
}

function syncTerrainControlsUI() {
  const { terrainZoneSelect, terrainYSlider, terrainYVal, terrainTiltXSlider, terrainTiltXVal, terrainTiltZSlider, terrainTiltZVal } = editorState.ui;
  if (!terrainZoneSelect) return;

  const zoneId = editorState.selectedTerrainId;
  const def = EDITABLE_TERRAIN_DEFS.find((d) => d.id === zoneId) || EDITABLE_TERRAIN_DEFS[0];
  const overrides = getTerrainOverrides();
  const cur = overrides[def.id] || { y: def.defaultY, tiltX: 0, tiltZ: 0 };

  terrainZoneSelect.value = def.id;
  terrainYSlider.min = String(def.minY);
  terrainYSlider.max = String(def.maxY);
  terrainYSlider.step = '0.1';
  terrainYSlider.value = String(cur.y);
  terrainYVal.textContent = `${cur.y.toFixed(1)}u`;

  terrainTiltXSlider.value = String(cur.tiltX);
  terrainTiltXVal.textContent = `${cur.tiltX.toFixed(1)}°`;

  terrainTiltZSlider.value = String(cur.tiltZ);
  terrainTiltZVal.textContent = `${cur.tiltZ.toFixed(1)}°`;
}

function getGrassSandOptionValue(tex) {
  const g = tex.grass === 'GroundGrass';
  const s = tex.sand === 'GroundSand';
  if (g && s) return 'both';
  if (g) return 'grass';
  if (s) return 'sand';
  return 'default';
}

function syncSurfaceControlsUI() {
  const { surfaceRoadSelect, surfaceRoadScaleSlider, surfaceRoadScaleVal, surfacePlazaSelect, surfaceGrassSandSelect } = editorState.ui;
  if (!surfaceRoadSelect) return;

  const cur = getSurfaceTextures();
  surfaceRoadSelect.value = cur.road || 'GroundTiles';
  surfaceRoadScaleSlider.value = String(cur.roadRepeatScale ?? 1.0);
  surfaceRoadScaleVal.textContent = `${Number(cur.roadRepeatScale ?? 1.0).toFixed(1)}x`;
  surfacePlazaSelect.value = cur.plaza || 'default';
  surfaceGrassSandSelect.value = getGrassSandOptionValue(cur);
}

function setSelectedCategory(cat, { scrollPill = false } = {}) {
  if (!editorState.categories.includes(cat)) return;
  editorState.selectedCategory = cat;
  editorState.visibleLimit = PAGE_SIZE;

  if (editorState.ui.categorySelect && editorState.ui.categorySelect.value !== cat) {
    editorState.ui.categorySelect.value = cat;
  }

  renderCategoryPills(scrollPill);
  renderAssetList();
  if (editorState.ui.assetList) {
    editorState.ui.assetList.scrollTop = 0;
  }
}

function buildEditorUI() {
  const stickerLayer = document.createElement('div');
  stickerLayer.id = 'sticker-layer';
  stickerLayer.className = 'sticker-layer';
  stickerLayer.setAttribute('aria-label', 'Placed 2D Stickers');
  document.body.appendChild(stickerLayer);

  const root = document.createElement('div');
  root.id = 'editor-ui';
  root.className = 'editor-ui';
  root.hidden = true;

  const stickerButtonsHtml = STICKER_PACK.map(
    (s) => `
      <button type="button" class="sticker-tray-btn" data-sticker-id="${s.id}" title="Tap to place ${s.label}">
        <img src="${createStickerSvgDataUrl(s)}" alt="${s.label}" />
      </button>
    `
  ).join('');

  const terrainOptionsHtml = EDITABLE_TERRAIN_DEFS.map(
    (d) => `<option value="${d.id}">${d.label}</option>`
  ).join('');

  root.innerHTML = `
    <aside class="editor-drawer" aria-label="3D Map Builder">
      <div class="editor-header">
        <div class="editor-title-row">
          <span class="editor-title">Map Builder</span>
          <span id="editor-placed-count" class="editor-badge">0 placed</span>
        </div>
        <div class="editor-header-actions">
          <button type="button" id="editor-btn-select" class="ed-btn ed-btn-soft" title="Switch to Select Mode (Esc)">Select</button>
          <button type="button" id="editor-btn-export" class="ed-btn ed-btn-primary">Export JSON</button>
        </div>
        <div class="editor-mode-tabs" role="tablist" aria-label="Builder Mode Tabs">
          <button type="button" id="editor-tab-assets" class="ed-mode-tab is-active" role="tab">Assets</button>
          <button type="button" id="editor-tab-terrain" class="ed-mode-tab" role="tab">Terrain</button>
        </div>
      </div>

      <!-- ASSETS PANE -->
      <div id="editor-pane-assets" class="editor-pane">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex:0 0 auto;">
          <span style="font-size:0.72rem;font-weight:700;color:var(--ink-muted);">3D Asset Catalog</span>
          <button
            type="button"
            id="editor-btn-refresh-assets"
            class="ed-btn ed-btn-soft"
            style="padding:4px 9px;font-size:0.72rem;"
            title="Re-fetch ./data/asset_catalog.json without reloading the page"
          >↻ Refresh Assets</button>
        </div>
        <div class="editor-filter-row">
          <select id="editor-category-select" class="editor-cat-select" aria-label="Category Filter"></select>
          <input
            type="search"
            id="editor-search"
            class="editor-search"
            placeholder="Search models..."
            autocomplete="off"
          />
        </div>

        <div id="editor-categories" class="editor-categories" role="tablist" aria-label="Asset Categories"></div>
        <div id="editor-asset-list" class="editor-asset-list"></div>
      </div>

      <!-- TERRAIN SCULPT, HEIGHT, SLOPE & SURFACES PANE -->
      <div id="editor-pane-terrain" class="editor-pane editor-terrain-pane" hidden>
        <div class="terrain-slider-card" style="gap:7px;">
          <div class="terrain-slider-head">
            <span>3D Brush Sculptor</span>
            <strong id="sculpt-mode-label">Off</strong>
          </div>
          <div id="sculpt-mode-bar" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;">
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn is-active" data-sculpt="off" style="padding:5px 4px;font-size:0.72rem;">Off</button>
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn" data-sculpt="raise" style="padding:5px 4px;font-size:0.72rem;">Raise</button>
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn" data-sculpt="lower" style="padding:5px 4px;font-size:0.72rem;">Lower</button>
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn" data-sculpt="smooth" style="padding:5px 4px;font-size:0.72rem;">Smooth</button>
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn" data-sculpt="flatten" style="padding:5px 4px;font-size:0.72rem;">Flatten</button>
            <button type="button" class="ed-btn ed-btn-soft sculpt-mode-btn" data-sculpt="bend" style="padding:5px 4px;font-size:0.72rem;">Bend Coast</button>
          </div>
          <div class="terrain-slider-head" style="margin-top:2px;">
            <span>Brush Radius</span>
            <strong id="sculpt-radius-val">7.0u</strong>
          </div>
          <input type="range" id="sculpt-radius-slider" class="terrain-slider" min="2" max="18" step="0.5" value="7.0" />
          <div class="terrain-slider-head">
            <span>Brush Strength</span>
            <strong id="sculpt-strength-val">0.60</strong>
          </div>
          <input type="range" id="sculpt-strength-slider" class="terrain-slider" min="0.1" max="1.5" step="0.05" value="0.6" />
          <div class="terrain-actions">
            <button type="button" id="sculpt-btn-undo" class="ed-btn ed-btn-soft" disabled>Undo</button>
            <button type="button" id="sculpt-btn-reset" class="ed-btn ed-btn-danger">Reset Sculpt</button>
          </div>
          <div id="sculpt-saved-badge" style="font-size:0.71rem;color:var(--ink-muted);display:flex;justify-content:space-between;">
            <span>Sculpted vertices (saved in Export JSON):</span>
            <strong id="sculpt-vert-count">0</strong>
          </div>
        </div>

        <label class="terrain-field-label" for="terrain-zone-select" style="margin-top:2px;">Terrain Zone Offset</label>
        <select id="terrain-zone-select" class="editor-cat-select terrain-zone-select">
          ${terrainOptionsHtml}
        </select>

        <div class="terrain-slider-card">
          <div class="terrain-slider-head">
            <span>Elevation Height (Y)</span>
            <strong id="terrain-y-val">8.5u</strong>
          </div>
          <input type="range" id="terrain-y-slider" class="terrain-slider" min="4" max="14" step="0.1" value="8.5" />
        </div>

        <div class="terrain-slider-card">
          <div class="terrain-slider-head">
            <span>North-South Slope Tilt</span>
            <strong id="terrain-tiltx-val">0.0°</strong>
          </div>
          <input type="range" id="terrain-tiltx-slider" class="terrain-slider" min="-15" max="15" step="0.5" value="0" />
        </div>

        <div class="terrain-slider-card">
          <div class="terrain-slider-head">
            <span>East-West Slope Tilt</span>
            <strong id="terrain-tiltz-val">0.0°</strong>
          </div>
          <input type="range" id="terrain-tiltz-slider" class="terrain-slider" min="-15" max="15" step="0.5" value="0" />
        </div>

        <div class="terrain-actions">
          <button type="button" id="terrain-btn-reset-zone" class="ed-btn ed-btn-soft">Reset Zone</button>
          <button type="button" id="terrain-btn-reset-all" class="ed-btn ed-btn-danger">Reset Terrain</button>
        </div>

        <div style="margin-top:6px;padding-top:8px;border-top:1px solid rgba(52,41,35,0.12);display:flex;flex-direction:column;gap:7px;">
          <span class="terrain-field-label" style="margin-bottom:0;">Surface &amp; Road Textures</span>

          <div class="terrain-slider-card">
            <label class="terrain-field-label" for="surface-road-select" style="margin-bottom:0;">Road Texture</label>
            <select id="surface-road-select" class="editor-cat-select terrain-zone-select">
              <option value="GroundTiles">GroundTiles</option>
              <option value="GroundTiles2">GroundTiles2</option>
              <option value="GroundTilesBroken">GroundTilesBroken</option>
              <option value="none">None (Off)</option>
            </select>
            <div class="terrain-slider-head" style="margin-top:2px;">
              <span>Road UV Repeat Scale</span>
              <strong id="surface-road-scale-val">1.0x</strong>
            </div>
            <input type="range" id="surface-road-scale-slider" class="terrain-slider" min="0.4" max="3.0" step="0.1" value="1.0" />
          </div>

          <div class="terrain-slider-card">
            <label class="terrain-field-label" for="surface-plaza-select" style="margin-bottom:0;">Plaza Paving Texture</label>
            <select id="surface-plaza-select" class="editor-cat-select terrain-zone-select">
              <option value="default">Default Flat</option>
              <option value="GroundTiles">GroundTiles</option>
              <option value="GroundTiles2">GroundTiles2</option>
              <option value="GroundTilesBroken">GroundTilesBroken</option>
            </select>
          </div>

          <div class="terrain-slider-card">
            <label class="terrain-field-label" for="surface-grass-sand-select" style="margin-bottom:0;">Grass &amp; Sand Texture</label>
            <select id="surface-grass-sand-select" class="editor-cat-select terrain-zone-select">
              <option value="default">Default Flat</option>
              <option value="both">GroundGrass &amp; GroundSand</option>
              <option value="grass">GroundGrass Only</option>
              <option value="sand">GroundSand Only</option>
            </select>
          </div>

          <div class="terrain-actions">
            <button type="button" id="surface-btn-reset" class="ed-btn ed-btn-soft">Reset Surfaces</button>
            <button type="button" id="fountain-btn-restore" class="ed-btn ed-btn-soft">Restore Fountain</button>
            <button type="button" id="landmarks-btn-reset" class="ed-btn ed-btn-soft">Reset Builtins</button>
          </div>
        </div>

        <p class="terrain-hint">Terrain, surfaces &amp; landmark edits save into <code>town_layout.json</code> on <strong>Export JSON</strong>.</p>
      </div>
    </aside>

    <div id="editor-status" class="editor-status">Select Mode — tap an asset to place</div>

    <div class="editor-bottom-stack">
      <div id="editor-inspector" class="editor-inspector" hidden>
        <div class="inspector-meta">
          <strong id="inspector-name">Object</strong>
          <span id="inspector-coords" class="inspector-coords">Y: 0.0 · 0° · 1.0x</span>
        </div>
        <div class="inspector-controls">
          <button type="button" id="insp-move" class="ed-btn ed-btn-soft" title="Glide over land or water to relocate">Move</button>
          <button type="button" id="insp-lock-y" class="ed-btn ed-btn-soft" title="Keep height fixed while moving">Lock Y</button>
          <button type="button" id="insp-nudge-w" class="ed-btn ed-btn-soft" title="Nudge West (←)">←</button>
          <button type="button" id="insp-nudge-e" class="ed-btn ed-btn-soft" title="Nudge East (→)">→</button>
          <button type="button" id="insp-nudge-n" class="ed-btn ed-btn-soft" title="Nudge North (↑)">↑</button>
          <button type="button" id="insp-nudge-s" class="ed-btn ed-btn-soft" title="Nudge South (↓)">↓</button>
          <button type="button" id="insp-y-down" class="ed-btn ed-btn-soft" title="Lower Y (F)">Y−</button>
          <button type="button" id="insp-y-up" class="ed-btn ed-btn-soft" title="Raise Y (R)">Y+</button>
          <button type="button" id="insp-rot-l" class="ed-btn ed-btn-soft" title="Rotate Left (Q)">↺ Q</button>
          <button type="button" id="insp-rot-r" class="ed-btn ed-btn-soft" title="Rotate Right (E)">↻ E</button>
          <button type="button" id="insp-scale-down" class="ed-btn ed-btn-soft" title="Scale Down (-)">−</button>
          <button type="button" id="insp-scale-up" class="ed-btn ed-btn-soft" title="Scale Up (+)">+</button>
          <select id="insp-role-select" class="editor-cat-select" style="min-height:28px;padding:3px 7px;font-size:0.74rem;max-width:145px;" title="Tag building or bench role"></select>
          <button type="button" id="insp-delete" class="ed-btn ed-btn-danger" title="Delete (Del)">Delete</button>
        </div>
      </div>

      <section class="sticker-tray" aria-label="Quick Sticker Tray">
        <span class="sticker-tray-label">Stickers</span>
        <div class="sticker-tray-strip">${stickerButtonsHtml}</div>
        <button type="button" id="btn-clear-stickers" class="ed-btn ed-btn-soft sticker-clear-btn" hidden title="Remove all stickers">Clear</button>
      </section>
    </div>
  `;

  document.body.appendChild(root);

  editorState.ui = {
    root,
    stickerLayer,
    placedCount: root.querySelector('#editor-placed-count'),
    btnSelect: root.querySelector('#editor-btn-select'),
    btnExport: root.querySelector('#editor-btn-export'),
    btnRefreshAssets: root.querySelector('#editor-btn-refresh-assets'),
    tabAssets: root.querySelector('#editor-tab-assets'),
    tabTerrain: root.querySelector('#editor-tab-terrain'),
    assetsPane: root.querySelector('#editor-pane-assets'),
    terrainPane: root.querySelector('#editor-pane-terrain'),
    categorySelect: root.querySelector('#editor-category-select'),
    search: root.querySelector('#editor-search'),
    categories: root.querySelector('#editor-categories'),
    assetList: root.querySelector('#editor-asset-list'),
    sculptModeLabel: root.querySelector('#sculpt-mode-label'),
    sculptModeBtns: root.querySelectorAll('.sculpt-mode-btn'),
    sculptRadiusSlider: root.querySelector('#sculpt-radius-slider'),
    sculptRadiusVal: root.querySelector('#sculpt-radius-val'),
    sculptStrengthSlider: root.querySelector('#sculpt-strength-slider'),
    sculptStrengthVal: root.querySelector('#sculpt-strength-val'),
    sculptUndoBtn: root.querySelector('#sculpt-btn-undo'),
    sculptResetBtn: root.querySelector('#sculpt-btn-reset'),
    sculptVertCount: root.querySelector('#sculpt-vert-count'),
    terrainZoneSelect: root.querySelector('#terrain-zone-select'),
    terrainYSlider: root.querySelector('#terrain-y-slider'),
    terrainYVal: root.querySelector('#terrain-y-val'),
    terrainTiltXSlider: root.querySelector('#terrain-tiltx-slider'),
    terrainTiltXVal: root.querySelector('#terrain-tiltx-val'),
    terrainTiltZSlider: root.querySelector('#terrain-tiltz-slider'),
    terrainTiltZVal: root.querySelector('#terrain-tiltz-val'),
    terrainResetZone: root.querySelector('#terrain-btn-reset-zone'),
    terrainResetAll: root.querySelector('#terrain-btn-reset-all'),
    surfaceRoadSelect: root.querySelector('#surface-road-select'),
    surfaceRoadScaleSlider: root.querySelector('#surface-road-scale-slider'),
    surfaceRoadScaleVal: root.querySelector('#surface-road-scale-val'),
    surfacePlazaSelect: root.querySelector('#surface-plaza-select'),
    surfaceGrassSandSelect: root.querySelector('#surface-grass-sand-select'),
    surfaceResetBtn: root.querySelector('#surface-btn-reset'),
    fountainRestoreBtn: root.querySelector('#fountain-btn-restore'),
    landmarksResetBtn: root.querySelector('#landmarks-btn-reset'),
    status: root.querySelector('#editor-status'),
    inspector: root.querySelector('#editor-inspector'),
    inspName: root.querySelector('#inspector-name'),
    inspCoords: root.querySelector('#inspector-coords'),
    inspMove: root.querySelector('#insp-move'),
    inspLockY: root.querySelector('#insp-lock-y'),
    inspNudgeW: root.querySelector('#insp-nudge-w'),
    inspNudgeE: root.querySelector('#insp-nudge-e'),
    inspNudgeN: root.querySelector('#insp-nudge-n'),
    inspNudgeS: root.querySelector('#insp-nudge-s'),
    inspYDown: root.querySelector('#insp-y-down'),
    inspYUp: root.querySelector('#insp-y-up'),
    inspRotL: root.querySelector('#insp-rot-l'),
    inspRotR: root.querySelector('#insp-rot-r'),
    inspScaleDown: root.querySelector('#insp-scale-down'),
    inspScaleUp: root.querySelector('#insp-scale-up'),
    inspRoleSelect: root.querySelector('#insp-role-select'),
    inspDelete: root.querySelector('#insp-delete'),
    btnClearStickers: root.querySelector('#btn-clear-stickers')
  };

  // thumbObserver & thumbRenderer remain strictly dormant until setBuildMode(true)

  editorState.ui.btnSelect.addEventListener('click', () => enterSelectMode());
  editorState.ui.btnExport.addEventListener('click', () => exportTownLayout());
  editorState.ui.btnRefreshAssets?.addEventListener('click', () => refreshAssetCatalog());
  editorState.ui.tabAssets.addEventListener('click', () => switchDrawerTab('assets'));
  editorState.ui.tabTerrain.addEventListener('click', () => switchDrawerTab('terrain'));

  editorState.ui.categorySelect.addEventListener('change', (e) => {
    setSelectedCategory(e.target.value, { scrollPill: true });
  });

  editorState.ui.search.addEventListener('input', (e) => {
    editorState.searchQuery = e.target.value.trim().toLowerCase();
    editorState.visibleLimit = PAGE_SIZE;
    renderAssetList();
  });

  // Terrain Height & Slope Live Controls
  editorState.ui.terrainZoneSelect.addEventListener('change', (e) => {
    editorState.selectedTerrainId = e.target.value;
    syncTerrainControlsUI();
  });

  editorState.ui.terrainYSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    const updated = setTerrainZoneTransform(editorState.selectedTerrainId, { y: val });
    if (updated) {
      editorState.ui.terrainYVal.textContent = `${updated.y.toFixed(1)}u`;
      persistTerrainOverridesLocal();
    }
  });

  editorState.ui.terrainTiltXSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    const updated = setTerrainZoneTransform(editorState.selectedTerrainId, { tiltX: val });
    if (updated) {
      editorState.ui.terrainTiltXVal.textContent = `${updated.tiltX.toFixed(1)}°`;
      persistTerrainOverridesLocal();
    }
  });

  editorState.ui.terrainTiltZSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    const updated = setTerrainZoneTransform(editorState.selectedTerrainId, { tiltZ: val });
    if (updated) {
      editorState.ui.terrainTiltZVal.textContent = `${updated.tiltZ.toFixed(1)}°`;
      persistTerrainOverridesLocal();
    }
  });

  editorState.ui.terrainResetZone.addEventListener('click', () => {
    const def = EDITABLE_TERRAIN_DEFS.find((d) => d.id === editorState.selectedTerrainId);
    if (!def) return;
    setTerrainZoneTransform(def.id, { y: def.defaultY, tiltX: 0, tiltZ: 0 });
    syncTerrainControlsUI();
    persistTerrainOverridesLocal();
    updateStatusBanner(`Reset terrain: ${def.label}`);
  });

  editorState.ui.terrainResetAll.addEventListener('click', () => {
    applyTerrainOverrides({});
    syncTerrainControlsUI();
    persistTerrainOverridesLocal();
    updateStatusBanner('Reset all terrain zones to default heights');
  });

  // Live Surface & Road Texture Controls
  editorState.ui.surfaceRoadSelect.addEventListener('change', (e) => {
    applySurfaceTextures({ road: e.target.value });
    persistSurfaceTexturesLocal();
    updateStatusBanner(`Road texture: ${e.target.value}`);
  });

  editorState.ui.surfaceRoadScaleSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    const updated = applySurfaceTextures({ roadRepeatScale: val });
    editorState.ui.surfaceRoadScaleVal.textContent = `${updated.roadRepeatScale.toFixed(1)}x`;
    persistSurfaceTexturesLocal();
  });

  editorState.ui.surfacePlazaSelect.addEventListener('change', (e) => {
    applySurfaceTextures({ plaza: e.target.value });
    persistSurfaceTexturesLocal();
    updateStatusBanner(`Plaza paving: ${e.target.value}`);
  });

  editorState.ui.surfaceGrassSandSelect.addEventListener('change', (e) => {
    const mode = e.target.value;
    applySurfaceTextures({
      grass: mode === 'both' || mode === 'grass' ? 'GroundGrass' : 'default',
      sand: mode === 'both' || mode === 'sand' ? 'GroundSand' : 'default'
    });
    persistSurfaceTexturesLocal();
    updateStatusBanner(`Grass & sand surface updated`);
  });

  editorState.ui.surfaceResetBtn.addEventListener('click', () => {
    applySurfaceTextures({ ...DEFAULT_SURFACE_TEXTURES });
    syncSurfaceControlsUI();
    persistSurfaceTexturesLocal();
    updateStatusBanner('Reset surface & road textures to defaults');
  });

  editorState.ui.fountainRestoreBtn.addEventListener('click', () => {
    const current = getBuiltinOverrides();
    delete current.landmark_fountain;
    applyBuiltinOverrides(current);
    persistBuiltinOverridesLocal();
    updateStatusBanner('Town Fountain restored to Center Plaza!');
  });

  editorState.ui.landmarksResetBtn.addEventListener('click', () => {
    selectPlacedItem(null);
    resetAllBuiltins();
    persistBuiltinOverridesLocal();
    updateStatusBanner('Restored all landmarks & structural pieces to defaults');
  });

  // 3D Brush Sculptor Controls
  const sculptLabelMap = {
    off: 'Off',
    raise: 'Raise',
    lower: 'Lower',
    smooth: 'Smooth',
    flatten: 'Flatten',
    bend: 'Bend Coast'
  };

  function setSculptMode(nextMode) {
    endSculptStroke();
    editorState.sculptMode = nextMode in sculptLabelMap ? nextMode : 'off';
    editorState.ui.sculptModeLabel.textContent = sculptLabelMap[editorState.sculptMode];
    editorState.ui.sculptModeBtns.forEach((btn) => {
      const isAct = btn.dataset.sculpt === editorState.sculptMode;
      btn.classList.toggle('is-active', isAct);
      btn.style.background = isAct ? 'var(--accent-sage)' : '';
      btn.style.color = isAct ? '#fffdf8' : '';
    });
    if (editorState.sculptMode === 'off' && editorState.sculptBrushRing) {
      editorState.sculptBrushRing.visible = false;
    } else {
      selectPlacedItem(null);
      clearGhost();
      updateStatusBanner(
        editorState.sculptMode === 'bend'
          ? 'Bend Coast — drag shoreline outward or inward to reshape'
          : `Terrain Brush (${sculptLabelMap[editorState.sculptMode]}) — drag on island to sculpt`
      );
    }
  }

  editorState.ui.sculptModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => setSculptMode(btn.dataset.sculpt));
  });
  setSculptMode('off');

  editorState.ui.sculptRadiusSlider.addEventListener('input', (e) => {
    editorState.sculptRadius = parseFloat(e.target.value) || 7.0;
    editorState.ui.sculptRadiusVal.textContent = `${editorState.sculptRadius.toFixed(1)}u`;
    if (editorState.sculptBrushRing?.visible) {
      editorState.sculptBrushRing.scale.set(editorState.sculptRadius, 1, editorState.sculptRadius);
    }
  });

  editorState.ui.sculptStrengthSlider.addEventListener('input', (e) => {
    editorState.sculptStrength = parseFloat(e.target.value) || 0.6;
    editorState.ui.sculptStrengthVal.textContent = editorState.sculptStrength.toFixed(2);
  });

  editorState.ui.sculptUndoBtn.addEventListener('click', () => {
    if (editorState.sculptUndoStack.length === 0) return;
    const prev = editorState.sculptUndoStack.pop();
    applyTerrainSculptData(prev);
    persistTerrainSculptLocal();
    editorState.ui.sculptUndoBtn.disabled = editorState.sculptUndoStack.length === 0;
    updateStatusBanner('Undid last terrain sculpt stroke');
  });

  editorState.ui.sculptResetBtn.addEventListener('click', () => {
    editorState.sculptUndoStack.push(getTerrainSculptData());
    if (editorState.sculptUndoStack.length > 15) editorState.sculptUndoStack.shift();
    resetTerrainSculpt();
    persistTerrainSculptLocal();
    editorState.ui.sculptUndoBtn.disabled = false;
    updateStatusBanner('Reset sculpted terrain to original shape');
  });

  // Inspector controls
  editorState.ui.inspMove.addEventListener('click', () => {
    if (!editorState.selectedItem) return;
    const enteringMove = editorState.mode !== 'move';
    editorState.mode = enteringMove ? 'move' : 'select';
    if (enteringMove) {
      const wp = new THREE.Vector3();
      editorState.selectedItem.object.getWorldPosition(wp);
      editorState.movePlaneY = wp.y;
    }
    updateStatusBanner(
      editorState.mode === 'move'
        ? `Move: glide over land or ocean & click to place ${editorState.selectedItem.name}`
        : `Selected: ${editorState.selectedItem.name}`
    );
    updateInspectorUI();
  });

  editorState.ui.inspLockY.addEventListener('click', () => {
    editorState.moveLockY = !editorState.moveLockY;
    if (editorState.selectedItem) {
      const wp = new THREE.Vector3();
      editorState.selectedItem.object.getWorldPosition(wp);
      editorState.movePlaneY = wp.y;
    }
    updateInspectorUI();
  });

  editorState.ui.inspNudgeW.addEventListener('click', () => mutateSelected({ dX: -0.5 }));
  editorState.ui.inspNudgeE.addEventListener('click', () => mutateSelected({ dX: 0.5 }));
  editorState.ui.inspNudgeN.addEventListener('click', () => mutateSelected({ dZ: -0.5 }));
  editorState.ui.inspNudgeS.addEventListener('click', () => mutateSelected({ dZ: 0.5 }));

  editorState.ui.inspYDown.addEventListener('click', () => mutateSelected({ dY: -0.25 }));
  editorState.ui.inspYUp.addEventListener('click', () => mutateSelected({ dY: 0.25 }));
  editorState.ui.inspRotL.addEventListener('click', () => mutateSelected({ dRotY: -Math.PI / 12 }));
  editorState.ui.inspRotR.addEventListener('click', () => mutateSelected({ dRotY: Math.PI / 12 }));
  editorState.ui.inspScaleDown.addEventListener('click', () => mutateSelected({ dScale: -0.1 }));
  editorState.ui.inspScaleUp.addEventListener('click', () => mutateSelected({ dScale: 0.1 }));
  editorState.ui.inspDelete.addEventListener('click', () => deleteSelected());

  if (editorState.ui.inspRoleSelect) {
    INTERACTIVE_ROLE_OPTIONS.forEach((optDef) => {
      const opt = document.createElement('option');
      opt.value = optDef.value;
      opt.textContent = optDef.label;
      editorState.ui.inspRoleSelect.appendChild(opt);
    });
    editorState.ui.inspRoleSelect.addEventListener('change', (e) => {
      const item = editorState.selectedItem;
      if (!item || item.isBuiltinEditable) return;
      const nextRole = e.target.value || '';
      // Keep unique singleton tags (myHouse, npcHouse, shop) cleanly assigned to one building at a time
      if (['myHouse', 'npcHouse', 'shop', 'trainStation', 'villageMarket'].includes(nextRole)) {
        for (const other of editorState.placedItems) {
          if (other !== item && other.role === nextRole) {
            other.role = '';
            if (other.object?.userData) delete other.object.userData.buildingRole;
          }
        }
      }
      item.role = nextRole;
      if (item.object?.userData) {
        if (nextRole) item.object.userData.buildingRole = nextRole;
        else delete item.object.userData.buildingRole;
      }
      persistRoleOverridesLocal();
      notifyLayoutChanged('role-tag');
      updateStatusBanner(`Tagged "${item.name}" -> ${INTERACTIVE_ROLE_OPTIONS.find((o) => o.value === nextRole)?.label || 'Auto'}`);
    });
  }

  root.querySelectorAll('.sticker-tray-btn').forEach((btn) => {
    btn.addEventListener('click', () => placeStickerOneTap(btn.dataset.stickerId));
  });
  editorState.ui.btnClearStickers.addEventListener('click', () => clearAllStickers());
}

function renderCategoryControls() {
  const select = editorState.ui.categorySelect;
  if (select) {
    select.innerHTML = '';
    editorState.categories.forEach((cat) => {
      const opt = document.createElement('option');
      const count = editorState.categoryCounts.get(cat) ?? 0;
      opt.value = cat;
      opt.textContent = `${cat} (${count})`;
      select.appendChild(opt);
    });
    select.value = editorState.selectedCategory;
  }

  renderCategoryPills(false);
}

function renderCategoryPills(scrollActiveIntoView = false) {
  const container = editorState.ui.categories;
  if (!container) return;
  container.innerHTML = '';

  let activeBtn = null;
  editorState.categories.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = cat === editorState.selectedCategory;
    btn.className = `ed-cat-pill${isActive ? ' is-active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));
    btn.textContent = cat;
    btn.addEventListener('click', () => setSelectedCategory(cat, { scrollPill: false }));
    container.appendChild(btn);
    if (isActive) activeBtn = btn;
  });

  if (scrollActiveIntoView && activeBtn) {
    activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}

function getFilteredAssets() {
  const cat = editorState.selectedCategory;
  const q = editorState.searchQuery;

  return editorState.catalog.filter((item) => {
    if (cat !== 'All' && item.category !== cat) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.path.toLowerCase().includes(q)
    );
  });
}

function renderAssetList() {
  const list = editorState.ui.assetList;
  if (!list) return;

  if (thumbObserver) thumbObserver.disconnect();
  thumbQueue.length = 0;
  thumbQueuedKeys.clear();

  const filtered = getFilteredAssets();
  const slice = filtered.slice(0, editorState.visibleLimit);
  const frag = document.createDocumentFragment();

  if (slice.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'editor-empty';
    empty.textContent = 'No models match your search.';
    frag.appendChild(empty);
  } else {
    slice.forEach((asset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = editorState.mode === 'place' && editorState.activeAsset?.path === asset.path;
      btn.className = `editor-asset-item${isSelected ? ' is-active' : ''}`;
      btn.title = asset.path;
      btn.dataset.assetPath = asset.path;

      const normalizedKey = normalizeModelPath(asset.path);
      const cachedThumb = thumbCache.get(normalizedKey);

      btn.innerHTML = `
        <span class="asset-thumb${cachedThumb ? ' is-loaded' : ''}">
          ${cachedThumb ? `<img src="${cachedThumb}" alt="" decoding="async" />` : '<span class="thumb-dot" aria-hidden="true"></span>'}
        </span>
        <span class="asset-meta">
          <span class="asset-name"></span>
          <span class="asset-cat"></span>
        </span>
      `;
      btn.querySelector('.asset-name').textContent = asset.name;
      btn.querySelector('.asset-cat').textContent = asset.category;
      btn.addEventListener('click', () => startPlacingAsset(asset));
      frag.appendChild(btn);
    });

    if (filtered.length > slice.length) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ed-btn ed-btn-soft editor-load-more';
      moreBtn.textContent = `Show more (${filtered.length - slice.length} remaining)`;
      moreBtn.addEventListener('click', () => {
        editorState.visibleLimit += PAGE_SIZE;
        renderAssetList();
      });
      frag.appendChild(moreBtn);
    }
  }

  list.innerHTML = '';
  list.appendChild(frag);

  if (editorState.active && editorState.drawerTab === 'assets') {
    if (!thumbObserver) setupThumbObserver();
    if (thumbObserver) {
      list.querySelectorAll('.editor-asset-item').forEach((btn) => {
        const key = normalizeModelPath(btn.dataset.assetPath);
        if (!thumbCache.has(key)) {
          thumbObserver.observe(btn);
        }
      });
    }
  }
}

function updatePlacedCount() {
  if (editorState.ui.placedCount) {
    const n = editorState.placedItems.length;
    editorState.ui.placedCount.textContent = `${n} placed`;
  }
}

function updateStatusBanner(text) {
  if (editorState.ui.status) {
    editorState.ui.status.textContent = text;
  }
}

function updateInspectorUI() {
  const {
    inspector, inspName, inspCoords, inspMove, inspLockY,
    inspNudgeW, inspNudgeE, inspNudgeN, inspNudgeS, inspRoleSelect, inspDelete
  } = editorState.ui;
  if (!inspector) return;

  const isPlacing = editorState.mode === 'place' && editorState.activeAsset;
  const item = editorState.selectedItem;

  if (!isPlacing && !item) {
    inspector.hidden = true;
    return;
  }

  inspector.hidden = false;

  if (isPlacing) {
    inspName.textContent = `Placing: ${editorState.activeAsset.name}`;
    const deg = Math.round((editorState.ghostRotationY * 180) / Math.PI);
    inspCoords.textContent = `ΔY: ${editorState.ghostYOffset.toFixed(1)} · ${deg}° · ${editorState.ghostScale.toFixed(2)}x`;
    [inspMove, inspLockY, inspNudgeW, inspNudgeE, inspNudgeN, inspNudgeS, inspRoleSelect, inspDelete].forEach((b) => {
      if (b) b.hidden = true;
    });
  } else {
    const obj = item.object;
    inspName.textContent = item.isBuiltinEditable ? `${item.name} (${item.category === 'landmark' ? 'Landmark' : 'Structure'})` : item.name;
    const deg = Math.round((obj.rotation.y * 180) / Math.PI);
    inspCoords.textContent = `Y: ${obj.position.y.toFixed(2)} · ${deg}° · ${obj.scale.x.toFixed(2)}x`;
    [inspMove, inspLockY, inspNudgeW, inspNudgeE, inspNudgeN, inspNudgeS, inspDelete].forEach((b) => {
      if (b) b.hidden = false;
    });
    inspMove.textContent = editorState.mode === 'move' ? 'Cancel Move' : 'Move';
    if (inspLockY) {
      inspLockY.textContent = editorState.moveLockY ? 'Y Locked' : 'Lock Y';
      inspLockY.style.background = editorState.moveLockY ? 'var(--accent-sage)' : '';
      inspLockY.style.color = editorState.moveLockY ? '#fffdf8' : '';
    }
    if (inspRoleSelect) {
      inspRoleSelect.hidden = Boolean(item.isBuiltinEditable);
      if (!item.isBuiltinEditable) {
        inspRoleSelect.value = item.role || '';
      }
    }
  }
}

/* =========================================================
   Toggle Build Mode & Initialization
   ========================================================= */

export function setBuildMode(enabled) {
  const next = Boolean(enabled);
  if (editorState.active === next) return;

  editorState.active = next;
  document.body.classList.toggle('build-active', next);

  if (editorState.ui.root) {
    editorState.ui.root.hidden = !next;
  }

  const toggleBtn = document.getElementById('btn-build-mode');
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-active', next);
    toggleBtn.setAttribute('aria-pressed', String(next));
  }

  if (!next) {
    endSculptStroke();
    if (editorState.sculptBrushRing) editorState.sculptBrushRing.visible = false;
    clearGhost();
    selectPlacedItem(null);
    editorState.mode = 'select';
    editorState.activeAsset = null;
    if (thumbObserver) {
      thumbObserver.disconnect();
    }
    thumbQueue.length = 0;
    thumbQueuedKeys.clear();
    notifyLayoutChanged('build-close');
  } else {
    // Lazily discover newly pushed assets/landmarks/ (Village Market, Windmill, Tower, etc.) & assets/crops/
    syncExtraGitHubAssetFolders,
    refreshAssetCatalog();
    if (editorState.drawerTab === 'terrain') {
      syncTerrainControlsUI();
      syncSurfaceControlsUI();
      updateStatusBanner('Terrain & Surfaces — adjust zones, roads & ground textures');
    } else {
      enterSelectMode();
    }
  }
}

export function toggleBuildMode() {
  setBuildMode(!editorState.active);
}

export async function initEditor() {
  if (!townContext.initialized || !townContext.scene || !townContext.renderer) {
    console.error('[Sunrail Editor] initTown() must run before initEditor().');
    return null;
  }

  editorState.placedGroup = new THREE.Group();
  editorState.placedGroup.name = 'placed-town-objects';
  townContext.scene.add(editorState.placedGroup);

  buildEditorUI();
  loadSavedStickers();
  renderPlacedStickers();

  const toggleBtn = document.getElementById('btn-build-mode');
  toggleBtn?.addEventListener('click', () => toggleBuildMode());

  on('timer:start', () => setBuildMode(false));

  const domEl = townContext.renderer.domElement;
  domEl.addEventListener('pointermove', onCanvasPointerMove);
  domEl.addEventListener('pointerdown', onCanvasPointerDown);
  domEl.addEventListener('pointerup', onCanvasPointerUp);
  window.addEventListener('pointerup', () => {
    if (editorState.isSculpting) endSculptStroke();
  });
  window.addEventListener('pointercancel', () => {
    if (editorState.isSculpting) endSculptStroke();
  });
  window.addEventListener('keydown', onKeyDown);

  window.SunrailEditor = {
    editorState,
    setBuildMode,
    toggleBuildMode,
    switchDrawerTab,
    exportTownLayout,
    placeStickerOneTap,
    clearAllStickers,
    syncExtraGitHubAssetFolders
  };

  await Promise.all([autoloadTownLayout(), loadAssetCatalog()]);
  return editorState;
}

/* =========================================================
   Math Helpers
   ========================================================= */

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function normalizeAngle(rad) {
  const twoPi = Math.PI * 2;
  let a = rad % twoPi;
  if (a > Math.PI) a -= twoPi;
  if (a < -Math.PI) a += twoPi;
  return round3(a);
}
