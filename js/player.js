/**
 * Sunrail Town — AoE2-Style Point-and-Click Character Movement,
 * Live Avatar Customizer & Interactive Building Door Prep
 * Chapter 2, Step 5A
 *
 * Features:
 * 1. Fetches ./data/character_catalog.json (safe stylized fallback avatar if empty/offline)
 * 2. Loads selected character via GLTFLoader + encodeURI(...) with SRGBColorSpace & ~1.75u height normalization
 * 3. THREE.AnimationMixer with automatic Idle/Walk/Wave clip detection + procedural walk-bob fallback
 * 4. AoE2 click/tap-to-walk on walkable terrain with pulsing emerald/gold target ring,
 *    stair/bridge elevation raycasting, ocean water blocking, and smooth sliding obstacle avoidance
 * 5. Free RTS camera preserved + HUD "🎯 Follow" toggle + double-click/tap character to center camera
 * 6. Live Avatar Customizer drawer (model selector, Top/Hair/Accent swatches, accessory toggles, localStorage save)
 * 7. Clicking major buildings walks player to front entrance & shows floating "🚪 Enter Building" pill (Step 5B hook)
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { townContext, getBuiltinEditables } from './town.js';
import { on } from './state.js';

const CHARACTER_CATALOG_URL = './data/character_catalog.json';
const AVATAR_SAVE_KEY = 'sunrail_player_avatar';
const TARGET_CHAR_HEIGHT = 1.75;
const WALK_SPEED = 6.8;
const PLAYER_RADIUS = 0.52;
const DRAG_THRESHOLD_PX = 7;
const DOUBLE_TAP_MS = 320;
const SPAWN_POS = Object.freeze({ x: 0, y: 0.1, z: 4 });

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

const ACCESSORY_REGEX = /(hat|cap|helmet|beanie|beret|crown|glasses|shades|goggle|backpack|bag|pack|satchel|cape|cloak|scarf|prop|tool|umbrella|wing|bow)/i;
const SLOT_REGEX = Object.freeze({
  hair: /(hair|hat|cap|helmet|beanie|beret|headgear|hood|ponytail|bangs|eyebrow|head_acc)/i,
  top: /(shirt|top|torso|jacket|coat|dress|vest|sweater|apron|outfit|cloth|tunic|hoodie|suit|robe|chest|upper)/i,
  accent: /(pant|leg|trouser|short|skirt|shoe|boot|foot|feet|belt|scarf|tie|glove|sleeve|trim|accent|bag|pack|cape|lower)/i
});

const WALKABLE_WATER_MESH_REGEX = /(bridge|harbor|pier|boardwalk|dock|ramp|step|stair|jetty|plank|quay|apron)/i;

// Dedicated LoadingManager so missing external character textures log cleanly without crashing
const loggedMissingCharTex = new Set();
const charLoadingManager = new THREE.LoadingManager();
charLoadingManager.onError = (url) => {
  if (loggedMissingCharTex.has(url)) return;
  loggedMissingCharTex.add(url);
  console.warn(`[Sunrail Player] Missing external character resource (continuing safely): ${url}`);
};

const charLoader = new GLTFLoader(charLoadingManager);
const charTemplateCache = new Map(); // normalizedUrl -> Promise<{ scene, animations }>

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
  catalog: [], // [{ name, path, category }]
  avatarConfig: loadSavedAvatarConfig(),
  root: null, // World-positioned player anchor
  visualPivot: null, // Holds active avatar model (allows procedural walk-bob without drifting Y)
  activeModel: null,
  mixer: null,
  actions: { idle: null, walk: null, wave: null },
  currentAnim: 'idle',
  waveTimer: 0,
  walkPhase: 0,
  hasSkeletalWalk: false,
  slotMaterials: { top: [], hair: [], accent: [] },
  accessories: [], // [{ key, label, meshes: [] }]

  // Movement & AoE2 Waypoint
  targetPos: null, // THREE.Vector3 | null
  pendingBuilding: null, // { id, name, interiorId, doorPos, facePos, object }
  activeDoorPrompt: null,
  targetRings: [], // [{ group, age, duration }]
  colliders: [],
  colliderRefreshTimer: 0,

  // Camera follow & focus
  followCamera: false,
  cameraCenterAnim: null, // { startTarget, endTarget, startCam, endCam, elapsed, duration }
  lastPlayerTapTime: 0,

  // Pointer tracking (distinguishes single taps from camera drags or pinch-zoom)
  activePointers: new Set(),
  pointerDownPos: null,
  pointerDownId: null,
  pointerWasMultiTouch: false,

  // UI handles
  drawerOpen: false,
  ui: {}
};

/* =========================================================
   Persistence (localStorage: sunrail_player_avatar)
   ========================================================= */

