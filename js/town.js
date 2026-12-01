/**
 * Sunrail Town — Sculpted 28x28 Multi-Tier Miyazaki Starter Island Geography
 * Chapter 1, Sub-Step 4A
 *
 * Coordinate System: Centered at (0, 0, 0) | North = -Z, South = +Z
 * Zones & Elevations:
 *   1. NW Rail Ridge (Y = 1.8) & Peak (Y = 3.2) + West Stone Tunnel Portal (-8.5, 1.8, -7.5)
 *   2. 3-Arch Stone Railway Viaduct (x: 1..7.5, z: -7.5, Y = 1.8) + East Stone Tunnel Portal (7.8, 1.8, -7.5)
 *   3. East Sakura Hill (x: 7..13, z: -9..-1, Y = 3.0) + Winding Stepping-Stone Stairs
 *   4. Mid-Left Market Terrace (x: -12..-6, z: -4..1, Y = 1.0) + Safe Station & Plaza Stairs
 *   5. Center Cobblestone Plaza (x: -4.5..4.5, z: -3.5..4.5, Y = 0) + SW Farm Pad (x: -11..-4, z: 3..10, Y = 0)
 *   6. Elevated Spring Pool (Y = 0.6), Winding Turquoise River, Animated Waterfall (4.5, -0.5, 8.5)
 *      & SE Wooden Harbor Pier (Y = -0.35) extending toward (9, -0.35, 9)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const TOWN_ZONES = Object.freeze({
  nwRailRidge: {
    id: 'nw_rail_ridge',
    label: 'North-West Rail Ridge & Station Terrace',
    bounds: { minX: -11, maxX: 1, minZ: -11, maxZ: -5 },
    y: 1.8,
    anchor: { x: -3.5, y: 1.8, z: -6.0 },
    trackZ: -7.5,
    westTunnel: { x: -8.5, y: 1.8, z: -7.5 },
    peak: { x: -7.5, y: 3.2, z: -10.8 }
  },
  viaductAndEastTunnel: {
    id: 'viaduct_east_tunnel',
    label: '3-Arch Stone Viaduct & East Tunnel',
    bounds: { minX: 1, maxX: 7.8, minZ: -8.4, maxZ: -6.6 },
    y: 1.8,
    viaductStart: { x: 1.0, y: 1.8, z: -7.5 },
    viaductEnd: { x: 7.5, y: 1.8, z: -7.5 },
    eastTunnel: { x: 7.8, y: 1.8, z: -7.5 }
  },
  eastSakuraHill: {
    id: 'east_sakura_hill',
    label: 'East Sakura Hill',
    bounds: { minX: 7, maxX: 13, minZ: -9, maxZ: -1 },
    y: 3.0,
    anchor: { x: 10.0, y: 3.0, z: -4.8 },
    stairsTop: { x: 8.4, y: 3.0, z: -1.2 },
    stairsBottom: { x: 6.4, y: 0.0, z: 2.4 }
  },
  westMarketTerrace: {
    id: 'west_market_terrace',
    label: 'Mid-Left Market Terrace',
    bounds: { minX: -12, maxX: -6, minZ: -4, maxZ: 1 },
    y: 1.0,
    anchor: { x: -9.0, y: 1.0, z: -1.5 },
    plazaStairs: { x: -5.4, y: 0.5, z: -1.5 },
    stationStairs: { x: -6.2, y: 1.4, z: -4.6 }
  },
  centerPlaza: {
    id: 'center_plaza',
    label: 'Center Cobblestone Plaza',
    bounds: { minX: -4.5, maxX: 4.5, minZ: -3.5, maxZ: 4.5 },
    y: 0.0,
    anchor: { x: 0.0, y: 0.0, z: 0.5 },
    fountainSpot: { x: 0.0, y: 0.03, z: 0.6 },
    clocktowerSpot: { x: 1.8, y: 0.03, z: -2.4 }
  },
  swFarmPad: {
    id: 'sw_farm_pad',
    label: 'South-West Harvest Farm Pad',
    bounds: { minX: -11, maxX: -4, minZ: 3, maxZ: 10 },
    y: 0.0,
    anchor: { x: -7.5, y: 0.0, z: 6.5 },
    plazaOpening: { x: -4.2, y: 0.0, z: 3.8 }
  },
  riverAndHarbor: {
    id: 'river_and_harbor',
    label: 'Turquoise River, Waterfall & SE Harbor Pier',
    springPool: { x: 4.6, y: 0.6, z: -8.0 },
    footbridge: { x: 5.6, y: 0.15, z: 3.2 },
    waterfallLip: { x: 4.5, y: -0.05, z: 8.2 },
    waterfallSplash: { x: 4.5, y: -0.5, z: 8.5 },
    pierBounds: { minX: 7.2, maxX: 10.6, minZ: 4.4, maxZ: 10.2 },
    pierY: -0.35,
    pierTip: { x: 9.0, y: -0.35, z: 9.0 },
    seaplaneBay: { x: 12.6, y: -0.5, z: 9.4 }
  }
});

export const townContext = {
  scene: null,
  camera: null,
  renderer: null,
  controls: null,
  islandGroup: null,
  groundMeshes: [],
  zones: TOWN_ZONES,
  initialized: false
};

const PALETTE = Object.freeze({
  skyZenith: 0x3b9ae1,
  skyHorizon: 0xbbe8fb,
  fog: 0xa7dcf3,
  sunLight: 0xfff2d6,
  hemiSky: 0xa6e0ff,
  hemiGround: 0x779b54,

  emeraldGrass: 0x86c454,
  lushGrass: 0x95d160,
  meadowGrass: 0x76b249,
  farmSoil: 0xa87c51,
  farmFurrow: 0x8f663f,

  cliffLight: 0x9e8d79,
  cliffMid: 0x867665,
  cliffDark: 0x6b5d4f,
  rootWood: 0x6d4a30,

  sand: 0xebd49c,
  plazaLight: 0xe0d3be,
  plazaMid: 0xd1c2aa,
  plazaWarm: 0xc8b59a,
  plazaCurb: 0xb3a188,

  viaductStone: 0xc4b7a3,
  viaductTrim: 0xa99b86,
  tunnelDark: 0x161b22,

  woodDeck: 0xa87548,
  woodBeam: 0x7c5332,
  railSteel: 0x5c6670,

  oceanDeep: 0x1f87ab,
  oceanShallow: 0x38a9c4,
  riverTurquoise: 0x37bfd1,
  riverGlow: 0x6ae0ec,
  foam: 0xeafaff,

  pineLeaf: 0x478c52,
  sakuraLeaf: 0xf4a8c2,
  sakuraHighlight: 0xffc7da,
  trunk: 0x7a5439,
  cloud: 0xffffff
});

let waterMesh = null;
let waterBasePositions = null;
let sparkleInstanced = null;
let sparkleSeeds = [];
let waterfallScrollMeshes = [];
let waterfallFoamGroup = null;
let cloudInstanced = null;
let cloudSeeds = [];
const clock = new THREE.Clock();
const dummy = new THREE.Object3D();

/* =========================================================
   Saturated Azure Sky Dome
   ========================================================= */

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(180, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(PALETTE.skyZenith) },
      bottomColor: { value: new THREE.Color(PALETTE.skyHorizon) },
      offset: { value: 20 },
      exponent: { value: 0.62 }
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
   Animated Sparkling Ocean & Shoreline Foam
   ========================================================= */

