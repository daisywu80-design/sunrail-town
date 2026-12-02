/**
 * Sunrail Town — Animal Crossing-Style Enterable Pocket-World Interiors
 * Chapter 2, Step 5B
 *
 * Rooms:
 *  1. Cozy Cafe (`cafe`): Panoramic windows + live scenic town/ocean vista,
 *     espresso counter, lounge chairs & Window Seats with Start Focus.
 *  2. Two-Story Grand Library (`library`): Ground floor check-in desk, bookcases &
 *     reading tables, grand staircase (`stairs.glb`) to Floor 2 mezzanine balcony,
 *     and 2nd-floor panoramic window study desks.
 *  3. My House — Harvest Moon: Grand Bazaar (`my_house`): Farmhouse living & hearth,
 *     cozy bedroom with double bed & plush bear, and a panoramic hillside Study Desk
 *     with Start Focus.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { townContext } from './town.js';
import { on, startTimer, selectPreset, state as gameState, getTimerSnapshot } from './state.js';

const ENTERABLE_INTERIOR_IDS = new Set(['cafe', 'library', 'my_house']);
const ROOM_WALK_SPEED = 5.4;
const DRAG_THRESHOLD_PX = 7;
const MODEL_LOAD_CONCURRENCY = 3;
const MODEL_LOAD_TIMEOUT_MS = 12000;
const MAX_INTERIOR_PIXEL_RATIO = 1.5;

// Strict on-demand in-memory GLB template cache (never fetches anything until player enters a room!)
const loggedMissingInteriorTex = new Set();
const interiorLoadingManager = new THREE.LoadingManager();
interiorLoadingManager.onError = (url) => {
  if (loggedMissingInteriorTex.has(url)) return;
  loggedMissingInteriorTex.add(url);
  console.warn(`[Sunrail Interiors] Missing resource (continuing safely): ${url}`);
};

const interiorLoader = new GLTFLoader(interiorLoadingManager);
interiorLoader.setMeshoptDecoder(MeshoptDecoder);
const modelCache = new Map(); // encodedUrl -> THREE.Group (parsed template scene)
const inflightLoads = new Map(); // encodedUrl -> Promise<THREE.Group>

const HERO_SHADOW_REGEX = /(bed|desk|table|bookcase|kitchenbar|kitchenstove|kitchencabinet|stairs|benchcushion|loungechair|chair)/i;
const FLOOR_SHADOW_REGEX = /(floor-wood|rugrounded|rugrectangle|rugdoormat)/i;

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const tmpVec = new THREE.Vector3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();

const interiorState = {
  active: false,
  transitioning: false,
  roomId: null, // 'cafe' | 'library' | 'my_house'
  buildingTarget: null, // Exterior building target object to return outside to
  exteriorPlayerPos: new THREE.Vector3(),
  exteriorPlayerRotY: 0,

  // Dedicated 3D Pocket-World Scene & Camera
  scene: null,
  camera: null,
  controls: null,
  roomGroup: null,
  animatedVistaItems: [],

  // Interior Navigation & Interactive Spots (Seats, Desks, Bed, Stairs, Exit Mat)
  interactables: [],
  hoveredSpot: null,
  hoverRing: null,
  pathQueue: [],
  activeActionSpot: null,
  seatedSpot: null, // { kind: 'seat' | 'bed', spot }
  currentFloor: 1,

  // Smooth camera preset lerp (yields immediately when user orbits/zooms)
  cameraLerp: null,
  userCameraOverride: false,

  // Pointer tracking
  activePointers: new Set(),
  pointerDownId: null,
  pointerDownPos: null,
  pointerWasMultiTouch: false,
  lastHoverCheckTs: 0,

  // UI elements
  ui: {}
};

export function isInteriorActive() {
  return interiorState.active || interiorState.transitioning;
}

export function isEnterableInteriorId(interiorId) {
  return ENTERABLE_INTERIOR_IDS.has(String(interiorId || ''));
}

/* =========================================================
   Safe EncodeURI, PBR Material Fixer & Lightweight GPU Memory Helpers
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

function clampInteriorPixelRatio() {
  if (!townContext.renderer) return;
  const safeDpr = Math.min(window.devicePixelRatio || 1, MAX_INTERIOR_PIXEL_RATIO);
  townContext.renderer.setPixelRatio(safeDpr);
}

function classifyShadowMode(rawPath, explicitMode = null) {
  if (explicitMode) return explicitMode;
  const p = safeDecodeURI(String(rawPath || '')).toLowerCase();
  if (FLOOR_SHADOW_REGEX.test(p)) return 'floor';
  if (HERO_SHADOW_REGEX.test(p)) return 'hero';
  return 'prop';
}

function applyShadowMode(root, shadowMode) {
  const cast = shadowMode === 'hero';
  const receive = shadowMode === 'hero' || shadowMode === 'floor';
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = cast;
    child.receiveShadow = receive;
  });
}

function fixInteriorMaterials(root) {
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = false;

    const hasVertColors = Boolean(child.geometry?.attributes?.color);
    const fixMat = (mat) => {
      if (!mat) return mat;
      if (hasVertColors && 'vertexColors' in mat) mat.vertexColors = true;
      if ('metalness' in mat) mat.metalness = 0.05;
      if ('roughness' in mat) mat.roughness = Math.max(0.65, mat.roughness ?? 0.82);
      if ('metalnessMap' in mat && mat.metalnessMap) mat.metalnessMap = null;
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.needsUpdate = true;
      }
      if (mat.emissiveMap) {
        mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        mat.emissiveMap.needsUpdate = true;
      }
      mat.needsUpdate = true;
      return mat;
    };

    if (Array.isArray(child.material)) child.material = child.material.map(fixMat);
    else if (child.material) child.material = fixMat(child.material);
  });
}

function createProceduralPropFallback(label = 'Prop') {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.85, 0.65, 0.85);
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8a47f, roughness: 0.85, metalness: 0.05 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.325;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  g.add(mesh);
  g.userData.fallbackLabel = label;
  return g;
}

/**
 * Safely disposes all room-local procedural geometries & materials when switching
 * or exiting rooms, while keeping shared cached GLB templates in `modelCache` intact.
 */
function disposeRoomGroup(group) {
  if (!group) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();

  group.traverse((node) => {
    if (!node.isMesh || !node.userData?.isRoomProcedural) return;
    if (node.geometry && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      node.geometry.dispose();
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      if (m && !disposedMats.has(m)) {
        disposedMats.add(m);
        m.dispose();
      }
    }
  });

  if (group.parent) {
    group.parent.remove(group);
  }
  group.clear();
  townContext.renderer?.renderLists?.dispose?.();
}

function markProceduralGroup(group) {
  group.traverse((node) => {
    if (node.isMesh) {
      node.userData.isRoomProcedural = true;
    }
  });
}

/* =========================================================
   Crash-Proof Sequential Batched GLB Loader (concurrency = 3)
   + In-Memory `modelCache`
   ========================================================= */

