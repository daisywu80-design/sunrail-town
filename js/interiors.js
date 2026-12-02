/**
 * Sunrail Town — Richly Furnished 3D Pocket-World Interiors
 * Chapter 2, Step 5B (Full Build: My House [3 Live Styles], Two-Story Grand Library, Cozy Cafe)
 *
 * Key Architecture & Safety Standards:
 *  - Real-world proportional scaling relative to the ~1.65u-1.75u player avatar (NO maxDim squashing)
 *  - Exact 2.0 x 2.0 floor tile grid (y = 0 surface, ~0.15 thickness) & 2.0W x 3.2H flush walls/windows
 *  - Soft procedural contact shadow discs under character & furniture (0 dynamic shadow-casting lights)
 *  - Click-to-walk on ANY floor tile (Ground & 2F Mezzanine), seat, desk, bed, staircase, or exit mat
 *  - Crash-proof VRAM guards: hides exterior town, disposes exterior shadow maps, caps pixelRatio,
 *    sequential Meshopt-enabled GLB loading, in-memory modelCache, and <=512px texture downscaling
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { townContext } from './town.js';
import { on, startTimer, selectPreset, state as gameState, getTimerSnapshot } from './state.js';

const ENTERABLE_INTERIOR_IDS = new Set(['cafe', 'library', 'my_house']);
const HOUSE_STYLE_STORAGE_KEY = 'sunrail_my_house_style';
const HOUSE_STYLES = Object.freeze(['modern', 'cottage', 'bazaar']);
const HOUSE_STYLE_LABELS = Object.freeze({
  modern: 'Modern',
  cottage: 'Warm Cottage',
  bazaar: 'Grand Bazaar'
});

const ROOM_WALK_SPEED = 5.4;
const FLOOR_CHAR_Y = 0.05;
const LIBRARY_MEZZ_Y = 2.8;
const DRAG_THRESHOLD_PX = 7;
const MODEL_LOAD_TIMEOUT_MS = 12000;
const MAX_TEXTURE_DIM = 512;

// Strict on-demand GLB template cache (reuses geometries & downscaled textures across room visits)
const loggedMissingTex = new Set();
const interiorLoadingManager = new THREE.LoadingManager();
interiorLoadingManager.onError = (url) => {
  if (loggedMissingTex.has(url)) return;
  loggedMissingTex.add(url);
  console.warn(`[Sunrail Interiors] Missing resource (continuing safely): ${url}`);
};

const interiorLoader = new GLTFLoader(interiorLoadingManager);
interiorLoader.setMeshoptDecoder(MeshoptDecoder);

const modelCache = new Map(); // encodedUrl -> { scene, rawSize, rawCenter, rawMinY }

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const tmpVec = new THREE.Vector3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();

// Shared contact shadow disc assets (1 tiny 64x64 radial texture + 1 PlaneGeometry = ~0 VRAM)
let sharedContactShadowGeo = null;
let sharedContactShadowMat = null;

function getContactShadowResources() {
  if (sharedContactShadowGeo && sharedContactShadowMat) {
    return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(18, 16, 22, 0.42)');
  grad.addColorStop(0.55, 'rgba(18, 16, 22, 0.20)');
  grad.addColorStop(1, 'rgba(18, 16, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedContactShadowGeo = new THREE.PlaneGeometry(1, 1);
  sharedContactShadowGeo.rotateX(-Math.PI / 2);
  sharedContactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.9
  });
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

function addContactShadow(parent, x, y, z, radiusX = 0.75, radiusZ = null) {
  const { geo, mat } = getContactShadowResources();
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, y + 0.015, z);
  disc.scale.set(radiusX * 2, 1, (radiusZ ?? radiusX) * 2);
  disc.renderOrder = 2;
  parent.add(disc);
  return disc;
}

function loadSavedHouseStyle() {
  try {
    const saved = window.localStorage.getItem(HOUSE_STYLE_STORAGE_KEY);
    if (saved && HOUSE_STYLES.includes(saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return 'modern';
}

function saveHouseStyle(styleKey) {
  try {
    window.localStorage.setItem(HOUSE_STYLE_STORAGE_KEY, styleKey);
  } catch {
    // Ignore storage errors
  }
}

const interiorState = {
  active: false,
  transitioning: false,
  roomId: null, // 'cafe' | 'library' | 'my_house'
  houseStyle: loadSavedHouseStyle(),
  buildingTarget: null,
  exteriorPlayerPos: new THREE.Vector3(),
  exteriorPlayerRotY: 0,
  savedExteriorPixelRatio: 1,
  savedExteriorShadowEnabled: true,

  // Dedicated 3D Pocket-World Scene & Camera
  scene: null,
  camera: null,
  controls: null,
  roomGroup: null,
  roomBounds: { halfW: 4.5, halfD: 4.5 },
  walkableFloors: [], // [{ mesh, floor: 1 | 2, y }]
  playerShadowDisc: null,

  // Interior Interactive Spots & Navigation
  interactables: [],
  hoveredSpot: null,
  hoverRing: null,
  floorClickRing: null,
  floorClickAge: 99,
  pathQueue: [],
  pendingArrivalSpot: null,
  activeActionSpot: null,
  seatedSpot: null,
  currentFloor: 1,

  // Smooth Camera Preset Lerp (yields immediately when user orbits/zooms)
  cameraLerp: null,
  userCameraOverride: false,

  // Pointer Tracking
  activePointers: new Set(),
  pointerDownId: null,
  pointerDownPos: null,
  pointerWasMultiTouch: false,
  lastHoverCheckTs: 0,

  ui: {}
};

let activeRoomMeta = null;

export function isInteriorActive() {
  return interiorState.active || interiorState.transitioning;
}

export function isEnterableInteriorId(interiorId) {
  return ENTERABLE_INTERIOR_IDS.has(String(interiorId || ''));
}

/* =========================================================
   Safe URL Normalization, <=512px Texture Downscaling & VRAM Cleanup
   ========================================================= */

function safeDecodeURI(str) {
  try {
    return decodeURI(String(str || ''));
  } catch {
    return String(str || '');
  }
}

function normalizeAssetUrl(rawPath) {
  const str = String(rawPath || '').trim().replace(/\\/g, '/');
  const prefixed = str.startsWith('./') ? str : (str.startsWith('/') ? `.${str}` : `./${str}`);
  return encodeURI(safeDecodeURI(prefixed));
}

function downscaleTextureIfNeeded(tex) {
  if (!tex || !tex.image || tex.userData?.__downscaled512) return;
  const img = tex.image;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w <= MAX_TEXTURE_DIM && h <= MAX_TEXTURE_DIM) {
    tex.userData.__downscaled512 = true;
    return;
  }
  try {
    const scale = MAX_TEXTURE_DIM / Math.max(w, h);
    const nw = Math.max(2, Math.round(w * scale));
    const nh = Math.max(2, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = nw;
    canvas.height = nh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, nw, nh);
    tex.image = canvas;
    tex.generateMipmaps = true;
    tex.userData.__downscaled512 = true;
    tex.needsUpdate = true;
  } catch {
    // Keep original if image is tainted/unreadable
  }
}

function fixTemplateMaterials(root) {
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = false;

    const hasVertColors = Boolean(child.geometry?.attributes?.color);
    const fixMat = (mat) => {
      if (!mat) return mat;
      if (hasVertColors && 'vertexColors' in mat) mat.vertexColors = true;
      if ('metalness' in mat) mat.metalness = 0.05;
      if ('roughness' in mat) mat.roughness = Math.max(0.68, mat.roughness ?? 0.84);
      if ('metalnessMap' in mat && mat.metalnessMap) mat.metalnessMap = null;
      if (mat.map) {
        downscaleTextureIfNeeded(mat.map);
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.needsUpdate = true;
      }
      if (mat.emissiveMap) {
        downscaleTextureIfNeeded(mat.emissiveMap);
        mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        mat.emissiveMap.needsUpdate = true;
      }
      if (mat.normalMap) downscaleTextureIfNeeded(mat.normalMap);
      if (mat.roughnessMap) downscaleTextureIfNeeded(mat.roughnessMap);
      mat.needsUpdate = true;
      return mat;
    };

    if (Array.isArray(child.material)) child.material = child.material.map(fixMat);
    else if (child.material) child.material = fixMat(child.material);
  });
}

function createProceduralFallbackTemplate(label = 'Prop') {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.8, 1.0),
    new THREE.MeshStandardMaterial({ color: 0xcfa078, roughness: 0.85, metalness: 0.05 })
  );
  mesh.position.y = 0.4;
  g.add(mesh);
  g.userData.fallbackLabel = label;
  return {
    scene: g,
    rawSize: new THREE.Vector3(1.0, 0.8, 1.0),
    rawCenter: new THREE.Vector3(0, 0.4, 0),
    rawMinY: 0
  };
}

function measureTemplateBounds(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) {
    return {
      rawSize: new THREE.Vector3(1, 1, 1),
      rawCenter: new THREE.Vector3(0, 0.5, 0),
      rawMinY: 0
    };
  }
  return {
    rawSize: box.getSize(new THREE.Vector3()),
    rawCenter: box.getCenter(new THREE.Vector3()),
    rawMinY: box.min.y
  };
}

function disposeRoomGroup(group) {
  if (!group) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();

  group.traverse((node) => {
    if (!node.isMesh) return;
    if (node.userData?.isRoomProcedural && node.geometry && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      node.geometry.dispose();
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      if (!m || disposedMats.has(m)) continue;
      if (node.userData?.isRoomProcedural || m.userData?.isClonedTintMat) {
        disposedMats.add(m);
        if (m.map && m.userData?.ownsTexture) m.map.dispose();
        m.dispose();
      }
    }
  });

  if (group.parent) group.parent.remove(group);
  group.clear();
  townContext.renderer?.renderLists?.dispose?.();
}

function freeExteriorGPUCaches() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (renderer) {
    interiorState.savedExteriorPixelRatio = renderer.getPixelRatio();
    interiorState.savedExteriorShadowEnabled = Boolean(renderer.shadowMap?.enabled);
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  if (extScene) {
    extScene.traverse((obj) => {
      if (obj.isLight && obj.shadow && obj.shadow.map) {
        obj.shadow.map.dispose();
        obj.shadow.map = null;
      }
    });
  }

  renderer?.renderLists?.dispose?.();
}

function restoreExteriorGPUSettings() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (extScene) extScene.visible = true;
  if (renderer) {
    renderer.shadowMap.enabled = interiorState.savedExteriorShadowEnabled;
    renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.renderLists?.dispose?.();
  }
}

/* =========================================================
   Sequential Meshopt GLB Loader + In-Memory modelCache
   ========================================================= */

async function loadSingleGLB(rawPath, fallbackPaths = []) {
  const primaryUrl = normalizeAssetUrl(rawPath);
  if (modelCache.has(primaryUrl)) {
    return modelCache.get(primaryUrl);
  }

  try {
    await MeshoptDecoder?.ready;
  } catch (err) {
    console.warn('[Interior] MeshoptDecoder.ready warning:', err?.message || err);
  }

  const candidates = [rawPath, ...fallbackPaths].filter(Boolean);
  for (const cand of candidates) {
    const candUrl = normalizeAssetUrl(cand);
    if (modelCache.has(candUrl)) {
      const cached = modelCache.get(candUrl);
      modelCache.set(primaryUrl, cached);
      return cached;
    }

    console.log('[Interior]   -> Loading GLB:', candUrl);
    let timeoutId = null;
    try {
      const loadPromise = interiorLoader.loadAsync(candUrl);
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error(`Timeout (${MODEL_LOAD_TIMEOUT_MS}ms)`)), MODEL_LOAD_TIMEOUT_MS);
      });
      const gltf = await Promise.race([loadPromise, timeoutPromise]);
      window.clearTimeout(timeoutId);

      const scene = gltf?.scene || gltf?.scenes?.[0];
      if (!scene) throw new Error('Empty GLB scene');
      fixTemplateMaterials(scene);
      const entry = { scene, ...measureTemplateBounds(scene) };
      modelCache.set(candUrl, entry);
      modelCache.set(primaryUrl, entry);
      console.log('[Interior]   <- Loaded GLB:', candUrl);
      return entry;
    } catch (err) {
      if (timeoutId) window.clearTimeout(timeoutId);
      console.warn(`[Interior]   !! Failed GLB (${candUrl}):`, err?.message || err);
    }
  }

  const fallback = createProceduralFallbackTemplate(rawPath);
  modelCache.set(primaryUrl, fallback);
  return fallback;
}

