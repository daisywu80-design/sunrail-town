/**
 * Sunrail Town — Crash-Proof Pocket-World Interiors with Step-by-Step Diagnostics
 * Chapter 2, Step 5B (Lightweight VRAM-Safe Build)
 *
 * Key Safety Features:
 *  - Step-by-step console checkpoints ([Interior] 1..6 + per-GLB before/after loadAsync logs)
 *  - Frees exterior GPU VRAM before loading (hides exterior scene, disables shadowMap,
 *    disposes exterior directional shadow maps, clears renderLists, sets pixelRatio = 1)
 *  - Strictly sequential GLB loading with MeshoptDecoder.ready & in-memory modelCache
 *  - Minimal Safe Core Cafe using ONLY 7 self-contained assets/interior/*.glb files,
 *    0 shadow-casting lights, and a lightweight painted sky/ocean backdrop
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
const MODEL_LOAD_TIMEOUT_MS = 12000;

// Strict on-demand in-memory GLB cache (never fetches anything until player enters a room!)
const loggedMissingInteriorTex = new Set();
const interiorLoadingManager = new THREE.LoadingManager();
interiorLoadingManager.onError = (url) => {
  if (loggedMissingInteriorTex.has(url)) return;
  loggedMissingInteriorTex.add(url);
  console.warn(`[Sunrail Interiors] Missing resource (continuing safely): ${url}`);
};

const interiorLoader = new GLTFLoader(interiorLoadingManager);
interiorLoader.setMeshoptDecoder(MeshoptDecoder);

const modelCache = new Map(); // encodedUrl -> THREE.Group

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
  animatedVistaItems: [],

  // Interior Navigation & Interactive Spots
  interactables: [],
  hoveredSpot: null,
  hoverRing: null,
  pathQueue: [],
  pendingArrivalSpot: null,
  activeActionSpot: null,
  seatedSpot: null,
  currentFloor: 1,

  // Smooth camera preset lerp
  cameraLerp: null,
  userCameraOverride: false,

  // Pointer tracking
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
   Safe URL Normalization, PBR Material Fix & GPU Cleanup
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

function fixInteriorMaterials(root) {
  root.traverse((child) => {
    if (!child.isMesh) return;
    // Zero shadow-casting overhead inside interiors for rock-solid WebGL stability
    child.castShadow = false;
    child.receiveShadow = false;

    const hasVertColors = Boolean(child.geometry?.attributes?.color);
    const fixMat = (mat) => {
      if (!mat) return mat;
      if (hasVertColors && 'vertexColors' in mat) mat.vertexColors = true;
      if ('metalness' in mat) mat.metalness = 0.05;
      if ('roughness' in mat) mat.roughness = Math.max(0.7, mat.roughness ?? 0.85);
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
  g.add(mesh);
  g.userData.fallbackLabel = label;
  return g;
}

function markProceduralGroup(group) {
  group.traverse((node) => {
    if (node.isMesh) {
      node.userData.isRoomProcedural = true;
    }
  });
}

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
        if (m.map && m.userData?.ownsTexture) m.map.dispose();
        m.dispose();
      }
    }
  });

  if (group.parent) group.parent.remove(group);
  group.clear();
  townContext.renderer?.renderLists?.dispose?.();
}

/**
 * Frees exterior shadow maps & GPU render lists before loading interior GLBs
 * so ANGLE / WebGL never hits a VRAM ceiling during room transitions.
 */
