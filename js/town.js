/**
 * Sunrail Town — 3D Starter Island Base, Sky, Lighting, Ocean & OrbitControls
 * Chapter 1, Micro-Step 2
 *
 * Grid: 24x24 centered at (0, 0) | North = -Z, South = +Z
 * 3 Height Levels:
 *   - Ocean & Azure Harbor Pier: Y = -0.4
 *   - Main Town Island & Plaza:  Y =  0.0
 *   - North Rail Ridge Plateau:  Y = +1.2
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const townContext = {
  scene: null,
  camera: null,
  renderer: null,
  controls: null,
  islandGroup: null,
  groundMeshes: [],
  initialized: false
};

// Shared low-poly stylized palette (matching Starter Island reference)
const PALETTE = Object.freeze({
  skyZenith: 0x4ba3db,
  skyHorizon: 0xbce6f7,
  fog: 0xaadcf2,
  sunLight: 0xfff1d0,
  hemiSky: 0x9ad8ff,
  hemiGround: 0x7c9c59,
  grassMain: 0x8bc35a,
  grassHigh: 0x99cf64,
  grassAccent: 0x7ab44d,
  cliffTop: 0xa6947c,
  cliffRock: 0x8b7b69,
  cliffDark: 0x6f6255,
  sand: 0xe6cf9a,
  plazaStone: 0xd8cab4,
  plazaTrim: 0xc2b299,
  pathStone: 0xcbbba2,
  woodDeck: 0xa67449,
  woodPost: 0x7a5233,
  oceanDeep: 0x2689ab,
  foam: 0xdff6fc,
  pineLeaf: 0x4a8c52,
  roundLeaf: 0x74b54b,
  blossomLeaf: 0xf0a6be,
  trunk: 0x7b563c,
  cloud: 0xffffff
});

let animationFrameId = null;
let waterMesh = null;
let waterBasePositions = null;
let cloudInstanced = null;
let cloudSeeds = [];
const clock = new THREE.Clock();
const dummy = new THREE.Object3D();

/* =========================================================
   Sky Dome (Smooth Azure Gradient)
   ========================================================= */

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(160, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(PALETTE.skyZenith) },
      bottomColor: { value: new THREE.Color(PALETTE.skyHorizon) },
      offset: { value: 18 },
      exponent: { value: 0.65 }
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + vec3(0.0, offset, 0.0)).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);
      }
    `
  });

  return new THREE.Mesh(skyGeo, skyMat);
}

/* =========================================================
   Gentle Animated Low-Poly Ocean
   ========================================================= */

function createOcean() {
  // 36x36 subdivisions keeps vertex wave updates ultra-fast on mobile (60 FPS)
  const geo = new THREE.PlaneGeometry(260, 260, 36, 36);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  waterBasePositions = new Float32Array(pos.array.length);
  waterBasePositions.set(pos.array);

  const mat = new THREE.MeshStandardMaterial({
    color: PALETTE.oceanDeep,
    roughness: 0.28,
    metalness: 0.08,
    flatShading: true,
    transparent: true,
    opacity: 0.92
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.62;
  mesh.receiveShadow = true;
  mesh.name = 'ocean-water';
  return mesh;
}

function updateOcean(elapsed) {
  if (!waterMesh || !waterBasePositions) return;

  const pos = waterMesh.geometry.attributes.position;
  const arr = pos.array;

  for (let i = 0; i < arr.length; i += 3) {
    const x = waterBasePositions[i];
    const z = waterBasePositions[i + 2];
    const wave =
      Math.sin(x * 0.14 + elapsed * 1.05) * 0.09 +
      Math.cos(z * 0.12 + elapsed * 0.85) * 0.07;
    arr[i + 1] = wave;
  }

  pos.needsUpdate = true;
}

/* =========================================================
   24x24 Starter Island Base (3 Height Levels)
   ========================================================= */

function createIslandBase(groundMeshes) {
  const island = new THREE.Group();
  island.name = 'starter-island';

  const matGrassMain = new THREE.MeshStandardMaterial({
    color: PALETTE.grassMain,
    roughness: 0.88,
    flatShading: true
  });
  const matGrassHigh = new THREE.MeshStandardMaterial({
    color: PALETTE.grassHigh,
    roughness: 0.86,
    flatShading: true
  });
  const matCliff = new THREE.MeshStandardMaterial({
    color: PALETTE.cliffRock,
    roughness: 0.95,
    flatShading: true
  });
  const matCliffDark = new THREE.MeshStandardMaterial({
    color: PALETTE.cliffDark,
    roughness: 0.96,
    flatShading: true
  });
  const matSand = new THREE.MeshStandardMaterial({
    color: PALETTE.sand,
    roughness: 0.92,
    flatShading: true
  });
  const matPlaza = new THREE.MeshStandardMaterial({
    color: PALETTE.plazaStone,
    roughness: 0.85,
    flatShading: true
  });
  const matPlazaTrim = new THREE.MeshStandardMaterial({
    color: PALETTE.plazaTrim,
    roughness: 0.9,
    flatShading: true
  });
  const matWoodDeck = new THREE.MeshStandardMaterial({
    color: PALETTE.woodDeck,
    roughness: 0.85,
    flatShading: true
  });
  const matWoodPost = new THREE.MeshStandardMaterial({
    color: PALETTE.woodPost,
    roughness: 0.9,
    flatShading: true
  });

  // Helper to place a box so its TOP face rests at exact `topY`
  function addBlock(w, h, d, x, topY, z, mat, { name = '', isGround = false, castShadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, topY - h / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (name) mesh.name = name;
    island.add(mesh);
    if (isGround) groundMeshes.push(mesh);
    return mesh;
  }

  // -------------------------------------------------------
  // LEVEL 2 (Main Island): Y = 0.0 (24x24 footprint, carved SE bay for harbor)
  // -------------------------------------------------------

  // Main upper/west/center land slab: X [-12..+12], Z [-12..+3] -> width 24, depth 15
  addBlock(24, 0.32, 15, 0, 0.0, -4.5, matGrassMain, { name: 'ground-main-north', isGround: true });
  // South-west land slab (Farm Terrace + South Plaza): X [-12..+5], Z [+3..+12] -> width 17, depth 9
  addBlock(17, 0.32, 9, -3.5, 0.0, 7.5, matGrassMain, { name: 'ground-main-sw', isGround: true });

  // Rocky cliff under-skirt descending cleanly below ocean surface
  addBlock(23.6, 2.2, 14.6, 0, -0.32, -4.5, matCliff, { castShadow: false });
  addBlock(16.6, 2.2, 8.6, -3.5, -0.32, 7.5, matCliff, { castShadow: false });
  // Tapered submerged base
  addBlock(24.6, 1.4, 15.6, 0, -1.5, -4.5, matCliffDark, { castShadow: false });
  addBlock(17.6, 1.4, 9.6, -3.5, -1.5, 7.5, matCliffDark, { castShadow: false });

  // Cozy sandy beach shelf along the SE harbor cove (X: +5 to +9.5, Z: +2.6 to +4.5)
  addBlock(6.6, 0.45, 2.2, 8.2, -0.22, 3.6, matSand, { name: 'harbor-sand-edge', isGround: true });

  // Central Town Plaza Stone Pad (X: -4 to +4, Z: -4 to +4, top at Y = 0.02)
  addBlock(8.4, 0.04, 8.4, 0, 0.015, 0, matPlazaTrim, { name: 'plaza-trim', castShadow: false });
  addBlock(7.8, 0.04, 7.8, 0, 0.025, 0, matPlaza, { name: 'town-plaza', isGround: true, castShadow: false });

  // Subtle paved walkways radiating from Town Plaza toward Station, Farm & Harbor
  addBlock(2.2, 0.03, 2.8, 0, 0.018, -5.4, matPlazaTrim, { castShadow: false });      // North toward station stairs
  addBlock(2.0, 0.03, 1.8, -5.0, 0.018, 2.5, matPlazaTrim, { castShadow: false });   // West toward farm terrace
  addBlock(2.2, 0.03, 1.8, 5.1, 0.018, 1.8, matPlazaTrim, { castShadow: false });    // East toward harbor stairs

  // Soft clearing pad marking Harvest Farm Terrace (X: -11 to -5, Z: +2 to +8) — empty & ready for Chapter 2
  const matTerrace = new THREE.MeshStandardMaterial({
    color: PALETTE.grassAccent,
    roughness: 0.92,
    flatShading: true
  });
  addBlock(6.2, 0.02, 6.2, -8, 0.01, 5, matTerrace, { name: 'farm-terrace-pad', isGround: true, castShadow: false });

  // -------------------------------------------------------
  // LEVEL 3 (North Rail Ridge): Y = +1.2 (X: -11 to +6, Z: -11.5 to -6.5)
  // -------------------------------------------------------

  // Grass top cap at exact Y = +1.2
  addBlock(17.2, 0.26, 5.2, -2.5, 1.2, -9.0, matGrassHigh, { name: 'north-rail-ridge', isGround: true });
  // Stone cliff foundation supporting the ridge down to Y = 0
  addBlock(17.0, 0.94, 5.0, -2.5, 0.94, -9.0, matCliff, { name: 'north-ridge-cliff' });

  // Gentle NE Lookout / Carpenter Yard terrace (X: +6 to +11.5, Z: -10.5 to -2.5, Y = +0.55)
  addBlock(5.4, 0.22, 8.0, 8.8, 0.55, -6.5, matGrassHigh, { name: 'carpenter-terrace', isGround: true });
  addBlock(5.2, 0.35, 7.8, 8.8, 0.33, -6.5, matCliff);

  // Stone staircase from Town Plaza (Y = 0) up to North Rail Ridge (Y = +1.2)
  const northSteps = 6;
  for (let i = 0; i < northSteps; i++) {
    const stepTop = ((i + 1) / northSteps) * 1.2;
    const stepZ = -5.1 - i * 0.26;
    addBlock(2.4, stepTop, 0.3, 0, stepTop, stepZ, matPlazaTrim, { castShadow: false });
  }

  // Stone steps up to NE Carpenter Terrace (Y = 0 -> Y = +0.55)
  for (let i = 0; i < 3; i++) {
    const stepTop = ((i + 1) / 3) * 0.55;
    addBlock(0.32, stepTop, 1.8, 5.5 + i * 0.28, stepTop, -3.5, matPlazaTrim, { castShadow: false });
  }

  // -------------------------------------------------------
  // LEVEL 1 (Azure Harbor Wooden Pier): Y = -0.4 (SE Cove: X: +5 to +11, Z: +3 to +11)
  // -------------------------------------------------------

  // Main timber harbor quay deck at exact Y = -0.4
  addBlock(5.8, 0.16, 4.4, 8.0, -0.4, 6.2, matWoodDeck, { name: 'azure-harbor-pier', isGround: true });
  // Extending south dock finger for future ship/seaplane mooring
  addBlock(2.4, 0.14, 3.2, 7.6, -0.4, 9.8, matWoodDeck, { name: 'harbor-dock-extension', isGround: true });

  // Wooden ramp/steps from main island (Y = 0) down to Harbor Pier (Y = -0.4)
  addBlock(2.2, 0.16, 1.0, 6.2, -0.14, 3.3, matWoodDeck);
  addBlock(2.2, 0.16, 1.0, 6.2, -0.28, 4.0, matWoodDeck);

  // Instanced pier support pilings
  const pilingPositions = [
    [5.3, 4.3], [8.0, 4.3], [10.7, 4.3],
    [5.3, 8.1], [8.0, 8.1], [10.7, 8.1],
    [6.6, 11.1], [8.6, 11.1]
  ];
  const pilingGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.8, 7);
  const pilingInst = new THREE.InstancedMesh(pilingGeo, matWoodPost, pilingPositions.length);
  pilingPositions.forEach(([px, pz], idx) => {
    dummy.position.set(px, -1.15, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pilingInst.setMatrixAt(idx, dummy.matrix);
  });
  pilingInst.castShadow = true;
  pilingInst.receiveShadow = true;
  island.add(pilingInst);

  // -------------------------------------------------------
  // Subtle Shoreline Foam & Instanced Perimeter Props
  // (Kept strictly on island edges so all buildable pads remain open)
  // -------------------------------------------------------

  addShorelineFoam(island);
  addInstancedPerimeterRocks(island, matCliff);
  addInstancedPerimeterTrees(island);

  return island;
}

function addShorelineFoam(island) {
  const foamMat = new THREE.MeshBasicMaterial({
    color: PALETTE.foam,
    transparent: true,
    opacity: 0.42
  });

  const northRing = new THREE.Mesh(new THREE.BoxGeometry(25.1, 0.04, 16.1), foamMat);
  northRing.position.set(0, -0.56, -4.5);
  island.add(northRing);

  const swRing = new THREE.Mesh(new THREE.BoxGeometry(18.1, 0.04, 10.1), foamMat);
  swRing.position.set(-3.5, -0.56, 7.5);
  island.add(swRing);
}

function addInstancedPerimeterRocks(island, cliffMat) {
  const rocks = [
    // [x, y, z, scaleX, scaleY, scaleZ, rotY]
    [-12.2, -0.35, -10.5, 1.3, 0.9, 1.2, 0.4],
    [-12.4, -0.35, 0.5, 1.1, 0.8, 1.3, 1.1],
    [-11.8, -0.35, 11.4, 1.4, 0.85, 1.2, 2.2],
    [-2.2, -0.35, 12.2, 1.3, 0.75, 1.1, 0.8],
    [4.6, -0.38, 11.9, 1.1, 0.7, 1.0, 1.9],
    [12.1, -0.35, -9.8, 1.4, 1.0, 1.2, 0.6],
    [12.3, -0.35, -1.8, 1.2, 0.85, 1.1, 2.7],
    [11.6, -0.38, 3.0, 0.9, 0.6, 0.9, 1.3],
    [-7.8, 1.2, -11.3, 0.75, 0.55, 0.7, 0.5],
    [4.4, 1.2, -11.2, 0.65, 0.5, 0.65, 1.8]
  ];

  const rockGeo = new THREE.DodecahedronGeometry(0.95, 0);
  const inst = new THREE.InstancedMesh(rockGeo, cliffMat, rocks.length);
  rocks.forEach(([x, y, z, sx, sy, sz, ry], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0.15, ry, 0.08);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.castShadow = true;
  inst.receiveShadow = true;
  island.add(inst);
}

function addInstancedPerimeterTrees(island) {
  // Pine trees tucked neatly along ridge edges and outer rim
  const pines = [
    [-9.8, 1.2, -10.4, 1.05],
    [-8.4, 1.2, -10.8, 0.92],
    [-6.9, 1.2, -10.7, 1.12],
    [4.8, 1.2, -10.4, 0.96],
    [10.2, 0.55, -9.4, 1.05],
    [10.4, 0.55, -4.0, 0.92],
    [-10.8, 0.0, -4.2, 0.95],
    [-11.0, 0.0, 1.2, 0.85]
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 0.85, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: PALETTE.trunk, roughness: 0.92, flatShading: true });

  const coneLowerGeo = new THREE.ConeGeometry(0.72, 1.25, 7);
  const coneUpperGeo = new THREE.ConeGeometry(0.52, 1.05, 7);
  const pineMat = new THREE.MeshStandardMaterial({ color: PALETTE.pineLeaf, roughness: 0.85, flatShading: true });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pines.length);
  const lowerCones = new THREE.InstancedMesh(coneLowerGeo, pineMat, pines.length);
  const upperCones = new THREE.InstancedMesh(coneUpperGeo, pineMat, pines.length);

  pines.forEach(([x, y, z, s], i) => {
    dummy.rotation.set(0, i * 0.9, 0);

    dummy.position.set(x, y + 0.42 * s, z);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.18 * s, z);
    dummy.updateMatrix();
    lowerCones.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.88 * s, z);
    dummy.updateMatrix();
    upperCones.setMatrixAt(i, dummy.matrix);
  });

  [trunks, lowerCones, upperCones].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    island.add(m);
  });

  // Two cozy pink blossom accent trees on the NE Lookout (matching art reference)
  const blossoms = [
    [7.4, 0.55, -9.2, 1.0],
    [10.2, 0.55, -6.5, 0.88]
  ];
  const crownGeo = new THREE.IcosahedronGeometry(0.72, 1);
  const blossomMat = new THREE.MeshStandardMaterial({
    color: PALETTE.blossomLeaf,
    roughness: 0.82,
    flatShading: true
  });
  const bTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, blossoms.length);
  const bCrowns = new THREE.InstancedMesh(crownGeo, blossomMat, blossoms.length);

  blossoms.forEach(([x, y, z, s], i) => {
    dummy.rotation.set(0, i * 1.4, 0);
    dummy.scale.set(s, s, s);
    dummy.position.set(x, y + 0.44 * s, z);
    dummy.updateMatrix();
    bTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.22 * s, z);
    dummy.scale.set(s * 1.05, s * 0.9, s * 1.05);
    dummy.updateMatrix();
    bCrowns.setMatrixAt(i, dummy.matrix);
  });

  [bTrunks, bCrowns].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    island.add(m);
  });
}

/* =========================================================
   Instanced Drifting Horizon Clouds
   ========================================================= */

function createInstancedClouds() {
  cloudSeeds = [
    { x: -34, y: 15, z: -42, sx: 4.5, sy: 1.5, sz: 2.4, speed: 0.22 },
    { x: 18, y: 18, z: -48, sx: 5.4, sy: 1.7, sz: 2.8, speed: 0.18 },
    { x: 46, y: 14, z: -18, sx: 4.2, sy: 1.4, sz: 2.2, speed: 0.15 },
    { x: -45, y: 16, z: 12, sx: 4.8, sy: 1.5, sz: 2.5, speed: 0.2 },
    { x: 6, y: 19, z: 44, sx: 5.0, sy: 1.6, sz: 2.6, speed: 0.17 },
    { x: -24, y: 13, z: -28, sx: 3.1, sy: 1.1, sz: 1.8, speed: 0.25 }
  ];

  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: PALETTE.cloud,
    roughness: 1.0,
    metalness: 0.0,
    flatShading: true,
    transparent: true,
    opacity: 0.88
  });

  const mesh = new THREE.InstancedMesh(geo, mat, cloudSeeds.length);
  mesh.name = 'horizon-clouds';
  updateClouds(0, mesh);
  return mesh;
}

function updateClouds(delta, targetMesh = cloudInstanced) {
  if (!targetMesh) return;

  cloudSeeds.forEach((c, idx) => {
    c.x += c.speed * delta;
    if (c.x > 65) c.x = -65;

    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    targetMesh.setMatrixAt(idx, dummy.matrix);
  });

  targetMesh.instanceMatrix.needsUpdate = true;
}

/* =========================================================
   Scene Setup, Lighting, Camera & 60 FPS Loop
   ========================================================= */

function createLighting(scene) {
  // Soft sky-to-grass bounce fill
  const hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.88);
  hemiLight.position.set(0, 30, 0);
  scene.add(hemiLight);

  // Warm golden directional sunlight with lightweight tight-frustum shadows
  const sunLight = new THREE.DirectionalLight(PALETTE.sunLight, 1.55);
  sunLight.position.set(18, 26, 14);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 70;
  sunLight.shadow.camera.left = -18;
  sunLight.shadow.camera.right = 18;
  sunLight.shadow.camera.top = 18;
  sunLight.shadow.camera.bottom = -18;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
}

function frameCameraForViewport(camera) {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  camera.aspect = aspect;
  // Pull back gently on narrow portrait phones so the full 24x24 island fits cleanly
  const isPortrait = aspect < 0.85;
  camera.fov = isPortrait ? 48 : 40;
  camera.updateProjectionMatrix();
}

export function initTown(containerId = 'canvas-container') {
  if (townContext.initialized) return townContext;

  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`[Sunrail] Missing container #${containerId}`);
    return null;
  }

  // Scene & soft coastal horizon fog
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.skyHorizon);
  scene.fog = new THREE.Fog(PALETTE.fog, 52, 138);

  // Camera positioned at an inviting isometric-style three-quarter angle
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.2, 260);
  camera.position.set(20, 17.5, 22);
  frameCameraForViewport(camera);

  // Renderer with mobile 60 FPS pixel-ratio cap
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  // Smooth touch & mouse OrbitControls
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.3, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.7;
  controls.minDistance = 11;
  controls.maxDistance = 48;
  controls.minPolarAngle = 0.24;
  controls.maxPolarAngle = Math.PI * 0.455; // Keep camera cleanly above ocean horizon
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN
  };
  controls.update();

  // Build world layers
  createLighting(scene);
  scene.add(createSkyDome());

  waterMesh = createOcean();
  scene.add(waterMesh);

  const groundMeshes = [];
  const islandGroup = createIslandBase(groundMeshes);
  scene.add(islandGroup);

  cloudInstanced = createInstancedClouds();
  scene.add(cloudInstanced);

  // Store public references for Step 3 (editor.js) & future modules
  townContext.scene = scene;
  townContext.camera = camera;
  townContext.renderer = renderer;
  townContext.controls = controls;
  townContext.islandGroup = islandGroup;
  townContext.groundMeshes = groundMeshes;
  townContext.initialized = true;

  window.SunrailTown = townContext;

  // Responsive resize
  window.addEventListener('resize', () => {
    frameCameraForViewport(camera);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Render loop (skips frames cleanly when tab is hidden to save battery)
  function animate() {
    animationFrameId = window.requestAnimationFrame(animate);
    if (document.hidden) return;

    const delta = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    updateOcean(elapsed);
    updateClouds(delta);
    controls.update();
    renderer.render(scene, camera);
  }

  animate();
  console.info('[Sunrail] 3D Starter Island initialized (24x24, 3 height levels, DPR cap <= 2).');
  return townContext;
}