async function preloadRoomAssets(assetSpecs) {
  const unique = [];
  const seen = new Set();
  for (const spec of assetSpecs) {
    const rawPath = typeof spec === 'string' ? spec : spec.path;
    const fallbackPaths = typeof spec === 'string' ? [] : (spec.fallbackPaths || []);
    const url = normalizeAssetUrl(rawPath);
    if (seen.has(url)) continue;
    seen.add(url);
    unique.push({ rawPath, fallbackPaths });
  }

  console.log('[Interior] 3. Loading room GLBs:', unique.map((u) => u.rawPath));
  for (const item of unique) {
    await loadSingleGLB(item.rawPath, item.fallbackPaths);
  }
}

/* =========================================================
   Real-World Proportional Placement Helpers (NO maxDim Squashing!)
   ========================================================= */

function applyInstanceTint(instance, tintHex = null, emissiveHex = null, emissiveIntensity = 0) {
  if (tintHex === null && emissiveHex === null) return;
  const tintColor = tintHex !== null ? new THREE.Color(tintHex) : null;
  const emissiveColor = emissiveHex !== null ? new THREE.Color(emissiveHex) : null;

  instance.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const cloneAndTint = (src) => {
      if (!src) return src;
      const m = src.clone();
      m.userData.isClonedTintMat = true;
      if (tintColor && m.color) {
        m.color.multiply(tintColor);
      }
      if (emissiveColor && 'emissive' in m) {
        m.emissive.copy(emissiveColor);
        m.emissiveIntensity = emissiveIntensity;
      }
      m.needsUpdate = true;
      return m;
    };
    if (Array.isArray(child.material)) child.material = child.material.map(cloneAndTint);
    else child.material = cloneAndTint(child.material);
  });
}

/**
 * Places a modular floor tile onto an exact 2.0 x 2.0 grid cell with top surface flush at `topY`
 * and clean slab thickness (`~0.15` units).
 */
function placeFloorTile(parent, rawPath, { x = 0, topY = 0, z = 0, sizeX = 2.0, sizeZ = 2.0, thickness = 0.15, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const sx = entry.rawSize.x > 0.01 ? (sizeX + 0.01) / entry.rawSize.x : 1;
  const sy = entry.rawSize.y > 0.005 ? thickness / entry.rawSize.y : 1;
  const sz = entry.rawSize.z > 0.01 ? (sizeZ + 0.01) / entry.rawSize.z : 1;

  instance.scale.set(sx, sy, sz);
  instance.position.set(
    -entry.rawCenter.x * sx,
    -(entry.rawMinY + entry.rawSize.y) * sy, // Top face sits flush at y = 0 inside holder!
    -entry.rawCenter.z * sz
  );

  const holder = new THREE.Group();
  holder.position.set(x, topY, z);
  holder.add(instance);
  parent.add(holder);
  return holder;
}

/**
 * Places a modular wall/window/doorway panel scaled to exact 2.0 wide x 3.2 tall (base flush at `y`).
 * Automatically detects whether the asset's panel width runs along local X or local Z.
 */
function placeWallPanel(parent, rawPath, { x = 0, y = 0, z = 0, rotY = 0, width = 2.0, height = 3.2, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const wideAlongX = entry.rawSize.x >= entry.rawSize.z;
  const rawW = wideAlongX ? entry.rawSize.x : entry.rawSize.z;
  const rawT = wideAlongX ? entry.rawSize.z : entry.rawSize.x;
  const rawH = entry.rawSize.y;

  const sW = rawW > 0.01 ? (width + 0.02) / rawW : 1;
  const sH = rawH > 0.01 ? height / rawH : 1;
  // Keep natural wall depth (~0.24u) without inflating thin frames
  const targetDepth = Math.min(0.28, Math.max(0.16, rawT * sW));
  const sT = rawT > 0.01 ? targetDepth / rawT : sW;

  if (wideAlongX) {
    instance.scale.set(sW, sH, sT);
    instance.position.set(-entry.rawCenter.x * sW, -entry.rawMinY * sH, -entry.rawCenter.z * sT);
  } else {
    // Rotate panel 90deg so its wide face always aligns with local X before applying holder.rotation.y
    const inner = new THREE.Group();
    instance.scale.set(sT, sH, sW);
    instance.position.set(-entry.rawCenter.x * sT, -entry.rawMinY * sH, -entry.rawCenter.z * sW);
    inner.rotation.y = Math.PI / 2;
    inner.add(instance);
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    holder.add(inner);
    parent.add(holder);
    return holder;
  }

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);
  parent.add(holder);
  return holder;
}

/**
 * Places furniture proportionally by real-world target height (uniform scale preserving proportions),
 * grounded flush at `y`, with an optional soft circular contact shadow disc underneath.
 */
function placeFurniture(parent, rawPath, {
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  height = 0.85,
  scaleMul = 1.0,
  tint = null,
  emissive = null,
  emissiveIntensity = 0,
  shadowRadius = 0
} = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint, emissive, emissiveIntensity);

  const s = (entry.rawSize.y > 0.01 ? height / entry.rawSize.y : 1) * scaleMul;
  instance.scale.setScalar(s);
  instance.position.set(
    -entry.rawCenter.x * s,
    -entry.rawMinY * s,
    -entry.rawCenter.z * s
  );

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);
  parent.add(holder);

  if (shadowRadius > 0) {
    addContactShadow(parent, x, y, z, shadowRadius);
  }
  return holder;
}

/**
 * Places flat rugs / doormats scaled by real-world width (uniform XZ scale, thin Y).
 */
function placeRug(parent, rawPath, { x = 0, y = 0.01, z = 0, rotY = 0, width = 2.6, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const maxHoriz = Math.max(entry.rawSize.x, entry.rawSize.z, 0.05);
  const s = width / maxHoriz;
  const sY = entry.rawSize.y > 0.005 ? Math.min(s, 0.05 / entry.rawSize.y) : s;
  instance.scale.set(s, sY, s);
  instance.position.set(-entry.rawCenter.x * s, -entry.rawMinY * sY, -entry.rawCenter.z * s);

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);
  parent.add(holder);
  return holder;
}

/* =========================================================
   Crash-Safe Circular Iris-Wipe Overlay (#141824)
   ========================================================= */

function ensureIrisOverlay() {
  let el = document.getElementById('ac-iris-wipe');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ac-iris-wipe';
    el.className = 'ac-iris-wipe';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  el.style.position = 'fixed';
  el.style.inset = '0';
  el.style.zIndex = '9999';
  el.style.background = '#141824';
  el.style.pointerEvents = 'none';
  el.style.transition = 'clip-path 360ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease';
  if (!interiorState.transitioning) {
    el.style.display = 'none';
    el.style.opacity = '0';
    el.style.clipPath = 'circle(0% at 50% 50%)';
  }
  interiorState.ui.iris = el;
  return el;
}

function playIrisClose() {
  const el = ensureIrisOverlay();
  el.style.display = 'block';
  el.style.pointerEvents = 'auto';
  el.style.opacity = '1';
  el.style.clipPath = 'circle(0% at 50% 50%)';
  void el.offsetWidth;
  el.style.clipPath = 'circle(150% at 50% 50%)';
  return new Promise((resolve) => window.setTimeout(resolve, 380));
}

function playIrisOpen() {
  const el = ensureIrisOverlay();
  el.style.display = 'block';
  el.style.pointerEvents = 'none';
  el.style.clipPath = 'circle(0% at 50% 50%)';
  el.style.opacity = '0';
  return new Promise((resolve) => {
    window.setTimeout(() => {
      el.style.display = 'none';
      resolve();
    }, 380);
  });
}

/* =========================================================
   Dedicated Interior Scene, Lightweight Lighting & Painted Vistas
   ========================================================= */