function freeExteriorGPUCaches() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (renderer) {
    interiorState.savedExteriorPixelRatio = renderer.getPixelRatio();
    interiorState.savedExteriorShadowEnabled = Boolean(renderer.shadowMap?.enabled);
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(1);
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

  if (extScene) {
    extScene.visible = true;
  }
  if (renderer) {
    renderer.shadowMap.enabled = interiorState.savedExteriorShadowEnabled;
    renderer.shadowMap.needsUpdate = true;
    const targetDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(targetDpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.renderLists?.dispose?.();
  }
}

/* =========================================================
   Sequential GLB Loader using loadAsync() with Per-File Logging
   ========================================================= */

async function loadSingleGLBWithLogs(rawPath) {
  const url = normalizeAssetUrl(rawPath);
  if (modelCache.has(url)) {
    console.log('[Interior]   (cached) GLB:', url);
    return modelCache.get(url);
  }

  try {
    await MeshoptDecoder?.ready;
  } catch (err) {
    console.warn('[Interior]   MeshoptDecoder.ready warning:', err?.message || err);
  }

  console.log('[Interior]   -> Loading GLB:', url);
  let timeoutId = null;
  try {
    const loadPromise = interiorLoader.loadAsync(url);
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error(`Timeout after ${MODEL_LOAD_TIMEOUT_MS}ms`)), MODEL_LOAD_TIMEOUT_MS);
    });
    const gltf = await Promise.race([loadPromise, timeoutPromise]);
    window.clearTimeout(timeoutId);

    const scene = gltf?.scene || gltf?.scenes?.[0];
    if (!scene) {
      throw new Error('Empty GLB scene');
    }
    fixInteriorMaterials(scene);
    modelCache.set(url, scene);
    console.log('[Interior]   <- Loaded GLB:', url);
    return scene;
  } catch (err) {
    if (timeoutId) window.clearTimeout(timeoutId);
    console.warn(`[Interior]   !! Failed GLB (${url}):`, err?.message || err);
    const fallback = createProceduralPropFallback(rawPath);
    modelCache.set(url, fallback);
    return fallback;
  }
}

async function preloadRoomModelsSequentially(assetList) {
  const uniquePaths = [];
  const seen = new Set();
  for (const rawPath of assetList) {
    const url = normalizeAssetUrl(rawPath);
    if (seen.has(url)) continue;
    seen.add(url);
    uniquePaths.push(rawPath);
  }

  console.log('[Interior] 3. Loading room GLBs:', uniquePaths);

  // Strict sequential 1-by-1 loading: zero concurrent Meshopt WASM spikes & pinpoint per-file logs
  for (const rawPath of uniquePaths) {
    await loadSingleGLBWithLogs(rawPath);
  }
}

function placeProp(parent, rawPath, {
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  targetH = null,
  targetW = null,
  targetD = null,
  scale = 1
} = {}) {
  const url = normalizeAssetUrl(rawPath);
  const template = modelCache.get(url) || createProceduralPropFallback(rawPath);
  const instance = template.clone(true);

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
   Crash-Safe Circular Iris-Wipe Overlay (#141824)
   Explicit inline styles guarantee it NEVER stays black!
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
  // Force safe hidden initial state (overrides any inverted CSS)
  el.style.position = 'fixed';
  el.style.inset = '0';
  el.style.zIndex = '9999';
  el.style.background = '#141824';
  el.style.pointerEvents = 'none';
  el.style.transition = 'clip-path 380ms cubic-bezier(0.4, 0, 0.2, 1), opacity 220ms ease';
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
  return new Promise((resolve) => window.setTimeout(resolve, 400));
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
    }, 400);
  });
}

/* =========================================================
   Dedicated Interior Scene, Zero-Shadow Lights & Painted Backdrop
   ========================================================= */

function ensureInteriorRendererScene() {
  if (interiorState.scene && interiorState.camera && interiorState.controls) return;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bdbf6);

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 6.6, 9.6);

  const controls = new OrbitControls(camera, townContext.renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minPolarAngle = 0.22;
  controls.minDistance = 3.0;
  controls.maxDistance = 16.5;
  controls.target.set(0, 1.3, -0.6);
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
      townContext.renderer.setPixelRatio(1);
      townContext.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  });

  interiorState.scene = scene;
  interiorState.camera = camera;
  interiorState.controls = controls;
}

function addZeroShadowRoomLights(parent, { warmTint = 0xfff0d4, skyTint = 0xdff3ff } = {}) {
  // 0 shadow-casting lights: bright, cozy, zero shadow-map VRAM usage!
  const hemi = new THREE.HemisphereLight(skyTint, 0xa88462, 1.35);
  const key = new THREE.DirectionalLight(warmTint, 1.2);
  key.position.set(5.5, 9.5, -6.5);
  key.castShadow = false;

  const fill = new THREE.DirectionalLight(0xffe4be, 0.55);
  fill.position.set(-4.5, 5.0, 6.0);
  fill.castShadow = false;

  parent.add(hemi, key, fill);
}