function createDefaultAvatarConfig() {
  return {
    modelPath: null,
    colors: { top: null, hair: null, accent: null },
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
    return {
      modelPath: typeof parsed.modelPath === 'string' ? parsed.modelPath : null,
      colors: {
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
   Path Helpers & Character Catalog Loader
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

function cleanCharacterName(pathStr, explicitName) {
  if (explicitName && typeof explicitName === 'string' && explicitName.trim()) {
    return explicitName.trim();
  }
  const file = safeDecodeURI(String(pathStr).split('/').pop() || 'Traveler');
  return file
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/\s+by\s+(poly\s+by\s+google|anonymous|quaternius)\s*-\s*[\w-]+$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCharacterCatalogJson(raw) {
  const results = [];
  const seen = new Set();

  function pushEntry(pathVal, nameVal, categoryVal) {
    const path = normalizeModelPath(pathVal);
    if (!path || !/\.(glb|gltf)(\?.*)?$/i.test(path)) return;
    const dedupe = safeDecodeURI(path).toLowerCase();
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    results.push({
      name: cleanCharacterName(path, nameVal),
      category: categoryVal || 'Characters',
      path
    });
  }

  function walk(node, inheritedCat = 'Characters') {
    if (!node) return;
    if (typeof node === 'string') {
      pushEntry(node, null, inheritedCat);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string') {
          pushEntry(item, null, inheritedCat);
        } else if (item && typeof item === 'object') {
          const p = item.path || item.modelPath || item.file || item.url || item.src;
          if (p) {
            pushEntry(p, item.name || item.label || item.id, item.category || item.group || inheritedCat);
          } else {
            walk(item, item.category || item.name || inheritedCat);
          }
        }
      }
      return;
    }
    if (typeof node === 'object') {
      for (const listKey of ['characters', 'assets', 'models', 'items']) {
        if (Array.isArray(node[listKey])) {
          walk(node[listKey], inheritedCat);
          return;
        }
      }
      if (node.categories && typeof node.categories === 'object') {
        walk(node.categories, inheritedCat);
        return;
      }
      const skip = new Set(['version', 'generatedAt', 'total', 'count', 'basePath']);
      for (const [k, v] of Object.entries(node)) {
        if (skip.has(k)) continue;
        walk(v, k);
      }
    }
  }

  walk(raw);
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
      console.info(`[Sunrail Player] Loaded ${parsed.length} character(s) from ${CHARACTER_CATALOG_URL}.`);
      return parsed;
    }
  } catch (err) {
    console.warn(`[Sunrail Player] Character catalog fallback active (${err.message}).`);
  }

  playerState.catalog = [{ name: 'Sunrail Traveler (Default)', category: 'Starter', path: '__fallback__' }];
  return playerState.catalog;
}

/* =========================================================
   Stylized Low-Poly Fallback Avatar & GLTF Character Loader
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

  // Legs (pants)
  [-0.14, 0.14].forEach((lx, idx) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.62, 7), pantsMat);
    leg.name = `Pants_Leg_${idx + 1}`;
    leg.position.set(lx, 0.31, 0);
    leg.castShadow = true;
    group.add(leg);
  });

  // Torso (shirt)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.62, 8), shirtMat);
  torso.name = 'Outfit_Shirt';
  torso.position.y = 0.9;
  torso.castShadow = true;
  group.add(torso);

  // Arms
  [-0.31, 0.31].forEach((ax, idx) => {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.5, 6), shirtMat);
    arm.name = `Outfit_Sleeve_${idx + 1}`;
    arm.position.set(ax, 0.9, 0);
    arm.rotation.z = idx === 0 ? 0.18 : -0.18;
    arm.castShadow = true;
    group.add(arm);
  });

  // Head + eyes facing +Z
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

  // Toggleable Accessories: Straw Hat, Glasses, Backpack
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
        console.warn(`[Sunrail Player] Failed to load character "${normalized}":`, err?.message || err);
        resolve(createFallbackAvatar());
      }
    );
  });

  charTemplateCache.set(url, promise);
  return promise;
}

/**
 * Safely clones a loaded character (including SkinnedMesh skeletons when present),
 * clones all materials independently, fixes sRGB color spaces, normalizes height to ~1.75u,
 * and grounds feet cleanly at Y = 0.
 */
function prepareCharacterInstance(loaded) {
  const model = loaded.scene;

  // Clone materials so tinting never mutates cached templates or future NPCs
  model.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false; // Prevent skinned meshes from popping out at steep angles

    const hasVertColors = Boolean(child.geometry?.attributes?.color);
    const cloneMat = (srcMat) => {
      if (!srcMat) return srcMat;
      const m = srcMat.clone();
      if (hasVertColors && 'vertexColors' in m) m.vertexColors = true;
      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.needsUpdate = true;
      }
      if (m.emissiveMap) {
        m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        m.emissiveMap.needsUpdate = true;
      }
      if (m.isMeshStandardMaterial && !m.metalnessMap && m.metalness > 0.85 && m.roughness > 0.65) {
        m.metalness = 0.12;
      }
      m.userData.baseColorHex = typeof srcMat.userData?.baseColorHex === 'number'
        ? srcMat.userData.baseColorHex
        : (m.color ? m.color.getHex() : 0xffffff);
      m.needsUpdate = true;
      return m;
    };

    if (Array.isArray(child.material)) {
      child.material = child.material.map(cloneMat);
    } else if (child.material) {
      child.material = cloneMat(child.material);
    }
  });

  // Normalize height to ~1.75 world units & center feet cleanly at (0, 0, 0)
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
   Material Slot Classification, Coloring & Accessory Toggles
   ========================================================= */