function createOcean() {
  const geo = new THREE.PlaneGeometry(280, 280, 42, 42);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  waterBasePositions = new Float32Array(pos.array.length);
  waterBasePositions.set(pos.array);

  const mat = new THREE.MeshStandardMaterial({
    color: PALETTE.oceanDeep,
    roughness: 0.24,
    metalness: 0.1,
    flatShading: true,
    transparent: true,
    opacity: 0.94
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.58;
  mesh.receiveShadow = true;
  mesh.name = 'ocean-water';
  return mesh;
}

function createOceanSparkles() {
  sparkleSeeds = [];
  for (let i = 0; i < 42; i++) {
    const angle = (i / 42) * Math.PI * 2 + (i % 5) * 0.21;
    const radius = 15.5 + (i % 9) * 3.1;
    sparkleSeeds.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      phase: i * 0.73,
      speed: 1.6 + (i % 4) * 0.35
    });
  }

  const geo = new THREE.OctahedronGeometry(0.16, 0);
  geo.scale(1.6, 0.22, 1.0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72
  });

  const inst = new THREE.InstancedMesh(geo, mat, sparkleSeeds.length);
  inst.name = 'ocean-sparkles';
  return inst;
}

function updateOceanAndSparkles(elapsed) {
  if (waterMesh && waterBasePositions) {
    const pos = waterMesh.geometry.attributes.position;
    const arr = pos.array;
    for (let i = 0; i < arr.length; i += 3) {
      const x = waterBasePositions[i];
      const z = waterBasePositions[i + 2];
      arr[i + 1] =
        Math.sin(x * 0.13 + elapsed * 1.1) * 0.08 +
        Math.cos(z * 0.12 + elapsed * 0.9) * 0.065;
    }
    pos.needsUpdate = true;
  }

  if (sparkleInstanced) {
    sparkleSeeds.forEach((s, idx) => {
      const pulse = Math.max(0, Math.sin(elapsed * s.speed + s.phase));
      const scale = pulse * pulse * 1.15;
      dummy.position.set(s.x, -0.51, s.z);
      dummy.rotation.set(0, s.phase, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      sparkleInstanced.setMatrixAt(idx, dummy.matrix);
    });
    sparkleInstanced.instanceMatrix.needsUpdate = true;
  }
}

/* =========================================================
   Faceted Low-Poly Cliff & Overhanging Grass Slab Helper
   ========================================================= */

function createFacetedRockGeometry(w, h, d, seed = 1) {
  const segX = Math.max(2, Math.round(w / 2.2));
  const segY = Math.max(2, Math.round(h / 1.1));
  const segZ = Math.max(2, Math.round(d / 2.2));
  const geo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = geo.attributes.position;
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const halfD = d * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);

    // Taper slightly outward toward the base for classic Miyazaki cliff silhouette
    const tY = (halfH - vy) / Math.max(h, 0.001); // 0 at top, 1 at bottom
    const flare = 1.0 + tY * 0.075;
    vx *= flare;
    vz *= flare;

    // Faceted horizontal rock crags on side faces (keep top Y flat!)
    const isSideX = Math.abs(Math.abs(vx) - halfW * flare) < 0.15;
    const isSideZ = Math.abs(Math.abs(vz) - halfD * flare) < 0.15;
    if (isSideX || isSideZ) {
      const n =
        Math.sin(vx * 0.9 + vy * 1.7 + seed * 3.1) * 0.16 +
        Math.cos(vz * 0.85 - vy * 1.4 + seed * 1.7) * 0.16;
      if (isSideX) vx += Math.sign(vx || 1) * n;
      if (isSideZ) vz += Math.sign(vz || 1) * n;
    }

    pos.setXYZ(i, vx, vy, vz);
  }

  geo.computeVertexNormals();
  return geo;
}

/* =========================================================
   Build All 6 Sculpted Starter Island Zones
   ========================================================= */