/**
 * Lightweight painted sky + turquoise ocean canvas backdrop outside the window.
 * Uses 1 single textured plane (2 triangles!) — zero cloned exterior meshes, zero GPU bloat.
 */
function buildPaintedSkyOceanBackdrop(parent, { sunset = false } = {}) {
  interiorState.animatedVistaItems = [];
  if (interiorState.scene) {
    interiorState.scene.background = new THREE.Color(sunset ? 0xf6cc9c : 0x99daf7);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Painted Miyazaki sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 152);
  if (sunset) {
    skyGrad.addColorStop(0, '#78b8e6');
    skyGrad.addColorStop(0.55, '#f6c78e');
    skyGrad.addColorStop(1, '#ffe4b5');
  } else {
    skyGrad.addColorStop(0, '#5db5eb');
    skyGrad.addColorStop(0.6, '#9be0fa');
    skyGrad.addColorStop(1, '#dff7ff');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 154);

  // Soft painted clouds
  ctx.fillStyle = 'rgba(255, 253, 246, 0.88)';
  const drawCloud = (cx, cy, r) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.9, cy + 2, r * 0.8, 0, Math.PI * 2);
    ctx.arc(cx - r * 0.85, cy + 4, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(96, 52, 22);
  drawCloud(256, 42, 26);
  drawCloud(412, 58, 20);

  // Distant pastel hills along the horizon
  ctx.fillStyle = sunset ? '#7eb572' : '#73c46b';
  ctx.beginPath();
  ctx.moveTo(0, 154);
  ctx.quadraticCurveTo(95, 112, 195, 148);
  ctx.quadraticCurveTo(315, 102, 430, 144);
  ctx.quadraticCurveTo(475, 128, 512, 148);
  ctx.lineTo(512, 160);
  ctx.lineTo(0, 160);
  ctx.closePath();
  ctx.fill();

  // Bright anime turquoise sea below the horizon
  const seaGrad = ctx.createLinearGradient(0, 152, 0, 256);
  seaGrad.addColorStop(0, '#5be3ee');
  seaGrad.addColorStop(0.45, '#34bce2');
  seaGrad.addColorStop(1, '#269fd1');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, 152, 512, 104);

  // Sunlit horizontal sea shimmer lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  for (let i = 0; i < 16; i++) {
    const sx = (i * 67 + 20) % 470;
    const sy = 162 + (i % 6) * 14;
    const sw = 24 + (i % 3) * 14;
    ctx.fillRect(sx, sy, sw, 2.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  mat.userData.ownsTexture = true;

  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(34, 15), mat);
  backdrop.position.set(0, 3.6, -12.5);
  backdrop.userData.isRoomProcedural = true;
  backdrop.name = 'painted-sky-ocean-backdrop';
  parent.add(backdrop);
}

/**
 * Lightweight room shell using cached `floor-wood.glb`, `wall.glb`, and `wallWindowSlide.glb`.
 */
