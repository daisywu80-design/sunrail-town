/**
 * Sunrail Town — First-Person Perspective (FPP) Enclosed Pocket-World Interiors
 * Chapter 2, Step 5B (FPP Controls, 4 Full Walls + Ceiling Roof, Live Town Vista, Full My House)
 *
 * Key Upgrades:
 *  1. True First-Person Perspective (y = 1.55 standing, y = 1.15 seated, player mesh hidden indoors)
 *     - Mouse/touch drag smoothly rotates head (yaw & clamped pitch +-65 deg)
 *     - Click any glowing floor spot, seat, desk, bed, or stairs to smoothly glide there
 *     - WASD / Arrow keys for gentle first-person walking with room wall collision bounds
 *  2. Full 4 Walls (y = 0..3.4, or 0..6.2 in Library) + Solid Enclosed Ceiling Roof + Beams +
 *     Hanging Pendant Lamps (lampSquareCeiling.glb) — zero dollhouse void!
 *  3. Live ACTUAL Sunrail Town Vista outside wide floor-to-ceiling panoramic glass windows
 *     (opacity: 0.14) using 0 extra VRAM (hides only the single exterior building shell entered)
 *  4. Fully Furnished My House (10x10) with live Modern / Warm Cottage / Grand Bazaar switcher,
 *     <=512px texture downscaling, modelCache reuse & 0 shadow-casting lights
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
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

const STAND_EYE_Y = 1.55;
const SIT_EYE_Y = 1.15;
const BED_EYE_Y = 0.96;
const LIBRARY_MEZZ_Y = 2.8;
const WALL_HEIGHT = 3.4;

const FPP_GLIDE_SPEED = 4.8;
const FPP_WASD_SPEED = 3.6;
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(65);
const LOOK_SENSITIVITY_X = 0.0044;
const LOOK_SENSITIVITY_Y = 0.0038;
const DRAG_THRESHOLD_PX = 7;
const MODEL_LOAD_TIMEOUT_MS = 12000;
const MAX_TEXTURE_DIM = 512;

// Strict on-demand GLB template cache (reuses geometries & <=512px downscaled textures)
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
const tmpVec2 = new THREE.Vector3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();
const yAxis = new THREE.Vector3(0, 1, 0);

// Shared tiny 64x64 radial contact shadow disc (0 shadow-map VRAM)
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
  grad.addColorStop(0, 'rgba(26, 20, 18, 0.34)');
  grad.addColorStop(0.55, 'rgba(26, 20, 18, 0.15)');
  grad.addColorStop(1, 'rgba(26, 20, 18, 0.0)');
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
    opacity: 0.85
  });
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

function addContactShadow(parent, x, y, z, radiusX = 0.72, radiusZ = null) {
  const { geo, mat } = getContactShadowResources();
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, y + 0.014, z);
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
  hiddenExteriorBuilding: null,
  exteriorPlayerPos: new THREE.Vector3(),
  exteriorPlayerRotY: 0,
  savedExteriorPixelRatio: 1,
  savedExteriorShadowEnabled: true,

  // Dedicated 3D Pocket-World Scene + First-Person Camera + Synced Live Exterior Vista Camera
  scene: null,
  camera: null,
  vistaCamera: null,
  vistaAnchor: {
    pos: new THREE.Vector3(32, 12.6, -19),
    yaw: 2.25,
    quat: new THREE.Quaternion(),
    windowHalfD: 5.0
  },
  roomGroup: null,
  roomBounds: { minX: -4.25, maxX: 4.25, minZ: -4.25, maxZ: 4.25 },
  mezzBounds: { minX: -5.2, maxX: 5.2, minZ: -5.2, maxZ: -0.55 },
  walkableFloors: [],

  // First-Person Pose & Smooth Look/Glide State
  fpp: {
    pos: new THREE.Vector3(0, STAND_EYE_Y, 3.2),
    yaw: 0,
    pitch: -0.04,
    targetYaw: 0,
    targetPitch: -0.04,
    autoLookActive: false,
    stepPhase: 0
  },
  pressedKeys: new Set(),

  // Interior Interactive Spots & Navigation
  interactables: [],
  hoveredSpot: null,
  hoverRing: null,
  floorClickRing: null,
  floorClickAge: 99,
  pathQueue: [], // Array<THREE.Vector3> (eye-level target positions)
  pendingArrivalSpot: null,
  activeActionSpot: null,
  seatedSpot: null,
  currentFloor: 1,

  // Pointer Tracking (Mouse/Touch Drag-to-Look vs Click-to-Glide)
  activePointers: new Set(),
  pointerDownId: null,
  pointerDownPos: null,
  lastDragPos: null,
  pointerDragged: false,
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
    // Keep original if image cannot be drawn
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
      if ('roughness' in mat) mat.roughness = Math.max(0.62, mat.roughness ?? 0.8);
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
    new THREE.MeshStandardMaterial({ color: 0xd9ad82, roughness: 0.82, metalness: 0.05 })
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

function prepareExteriorForLiveVista(buildingTarget) {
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
    extScene.visible = true;
    extScene.traverse((obj) => {
      if (obj.isLight && obj.shadow && obj.shadow.map) {
        obj.shadow.map.dispose();
        obj.shadow.map = null;
      }
    });
  }

  // Hide ONLY the single exterior building shell we entered so its roof/walls never block the window!
  if (interiorState.hiddenExteriorBuilding) {
    interiorState.hiddenExteriorBuilding.visible = true;
    interiorState.hiddenExteriorBuilding = null;
  }
  if (buildingTarget?.object) {
    buildingTarget.object.visible = false;
    interiorState.hiddenExteriorBuilding = buildingTarget.object;
  }

  renderer?.renderLists?.dispose?.();
}

function restoreExteriorAfterInterior() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (interiorState.hiddenExteriorBuilding) {
    interiorState.hiddenExteriorBuilding.visible = true;
    interiorState.hiddenExteriorBuilding = null;
  }
  if (extScene) extScene.visible = true;
  if (renderer) {
    renderer.autoClear = true;
    renderer.shadowMap.enabled = interiorState.savedExteriorShadowEnabled;
    renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.renderLists?.dispose?.();
  }
}

/* =========================================================
   Live Exterior Vista Anchor & Synced First-Person Vista Camera
   ========================================================= */

function computeVistaAnchorForRoom(roomId, buildingTarget, halfD) {
  const bc = buildingTarget?.center;
  const minY = buildingTarget?.box ? buildingTarget.box.min.y : 0;

  let anchorPos;
  let lookTarget;

  if (roomId === 'my_house') {
    // Elevated East Sakura Hill vantage looking SW across cherry trees, wooden bridges, fountain plaza & ocean!
    const ax = bc ? bc.x : 33.0;
    const ay = Math.max(12.2, minY + 1.1);
    const az = bc ? bc.z : -19.5;
    anchorPos = new THREE.Vector3(ax, ay, az);
    lookTarget = new THREE.Vector3(1.5, 1.2, 6.5);
  } else if (roomId === 'cafe') {
    // Street-level Cozy Cafe vantage looking directly across Central Fountain Plaza, walkways & buildings!
    const ax = bc ? bc.x : 8.4;
    const ay = Math.max(0.85, minY + 0.9);
    const az = bc ? bc.z : 0.5;
    anchorPos = new THREE.Vector3(ax, ay, az);
    lookTarget = new THREE.Vector3(-1.8, 0.9, 2.2);
  } else {
    // Two-Story Library vantage looking south across the plaza fountain, red-tiled roofs & sea horizon!
    const ax = bc ? bc.x : 3.5;
    const ay = Math.max(1.2, minY + 1.2);
    const az = bc ? bc.z : -7.5;
    anchorPos = new THREE.Vector3(ax, ay, az);
    lookTarget = new THREE.Vector3(-1.2, 0.8, 12.0);
  }

  const dx = lookTarget.x - anchorPos.x;
  const dz = lookTarget.z - anchorPos.z;
  const len = Math.hypot(dx, dz) || 1;
  const yaw = Math.atan2(-(dx / len), -(dz / len));

  // Offset slightly outward (~2.0u) along the view direction so neighboring cliff/tree props never clip the glass
  anchorPos.x += -Math.sin(yaw) * 2.0;
  anchorPos.z += -Math.cos(yaw) * 2.0;

  interiorState.vistaAnchor = {
    pos: anchorPos,
    yaw,
    quat: new THREE.Quaternion().setFromAxisAngle(yAxis, yaw),
    windowHalfD: halfD
  };
}

function syncVistaCameraFromFPP() {
  const ic = interiorState.camera;
  const vc = interiorState.vistaCamera;
  const anc = interiorState.vistaAnchor;
  if (!ic || !vc || !anc) return;

  vc.fov = ic.fov;
  vc.aspect = ic.aspect;
  vc.updateProjectionMatrix();

  const relX = THREE.MathUtils.clamp(ic.position.x * 0.35, -2.6, 2.6);
  const relY = THREE.MathUtils.clamp((ic.position.y - STAND_EYE_Y) * 0.85, -0.5, 4.5);
  const relZ = THREE.MathUtils.clamp((ic.position.z + anc.windowHalfD) * 0.08, -0.15, 0.6);

  tmpVec.set(relX, relY, relZ).applyQuaternion(anc.quat);
  vc.position.copy(anc.pos).add(tmpVec);
  vc.quaternion.copy(anc.quat).multiply(ic.quaternion);
  vc.updateMatrixWorld(true);
}

function renderTwoPassInteriorFrame() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;
  if (!renderer || !interiorState.scene || !interiorState.camera) return;

  syncVistaCameraFromFPP();

  const renderFn = townContext.renderRaw || renderer.render.bind(renderer);
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = false;
  renderer.clear();

  // PASS 1: Render ACTUAL live Sunrail Town island outside the panoramic glass windows (0 extra VRAM!)
  if (extScene && interiorState.vistaCamera) {
    renderFn(extScene, interiorState.vistaCamera);
  }

  // PASS 2: Clear depth buffer and render enclosed first-person room on top
  renderer.clearDepth();
  renderFn(interiorState.scene, interiorState.camera);
  renderer.autoClear = prevAutoClear;
}

/* =========================================================
   Sequential Meshopt GLB Loader + In-Memory modelCache
   ========================================================= */