async function loadSingleGLB(url) {
  try {
    await MeshoptDecoder?.ready;
  } catch {
    // Continue even if ready promise is absent
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Timeout loading ${url}`));
    }, MODEL_LOAD_TIMEOUT_MS);

    try {
      interiorLoader.load(
        url,
        (gltf) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          const scene = gltf?.scene || gltf?.scenes?.[0];
          if (!scene) {
            reject(new Error(`Empty GLB scene: ${url}`));
            return;
          }
          fixInteriorMaterials(scene);
          resolve(scene);
        },
        undefined,
        (err) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(err || new Error(`Failed loading ${url}`));
        }
      );
    } catch (err) {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      }
    }
  });
}

async function ensureModelLoaded(rawPath, fallbackPaths = []) {
  const primaryUrl = normalizeAssetUrl(rawPath);
  if (modelCache.has(primaryUrl)) {
    return modelCache.get(primaryUrl);
  }
  if (inflightLoads.has(primaryUrl)) {
    return inflightLoads.get(primaryUrl);
  }

  const task = (async () => {
    const candidates = [rawPath, ...fallbackPaths].filter(Boolean);
    for (const cand of candidates) {
      const candUrl = normalizeAssetUrl(cand);
      if (modelCache.has(candUrl)) {
        const cached = modelCache.get(candUrl);
        modelCache.set(primaryUrl, cached);
        return cached;
      }
      try {
        const parsedScene = await loadSingleGLB(candUrl);
        modelCache.set(candUrl, parsedScene);
        modelCache.set(primaryUrl, parsedScene);
        return parsedScene;
      } catch (err) {
        console.warn(`[Sunrail Interiors] Could not load "${cand}" (${err?.message || err}); trying fallback.`);
      }
    }

    const fallback = createProceduralPropFallback(rawPath);
    modelCache.set(primaryUrl, fallback);
    return fallback;
  })();

  inflightLoads.set(primaryUrl, task);
  try {
    return await task;
  } finally {
    inflightLoads.delete(primaryUrl);
  }
}

/**
 * Deduplicates all unique .glb paths needed for a room and loads them in
 * small sequential batches (concurrency = 3) with per-model try/catch so
 * WebGL/browser memory never spikes and no single missing file can crash loading.
 */
async function preloadRoomModels(assetSpecs, concurrency = MODEL_LOAD_CONCURRENCY) {
  const uniqueSpecs = [];
  const seen = new Set();

  for (const spec of assetSpecs) {
    const rawPath = typeof spec === 'string' ? spec : spec.path;
    const fallbackPaths = typeof spec === 'string' ? [] : (spec.fallbackPaths || []);
    const url = normalizeAssetUrl(rawPath);
    if (seen.has(url) || modelCache.has(url)) continue;
    seen.add(url);
    uniqueSpecs.push({ rawPath, fallbackPaths });
  }

  if (uniqueSpecs.length === 0) return;

  for (let i = 0; i < uniqueSpecs.length; i += concurrency) {
    const batch = uniqueSpecs.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async ({ rawPath, fallbackPaths }) => {
        try {
          await ensureModelLoaded(rawPath, fallbackPaths);
        } catch (err) {
          console.warn(`[Sunrail Interiors] Safe skip for "${rawPath}":`, err?.message || err);
        }
      })
    );
  }
}

/**
 * Places a normalized, bottom-center grounded prop cloned from `modelCache`
 * with lightweight per-category shadow settings (hero / floor / prop).
 */
function placeProp(parent, rawPath, {
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  targetH = null,
  targetW = null,
  targetD = null,
  scale = 1,
  shadowMode = null
} = {}) {
  const url = normalizeAssetUrl(rawPath);
  const template = modelCache.get(url) || createProceduralPropFallback(rawPath);
  const instance = template.clone(true);
  applyShadowMode(instance, classifyShadowMode(rawPath, shadowMode));

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;

  instance.position.set(0, 0, 0);
  instance.rotation.set(0, 0, 0);
  instance.scale.set(1, 1, 1);
  holder.add(instance);
  holder.updateMatrixWorld(true);

  tmpBox.setFromObject(instance);
  if (!tmpBox.isEmpty()) {
    tmpBox.getSize(tmpSize);
    let mul = scale;
    if (targetH && tmpSize.y > 0.02) mul = (targetH / tmpSize.y) * scale;
    else if (targetW && tmpSize.x > 0.02) mul = (targetW / tmpSize.x) * scale;
    else if (targetD && tmpSize.z > 0.02) mul = (targetD / tmpSize.z) * scale;

    instance.scale.setScalar(mul);
    holder.updateMatrixWorld(true);
    tmpBox.setFromObject(instance);
    tmpBox.getCenter(tmpCenter);
    instance.position.x -= tmpCenter.x - x;
    instance.position.z -= tmpCenter.z - z;
    instance.position.y -= tmpBox.min.y - y;
  }

  parent.add(holder);
  return holder;
}

/* =========================================================
   Animal Crossing Circular Iris-Wipe Transition
   ========================================================= */

function ensureIrisOverlay() {
  if (interiorState.ui.iris) return interiorState.ui.iris;
  const el = document.createElement('div');
  el.id = 'ac-iris-wipe';
  el.className = 'ac-iris-wipe';
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  interiorState.ui.iris = el;
  return el;
}

function playIrisClose() {
  const el = ensureIrisOverlay();
  el.classList.remove('is-open');
  void el.offsetWidth;
  el.classList.add('is-closed');
  return new Promise((resolve) => window.setTimeout(resolve, 430));
}

function playIrisOpen() {
  const el = ensureIrisOverlay();
  el.classList.remove('is-closed');
  void el.offsetWidth;
  el.classList.add('is-open');
  return new Promise((resolve) => window.setTimeout(resolve, 430));
}

/* =========================================================
   Dedicated Interior Scene, Lighting & Scenic Exterior Vistas
   ========================================================= */

function ensureInteriorRendererScene() {
  if (interiorState.scene && interiorState.camera && interiorState.controls) return;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9ed9f5);
  scene.fog = new THREE.Fog(0xb9e6fa, 28, 76);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 140);
  camera.position.set(0, 7.2, 10.5);

  const controls = new OrbitControls(camera, townContext.renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minPolarAngle = 0.22;
  controls.minDistance = 3.2;
  controls.maxDistance = 17.5;
  controls.target.set(0, 1.4, -0.5);
  controls.enabled = false;

  controls.addEventListener('start', () => {
    interiorState.userCameraOverride = true;
    interiorState.cameraLerp = null;
  });

  clampInteriorPixelRatio();

  window.addEventListener('resize', () => {
    if (!interiorState.camera) return;
    interiorState.camera.aspect = window.innerWidth / window.innerHeight;
    interiorState.camera.updateProjectionMatrix();
    clampInteriorPixelRatio();
  });

  interiorState.scene = scene;
  interiorState.camera = camera;
  interiorState.controls = controls;
}

function addRoomLights(parent, { warmTint = 0xfff1d6, skyTint = 0xdbf1ff, sunIntensity = 1.45 } = {}) {
  const hemi = new THREE.HemisphereLight(skyTint, 0x9c7b5c, 1.15);
  const sun = new THREE.DirectionalLight(warmTint, sunIntensity);
  sun.position.set(6.5, 11.5, -8.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 36;
  const d = 11;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0008;

  const bounce = new THREE.PointLight(0xffcf87, 0.85, 18);
  bounce.position.set(0, 3.6, 1.5);
  parent.add(hemi, sun, bounce);
}

/**
 * Builds a lush 3D Miyazaki scenic vista outside the panoramic windows (z < -6)
 * so looking through the Cafe, Library, or My House windows frames an unforgettable view!
 */
function buildPanoramicExteriorVista(parent, mode = 'town_ocean') {
  const vista = new THREE.Group();
  vista.name = 'panoramic-exterior-vista';
  interiorState.animatedVistaItems = [];

  const isSunset = mode === 'sunset_farm';
  if (interiorState.scene) {
    interiorState.scene.background = new THREE.Color(isSunset ? 0xf6c58f : 0x8fd5f6);
    interiorState.scene.fog = new THREE.Fog(isSunset ? 0xf8d7ad : 0xb8e6fa, 26, 72);
  }

  // Sparkling ocean / valley sky plane
  const seaMat = new THREE.MeshStandardMaterial({
    color: isSunset ? 0x46b8d4 : 0x38c4e0,
    roughness: 0.25,
    metalness: 0.05,
    flatShading: true
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(110, 56), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, -1.6, -34);
  vista.add(sea);

  // Shimmering sunlight glints on the water outside the window
  const glintGeo = new THREE.PlaneGeometry(1.4, 0.22);
  glintGeo.rotateX(-Math.PI / 2);
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
  for (let i = 0; i < 18; i++) {
    const g = new THREE.Mesh(glintGeo, glintMat);
    const gx = -16 + (i % 6) * 6.2 + (i % 2) * 1.5;
    const gz = -16 - Math.floor(i / 6) * 7.5;
    g.position.set(gx, -1.52, gz);
    vista.add(g);
    interiorState.animatedVistaItems.push({ mesh: g, kind: 'glint', baseX: gx, phase: i * 0.8 });
  }

  // Rolling emerald hills & cherry blossom / pine trees outside the glass
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x7ec452, roughness: 0.85, metalness: 0.05, flatShading: true });
  const farHillMat = new THREE.MeshStandardMaterial({ color: 0x62a868, roughness: 0.88, metalness: 0.05, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5338, roughness: 0.9, flatShading: true });
  const sakuraMat = new THREE.MeshStandardMaterial({ color: 0xffa7c4, roughness: 0.78, flatShading: true });
  const greenLeafMat = new THREE.MeshStandardMaterial({ color: 0x5eb349, roughness: 0.82, flatShading: true });

  const hills = [
    [-11, -1.2, -16, 7.5, 4.4, hillMat],
    [10.5, -1.2, -15, 7.0, 4.0, hillMat],
    [-18, -1.5, -28, 12.0, 7.8, farHillMat],
    [17, -1.5, -29, 13.0, 8.4, farHillMat],
    [0, -1.5, -36, 15.0, 9.2, farHillMat]
  ];
  hills.forEach(([hx, hy, hz, hr, hh, mat]) => {
    const mound = new THREE.Mesh(new THREE.ConeGeometry(hr, hh, 8), mat);
    mound.position.set(hx, hy + hh * 0.42, hz);
    vista.add(mound);
  });

  // Town roofs, fountain silhouette & cherry blossom trees visible right outside the window
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd96846, roughness: 0.8, flatShading: true });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf7ecd8, roughness: 0.85, flatShading: true });
  const cottages = [
    [-5.2, -1.1, -13.5, 2.4, 2.0],
    [4.6, -1.1, -14.2, 2.6, 2.2],
    [0.2, -1.1, -17.5, 2.2, 3.6] // Clocktower / bell tower silhouette
  ];
  cottages.forEach(([cx, cy, cz, cw, ch]) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cw * 0.85), wallMat);
    body.position.set(cx, cy + ch * 0.5, cz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(cw * 0.82, 1.4, 4), roofMat);
    roof.position.set(cx, cy + ch + 0.65, cz);
    roof.rotation.y = Math.PI / 4;
    vista.add(body, roof);
  });

  // Sakura & lush trees framing the panorama
  const trees = [
    [-7.8, -0.6, -11.5, true],
    [7.4, -0.6, -11.8, true],
    [-2.4, -0.9, -12.8, false],
    [2.8, -0.9, -12.4, isSunset],
    [-9.5, -0.2, -15.5, isSunset],
    [9.2, -0.2, -15.2, true]
  ];
  trees.forEach(([tx, ty, tz, isSakura]) => {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.5, 6), trunkMat);
    trunk.position.set(tx, ty + 0.75, tz);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 1), isSakura ? sakuraMat : greenLeafMat);
    crown.position.set(tx, ty + 2.1, tz);
    vista.add(trunk, crown);
  });

  // Drifting fluffy Miyazaki clouds across the window horizon
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.95, flatShading: true });
  const cloudGeo = new THREE.IcosahedronGeometry(1.0, 1);
  for (let c = 0; c < 6; c++) {
    const cloud = new THREE.Mesh(cloudGeo, cloudMat);
    const cx = -22 + c * 9;
    const cy = 6.2 + (c % 3) * 1.4;
    const cz = -26 - (c % 2) * 8;
    cloud.position.set(cx, cy, cz);
    cloud.scale.set(3.4 + (c % 2), 1.1, 1.6);
    vista.add(cloud);
    interiorState.animatedVistaItems.push({ mesh: cloud, kind: 'cloud', speed: 0.45 + (c % 3) * 0.14 });
  }

  markProceduralGroup(vista);
  parent.add(vista);
}

/**
 * Builds the room shell: warm wood floor (tiled `floor-wood.glb` or crisp plank fallback),
 * cozy cream walls, and a wide panoramic window wall along the back (-Z) overlooking the vista.
 */
async function buildRoomShell(parent, {
  width = 11.0,
  depth = 9.0,
  wallH = 3.8,
  wallColor = 0xf8eedb,
  trimColor = 0x8c5e3c,
  hasSecondFloor = false
} = {}) {
  const shell = new THREE.Group();
  shell.name = 'interior-room-shell';

  const woodFloorMat = new THREE.MeshStandardMaterial({ color: 0xc89564, roughness: 0.82, metalness: 0.05 });
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.88, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.8, metalness: 0.05 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdff6ff,
    roughness: 0.1,
    metalness: 0.05,
    transparent: true,
    opacity: 0.24
  });

  // Solid base floor slab
  const baseSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.3, depth + 0.4), trimMat);
  baseSlab.position.set(0, -0.15, 0);
  baseSlab.receiveShadow = true;
  shell.add(baseSlab);

  // Tile cached `floor-wood.glb` across the floor (receiveShadow only, zero castShadow overhead)
  const tileStep = 2.4;
  const cols = Math.ceil(width / tileStep);
  const rows = Math.ceil(depth / tileStep);
  const tileW = width / cols;
  const tileD = depth / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fx = -width * 0.5 + (c + 0.5) * tileW;
      const fz = -depth * 0.5 + (r + 0.5) * tileD;
      placeProp(shell, './assets/interior/floor-wood.glb', {
        x: fx,
        y: 0,
        z: fz,
        targetW: tileW + 0.03,
        shadowMode: 'floor'
      });
    }
  }

  // Left (-X) and Right (+X) cutaway diorama walls (lower height on front +Z side so camera always sees in cleanly)
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, depth), wallMat);
  leftWall.position.set(-width * 0.5 - 0.14, wallH * 0.5, 0);
  leftWall.receiveShadow = true;

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, depth), wallMat);
  rightWall.position.set(width * 0.5 + 0.14, wallH * 0.5, 0);
  rightWall.receiveShadow = true;
  shell.add(leftWall, rightWall);

  // Baseboard trim along walls
  const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, depth + 0.2), trimMat);
  leftTrim.position.set(-width * 0.5 - 0.12, 0.11, 0);
  const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, depth + 0.2), trimMat);
  rightTrim.position.set(width * 0.5 + 0.12, 0.11, 0);
  shell.add(leftTrim, rightTrim);

  // Back (-Z) Panoramic Window Wall: low wainscot sill + wide crystal-clear panoramic window panes + top header
  const backZ = -depth * 0.5 - 0.12;
  const sillH = 0.85;
  const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.56, sillH, 0.32), trimMat);
  sill.position.set(0, sillH * 0.5, backZ);
  sill.receiveShadow = true;

  const winH = wallH - sillH - 0.35;
  const glassPane = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, winH, 0.06), glassMat);
  glassPane.position.set(0, sillH + winH * 0.5, backZ);

  const topHeader = new THREE.Mesh(new THREE.BoxGeometry(width + 0.56, 0.35, 0.32), trimMat);
  topHeader.position.set(0, wallH - 0.175, backZ);
  shell.add(sill, glassPane, topHeader);

  // Mullion pillars framing the panoramic windows
  const numPanes = 3;
  for (let i = 0; i <= numPanes; i++) {
    const mx = -width * 0.5 + (i / numPanes) * width;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, winH, 0.28), trimMat);
    post.position.set(mx, sillH + winH * 0.5, backZ);
    shell.add(post);
  }

  // Place cached `wallWindowSlide.glb` frames along the panoramic back window (no shadow overhead)
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: -width * 0.32, y: 0, z: backZ + 0.14, targetH: Math.min(3.3, wallH * 0.86), shadowMode: 'prop' });
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: 0, y: 0, z: backZ + 0.14, targetH: Math.min(3.3, wallH * 0.86), shadowMode: 'prop' });
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: width * 0.32, y: 0, z: backZ + 0.14, targetH: Math.min(3.3, wallH * 0.86), shadowMode: 'prop' });

  // Subtle front doorway threshold strip at +Z
  const frontThreshold = new THREE.Mesh(new THREE.BoxGeometry(width + 0.56, 0.16, 0.26), trimMat);
  frontThreshold.position.set(0, 0.08, depth * 0.5 + 0.12);
  shell.add(frontThreshold);

  if (hasSecondFloor) {
    // Second-floor mezzanine balcony deck (covers back half z: -depth/2 .. -0.3 at Y = 3.2)
    const mezzY = 3.2;
    const mezzDepth = depth * 0.48;
    const mezzZ = -depth * 0.5 + mezzDepth * 0.5;
    const mezzDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, mezzDepth), woodFloorMat);
    mezzDeck.position.set(0, mezzY - 0.12, mezzZ);
    mezzDeck.castShadow = false;
    mezzDeck.receiveShadow = true;

    // Balcony railing overlooking Floor 1 (with gap on left side for the grand staircase landing!)
    const railZ = mezzZ + mezzDepth * 0.5 - 0.08;
    const railSpan = width - 2.6;
    const railX = 1.25;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.1, 0.12), trimMat);
    topRail.position.set(railX, mezzY + 0.88, railZ);
    shell.add(mezzDeck, topRail);

    const postCount = 9;
    for (let p = 0; p <= postCount; p++) {
      const px = railX - railSpan * 0.5 + (p / postCount) * railSpan;
      const baluster = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.88, 0.09), trimMat);
      baluster.position.set(px, mezzY + 0.44, railZ);
      shell.add(baluster);
    }
  }

  // Mark only direct procedural shell meshes (not cloned GLB prop holders) for clean disposal
  shell.children.forEach((child) => {
    if (child.isMesh) child.userData.isRoomProcedural = true;
  });
  parent.add(shell);
  return shell;
}

/* =========================================================
   Interactive Interior Spots Registration (Seats, Desks, Bed, Stairs, Exit)
   ========================================================= */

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
   Room 1: Cozy Cafe Interior (`cafe`)
   ========================================================= */

async function buildCozyCafeRoom(parent) {
  addRoomLights(parent, { warmTint: 0xffe8c2, skyTint: 0xd9f2ff, sunIntensity: 1.5 });
  buildPanoramicExteriorVista(parent, 'town_ocean');
  await preloadRoomModels([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/shop interior/floor-wood.glb'] },
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/kitchenBar.glb',
    './assets/interior/kitchenCoffeeMachine.glb',
    './assets/shop interior/cash-register.glb',
    './assets/shop interior/display-bread.glb',
    './assets/interior/stoolBar.glb',
    './assets/interior/lampSquareCeiling.glb',
    './assets/interior/pottedPlant.glb',
    './assets/interior/plantSmall1.glb',
    './assets/interior/benchCushion.glb',
    './assets/interior/tableRound.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/loungeChair.glb',
    './assets/interior/rugDoormat.glb'
  ]);

  await buildRoomShell(parent, { width: 11.4, depth: 8.8, wallH: 3.7, wallColor: 0xfaf0de, trimColor: 0x8a5836 });

  // Espresso & Counter Bar on the right side (self-contained .glb models only)
  placeProp(parent, './assets/interior/kitchenBar.glb', { x: 3.4, y: 0, z: -1.6, rotY: -Math.PI / 2, targetH: 1.15, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/kitchenBar.glb', { x: 3.4, y: 0, z: 0.6, rotY: -Math.PI / 2, targetH: 1.15, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/kitchenCoffeeMachine.glb', { x: 3.45, y: 1.12, z: -1.75, rotY: -Math.PI / 2, targetH: 0.62, shadowMode: 'prop' });
  placeProp(parent, './assets/shop interior/cash-register.glb', { x: 3.42, y: 1.12, z: 0.65, rotY: -Math.PI / 2, targetH: 0.48, shadowMode: 'prop' });
  placeProp(parent, './assets/shop interior/display-bread.glb', { x: 3.42, y: 1.12, z: -0.5, rotY: -Math.PI / 2, targetH: 0.56, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/stoolBar.glb', { x: 2.15, y: 0, z: -1.4, targetH: 0.72, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/stoolBar.glb', { x: 2.15, y: 0, z: 0.4, targetH: 0.72, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/lampSquareCeiling.glb', { x: -2.2, y: 3.1, z: -1.2, targetH: 0.55, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/lampSquareCeiling.glb', { x: 2.4, y: 3.1, z: -0.6, targetH: 0.55, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/pottedPlant.glb', { x: -4.9, y: 0, z: -3.5, targetH: 1.45, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/plantSmall1.glb', { x: 4.8, y: 0, z: -3.5, targetH: 1.35, shadowMode: 'prop' });

  // Panoramic Window Seats (facing the magnificent town & ocean vista outside!)
  const winBench1 = placeProp(parent, './assets/interior/benchCushion.glb', { x: -2.7, y: 0, z: -2.75, rotY: Math.PI, targetW: 1.75, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/tableRound.glb', { x: -2.7, y: 0, z: -3.65, targetH: 0.74, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -2.7, y: 0.73, z: -3.65, targetH: 0.42, shadowMode: 'prop' });
  const winBench2 = placeProp(parent, './assets/interior/benchCushion.glb', { x: 0.4, y: 0, z: -2.75, rotY: Math.PI, targetW: 1.75, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/tableRound.glb', { x: 0.4, y: 0, z: -3.65, targetH: 0.74, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: 0.4, y: 0.73, z: -3.65, targetH: 0.42, shadowMode: 'prop' });

  registerInteriorSpot({
    id: 'cafe_window_seat_1',
    kind: 'seat',
    isWindowSeat: true,
    label: 'West Window Seat',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: winBench1,
    rotY: Math.PI,
    walkPts: [{ x: -2.7, y: 0, z: -1.85 }],
    seatPos: new THREE.Vector3(-2.7, 0.44, -2.78),
    seatRotY: Math.PI, // Faces -Z directly out the panoramic window!
    camPreset: {
      pos: new THREE.Vector3(-1.35, 2.05, -0.55),
      target: new THREE.Vector3(-2.5, 1.35, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'cafe_window_seat_2',
    kind: 'seat',
    isWindowSeat: true,
    label: 'Harbor Window Seat',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: winBench2,
    rotY: Math.PI,
    walkPts: [{ x: 0.4, y: 0, z: -1.85 }],
    seatPos: new THREE.Vector3(0.4, 0.44, -2.78),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(1.75, 2.05, -0.55),
      target: new THREE.Vector3(0.5, 1.35, -8.5)
    }
  });

  // Cozy Lounge Chairs in the cafe salon
  const lounge1 = placeProp(parent, './assets/interior/loungeChair.glb', { x: -3.6, y: 0, z: 1.2, rotY: 0.55, targetH: 0.92, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/tableRound.glb', { x: -2.4, y: 0, z: 1.5, targetH: 0.68, shadowMode: 'hero' });
  const lounge2 = placeProp(parent, './assets/interior/loungeChair.glb', { x: -1.2, y: 0, z: 1.2, rotY: -0.55, targetH: 0.92, shadowMode: 'hero' });

  registerInteriorSpot({
    id: 'cafe_lounge_1',
    kind: 'seat',
    label: 'Cozy Lounge Chair',
    icon: '☕',
    action: 'Start Focus',
    floor: 1,
    object: lounge1,
    rotY: 0.55,
    walkPts: [{ x: -2.8, y: 0, z: 2.2 }],
    seatPos: new THREE.Vector3(-3.55, 0.42, 1.25),
    seatRotY: 0.55,
    camPreset: {
      pos: new THREE.Vector3(-1.2, 2.5, 4.4),
      target: new THREE.Vector3(-3.3, 1.1, 1.0)
    }
  });

  registerInteriorSpot({
    id: 'cafe_lounge_2',
    kind: 'seat',
    label: 'Espresso Lounge Chair',
    icon: '☕',
    action: 'Start Focus',
    floor: 1,
    object: lounge2,
    rotY: -0.55,
    walkPts: [{ x: -1.6, y: 0, z: 2.2 }],
    seatPos: new THREE.Vector3(-1.25, 0.42, 1.25),
    seatRotY: -0.55,
    camPreset: {
      pos: new THREE.Vector3(-3.4, 2.5, 4.4),
      target: new THREE.Vector3(-1.4, 1.1, 1.0)
    }
  });

  // Exit Doormat at front (+Z)
  const exitMat = placeProp(parent, './assets/interior/rugDoormat.glb', {
    x: 0,
    y: 0.01,
    z: 3.65,
    targetW: 2.1,
    shadowMode: 'floor'
  });
  registerInteriorSpot({
    id: 'cafe_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.3 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 2.8),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 6.8, 9.8),
      target: new THREE.Vector3(0, 1.2, -0.8)
    }
  };
}

/* =========================================================
   Room 2: Two-Story Grand Library Interior (`library`)
   ========================================================= */

async function buildGrandLibraryRoom(parent) {
  addRoomLights(parent, { warmTint: 0xfff0d0, skyTint: 0xd8f0ff, sunIntensity: 1.5 });
  buildPanoramicExteriorVista(parent, 'town_ocean');
  await preloadRoomModels([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/shop interior/floor-wood.glb'] },
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/stairs.glb',
    './assets/interior/desk.glb',
    './assets/interior/books.glb',
    './assets/interior/bookcaseClosedWide.glb',
    './assets/interior/bookcaseOpen.glb',
    './assets/interior/lampRoundFloor.glb',
    './assets/interior/chairCushion.glb',
    './assets/interior/tableCross.glb',
    './assets/interior/bookcaseClosed.glb',
    './assets/interior/bookcaseOpenLow.glb',
    './assets/interior/deskCorner.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/lampSquareTable.glb',
    './assets/interior/chairModernCushion.glb',
    './assets/interior/rugDoormat.glb'
  ]);

  await buildRoomShell(parent, {
    width: 12.2,
    depth: 9.6,
    wallH: 6.4,
    wallColor: 0xf5ebd6,
    trimColor: 0x70492e,
    hasSecondFloor: true
  });

  // Grand Staircase ascending on the left side from Floor 1 (z = 2.6, y = 0) to Floor 2 (z = -0.6, y = 3.2)
  const grandStairs = placeProp(parent, './assets/interior/stairs.glb', {
    x: -4.4,
    y: 0,
    z: 1.0,
    rotY: Math.PI,
    targetH: 3.2,
    shadowMode: 'hero'
  });

  registerInteriorSpot({
    id: 'library_stairs',
    kind: 'stairs',
    label: 'Grand Mezzanine Stairs',
    icon: '🪜',
    action: 'Go Upstairs / Downstairs',
    floor: 1,
    object: grandStairs,
    walkPts: [{ x: -4.4, y: 0, z: 2.8 }]
  });

  // Floor 1: Check-in Desk + Tall Bookcases + Quiet Reading Table
  placeProp(parent, './assets/interior/desk.glb', { x: 3.6, y: 0, z: 2.1, rotY: -0.35, targetH: 0.85, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/books.glb', { x: 3.5, y: 0.84, z: 2.0, targetH: 0.34, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/bookcaseClosedWide.glb', { x: -5.3, y: 0, z: -2.4, rotY: Math.PI / 2, targetH: 2.5, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/bookcaseOpen.glb', { x: 5.3, y: 0, z: -2.2, rotY: -Math.PI / 2, targetH: 2.5, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/bookcaseClosedWide.glb', { x: 5.3, y: 0, z: 0.2, rotY: -Math.PI / 2, targetH: 2.5, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampRoundFloor.glb', { x: 4.8, y: 0, z: 3.4, targetH: 1.85, shadowMode: 'prop' });
  const chairF1A = placeProp(parent, './assets/interior/chairCushion.glb', { x: -0.6, y: 0, z: 1.5, rotY: Math.PI / 2, targetH: 0.92, shadowMode: 'hero' });
  const chairF1B = placeProp(parent, './assets/interior/chairCushion.glb', { x: 1.6, y: 0, z: 1.5, rotY: -Math.PI / 2, targetH: 0.92, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/tableCross.glb', { x: 0.5, y: 0, z: 1.5, targetH: 0.78, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/books.glb', { x: 0.5, y: 0.77, z: 1.5, targetH: 0.3, shadowMode: 'prop' });

  registerInteriorSpot({
    id: 'library_f1_seat_1',
    kind: 'seat',
    label: 'Floor 1 Reading Table (West)',
    icon: '📖',
    action: 'Start Focus',
    floor: 1,
    object: chairF1A,
    rotY: Math.PI / 2,
    walkPts: [{ x: -1.35, y: 0, z: 1.5 }],
    seatPos: new THREE.Vector3(-0.55, 0.42, 1.5),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(2.2, 2.5, 4.4),
      target: new THREE.Vector3(-0.2, 1.1, 1.4)
    }
  });

  registerInteriorSpot({
    id: 'library_f1_seat_2',
    kind: 'seat',
    label: 'Floor 1 Reading Table (East)',
    icon: '📖',
    action: 'Start Focus',
    floor: 1,
    object: chairF1B,
    rotY: -Math.PI / 2,
    walkPts: [{ x: 2.35, y: 0, z: 1.5 }],
    seatPos: new THREE.Vector3(1.55, 0.42, 1.5),
    seatRotY: -Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(-1.2, 2.5, 4.4),
      target: new THREE.Vector3(1.1, 1.1, 1.4)
    }
  });

  // Floor 2 Mezzanine (Y = 3.2): Bookshelves, Cozy Armchair & 2nd-Floor Panoramic Window Study Desks!
  const mezzY = 3.2;
  placeProp(parent, './assets/interior/bookcaseClosed.glb', { x: 5.3, y: mezzY, z: -2.4, rotY: -Math.PI / 2, targetH: 2.2, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/bookcaseOpenLow.glb', { x: 3.4, y: mezzY, z: -1.1, rotY: Math.PI, targetH: 1.15, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/deskCorner.glb', { x: -1.6, y: mezzY, z: -3.7, rotY: 0, targetH: 0.82, shadowMode: 'hero' });
  const chairF2A = placeProp(parent, './assets/interior/chairDesk.glb', { x: -1.6, y: mezzY, z: -2.85, rotY: Math.PI, targetH: 0.92, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampSquareTable.glb', { x: -2.15, y: mezzY + 0.8, z: -3.85, targetH: 0.44, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/deskCorner.glb', { x: 2.1, y: mezzY, z: -3.7, rotY: 0, targetH: 0.82, shadowMode: 'hero' });
  const chairF2B = placeProp(parent, './assets/interior/chairDesk.glb', { x: 2.1, y: mezzY, z: -2.85, rotY: Math.PI, targetH: 0.92, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampSquareTable.glb', { x: 1.55, y: mezzY + 0.8, z: -3.85, targetH: 0.44, shadowMode: 'prop' });
  const armchairF2 = placeProp(parent, './assets/interior/chairModernCushion.glb', { x: 4.3, y: mezzY, z: -2.6, rotY: -0.8, targetH: 0.92, shadowMode: 'hero' });

  registerInteriorSpot({
    id: 'library_f2_desk_1',
    kind: 'seat',
    isWindowSeat: true,
    label: '2F Panoramic Study Desk (West)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: chairF2A,
    rotY: Math.PI,
    walkPts: [{ x: -1.6, y: mezzY, z: -2.0 }],
    seatPos: new THREE.Vector3(-1.6, mezzY + 0.44, -2.9),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(-0.35, mezzY + 1.95, -0.85),
      target: new THREE.Vector3(-1.5, mezzY + 1.25, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'library_f2_desk_2',
    kind: 'seat',
    isWindowSeat: true,
    label: '2F Panoramic Study Desk (East)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: chairF2B,
    rotY: Math.PI,
    walkPts: [{ x: 2.1, y: mezzY, z: -2.0 }],
    seatPos: new THREE.Vector3(2.1, mezzY + 0.44, -2.9),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(3.35, mezzY + 1.95, -0.85),
      target: new THREE.Vector3(2.2, mezzY + 1.25, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'library_f2_armchair',
    kind: 'seat',
    label: '2F Balcony Reading Armchair',
    icon: '📚',
    action: 'Start Focus',
    floor: 2,
    object: armchairF2,
    rotY: -0.8,
    walkPts: [{ x: 3.4, y: mezzY, z: -2.2 }],
    seatPos: new THREE.Vector3(4.25, mezzY + 0.42, -2.55),
    seatRotY: -0.8,
    camPreset: {
      pos: new THREE.Vector3(1.6, mezzY + 2.3, -0.2),
      target: new THREE.Vector3(4.1, mezzY + 1.1, -2.6)
    }
  });

  // Exit Doormat on Floor 1 (+Z)
  const exitMat = placeProp(parent, './assets/interior/rugDoormat.glb', {
    x: 0,
    y: 0.01,
    z: 4.05,
    targetW: 2.2,
    shadowMode: 'floor'
  });
  registerInteriorSpot({
    id: 'library_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.6 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 3.1),
    spawnRotY: Math.PI,
    stairClimbPts: [
      new THREE.Vector3(-4.4, 0, 2.6),
      new THREE.Vector3(-4.4, 1.6, 1.0),
      new THREE.Vector3(-4.4, 3.2, -0.8)
    ],
    defaultCam: {
      pos: new THREE.Vector3(0, 8.2, 11.4),
      target: new THREE.Vector3(0, 2.1, -0.8)
    }
  };
}

/* =========================================================
   Room 3: My House — Harvest Moon: Grand Bazaar Style (`my_house`)
   ========================================================= */

async function buildMyHouseRoom(parent) {
  addRoomLights(parent, { warmTint: 0xffdfb0, skyTint: 0xffe8cc, sunIntensity: 1.55 });
  buildPanoramicExteriorVista(parent, 'sunset_farm');
  await preloadRoomModels([
    { path: './assets/interior/floor-wood.glb', fallbackPaths: ['./assets/shop interior/floor-wood.glb'] },
    './assets/interior/wallWindowSlide.glb',
    './assets/interior/rugRounded.glb',
    './assets/interior/kitchenStove.glb',
    './assets/interior/kitchenCabinet.glb',
    { path: './assets/interior/cardboardBoxClosed.glb', fallbackPaths: ['./assets/interior/sideTableDrawers.glb'] },
    './assets/interior/table.glb',
    './assets/interior/chair.glb',
    './assets/interior/radio.glb',
    './assets/interior/plantSmall1.glb',
    './assets/interior/pottedPlant.glb',
    './assets/interior/bedDouble.glb',
    './assets/interior/rugRectangle.glb',
    './assets/interior/sideTableDrawers.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/bear.glb',
    './assets/interior/bookcaseOpenLow.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/desk.glb',
    './assets/interior/laptop.glb',
    './assets/interior/books.glb',
    './assets/interior/rugDoormat.glb'
  ]);

  await buildRoomShell(parent, { width: 11.6, depth: 9.0, wallH: 3.8, wallColor: 0xfbf0dc, trimColor: 0x855331 });

  // Farmhouse Kitchen & Dining Hearth (self-contained .glb models only)
  placeProp(parent, './assets/interior/rugRounded.glb', { x: 2.4, y: 0.01, z: 1.2, targetW: 3.6, shadowMode: 'floor' });
  placeProp(parent, './assets/interior/kitchenStove.glb', { x: 4.8, y: 0, z: -2.6, rotY: -Math.PI / 2, targetH: 1.25, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/kitchenCabinet.glb', { x: 4.8, y: 0, z: -1.1, rotY: -Math.PI / 2, targetH: 1.2, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/cardboardBoxClosed.glb', { x: 4.7, y: 0, z: 2.7, rotY: -Math.PI / 2, targetH: 0.72, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/table.glb', { x: 2.3, y: 0, z: 1.1, targetH: 0.78, shadowMode: 'hero' });
  const diningChair1 = placeProp(parent, './assets/interior/chair.glb', { x: 1.3, y: 0, z: 1.1, rotY: Math.PI / 2, targetH: 0.9, shadowMode: 'hero' });
  const diningChair2 = placeProp(parent, './assets/interior/chair.glb', { x: 3.3, y: 0, z: 1.1, rotY: -Math.PI / 2, targetH: 0.9, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/radio.glb', { x: 2.3, y: 0.77, z: 1.1, rotY: -0.3, targetH: 0.34, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/plantSmall1.glb', { x: 5.0, y: 0, z: -3.7, targetH: 0.95, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/pottedPlant.glb', { x: -5.1, y: 0, z: 3.4, targetH: 1.35, shadowMode: 'prop' });

  // Cozy Harvest Moon Bedroom Loft Area (Left-Front)
  const doubleBed = placeProp(parent, './assets/interior/bedDouble.glb', { x: -3.7, y: 0, z: 1.2, rotY: Math.PI / 2, targetW: 2.4, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/rugRectangle.glb', { x: -3.4, y: 0.01, z: 1.2, targetW: 3.4, shadowMode: 'floor' });
  placeProp(parent, './assets/interior/sideTableDrawers.glb', { x: -4.8, y: 0, z: -0.4, rotY: Math.PI / 2, targetH: 0.68, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -4.8, y: 0.67, z: -0.4, targetH: 0.42, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/bear.glb', { x: -4.1, y: 0.62, z: 0.75, rotY: 1.2, targetH: 0.45, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/bookcaseOpenLow.glb', { x: -5.1, y: 0, z: -1.7, rotY: Math.PI / 2, targetH: 1.15, shadowMode: 'hero' });

  // Panoramic Hillside Study Nook (Right against the back panoramic window!)
  const studyChair = placeProp(parent, './assets/interior/chairDesk.glb', { x: -1.1, y: 0, z: -2.65, rotY: Math.PI, targetH: 0.94, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/desk.glb', { x: -1.1, y: 0, z: -3.55, rotY: 0, targetH: 0.82, shadowMode: 'hero' });
  placeProp(parent, './assets/interior/laptop.glb', { x: -1.2, y: 0.81, z: -3.55, rotY: 0.1, targetH: 0.34, shadowMode: 'prop' });
  placeProp(parent, './assets/interior/books.glb', { x: -0.45, y: 0.81, z: -3.5, targetH: 0.3, shadowMode: 'prop' });

  // Panoramic Hillside Study Desk (Primary Focus Spot!)
  registerInteriorSpot({
    id: 'house_panoramic_study_desk',
    kind: 'seat',
    isWindowSeat: true,
    label: 'Panoramic Hillside Study Desk',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: studyChair,
    rotY: Math.PI,
    walkPts: [{ x: -1.1, y: 0, z: -1.85 }],
    seatPos: new THREE.Vector3(-1.1, 0.44, -2.7),
    seatRotY: Math.PI, // Faces -Z directly out over the hillside panorama!
    camPreset: {
      pos: new THREE.Vector3(0.35, 2.05, -0.45),
      target: new THREE.Vector3(-1.0, 1.35, -8.5)
    }
  });

  // Farmhouse Dining Chairs
  registerInteriorSpot({
    id: 'house_dining_chair_1',
    kind: 'seat',
    label: 'Farmhouse Dining Seat',
    icon: '🍞',
    action: 'Start Focus',
    floor: 1,
    object: diningChair1,
    rotY: Math.PI / 2,
    walkPts: [{ x: 0.65, y: 0, z: 1.1 }],
    seatPos: new THREE.Vector3(1.35, 0.42, 1.1),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(3.4, 2.5, 4.1),
      target: new THREE.Vector3(1.8, 1.1, 1.1)
    }
  });

  registerInteriorSpot({
    id: 'house_dining_chair_2',
    kind: 'seat',
    label: 'Hearthside Table Seat',
    icon: '📻',
    action: 'Start Focus',
    floor: 1,
    object: diningChair2,
    rotY: -Math.PI / 2,
    walkPts: [{ x: 3.95, y: 0, z: 1.1 }],
    seatPos: new THREE.Vector3(3.25, 0.42, 1.1),
    seatRotY: -Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(1.1, 2.5, 4.1),
      target: new THREE.Vector3(2.8, 1.1, 1.1)
    }
  });

  // Cozy Double Bed (Rest / Nap peacefully)
  registerInteriorSpot({
    id: 'house_double_bed',
    kind: 'bed',
    label: 'Cozy Farmhouse Bed',
    icon: '🛏️',
    action: 'Rest / Nap Peacefully',
    floor: 1,
    object: doubleBed,
    rotY: Math.PI / 2,
    walkPts: [{ x: -2.0, y: 0, z: 1.2 }],
    seatPos: new THREE.Vector3(-3.55, 0.62, 1.35),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(-1.2, 2.65, 4.2),
      target: new THREE.Vector3(-3.5, 1.0, 1.2)
    }
  });

  // Exit Doormat (+Z)
  const exitMat = placeProp(parent, './assets/interior/rugDoormat.glb', {
    x: 0,
    y: 0.01,
    z: 3.75,
    targetW: 2.1,
    shadowMode: 'floor'
  });
  registerInteriorSpot({
    id: 'house_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.3 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 2.9),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 7.0, 10.2),
      target: new THREE.Vector3(0, 1.25, -0.7)
    }
  };
}

/* =========================================================
   Room Entry & Exit Orchestration
   ========================================================= */

let activeRoomMeta = null;

export async function enterInterior(buildingTarget) {
  const roomId = buildingTarget?.interiorId;
  if (!isEnterableInteriorId(roomId) || interiorState.transitioning) return false;

  interiorState.transitioning = true;
  try {
    ensureInteriorRendererScene();
    clampInteriorPixelRatio();
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();

    await playIrisClose();

    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && !interiorState.active) {
      interiorState.exteriorPlayerPos.copy(playerRoot.position);
      interiorState.exteriorPlayerRotY = playerRoot.rotation.y;
    }

    interiorState.active = true;
    interiorState.roomId = roomId;
    interiorState.buildingTarget = buildingTarget;
    interiorState.interactables = [];
    interiorState.pathQueue = [];
    interiorState.seatedSpot = null;
    interiorState.currentFloor = 1;
    interiorState.userCameraOverride = false;

    document.body.classList.add('interior-active');

    // Properly dispose previous room's procedural meshes before building next room
    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
      interiorState.roomGroup = null;
    }

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-${roomId}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    // Build chosen pocket world with sequential batched .glb loading (concurrency = 3)
    if (roomId === 'cafe') {
      activeRoomMeta = await buildCozyCafeRoom(roomGroup);
    } else if (roomId === 'library') {
      activeRoomMeta = await buildGrandLibraryRoom(roomGroup);
    } else {
      activeRoomMeta = await buildMyHouseRoom(roomGroup);
    }

    // Move player avatar into the interior room
    if (playerRoot && activeRoomMeta) {
      interiorState.scene.add(playerRoot);
      playerRoot.position.copy(activeRoomMeta.spawnPos);
      playerRoot.rotation.set(0, activeRoomMeta.spawnRotY, 0);
    }

    // Switch active OrbitControls & camera
    if (townContext.controls) townContext.controls.enabled = false;
    interiorState.controls.enabled = true;
    if (activeRoomMeta?.defaultCam) {
      interiorState.camera.position.copy(activeRoomMeta.defaultCam.pos);
      interiorState.controls.target.copy(activeRoomMeta.defaultCam.target);
      interiorState.controls.update();
    }

    // Show HUD "🚪 Outside" button & room title badge
    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = false;
    if (interiorState.ui.roomBadge) {
      interiorState.ui.roomBadge.textContent = `${buildingTarget.icon} ${buildingTarget.label}`;
      interiorState.ui.roomBadge.hidden = false;
    }

    return true;
  } catch (err) {
    console.error('[Sunrail Interiors] Safe recovery from interior entry error:', err);
    return false;
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

export async function exitInteriorToTown() {
  if (!interiorState.active || interiorState.transitioning) return;

  interiorState.transitioning = true;
  setHoveredInteriorSpot(null);
  hideInteriorActionCard();
  standUpInteriorPose();

  await playIrisClose();

  // Return player avatar to exterior island right outside the building's front door
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  if (playerRoot && townContext.scene) {
    townContext.scene.add(playerRoot);
    if (interiorState.buildingTarget?.entryPos) {
      playerRoot.position.copy(interiorState.buildingTarget.entryPos);
      const fp = interiorState.buildingTarget.facePos;
      if (fp) {
        // Face outward away from the building door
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
  interiorState.animatedVistaItems = [];

  interiorState.controls.enabled = false;
  if (townContext.controls) townContext.controls.enabled = true;

  if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = true;
  if (interiorState.ui.roomBadge) interiorState.ui.roomBadge.hidden = true;

  interiorState.active = false;
  interiorState.roomId = null;
  interiorState.interactables = [];
  interiorState.pathQueue = [];
  document.body.classList.remove('interior-active');

  await playIrisOpen();
  interiorState.transitioning = false;
}

/* =========================================================
   Interior Hover Highlight, Walking, Stairs & Focus / Nap Cards
   ========================================================= */

function ensureInteriorHoverRing() {
  if (interiorState.hoverRing) return interiorState.hoverRing;
  if (!interiorState.scene) return null;

  const geo = new THREE.RingGeometry(0.55, 0.72, 28);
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
  return ring;
}

function setHoveredInteriorSpot(spot) {
  interiorState.hoveredSpot = spot || null;
  const domEl = townContext.renderer?.domElement;
  if (domEl && interiorState.active) {
    domEl.style.cursor = spot ? 'pointer' : '';
  }

  const ring = ensureInteriorHoverRing();
  const tag = interiorState.ui.hoverTag;
  if (!spot) {
    if (ring) ring.visible = false;
    if (tag) tag.hidden = true;
    return;
  }

  if (ring) {
    if (ring.parent !== interiorState.scene) interiorState.scene.add(ring);
    const radius = Math.max(spot.size.x, spot.size.z) * 0.65 + 0.35;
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

  // Route up or down the Library Grand Staircase when changing floors!
  if (interiorState.roomId === 'library' && targetFloor !== interiorState.currentFloor && activeRoomMeta?.stairClimbPts) {
    const climb = activeRoomMeta.stairClimbPts;
    if (targetFloor === 2) {
      waypoints.push(climb[0].clone(), climb[1].clone(), climb[2].clone());
    } else {
      waypoints.push(climb[2].clone(), climb[1].clone(), climb[0].clone());
    }
  }

  if (spot.kind !== 'stairs' && Array.isArray(spot.walkPts)) {
    for (const pt of spot.walkPts) {
      waypoints.push(new THREE.Vector3(pt.x, pt.y, pt.z));
    }
  }

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = spot;
}

function onInteriorArriveAtSpot(spot) {
  if (!spot) return;
  const playerRoot = window.SunrailPlayer?.playerState?.root;
  const visualPivot = window.SunrailPlayer?.playerState?.visualPivot;

  if (spot.kind === 'exit') {
    exitInteriorToTown();
    return;
  }

  if (spot.kind === 'stairs') {
    interiorState.currentFloor = interiorState.currentFloor === 1 ? 2 : 1;
    if (interiorState.currentFloor === 2) {
      interiorState.userCameraOverride = false;
      interiorState.cameraLerp = {
        pos: new THREE.Vector3(0, 7.2, 5.2),
        target: new THREE.Vector3(0, 4.0, -2.6)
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
    tmpBox.copy(s.box).expandByScalar(0.35);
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

/* =========================================================
   Per-Frame Update & Rendering When Inside Pocket-World
   ========================================================= */

function shortestAngleDelta(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updateInterior(delta, elapsed) {
  if (!interiorState.active || !interiorState.scene || !interiorState.camera || !townContext.renderer) return;

  const dt = Math.min(delta, 0.05);
  const playerObj = window.SunrailPlayer?.playerState;
  const playerRoot = playerObj?.root;
  const visualPivot = playerObj?.visualPivot;

  // 1. Animate scenic vista outside the panoramic windows (clouds & water glints)
  for (const item of interiorState.animatedVistaItems) {
    if (item.kind === 'cloud') {
      item.mesh.position.x += item.speed * dt;
      if (item.mesh.position.x > 26) item.mesh.position.x = -26;
    } else if (item.kind === 'glint') {
      const pulse = Math.max(0, Math.sin(elapsed * 2.1 + item.phase));
      item.mesh.scale.set(0.5 + pulse * 0.9, 1, 1);
      item.mesh.position.x = item.baseX + Math.sin(elapsed * 0.7 + item.phase) * 0.4;
    }
  }

  // 2. Walk character smoothly along interior waypoints
  let isMoving = false;
  if (playerRoot && interiorState.pathQueue.length > 0) {
    const wp = interiorState.pathQueue[0];
    const dx = wp.x - playerRoot.position.x;
    const dy = wp.y - playerRoot.position.y;
    const dz = wp.z - playerRoot.position.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist <= 0.2) {
      playerRoot.position.copy(wp);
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

  // 3. Character walk bob / skeletal mixer update inside room
  if (playerObj?.mixer) {
    playerObj.mixer.update(dt);
  }
  if (visualPivot && !interiorState.seatedSpot) {
    if (isMoving && !playerObj?.hasSkeletalWalk) {
      playerObj.walkPhase = (playerObj.walkPhase || 0) + dt * 12;
      visualPivot.position.y = Math.abs(Math.sin(playerObj.walkPhase)) * 0.12;
      visualPivot.rotation.z = Math.sin(playerObj.walkPhase) * 0.05;
    } else {
      visualPivot.position.y = THREE.MathUtils.lerp(visualPivot.position.y, 0, Math.min(1, dt * 12));
      visualPivot.rotation.z = THREE.MathUtils.lerp(visualPivot.rotation.z, 0, Math.min(1, dt * 12));
    }
  }

  // 4. Smooth Seat / Window Vista Camera Preset (yields immediately when user orbits/zooms)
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

  interiorState.ui.actionCard?.querySelectorAll('.interior-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (getTimerSnapshot().status === 'idle') {
        selectPreset(btn.dataset.preset);
      }
      interiorState.ui.actionCard.querySelectorAll('.interior-preset-btn').forEach((b) => {
        b.classList.toggle('is-selected', b.dataset.preset === btn.dataset.preset);
      });
    });
  });

  interiorState.ui.actionPrimaryBtn?.addEventListener('click', () => {
    const spot = interiorState.activeActionSpot;
    hideInteriorActionCard();
    if (spot?.kind === 'bed') {
      showToast('💤 Resting peacefully on the cozy farmhouse bed...');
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

  // Listen for building entry event fired by player.js
  window.addEventListener('sunrail:enter-building', (e) => {
    const target = e.detail;
    if (target && isEnterableInteriorId(target.interiorId)) {
      enterInterior(target);
    }
  });

  // Canvas hover & click inside Pocket-World Interiors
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

      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot) {
        walkToInteriorSpot(spot);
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
    isInteriorActive
  };

  console.info('[Sunrail Interiors] Pocket-world interiors ready (My House, Cozy Cafe, Two-Story Library).');
}