function createIslandGeography(groundMeshes) {
  const island = new THREE.Group();
  island.name = 'starter-island-28x28';

  const mats = {
    emeraldGrass: new THREE.MeshStandardMaterial({ color: PALETTE.emeraldGrass, roughness: 0.86, flatShading: true }),
    lushGrass: new THREE.MeshStandardMaterial({ color: PALETTE.lushGrass, roughness: 0.84, flatShading: true }),
    meadowGrass: new THREE.MeshStandardMaterial({ color: PALETTE.meadowGrass, roughness: 0.88, flatShading: true }),
    farmSoil: new THREE.MeshStandardMaterial({ color: PALETTE.farmSoil, roughness: 0.94, flatShading: true }),
    farmFurrow: new THREE.MeshStandardMaterial({ color: PALETTE.farmFurrow, roughness: 0.95, flatShading: true }),
    cliffLight: new THREE.MeshStandardMaterial({ color: PALETTE.cliffLight, roughness: 0.94, flatShading: true }),
    cliffMid: new THREE.MeshStandardMaterial({ color: PALETTE.cliffMid, roughness: 0.96, flatShading: true }),
    cliffDark: new THREE.MeshStandardMaterial({ color: PALETTE.cliffDark, roughness: 0.97, flatShading: true }),
    rootWood: new THREE.MeshStandardMaterial({ color: PALETTE.rootWood, roughness: 0.92, flatShading: true }),
    sand: new THREE.MeshStandardMaterial({ color: PALETTE.sand, roughness: 0.9, flatShading: true }),
    plazaLight: new THREE.MeshStandardMaterial({ color: PALETTE.plazaLight, roughness: 0.84, flatShading: true }),
    plazaMid: new THREE.MeshStandardMaterial({ color: PALETTE.plazaMid, roughness: 0.86, flatShading: true }),
    plazaWarm: new THREE.MeshStandardMaterial({ color: PALETTE.plazaWarm, roughness: 0.88, flatShading: true }),
    plazaCurb: new THREE.MeshStandardMaterial({ color: PALETTE.plazaCurb, roughness: 0.9, flatShading: true }),
    viaductStone: new THREE.MeshStandardMaterial({ color: PALETTE.viaductStone, roughness: 0.86, flatShading: true }),
    viaductTrim: new THREE.MeshStandardMaterial({ color: PALETTE.viaductTrim, roughness: 0.9, flatShading: true }),
    tunnelDark: new THREE.MeshBasicMaterial({ color: PALETTE.tunnelDark }),
    woodDeck: new THREE.MeshStandardMaterial({ color: PALETTE.woodDeck, roughness: 0.84, flatShading: true }),
    woodBeam: new THREE.MeshStandardMaterial({ color: PALETTE.woodBeam, roughness: 0.9, flatShading: true }),
    railSteel: new THREE.MeshStandardMaterial({ color: PALETTE.railSteel, roughness: 0.55, metalness: 0.35, flatShading: true }),
    riverTurquoise: new THREE.MeshStandardMaterial({
      color: PALETTE.riverTurquoise,
      roughness: 0.22,
      metalness: 0.05,
      flatShading: true,
      transparent: true,
      opacity: 0.9
    }),
    foam: new THREE.MeshBasicMaterial({ color: PALETTE.foam, transparent: true, opacity: 0.56 })
  };

  function addBox(w, h, d, x, topY, z, mat, { name = '', isGround = false, castShadow = true, receiveShadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, topY - h / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if (name) mesh.name = name;
    island.add(mesh);
    if (isGround) groundMeshes.push(mesh);
    return mesh;
  }

  function addCliffMass(w, h, d, x, topY, z, mat, seed = 1) {
    const mesh = new THREE.Mesh(createFacetedRockGeometry(w, h, d, seed), mat);
    mesh.position.set(x, topY - h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    island.add(mesh);
    return mesh;
  }

  // Overhanging emerald grass cap with slight bevel lip over cliff edge
  function addGrassPlateau(w, d, x, topY, z, mat, { name = '', isGround = true, overhang = 0.22 } = {}) {
    const capH = 0.28;
    const mesh = addBox(w + overhang * 2, capH, d + overhang * 2, x, topY, z, mat, {
      name,
      isGround,
      castShadow: true,
      receiveShadow: true
    });
    return mesh;
  }

  /* -------------------------------------------------------
     MAIN ISLAND BASE & ROCKY PERIMETER (Y = 0.0)
     Carved on the NE for the viaduct river cove & on the SE for the harbor bay
     ------------------------------------------------------- */

  // West & Central main landmass: X [-13..+4.6], Z [-12..+10.5]
  addGrassPlateau(17.6, 22.5, -4.2, 0.0, -0.75, mats.emeraldGrass, { name: 'ground-west-central' });
  addCliffMass(17.4, 2.0, 22.3, -4.2, -0.28, -0.75, mats.cliffMid, 1);
  addCliffMass(18.2, 1.3, 23.1, -4.2, -1.45, -0.75, mats.cliffDark, 2);

  // East bank landmass (south of East Sakura Hill, north of Harbor Pier): X [+6.2..+12.8], Z [-9.5..+5.2]
  addGrassPlateau(6.6, 14.7, 9.5, 0.0, -2.15, mats.emeraldGrass, { name: 'ground-east-bank' });
  addCliffMass(6.5, 2.0, 14.5, 9.5, -0.28, -2.15, mats.cliffMid, 3);
  addCliffMass(7.2, 1.3, 15.2, 9.5, -1.45, -2.15, mats.cliffDark, 4);

  // Submerged rocky river gorge floor connecting the viaduct cove to the waterfall mouth
  addCliffMass(3.4, 1.8, 19.5, 5.4, -0.45, -0.6, mats.cliffDark, 5);

  // Sandy beach cove on the North-East shore beneath the 3-arch viaduct (x: 1.2..7.2, z: -7.6..-3.8)
  addBox(6.0, 0.36, 4.0, 4.2, -0.22, -5.7, mats.sand, { name: 'ne-viaduct-sandy-cove', isGround: true });
  addBox(4.8, 0.28, 2.4, 4.3, -0.34, -4.2, mats.sand, { name: 'ne-cove-shoreline', isGround: true });

  // Cozy sandy beach edge along the SE harbor cove
  addBox(5.2, 0.34, 2.2, 9.2, -0.26, 4.8, mats.sand, { name: 'se-harbor-beach', isGround: true });

  /* -------------------------------------------------------
     ZONE 1 — North-West Rail Ridge (Y = 1.8) & Peak (Y = 3.2)
     ------------------------------------------------------- */

  // Elevated grassy plateau at back-left: x: -11 to 1 (width 12), z: -11 to -5 (depth 6), Y = 1.8
  addGrassPlateau(12.0, 6.0, -5.0, 1.8, -8.0, mats.lushGrass, { name: 'nw-rail-ridge' });
  addCliffMass(11.8, 1.54, 5.8, -5.0, 1.52, -8.0, mats.cliffLight, 6);

  // Taller green-capped rocky bluff behind/above it: Y = 3.2 (x: -11.6 to -3.0, z: -12.6 to -8.6)
  addGrassPlateau(8.6, 4.0, -7.3, 3.2, -10.6, mats.emeraldGrass, { name: 'nw-rail-peak' });
  addCliffMass(8.4, 1.15, 3.8, -7.3, 2.92, -10.6, mats.cliffMid, 7);

  // Recessed dark West Stone Tunnel Portal on the cliff face at (x ≈ -8.5, y = 1.8, z = -7.5)
  buildTunnelPortal(island, mats, {
    x: -8.5,
    y: 1.8,
    z: -7.5,
    facing: 1 // Opens East (+X) toward the station & viaduct
  });

  /* -------------------------------------------------------
     ZONE 2 — Realistic 3-Arch Stone Railway Viaduct & East Tunnel (Y = 1.8)
     Spans river gorge (x: 1.0 to 7.5, z: -7.5) directly into East Tunnel (x ≈ 7.8, y = 1.8, z = -7.5)
     ------------------------------------------------------- */

  buildThreeArchViaduct(island, groundMeshes, mats, {
    startX: 1.0,
    endX: 7.5,
    z: -7.5,
    deckY: 1.8,
    baseY: -0.45,
    width: 1.95
  });

  // Subtle low-profile stone ballast bed along the NW ridge (x: -8.5 to 1.0, z: -7.5, Y = 1.8)
  addBox(9.5, 0.05, 1.35, -3.75, 1.83, -7.5, mats.viaductTrim, {
    name: 'nw-rail-ballast',
    isGround: true,
    castShadow: false
  });

  /* -------------------------------------------------------
     ZONE 3 — East Sakura Hill (Y = 3.0) & Stepping-Stone Stairs
     Separate lush cliff plateau on east (x: 7 to 13, z: -9 to -1, Y = 3.0)
     Rising cleanly ABOVE the East Tunnel (x ≈ 7.8, y = 1.8, z = -7.5)
     ------------------------------------------------------- */

  addGrassPlateau(6.0, 8.0, 10.0, 3.0, -5.0, mats.lushGrass, { name: 'east-sakura-hill' });
  addCliffMass(5.9, 2.74, 7.9, 10.0, 2.72, -5.0, mats.cliffLight, 8);

  // Recessed East Stone Tunnel Portal carved into the West cliff face of East Sakura Hill
  buildTunnelPortal(island, mats, {
    x: 7.8,
    y: 1.8,
    z: -7.5,
    facing: -1 // Opens West (-X) to receive the train off the 3-arch viaduct
  });

  // Winding stepping-stone staircase descending south from East Sakura Hill (Y = 3.0 -> Y = 0.0)
  const sakuraSteps = [
    { x: 8.6, y: 2.72, z: -0.8, w: 1.5, d: 0.85, ry: 0.08 },
    { x: 8.3, y: 2.42, z: -0.1, w: 1.5, d: 0.85, ry: 0.22 },
    { x: 7.9, y: 2.12, z: 0.55, w: 1.5, d: 0.85, ry: 0.36 },
    { x: 7.45, y: 1.82, z: 1.15, w: 1.45, d: 0.85, ry: 0.45 },
    { x: 7.0, y: 1.50, z: 1.7, w: 1.45, d: 0.85, ry: 0.48 },
    { x: 6.65, y: 1.18, z: 2.2, w: 1.45, d: 0.85, ry: 0.35 },
    { x: 6.45, y: 0.86, z: 2.65, w: 1.45, d: 0.85, ry: 0.18 },
    { x: 6.35, y: 0.54, z: 3.05, w: 1.45, d: 0.85, ry: 0.05 },
    { x: 6.35, y: 0.24, z: 3.45, w: 1.5, d: 0.85, ry: 0.0 }
  ];

  sakuraSteps.forEach((st, idx) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(st.w, st.y + 0.15, st.d), mats.plazaMid);
    mesh.position.set(st.x, (st.y - 0.15) / 2, st.z);
    mesh.rotation.y = st.ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `sakura-stair-${idx + 1}`;
    island.add(mesh);
    groundMeshes.push(mesh);
  });

  /* -------------------------------------------------------
     ZONE 4 — Mid-Left Market Terrace (Y = 1.0) & Safe Stairways
     x: -12 to -6, z: -4 to 1, Y = 1.0
     ------------------------------------------------------- */

  addGrassPlateau(6.0, 5.0, -9.0, 1.0, -1.5, mats.emeraldGrass, { name: 'west-market-terrace' });
  addCliffMass(5.9, 0.75, 4.9, -9.0, 0.72, -1.5, mats.cliffLight, 9);

  // Cobblestone market square pad inlaid on the Market Terrace (Y = 1.02)
  addBox(4.8, 0.04, 3.8, -8.8, 1.02, -1.5, mats.plazaLight, {
    name: 'market-cobble-pad',
    isGround: true,
    castShadow: false
  });
  addBox(5.1, 0.03, 4.1, -8.8, 1.01, -1.5, mats.plazaCurb, { castShadow: false });

  // Walled stone stairs leading down East from Market Terrace (Y = 1.0) to Center Plaza (Y = 0.0)
  const marketToPlazaSteps = 5;
  for (let i = 0; i < marketToPlazaSteps; i++) {
    const stepTop = 1.0 - ((i + 1) / marketToPlazaSteps) * 1.0;
    const sx = -5.85 + i * 0.34;
    if (stepTop > 0.02) {
      addBox(0.38, stepTop, 1.7, sx, stepTop, -1.5, mats.plazaLight, {
        name: `market-plaza-step-${i + 1}`,
        isGround: true
      });
    }
    // Stepped stone cheek-walls flanking the stairs
    const wallTop = Math.max(0.28, stepTop + 0.28);
    addBox(0.4, wallTop, 0.22, sx, wallTop, -2.45, mats.viaductStone);
    addBox(0.4, wallTop, 0.22, sx, wallTop, -0.55, mats.viaductStone);
  }

  // Safe stone stair + wooden railing path North from Market Terrace (Y = 1.0) up to Station Terrace (Y = 1.8)
  // Arrives at z = -5.2 (south side of the station platform, safely clear of tracks at z = -7.5)
  const marketToStationSteps = 4;
  for (let i = 0; i < marketToStationSteps; i++) {
    const stepTop = 1.0 + ((i + 1) / marketToStationSteps) * 0.8;
    const sz = -4.1 - i * 0.32;
    addBox(1.5, stepTop, 0.36, -6.5, stepTop, sz, mats.plazaLight, {
      name: `market-station-step-${i + 1}`,
      isGround: true
    });
    // Left & right safety railing posts along stairs
    addBox(0.12, 0.42, 0.12, -7.2, stepTop + 0.42, sz, mats.woodBeam);
    addBox(0.12, 0.42, 0.12, -5.8, stepTop + 0.42, sz, mats.woodBeam);
  }

  // Platform safety railing along the NW Rail Ridge south of the tracks (z = -6.55) so villagers stay off tracks
  buildSafetyRailing(island, mats.woodBeam, {
    startX: -5.4,
    endX: 0.6,
    y: 1.8,
    z: -6.55,
    posts: 6
  });

  /* -------------------------------------------------------
     ZONE 5 — Center Cobblestone Plaza (Y = 0) & SW Farm Pad (Y = 0)
     ------------------------------------------------------- */

  // Center Cobblestone Plaza: x: -4.5 to 4.5 (width 9), z: -3.5 to 4.5 (depth 8), Y = 0
  addBox(9.3, 0.03, 8.3, 0.0, 0.015, 0.5, mats.plazaCurb, { name: 'plaza-outer-curb', castShadow: false });
  addBox(8.8, 0.04, 7.8, 0.0, 0.025, 0.5, mats.plazaLight, {
    name: 'center-cobblestone-plaza',
    isGround: true,
    castShadow: false
  });

  // Multi-tone stone paver accents inside the plaza (subtle visual richness, flat Y = 0.028)
  const paverTiles = [
    [-2.6, -1.8, 1.5, 1.3, mats.plazaMid],
    [2.5, -1.6, 1.6, 1.4, mats.plazaWarm],
    [-2.4, 2.6, 1.7, 1.3, mats.plazaWarm],
    [2.3, 2.5, 1.5, 1.4, mats.plazaMid],
    [0.0, 0.6, 3.2, 3.2, mats.plazaMid]
  ];
  paverTiles.forEach(([px, pz, pw, pd, pmat], idx) => {
    addBox(pw, 0.015, pd, px, 0.03, pz, pmat, { name: `plaza-inlay-${idx}`, castShadow: false });
  });

  // Stone walkway connecting Center Plaza to the North Station stairs & River Footbridge
  addBox(2.2, 0.03, 1.6, -2.5, 0.02, -4.2, mats.plazaMid, { castShadow: false });
  addBox(1.6, 0.03, 1.4, 4.7, 0.02, 3.2, mats.plazaMid, { castShadow: false });

  // Stone staircase from Center Plaza (Y = 0) up to NW Station Terrace (Y = 1.8) at x = -2.5
  const plazaToStationSteps = 8;
  for (let i = 0; i < plazaToStationSteps; i++) {
    const stepTop = ((i + 1) / plazaToStationSteps) * 1.8;
    const sz = -4.85 - i * 0.24;
    addBox(2.0, stepTop, 0.28, -2.5, stepTop, sz, mats.plazaLight, {
      name: `plaza-station-step-${i + 1}`,
      isGround: true
    });
  }

  // South-West Farm Pad: x: -11 to -4 (width 7), z: 3 to 10 (depth 7), Y = 0
  // Connected directly by a wide opening to the SW corner of the Center Plaza (x: -4.5..-4.0, z: 3.0..4.5)
  addBox(7.2, 0.025, 7.2, -7.5, 0.012, 6.5, mats.meadowGrass, {
    name: 'sw-farm-meadow-pad',
    isGround: true,
    castShadow: false
  });
  addBox(6.2, 0.02, 6.0, -7.6, 0.02, 6.6, mats.farmSoil, {
    name: 'sw-farm-soil-pad',
    isGround: true,
    castShadow: false
  });
  // Connecting plaza-to-farm stone threshold at (x: -4.2, z: 3.75)
  addBox(1.5, 0.03, 1.7, -4.25, 0.022, 3.75, mats.plazaCurb, {
    name: 'plaza-farm-opening',
    isGround: true,
    castShadow: false
  });

  // Subtle exposed roots clinging down the South-West farm cliff edge (x: -11 to -4, z: 10.4)
  addExposedCliffRoots(island, mats.rootWood);

  /* -------------------------------------------------------
     ZONE 6 — Elevated Turquoise River, Animated Waterfall & SE Harbor Pier
     ------------------------------------------------------- */

  buildRiverAndWaterfall(island, groundMeshes, mats);
  buildHarborPier(island, groundMeshes, mats);

  /* -------------------------------------------------------
     Shoreline Foam Rings, Boulders & Perimeter Framing Trees
     ------------------------------------------------------- */

  addShorelineFoam(island, mats.foam);
  addInstancedShoreBoulders(island, mats.cliffMid);
  addInstancedPerimeterTrees(island);

  return island;
}