async function loadSingleGLB(rawPath, fallbackPaths = []) {
  const primaryUrl = normalizeAssetUrl(rawPath);
  if (modelCache.has(primaryUrl)) return modelCache.get(primaryUrl);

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
      return entry;
    } catch (err) {
      if (timeoutId) window.clearTimeout(timeoutId);
      console.warn(`[Interior] Safe fallback for "${candUrl}":`, err?.message || err);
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

  for (const item of unique) {
    await loadSingleGLB(item.rawPath, item.fallbackPaths);
  }
}

/* =========================================================
   Real-World Proportional Placement & Full 4-Wall + Roof Architecture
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
      if (tintColor && m.color) m.color.multiply(tintColor);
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
    -(entry.rawMinY + entry.rawSize.y) * sy,
    -entry.rawCenter.z * sz
  );

  const holder = new THREE.Group();
  holder.position.set(x, topY, z);
  holder.add(instance);
  parent.add(holder);
  return holder;
}

function placeWallPanel(parent, rawPath, { x = 0, y = 0, z = 0, rotY = 0, width = 2.0, height = WALL_HEIGHT, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const wideAlongX = entry.rawSize.x >= entry.rawSize.z;
  const rawW = wideAlongX ? entry.rawSize.x : entry.rawSize.z;
  const rawT = wideAlongX ? entry.rawSize.z : entry.rawSize.x;
  const rawH = entry.rawSize.y;

  const sW = rawW > 0.01 ? (width + 0.03) / rawW : 1;
  const sH = rawH > 0.01 ? height / rawH : 1;
  const targetDepth = Math.min(0.28, Math.max(0.18, rawT * sW));
  const sT = rawT > 0.01 ? targetDepth / rawT : sW;

  if (wideAlongX) {
    instance.scale.set(sW, sH, sT);
    instance.position.set(-entry.rawCenter.x * sW, -entry.rawMinY * sH, -entry.rawCenter.z * sT);
  } else {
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
  shadowRadius = 0,
  lampGlow = false,
  isCeilingPendant = false
} = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint, emissive, emissiveIntensity);

  const s = (entry.rawSize.y > 0.01 ? height / entry.rawSize.y : 1) * scaleMul;
  instance.scale.setScalar(s);
  instance.position.set(-entry.rawCenter.x * s, -entry.rawMinY * s, -entry.rawCenter.z * s);

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);

  if (lampGlow) {
    const bulbR = isCeilingPendant ? 0.14 : Math.min(0.15, Math.max(0.075, height * 0.13));
    const bulbY = isCeilingPendant ? height * 0.28 : height * 0.72;
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffebc2, transparent: true, opacity: 0.94 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(bulbR, 10, 8), bulbMat);
    bulb.position.set(0, bulbY, 0);
    bulb.userData.isRoomProcedural = true;

    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffd585, transparent: true, opacity: 0.24, depthWrite: false });
    const halo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.2, 10, 8), haloMat);
    halo.position.set(0, bulbY, 0);
    halo.userData.isRoomProcedural = true;

    holder.add(bulb, halo);
  }

  parent.add(holder);
  if (shadowRadius > 0) addContactShadow(parent, x, y, z, shadowRadius);
  return holder;
}

function placeRug(parent, rawPath, { x = 0, y = 0.01, z = 0, rotY = 0, width = 2.6, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const maxHoriz = Math.max(entry.rawSize.x, entry.rawSize.z, 0.05);
  const s = width / maxHoriz;
  const sY = entry.rawSize.y > 0.005 ? Math.min(s, 0.045 / entry.rawSize.y) : s;
  instance.scale.set(s, sY, s);
  instance.position.set(-entry.rawCenter.x * s, -entry.rawMinY * sY, -entry.rawCenter.z * s);

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);
  parent.add(holder);
  return holder;
}

/**
 * Wide Floor-to-Ceiling Panoramic Glass Window Wall (y = 0.25 .. y = 3.25)
 * Sleek dark oak/charcoal architectural mullions + transparent tinted glass (opacity: 0.14)
 * looking directly out onto the ACTUAL live Sunrail Town island!
 */
function buildPanoramicGlassWall(parent, {
  roomWidth = 10.0,
  windowWidth = 8.6,
  yBase = 0,
  wallHeight = WALL_HEIGHT,
  zPos = -5.0,
  frameColor = 0x4b3b30,
  wallColor = 0xf4ead8,
  bays = 4
} = {}) {
  const group = new THREE.Group();
  group.name = 'panoramic-glass-wall';

  const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.62, metalness: 0.14 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.82, metalness: 0.05 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdff4ff,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const addPart = (geo, mat, px, py, pz) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.userData.isRoomProcedural = true;
    group.add(m);
    return m;
  };

  // Narrow solid corner returns
  const sidePillarW = Math.max(0.45, (roomWidth - windowWidth) * 0.5);
  addPart(new THREE.BoxGeometry(sidePillarW, wallHeight, 0.26), pillarMat, -roomWidth * 0.5 + sidePillarW * 0.5, yBase + wallHeight * 0.5, zPos);
  addPart(new THREE.BoxGeometry(sidePillarW, wallHeight, 0.26), pillarMat, roomWidth * 0.5 - sidePillarW * 0.5, yBase + wallHeight * 0.5, zPos);

  const sillH = 0.25;
  const headerH = 0.2;
  const glassH = wallHeight - sillH - headerH; // 2.95u tall panoramic glass!

  addPart(new THREE.BoxGeometry(windowWidth + 0.14, sillH, 0.26), frameMat, 0, yBase + sillH * 0.5, zPos);
  addPart(new THREE.BoxGeometry(windowWidth + 0.24, headerH, 0.28), frameMat, 0, yBase + wallHeight - headerH * 0.5, zPos);

  // Thin upper architectural transom bar
  addPart(new THREE.BoxGeometry(windowWidth, 0.055, 0.12), frameMat, 0, yBase + wallHeight - 0.68, zPos);

  // Sleek vertical mullions
  for (let i = 0; i <= bays; i++) {
    const mx = -windowWidth * 0.5 + (i / bays) * windowWidth;
    const postW = (i === 0 || i === bays) ? 0.14 : 0.08;
    addPart(new THREE.BoxGeometry(postW, glassH + 0.04, 0.18), frameMat, mx, yBase + sillH + glassH * 0.5, zPos);
  }

  // Transparent panoramic glass pane
  const glassPane = addPart(new THREE.PlaneGeometry(windowWidth - 0.08, glassH), glassMat, 0, yBase + sillH + glassH * 0.5, zPos);
  glassPane.renderOrder = 8;

  parent.add(group);
  return group;
}

/**
 * Full 4-Wall Enclosed Room Shell + Solid Ceiling Roof + Recessed Timber Beams +
 * Hanging Pendant Lamps (lampSquareCeiling.glb) + Architectural Baseboards & Wall Art.
 * ZERO open dollhouse void in any direction!
 */