function ensureInteriorRendererScene() {
  if (interiorState.scene && interiorState.camera && interiorState.controls) return;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bdbf6);

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 120);
  camera.position.set(0, 7.2, 11.0);

  const controls = new OrbitControls(camera, townContext.renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.475;
  controls.minPolarAngle = 0.2;
  controls.minDistance = 3.0;
  controls.maxDistance = 19.0;
  controls.target.set(0, 1.4, -0.5);
  controls.enabled = false;

  controls.addEventListener('start', () => {
    interiorState.userCameraOverride = true;
    interiorState.cameraLerp = null;
  });

  window.addEventListener('resize', () => {
    if (!interiorState.camera) return;
    interiorState.camera.aspect = window.innerWidth / window.innerHeight;
    interiorState.camera.updateProjectionMatrix();
    if (interiorState.active && townContext.renderer) {
      townContext.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      townContext.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  });

  interiorState.scene = scene;
  interiorState.camera = camera;
  interiorState.controls = controls;
}

function addLightweightRoomLights(parent, {
  skyColor = 0xe3f4ff,
  groundColor = 0x8f7154,
  hemiIntensity = 1.25,
  keyColor = 0xfff0d4,
  keyIntensity = 1.25,
  fillColor = 0xffdfba,
  fillIntensity = 0.55
} = {}) {
  // Strictly 0 shadow-casting lights for silky 60 FPS & minimal VRAM
  const hemi = new THREE.HemisphereLight(skyColor, groundColor, hemiIntensity);
  const key = new THREE.DirectionalLight(keyColor, keyIntensity);
  key.position.set(6, 10, -7);
  key.castShadow = false;

  const fill = new THREE.DirectionalLight(fillColor, fillIntensity);
  fill.position.set(-5, 6, 7);
  fill.castShadow = false;

  parent.add(hemi, key, fill);
}

/**
 * Lightweight 512x256 painted Miyazaki vista outside the panoramic windows:
 *  - 'hills_bridge': Rolling green hills, wooden river bridge, cherry blossom trees & blue ocean (My House)
 *  - 'town_square': Town rooftops, fountain plaza, sakura trees & sparkling sea (Cafe / Library)
 */
function buildPanoramicBackdrop(parent, { variant = 'hills_bridge', dusk = false, yOffset = 3.4, zPos = -14.5 } = {}) {
  if (interiorState.scene) {
    const bgHex = dusk ? 0x1d2536 : (variant === 'hills_bridge' ? 0x9cdbf7 : 0x8fd4f5);
    interiorState.scene.background = new THREE.Color(bgHex);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // 1. Sky Gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 148);
  if (dusk) {
    sky.addColorStop(0, '#2a3d66');
    sky.addColorStop(0.55, '#6a7aa6');
    sky.addColorStop(1, '#f0b884');
  } else if (variant === 'hills_bridge') {
    sky.addColorStop(0, '#5bb4eb');
    sky.addColorStop(0.62, '#9ce0fa');
    sky.addColorStop(1, '#e8f9ff');
  } else {
    sky.addColorStop(0, '#4fa9e5');
    sky.addColorStop(0.6, '#90daf9');
    sky.addColorStop(1, '#dcf5ff');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 150);

  // Fluffy Miyazaki clouds
  ctx.fillStyle = dusk ? 'rgba(255, 224, 192, 0.72)' : 'rgba(255, 253, 246, 0.9)';
  const drawCloud = (cx, cy, r) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.9, cy + 2, r * 0.78, 0, Math.PI * 2);
    ctx.arc(cx - r * 0.85, cy + 3, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(88, 46, 20);
  drawCloud(260, 38, 25);
  drawCloud(425, 52, 19);

  // 2. Sparkling Blue Ocean Band
  const sea = ctx.createLinearGradient(0, 145, 0, 256);
  sea.addColorStop(0, dusk ? '#326f96' : '#4cdbf0');
  sea.addColorStop(0.5, dusk ? '#235178' : '#2db4df');
  sea.addColorStop(1, dusk ? '#1a3b5c' : '#2092c8');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 145, 512, 111);

  // Ocean sun sparkles
  ctx.fillStyle = dusk ? 'rgba(255, 215, 160, 0.5)' : 'rgba(255, 255, 255, 0.58)';
  for (let i = 0; i < 18; i++) {
    ctx.fillRect((i * 71 + 14) % 470, 154 + (i % 6) * 14, 22 + (i % 3) * 12, 2.5);
  }

  // 3. Rolling Green Hills
  ctx.fillStyle = dusk ? '#3f6e50' : '#6dc25b';
  ctx.beginPath();
  ctx.moveTo(0, 190);
  ctx.quadraticCurveTo(95, 118, 205, 162);
  ctx.quadraticCurveTo(320, 112, 435, 158);
  ctx.quadraticCurveTo(480, 142, 512, 165);
  ctx.lineTo(512, 210);
  ctx.lineTo(0, 210);
  ctx.closePath();
  ctx.fill();

  if (variant === 'hills_bridge') {
    // Winding turquoise river + arched wooden bridge
    ctx.fillStyle = '#53e0ee';
    ctx.beginPath();
    ctx.moveTo(215, 152);
    ctx.quadraticCurveTo(255, 185, 240, 240);
    ctx.lineTo(286, 240);
    ctx.quadraticCurveTo(282, 182, 248, 152);
    ctx.closePath();
    ctx.fill();

    // Wooden arched bridge across the river
    ctx.strokeStyle = '#8b5734';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(205, 192);
    ctx.quadraticCurveTo(254, 172, 302, 192);
    ctx.stroke();
    ctx.strokeStyle = '#c88d5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(208, 186);
    ctx.quadraticCurveTo(254, 167, 299, 186);
    ctx.stroke();
  } else {
    // Cozy town rooftops & bell tower silhouette overlooking the square
    const roofs = [
      [110, 156, 42, 28, '#d46648'],
      [168, 150, 48, 34, '#c77d42'],
      [240, 128, 28, 56, '#b84f3a'], // Bell tower
      [304, 154, 46, 30, '#4e8a7d'],
      [368, 158, 42, 26, '#d97852']
    ];
    for (const [rx, ry, rw, rh, rCol] of roofs) {
      ctx.fillStyle = dusk ? '#d9c6a8' : '#f5ead6';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = rCol;
      ctx.beginPath();
      ctx.moveTo(rx - 4, ry);
      ctx.lineTo(rx + rw * 0.5, ry - 18);
      ctx.lineTo(rx + rw + 4, ry);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 4. Cherry Blossom (Sakura) Trees framing both sides
  const drawSakura = (tx, ty, r) => {
    ctx.fillStyle = '#6e472d';
    ctx.fillRect(tx - 3, ty, 6, 26);
    ctx.fillStyle = dusk ? '#e08ca8' : '#ffa4c2';
    ctx.beginPath();
    ctx.arc(tx, ty - 4, r, 0, Math.PI * 2);
    ctx.arc(tx - r * 0.7, ty + 2, r * 0.72, 0, Math.PI * 2);
    ctx.arc(tx + r * 0.7, ty + 2, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
  };
  drawSakura(72, 166, 20);
  drawSakura(142, 174, 15);
  drawSakura(382, 172, 16);
  drawSakura(448, 162, 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  mat.userData.ownsTexture = true;

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(38, 18), mat);
  plane.position.set(0, yOffset, zPos);
  plane.userData.isRoomProcedural = true;
  plane.name = 'panoramic-window-backdrop';
  parent.add(plane);
}

/* =========================================================
   Modular 2.0 x 2.0 Grid Floor & 2.0W x 3.2H Wall Shell Builder
   ========================================================= */

function buildModularRoomShell(parent, {
  gridCols = 5, // 5 = 10x10 room, 6 = 12x12 room
  gridRows = 5,
  floorPath = './assets/interior/floor-wood.glb',
  floorTint = null,
  wallTint = null,
  windowTint = null,
  trimColor = 0x7c5032,
  hasMezzanine = false,
  mezzFloorTint = null,
  brassRailing = false
} = {}) {
  const width = gridCols * 2.0;
  const depth = gridRows * 2.0;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  interiorState.roomBounds = { halfW: halfW - 0.65, halfD: halfD - 0.65 };

  const shell = new THREE.Group();
  shell.name = 'modular-room-shell';

  // 1. Exact 2.0 x 2.0 Floor Grid at y = 0 (thickness ~0.15)
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const fx = -halfW + (c + 0.5) * 2.0;
      const fz = -halfD + (r + 0.5) * 2.0;
      placeFloorTile(shell, floorPath, {
        x: fx,
        topY: 0,
        z: fz,
        sizeX: 2.0,
        sizeZ: 2.0,
        thickness: 0.15,
        tint: floorTint
      });
    }
  }

  // Invisible crisp raycast plane for Ground Floor click-to-walk
  const f1Plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.6, depth - 0.6),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  f1Plane.rotation.x = -Math.PI / 2;
  f1Plane.position.set(0, 0.01, 0);
  f1Plane.userData.isRoomProcedural = true;
  shell.add(f1Plane);
  interiorState.walkableFloors.push({ mesh: f1Plane, floor: 1, y: FLOOR_CHAR_Y });

  // 2. Back Panoramic Wall (-Z): exact 2.0W x 3.2H panels flush at z = -halfD
  for (let c = 0; c < gridCols; c++) {
    const wx = -halfW + (c + 0.5) * 2.0;
    const isWindowSlot = c > 0 && c < gridCols - 1;
    placeWallPanel(shell, isWindowSlot ? './assets/interior/wallWindowSlide.glb' : './assets/interior/wall.glb', {
      x: wx,
      y: 0,
      z: -halfD,
      rotY: 0,
      width: 2.0,
      height: 3.2,
      tint: isWindowSlot ? windowTint : wallTint
    });
  }

  // 3. Left (-X) & Right (+X) Walls: exact 2.0W x 3.2H panels flush at x = ±halfW
  //    Place wallDoorway.glb at the front-right entry panel for authentic architectural framing
  for (let r = 0; r < gridRows; r++) {
    const wz = -halfD + (r + 0.5) * 2.0;
    placeWallPanel(shell, './assets/interior/wall.glb', {
      x: -halfW,
      y: 0,
      z: wz,
      rotY: Math.PI / 2,
      width: 2.0,
      height: 3.2,
      tint: wallTint
    });

    const isRightDoorway = r === gridRows - 1;
    placeWallPanel(shell, isRightDoorway ? './assets/interior/wallDoorway.glb' : './assets/interior/wall.glb', {
      x: halfW,
      y: 0,
      z: wz,
      rotY: -Math.PI / 2,
      width: 2.0,
      height: 3.2,
      tint: wallTint
    });
  }

  // Subtle front cutaway wooden sill bar at +Z so diorama floor feels finished
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.78, metalness: 0.08 });
  const frontSill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, 0.18, 0.2), trimMat);
  frontSill.position.set(0, 0.02, halfD + 0.08);
  frontSill.userData.isRoomProcedural = true;
  shell.add(frontSill);

  // 4. Optional 2nd-Floor Mezzanine Balcony (Two-Story Grand Library at y = 2.8)
  if (hasMezzanine) {
    const mezzY = LIBRARY_MEZZ_Y;
    const mezzRows = 3; // Back 6.0 units (z: -6.0 .. 0.0) of the 12x12 Library!
    for (let r = 0; r < mezzRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        // Leave stair landing opening on the front-left tile (c=0, r=2)
        if (c === 0 && r === mezzRows - 1) continue;
        const fx = -halfW + (c + 0.5) * 2.0;
        const fz = -halfD + (r + 0.5) * 2.0;
        placeFloorTile(shell, floorPath, {
          x: fx,
          topY: mezzY,
          z: fz,
          sizeX: 2.0,
          sizeZ: 2.0,
          thickness: 0.16,
          tint: mezzFloorTint || floorTint
        });
      }
    }

    // Upper tier 2F Walls & Tall Multi-Pane Panoramic Windows (y = 2.8 .. 6.0)
    for (let c = 0; c < gridCols; c++) {
      const wx = -halfW + (c + 0.5) * 2.0;
      const isWin = c > 0 && c < gridCols - 1;
      placeWallPanel(shell, isWin ? './assets/interior/wallWindowSlide.glb' : './assets/interior/wall.glb', {
        x: wx,
        y: mezzY,
        z: -halfD,
        rotY: 0,
        width: 2.0,
        height: 3.2,
        tint: isWin ? windowTint : wallTint
      });
    }
    for (let r = 0; r < mezzRows; r++) {
      const wz = -halfD + (r + 0.5) * 2.0;
      placeWallPanel(shell, './assets/interior/wall.glb', {
        x: -halfW,
        y: mezzY,
        z: wz,
        rotY: Math.PI / 2,
        width: 2.0,
        height: 3.2,
        tint: wallTint
      });
      placeWallPanel(shell, './assets/interior/wall.glb', {
        x: halfW,
        y: mezzY,
        z: wz,
        rotY: -Math.PI / 2,
        width: 2.0,
        height: 3.2,
        tint: wallTint
      });
    }

    // Wooden & Brass Mezzanine Balcony Railing overlooking Floor 1 (z = 0.0, x: -3.8 .. +6.0)
    const railSpan = width - 2.3;
    const railCenterX = 1.15;
    const railZ = -0.08;
    const brassMat = new THREE.MeshStandardMaterial({
      color: brassRailing ? 0xd9a84e : trimColor,
      roughness: 0.45,
      metalness: 0.25
    });

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.1, 0.14), trimMat);
    topRail.position.set(railCenterX, mezzY + 0.92, railZ);
    topRail.userData.isRoomProcedural = true;

    const midRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.06, 0.08), brassMat);
    midRail.position.set(railCenterX, mezzY + 0.48, railZ);
    midRail.userData.isRoomProcedural = true;
    shell.add(topRail, midRail);

    const postCount = 10;
    for (let p = 0; p <= postCount; p++) {
      const px = railCenterX - railSpan * 0.5 + (p / postCount) * railSpan;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), p % 2 === 0 ? trimMat : brassMat);
      post.position.set(px, mezzY + 0.46, railZ);
      post.userData.isRoomProcedural = true;
      shell.add(post);
    }

    // Floor 2 walkable click plane
    const f2Plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.8, mezzRows * 2.0 - 0.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    f2Plane.rotation.x = -Math.PI / 2;
    f2Plane.position.set(0, mezzY + 0.01, -halfD + mezzRows);
    f2Plane.userData.isRoomProcedural = true;
    shell.add(f2Plane);
    interiorState.walkableFloors.push({ mesh: f2Plane, floor: 2, y: mezzY + FLOOR_CHAR_Y });
  }

  parent.add(shell);
  return { shell, width, depth, halfW, halfD };
}

function registerInteriorSpot(spec) {
  spec.object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(spec.object);
  const center = box.isEmpty() ? new THREE.Vector3(spec.x || 0, spec.y || 0, spec.z || 0) : box.getCenter(new THREE.Vector3());
  const size = box.isEmpty() ? new THREE.Vector3(1.2, 1.0, 1.2) : box.getSize(new THREE.Vector3());

  interiorState.interactables.push({
    floor: 1,
    rotY: 0,
    ...spec,
    box,
    center,
    size
  });
}