/* =========================================================
   Sub-Builders for Viaduct, Tunnels, River, Waterfall & Pier
   ========================================================= */

function buildTunnelPortal(parent, mats, { x, y, z, facing = 1 }) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  if (facing === -1) {
    group.rotation.y = Math.PI;
  }

  // Dark recessed tunnel cavity
  const cavity = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 1.18), mats.tunnelDark);
  cavity.position.set(-0.35, 0.57, 0);
  group.add(cavity);

  // Stone portal face frame (left pier, right pier, lintel arch)
  const leftPier = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.35, 0.34), mats.viaductStone);
  leftPier.position.set(0.05, 0.67, -0.72);
  leftPier.castShadow = true;
  leftPier.receiveShadow = true;

  const rightPier = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.35, 0.34), mats.viaductStone);
  rightPier.position.set(0.05, 0.67, 0.72);
  rightPier.castShadow = true;
  rightPier.receiveShadow = true;

  const archCrown = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.86), mats.viaductTrim);
  archCrown.position.set(0.06, 1.36, 0);
  archCrown.castShadow = true;
  archCrown.receiveShadow = true;

  const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.32), mats.plazaLight);
  keystone.position.set(0.08, 1.42, 0);

  group.add(leftPier, rightPier, archCrown, keystone);
  parent.add(group);
  return group;
}