function buildEnclosedRoomShell(parent, {
  gridCols = 5,
  gridRows = 5,
  floorPath = './assets/interior/floor-wood.glb',
  floorTint = null,
  wallTint = null,
  ceilingColor = 0xf7eee0,
  panoramicFrameColor = 0x5c4636,
  panoramicPillarColor = 0xf4ead8,
  trimColor = 0x855a3a,
  baseboardColor = 0xf4ead8,
  hasMezzanine = false,
  mezzFloorTint = null,
  brassRailing = false,
  includeWoodSlats = false,
  artPalette = ['#5da9d6', '#ffa7c4', '#74c25d']
} = {}) {
  const width = gridCols * 2.0;
  const depth = gridRows * 2.0;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const totalCeilingY = hasMezzanine ? (LIBRARY_MEZZ_Y + WALL_HEIGHT) : WALL_HEIGHT;

  // Store strict FPP wall collision bounds so WASD & clicks never clip outside walls
  interiorState.roomBounds = {
    minX: -halfW + 0.72,
    maxX: halfW - 0.72,
    minZ: -halfD + 0.72,
    maxZ: halfD - 0.72
  };
  interiorState.mezzBounds = {
    minX: -halfW + 0.72,
    maxX: halfW - 0.72,
    minZ: -halfD + 0.72,
    maxZ: -0.55
  };

  const shell = new THREE.Group();
  shell.name = 'enclosed-room-shell';

  // 1. Exact 2.0 x 2.0 Wood Floor Grid at y = 0 (thickness ~0.15)
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const fx = -halfW + (c + 0.5) * 2.0;
      const fz = -halfD + (r + 0.5) * 2.0;
      placeFloorTile(shell, floorPath, {
        x: fx, topY: 0, z: fz, sizeX: 2.0, sizeZ: 2.0, thickness: 0.15, tint: floorTint
      });
    }
  }

  // Click-to-glide raycast plane for Ground Floor
  const f1Plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.8, depth - 0.8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  f1Plane.rotation.x = -Math.PI / 2;
  f1Plane.position.set(0, 0.01, 0);
  f1Plane.userData.isRoomProcedural = true;
  shell.add(f1Plane);
  interiorState.walkableFloors.push({ mesh: f1Plane, floor: 1, eyeY: STAND_EYE_Y });

  // 2. Back Wall (-Z): Wide Floor-to-Ceiling Panoramic Glass Window Wall (y = 0..3.4)
  buildPanoramicGlassWall(shell, {
    roomWidth: width,
    windowWidth: width - 1.4,
    yBase: 0,
    wallHeight: WALL_HEIGHT,
    zPos: -halfD,
    frameColor: panoramicFrameColor,
    wallColor: panoramicPillarColor,
    bays: gridCols >= 6 ? 4 : 3
  });

  // 3. Front Wall (+Z): FULL 4th ENCLOSED WALL with Exit Doorway centered at x = 0 (y = 0..3.4)
  const centerCol = Math.floor(gridCols / 2);
  for (let c = 0; c < gridCols; c++) {
    const wx = -halfW + (c + 0.5) * 2.0;
    const isDoor = c === centerCol;
    placeWallPanel(shell, isDoor ? './assets/interior/wallDoorway.glb' : './assets/interior/wall.glb', {
      x: wx, y: 0, z: halfD, rotY: Math.PI, width: 2.0, height: WALL_HEIGHT, tint: wallTint
    });
  }

  // Warm solid wooden door panel inside the front exit doorway so looking behind you never shows void!
  const doorMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.72, metalness: 0.08 });
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.35, 0.1), doorMat);
  doorLeaf.position.set(-halfW + (centerCol + 0.5) * 2.0, 1.175, halfD + 0.08);
  doorLeaf.userData.isRoomProcedural = true;
  const knobMat = new THREE.MeshStandardMaterial({ color: 0xe6be63, roughness: 0.35, metalness: 0.35 });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), knobMat);
  knob.position.set(-halfW + (centerCol + 0.5) * 2.0 + 0.48, 1.12, halfD - 0.01);
  knob.userData.isRoomProcedural = true;
  shell.add(doorLeaf, knob);

  // 4. Left (-X) & Right (+X) Full-Height Enclosed Walls (y = 0..3.4)
  for (let r = 0; r < gridRows; r++) {
    const wz = -halfD + (r + 0.5) * 2.0;
    placeWallPanel(shell, './assets/interior/wall.glb', {
      x: -halfW, y: 0, z: wz, rotY: Math.PI / 2, width: 2.0, height: WALL_HEIGHT, tint: wallTint
    });
    placeWallPanel(shell, './assets/interior/wall.glb', {
      x: halfW, y: 0, z: wz, rotY: -Math.PI / 2, width: 2.0, height: WALL_HEIGHT, tint: wallTint
    });
  }

  // 5. Optional 2nd-Floor Mezzanine Balcony & Upper 4 Walls (Two-Story Library)
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.74, metalness: 0.06 });
  if (hasMezzanine) {
    const mezzY = LIBRARY_MEZZ_Y;
    const mezzRows = 3;
    for (let r = 0; r < mezzRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        if (c === 0 && r === mezzRows - 1) continue; // Stair opening
        const fx = -halfW + (c + 0.5) * 2.0;
        const fz = -halfD + (r + 0.5) * 2.0;
        placeFloorTile(shell, floorPath, {
          x: fx, topY: mezzY, z: fz, sizeX: 2.0, sizeZ: 2.0, thickness: 0.16, tint: mezzFloorTint || floorTint
        });
      }
    }

    // Upper Back Panoramic Glass Wall (y = 2.8 .. 6.2)
    buildPanoramicGlassWall(shell, {
      roomWidth: width,
      windowWidth: width - 1.4,
      yBase: mezzY,
      wallHeight: WALL_HEIGHT,
      zPos: -halfD,
      frameColor: panoramicFrameColor,
      wallColor: panoramicPillarColor,
      bays: 4
    });

    // Upper Left, Right & Front Full Walls enclosing the entire 2-story volume!
    for (let r = 0; r < gridRows; r++) {
      const wz = -halfD + (r + 0.5) * 2.0;
      placeWallPanel(shell, './assets/interior/wall.glb', {
        x: -halfW, y: mezzY, z: wz, rotY: Math.PI / 2, width: 2.0, height: WALL_HEIGHT, tint: wallTint
      });
      placeWallPanel(shell, './assets/interior/wall.glb', {
        x: halfW, y: mezzY, z: wz, rotY: -Math.PI / 2, width: 2.0, height: WALL_HEIGHT, tint: wallTint
      });
    }
    for (let c = 0; c < gridCols; c++) {
      const wx = -halfW + (c + 0.5) * 2.0;
      placeWallPanel(shell, './assets/interior/wall.glb', {
        x: wx, y: mezzY, z: halfD, rotY: Math.PI, width: 2.0, height: WALL_HEIGHT, tint: wallTint
      });
    }

    // Mezzanine Wooden & Brass Balcony Railing
    const railSpan = width - 2.3;
    const railCenterX = 1.15;
    const railZ = -0.08;
    const brassMat = new THREE.MeshStandardMaterial({
      color: brassRailing ? 0xe5b85c : trimColor,
      roughness: 0.4,
      metalness: 0.25
    });

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.1, 0.14), trimMat);
    topRail.position.set(railCenterX, mezzY + 0.92, railZ);
    topRail.userData.isRoomProcedural = true;

    const midRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.06, 0.08), brassMat);
    midRail.position.set(railCenterX, mezzY + 0.48, railZ);
    midRail.userData.isRoomProcedural = true;
    shell.add(topRail, midRail);

    for (let p = 0; p <= 10; p++) {
      const px = railCenterX - railSpan * 0.5 + (p / 10) * railSpan;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), p % 2 === 0 ? trimMat : brassMat);
      post.position.set(px, mezzY + 0.46, railZ);
      post.userData.isRoomProcedural = true;
      shell.add(post);
    }

    const f2Plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.8, mezzRows * 2.0 - 0.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    f2Plane.rotation.x = -Math.PI / 2;
    f2Plane.position.set(0, mezzY + 0.01, -halfD + mezzRows);
    f2Plane.userData.isRoomProcedural = true;
    shell.add(f2Plane);
    interiorState.walkableFloors.push({ mesh: f2Plane, floor: 2, eyeY: mezzY + STAND_EYE_Y });
  }

  // 6. SOLID ENCLOSED CEILING ROOF (y = 3.4 or y = 6.2) + Recessed Ceiling Beams + Hanging Pendants!
  const ceilMat = new THREE.MeshStandardMaterial({
    color: ceilingColor,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.45, 0.22, depth + 0.45), ceilMat);
  roofSlab.position.set(0, totalCeilingY + 0.08, 0);
  roofSlab.userData.isRoomProcedural = true;
  shell.add(roofSlab);

  // Recessed warm timber ceiling beams spanning left-to-right across the enclosed ceiling
  const beamCount = gridRows - 1;
  for (let b = 1; b <= beamCount; b++) {
    const bz = -halfD + b * 2.0;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(width - 0.1, 0.18, 0.22), trimMat);
    beam.position.set(0, totalCeilingY - 0.1, bz);
    beam.userData.isRoomProcedural = true;
    shell.add(beam);
  }
  // Perimeter ceiling crown molding on all 4 sides
  const crownGeoEW = new THREE.BoxGeometry(width, 0.14, 0.14);
  const crownGeoNS = new THREE.BoxGeometry(0.14, 0.14, depth);
  [
    [crownGeoEW, 0, totalCeilingY - 0.07, -halfD + 0.12],
    [crownGeoEW, 0, totalCeilingY - 0.07, halfD - 0.12],
    [crownGeoNS, -halfW + 0.12, totalCeilingY - 0.07, 0],
    [crownGeoNS, halfW - 0.12, totalCeilingY - 0.07, 0]
  ].forEach(([geo, px, py, pz]) => {
    const m = new THREE.Mesh(geo, trimMat);
    m.position.set(px, py, pz);
    m.userData.isRoomProcedural = true;
    shell.add(m);
  });

  // Hanging warm ceiling pendant lamps (`lampSquareCeiling.glb`)
  const pendantPositions = hasMezzanine
    ? [[-2.4, -2.0], [2.4, -2.0], [0, 2.5]]
    : [[-2.0, -0.6], [2.0, 1.0]];
  for (const [px, pz] of pendantPositions) {
    placeFurniture(shell, './assets/interior/lampSquareCeiling.glb', {
      x: px,
      y: totalCeilingY - 0.62,
      z: pz,
      height: 0.56,
      emissive: 0xffe2a8,
      emissiveIntensity: 0.45,
      lampGlow: true,
      isCeilingPendant: true
    });
  }

  // 7. Baseboards on Left, Right & Front walls + Optional Modern Wood Slats + Framed Art
  const baseMat = new THREE.MeshStandardMaterial({ color: baseboardColor, roughness: 0.72, metalness: 0.06 });
  const addBox = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.userData.isRoomProcedural = true;
    shell.add(m);
  };
  addBox(0.08, 0.22, depth - 0.1, baseMat, -halfW + 0.15, 0.11, 0);
  addBox(0.08, 0.22, depth - 0.1, baseMat, halfW - 0.15, 0.11, 0);
  addBox(halfW - 1.1, 0.22, 0.08, baseMat, -halfW * 0.5 - 0.45, 0.11, halfD - 0.15);
  addBox(halfW - 1.1, 0.22, 0.08, baseMat, halfW * 0.5 + 0.45, 0.11, halfD - 0.15);

  if (includeWoodSlats) {
    const slatMat = new THREE.MeshStandardMaterial({ color: 0xc99663, roughness: 0.66, metalness: 0.06 });
    const slatBack = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.85, metalness: 0.05 });
    addBox(0.04, 2.85, 3.3, slatBack, -halfW + 0.15, 1.62, 0.9);
    for (let i = 0; i < 14; i++) {
      addBox(0.07, 2.82, 0.11, slatMat, -halfW + 0.18, 1.62, -0.6 + i * 0.23);
    }
  }

  // Framed Miyazaki Wall Art
  const addFramedArt = (x, y, z, rotY, w, h, colors) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 96;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, colors[0]);
    g.addColorStop(0.65, colors[1]);
    g.addColorStop(1, colors[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = 'rgba(255,252,240,0.85)';
    ctx.beginPath();
    ctx.arc(92, 28, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(42,64,54,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, 96);
    ctx.quadraticCurveTo(44, 52, 92, 74);
    ctx.lineTo(128, 60);
    ctx.lineTo(128, 96);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const artMat = new THREE.MeshBasicMaterial({ map: tex });
    artMat.userData.ownsTexture = true;

    const frameG = new THREE.Group();
    frameG.position.set(x, y, z);
    frameG.rotation.y = rotY;

    const outer = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.06), trimMat);
    outer.userData.isRoomProcedural = true;
    const canvasPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), artMat);
    canvasPlane.position.z = 0.036;
    canvasPlane.userData.isRoomProcedural = true;
    frameG.add(outer, canvasPlane);
    shell.add(frameG);
  };

  addFramedArt(-halfW + 0.19, 1.9, -2.3, Math.PI / 2, 1.35, 0.95, artPalette);
  addFramedArt(halfW - 0.19, 1.9, 3.2, -Math.PI / 2, 1.2, 0.88, [artPalette[1], artPalette[0], artPalette[2]]);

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
    ...spec,
    box,
    center,
    size
  });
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
   Dedicated First-Person Interior Scene & Bright Warm Lighting
   ========================================================= */