/* =========================================================
   Room 1: My House — Live Customizable Style (10 x 10)
   Themes: Modern (Default) | Warm Cottage | Grand Bazaar
   ========================================================= */

const MY_HOUSE_THEME_PALETTES = Object.freeze({
  modern: {
    label: 'Modern',
    floorTint: 0xcca47c,       // Contemporary warm oak
    wallTint: 0x5c6470,        // Sleek charcoal paneling
    windowTint: 0x7a828e,
    trimColor: 0x3b4048,
    bedTint: 0xd5dce6,
    rugPath: './assets/interior/rugRectangle.glb',
    rugTint: 0x545d6b,
    lampPath: './assets/interior/lampSquareTable.glb',
    skyColor: 0xe6f4ff,
    keyColor: 0xfff4e0,
    dusk: false
  },
  cottage: {
    label: 'Warm Cottage',
    floorTint: 0xe0b47a,       // Warm honey wood
    wallTint: 0xf7e8ce,        // Cozy cream cottage walls
    windowTint: 0xf2dfc0,
    trimColor: 0x8f5d38,
    bedTint: 0xf2c2a8,         // Warm quilted peach/plaid tint
    rugPath: './assets/interior/rugRounded.glb',
    rugTint: 0xe8c99b,         // Braided warm rug
    lampPath: './assets/interior/lampRoundTable.glb',
    skyColor: 0xffefd8,
    keyColor: 0xffe4b8,
    dusk: false
  },
  bazaar: {
    label: 'Grand Bazaar',
    floorTint: 0xc28754,       // Rustic farmhouse timber
    wallTint: 0xe5c496,        // Sun-warmed ochre plaster
    windowTint: 0xc99660,
    trimColor: 0x734224,
    bedTint: 0xe08d63,         // Vibrant woven blanket tint
    rugPath: './assets/interior/rugRounded.glb',
    rugTint: 0xd46a4c,         // Tapestry terracotta rug
    lampPath: './assets/interior/lampRoundTable.glb',
    skyColor: 0xffe6c4,
    keyColor: 0xffd599,
    dusk: false
  }
});

async function buildMyHouseRoom(parent) {
  const styleKey = HOUSE_STYLES.includes(interiorState.houseStyle) ? interiorState.houseStyle : 'modern';
  const theme = MY_HOUSE_THEME_PALETTES[styleKey];

  addLightweightRoomLights(parent, {
    skyColor: theme.skyColor,
    groundColor: 0x99795c,
    hemiIntensity: 1.32,
    keyColor: theme.keyColor,
    keyIntensity: 1.25
  });

  // Panoramic window vista: green rolling hills, wooden bridge, cherry blossoms & blue ocean
  buildPanoramicBackdrop(parent, { variant: 'hills_bridge', dusk: theme.dusk, yOffset: 3.1, zPos: -14.2 });

  const assetsToLoad = [
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/bedDouble.glb',
    './assets/interior/sideTableDrawers.glb',
    theme.lampPath,
    theme.rugPath,
    './assets/interior/desk.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/laptop.glb',
    './assets/interior/books.glb',
    './assets/interior/pottedPlant.glb',
    './assets/interior/plantSmall1.glb',
    './assets/interior/kitchenCabinet.glb',
    './assets/interior/kitchenStove.glb',
    './assets/interior/table.glb',
    './assets/interior/chair.glb',
    './assets/interior/rugDoormat.glb'
  ];

  if (styleKey === 'cottage') {
    assetsToLoad.push('./assets/interior/bear.glb', './assets/interior/radio.glb', './assets/interior/bookcaseOpenLow.glb');
  } else if (styleKey === 'bazaar') {
    assetsToLoad.push(
      { path: './assets/dungeon pack/chest.glb', fallbackPaths: ['./assets/interior/chest.glb', './assets/interior/cardboardBoxClosed.glb'] },
      './assets/interior/tableRound.glb',
      './assets/interior/chairCushion.glb',
      './assets/interior/rugRectangle.glb',
      './assets/interior/bear.glb',
      './assets/interior/bookcaseOpenLow.glb'
    );
  }

  await preloadRoomAssets(assetsToLoad);

  buildModularRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: theme.floorTint,
    wallTint: theme.wallTint,
    windowTint: theme.windowTint,
    trimColor: theme.trimColor
  });

  // 1. Cozy Bedroom Area (Left: x = -3.2, z = 1.4)
  placeRug(parent, theme.rugPath, { x: -2.8, y: 0.01, z: 1.4, width: 3.6, tint: theme.rugTint });
  const doubleBed = placeFurniture(parent, './assets/interior/bedDouble.glb', {
    x: -3.4, y: 0, z: 1.4, rotY: Math.PI / 2, height: 0.85, tint: theme.bedTint, shadowRadius: 1.45
  });
  placeFurniture(parent, './assets/interior/sideTableDrawers.glb', {
    x: -4.2, y: 0, z: -0.35, rotY: Math.PI / 2, height: 0.65, shadowRadius: 0.55
  });
  placeFurniture(parent, theme.lampPath, {
    x: -4.2, y: 0.64, z: -0.35, height: 0.48, emissive: 0xffd28a, emissiveIntensity: 0.35
  });

  // 2. Panoramic Window Study Desk (Right in front of back -Z wallWindowSlide.glb!)
  placeFurniture(parent, './assets/interior/desk.glb', {
    x: -0.6, y: 0, z: -3.75, rotY: 0, height: 0.85, shadowRadius: 1.05
  });
  const studyChair = placeFurniture(parent, './assets/interior/chairDesk.glb', {
    x: -0.6, y: 0, z: -2.75, rotY: Math.PI, height: 0.92, shadowRadius: 0.55
  });
  if (styleKey === 'modern') {
    placeFurniture(parent, './assets/interior/laptop.glb', { x: -0.75, y: 0.84, z: -3.75, rotY: 0.12, height: 0.32 });
    placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 0.15, y: 0.84, z: -3.85, height: 0.45, emissive: 0xffd99c, emissiveIntensity: 0.35 });
  } else {
    placeFurniture(parent, './assets/interior/books.glb', { x: -1.1, y: 0.84, z: -3.75, height: 0.3 });
    placeFurniture(parent, './assets/interior/laptop.glb', { x: -0.4, y: 0.84, z: -3.75, rotY: 0.1, height: 0.3 });
    placeFurniture(parent, theme.lampPath, { x: 0.25, y: 0.84, z: -3.85, height: 0.46, emissive: 0xffcf82, emissiveIntensity: 0.38 });
  }

  // 3. Kitchenette & Dining / Tea Area (Right side: x = 2.4..4.2)
  placeFurniture(parent, './assets/interior/kitchenStove.glb', {
    x: 4.15, y: 0, z: -2.7, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.85
  });
  placeFurniture(parent, './assets/interior/kitchenCabinet.glb', {
    x: 4.15, y: 0, z: -1.1, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.85
  });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', { x: -4.2, y: 0, z: -3.9, height: 1.45, shadowRadius: 0.48 });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', { x: 4.15, y: 0, z: -4.0, height: 0.85, shadowRadius: 0.35 });

  let diningChair1 = null;
  let diningChair2 = null;

  if (styleKey === 'bazaar') {
    // Grand Bazaar extras: vibrant tapestry rug, treasure chest, cozy tea table & plush bear
    placeRug(parent, './assets/interior/rugRectangle.glb', { x: 2.3, y: 0.01, z: 1.3, width: 3.2, tint: 0xe6a852 });
    placeFurniture(parent, './assets/dungeon pack/chest.glb', {
      x: 4.1, y: 0, z: 2.6, rotY: -Math.PI / 2, height: 0.75, shadowRadius: 0.65
    });
    placeFurniture(parent, './assets/interior/tableRound.glb', { x: 2.2, y: 0, z: 1.3, height: 0.78, shadowRadius: 0.8 });
    diningChair1 = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: 1.1, y: 0, z: 1.3, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.48 });
    diningChair2 = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: 3.3, y: 0, z: 1.3, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.48 });
    placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', { x: -4.25, y: 0, z: -2.0, rotY: Math.PI / 2, height: 1.2, shadowRadius: 0.7 });
    placeFurniture(parent, './assets/interior/bear.glb', { x: -3.7, y: 0.62, z: 0.95, rotY: 1.1, height: 0.45 });
  } else {
    placeFurniture(parent, './assets/interior/table.glb', { x: 2.3, y: 0, z: 1.3, height: 0.8, shadowRadius: 0.95 });
    diningChair1 = placeFurniture(parent, './assets/interior/chair.glb', { x: 1.2, y: 0, z: 1.3, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.45 });
    diningChair2 = placeFurniture(parent, './assets/interior/chair.glb', { x: 3.4, y: 0, z: 1.3, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.45 });
    if (styleKey === 'cottage') {
      placeFurniture(parent, './assets/interior/bear.glb', { x: -3.7, y: 0.62, z: 0.95, rotY: 1.1, height: 0.45 });
      placeFurniture(parent, './assets/interior/radio.glb', { x: 2.3, y: 0.79, z: 1.3, rotY: -0.35, height: 0.34 });
      placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', { x: -4.25, y: 0, z: -2.0, rotY: Math.PI / 2, height: 1.2, shadowRadius: 0.7 });
    }
  }

  // Exit Doormat at Front Door (+Z)
  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 0, y: 0.015, z: 4.15, width: 1.9 });

  // Register clickable interactive spots
  registerInteriorSpot({
    id: 'house_study_desk',
    kind: 'seat',
    label: 'Panoramic Window Study Desk',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: studyChair,
    walkPts: [{ x: -0.6, y: FLOOR_CHAR_Y, z: -1.8 }],
    seatPos: new THREE.Vector3(-0.6, 0.46, -2.75),
    seatRotY: Math.PI, // Faces -Z directly out the panoramic window!
    camPreset: {
      pos: new THREE.Vector3(0.85, 2.05, -0.55),
      target: new THREE.Vector3(-0.6, 1.35, -9.5)
    }
  });

  registerInteriorSpot({
    id: 'house_dining_1',
    kind: 'seat',
    label: styleKey === 'bazaar' ? 'Bazaar Tea Seat' : 'Dining Table Seat',
    icon: '🍵',
    action: 'Start Focus',
    floor: 1,
    object: diningChair1,
    walkPts: [{ x: 0.4, y: FLOOR_CHAR_Y, z: 1.3 }],
    seatPos: new THREE.Vector3(1.2, 0.44, 1.3),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(3.6, 2.5, 4.4),
      target: new THREE.Vector3(1.8, 1.1, 1.3)
    }
  });

  registerInteriorSpot({
    id: 'house_dining_2',
    kind: 'seat',
    label: styleKey === 'bazaar' ? 'Tapestry Lounge Seat' : 'Kitchen Table Seat',
    icon: '🪑',
    action: 'Start Focus',
    floor: 1,
    object: diningChair2,
    walkPts: [{ x: 4.0, y: FLOOR_CHAR_Y, z: 1.3 }],
    seatPos: new THREE.Vector3(3.4, 0.44, 1.3),
    seatRotY: -Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(0.8, 2.5, 4.4),
      target: new THREE.Vector3(2.8, 1.1, 1.3)
    }
  });

  registerInteriorSpot({
    id: 'house_bed',
    kind: 'bed',
    label: `${theme.label} Bed`,
    icon: '🛏️',
    action: 'Rest / Nap Peacefully',
    floor: 1,
    object: doubleBed,
    walkPts: [{ x: -1.5, y: FLOOR_CHAR_Y, z: 1.4 }],
    seatPos: new THREE.Vector3(-3.3, 0.62, 1.4),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(-0.8, 2.6, 4.4),
      target: new THREE.Vector3(-3.3, 1.0, 1.4)
    }
  });

  registerInteriorSpot({
    id: 'house_exit',
    kind: 'exit',
    label: 'Exit to Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: FLOOR_CHAR_Y, z: 3.6 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, FLOOR_CHAR_Y, 3.1),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 7.2, 10.6),
      target: new THREE.Vector3(0, 1.35, -0.6)
    }
  };
}