function buildThreeArchViaduct(parent, groundMeshes, mats, { startX, endX, z, deckY, baseY, width }) {
  const viaduct = new THREE.Group();
  viaduct.name = 'three-arch-stone-viaduct';

  const totalLen = endX - startX; // 6.5
  const centerX = (startX + endX) * 0.5;
  const deckThickness = 0.28;
  const wallBottomY = baseY;
  const archTopY = deckY - deckThickness; // 1.52

  // Top railway deck slab (raycastable ground at Y = 1.8)
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(totalLen, deckThickness, width), mats.viaductStone);
  deckMesh.position.set(centerX, deckY - deckThickness / 2, z);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  deckMesh.name = 'viaduct-rail-deck';
  viaduct.add(deckMesh);
  groundMeshes.push(deckMesh);

  // Raised stone parapet curbs on both edges of the viaduct deck
  [-1, 1].forEach((side) => {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.16, 0.16), mats.viaductTrim);
    curb.position.set(centerX, deckY + 0.08, z + side * (width * 0.5 - 0.08));
    curb.castShadow = true;
    curb.receiveShadow = true;
    viaduct.add(curb);
  });

  // 4 Stone Piers creating 3 open semicircular arch spans
  const numArches = 3;
  const pierW = 0.52;
  const clearSpan = (totalLen - pierW * (numArches + 1)) / numArches; // ~1.47 each arch
  const pierH = archTopY - wallBottomY;

  for (let p = 0; p <= numArches; p++) {
    const px = startX + pierW * 0.5 + p * (clearSpan + pierW);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(pierW, pierH, width - 0.12), mats.viaductStone);
    pier.position.set(px, wallBottomY + pierH / 2, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    viaduct.add(pier);

    // Pier footing plinth at river/cove level
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.16, 0.28, width + 0.06), mats.viaductTrim);
    plinth.position.set(px, wallBottomY + 0.14, z);
    viaduct.add(plinth);
  }

  // Faceted stone arch rings & spandrel fill over each of the 3 spans
  const archRadius = clearSpan * 0.5;
  const archSpringY = archTopY - archRadius - 0.14;
  const segments = 7;

  for (let a = 0; a < numArches; a++) {
    const archCenterX = startX + pierW + clearSpan * 0.5 + a * (clearSpan + pierW);
    for (let s = 0; s < segments; s++) {
      const t0 = (s / segments) * Math.PI;
      const t1 = ((s + 1) / segments) * Math.PI;
      const tMid = (t0 + t1) * 0.5;

      const vx = archCenterX - Math.cos(tMid) * (archRadius + 0.08);
      const vy = archSpringY + Math.sin(tMid) * (archRadius + 0.08);
      const segLen = (Math.PI / segments) * (archRadius + 0.12) * 1.15;

      const voussoir = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, 0.22, width - 0.14),
        s === 3 ? mats.plazaLight : mats.viaductTrim
      );
      voussoir.position.set(vx, vy, z);
      voussoir.rotation.z = tMid - Math.PI / 2;
      voussoir.castShadow = true;
      voussoir.receiveShadow = true;
      viaduct.add(voussoir);

      // Spandrel stone fill between arch ring and deck underside
      const fillH = Math.max(0.06, archTopY - vy);
      if (fillH > 0.06) {
        const spandrel = new THREE.Mesh(
          new THREE.BoxGeometry(segLen * 0.95, fillH, width - 0.2),
          mats.viaductStone
        );
        spandrel.position.set(vx, vy + fillH * 0.5, z);
        viaduct.add(spandrel);
      }
    }
  }

  parent.add(viaduct);
  return viaduct;
}