function ensureInteriorRendererScene() {
  if (interiorState.scene && interiorState.camera) return;

  const scene = new THREE.Scene();
  scene.background = null; // Lets Pass 1 live Sunrail Town shine through the panoramic glass!

  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(62, aspect, 0.08, 60);
  camera.rotation.order = 'YXZ';

  const vistaCamera = new THREE.PerspectiveCamera(62, aspect, 1.2, 420);

  window.addEventListener('resize', () => {
    if (!interiorState.camera) return;
    const nextAspect = window.innerWidth / window.innerHeight;
    interiorState.camera.aspect = nextAspect;
    interiorState.camera.updateProjectionMatrix();
    if (interiorState.vistaCamera) {
      interiorState.vistaCamera.aspect = nextAspect;
      interiorState.vistaCamera.updateProjectionMatrix();
    }
    if (interiorState.active && townContext.renderer) {
      townContext.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      townContext.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  });

  interiorState.scene = scene;
  interiorState.camera = camera;
  interiorState.vistaCamera = vistaCamera;
}

function addBrightCozyRoomLights(parent, {
  hemiSky = 0xfff4e0,
  hemiGround = 0x8d6e63,
  hemiIntensity = 1.4,
  sunColor = 0xffe6c2,
  sunIntensity = 1.15
} = {}) {
  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  const windowSun = new THREE.DirectionalLight(sunColor, sunIntensity);
  windowSun.position.set(4.5, 8.5, -9.0);
  windowSun.castShadow = false;

  const roomFill = new THREE.DirectionalLight(0xfff5e6, 0.6);
  roomFill.position.set(-4.5, 5.0, 7.5);
  roomFill.castShadow = false;

  parent.add(hemi, windowSun, roomFill);
}

/* =========================================================
   Room 1: Fully Furnished My House (10 x 10 Enclosed FPP Room)
   Styles: Modern (Default) | Warm Cottage | Grand Bazaar
   ========================================================= */

const MY_HOUSE_THEME_PALETTES = Object.freeze({
  modern: {
    label: 'Modern',
    floorTint: 0xe6c89f,
    wallTint: 0x8d98a6,
    ceilingColor: 0xf4efe8,
    frameColor: 0x3b424c,
    pillarColor: 0xe8e2d8,
    trimColor: 0xa6794d,
    baseboardColor: 0xf4eee4,
    bedTint: 0xe8edf4,
    rugRoundTint: 0x6b7788,
    rugRectTint: 0x5c6675,
    hemiSky: 0xfff6e8,
    sunColor: 0xffe8c8,
    includeWoodSlats: true,
    showBear: false,
    artPalette: ['#62b8e8', '#f7d59c', '#589c78']
  },
  cottage: {
    label: 'Warm Cottage',
    floorTint: 0xf0d2a0,
    wallTint: 0xfef5e4,
    ceilingColor: 0xfcf2e1,
    frameColor: 0x7c5436,
    pillarColor: 0xfbf0db,
    trimColor: 0x9c6840,
    baseboardColor: 0xfaf0de,
    bedTint: 0xf8d0b8,
    rugRoundTint: 0xf0d4a8,
    rugRectTint: 0xe3be92,
    hemiSky: 0xfff2d6,
    sunColor: 0xffdfa8,
    includeWoodSlats: false,
    showBear: true,
    artPalette: ['#ffa6c2', '#ffe8b8', '#7ac766']
  },
  bazaar: {
    label: 'Grand Bazaar',
    floorTint: 0xdfb17d,
    wallTint: 0xf7e1be,
    ceilingColor: 0xf5e0c2,
    frameColor: 0x6e4326,
    pillarColor: 0xf3d7ae,
    trimColor: 0x854e2c,
    baseboardColor: 0xf0d4a8,
    bedTint: 0xf0a67a,
    rugRoundTint: 0xe27a58,
    rugRectTint: 0xefb45c,
    hemiSky: 0xffebd0,
    sunColor: 0xffd291,
    includeWoodSlats: false,
    showBear: true,
    artPalette: ['#e87d56', '#ffd27a', '#4ea89b']
  }
});

async function buildMyHouseRoom(parent) {
  const styleKey = HOUSE_STYLES.includes(interiorState.houseStyle) ? interiorState.houseStyle : 'modern';
  const theme = MY_HOUSE_THEME_PALETTES[styleKey];

  addBrightCozyRoomLights(parent, {
    hemiSky: theme.hemiSky,
    hemiGround: 0x8d6e63,
    hemiIntensity: 1.4,
    sunColor: theme.sunColor,
    sunIntensity: 1.15
  });

  const assetsToLoad = [
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/lampSquareCeiling.glb',
    // Panoramic Window Study Nook
    './assets/interior/desk.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/laptop.glb',
    './assets/interior/books.glb',
    './assets/interior/lampSquareTable.glb',
    './assets/interior/plantSmall1.glb',
    // Cozy Bedroom Corner
    './assets/interior/bedDouble.glb',
    './assets/interior/pillow.glb',
    './assets/interior/pillowLong.glb',
    './assets/interior/sideTableDrawers.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/rugRounded.glb',
    './assets/interior/bookcaseOpenLow.glb',
    // Modern Living & Kitchenette Corner
    './assets/interior/loungeChair.glb',
    './assets/interior/rugRectangle.glb',
    './assets/interior/televisionModern.glb',
    './assets/interior/speaker.glb',
    './assets/interior/kitchenFridge.glb',
    './assets/interior/kitchenSink.glb',
    './assets/interior/kitchenStove.glb',
    './assets/interior/kitchenCabinet.glb',
    './assets/interior/kitchenMicrowave.glb',
    './assets/interior/toaster.glb',
    './assets/interior/table.glb',
    './assets/interior/chair.glb',
    './assets/interior/coatRackStanding.glb',
    './assets/interior/pottedPlant.glb',
    './assets/interior/rugDoormat.glb'
  ];

  if (theme.showBear) assetsToLoad.push('./assets/interior/bear.glb');
  if (styleKey === 'bazaar') {
    assetsToLoad.push({
      path: './assets/dungeon pack/chest.glb',
      fallbackPaths: ['./assets/interior/chest.glb', './assets/interior/cardboardBoxClosed.glb']
    });
  }

  await preloadRoomAssets(assetsToLoad);

  buildEnclosedRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: theme.floorTint,
    wallTint: theme.wallTint,
    ceilingColor: theme.ceilingColor,
    panoramicFrameColor: theme.frameColor,
    panoramicPillarColor: theme.pillarColor,
    trimColor: theme.trimColor,
    baseboardColor: theme.baseboardColor,
    includeWoodSlats: theme.includeWoodSlats,
    artPalette: theme.artPalette
  });

  // -------------------------------------------------------
  // A. Panoramic Window Study Nook (Back-Center, facing -Z glass)
  // -------------------------------------------------------
  const studyDesk = placeFurniture(parent, './assets/interior/desk.glb', {
    x: -0.4, y: 0, z: -4.05, rotY: 0, height: 0.84, shadowRadius: 1.0
  });
  const studyChair = placeFurniture(parent, './assets/interior/chairDesk.glb', {
    x: -0.4, y: 0, z: -3.15, rotY: Math.PI, height: 0.9, shadowRadius: 0.5
  });
  placeFurniture(parent, './assets/interior/laptop.glb', {
    x: -0.52, y: 0.83, z: -4.02, rotY: 0.08, height: 0.3
  });
  placeFurniture(parent, './assets/interior/books.glb', {
    x: -1.12, y: 0.83, z: -4.06, height: 0.28
  });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', {
    x: 0.28, y: 0.83, z: -4.12, height: 0.44, emissive: 0xffd99c, emissiveIntensity: 0.45, lampGlow: true
  });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', {
    x: 0.92, y: 0, z: -4.2, height: 0.85, shadowRadius: 0.34
  });

  // -------------------------------------------------------
  // B. Cozy Bedroom Corner (Left Wall: x = -3.6, z = 0.85)
  // -------------------------------------------------------
  placeRug(parent, './assets/interior/rugRounded.glb', {
    x: -3.1, y: 0.01, z: 0.85, width: 3.4, tint: theme.rugRoundTint
  });
  const doubleBed = placeFurniture(parent, './assets/interior/bedDouble.glb', {
    x: -3.55, y: 0, z: 0.85, rotY: Math.PI / 2, height: 0.82, tint: theme.bedTint, shadowRadius: 1.38
  });
  placeFurniture(parent, './assets/interior/pillow.glb', {
    x: -4.22, y: 0.54, z: 0.48, rotY: Math.PI / 2, height: 0.16
  });
  placeFurniture(parent, './assets/interior/pillowLong.glb', {
    x: -4.22, y: 0.54, z: 1.2, rotY: Math.PI / 2, height: 0.18
  });
  placeFurniture(parent, './assets/interior/sideTableDrawers.glb', {
    x: -4.3, y: 0, z: -0.78, rotY: Math.PI / 2, height: 0.64, shadowRadius: 0.52
  });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', {
    x: -4.3, y: 0.63, z: -0.78, height: 0.46, emissive: 0xffd28a, emissiveIntensity: 0.42, lampGlow: true
  });
  placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', {
    x: -4.35, y: 0, z: -2.4, rotY: Math.PI / 2, height: 1.15, shadowRadius: 0.7
  });
  if (theme.showBear) {
    placeFurniture(parent, './assets/interior/bear.glb', {
      x: -3.82, y: 0.56, z: 0.46, rotY: 1.15, height: 0.42
    });
  }
  if (styleKey === 'bazaar') {
    placeFurniture(parent, './assets/dungeon pack/chest.glb', {
      x: -2.15, y: 0, z: -4.15, rotY: 0, height: 0.7, shadowRadius: 0.6
    });
  }

  // -------------------------------------------------------
  // C. Modern Living Nook (Left-Front: TV, Speakers, Lounge Chair)
  // -------------------------------------------------------
  placeRug(parent, './assets/interior/rugRectangle.glb', {
    x: -3.05, y: 0.01, z: 3.35, width: 2.9, tint: theme.rugRectTint
  });
  const loungeChair = placeFurniture(parent, './assets/interior/loungeChair.glb', {
    x: -2.25, y: 0, z: 3.35, rotY: -Math.PI / 2, height: 0.9, shadowRadius: 0.58
  });
  placeFurniture(parent, './assets/interior/televisionModern.glb', {
    x: -4.45, y: 0, z: 3.35, rotY: Math.PI / 2, height: 1.32, shadowRadius: 0.68
  });
  placeFurniture(parent, './assets/interior/speaker.glb', {
    x: -4.45, y: 0, z: 2.38, rotY: Math.PI / 2, height: 0.85, shadowRadius: 0.28
  });
  placeFurniture(parent, './assets/interior/speaker.glb', {
    x: -4.45, y: 0, z: 4.32, rotY: Math.PI / 2, height: 0.85, shadowRadius: 0.28
  });

  // -------------------------------------------------------
  // D. Full Kitchenette & Dining Area (Right Wall & Right-Center)
  // -------------------------------------------------------
  placeFurniture(parent, './assets/interior/kitchenFridge.glb', {
    x: 4.22, y: 0, z: -3.55, rotY: -Math.PI / 2, height: 1.95, shadowRadius: 0.72
  });
  placeFurniture(parent, './assets/interior/kitchenStove.glb', {
    x: 4.25, y: 0, z: -2.05, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenCabinet.glb', {
    x: 4.25, y: 0, z: -0.65, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenMicrowave.glb', {
    x: 4.28, y: 0.99, z: -0.65, rotY: -Math.PI / 2, height: 0.38
  });
  placeFurniture(parent, './assets/interior/kitchenSink.glb', {
    x: 4.25, y: 0, z: 0.75, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenCabinet.glb', {
    x: 4.25, y: 0, z: 2.15, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/toaster.glb', {
    x: 4.22, y: 0.99, z: 2.15, rotY: -Math.PI / 2, height: 0.24
  });

  // Dining Table + Chairs
  placeFurniture(parent, './assets/interior/table.glb', {
    x: 1.95, y: 0, z: 1.15, height: 0.8, shadowRadius: 0.9
  });
  const diningChairW = placeFurniture(parent, './assets/interior/chair.glb', {
    x: 0.98, y: 0, z: 1.15, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.44
  });
  const diningChairE = placeFurniture(parent, './assets/interior/chair.glb', {
    x: 2.92, y: 0, z: 1.15, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.44
  });

  // Entryway Coat Rack, Potted Plants & Exit Doormat
  placeFurniture(parent, './assets/interior/coatRackStanding.glb', {
    x: 1.6, y: 0, z: 4.25, height: 1.75, shadowRadius: 0.34
  });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', {
    x: -4.15, y: 0, z: -4.15, height: 1.48, shadowRadius: 0.46
  });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', {
    x: 3.95, y: 0, z: 4.1, height: 1.38, shadowRadius: 0.44
  });
  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', {
    x: 0, y: 0.015, z: 4.2, width: 1.85
  });

  // -------------------------------------------------------
  // E. First-Person Interactive Spots (Click to Glide & Sit/Focus!)
  // -------------------------------------------------------
  const studySpotSpec = {
    kind: 'seat',
    label: 'Panoramic Window Study Desk',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 1,
    walkPts: [{ x: -0.4, y: STAND_EYE_Y, z: -2.4 }],
    seatEyePos: new THREE.Vector3(-0.4, SIT_EYE_Y, -3.12),
    seatYaw: 0,       // Looking straight along -Z past laptop & lamp out through the panoramic glass!
    seatPitch: -0.05
  };
  registerInteriorSpot({ id: 'house_study_chair', object: studyChair, ...studySpotSpec });
  registerInteriorSpot({ id: 'house_study_desk', object: studyDesk, ...studySpotSpec });

  registerInteriorSpot({
    id: 'house_lounge_chair',
    kind: 'seat',
    label: 'Modern Lounge Chair',
    icon: '🛋️',
    action: 'Sit & Focus',
    floor: 1,
    object: loungeChair,
    walkPts: [{ x: -1.35, y: STAND_EYE_Y, z: 3.35 }],
    seatEyePos: new THREE.Vector3(-2.22, SIT_EYE_Y, 3.35),
    seatYaw: Math.PI / 2, // Faces TV on left wall
    seatPitch: -0.03
  });

  registerInteriorSpot({
    id: 'house_dining_west',
    kind: 'seat',
    label: 'Dining Table Seat',
    icon: '🍽️',
    action: 'Sit & Start Focus',
    floor: 1,
    object: diningChairW,
    walkPts: [{ x: 0.35, y: STAND_EYE_Y, z: 1.15 }],
    seatEyePos: new THREE.Vector3(1.02, SIT_EYE_Y, 1.15),
    seatYaw: -Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'house_dining_east',
    kind: 'seat',
    label: 'Kitchenette Seat',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: diningChairE,
    walkPts: [{ x: 3.4, y: STAND_EYE_Y, z: 1.9 }],
    seatEyePos: new THREE.Vector3(2.88, SIT_EYE_Y, 1.15),
    seatYaw: Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'house_bed',
    kind: 'bed',
    label: `${theme.label} Bed`,
    icon: '🛏️',
    action: 'Rest / Nap Peacefully',
    floor: 1,
    object: doubleBed,
    walkPts: [{ x: -1.65, y: STAND_EYE_Y, z: 0.85 }],
    seatEyePos: new THREE.Vector3(-3.45, BED_EYE_Y, 0.85),
    seatYaw: -Math.PI * 0.3, // Cozy reclined view looking toward the panoramic window & room
    seatPitch: 0.04
  });

  registerInteriorSpot({
    id: 'house_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: STAND_EYE_Y, z: 3.7 }]
  });

  return {
    halfD: 5.0,
    spawnEyePos: new THREE.Vector3(0, STAND_EYE_Y, 3.15),
    spawnYaw: 0,
    spawnPitch: -0.04
  };
}