/* =========================================================
   Room 2: Two-Story Grand Library — Dark Modern Luxury (12 x 12)
   ========================================================= */

async function buildGrandLibraryRoom(parent) {
  // Warm amber luxurious modern library lighting (0 shadow-casting lights)
  addLightweightRoomLights(parent, {
    skyColor: 0xffe4bd,
    groundColor: 0x3b2618,
    hemiIntensity: 1.05,
    keyColor: 0xffd596,
    keyIntensity: 1.2,
    fillColor: 0xffb86b,
    fillIntensity: 0.65
  });

  // Evening/golden-hour town & sea skyline outside the tall 2-story windows
  buildPanoramicBackdrop(parent, { variant: 'town_square', dusk: true, yOffset: 4.5, zPos: -15.5 });

  await preloadRoomAssets([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/stairs.glb',
    './assets/interior/desk.glb',
    './assets/interior/books.glb',
    './assets/interior/bookcaseClosedWide.glb',
    './assets/interior/bookcaseOpen.glb',
    './assets/interior/bookcaseClosed.glb',
    './assets/interior/bookcaseOpenLow.glb',
    './assets/interior/tableCross.glb',
    './assets/interior/chairCushion.glb',
    './assets/interior/chairModernCushion.glb',
    './assets/interior/loungeChair.glb',
    './assets/interior/deskCorner.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/lampRoundFloor.glb',
    './assets/interior/lampSquareTable.glb',
    './assets/interior/rugRectangle.glb',
    './assets/interior/rugRounded.glb',
    './assets/interior/rugDoormat.glb'
  ]);

  buildModularRoomShell(parent, {
    gridCols: 6,
    gridRows: 6,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: 0x6b4a32,        // Deep walnut wood floor
    wallTint: 0x473022,         // Dark mahogany architectural paneling
    windowTint: 0x5c3e2b,
    trimColor: 0x362115,
    hasMezzanine: true,
    mezzFloorTint: 0x735037,
    brassRailing: true
  });

  const mahoganyTint = 0x7a5036;
  const mezzY = LIBRARY_MEZZ_Y;

  // Prominent Grand Staircase ascending from Floor 1 (z = 2.4, y = 0) to Mezzanine (z = -0.7, y = 2.8)
  const grandStairs = placeFurniture(parent, './assets/interior/stairs.glb', {
    x: -4.75, y: 0, z: 0.85, rotY: Math.PI, height: mezzY, tint: mahoganyTint, shadowRadius: 1.25
  });
  registerInteriorSpot({
    id: 'library_stairs',
    kind: 'stairs',
    label: 'Grand Mezzanine Staircase',
    icon: '🪜',
    action: 'Walk Upstairs / Downstairs',
    floor: 1,
    object: grandStairs,
    walkPts: [{ x: -4.75, y: FLOOR_CHAR_Y, z: 2.7 }]
  });

  // --- GROUND FLOOR (y = 0) ---
  // Rich deep rugs
  placeRug(parent, './assets/interior/rugRectangle.glb', { x: 0.4, y: 0.01, z: 1.5, width: 4.8, tint: 0x7d3238 });
  placeRug(parent, './assets/interior/rugRounded.glb', { x: -2.4, y: 0.01, z: 4.0, width: 2.8, tint: 0x2d594c });

  // Reception Check-in Desk (Right-Front)
  placeFurniture(parent, './assets/interior/desk.glb', { x: 3.9, y: 0, z: 3.1, rotY: -0.4, height: 0.85, tint: mahoganyTint, shadowRadius: 1.0 });
  placeFurniture(parent, './assets/interior/books.glb', { x: 3.7, y: 0.84, z: 3.0, height: 0.34 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 4.3, y: 0.84, z: 2.85, height: 0.48, emissive: 0xffbe66, emissiveIntensity: 0.55 });

  // Tall Dark Mahogany Bookcases lining Floor 1 walls
  placeFurniture(parent, './assets/interior/bookcaseClosedWide.glb', { x: -5.3, y: 0, z: -3.2, rotY: Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseOpen.glb', { x: 5.3, y: 0, z: -3.4, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseClosedWide.glb', { x: 5.3, y: 0, z: -0.6, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseClosed.glb', { x: 5.3, y: 0, z: 1.6, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.75 });

  // Warm Amber Glowing Floor Lamps
  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: 4.8, y: 0, z: 4.7, height: 1.8, emissive: 0xffb95e, emissiveIntensity: 0.6, shadowRadius: 0.38 });
  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: -4.9, y: 0, z: 4.7, height: 1.8, emissive: 0xffb95e, emissiveIntensity: 0.6, shadowRadius: 0.38 });

  // Central Reading Table + Cushion Chairs
  placeFurniture(parent, './assets/interior/tableCross.glb', { x: 0.4, y: 0, z: 1.5, height: 0.82, tint: mahoganyTint, shadowRadius: 1.1 });
  placeFurniture(parent, './assets/interior/books.glb', { x: 0.4, y: 0.81, z: 1.5, height: 0.3 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 0.95, y: 0.81, z: 1.5, height: 0.46, emissive: 0xffc069, emissiveIntensity: 0.55 });
  const chairF1W = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: -0.8, y: 0, z: 1.5, rotY: Math.PI / 2, height: 0.9, shadowRadius: 0.48 });
  const chairF1E = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: 1.6, y: 0, z: 1.5, rotY: -Math.PI / 2, height: 0.9, shadowRadius: 0.48 });

  // Quiet Lounge Armchairs (Left-Front)
  const loungeF1A = placeFurniture(parent, './assets/interior/chairModernCushion.glb', { x: -3.2, y: 0, z: 3.9, rotY: 0.6, height: 0.92, shadowRadius: 0.6 });
  const loungeF1B = placeFurniture(parent, './assets/interior/loungeChair.glb', { x: -1.6, y: 0, z: 4.1, rotY: -0.4, height: 0.92, shadowRadius: 0.6 });

  registerInteriorSpot({
    id: 'lib_f1_west',
    kind: 'seat',
    label: '1F Reading Table (West)',
    icon: '📖',
    action: 'Start Focus',
    floor: 1,
    object: chairF1W,
    walkPts: [{ x: -1.6, y: FLOOR_CHAR_Y, z: 1.5 }],
    seatPos: new THREE.Vector3(-0.75, 0.45, 1.5),
    seatRotY: Math.PI / 2,
    camPreset: { pos: new THREE.Vector3(2.8, 2.5, 4.6), target: new THREE.Vector3(-0.2, 1.15, 1.4) }
  });

  registerInteriorSpot({
    id: 'lib_f1_east',
    kind: 'seat',
    label: '1F Reading Table (East)',
    icon: '📖',
    action: 'Start Focus',
    floor: 1,
    object: chairF1E,
    walkPts: [{ x: 2.35, y: FLOOR_CHAR_Y, z: 1.5 }],
    seatPos: new THREE.Vector3(1.55, 0.45, 1.5),
    seatRotY: -Math.PI / 2,
    camPreset: { pos: new THREE.Vector3(-1.8, 2.5, 4.6), target: new THREE.Vector3(1.1, 1.15, 1.4) }
  });

  registerInteriorSpot({
    id: 'lib_f1_lounge_1',
    kind: 'seat',
    label: '1F Reading Armchair',
    icon: '🛋️',
    action: 'Start Focus',
    floor: 1,
    object: loungeF1A,
    walkPts: [{ x: -2.5, y: FLOOR_CHAR_Y, z: 3.1 }],
    seatPos: new THREE.Vector3(-3.15, 0.44, 3.9),
    seatRotY: 0.6,
    camPreset: { pos: new THREE.Vector3(-0.6, 2.4, 6.2), target: new THREE.Vector3(-3.0, 1.1, 3.8) }
  });

  registerInteriorSpot({
    id: 'lib_f1_lounge_2',
    kind: 'seat',
    label: '1F Fireside Lounge Chair',
    icon: '📚',
    action: 'Start Focus',
    floor: 1,
    object: loungeF1B,
    walkPts: [{ x: -1.6, y: FLOOR_CHAR_Y, z: 3.1 }],
    seatPos: new THREE.Vector3(-1.6, 0.44, 4.05),
    seatRotY: -0.4,
    camPreset: { pos: new THREE.Vector3(-3.4, 2.4, 6.4), target: new THREE.Vector3(-1.6, 1.1, 3.9) }
  });

  // --- SECOND FLOOR MEZZANINE BALCONY (y = 2.8) ---
  placeFurniture(parent, './assets/interior/bookcaseClosed.glb', { x: 5.3, y: mezzY, z: -3.2, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', { x: 4.5, y: mezzY, z: -1.0, rotY: Math.PI, height: 1.2, tint: mahoganyTint, shadowRadius: 0.65 });
  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: 4.9, y: mezzY, z: -4.8, height: 1.8, emissive: 0xffb95e, emissiveIntensity: 0.6, shadowRadius: 0.35 });

  // 2F Panoramic Window Study Desks overlooking Town & Sea
  placeFurniture(parent, './assets/interior/deskCorner.glb', { x: -1.8, y: mezzY, z: -4.75, rotY: 0, height: 0.85, tint: mahoganyTint, shadowRadius: 0.95 });
  const deskChair2W = placeFurniture(parent, './assets/interior/chairDesk.glb', { x: -1.8, y: mezzY, z: -3.75, rotY: Math.PI, height: 0.92, shadowRadius: 0.5 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: -2.4, y: mezzY + 0.84, z: -4.9, height: 0.46, emissive: 0xffc069, emissiveIntensity: 0.55 });
  placeFurniture(parent, './assets/interior/books.glb', { x: -1.25, y: mezzY + 0.84, z: -4.8, height: 0.3 });

  placeFurniture(parent, './assets/interior/deskCorner.glb', { x: 2.0, y: mezzY, z: -4.75, rotY: 0, height: 0.85, tint: mahoganyTint, shadowRadius: 0.95 });
  const deskChair2E = placeFurniture(parent, './assets/interior/chairDesk.glb', { x: 2.0, y: mezzY, z: -3.75, rotY: Math.PI, height: 0.92, shadowRadius: 0.5 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 1.4, y: mezzY + 0.84, z: -4.9, height: 0.46, emissive: 0xffc069, emissiveIntensity: 0.55 });
  placeFurniture(parent, './assets/interior/books.glb', { x: 2.55, y: mezzY + 0.84, z: -4.8, height: 0.3 });

  registerInteriorSpot({
    id: 'lib_f2_desk_west',
    kind: 'seat',
    label: '2F Panoramic Study Desk (West)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: deskChair2W,
    walkPts: [{ x: -1.8, y: mezzY + FLOOR_CHAR_Y, z: -2.5 }],
    seatPos: new THREE.Vector3(-1.8, mezzY + 0.46, -3.75),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(-0.4, mezzY + 2.0, -1.5),
      target: new THREE.Vector3(-1.8, mezzY + 1.35, -10.5)
    }
  });

  registerInteriorSpot({
    id: 'lib_f2_desk_east',
    kind: 'seat',
    label: '2F Panoramic Study Desk (East)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: deskChair2E,
    walkPts: [{ x: 2.0, y: mezzY + FLOOR_CHAR_Y, z: -2.5 }],
    seatPos: new THREE.Vector3(2.0, mezzY + 0.46, -3.75),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(3.4, mezzY + 2.0, -1.5),
      target: new THREE.Vector3(2.0, mezzY + 1.35, -10.5)
    }
  });

  // Exit Doormat on Floor 1
  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 0.4, y: 0.015, z: 5.1, width: 2.0 });
  registerInteriorSpot({
    id: 'lib_exit',
    kind: 'exit',
    label: 'Exit to Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0.4, y: FLOOR_CHAR_Y, z: 4.5 }]
  });

  return {
    spawnPos: new THREE.Vector3(0.4, FLOOR_CHAR_Y, 4.0),
    spawnRotY: Math.PI,
    stairClimbPts: [
      new THREE.Vector3(-4.75, FLOOR_CHAR_Y, 2.5),
      new THREE.Vector3(-4.75, mezzY * 0.5 + FLOOR_CHAR_Y, 0.85),
      new THREE.Vector3(-4.75, mezzY + FLOOR_CHAR_Y, -1.0)
    ],
    defaultCam: {
      pos: new THREE.Vector3(0, 8.4, 12.6),
      target: new THREE.Vector3(0, 2.1, -0.8)
    }
  };
}