function indexCharacterSlotsAndAccessories(wrapper) {
  const slots = { top: new Set(), hair: new Set(), accent: new Set() };
  const unassignedMeshes = [];
  const accMap = new Map();

  wrapper.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(wrapper);
  const fullMinY = fullBox.isEmpty() ? 0 : fullBox.min.y;
  const fullH = Math.max(0.2, fullBox.isEmpty() ? TARGET_CHAR_HEIGHT : (fullBox.max.y - fullBox.min.y));

  wrapper.traverse((node) => {
    // Detect optional accessory sub-meshes/groups
    const nodeName = String(node.name || '');
    if (node !== wrapper && ACCESSORY_REGEX.test(nodeName)) {
      const m = nodeName.match(ACCESSORY_REGEX);
      const key = m ? m[1].toLowerCase() : nodeName.toLowerCase();
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      if (!accMap.has(key)) {
        accMap.set(key, { key, label, nodes: [] });
      }
      // Avoid double-registering children already under a registered accessory parent
      const alreadyChild = accMap.get(key).nodes.some((n) => isDescendantOf(node, n));
      if (!alreadyChild) {
        accMap.get(key).nodes.push(node);
      }
    }

    if (!node.isMesh || !node.material) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    const combinedName = `${node.name || ''} ${node.parent?.name || ''} ${mats.map((m) => m?.name || '').join(' ')}`;

    let matchedSlot = null;
    if (SLOT_REGEX.hair.test(combinedName)) matchedSlot = 'hair';
    else if (SLOT_REGEX.top.test(combinedName)) matchedSlot = 'top';
    else if (SLOT_REGEX.accent.test(combinedName)) matchedSlot = 'accent';

    if (matchedSlot) {
      mats.forEach((m) => { if (m?.color) slots[matchedSlot].add(m); });
    } else if (!/(skin|face|eye|mouth|head_skin|pupil|teeth)/i.test(combinedName)) {
      const mb = new THREE.Box3().setFromObject(node);
      const midY = mb.isEmpty() ? fullMinY + fullH * 0.5 : (mb.min.y + mb.max.y) * 0.5;
      const relY = (midY - fullMinY) / fullH;
      unassignedMeshes.push({ relY, mats });
    }
  });

  // Fallback vertical heuristic if a model uses generic mesh names (e.g. "Mesh_0", "Cube.001")
  for (const item of unassignedMeshes) {
    let targetSlot = 'top';
    if (item.relY >= 0.72 && slots.hair.size === 0) targetSlot = 'hair';
    else if (item.relY <= 0.38 && slots.accent.size === 0) targetSlot = 'accent';
    item.mats.forEach((m) => { if (m?.color) slots[targetSlot].add(m); });
  }

  // If the entire character uses a single unified texture-atlas material, link Top swatch to it
  if (slots.top.size === 0 && slots.hair.size === 0 && slots.accent.size === 0) {
    wrapper.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => { if (m?.color) slots.top.add(m); });
    });
  }

  playerState.slotMaterials = {
    top: Array.from(slots.top),
    hair: Array.from(slots.hair),
    accent: Array.from(slots.accent)
  };
  playerState.accessories = Array.from(accMap.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function applyAvatarColorsToModel() {
  for (const slotKey of ['top', 'hair', 'accent']) {
    const hex = playerState.avatarConfig.colors?.[slotKey] || null;
    const mats = playerState.slotMaterials[slotKey] || [];
    for (const mat of mats) {
      if (!mat?.color) continue;
      if (hex) {
        mat.color.set(hex);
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
    acc.nodes.forEach((node) => {
      node.visible = visible;
    });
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
   Swap Active Character Model
   ========================================================= */

async function equipCharacter(modelPath, { save = true } = {}) {
  const chosen = modelPath || playerState.catalog[0]?.path || '__fallback__';
  if (save) {
    playerState.avatarConfig.modelPath = chosen;
    saveAvatarConfig();
  }

  // Clear previous model cleanly
  if (playerState.activeModel && playerState.visualPivot) {
    playerState.visualPivot.remove(playerState.activeModel);
    playerState.activeModel = null;
  }

  const loaded = await loadCharacterAsset(chosen);
  // Guard if user switched again while loading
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
  renderAccessoryTogglesUI();
  syncCustomizerUI();
}

/* =========================================================
   Terrain Raycasting, Water Avoidance & Sliding Obstacle Colliders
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

function isObjectVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * Samples walkable ground elevation at (x, z) from `fromY` downward.
 * Returns `{ y, isWalkableDeck, mesh }` or null if over open water/void.
 */
function sampleTerrainAt(x, z, fromY = 26) {
  if (!townContext.groundMeshes?.length) return null;
  raycaster.set(tmpVecA.set(x, fromY, z), downDir);
  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);

  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    const meshName = `${h.object.name || ''} ${h.object.parent?.name || ''}`;
    const isWalkableDeck = WALKABLE_WATER_MESH_REGEX.test(meshName);
    const y = h.point.y;
    // Allow bridges & wooden harbor pier/boardwalk even at Y = -0.35, block deep ocean (< -0.15)
    if (y < -0.15 && !isWalkableDeck) {
      continue;
    }
    return { y, isWalkableDeck, mesh: h.object };
  }
  return null;
}

function matchEnterableBuilding(modelPath, name = '') {
  const norm = safeDecodeURI(normalizeModelPath(modelPath));
  for (const def of ENTERABLE_BUILDINGS) {
    if (def.pattern.test(norm)) {
      return def;
    }
  }
  const lower = `${norm} ${name}`.toLowerCase();
  if (/(train\s*station|library|cafe|house\s*1|house\s*2)/.test(lower)) {
    const clean = cleanCharacterName(norm, name);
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
    // Skip flat ground decals, roads, carpets, small flowers/crops, tracks
    if (/(track|rail|road|path|tile|grass|flower|crop|carpet|rug|pad|bridge|platform)/.test(p)) continue;

    item.object.updateMatrixWorld(true);
    tmpBox.setFromObject(item.object);
    if (tmpBox.isEmpty()) continue;
    tmpBox.getSize(tmpSize);
    tmpBox.getCenter(tmpCenter);

    // Ignore very flat or tiny decorative props
    if (tmpSize.y < 0.7 || Math.max(tmpSize.x, tmpSize.z) < 0.65) continue;

    const enterDef = matchEnterableBuilding(item.modelPath, item.name);
    const footprintR = Math.min(Math.max(tmpSize.x, tmpSize.z) * 0.42, 6.5);
    colliders.push({
      x: tmpCenter.x,
      z: tmpCenter.z,
      radius: footprintR,
      minY: tmpBox.min.y,
      maxY: tmpBox.max.y,
      object: item.object,
      enterDef
    });
  }

  // 2. Solid Hero Landmarks (skip walkable structures: bridges, pier, stairs, viaduct, crop beds)
  const SOLID_BUILTIN_IDS = new Set([
    'landmark_fountain',
    'landmark_clocktower',
    'landmark_greenhouse',
    'landmark_lighthouse',
    'landmark_harbor_shack',
    'landmark_seaplane'
  ]);

  const builtins = getBuiltinEditables();
  for (const b of builtins) {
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
      radius: Math.min(Math.max(tmpSize.x, tmpSize.z) * 0.44, 5.2),
      minY: tmpBox.min.y,
      maxY: tmpBox.max.y,
      object: b.object,
      enterDef: null
    });
  }

  playerState.colliders = colliders;
}

function resolveSlidingCollision(nextX, nextZ, playerY) {
  let x = nextX;
  let z = nextZ;

  for (let pass = 0; pass < 2; pass++) {
    for (const c of playerState.colliders) {
      // Only collide with obstacles on the same elevation band
      if (playerY + TARGET_CHAR_HEIGHT < c.minY + 0.1 || playerY > c.maxY + 0.3) continue;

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
   AoE2-Style Pulsing Ground Waypoint Target Ring
   ========================================================= */

function spawnTargetRing(worldPt, isDoor = false) {
  if (!townContext.scene || !worldPt) return;

  const group = new THREE.Group();
  group.position.set(worldPt.x, worldPt.y + 0.09, worldPt.z);

  const outerMat = new THREE.MeshBasicMaterial({
    color: isDoor ? 0xf6c945 : 0x3be891,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.66, 28), outerMat);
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

  playerState.targetRings.push({
    group,
    outerMat,
    innerMat,
    age: 0,
    duration: 0.85
  });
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
   Interactive Building Door Detection (Ready for Step 5B)
   ========================================================= */

function raycastEnterableBuilding(clientX, clientY) {
  if (!townContext.camera) return null;
  const placedItems = window.SunrailEditor?.editorState?.placedItems || [];
  const candidates = [];

  for (const item of placedItems) {
    if (!item?.object || !isObjectVisibleInHierarchy(item.object)) continue;
    const enterDef = matchEnterableBuilding(item.modelPath, item.name);
    if (enterDef) {
      candidates.push({ item, enterDef });
    }
  }
  if (candidates.length === 0) return null;

  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);

  const hits = raycaster.intersectObjects(candidates.map((c) => c.item.object), true);
  if (hits.length === 0) return null;

  let cur = hits[0].object;
  while (cur) {
    const match = candidates.find((c) => c.item.object === cur);
    if (match) return match;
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
  const standOff = Math.max(size.x, size.z) * 0.5 + 1.45;

  // Test local +Z front first, then -Z, +X, -X to pick the cleanest walkable doorstep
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
  if (playerState.followCamera) {
    centerCameraOnPlayer(true);
  }
}

/* =========================================================
   Canvas Pointer Interaction (AoE2 Click/Tap to Walk)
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
  const hits = raycaster.intersectObject(playerState.root, true);
  return hits.length > 0;
}

function raycastWalkableTerrain(clientX, clientY) {
  if (!townContext.camera || !townContext.groundMeshes?.length) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, townContext.camera);

  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);
  for (const h of hits) {
    if (!isObjectVisibleInHierarchy(h.object)) continue;
    const meshName = `${h.object.name || ''} ${h.object.parent?.name || ''}`;
    const isWalkableDeck = WALKABLE_WATER_MESH_REGEX.test(meshName);
    if (h.point.y < -0.15 && !isWalkableDeck) {
      return null;
    }
    return h.point.clone();
  }
  return null;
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

  // Ignore pinch/zoom multi-touch gestures or camera orbit drags
  if (playerState.pointerWasMultiTouch) return;
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > DRAG_THRESHOLD_PX) return;

  // Pause point-and-click movement completely in Build Mode or Focus Mode
  if (isBuildModeOn() || isFocusModeOn()) return;

  // 1. Check click/double-tap on the player character (centers camera + wave emote!)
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

  // 2. Check click on an enterable major building -> walk to front entrance!
  const buildingHit = raycastEnterableBuilding(e.clientX, e.clientY);
  if (buildingHit) {
    rebuildObstacleColliders();
    const { doorPos, facePos } = computeBuildingFrontEntrance(buildingHit.item);
    playerState.targetPos = doorPos.clone();
    playerState.pendingBuilding = {
      id: buildingHit.item.id,
      modelPath: buildingHit.item.modelPath,
      label: buildingHit.enterDef.label,
      interiorId: buildingHit.enterDef.interiorId,
      doorPos,
      facePos
    };
    hideEnterBuildingPill();
    spawnTargetRing(doorPos, true);
    return;
  }

  // 3. Regular AoE2 point-and-click walk on walkable terrain
  const hitPt = raycastWalkableTerrain(e.clientX, e.clientY);
  if (!hitPt) return;

  rebuildObstacleColliders();
  playerState.pendingBuilding = null;
  hideEnterBuildingPill();
  playerState.targetPos = hitPt;
  spawnTargetRing(hitPt, false);
}

function onCanvasPointerCancel(e) {
  playerState.activePointers.delete(e.pointerId);
  if (playerState.pointerDownId === e.pointerId) {
    playerState.pointerDownId = null;
    playerState.pointerDownPos = null;
  }
}

/* =========================================================
   Avatar Customizer Drawer UI & HUD Controls
   ========================================================= */

function setAvatarDrawerOpen(open) {
  const next = Boolean(open);
  playerState.drawerOpen = next;
  if (playerState.ui.drawer) {
    playerState.ui.drawer.hidden = !next;
  }
  if (playerState.ui.btnAvatar) {
    playerState.ui.btnAvatar.classList.toggle('is-active', next);
    playerState.ui.btnAvatar.setAttribute('aria-pressed', String(next));
  }
  if (next) {
    // Close Build Mode if open so HUD stays uncluttered
    window.SunrailEditor?.setBuildMode?.(false);
    syncCustomizerUI();
  }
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
    if (sw.hex) {
      btn.style.background = sw.hex;
    } else {
      btn.textContent = '↺';
    }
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
    note.textContent = 'No detachable accessories on this model.';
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
  const { modelSelect, modelPills, swatchesTop, swatchesHair, swatchesAccent } = playerState.ui;
  const activePath = playerState.avatarConfig.modelPath || playerState.catalog[0]?.path || '__fallback__';

  if (modelSelect) {
    modelSelect.innerHTML = '';
    playerState.catalog.forEach((entry) => {
      const opt = document.createElement('option');
      opt.value = entry.path;
      opt.textContent = entry.name;
      modelSelect.appendChild(opt);
    });
    modelSelect.value = activePath;
  }

  if (modelPills) {
    modelPills.innerHTML = '';
    playerState.catalog.slice(0, 12).forEach((entry) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `avatar-model-pill${entry.path === activePath ? ' is-active' : ''}`;
      btn.textContent = entry.name;
      btn.addEventListener('click', () => equipCharacter(entry.path));
      modelPills.appendChild(btn);
    });
  }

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
    modelSelect: document.getElementById('avatar-model-select'),
    modelPills: document.getElementById('avatar-model-pills'),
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

  playerState.ui.modelSelect?.addEventListener('change', (e) => {
    equipCharacter(e.target.value);
  });

  playerState.ui.btnResetAvatar?.addEventListener('click', () => {
    playerState.avatarConfig.colors = { top: null, hair: null, accent: null };
    playerState.avatarConfig.hiddenAccessories = [];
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

  // Hide Avatar drawer & door pill when entering Focus Mode or Build Mode
  on('timer:start', () => {
    setAvatarDrawerOpen(false);
    hideEnterBuildingPill();
    playerState.targetPos = null;
  });

  const buildBtn = document.getElementById('btn-build-mode');
  buildBtn?.addEventListener('click', () => {
    window.setTimeout(() => {
      if (isBuildModeOn()) {
        setAvatarDrawerOpen(false);
        hideEnterBuildingPill();
        playerState.targetPos = null;
      } else {
        rebuildObstacleColliders();
      }
    }, 0);
  });
}

/* =========================================================
   Per-Frame Movement, Animation & Smart Camera Update (60 FPS)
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

  // Periodic collider refresh in case buildings were added/moved
  playerState.colliderRefreshTimer += dt;
  if (playerState.colliderRefreshTimer > 1.8 && !isBuildModeOn()) {
    playerState.colliderRefreshTimer = 0;
    rebuildObstacleColliders();
  }

  // 1. Update AoE2 waypoint target rings
  updateTargetRings(dt);

  // 2. Smooth AoE2 Steering & Terrain Following
  let isMoving = false;
  if (playerState.targetPos && !isBuildModeOn()) {
    const dx = playerState.targetPos.x - root.position.x;
    const dz = playerState.targetPos.z - root.position.z;
    const distXZ = Math.hypot(dx, dz);

    if (distXZ <= 0.24) {
      // Arrived at waypoint!
      playerState.targetPos = null;
      if (playerState.pendingBuilding) {
        const b = playerState.pendingBuilding;
        playerState.pendingBuilding = null;
        // Face the building entrance cleanly
        const fdx = b.facePos.x - root.position.x;
        const fdz = b.facePos.z - root.position.z;
        root.rotation.y = Math.atan2(fdx, fdz);
        triggerWaveEmote();
        showEnterBuildingPill(b);
      }
    } else {
      const step = Math.min(distXZ, WALK_SPEED * dt);
      const dirX = dx / distXZ;
      const dirZ = dz / distXZ;
      const desiredX = root.position.x + dirX * step;
      const desiredZ = root.position.z + dirZ * step;

      // Sliding collision around buildings & landmarks
      const slid = resolveSlidingCollision(desiredX, desiredZ, root.position.y);

      // Verify walkable terrain & prevent stepping off into deep ocean or up sheer cliffs
      const terrain = sampleTerrainAt(slid.x, slid.z, root.position.y + 3.0);
      const blockedByCliff = !terrain || (terrain.y - root.position.y) > 1.65 || (root.position.y - terrain.y) > 2.4;

      if (!blockedByCliff) {
        const actualMove = Math.hypot(slid.x - root.position.x, slid.z - root.position.z);
        if (actualMove > 0.004) {
          root.position.x = slid.x;
          root.position.z = slid.z;
          // Smooth vertical interpolation up stairs & across arched bridges
          root.position.y = THREE.MathUtils.lerp(root.position.y, terrain.y, Math.min(1, dt * 16));

          const targetAngle = Math.atan2(slid.x - prevX, slid.z - prevZ);
          root.rotation.y += shortestAngleDelta(root.rotation.y, targetAngle) * Math.min(1, dt * 12);
          isMoving = true;
        } else {
          // Blocked directly against obstacle — stop cleanly
          playerState.targetPos = null;
        }
      } else {
        // Blocked by ocean edge or steep cliff — stop cleanly at edge
        playerState.targetPos = null;
      }
    }
  }

  // 3. Skeletal AnimationMixer + Procedural Walk-Bob / Idle Breathing Fallback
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

  // 4. Smart Camera: Smooth Centering Animation OR Live Follow (preserves free OrbitControls!)
  const controls = townContext.controls;
  const camera = townContext.camera;

  if (playerState.cameraCenterAnim && controls && camera) {
    const anim = playerState.cameraCenterAnim;
    anim.elapsed += dt;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = t * t * (3 - 2 * t);
    controls.target.lerpVectors(anim.startTarget, anim.endTarget, ease);
    camera.position.lerpVectors(anim.startCam, anim.endCam, ease);
    if (t >= 1) {
      playerState.cameraCenterAnim = null;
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

  // Create player root + visual bob pivot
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

  // Resolve initial character path from localStorage or first catalog item
  const savedPath = playerState.avatarConfig.modelPath;
  const isValidSaved = savedPath && playerState.catalog.some((c) => c.path === savedPath);
  const initialPath = isValidSaved ? savedPath : (playerState.catalog[0]?.path || '__fallback__');
  playerState.avatarConfig.modelPath = initialPath;

  await equipCharacter(initialPath, { save: false });
  rebuildObstacleColliders();

  // Bind AoE2 click/tap-to-walk on the 3D canvas
  const domEl = townContext.renderer.domElement;
  domEl.addEventListener('pointerdown', onCanvasPointerDown);
  domEl.addEventListener('pointerup', onCanvasPointerUp);
  domEl.addEventListener('pointercancel', onCanvasPointerCancel);

  playerState.initialized = true;

  // Clean debug & Step 5B integration handle
  window.SunrailPlayer = {
    playerState,
    equipCharacter,
    centerCameraOnPlayer,
    setFollowCamera,
    setAvatarDrawerOpen,
    triggerWaveEmote,
    rebuildObstacleColliders
  };

  console.info(`[Sunrail Player] Spawned on Central Plaza (${SPAWN_POS.x}, ${spawnY.toFixed(2)}, ${SPAWN_POS.z}) — AoE2 movement & Avatar Customizer ready.`);
  return playerState;
}