function buildSafetyRailing(parent, woodMat, { startX, endX, y, z, posts = 6 }) {
  const group = new THREE.Group();
  const len = endX - startX;
  const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.06), woodMat);
  rail.position.set((startX + endX) * 0.5, y + 0.36, z);
  rail.castShadow = true;
  group.add(rail);

  for (let i = 0; i < posts; i++) {
    const px = startX + (i / Math.max(1, posts - 1)) * len;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), woodMat);
    post.position.set(px, y + 0.2, z);
    post.castShadow = true;
    group.add(post);
  }
  parent.add(group);
}

function buildRiverAndWaterfall(parent, groundMeshes, mats) {
  const riverGroup = new THREE.Group();
  riverGroup.name = 'elevated-turquoise-river';
  waterfallScrollMeshes = [];

  // 1. Elevated rocky spring pool behind the viaduct (Y = 0.6)
  const springBasin = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 0.55, 8), mats.cliffLight);
  springBasin.position.set(4.5, 0.42, -8.3);
  springBasin.castShadow = true;
  springBasin.receiveShadow = true;
  riverGroup.add(springBasin);

  const springWater = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.14, 8), mats.riverTurquoise);
  springWater.position.set(4.5, 0.62, -8.3);
  riverGroup.add(springWater);

  // 2. Winding turquoise river segments stepping gently from spring (Y = 0.6) to waterfall lip (Y = -0.05)
  const riverSegments = [
    // [x, y, z, w, d, rotY]
    [4.4, 0.42, -6.5, 1.8, 2.5, 0.08],
    [4.7, 0.22, -4.2, 2.0, 2.7, -0.18],
    [5.2, 0.08, -1.7, 2.1, 2.8, -0.14],
    [5.4, 0.0, 0.9, 2.1, 2.8, 0.06],
    [5.1, -0.03, 3.6, 2.1, 2.8, 0.16],
    [4.7, -0.05, 6.2, 2.0, 2.8, 0.12],
    [4.5, -0.06, 7.7, 1.9, 1.5, 0.0]
  ];

  riverSegments.forEach(([rx, ry, rz, rw, rd, rotY], idx) => {
    const waterStrip = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.12, rd), mats.riverTurquoise);
    waterStrip.position.set(rx, ry, rz);
    waterStrip.rotation.y = rotY;
    waterStrip.receiveShadow = true;
    waterStrip.name = `river-water-${idx}`;
    riverGroup.add(waterStrip);

    // Subtle animated surface ripple crest
    const ripple = new THREE.Mesh(new THREE.PlaneGeometry(rw * 0.62, rd * 0.72), mats.foam);
    ripple.rotation.x = -Math.PI / 2;
    ripple.rotation.z = rotY;
    ripple.position.set(rx, ry + 0.068, rz);
    ripple.userData.baseY = ry + 0.068;
    ripple.userData.phase = idx * 0.85;
    riverGroup.add(ripple);
    waterfallScrollMeshes.push({ mesh: ripple, kind: 'river' });
  });

  // Cozy arched wooden footbridge crossing the river at (5.3, 0.15, 3.2)
  const bridge = new THREE.Group();
  bridge.position.set(5.3, 0.04, 3.2);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.25), mats.woodDeck);
  deck.position.y = 0.12;
  deck.castShadow = true;
  deck.receiveShadow = true;
  deck.name = 'river-footbridge';
  bridge.add(deck);
  groundMeshes.push(deck);

  [-0.55, 0.55].forEach((bz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.06, 0.06), mats.woodBeam);
    rail.position.set(0, 0.44, bz);
    bridge.add(rail);
    [-0.95, 0, 0.95].forEach((bx) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.08), mats.woodBeam);
      post.position.set(bx, 0.28, bz);
      bridge.add(post);
    });
  });
  riverGroup.add(bridge);

  // 3. Animated Foamy Waterfall plunging into the ocean at (4.5, -0.5, 8.5)
  const wfGroup = new THREE.Group();
  wfGroup.name = 'animated-waterfall';

  const fallCore = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.68, 0.42), mats.riverTurquoise);
  fallCore.position.set(4.5, -0.32, 8.42);
  wfGroup.add(fallCore);

  // 3 animated white-foam waterfall streaks cascading down the rock lip
  [-0.52, 0.0, 0.52].forEach((offsetX, idx) => {
    const streak = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.66, 0.12), mats.foam);
    streak.position.set(4.5 + offsetX, -0.31, 8.62);
    streak.userData.phase = idx * 2.1;
    wfGroup.add(streak);
    waterfallScrollMeshes.push({ mesh: streak, kind: 'fall' });
  });

  // Splash foam ring at ocean impact (4.5, -0.5, 8.6)
  waterfallFoamGroup = new THREE.Group();
  waterfallFoamGroup.position.set(4.5, -0.51, 8.7);

  const splashRing = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.06, 12), mats.foam);
  waterfallFoamGroup.add(splashRing);

  const innerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 0.08, 10), mats.foam);
  innerRing.position.y = 0.02;
  waterfallFoamGroup.add(innerRing);

  wfGroup.add(waterfallFoamGroup);
  riverGroup.add(wfGroup);

  parent.add(riverGroup);
}