/* =========================================================
   Room 3: Cozy Cafe — Full Espresso Bar & Window Booths (10 x 10)
   ========================================================= */

async function buildCozyCafeRoom(parent) {
  addLightweightRoomLights(parent, {
    skyColor: 0xe3f4ff,
    groundColor: 0xa17c58,
    hemiIntensity: 1.35,
    keyColor: 0xffe8c2,
    keyIntensity: 1.25
  });

  buildPanoramicBackdrop(parent, { variant: 'town_square', dusk: false, yOffset: 3.1, zPos: -14.2 });

  await preloadRoomAssets([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/kitchenBar.glb',
    './assets/interior/kitchenCoffeeMachine.glb',
    './assets/shop interior/display-bread.glb',
    './assets/shop interior/cash-register.glb',
    './assets/interior/stoolBar.glb',
    './assets/interior/tableRound.glb',
    './assets/interior/chair.glb',
    './assets/interior/benchCushion.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/pottedPlant.glb',
    './assets/interior/plantSmall1.glb',
    './assets/interior/rugRounded.glb',
    './assets/interior/rugDoormat.glb'
  ]);

  buildModularRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: 0xdbb182,
    wallTint: 0xf7ecda,
    windowTint: 0xebd9be,
    trimColor: 0x855534
  });

  // Full Counter Bar along the right side (x = 3.2)
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: -2.4, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: -0.6, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: 1.2, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });

  placeFurniture(parent, './assets/interior/kitchenCoffeeMachine.glb', { x: 3.35, y: 0.99, z: -2.4, rotY: -Math.PI / 2, height: 0.56 });
  placeFurniture(parent, './assets/shop interior/display-bread.glb', { x: 3.32, y: 0.99, z: -0.6, rotY: -Math.PI / 2, height: 0.54 });
  placeFurniture(parent, './assets/shop interior/cash-register.glb', { x: 3.32, y: 0.99, z: 1.2, rotY: -Math.PI / 2, height: 0.45 });

  // Bar Stools
  const stool1 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: -2.1, height: 0.68, shadowRadius: 0.34 });
  const stool2 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: -0.5, height: 0.68, shadowRadius: 0.34 });
  const stool3 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: 1.1, height: 0.68, shadowRadius: 0.34 });

  // Dedicated Panoramic Window Booths right against the back -Z wallWindowSlide.glb
  const booth1 = placeFurniture(parent, './assets/interior/benchCushion.glb', { x: -2.5, y: 0, z: -2.75, rotY: Math.PI, height: 0.78, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: -2.5, y: 0, z: -3.75, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: -2.5, y: 0.75, z: -3.75, height: 0.46, emissive: 0xffd28c, emissiveIntensity: 0.45 });

  const booth2 = placeFurniture(parent, './assets/interior/benchCushion.glb', { x: 0.3, y: 0, z: -2.75, rotY: Math.PI, height: 0.78, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: 0.3, y: 0, z: -3.75, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: 0.3, y: 0.75, z: -3.75, height: 0.46, emissive: 0xffd28c, emissiveIntensity: 0.45 });

  // Cafe Salon Tables + Chairs + Rug + Greenery
  placeRug(parent, './assets/interior/rugRounded.glb', { x: -2.2, y: 0.01, z: 1.2, width: 3.4, tint: 0xd9a87e });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: -2.2, y: 0, z: 1.2, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: -2.2, y: 0.75, z: 1.2, height: 0.42, emissive: 0xffd28c, emissiveIntensity: 0.4 });
  const cafeChair1 = placeFurniture(parent, './assets/interior/chair.glb', { x: -3.3, y: 0, z: 1.2, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.45 });
  const cafeChair2 = placeFurniture(parent, './assets/interior/chair.glb', { x: -1.1, y: 0, z: 1.2, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.45 });

  placeFurniture(parent, './assets/interior/pottedPlant.glb', { x: -4.2, y: 0, z: -4.0, height: 1.5, shadowRadius: 0.48 });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', { x: -4.2, y: 0, z: 3.8, height: 0.95, shadowRadius: 0.36 });

  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 0, y: 0.015, z: 4.15, width: 1.9 });

  registerInteriorSpot({
    id: 'cafe_booth_west',
    kind: 'seat',
    label: 'West Window Booth',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: booth1,
    walkPts: [{ x: -2.5, y: FLOOR_CHAR_Y, z: -1.7 }],
    seatPos: new THREE.Vector3(-2.5, 0.46, -2.75),
    seatRotY: Math.PI,
    camPreset: { pos: new THREE.Vector3(-1.1, 2.05, -0.5), target: new THREE.Vector3(-2.5, 1.35, -9.5) }
  });

  registerInteriorSpot({
    id: 'cafe_booth_east',
    kind: 'seat',
    label: 'Plaza Window Booth',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: booth2,
    walkPts: [{ x: 0.3, y: FLOOR_CHAR_Y, z: -1.7 }],
    seatPos: new THREE.Vector3(0.3, 0.46, -2.75),
    seatRotY: Math.PI,
    camPreset: { pos: new THREE.Vector3(1.7, 2.05, -0.5), target: new THREE.Vector3(0.3, 1.35, -9.5) }
  });

  registerInteriorSpot({
    id: 'cafe_chair_1',
    kind: 'seat',
    label: 'Cafe Salon Table (West)',
    icon: '☕',
    action: 'Start Focus',
    floor: 1,
    object: cafeChair1,
    walkPts: [{ x: -3.8, y: FLOOR_CHAR_Y, z: 2.0 }],
    seatPos: new THREE.Vector3(-3.25, 0.44, 1.2),
    seatRotY: Math.PI / 2,
    camPreset: { pos: new THREE.Vector3(-0.4, 2.5, 4.4), target: new THREE.Vector3(-2.6, 1.1, 1.2) }
  });

  registerInteriorSpot({
    id: 'cafe_chair_2',
    kind: 'seat',
    label: 'Cafe Salon Table (East)',
    icon: '☕',
    action: 'Start Focus',
    floor: 1,
    object: cafeChair2,
    walkPts: [{ x: -0.4, y: FLOOR_CHAR_Y, z: 2.0 }],
    seatPos: new THREE.Vector3(-1.15, 0.44, 1.2),
    seatRotY: -Math.PI / 2,
    camPreset: { pos: new THREE.Vector3(-3.6, 2.5, 4.4), target: new THREE.Vector3(-1.6, 1.1, 1.2) }
  });

  [
    { obj: stool1, id: 'cafe_stool_1', z: -2.1, label: 'Espresso Bar Stool' },
    { obj: stool2, id: 'cafe_stool_2', z: -0.5, label: 'Bakery Counter Stool' },
    { obj: stool3, id: 'cafe_stool_3', z: 1.1, label: 'Cafe Counter Stool' }
  ].forEach((s) => {
    registerInteriorSpot({
      id: s.id,
      kind: 'seat',
      label: s.label,
      icon: '🥐',
      action: 'Start Focus',
      floor: 1,
      object: s.obj,
      walkPts: [{ x: 1.25, y: FLOOR_CHAR_Y, z: s.z }],
      seatPos: new THREE.Vector3(2.02, 0.54, s.z),
      seatRotY: Math.PI / 2,
      camPreset: { pos: new THREE.Vector3(-0.3, 2.35, s.z + 2.4), target: new THREE.Vector3(2.7, 1.2, s.z) }
    });
  });

  registerInteriorSpot({
    id: 'cafe_exit',
    kind: 'exit',
    label: 'Exit to Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: FLOOR_CHAR_Y, z: 3.6 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, FLOOR_CHAR_Y, 3.1),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 7.2, 10.6),
      target: new THREE.Vector3(0, 1.35, -0.6)
    }
  };
}

/* =========================================================
   Room Entry, Live Style Switching & Exit Orchestration
   ========================================================= */

function syncHouseStyleUI() {
  const btn = interiorState.ui.btnHouseStyle;
  const labelEl = interiorState.ui.houseStyleLabel;
  if (!btn) return;
  const show = interiorState.active && interiorState.roomId === 'my_house';
  btn.hidden = !show;
  if (labelEl) {
    labelEl.textContent = `Style: ${HOUSE_STYLE_LABELS[interiorState.houseStyle] || 'Modern'}`;
  }
}

async function buildActiveRoomContent(roomId, roomGroup) {
  interiorState.interactables = [];
  interiorState.walkableFloors = [];
  interiorState.playerShadowDisc = null;

  if (roomId === 'cafe') {
    activeRoomMeta = await buildCozyCafeRoom(roomGroup);
  } else if (roomId === 'library') {
    activeRoomMeta = await buildGrandLibraryRoom(roomGroup);
  } else {
    activeRoomMeta = await buildMyHouseRoom(roomGroup);
  }

  // Create soft contact shadow disc that tracks the player character on the floor
  interiorState.playerShadowDisc = addContactShadow(roomGroup, 0, 0, 0, 0.44);
}

export async function cycleMyHouseStyle() {
  if (!interiorState.active || interiorState.roomId !== 'my_house' || interiorState.transitioning) return;

  const idx = HOUSE_STYLES.indexOf(interiorState.houseStyle);
  const nextStyle = HOUSE_STYLES[(idx + 1) % HOUSE_STYLES.length];
  interiorState.houseStyle = nextStyle;
  saveHouseStyle(nextStyle);
  syncHouseStyleUI();

  interiorState.transitioning = true;
  try {
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();
    standUpInteriorPose();

    const playerRoot = window.SunrailPlayer?.playerState?.root;
    const savedPos = playerRoot ? playerRoot.position.clone() : new THREE.Vector3(0, FLOOR_CHAR_Y, 3.1);
    const savedRot = playerRoot ? playerRoot.rotation.y : Math.PI;

    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
    }

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-my_house-${nextStyle}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    await buildActiveRoomContent('my_house', roomGroup);

    if (playerRoot) {
      playerRoot.position.copy(savedPos);
      playerRoot.rotation.y = savedRot;
    }

    townContext.renderer.compile(interiorState.scene, interiorState.camera);
    townContext.renderer.render(interiorState.scene, interiorState.camera);
    showToast(`🏡 Switched My House to ${HOUSE_STYLE_LABELS[nextStyle]} style!`);
  } finally {
    interiorState.transitioning = false;
  }
}