function buildCoreRoomShell(parent, {
  width = 10.4,
  depth = 8.4,
  wallH = 3.5,
  trimColor = 0x8a5836,
  hasSecondFloor = false
} = {}) {
  const shell = new THREE.Group();
  shell.name = 'interior-room-shell';

  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.85, metalness: 0.05 });
  const floorBaseMat = new THREE.MeshStandardMaterial({ color: 0xc99664, roughness: 0.85, metalness: 0.05 });

  // Solid base platform
  const baseSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.28, depth + 0.4), trimMat);
  baseSlab.position.set(0, -0.14, 0);
  baseSlab.userData.isRoomProcedural = true;
  shell.add(baseSlab);

  // Tile cached `floor-wood.glb` (4x3 grid = 12 lightweight clones)
  const cols = 4;
  const rows = 3;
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
        targetW: tileW + 0.04
      });
    }
  }

  // Side walls using cached `wall.glb`
  const wallSegCount = 3;
  const wallSegD = depth / wallSegCount;
  for (let i = 0; i < wallSegCount; i++) {
    const wz = -depth * 0.5 + (i + 0.5) * wallSegD;
    placeProp(shell, './assets/interior/wall.glb', {
      x: -width * 0.5,
      y: 0,
      z: wz,
      rotY: Math.PI / 2,
      targetH: wallH
    });
    placeProp(shell, './assets/interior/wall.glb', {
      x: width * 0.5,
      y: 0,
      z: wz,
      rotY: -Math.PI / 2,
      targetH: wallH
    });
  }

  // Back panoramic window wall (-Z) using cached `wallWindowSlide.glb`
  const backZ = -depth * 0.5;
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: -width * 0.33, y: 0, z: backZ, targetH: wallH });
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: 0, y: 0, z: backZ, targetH: wallH });
  placeProp(shell, './assets/interior/wallWindowSlide.glb', { x: width * 0.33, y: 0, z: backZ, targetH: wallH });

  // Cozy front glowing exit doormat (procedural mesh so Cafe needs 0 extra GLBs!)
  const matMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.05, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xd97b54, roughness: 0.9, metalness: 0.05 })
  );
  matMesh.position.set(0, 0.025, depth * 0.5 - 0.65);
  matMesh.userData.isRoomProcedural = true;
  shell.add(matMesh);

  if (hasSecondFloor) {
    const mezzY = 3.2;
    const mezzD = depth * 0.48;
    const mezzZ = -depth * 0.5 + mezzD * 0.5;
    const mezzDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, mezzD), floorBaseMat);
    mezzDeck.position.set(0, mezzY - 0.11, mezzZ);
    mezzDeck.userData.isRoomProcedural = true;
    shell.add(mezzDeck);

    const railZ = mezzZ + mezzD * 0.5 - 0.08;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(width - 2.6, 0.1, 0.12), trimMat);
    topRail.position.set(1.2, mezzY + 0.86, railZ);
    topRail.userData.isRoomProcedural = true;
    shell.add(topRail);
  }

  parent.add(shell);
  return { shell, exitMat: matMesh };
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
   Room 1: Minimal Safe Core Cafe (`cafe`) — Strictly 7 Core GLBs
   ========================================================= */

const CAFE_CORE_ASSETS = Object.freeze([
  './assets/interior/floor-wood.glb',
  './assets/interior/wall.glb',
  './assets/interior/wallWindowSlide.glb',
  './assets/interior/kitchenBar.glb',
  './assets/interior/tableRound.glb',
  './assets/interior/benchCushion.glb',
  './assets/interior/lampRoundTable.glb'
]);