function updateWaterfall(elapsed) {
  for (const entry of waterfallScrollMeshes) {
    if (entry.kind === 'river') {
      const pulse = 0.35 + 0.25 * Math.sin(elapsed * 2.4 + entry.mesh.userData.phase);
      entry.mesh.scale.x = 0.88 + 0.16 * Math.sin(elapsed * 2.0 + entry.mesh.userData.phase);
      entry.mesh.material.opacity = pulse;
    } else if (entry.kind === 'fall') {
      const t = (elapsed * 2.2 + entry.mesh.userData.phase) % 1;
      entry.mesh.position.y = -0.14 - t * 0.34;
      entry.mesh.scale.y = 0.55 + Math.sin(t * Math.PI) * 0.55;
    }
  }

  if (waterfallFoamGroup) {
    const s = 0.92 + Math.sin(elapsed * 4.2) * 0.12;
    waterfallFoamGroup.scale.set(s, 1, s);
  }
}

function buildHarborPier(parent, groundMeshes, mats) {
  const harbor = new THREE.Group();
  harbor.name = 'se-wooden-harbor-pier';

  // Steps descending from East Bank (Y = 0) down to Harbor Pier (Y = -0.35)
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.7), mats.woodDeck);
  step1.position.set(8.6, -0.09, 4.45);
  step1.castShadow = true;
  step1.receiveShadow = true;
  harbor.add(step1);

  const step2 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.7), mats.woodDeck);
  step2.position.set(8.6, -0.24, 5.05);
  step2.castShadow = true;
  step2.receiveShadow = true;
  harbor.add(step2);

  // Main wooden harbor quay deck at Y = -0.35 (x: 7.2..10.6, z: 5.3..7.9)
  const mainQuay = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 2.6), mats.woodDeck);
  mainQuay.position.set(8.9, -0.42, 6.6);
  mainQuay.castShadow = true;
  mainQuay.receiveShadow = true;
  mainQuay.name = 'harbor-main-quay';
  harbor.add(mainQuay);
  groundMeshes.push(mainQuay);

  // Narrower pier jetty extending south-east toward (9, -0.35, 9) with open water beside it for a seaplane
  const jetty = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 2.7), mats.woodDeck);
  jetty.position.set(9.0, -0.42, 9.1);
  jetty.castShadow = true;
  jetty.receiveShadow = true;
  jetty.name = 'harbor-pier-jetty';
  harbor.add(jetty);
  groundMeshes.push(jetty);

  // Instanced wooden pilings & mooring bollards
  const pilings = [
    [7.35, 5.45], [8.9, 5.45], [10.45, 5.45],
    [7.35, 7.75], [10.45, 7.75],
    [8.2, 8.6], [9.8, 8.6],
    [8.2, 10.3], [9.8, 10.3]
  ];
  const pilingGeo = new THREE.CylinderGeometry(0.12, 0.14, 1.55, 7);
  const pilingInst = new THREE.InstancedMesh(pilingGeo, mats.woodBeam, pilings.length);
  pilings.forEach(([px, pz], idx) => {
    dummy.position.set(px, -0.95, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pilingInst.setMatrixAt(idx, dummy.matrix);
  });
  pilingInst.castShadow = true;
  pilingInst.receiveShadow = true;
  harbor.add(pilingInst);

  parent.add(harbor);
}

/* =========================================================
   Subtle Cliff Roots, Shoreline Foam, Boulders & Framing Trees
   ========================================================= */

function addExposedCliffRoots(parent, rootMat) {
  const rootSpots = [
    [-10.4, -0.65, 10.55, 0.18],
    [-9.1, -0.72, 10.6, -0.14],
    [-7.6, -0.68, 10.58, 0.22],
    [-6.1, -0.74, 10.55, -0.18],
    [-4.7, -0.66, 10.52, 0.12]
  ];
  const geo = new THREE.ConeGeometry(0.11, 1.15, 5);
  geo.rotateX(Math.PI); // Taper downward into cliff

  const inst = new THREE.InstancedMesh(geo, rootMat, rootSpots.length);
  rootSpots.forEach(([rx, ry, rz, rzRot], idx) => {
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(0.12, 0, rzRot);
    dummy.scale.set(1, 1, 0.7);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  });
  parent.add(inst);
}

function addShorelineFoam(parent, foamMat) {
  const westRing = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.03, 23.9), foamMat);
  westRing.position.set(-4.2, -0.53, -0.75);
  parent.add(westRing);

  const eastRing = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.03, 16.0), foamMat);
  eastRing.position.set(9.5, -0.53, -2.15);
  parent.add(eastRing);
}

function addInstancedShoreBoulders(parent, cliffMat) {
  const boulders = [
    [-13.4, -0.36, -11.6, 1.4, 0.9, 1.2, 0.4],
    [-13.6, -0.36, -2.5, 1.2, 0.85, 1.4, 1.2],
    [-13.3, -0.36, 9.8, 1.5, 0.9, 1.3, 2.1],
    [-8.2, -0.36, 11.2, 1.3, 0.75, 1.1, 0.9],
    [1.8, -0.36, 10.9, 1.2, 0.8, 1.1, 1.7],
    [6.1, -0.38, 9.6, 1.0, 0.7, 0.95, 0.5],
    [13.3, -0.36, -9.2, 1.4, 0.95, 1.2, 0.8],
    [13.5, -0.36, 0.4, 1.2, 0.85, 1.1, 2.4],
    [12.4, -0.38, 4.9, 0.95, 0.65, 0.95, 1.5]
  ];

  const geo = new THREE.DodecahedronGeometry(0.95, 0);
  const inst = new THREE.InstancedMesh(geo, cliffMat, boulders.length);
  boulders.forEach(([x, y, z, sx, sy, sz, ry], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0.14, ry, 0.08);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  });
  inst.castShadow = true;
  inst.receiveShadow = true;
  parent.add(inst);
}