/* =========================================================
   Room 2: Two-Story Grand Library (12 x 12 Enclosed FPP Room)
   ========================================================= */

async function buildGrandLibraryRoom(parent) {
  addBrightCozyRoomLights(parent, {
    hemiSky: 0xfff4e0,
    hemiGround: 0x8d6e63,
    hemiIntensity: 1.35,
    sunColor: 0xffe6c2,
    sunIntensity: 1.15
  });

  await preloadRoomAssets([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/lampSquareCeiling.glb',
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

  buildEnclosedRoomShell(parent, {
    gridCols: 6,
    gridRows: 6,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: 0xa67c58,
    wallTint: 0x8c664a,
    ceilingColor: 0x6b4b34,
    panoramicFrameColor: 0x4f3524,
    panoramicPillarColor: 0x7c593f,
    trimColor: 0x5c3c26,
    baseboardColor: 0x6b4a32,
    hasMezzanine: true,
    mezzFloorTint: 0xb58963,
    brassRailing: true,
    artPalette: ['#d9a84e', '#8c3b3b', '#3a6658']
  });

  const mahoganyTint = 0xb58460;
  const mezzY = LIBRARY_MEZZ_Y;

  const grandStairs = placeFurniture(parent, './assets/interior/stairs.glb', {
    x: -4.75, y: 0, z: 0.85, rotY: Math.PI, height: mezzY, tint: mahoganyTint, shadowRadius: 1.2
  });
  registerInteriorSpot({
    id: 'library_stairs',
    kind: 'stairs',
    label: 'Grand Mezzanine Staircase',
    icon: '🪜',
    action: 'Walk Upstairs / Downstairs',
    floor: 1,
    object: grandStairs,
    walkPts: [{ x: -4.75, y: STAND_EYE_Y, z: 2.7 }]
  });

  // Ground Floor
  placeRug(parent, './assets/interior/rugRectangle.glb', { x: 0.4, y: 0.01, z: 1.5, width: 4.8, tint: 0xa6444b });
  placeRug(parent, './assets/interior/rugRounded.glb', { x: -2.4, y: 0.01, z: 4.0, width: 2.8, tint: 0x3f7a68 });

  placeFurniture(parent, './assets/interior/desk.glb', { x: 3.9, y: 0, z: 3.1, rotY: -0.4, height: 0.85, tint: mahoganyTint, shadowRadius: 1.0 });
  placeFurniture(parent, './assets/interior/books.glb', { x: 3.7, y: 0.84, z: 3.0, height: 0.34 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', {
    x: 4.3, y: 0.84, z: 2.85, height: 0.48, emissive: 0xffcf78, emissiveIntensity: 0.55, lampGlow: true
  });

  placeFurniture(parent, './assets/interior/bookcaseClosedWide.glb', { x: -5.25, y: 0, z: -3.2, rotY: Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseOpen.glb', { x: 5.25, y: 0, z: -3.4, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseClosedWide.glb', { x: 5.25, y: 0, z: -0.6, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/bookcaseClosed.glb', { x: 5.25, y: 0, z: 1.6, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.75 });

  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: 4.8, y: 0, z: 4.7, height: 1.8, emissive: 0xffc870, emissiveIntensity: 0.55, lampGlow: true, shadowRadius: 0.38 });
  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: -4.9, y: 0, z: 4.7, height: 1.8, emissive: 0xffc870, emissiveIntensity: 0.55, lampGlow: true, shadowRadius: 0.38 });

  placeFurniture(parent, './assets/interior/tableCross.glb', { x: 0.4, y: 0, z: 1.5, height: 0.82, tint: mahoganyTint, shadowRadius: 1.1 });
  placeFurniture(parent, './assets/interior/books.glb', { x: 0.4, y: 0.81, z: 1.5, height: 0.3 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 0.95, y: 0.81, z: 1.5, height: 0.46, emissive: 0xffcf78, emissiveIntensity: 0.55, lampGlow: true });
  const chairF1W = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: -0.8, y: 0, z: 1.5, rotY: Math.PI / 2, height: 0.9, shadowRadius: 0.48 });
  const chairF1E = placeFurniture(parent, './assets/interior/chairCushion.glb', { x: 1.6, y: 0, z: 1.5, rotY: -Math.PI / 2, height: 0.9, shadowRadius: 0.48 });

  const loungeF1A = placeFurniture(parent, './assets/interior/chairModernCushion.glb', { x: -3.2, y: 0, z: 3.9, rotY: 0.6, height: 0.92, shadowRadius: 0.6 });
  const loungeF1B = placeFurniture(parent, './assets/interior/loungeChair.glb', { x: -1.6, y: 0, z: 4.1, rotY: -0.4, height: 0.92, shadowRadius: 0.6 });

  registerInteriorSpot({
    id: 'lib_f1_west',
    kind: 'seat',
    label: '1F Reading Table (West)',
    icon: '📖',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairF1W,
    walkPts: [{ x: -1.6, y: STAND_EYE_Y, z: 1.5 }],
    seatEyePos: new THREE.Vector3(-0.75, SIT_EYE_Y, 1.5),
    seatYaw: -Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'lib_f1_east',
    kind: 'seat',
    label: '1F Reading Table (East)',
    icon: '📖',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairF1E,
    walkPts: [{ x: 2.35, y: STAND_EYE_Y, z: 1.5 }],
    seatEyePos: new THREE.Vector3(1.55, SIT_EYE_Y, 1.5),
    seatYaw: Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'lib_f1_lounge_1',
    kind: 'seat',
    label: '1F Reading Armchair',
    icon: '🛋️',
    action: 'Sit & Start Focus',
    floor: 1,
    object: loungeF1A,
    walkPts: [{ x: -2.5, y: STAND_EYE_Y, z: 3.1 }],
    seatEyePos: new THREE.Vector3(-3.15, SIT_EYE_Y, 3.88),
    seatYaw: -0.55,
    seatPitch: -0.03
  });

  registerInteriorSpot({
    id: 'lib_f1_lounge_2',
    kind: 'seat',
    label: '1F Lounge Chair',
    icon: '📚',
    action: 'Sit & Start Focus',
    floor: 1,
    object: loungeF1B,
    walkPts: [{ x: -1.6, y: STAND_EYE_Y, z: 3.1 }],
    seatEyePos: new THREE.Vector3(-1.6, SIT_EYE_Y, 4.02),
    seatYaw: 0.4,
    seatPitch: -0.03
  });

  // Second Floor Mezzanine Balcony (y = 2.8)
  placeFurniture(parent, './assets/interior/bookcaseClosed.glb', { x: 5.25, y: mezzY, z: -3.2, rotY: -Math.PI / 2, height: 2.4, tint: mahoganyTint, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', { x: 4.5, y: mezzY, z: -1.0, rotY: Math.PI, height: 1.2, tint: mahoganyTint, shadowRadius: 0.65 });
  placeFurniture(parent, './assets/interior/lampRoundFloor.glb', { x: 4.9, y: mezzY, z: -4.8, height: 1.8, emissive: 0xffc870, emissiveIntensity: 0.55, lampGlow: true, shadowRadius: 0.35 });

  const desk2W = placeFurniture(parent, './assets/interior/deskCorner.glb', { x: -1.8, y: mezzY, z: -4.8, rotY: 0, height: 0.85, tint: mahoganyTint, shadowRadius: 0.95 });
  const deskChair2W = placeFurniture(parent, './assets/interior/chairDesk.glb', { x: -1.8, y: mezzY, z: -3.85, rotY: Math.PI, height: 0.92, shadowRadius: 0.5 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: -2.4, y: mezzY + 0.84, z: -4.9, height: 0.46, emissive: 0xffcf78, emissiveIntensity: 0.55, lampGlow: true });
  placeFurniture(parent, './assets/interior/books.glb', { x: -1.25, y: mezzY + 0.84, z: -4.85, height: 0.3 });

  const desk2E = placeFurniture(parent, './assets/interior/deskCorner.glb', { x: 2.0, y: mezzY, z: -4.8, rotY: 0, height: 0.85, tint: mahoganyTint, shadowRadius: 0.95 });
  const deskChair2E = placeFurniture(parent, './assets/interior/chairDesk.glb', { x: 2.0, y: mezzY, z: -3.85, rotY: Math.PI, height: 0.92, shadowRadius: 0.5 });
  placeFurniture(parent, './assets/interior/lampSquareTable.glb', { x: 1.4, y: mezzY + 0.84, z: -4.9, height: 0.46, emissive: 0xffcf78, emissiveIntensity: 0.55, lampGlow: true });
  placeFurniture(parent, './assets/interior/books.glb', { x: 2.55, y: mezzY + 0.84, z: -4.85, height: 0.3 });

  const f2WestSpec = {
    kind: 'seat',
    label: '2F Panoramic Study Desk (West)',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 2,
    walkPts: [{ x: -1.8, y: mezzY + STAND_EYE_Y, z: -2.5 }],
    seatEyePos: new THREE.Vector3(-1.8, mezzY + SIT_EYE_Y, -3.82),
    seatYaw: 0,
    seatPitch: -0.05
  };
  registerInteriorSpot({ id: 'lib_f2_chair_west', object: deskChair2W, ...f2WestSpec });
  registerInteriorSpot({ id: 'lib_f2_desk_west', object: desk2W, ...f2WestSpec });

  const f2EastSpec = {
    kind: 'seat',
    label: '2F Panoramic Study Desk (East)',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 2,
    walkPts: [{ x: 2.0, y: mezzY + STAND_EYE_Y, z: -2.5 }],
    seatEyePos: new THREE.Vector3(2.0, mezzY + SIT_EYE_Y, -3.82),
    seatYaw: 0,
    seatPitch: -0.05
  };
  registerInteriorSpot({ id: 'lib_f2_chair_east', object: deskChair2E, ...f2EastSpec });
  registerInteriorSpot({ id: 'lib_f2_desk_east', object: desk2E, ...f2EastSpec });

  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 1.0, y: 0.015, z: 5.15, width: 2.0 });
  registerInteriorSpot({
    id: 'lib_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 1.0, y: STAND_EYE_Y, z: 4.5 }]
  });

  return {
    halfD: 6.0,
    spawnEyePos: new THREE.Vector3(0.4, STAND_EYE_Y, 4.1),
    spawnYaw: 0,
    spawnPitch: -0.02,
    stairClimbPts: [
      new THREE.Vector3(-4.75, STAND_EYE_Y, 2.6),
      new THREE.Vector3(-4.75, mezzY * 0.5 + STAND_EYE_Y, 0.85),
      new THREE.Vector3(-4.75, mezzY + STAND_EYE_Y, -1.2)
    ]
  };
}