async function buildCoreCafeRoom(parent) {
  addZeroShadowRoomLights(parent, { warmTint: 0xffe8c2, skyTint: 0xdcf3ff });
  buildPaintedSkyOceanBackdrop(parent, { sunset: false });

  await preloadRoomModelsSequentially(CAFE_CORE_ASSETS);

  const { exitMat } = buildCoreRoomShell(parent, { width: 10.4, depth: 8.4, wallH: 3.5, trimColor: 0x8a5836 });

  // Espresso Counter Bar (right side)
  placeProp(parent, './assets/interior/kitchenBar.glb', { x: 3.2, y: 0, z: -1.4, rotY: -Math.PI / 2, targetH: 1.12 });
  placeProp(parent, './assets/interior/kitchenBar.glb', { x: 3.2, y: 0, z: 0.7, rotY: -Math.PI / 2, targetH: 1.12 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: 3.2, y: 1.1, z: -1.4, targetH: 0.45 });

  // Panoramic Window Seats (benchCushion + tableRound + lampRoundTable facing out the window)
  const winSeat1 = placeProp(parent, './assets/interior/benchCushion.glb', { x: -2.4, y: 0, z: -2.45, rotY: Math.PI, targetW: 1.75 });
  placeProp(parent, './assets/interior/tableRound.glb', { x: -2.4, y: 0, z: -3.35, targetH: 0.74 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -2.4, y: 0.73, z: -3.35, targetH: 0.42 });

  const winSeat2 = placeProp(parent, './assets/interior/benchCushion.glb', { x: 0.6, y: 0, z: -2.45, rotY: Math.PI, targetW: 1.75 });
  placeProp(parent, './assets/interior/tableRound.glb', { x: 0.6, y: 0, z: -3.35, targetH: 0.74 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: 0.6, y: 0.73, z: -3.35, targetH: 0.42 });

  // Cozy Center Table + Bench
  const salonSeat = placeProp(parent, './assets/interior/benchCushion.glb', { x: -2.6, y: 0, z: 1.2, rotY: Math.PI / 2, targetW: 1.65 });
  placeProp(parent, './assets/interior/tableRound.glb', { x: -1.5, y: 0, z: 1.2, targetH: 0.72 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -1.5, y: 0.71, z: 1.2, targetH: 0.4 });

  registerInteriorSpot({
    id: 'cafe_window_seat_1',
    kind: 'seat',
    label: 'West Window Seat',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: winSeat1,
    walkPts: [{ x: -2.4, y: 0, z: -1.55 }],
    seatPos: new THREE.Vector3(-2.4, 0.44, -2.48),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(-1.1, 2.0, -0.35),
      target: new THREE.Vector3(-2.3, 1.35, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'cafe_window_seat_2',
    kind: 'seat',
    label: 'Ocean Window Seat',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: winSeat2,
    walkPts: [{ x: 0.6, y: 0, z: -1.55 }],
    seatPos: new THREE.Vector3(0.6, 0.44, -2.48),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(1.9, 2.0, -0.35),
      target: new THREE.Vector3(0.6, 1.35, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'cafe_salon_seat',
    kind: 'seat',
    label: 'Cafe Salon Bench',
    icon: '☕',
    action: 'Start Focus',
    floor: 1,
    object: salonSeat,
    walkPts: [{ x: -1.9, y: 0, z: 2.1 }],
    seatPos: new THREE.Vector3(-2.58, 0.44, 1.2),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(0.4, 2.5, 4.2),
      target: new THREE.Vector3(-2.2, 1.1, 1.2)
    }
  });

  registerInteriorSpot({
    id: 'cafe_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.1 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 2.5),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 6.4, 9.2),
      target: new THREE.Vector3(0, 1.2, -0.6)
    }
  };
}

/* =========================================================
   Room 2: Lightweight Two-Story Grand Library (`library`)
   ========================================================= */

const LIBRARY_CORE_ASSETS = Object.freeze([
  './assets/interior/floor-wood.glb',
  './assets/interior/wall.glb',
  './assets/interior/wallWindowSlide.glb',
  './assets/interior/stairs.glb',
  './assets/interior/desk.glb',
  './assets/interior/bookcaseClosedWide.glb',
  './assets/interior/tableCross.glb',
  './assets/interior/chairCushion.glb',
  './assets/interior/deskCorner.glb',
  './assets/interior/chairDesk.glb',
  './assets/interior/lampRoundTable.glb',
  './assets/interior/books.glb'
]);

async function buildGrandLibraryRoom(parent) {
  addZeroShadowRoomLights(parent, { warmTint: 0xfff0d0, skyTint: 0xdcf2ff });
  buildPaintedSkyOceanBackdrop(parent, { sunset: false });

  await preloadRoomModelsSequentially(LIBRARY_CORE_ASSETS);

  const { exitMat } = buildCoreRoomShell(parent, {
    width: 11.4,
    depth: 9.0,
    wallH: 6.0,
    trimColor: 0x70492e,
    hasSecondFloor: true
  });

  const grandStairs = placeProp(parent, './assets/interior/stairs.glb', { x: -4.1, y: 0, z: 0.9, rotY: Math.PI, targetH: 3.2 });
  registerInteriorSpot({
    id: 'library_stairs',
    kind: 'stairs',
    label: 'Grand Mezzanine Stairs',
    icon: '🪜',
    action: 'Go Upstairs / Downstairs',
    floor: 1,
    object: grandStairs,
    walkPts: [{ x: -4.1, y: 0, z: 2.6 }]
  });

  // Floor 1
  placeProp(parent, './assets/interior/desk.glb', { x: 3.4, y: 0, z: 2.0, rotY: -0.35, targetH: 0.84 });
  placeProp(parent, './assets/interior/books.glb', { x: 3.3, y: 0.83, z: 1.9, targetH: 0.32 });
  placeProp(parent, './assets/interior/bookcaseClosedWide.glb', { x: 4.8, y: 0, z: -1.8, rotY: -Math.PI / 2, targetH: 2.4 });
  placeProp(parent, './assets/interior/tableCross.glb', { x: 0.4, y: 0, z: 1.4, targetH: 0.78 });
  const chairF1 = placeProp(parent, './assets/interior/chairCushion.glb', { x: -0.65, y: 0, z: 1.4, rotY: Math.PI / 2, targetH: 0.92 });

  registerInteriorSpot({
    id: 'library_f1_seat',
    kind: 'seat',
    label: 'Floor 1 Reading Table',
    icon: '📖',
    action: 'Start Focus',
    floor: 1,
    object: chairF1,
    walkPts: [{ x: -1.4, y: 0, z: 1.4 }],
    seatPos: new THREE.Vector3(-0.6, 0.42, 1.4),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(2.2, 2.5, 4.2),
      target: new THREE.Vector3(-0.2, 1.1, 1.3)
    }
  });

  // Floor 2 Mezzanine
  const mezzY = 3.2;
  placeProp(parent, './assets/interior/deskCorner.glb', { x: -1.3, y: mezzY, z: -3.4, targetH: 0.82 });
  const chairF2A = placeProp(parent, './assets/interior/chairDesk.glb', { x: -1.3, y: mezzY, z: -2.55, rotY: Math.PI, targetH: 0.92 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -1.8, y: mezzY + 0.8, z: -3.5, targetH: 0.4 });

  placeProp(parent, './assets/interior/deskCorner.glb', { x: 2.0, y: mezzY, z: -3.4, targetH: 0.82 });
  const chairF2B = placeProp(parent, './assets/interior/chairDesk.glb', { x: 2.0, y: mezzY, z: -2.55, rotY: Math.PI, targetH: 0.92 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: 1.5, y: mezzY + 0.8, z: -3.5, targetH: 0.4 });

  registerInteriorSpot({
    id: 'library_f2_desk_1',
    kind: 'seat',
    label: '2F Panoramic Study Desk (West)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: chairF2A,
    walkPts: [{ x: -1.3, y: mezzY, z: -1.7 }],
    seatPos: new THREE.Vector3(-1.3, mezzY + 0.44, -2.6),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(-0.1, mezzY + 1.9, -0.7),
      target: new THREE.Vector3(-1.3, mezzY + 1.2, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'library_f2_desk_2',
    kind: 'seat',
    label: '2F Panoramic Study Desk (East)',
    icon: '🪟',
    action: 'Start Focus',
    floor: 2,
    object: chairF2B,
    walkPts: [{ x: 2.0, y: mezzY, z: -1.7 }],
    seatPos: new THREE.Vector3(2.0, mezzY + 0.44, -2.6),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(3.2, mezzY + 1.9, -0.7),
      target: new THREE.Vector3(2.0, mezzY + 1.2, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'library_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.4 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 2.8),
    spawnRotY: Math.PI,
    stairClimbPts: [
      new THREE.Vector3(-4.1, 0, 2.5),
      new THREE.Vector3(-4.1, 1.6, 0.9),
      new THREE.Vector3(-4.1, 3.2, -0.8)
    ],
    defaultCam: {
      pos: new THREE.Vector3(0, 7.8, 10.8),
      target: new THREE.Vector3(0, 2.0, -0.8)
    }
  };
}

/* =========================================================
   Room 3: My House — Harvest Moon: Grand Bazaar (`my_house`)
   ========================================================= */

const MY_HOUSE_CORE_ASSETS = Object.freeze([
  './assets/interior/floor-wood.glb',
  './assets/interior/wall.glb',
  './assets/interior/wallWindowSlide.glb',
  './assets/interior/bedDouble.glb',
  './assets/interior/sideTableDrawers.glb',
  './assets/interior/lampRoundTable.glb',
  './assets/interior/bear.glb',
  './assets/interior/desk.glb',
  './assets/interior/chairDesk.glb',
  './assets/interior/laptop.glb',
  './assets/interior/kitchenStove.glb',
  './assets/interior/table.glb',
  './assets/interior/chair.glb'
]);

async function buildMyHouseRoom(parent) {
  addZeroShadowRoomLights(parent, { warmTint: 0xffe2b5, skyTint: 0xffead0 });
  buildPaintedSkyOceanBackdrop(parent, { sunset: true });

  await preloadRoomModelsSequentially(MY_HOUSE_CORE_ASSETS);

  const { exitMat } = buildCoreRoomShell(parent, { width: 10.8, depth: 8.6, wallH: 3.6, trimColor: 0x855331 });

  // Kitchen & Dining Hearth (Right)
  placeProp(parent, './assets/interior/kitchenStove.glb', { x: 4.3, y: 0, z: -2.2, rotY: -Math.PI / 2, targetH: 1.22 });
  placeProp(parent, './assets/interior/table.glb', { x: 2.2, y: 0, z: 1.0, targetH: 0.78 });
  const diningChair = placeProp(parent, './assets/interior/chair.glb', { x: 1.25, y: 0, z: 1.0, rotY: Math.PI / 2, targetH: 0.9 });

  // Bedroom Loft (Left)
  const doubleBed = placeProp(parent, './assets/interior/bedDouble.glb', { x: -3.4, y: 0, z: 1.1, rotY: Math.PI / 2, targetW: 2.3 });
  placeProp(parent, './assets/interior/sideTableDrawers.glb', { x: -4.4, y: 0, z: -0.5, rotY: Math.PI / 2, targetH: 0.68 });
  placeProp(parent, './assets/interior/lampRoundTable.glb', { x: -4.4, y: 0.67, z: -0.5, targetH: 0.42 });
  placeProp(parent, './assets/interior/bear.glb', { x: -3.8, y: 0.62, z: 0.65, rotY: 1.2, targetH: 0.44 });

  // Panoramic Hillside Study Desk (Back Window)
  const studyChair = placeProp(parent, './assets/interior/chairDesk.glb', { x: -0.9, y: 0, z: -2.45, rotY: Math.PI, targetH: 0.94 });
  placeProp(parent, './assets/interior/desk.glb', { x: -0.9, y: 0, z: -3.35, targetH: 0.82 });
  placeProp(parent, './assets/interior/laptop.glb', { x: -0.95, y: 0.81, z: -3.35, rotY: 0.1, targetH: 0.34 });

  registerInteriorSpot({
    id: 'house_panoramic_study_desk',
    kind: 'seat',
    label: 'Panoramic Hillside Study Desk',
    icon: '🪟',
    action: 'Start Focus',
    floor: 1,
    object: studyChair,
    walkPts: [{ x: -0.9, y: 0, z: -1.6 }],
    seatPos: new THREE.Vector3(-0.9, 0.44, -2.5),
    seatRotY: Math.PI,
    camPreset: {
      pos: new THREE.Vector3(0.45, 2.0, -0.35),
      target: new THREE.Vector3(-0.8, 1.35, -8.5)
    }
  });

  registerInteriorSpot({
    id: 'house_dining_chair',
    kind: 'seat',
    label: 'Farmhouse Dining Seat',
    icon: '🍞',
    action: 'Start Focus',
    floor: 1,
    object: diningChair,
    walkPts: [{ x: 0.6, y: 0, z: 1.0 }],
    seatPos: new THREE.Vector3(1.3, 0.42, 1.0),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(3.2, 2.4, 3.9),
      target: new THREE.Vector3(1.8, 1.1, 1.0)
    }
  });

  registerInteriorSpot({
    id: 'house_double_bed',
    kind: 'bed',
    label: 'Cozy Farmhouse Bed',
    icon: '🛏️',
    action: 'Rest / Nap Peacefully',
    floor: 1,
    object: doubleBed,
    walkPts: [{ x: -1.8, y: 0, z: 1.1 }],
    seatPos: new THREE.Vector3(-3.3, 0.62, 1.2),
    seatRotY: Math.PI / 2,
    camPreset: {
      pos: new THREE.Vector3(-1.1, 2.55, 4.0),
      target: new THREE.Vector3(-3.3, 1.0, 1.1)
    }
  });

  registerInteriorSpot({
    id: 'house_exit_mat',
    kind: 'exit',
    label: 'Exit Outside',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: 0, z: 3.2 }]
  });

  return {
    spawnPos: new THREE.Vector3(0, 0, 2.6),
    spawnRotY: Math.PI,
    defaultCam: {
      pos: new THREE.Vector3(0, 6.6, 9.5),
      target: new THREE.Vector3(0, 1.2, -0.6)
    }
  };
}