export async function enterInterior(buildingTarget) {
  const roomId = buildingTarget?.interiorId;
  if (!isEnterableInteriorId(roomId) || interiorState.transitioning) return false;

  interiorState.transitioning = true;
  try {
    ensureInteriorRendererScene();
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();

    console.log('[Interior] 1. Iris closing & hiding exterior...');
    await playIrisClose();

    if (townContext.scene) townContext.scene.visible = false;

    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && !interiorState.active) {
      interiorState.exteriorPlayerPos.copy(playerRoot.position);
      interiorState.exteriorPlayerRotY = playerRoot.rotation.y;
    }

    console.log('[Interior] 2. Disposing exterior shadows/GPU caches...');
    freeExteriorGPUCaches();

    interiorState.active = true;
    interiorState.roomId = roomId;
    interiorState.buildingTarget = buildingTarget;
    interiorState.pathQueue = [];
    interiorState.pendingArrivalSpot = null;
    interiorState.seatedSpot = null;
    interiorState.currentFloor = 1;
    interiorState.userCameraOverride = false;

    document.body.classList.add('interior-active');

    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
      interiorState.roomGroup = null;
    }

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-${roomId}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    await buildActiveRoomContent(roomId, roomGroup);

    console.log('[Interior] 4. Attaching player avatar to interiorScene...');
    if (playerRoot && activeRoomMeta) {
      interiorState.scene.add(playerRoot);
      playerRoot.position.copy(activeRoomMeta.spawnPos);
      playerRoot.rotation.set(0, activeRoomMeta.spawnRotY, 0);
      playerRoot.visible = true;
      if (interiorState.playerShadowDisc) {
        interiorState.playerShadowDisc.position.set(playerRoot.position.x, 0.02, playerRoot.position.z);
      }
    }

    if (townContext.controls) townContext.controls.enabled = false;
    interiorState.controls.enabled = true;
    if (activeRoomMeta?.defaultCam) {
      interiorState.camera.position.copy(activeRoomMeta.defaultCam.pos);
      interiorState.controls.target.copy(activeRoomMeta.defaultCam.target);
      interiorState.controls.update();
    }

    console.log('[Interior] 5. Compiling interior shaders...');
    townContext.renderer.compile(interiorState.scene, interiorState.camera);

    console.log('[Interior] 6. Rendering first interior frame...');
    townContext.renderer.render(interiorState.scene, interiorState.camera);

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = false;
    if (interiorState.ui.roomBadge) {
      interiorState.ui.roomBadge.textContent = `${buildingTarget.icon} ${buildingTarget.label}`;
      interiorState.ui.roomBadge.hidden = false;
    }
    syncHouseStyleUI();

    return true;
  } catch (err) {
    console.error('[Interior] Safe recovery from interior entry error:', err);
    restoreExteriorGPUSettings();
    interiorState.active = false;
    document.body.classList.remove('interior-active');
    if (townContext.controls) townContext.controls.enabled = true;
    return false;
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

export async function exitInteriorToTown() {
  if (!interiorState.active || interiorState.transitioning) return;

  interiorState.transitioning = true;
  try {
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();
    standUpInteriorPose();

    await playIrisClose();

    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && townContext.scene) {
      townContext.scene.add(playerRoot);
      if (interiorState.buildingTarget?.entryPos) {
        playerRoot.position.copy(interiorState.buildingTarget.entryPos);
        const fp = interiorState.buildingTarget.facePos;
        if (fp) {
          playerRoot.rotation.y = Math.atan2(playerRoot.position.x - fp.x, playerRoot.position.z - fp.z);
        }
      } else {
        playerRoot.position.copy(interiorState.exteriorPlayerPos);
        playerRoot.rotation.y = interiorState.exteriorPlayerRotY;
      }
    }

    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
      interiorState.roomGroup = null;
    }

    interiorState.controls.enabled = false;
    if (townContext.controls) townContext.controls.enabled = true;

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = true;
    if (interiorState.ui.roomBadge) interiorState.ui.roomBadge.hidden = true;
    if (interiorState.ui.btnHouseStyle) interiorState.ui.btnHouseStyle.hidden = true;

    interiorState.active = false;
    interiorState.roomId = null;
    interiorState.interactables = [];
    interiorState.walkableFloors = [];
    interiorState.pathQueue = [];
    document.body.classList.remove('interior-active');

    restoreExteriorGPUSettings();
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

/* =========================================================
   Interior Hover, Floor Click-to-Walk, Stairs & Focus/Rest Cards
   ========================================================= */

function ensureInteriorRings() {
  if (!interiorState.scene) return;
  if (!interiorState.hoverRing) {
    const geo = new THREE.RingGeometry(0.55, 0.72, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffdf70,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    ring.renderOrder = 60;
    interiorState.scene.add(ring);
    interiorState.hoverRing = ring;
  }
  if (!interiorState.floorClickRing) {
    const geo = new THREE.RingGeometry(0.22, 0.36, 20);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x67f2b4,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    ring.renderOrder = 55;
    interiorState.scene.add(ring);
    interiorState.floorClickRing = ring;
  }
}

function pulseFloorClickRing(x, y, z) {
  ensureInteriorRings();
  const ring = interiorState.floorClickRing;
  if (!ring) return;
  ring.position.set(x, y + 0.02, z);
  ring.scale.set(0.7, 1, 0.7);
  ring.material.opacity = 0.9;
  ring.visible = true;
  interiorState.floorClickAge = 0;
}

function setHoveredInteriorSpot(spot) {
  interiorState.hoveredSpot = spot || null;
  const domEl = townContext.renderer?.domElement;
  if (domEl && interiorState.active) {
    domEl.style.cursor = spot ? 'pointer' : '';
  }

  ensureInteriorRings();
  const ring = interiorState.hoverRing;
  const tag = interiorState.ui.hoverTag;
  if (!spot) {
    if (ring) ring.visible = false;
    if (tag) tag.hidden = true;
    return;
  }

  if (ring) {
    if (ring.parent !== interiorState.scene) interiorState.scene.add(ring);
    const radius = Math.max(spot.size.x, spot.size.z) * 0.6 + 0.32;
    ring.scale.set(radius, 1, radius);
    ring.position.set(spot.center.x, spot.box.min.y + 0.04, spot.center.z);
    ring.visible = true;
  }

  if (tag && interiorState.camera) {
    if (interiorState.ui.hoverTitle) interiorState.ui.hoverTitle.textContent = `${spot.icon} ${spot.label}`;
    if (interiorState.ui.hoverSub) interiorState.ui.hoverSub.textContent = spot.action;
    tag.hidden = false;

    tmpVec.set(spot.center.x, spot.box.max.y + 0.55, spot.center.z).project(interiorState.camera);
    const x = (tmpVec.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-tmpVec.y * 0.5 + 0.5) * window.innerHeight;
    tag.style.opacity = '1';
    tag.style.left = `${Math.min(window.innerWidth - 90, Math.max(90, x))}px`;
    tag.style.top = `${Math.min(window.innerHeight - 60, Math.max(66, y))}px`;
  }
}

function standUpInteriorPose() {
  if (!interiorState.seatedSpot) return;
  const prev = interiorState.seatedSpot.spot;
  interiorState.seatedSpot = null;
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  const visualPivot = window.SunrailPlayer?.playerState?.visualPivot;
  if (playerRoot && prev?.walkPts?.length) {
    const exitPt = prev.walkPts[prev.walkPts.length - 1];
    playerRoot.position.set(exitPt.x, exitPt.y, exitPt.z);
  }
  if (visualPivot) {
    visualPivot.position.set(0, 0, 0);
    visualPivot.rotation.set(0, 0, 0);
  }
  if (activeRoomMeta?.defaultCam) {
    interiorState.userCameraOverride = false;
    interiorState.cameraLerp = {
      pos: activeRoomMeta.defaultCam.pos.clone(),
      target: activeRoomMeta.defaultCam.target.clone()
    };
  }
}

function showInteriorActionCard(spot) {
  interiorState.activeActionSpot = spot;
  const card = interiorState.ui.actionCard;
  if (!card) return;
  if (interiorState.ui.actionTitle) interiorState.ui.actionTitle.textContent = `${spot.icon} ${spot.label}`;

  const isBed = spot.kind === 'bed';
  const presetsWrap = card.querySelector('.bench-focus-presets');
  if (presetsWrap) presetsWrap.hidden = isBed;

  if (interiorState.ui.actionPrimaryLabel) {
    interiorState.ui.actionPrimaryLabel.textContent = isBed ? 'Rest Peacefully' : 'Start Focus';
  }
  if (interiorState.ui.actionPrimaryIcon) {
    interiorState.ui.actionPrimaryIcon.textContent = isBed ? '💤' : '⏱';
  }

  card.querySelectorAll('.interior-preset-btn').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.preset === gameState.selectedPreset);
  });

  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('is-visible'));
}

function hideInteriorActionCard() {
  interiorState.activeActionSpot = null;
  const card = interiorState.ui.actionCard;
  if (!card) return;
  card.classList.remove('is-visible');
  card.hidden = true;
}

function appendStairWaypointsIfNeeded(waypoints, targetFloor) {
  if (interiorState.roomId !== 'library' || targetFloor === interiorState.currentFloor || !activeRoomMeta?.stairClimbPts) {
    return;
  }
  const climb = activeRoomMeta.stairClimbPts;
  if (targetFloor === 2) waypoints.push(climb[0].clone(), climb[1].clone(), climb[2].clone());
  else waypoints.push(climb[2].clone(), climb[1].clone(), climb[0].clone());
}

function walkToInteriorSpot(spot) {
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  if (!playerRoot || !spot) return;

  hideInteriorActionCard();
  if (interiorState.seatedSpot) {
    if (interiorState.seatedSpot.spot.id === spot.id) {
      showInteriorActionCard(spot);
      return;
    }
    standUpInteriorPose();
  }

  const targetFloor = spot.kind === 'stairs'
    ? (interiorState.currentFloor === 1 ? 2 : 1)
    : (spot.floor || 1);

  const waypoints = [];
  appendStairWaypointsIfNeeded(waypoints, targetFloor);

  if (spot.kind !== 'stairs' && Array.isArray(spot.walkPts)) {
    for (const pt of spot.walkPts) {
      waypoints.push(new THREE.Vector3(pt.x, pt.y, pt.z));
    }
  }

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = spot;
}

function walkToFloorPoint(point, floorEntry) {
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  if (!playerRoot || !point || !floorEntry) return;

  hideInteriorActionCard();
  if (interiorState.seatedSpot) standUpInteriorPose();

  const clampedX = THREE.MathUtils.clamp(point.x, -interiorState.roomBounds.halfW, interiorState.roomBounds.halfW);
  const clampedZ = THREE.MathUtils.clamp(point.z, -interiorState.roomBounds.halfD, interiorState.roomBounds.halfD);

  const waypoints = [];
  appendStairWaypointsIfNeeded(waypoints, floorEntry.floor);
  waypoints.push(new THREE.Vector3(clampedX, floorEntry.y, clampedZ));

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = { kind: 'floor', floor: floorEntry.floor };
  pulseFloorClickRing(clampedX, floorEntry.y - FLOOR_CHAR_Y, clampedZ);
}

function onInteriorArriveAtSpot(spot) {
  if (!spot) return;
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  const visualPivot = window.SunrailPlayer?.playerState?.visualPivot;

  if (spot.kind === 'floor') {
    interiorState.currentFloor = spot.floor || 1;
    return;
  }

  if (spot.kind === 'exit') {
    exitInteriorToTown();
    return;
  }

  if (spot.kind === 'stairs') {
    interiorState.currentFloor = interiorState.currentFloor === 1 ? 2 : 1;
    if (interiorState.currentFloor === 2) {
      interiorState.userCameraOverride = false;
      interiorState.cameraLerp = {
        pos: new THREE.Vector3(0, 7.2, 5.4),
        target: new THREE.Vector3(0, LIBRARY_MEZZ_Y + 1.1, -3.0)
      };
    } else if (activeRoomMeta?.defaultCam) {
      interiorState.userCameraOverride = false;
      interiorState.cameraLerp = {
        pos: activeRoomMeta.defaultCam.pos.clone(),
        target: activeRoomMeta.defaultCam.target.clone()
      };
    }
    return;
  }

  if (spot.kind === 'seat' || spot.kind === 'bed') {
    interiorState.currentFloor = spot.floor || 1;
    interiorState.seatedSpot = { kind: spot.kind, spot };
    if (playerRoot && spot.seatPos) {
      playerRoot.position.copy(spot.seatPos);
      playerRoot.rotation.y = spot.seatRotY ?? Math.PI;
    }
    if (visualPivot) {
      if (spot.kind === 'bed') {
        visualPivot.position.set(0, 0.22, 0);
        visualPivot.rotation.set(-Math.PI * 0.45, 0, 0);
      } else {
        visualPivot.position.set(0, -0.18, 0);
        visualPivot.rotation.set(-0.04, 0, 0);
      }
    }
    if (spot.camPreset) {
      interiorState.userCameraOverride = false;
      interiorState.cameraLerp = {
        pos: spot.camPreset.pos.clone(),
        target: spot.camPreset.target.clone()
      };
    }
    showInteriorActionCard(spot);
  }
}