/* =========================================================
   Room 3: Cozy Cafe (10 x 10 Enclosed FPP Room)
   ========================================================= */

async function buildCozyCafeRoom(parent) {
  addBrightCozyRoomLights(parent, {
    hemiSky: 0xfff4e0,
    hemiGround: 0x8d6e63,
    hemiIntensity: 1.38,
    sunColor: 0xffe6c2,
    sunIntensity: 1.15
  });

  await preloadRoomAssets([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/wallDoorway.glb',
    './assets/interior/lampSquareCeiling.glb',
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

  buildEnclosedRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/interior/floor-wood.glb',
    floorTint: 0xebc99c,
    wallTint: 0xfef4e4,
    ceilingColor: 0xfcf3e4,
    panoramicFrameColor: 0x6b472d,
    panoramicPillarColor: 0xf8ecda,
    trimColor: 0x8d5b36,
    baseboardColor: 0xf6ebda,
    artPalette: ['#d97b54', '#ffe2b3', '#528f7b']
  });

  // Full Espresso Counter Bar
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: -2.4, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: -0.6, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.3, y: 0, z: 1.2, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.9 });

  placeFurniture(parent, './assets/interior/kitchenCoffeeMachine.glb', { x: 3.35, y: 0.99, z: -2.4, rotY: -Math.PI / 2, height: 0.56 });
  placeFurniture(parent, './assets/shop interior/display-bread.glb', { x: 3.32, y: 0.99, z: -0.6, rotY: -Math.PI / 2, height: 0.54 });
  placeFurniture(parent, './assets/shop interior/cash-register.glb', { x: 3.32, y: 0.99, z: 1.2, rotY: -Math.PI / 2, height: 0.45 });

  const stool1 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: -2.1, height: 0.68, shadowRadius: 0.34 });
  const stool2 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: -0.5, height: 0.68, shadowRadius: 0.34 });
  const stool3 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.05, y: 0, z: 1.1, height: 0.68, shadowRadius: 0.34 });

  // Panoramic Window Booths facing the Central Fountain Plaza
  const booth1 = placeFurniture(parent, './assets/interior/benchCushion.glb', { x: -2.5, y: 0, z: -2.85, rotY: Math.PI, height: 0.78, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: -2.5, y: 0, z: -3.85, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: -2.5, y: 0.75, z: -3.85, height: 0.46, emissive: 0xffd28c, emissiveIntensity: 0.48, lampGlow: true });

  const booth2 = placeFurniture(parent, './assets/interior/benchCushion.glb', { x: 0.3, y: 0, z: -2.85, rotY: Math.PI, height: 0.78, shadowRadius: 0.95 });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: 0.3, y: 0, z: -3.85, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: 0.3, y: 0.75, z: -3.85, height: 0.46, emissive: 0xffd28c, emissiveIntensity: 0.48, lampGlow: true });

  // Salon Table + Chairs + Rug + Plants
  placeRug(parent, './assets/interior/rugRounded.glb', { x: -2.2, y: 0.01, z: 1.2, width: 3.4, tint: 0xe6b88e });
  placeFurniture(parent, './assets/interior/tableRound.glb', { x: -2.2, y: 0, z: 1.2, height: 0.76, shadowRadius: 0.75 });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', { x: -2.2, y: 0.75, z: 1.2, height: 0.42, emissive: 0xffd28c, emissiveIntensity: 0.44, lampGlow: true });
  const cafeChair1 = placeFurniture(parent, './assets/interior/chair.glb', { x: -3.3, y: 0, z: 1.2, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.45 });
  const cafeChair2 = placeFurniture(parent, './assets/interior/chair.glb', { x: -1.1, y: 0, z: 1.2, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.45 });

  placeFurniture(parent, './assets/interior/pottedPlant.glb', { x: -4.15, y: 0, z: -4.0, height: 1.5, shadowRadius: 0.48 });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', { x: -4.15, y: 0, z: 3.8, height: 0.95, shadowRadius: 0.36 });

  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 0, y: 0.015, z: 4.2, width: 1.85 });

  registerInteriorSpot({
    id: 'cafe_booth_west',
    kind: 'seat',
    label: 'West Window Booth',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 1,
    object: booth1,
    walkPts: [{ x: -2.5, y: STAND_EYE_Y, z: -1.7 }],
    seatEyePos: new THREE.Vector3(-2.5, SIT_EYE_Y, -2.85),
    seatYaw: 0,
    seatPitch: -0.04
  });

  registerInteriorSpot({
    id: 'cafe_booth_east',
    kind: 'seat',
    label: 'Plaza Window Booth',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 1,
    object: booth2,
    walkPts: [{ x: 0.3, y: STAND_EYE_Y, z: -1.7 }],
    seatEyePos: new THREE.Vector3(0.3, SIT_EYE_Y, -2.85),
    seatYaw: 0,
    seatPitch: -0.04
  });

  registerInteriorSpot({
    id: 'cafe_chair_1',
    kind: 'seat',
    label: 'Cafe Salon Table (West)',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: cafeChair1,
    walkPts: [{ x: -3.8, y: STAND_EYE_Y, z: 2.0 }],
    seatEyePos: new THREE.Vector3(-3.25, SIT_EYE_Y, 1.2),
    seatYaw: -Math.PI / 2,
    seatPitch: -0.05
  });

  registerInteriorSpot({
    id: 'cafe_chair_2',
    kind: 'seat',
    label: 'Cafe Salon Table (East)',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: cafeChair2,
    walkPts: [{ x: -0.4, y: STAND_EYE_Y, z: 2.0 }],
    seatEyePos: new THREE.Vector3(-1.15, SIT_EYE_Y, 1.2),
    seatYaw: Math.PI / 2,
    seatPitch: -0.05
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
      action: 'Sit & Start Focus',
      floor: 1,
      object: s.obj,
      walkPts: [{ x: 1.25, y: STAND_EYE_Y, z: s.z }],
      seatEyePos: new THREE.Vector3(2.02, SIT_EYE_Y + 0.14, s.z),
      seatYaw: -Math.PI / 2,
      seatPitch: -0.05
    });
  });

  registerInteriorSpot({
    id: 'cafe_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: STAND_EYE_Y, z: 3.7 }]
  });

  return {
    halfD: 5.0,
    spawnEyePos: new THREE.Vector3(0, STAND_EYE_Y, 3.15),
    spawnYaw: 0,
    spawnPitch: -0.04
  };
}