function addInstancedPerimeterTrees(parent) {
  // Evergreen pines framing the NW Peak & outer cliff edges (leaving build pads open)
  const pines = [
    [-10.4, 3.2, -11.4, 1.12],
    [-8.7, 3.2, -11.8, 1.0],
    [-6.8, 3.2, -11.6, 1.18],
    [-4.8, 3.2, -11.2, 0.95],
    [11.7, 3.0, -7.8, 1.08],
    [11.8, 3.0, -2.3, 0.94],
    [-12.1, 0.0, -5.6, 0.92],
    [-12.0, 0.0, 2.2, 0.88]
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
    dummy.scale.set(s, s, s);

    dummy.position.set(x, y + 0.42 * s, z);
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
    parent.add(m);
  });

  // Pink Sakura Cherry-Blossom Trees crowning East Sakura Hill (Y = 3.0)
  const sakuras = [
    [8.2, 3.0, -4.4, 1.05],
    [11.5, 3.0, -5.2, 0.96],
    [10.8, 3.0, -1.9, 0.9]
  ];
  const crownGeo = new THREE.IcosahedronGeometry(0.76, 1);
  const sakuraMat = new THREE.MeshStandardMaterial({
    color: PALETTE.sakuraLeaf,
    roughness: 0.8,
    flatShading: true
  });
  const sTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuras.length);
  const sCrowns = new THREE.InstancedMesh(crownGeo, sakuraMat, sakuras.length);

  sakuras.forEach(([x, y, z, s], i) => {
    dummy.rotation.set(0, i * 1.3, 0);
    dummy.scale.set(s, s, s);

    dummy.position.set(x, y + 0.44 * s, z);
    dummy.updateMatrix();
    sTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.24 * s, z);
    dummy.scale.set(s * 1.08, s * 0.9, s * 1.08);
    dummy.updateMatrix();
    sCrowns.setMatrixAt(i, dummy.matrix);
  });

  [sTrunks, sCrowns].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
  });
}

/* =========================================================
   Instanced Low-Poly Drifting Horizon Clouds
   ========================================================= */

function createInstancedClouds() {
  cloudSeeds = [
    { x: -38, y: 16, z: -44, sx: 4.8, sy: 1.5, sz: 2.5, speed: 0.22 },
    { x: 18, y: 19, z: -50, sx: 5.6, sy: 1.7, sz: 2.9, speed: 0.18 },
    { x: 48, y: 15, z: -20, sx: 4.4, sy: 1.4, sz: 2.3, speed: 0.15 },
    { x: -48, y: 17, z: 14, sx: 5.0, sy: 1.5, sz: 2.6, speed: 0.2 },
    { x: 8, y: 20, z: 46, sx: 5.2, sy: 1.6, sz: 2.7, speed: 0.17 },
    { x: -24, y: 14, z: -30, sx: 3.3, sy: 1.1, sz: 1.9, speed: 0.25 }
  ];

  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: PALETTE.cloud,
    roughness: 1.0,
    metalness: 0.0,
    flatShading: true,
    transparent: true,
    opacity: 0.9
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
    if (c.x > 68) c.x = -68;

    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    targetMesh.setMatrixAt(idx, dummy.matrix);
  });

  targetMesh.instanceMatrix.needsUpdate = true;
}

/* =========================================================
   Scene Setup, Warm Golden Sun, Camera & 60 FPS Loop
   ========================================================= */

function createLighting(scene, renderer) {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 0.36;
    }
    roomEnv.dispose();
    pmrem.dispose();
  } catch (err) {
    console.warn('[Sunrail] Subtle environment map skipped:', err?.message || err);
  }

  const hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.84);
  hemiLight.position.set(0, 32, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(PALETTE.sunLight, 1.42);
  sunLight.position.set(19, 28, 15);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 75;
  sunLight.shadow.camera.left = -20;
  sunLight.shadow.camera.right = 20;
  sunLight.shadow.camera.top = 20;
  sunLight.shadow.camera.bottom = -20;
  sunLight.shadow.bias = -0.0004;
  scene.add(sunLight);
}

function frameCameraForViewport(camera) {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  camera.aspect = aspect;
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

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.skyHorizon);
  scene.fog = new THREE.Fog(PALETTE.fog, 56, 148);

  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.2, 280);
  camera.position.set(22, 19.5, 24.5);
  frameCameraForViewport(camera);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.4, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.7;
  controls.minDistance = 11;
  controls.maxDistance = 52;
  controls.minPolarAngle = 0.24;
  controls.maxPolarAngle = Math.PI * 0.455;
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN
  };
  controls.update();

  createLighting(scene, renderer);
  scene.add(createSkyDome());

  waterMesh = createOcean();
  scene.add(waterMesh);

  sparkleInstanced = createOceanSparkles();
  scene.add(sparkleInstanced);

  const groundMeshes = [];
  const islandGroup = createIslandGeography(groundMeshes);
  scene.add(islandGroup);

  cloudInstanced = createInstancedClouds();
  scene.add(cloudInstanced);

  townContext.scene = scene;
  townContext.camera = camera;
  townContext.renderer = renderer;
  townContext.controls = controls;
  townContext.islandGroup = islandGroup;
  townContext.groundMeshes = groundMeshes;
  townContext.zones = TOWN_ZONES;
  townContext.initialized = true;

  window.SunrailTown = townContext;
  window.__townZones = TOWN_ZONES;

  window.addEventListener('resize', () => {
    frameCameraForViewport(camera);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  function animate() {
    window.requestAnimationFrame(animate);
    if (document.hidden) return;

    const delta = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    updateOceanAndSparkles(elapsed);
    updateWaterfall(elapsed);
    updateClouds(delta);
    controls.update();
    renderer.render(scene, camera);
  }

  animate();
  console.info('[Sunrail] Sculpted 28x28 Miyazaki Starter Island initialized (6 zones, 3-arch viaduct, waterfall, DPR <= 2).');
  return townContext;
}