function raycastInteriorSpot(clientX, clientY) {
  if (!interiorState.active || !interiorState.camera || interiorState.interactables.length === 0) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, interiorState.camera);

  const roots = interiorState.interactables.map((s) => s.object);
  const hits = raycaster.intersectObjects(roots, true);
  for (const h of hits) {
    let cur = h.object;
    while (cur) {
      const found = interiorState.interactables.find((s) => s.object === cur);
      if (found) return found;
      cur = cur.parent;
    }
  }

  let best = null;
  let bestDistSq = Infinity;
  const camPos = interiorState.camera.position;
  for (const s of interiorState.interactables) {
    tmpBox.copy(s.box).expandByScalar(0.32);
    if (raycaster.ray.intersectBox(tmpBox, tmpVec)) {
      const dSq = camPos.distanceToSquared(tmpVec);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = s;
      }
    }
  }
  return best;
}

function raycastWalkableFloor(clientX, clientY) {
  if (!interiorState.active || !interiorState.camera || interiorState.walkableFloors.length === 0) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, interiorState.camera);

  const meshes = interiorState.walkableFloors.map((f) => f.mesh);
  const hits = raycaster.intersectObjects(meshes, false);
  if (hits.length === 0) return null;

  const first = hits[0];
  const entry = interiorState.walkableFloors.find((f) => f.mesh === first.object);
  return entry ? { point: first.point, entry } : null;
}

/* =========================================================
   Per-Frame Update & Rendering While Indoors
   ========================================================= */

function shortestAngleDelta(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updateInterior(delta) {
  if (!interiorState.active || interiorState.transitioning || !interiorState.scene || !interiorState.camera || !townContext.renderer) {
    return;
  }

  const dt = Math.min(delta, 0.05);
  const playerObj = window.SunrailPlayer?.playerState;
  const playerRoot = playerObj?.root;
  const visualPivot = playerObj?.visualPivot;

  // Animate subtle floor click ring
  if (interiorState.floorClickRing?.visible) {
    interiorState.floorClickAge += dt;
    const t = Math.min(1, interiorState.floorClickAge / 0.55);
    const sc = 0.7 + t * 1.1;
    interiorState.floorClickRing.scale.set(sc, 1, sc);
    interiorState.floorClickRing.material.opacity = (1 - t) * 0.85;
    if (t >= 1) interiorState.floorClickRing.visible = false;
  }

  // Smooth waypoint walking across floor & staircase
  let isMoving = false;
  if (playerRoot && interiorState.pathQueue.length > 0) {
    const wp = interiorState.pathQueue[0];
    const dx = wp.x - playerRoot.position.x;
    const dy = wp.y - playerRoot.position.y;
    const dz = wp.z - playerRoot.position.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist <= 0.18) {
      playerRoot.position.copy(wp);
      interiorState.currentFloor = wp.y > LIBRARY_MEZZ_Y * 0.65 ? 2 : 1;
      interiorState.pathQueue.shift();
      if (interiorState.pathQueue.length === 0) {
        const arrived = interiorState.pendingArrivalSpot;
        interiorState.pendingArrivalSpot = null;
        onInteriorArriveAtSpot(arrived);
      }
    } else {
      const prevX = playerRoot.position.x;
      const prevZ = playerRoot.position.z;
      const step = Math.min(dist, ROOM_WALK_SPEED * dt);
      playerRoot.position.x += (dx / dist) * step;
      playerRoot.position.y += (dy / dist) * step;
      playerRoot.position.z += (dz / dist) * step;

      if (Math.hypot(dx, dz) > 0.01) {
        const targetRot = Math.atan2(playerRoot.position.x - prevX, playerRoot.position.z - prevZ);
        playerRoot.rotation.y += shortestAngleDelta(playerRoot.rotation.y, targetRot) * Math.min(1, dt * 14);
      }
      isMoving = true;
    }
  }

  // Sync soft contact shadow disc right beneath the player avatar
  if (playerRoot && interiorState.playerShadowDisc) {
    const floorBaseY = playerRoot.position.y > LIBRARY_MEZZ_Y * 0.65 ? LIBRARY_MEZZ_Y : 0;
    interiorState.playerShadowDisc.visible = !interiorState.seatedSpot;
    interiorState.playerShadowDisc.position.set(playerRoot.position.x, floorBaseY + 0.02, playerRoot.position.z);
  }

  // Update character skeletal mixer / procedural walk bob
  if (playerObj?.mixer) playerObj.mixer.update(dt);
  if (visualPivot && !interiorState.seatedSpot) {
    if (isMoving && !playerObj?.hasSkeletalWalk) {
      playerObj.walkPhase = (playerObj.walkPhase || 0) + dt * 12;
      visualPivot.position.y = Math.abs(Math.sin(playerObj.walkPhase)) * 0.11;
      visualPivot.rotation.z = Math.sin(playerObj.walkPhase) * 0.045;
    } else {
      visualPivot.position.y = THREE.MathUtils.lerp(visualPivot.position.y, 0, Math.min(1, dt * 12));
      visualPivot.rotation.z = THREE.MathUtils.lerp(visualPivot.rotation.z, 0, Math.min(1, dt * 12));
    }
  }

  // Smooth camera preset transition (yields immediately when user drags/zooms)
  if (interiorState.cameraLerp && !interiorState.userCameraOverride) {
    const k = Math.min(1, dt * 3.4);
    interiorState.camera.position.lerp(interiorState.cameraLerp.pos, k);
    interiorState.controls.target.lerp(interiorState.cameraLerp.target, k);
    if (
      interiorState.camera.position.distanceTo(interiorState.cameraLerp.pos) < 0.06 &&
      interiorState.controls.target.distanceTo(interiorState.cameraLerp.target) < 0.06
    ) {
      interiorState.cameraLerp = null;
    }
  }

  interiorState.controls.update();
  townContext.renderer.render(interiorState.scene, interiorState.camera);
}

/* =========================================================
   UI & Pointer Event Binding
   ========================================================= */

function showToast(msg) {
  const toast = document.getElementById('session-toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => { toast.hidden = true; }, 280);
  }, 2800);
}

export function initInteriors() {
  ensureIrisOverlay();

  interiorState.ui = {
    btnOutside: document.getElementById('btn-exit-interior'),
    roomBadge: document.getElementById('interior-room-badge'),
    btnHouseStyle: document.getElementById('btn-house-style'),
    houseStyleLabel: document.getElementById('house-style-label'),
    actionCard: document.getElementById('interior-action-card'),
    actionTitle: document.getElementById('interior-action-title'),
    actionPrimaryBtn: document.getElementById('btn-interior-primary'),
    actionPrimaryIcon: document.getElementById('interior-primary-icon'),
    actionPrimaryLabel: document.getElementById('interior-primary-label'),
    actionStandBtn: document.getElementById('btn-interior-stand'),
    hoverTag: document.getElementById('hover-landmark-tag'),
    hoverTitle: document.getElementById('hover-landmark-title'),
    hoverSub: document.getElementById('hover-landmark-sub')
  };

  interiorState.ui.btnOutside?.addEventListener('click', () => exitInteriorToTown());
  interiorState.ui.btnHouseStyle?.addEventListener('click', () => cycleMyHouseStyle());

  interiorState.ui.actionCard?.querySelectorAll('.interior-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (getTimerSnapshot().status === 'idle') selectPreset(btn.dataset.preset);
      interiorState.ui.actionCard.querySelectorAll('.interior-preset-btn').forEach((b) => {
        b.classList.toggle('is-selected', b.dataset.preset === btn.dataset.preset);
      });
    });
  });

  interiorState.ui.actionPrimaryBtn?.addEventListener('click', () => {
    const spot = interiorState.activeActionSpot;
    hideInteriorActionCard();
    if (spot?.kind === 'bed') {
      showToast('💤 Resting peacefully on the cozy bed...');
      return;
    }
    startTimer();
  });

  interiorState.ui.actionStandBtn?.addEventListener('click', () => {
    hideInteriorActionCard();
    standUpInteriorPose();
  });

  on('timer:start', () => {
    hideInteriorActionCard();
    setHoveredInteriorSpot(null);
  });

  on('timer:complete', () => {
    if (interiorState.active && interiorState.seatedSpot?.spot) {
      showInteriorActionCard(interiorState.seatedSpot.spot);
    }
  });

  window.addEventListener('sunrail:enter-building', (e) => {
    const target = e.detail;
    if (target && isEnterableInteriorId(target.interiorId)) {
      enterInterior(target);
    }
  });

  const domEl = townContext.renderer?.domElement;
  if (domEl) {
    domEl.addEventListener('pointermove', (e) => {
      if (!interiorState.active || interiorState.transitioning) return;
      if (document.body.classList.contains('focus-active')) return;
      if (interiorState.activePointers.size > 0) return;

      const now = performance.now();
      if (now - interiorState.lastHoverCheckTs < 24) return;
      interiorState.lastHoverCheckTs = now;

      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot !== interiorState.hoveredSpot) {
        setHoveredInteriorSpot(spot);
      }
    });

    domEl.addEventListener('pointerdown', (e) => {
      if (!interiorState.active) return;
      interiorState.activePointers.add(e.pointerId);
      if (interiorState.activePointers.size > 1) {
        interiorState.pointerWasMultiTouch = true;
        return;
      }
      if (e.button !== 0) return;
      interiorState.pointerWasMultiTouch = false;
      interiorState.pointerDownId = e.pointerId;
      interiorState.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    domEl.addEventListener('pointerup', (e) => {
      interiorState.activePointers.delete(e.pointerId);
      if (!interiorState.active || interiorState.transitioning) return;
      if (interiorState.pointerDownId !== e.pointerId || !interiorState.pointerDownPos) return;
      const downPos = interiorState.pointerDownPos;
      interiorState.pointerDownId = null;
      interiorState.pointerDownPos = null;

      if (interiorState.pointerWasMultiTouch) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > DRAG_THRESHOLD_PX) return;
      if (document.body.classList.contains('focus-active')) return;

      // 1. Clicked a seat, desk, bed, staircase, or exit doormat
      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot) {
        walkToInteriorSpot(spot);
        return;
      }

      // 2. Clicked any walkable floor tile (Ground Floor or Library 2F Mezzanine)
      const floorHit = raycastWalkableFloor(e.clientX, e.clientY);
      if (floorHit) {
        walkToFloorPoint(floorHit.point, floorHit.entry);
      }
    });

    domEl.addEventListener('pointercancel', (e) => {
      interiorState.activePointers.delete(e.pointerId);
      if (interiorState.pointerDownId === e.pointerId) {
        interiorState.pointerDownId = null;
        interiorState.pointerDownPos = null;
      }
    });
  }

  window.SunrailInteriors = {
    interiorState,
    modelCache,
    enterInterior,
    exitInteriorToTown,
    cycleMyHouseStyle,
    isInteriorActive
  };

  console.info('[Sunrail Interiors] Full 3D pocket-world interiors ready (My House [3 Styles], Two-Story Library, Cozy Cafe).');
}