/* =========================================================
   Room Entry, Live Style Switcher & Exit Orchestration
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

function applyFPPToCamera() {
  const cam = interiorState.camera;
  if (!cam) return;
  cam.position.copy(interiorState.fpp.pos);
  cam.rotation.set(interiorState.fpp.pitch, interiorState.fpp.yaw, 0, 'YXZ');
  cam.updateMatrixWorld(true);
}

async function buildActiveRoomContent(roomId, roomGroup) {
  interiorState.interactables = [];
  interiorState.walkableFloors = [];

  if (roomId === 'cafe') {
    activeRoomMeta = await buildCozyCafeRoom(roomGroup);
  } else if (roomId === 'library') {
    activeRoomMeta = await buildGrandLibraryRoom(roomGroup);
  } else {
    activeRoomMeta = await buildMyHouseRoom(roomGroup);
  }

  computeVistaAnchorForRoom(roomId, interiorState.buildingTarget, activeRoomMeta?.halfD || 5.0);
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
    standUpFromFPPSeat();

    if (interiorState.roomGroup) disposeRoomGroup(interiorState.roomGroup);

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-my_house-${nextStyle}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    await buildActiveRoomContent('my_house', roomGroup);

    applyFPPToCamera();
    townContext.renderer.compile(interiorState.scene, interiorState.camera);
    renderTwoPassInteriorFrame();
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
    interiorState.pressedKeys.clear();

    await playIrisClose();

    // Hide the player avatar mesh while indoors in First-Person Perspective so the head never blocks the camera!
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && !interiorState.active) {
      interiorState.exteriorPlayerPos.copy(playerRoot.position);
      interiorState.exteriorPlayerRotY = playerRoot.rotation.y;
    }
    if (playerRoot) {
      playerRoot.visible = false;
    }

    prepareExteriorForLiveVista(buildingTarget);

    interiorState.active = true;
    interiorState.roomId = roomId;
    interiorState.buildingTarget = buildingTarget;
    interiorState.pathQueue = [];
    interiorState.pendingArrivalSpot = null;
    interiorState.seatedSpot = null;
    interiorState.currentFloor = 1;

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

    // Disable exterior OrbitControls & spawn First-Person Eye-Level Camera (y = 1.55)
    if (townContext.controls) townContext.controls.enabled = false;
    if (activeRoomMeta?.spawnEyePos) {
      interiorState.fpp.pos.copy(activeRoomMeta.spawnEyePos);
      interiorState.fpp.yaw = activeRoomMeta.spawnYaw ?? 0;
      interiorState.fpp.pitch = activeRoomMeta.spawnPitch ?? -0.04;
      interiorState.fpp.targetYaw = interiorState.fpp.yaw;
      interiorState.fpp.targetPitch = interiorState.fpp.pitch;
      interiorState.fpp.autoLookActive = false;
    }
    applyFPPToCamera();

    townContext.renderer.compile(interiorState.scene, interiorState.camera);
    renderTwoPassInteriorFrame();

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = false;
    if (interiorState.ui.roomBadge) {
      interiorState.ui.roomBadge.textContent = `${buildingTarget.icon} ${buildingTarget.label}`;
      interiorState.ui.roomBadge.hidden = false;
    }
    syncHouseStyleUI();

    return true;
  } catch (err) {
    console.error('[Interior] Safe recovery from interior entry error:', err);
    restoreExteriorAfterInterior();
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot) playerRoot.visible = true;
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
    interiorState.seatedSpot = null;
    interiorState.pressedKeys.clear();

    await playIrisClose();

    // Restore player avatar visibility & return right outside the building's front door
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && townContext.scene) {
      if (playerRoot.parent !== townContext.scene) townContext.scene.add(playerRoot);
      playerRoot.visible = true;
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

    restoreExteriorAfterInterior();
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

/* =========================================================
   First-Person Interaction: Hover, Click-to-Glide, Seats & Focus Card
   ========================================================= */