/* =========================================================
   Room Entry & Exit Orchestration with Full Diagnostic Checkpoints
   ========================================================= */

export async function enterInterior(buildingTarget) {
  const roomId = buildingTarget?.interiorId;
  if (!isEnterableInteriorId(roomId) || interiorState.transitioning) return false;

  interiorState.transitioning = true;
  try {
    ensureInteriorRendererScene();
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();

    // CHECKPOINT 1
    console.log('[Interior] 1. Iris closing & hiding exterior...');
    await playIrisClose();

    if (townContext.scene) {
      townContext.scene.visible = false;
    }

    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && !interiorState.active) {
      interiorState.exteriorPlayerPos.copy(playerRoot.position);
      interiorState.exteriorPlayerRotY = playerRoot.rotation.y;
    }

    // CHECKPOINT 2
    console.log('[Interior] 2. Disposing exterior shadows/GPU caches...');
    freeExteriorGPUCaches();

    interiorState.active = true;
    interiorState.roomId = roomId;
    interiorState.buildingTarget = buildingTarget;
    interiorState.interactables = [];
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

    // CHECKPOINT 3 (logged inside preloadRoomModelsSequentially + per-GLB before/after)
    if (roomId === 'cafe') {
      activeRoomMeta = await buildCoreCafeRoom(roomGroup);
    } else if (roomId === 'library') {
      activeRoomMeta = await buildGrandLibraryRoom(roomGroup);
    } else {
      activeRoomMeta = await buildMyHouseRoom(roomGroup);
    }

    // CHECKPOINT 4
    console.log('[Interior] 4. Attaching player avatar to interiorScene...');
    if (playerRoot && activeRoomMeta) {
      interiorState.scene.add(playerRoot);
      playerRoot.position.copy(activeRoomMeta.spawnPos);
      playerRoot.rotation.set(0, activeRoomMeta.spawnRotY, 0);
      playerRoot.visible = true;
    }

    if (townContext.controls) townContext.controls.enabled = false;
    interiorState.controls.enabled = true;
    if (activeRoomMeta?.defaultCam) {
      interiorState.camera.position.copy(activeRoomMeta.defaultCam.pos);
      interiorState.controls.target.copy(activeRoomMeta.defaultCam.target);
      interiorState.controls.update();
    }

    // CHECKPOINT 5
    console.log('[Interior] 5. Compiling interior shaders...');
    townContext.renderer.compile(interiorState.scene, interiorState.camera);

    // CHECKPOINT 6
    console.log('[Interior] 6. Rendering first interior frame...');
    townContext.renderer.render(interiorState.scene, interiorState.camera);

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = false;
    if (interiorState.ui.roomBadge) {
      interiorState.ui.roomBadge.textContent = `${buildingTarget.icon} ${buildingTarget.label}`;
      interiorState.ui.roomBadge.hidden = false;
    }

    return true;
  } catch (err) {
    console.error('[Interior] Crash-recovery caught error in enterInterior():', err);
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

    restoreExteriorGPUSettings();
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

/* =========================================================
   Interior Hover, Walking, Stairs & Focus / Bed Cards
   ========================================================= */

function ensureInteriorHoverRing() {
  if (interiorState.hoverRing) return interiorState.hoverRing;
  if (!interiorState.scene) return null;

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
  if (interiorState.roomId === 'library' && targetFloor !== interiorState.currentFloor && activeRoomMeta?.stairClimbPts) {
    const climb = activeRoomMeta.stairClimbPts;
    if (targetFloor === 2) waypoints.push(climb[0].clone(), climb[1].clone(), climb[2].clone());
    else waypoints.push(climb[2].clone(), climb[1].clone(), climb[0].clone());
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
        pos: new THREE.Vector3(0, 7.0, 5.0),
        target: new THREE.Vector3(0, 4.0, -2.5)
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
   Per-Frame Update & Rendering While Inside Pocket-World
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

  console.info('[Sunrail Interiors] Diagnostic VRAM-safe interiors ready (Cafe, Library, My House).');
}