function ensureInteriorRings() {
  if (!interiorState.scene) return;
  if (!interiorState.hoverRing) {
    const geo = new THREE.RingGeometry(0.5, 0.68, 24);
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
  ring.position.set(x, y + 0.025, z);
  ring.scale.set(0.7, 1, 0.7);
  ring.material.opacity = 0.9;
  ring.visible = true;
  interiorState.floorClickAge = 0;
}

function setHoveredInteriorSpot(spot) {
  interiorState.hoveredSpot = spot || null;
  const domEl = townContext.renderer?.domElement;
  if (domEl && interiorState.active && !interiorState.pointerDragged) {
    domEl.style.cursor = spot ? 'pointer' : 'grab';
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
    const radius = Math.max(spot.size.x, spot.size.z) * 0.58 + 0.3;
    ring.scale.set(radius, 1, radius);
    ring.position.set(spot.center.x, spot.box.min.y + 0.035, spot.center.z);
    ring.visible = true;
  }

  if (tag && interiorState.camera) {
    if (interiorState.ui.hoverTitle) interiorState.ui.hoverTitle.textContent = `${spot.icon} ${spot.label}`;
    if (interiorState.ui.hoverSub) interiorState.ui.hoverSub.textContent = spot.action;
    tag.hidden = false;

    tmpVec.set(spot.center.x, spot.box.max.y + 0.38, spot.center.z).project(interiorState.camera);
    if (tmpVec.z > 1) {
      tag.style.opacity = '0';
    } else {
      const x = (tmpVec.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-tmpVec.y * 0.5 + 0.5) * window.innerHeight;
      tag.style.opacity = '1';
      tag.style.left = `${Math.min(window.innerWidth - 90, Math.max(90, x))}px`;
      tag.style.top = `${Math.min(window.innerHeight - 60, Math.max(66, y))}px`;
    }
  }
}

function standUpFromFPPSeat() {
  if (!interiorState.seatedSpot) return;
  const prev = interiorState.seatedSpot.spot;
  interiorState.seatedSpot = null;
  hideInteriorActionCard();

  const floorBase = (prev?.floor === 2) ? LIBRARY_MEZZ_Y : 0;
  if (prev?.walkPts?.length) {
    const exitPt = prev.walkPts[prev.walkPts.length - 1];
    interiorState.pathQueue = [new THREE.Vector3(exitPt.x, floorBase + STAND_EYE_Y, exitPt.z)];
    interiorState.pendingArrivalSpot = null;
  } else {
    interiorState.fpp.pos.y = floorBase + STAND_EYE_Y;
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

function glideToInteriorSpot(spot) {
  if (!spot) return;
  hideInteriorActionCard();

  if (interiorState.seatedSpot) {
    if (interiorState.seatedSpot.spot.id === spot.id) {
      showInteriorActionCard(spot);
      return;
    }
    interiorState.seatedSpot = null;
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
  if ((spot.kind === 'seat' || spot.kind === 'bed') && spot.seatEyePos) {
    waypoints.push(spot.seatEyePos.clone());
  }

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = spot;
  interiorState.fpp.autoLookActive = true;
}

function glideToFloorPoint(point, floorEntry) {
  if (!point || !floorEntry) return;
  hideInteriorActionCard();
  interiorState.seatedSpot = null;

  const bounds = floorEntry.floor === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
  const clampedX = THREE.MathUtils.clamp(point.x, bounds.minX, bounds.maxX);
  const clampedZ = THREE.MathUtils.clamp(point.z, bounds.minZ, bounds.maxZ);

  const waypoints = [];
  appendStairWaypointsIfNeeded(waypoints, floorEntry.floor);
  waypoints.push(new THREE.Vector3(clampedX, floorEntry.eyeY, clampedZ));

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = { kind: 'floor', floor: floorEntry.floor };
  interiorState.fpp.autoLookActive = false;
  pulseFloorClickRing(clampedX, floorEntry.eyeY - STAND_EYE_Y, clampedZ);
}

function onInteriorArriveAtSpot(spot) {
  if (!spot) return;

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
    interiorState.fpp.targetYaw = 0;
    interiorState.fpp.targetPitch = -0.05;
    interiorState.fpp.autoLookActive = true;
    return;
  }
  if (spot.kind === 'seat' || spot.kind === 'bed') {
    interiorState.currentFloor = spot.floor || 1;
    interiorState.seatedSpot = { kind: spot.kind, spot };
    if (spot.seatEyePos) interiorState.fpp.pos.copy(spot.seatEyePos);
    if (typeof spot.seatYaw === 'number') interiorState.fpp.targetYaw = spot.seatYaw;
    if (typeof spot.seatPitch === 'number') interiorState.fpp.targetPitch = spot.seatPitch;
    interiorState.fpp.autoLookActive = true;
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
    tmpBox.copy(s.box).expandByScalar(0.24);
    if (raycaster.ray.intersectBox(tmpBox, tmpVec2)) {
      const dSq = camPos.distanceToSquared(tmpVec2);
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
   Per-Frame First-Person Update (Head Look, WASD, Glide & Two-Pass Render)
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
  const fpp = interiorState.fpp;

  // 1. Animate floor click ring
  if (interiorState.floorClickRing?.visible) {
    interiorState.floorClickAge += dt;
    const t = Math.min(1, interiorState.floorClickAge / 0.55);
    const sc = 0.7 + t * 1.1;
    interiorState.floorClickRing.scale.set(sc, 1, sc);
    interiorState.floorClickRing.material.opacity = (1 - t) * 0.85;
    if (t >= 1) interiorState.floorClickRing.visible = false;
  }

  // 2. WASD / Arrow Keys First-Person Walking with Strict Room Wall Collision Bounds
  const keys = interiorState.pressedKeys;
  const fwdInput = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const sideInput = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);

  let isMoving = false;
  if ((fwdInput !== 0 || sideInput !== 0) && !document.body.classList.contains('focus-active')) {
    // Cancel active auto-glide or smoothly stand up from seat when walking manually
    if (interiorState.seatedSpot) {
      interiorState.seatedSpot = null;
      hideInteriorActionCard();
    }
    interiorState.pathQueue = [];
    interiorState.pendingArrivalSpot = null;
    fpp.autoLookActive = false;

    const fwdX = -Math.sin(fpp.yaw);
    const fwdZ = -Math.cos(fpp.yaw);
    const rightX = Math.cos(fpp.yaw);
    const rightZ = -Math.sin(fpp.yaw);

    let mvX = fwdX * fwdInput + rightX * sideInput;
    let mvZ = fwdZ * fwdInput + rightZ * sideInput;
    const mvLen = Math.hypot(mvX, mvZ) || 1;
    mvX /= mvLen;
    mvZ /= mvLen;

    const bounds = interiorState.currentFloor === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
    const floorEyeY = (interiorState.currentFloor === 2 ? LIBRARY_MEZZ_Y : 0) + STAND_EYE_Y;

    fpp.pos.x = THREE.MathUtils.clamp(fpp.pos.x + mvX * FPP_WASD_SPEED * dt, bounds.minX, bounds.maxX);
    fpp.pos.z = THREE.MathUtils.clamp(fpp.pos.z + mvZ * FPP_WASD_SPEED * dt, bounds.minZ, bounds.maxZ);
    fpp.pos.y = THREE.MathUtils.lerp(fpp.pos.y, floorEyeY, Math.min(1, dt * 10));
    isMoving = true;
  }

  // 3. Smooth Click-to-Glide Waypoint Navigation (Stairs, Seats, Desks, Bed, Floor Spots)
  if (interiorState.pathQueue.length > 0) {
    const wp = interiorState.pathQueue[0];
    const dx = wp.x - fpp.pos.x;
    const dy = wp.y - fpp.pos.y;
    const dz = wp.z - fpp.pos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist <= 0.14) {
      fpp.pos.copy(wp);
      interiorState.currentFloor = wp.y > (LIBRARY_MEZZ_Y + 0.5) ? 2 : 1;
      interiorState.pathQueue.shift();
      if (interiorState.pathQueue.length === 0) {
        const arrived = interiorState.pendingArrivalSpot;
        interiorState.pendingArrivalSpot = null;
        onInteriorArriveAtSpot(arrived);
      }
    } else {
      const step = Math.min(dist, FPP_GLIDE_SPEED * dt);
      fpp.pos.x += (dx / dist) * step;
      fpp.pos.y += (dy / dist) * step;
      fpp.pos.z += (dz / dist) * step;
      isMoving = true;
    }
  }

  // 4. Smooth Head-Look Damping (clamped +-65 deg pitch)
  fpp.targetPitch = THREE.MathUtils.clamp(fpp.targetPitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);
  const lookSmooth = fpp.autoLookActive ? Math.min(1, dt * 5.2) : Math.min(1, dt * 16);
  fpp.yaw += shortestAngleDelta(fpp.yaw, fpp.targetYaw) * lookSmooth;
  fpp.pitch = THREE.MathUtils.lerp(fpp.pitch, fpp.targetPitch, lookSmooth);
  if (fpp.autoLookActive && Math.abs(shortestAngleDelta(fpp.yaw, fpp.targetYaw)) < 0.01 && Math.abs(fpp.pitch - fpp.targetPitch) < 0.01) {
    fpp.autoLookActive = false;
  }

  // Subtle gentle first-person head bob while walking (zero bob when seated or standing still)
  let bobY = 0;
  if (isMoving && !interiorState.seatedSpot) {
    fpp.stepPhase += dt * 9.5;
    bobY = Math.sin(fpp.stepPhase) * 0.032;
  }

  interiorState.camera.position.set(fpp.pos.x, fpp.pos.y + bobY, fpp.pos.z);
  interiorState.camera.rotation.set(fpp.pitch, fpp.yaw, 0, 'YXZ');
  interiorState.camera.updateMatrixWorld(true);

  renderTwoPassInteriorFrame();
}

/* =========================================================
   UI, Mouse/Touch Drag-to-Look & WASD Event Binding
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
      showToast('💤 Resting peacefully in your cozy bed...');
      return;
    }
    startTimer();
  });

  interiorState.ui.actionStandBtn?.addEventListener('click', () => {
    standUpFromFPPSeat();
  });

  on('timer:start', () => {
    hideInteriorActionCard();
    setHoveredInteriorSpot(null);
    interiorState.pressedKeys.clear();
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

  // WASD / Arrow Keys for First-Person Room Walking
  window.addEventListener('keydown', (e) => {
    if (!interiorState.active || interiorState.transitioning) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      interiorState.pressedKeys.add(key);
    }
  });

  window.addEventListener('keyup', (e) => {
    interiorState.pressedKeys.delete(e.key.toLowerCase());
  });

  window.addEventListener('blur', () => {
    interiorState.pressedKeys.clear();
  });

  // First-Person Mouse/Touch Drag-to-Look & Click-to-Glide
  const domEl = townContext.renderer?.domElement;
  if (domEl) {
    domEl.addEventListener('pointerdown', (e) => {
      if (!interiorState.active || interiorState.transitioning) return;
      interiorState.activePointers.add(e.pointerId);
      if (interiorState.activePointers.size > 1) {
        interiorState.pointerWasMultiTouch = true;
        return;
      }
      if (e.button !== 0) return;

      interiorState.pointerWasMultiTouch = false;
      interiorState.pointerDragged = false;
      interiorState.pointerDownId = e.pointerId;
      interiorState.pointerDownPos = { x: e.clientX, y: e.clientY };
      interiorState.lastDragPos = { x: e.clientX, y: e.clientY };
      domEl.style.cursor = 'grabbing';
    });

    domEl.addEventListener('pointermove', (e) => {
      if (!interiorState.active || interiorState.transitioning) return;

      // Active Drag -> Smooth First-Person Head Look (works even during Focus Mode so you can admire the view!)
      if (interiorState.pointerDownId === e.pointerId && interiorState.lastDragPos && !interiorState.pointerWasMultiTouch) {
        const dx = e.clientX - interiorState.lastDragPos.x;
        const dy = e.clientY - interiorState.lastDragPos.y;
        interiorState.lastDragPos = { x: e.clientX, y: e.clientY };

        if (!interiorState.pointerDragged && interiorState.pointerDownPos) {
          const totalMoved = Math.hypot(e.clientX - interiorState.pointerDownPos.x, e.clientY - interiorState.pointerDownPos.y);
          if (totalMoved > DRAG_THRESHOLD_PX) {
            interiorState.pointerDragged = true;
            setHoveredInteriorSpot(null);
          }
        }

        if (interiorState.pointerDragged) {
          interiorState.fpp.autoLookActive = false;
          interiorState.fpp.targetYaw += dx * LOOK_SENSITIVITY_X;
          interiorState.fpp.targetPitch = THREE.MathUtils.clamp(
            interiorState.fpp.targetPitch + dy * LOOK_SENSITIVITY_Y,
            -MAX_PITCH_RAD,
            MAX_PITCH_RAD
          );
        }
        return;
      }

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

    const endPointer = (e, allowClick) => {
      interiorState.activePointers.delete(e.pointerId);
      if (!interiorState.active) return;
      if (interiorState.pointerDownId !== e.pointerId) return;

      const downPos = interiorState.pointerDownPos;
      const wasDragged = interiorState.pointerDragged;
      const wasMulti = interiorState.pointerWasMultiTouch;
      interiorState.pointerDownId = null;
      interiorState.pointerDownPos = null;
      interiorState.lastDragPos = null;
      interiorState.pointerDragged = false;
      domEl.style.cursor = interiorState.hoveredSpot ? 'pointer' : 'grab';

      if (!allowClick || interiorState.transitioning || wasMulti || wasDragged || !downPos) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > DRAG_THRESHOLD_PX) return;
      if (document.body.classList.contains('focus-active')) return;

      // 1. Clicked an interactive seat, study desk, bed, staircase, or exit doormat
      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot) {
        glideToInteriorSpot(spot);
        return;
      }

      // 2. Clicked any walkable floor tile
      const floorHit = raycastWalkableFloor(e.clientX, e.clientY);
      if (floorHit) {
        glideToFloorPoint(floorHit.point, floorHit.entry);
      }
    };

    domEl.addEventListener('pointerup', (e) => endPointer(e, true));
    domEl.addEventListener('pointercancel', (e) => endPointer(e, false));
  }

  window.SunrailInteriors = {
    interiorState,
    modelCache,
    enterInterior,
    exitInteriorToTown,
    cycleMyHouseStyle,
    isInteriorActive
  };

  console.info('[Sunrail Interiors] First-Person Perspective enclosed rooms & full My House ready.');
}
