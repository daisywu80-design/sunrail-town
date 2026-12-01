/**
 * Sunrail Town — Grand 96 x 84 Multi-Tier Miyazaki Diorama Island
 * Chapter 1, Sub-Step 4A (Scale Upgrade: 96 x 84 world units, centered at (0,0,0))
 *
 * Zones & Elevations:
 *   1. NW Train Ridge (Y = 4.5, x: -38..6, z: -36..-18) & Mountain Peak (Y = 8.0)
 *      + West Stone Tunnel Portal (-32, 4.5, -25)
 *   2. Grand 3-Arch Stone Viaduct (Y = 4.5, x: 6..26, z: -25) + East Stone Tunnel Portal (26.5, 4.5, -25)
 *      under East Sakura Hill (Y = 7.2, x: 24..42, z: -34..-6) + Winding Stone Steps
 *   3. Mid-Left Market Terrace (Y = 2.4, x: -40..-20, z: -15..3) + Plaza & Station Stairs
 *   4. Grand Center Cobblestone Plaza (Y = 0, x: -16..14, z: -12..14)
 *      + Wooden Gate to South-West Farm Valley (Y = 0, x: -38..-18, z: 8..32)
 *   5. Elevated Spring Basin (Y = 1.6), Winding Turquoise River, Footbridge,
 *      Animated Waterfall (16, -0.8, 30) & SE Wooden Harbor Pier (Y = -0.45, x: 24..40, z: 20..34)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const TOWN_ZONES = Object.freeze({
  islandFootprint: { width: 96, depth: 84, center: { x: 0, y: 0, z: 0 } },
  nwTrainRidge: {
    id: 'nw_train_ridge',
    label: 'North-West Train Ridge & Mountain Peak',
    bounds: { minX: -38, maxX: 6, minZ: -36, maxZ: -18 },
    y: 4.5,
    anchor: { x: -12, y: 4.5, z: -21 },
    trackZ: -25,
    westTunnel: { x: -32, y: 4.5, z: -25 },
    peakY: 8.0,
    peakAnchor: { x: -28, y: 8.0, z: -34 }
  },
  viaductAndEastHill: {
    id: 'viaduct_east_sakura_hill',
    label: 'Grand 3-Arch Stone Viaduct, East Tunnel & East Sakura Hill',
    viaductBounds: { minX: 6, maxX: 26, z: -25, y: 4.5 },
    eastTunnel: { x: 26.5, y: 4.5, z: -25 },
    eastHillBounds: { minX: 24, maxX: 42, minZ: -34, maxZ: -6 },
    eastHillY: 7.2,
    eastHillAnchor: { x: 33, y: 7.2, z: -19 },
    stairsTop: { x: 29, y: 7.2, z: -6 },
    stairsBottom: { x: 23, y: 0.0, z: 9 }
  },
  westMarketTerrace: {
    id: 'west_market_terrace',
    label: 'Mid-Left Market Terrace',
    bounds: { minX: -40, maxX: -20, minZ: -15, maxZ: 3 },
    y: 2.4,
    anchor: { x: -30, y: 2.4, z: -6 },
    plazaStairs: { x: -18, y: 1.2, z: -5 },
    stationStairs: { x: -24, y: 3.45, z: -16.5 }
  },
  centerPlaza: {
    id: 'center_plaza',
    label: 'Grand Center Cobblestone Plaza',
    bounds: { minX: -16, maxX: 14, minZ: -12, maxZ: 14 },
    y: 0.0,
    anchor: { x: -1, y: 0.0, z: 1 },
    fountainSpot: { x: -1, y: 0.05, z: 2 },
    clocktowerSpot: { x: 5.5, y: 0.05, z: -7.5 },
    farmGate: { x: -17, y: 0.0, z: 11 }
  },
  swFarmValley: {
    id: 'sw_farm_valley',
    label: 'South-West Farm Valley',
    bounds: { minX: -38, maxX: -18, minZ: 8, maxZ: 32 },
    y: 0.0,
    anchor: { x: -28, y: 0.0, z: 20 }
  },
  riverAndHarbor: {
    id: 'river_waterfall_harbor',
    label: 'Turquoise River, Waterfall & SE Harbor Pier',
    springBasin: { x: 16, y: 1.6, z: -30 },
    footbridge: { x: 18.2, y: 0.35, z: 9.2 },
    waterfallLip: { x: 16, y: -0.05, z: 28.8 },
    waterfallSplash: { x: 16, y: -0.8, z: 30 },
    pierBounds: { minX: 24, maxX: 40, minZ: 20, maxZ: 34 },
    pierY: -0.45,
    pierTip: { x: 38, y: -0.45, z: 31 },
    seaplaneBay: { x: 45, y: -0.8, z: 30 }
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
  skyZenith: 0x3596e0,
  skyHorizon: 0xbde9fc,
  fog: 0xa9def5,
  sunLight: 0xfff2d4,
  hemiSky: 0xa6e1ff,
  hemiGround: 0x749a52,

  emeraldGrass: 0x83c251,
  lushGrass: 0x94d15d,
  meadowGrass: 0x73b046,
  farmSoil: 0xa67a4e,
  farmFurrow: 0x8d633c,

  cliffLight: 0xa18f7b,
  cliffMid: 0x887866,
  cliffDark: 0x6b5d4f,
  rootWood: 0x6a472e,

  sand: 0xecd59d,
  plazaLight: 0xe2d5c1,
  plazaMid: 0xd3c4ac,
  plazaWarm: 0xc8b59a,
  plazaCurb: 0xb29f85,

  viaductStone: 0xc5b8a4,
  viaductTrim: 0xa99b86,
  tunnelDark: 0x151a21,

  woodDeck: 0xa97648,
  woodBeam: 0x7b5231,
  woodWarm: 0x94633a,

  oceanDeep: 0x1d86ab,
  riverTurquoise: 0x34bed0,
  foam: 0xecfbff,

  pineLeaf: 0x458b50,
  roundLeaf: 0x6fb24a,
  sakuraLeaf: 0xf4a6c1,
  trunk: 0x7a5438,
  cloud: 0xffffff
});

let waterMesh = null;
let waterBasePositions = null;
let sparkleInstanced = null;
let sparkleSeeds = [];
let animatedWaterEffects = [];
let waterfallSplashGroup = null;
let cloudInstanced = null;
let cloudSeeds = [];
const clock = new THREE.Clock();
const dummy = new THREE.Object3D();

/* =========================================================
   Organic Polygon Cliff & Overhanging Grass Cap Builder
   ========================================================= */

function subdividePolygon(points, maxSegLen = 5.0) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % n];
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / maxSegLen));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  }
  return out;
}

function makeShapeFromXZ(points) {
  // Shape (sx, sy) rotated -PI/2 around X maps (sx, sy, ez) -> (sx, +ez, -sy)
  // Passing (x, -z) maps cleanly to exact world (x, +ez, z).
  const shape = new THREE.Shape();
  points.forEach(([x, z], idx) => {
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function createOrganicCliffGeometry(pointsXZ, topY, bottomY, seed = 1, flareStrength = 0.085) {
  const pts = subdividePolygon(pointsXZ, 5.2);
  let cx = 0;
  let cz = 0;
  pts.forEach(([x, z]) => { cx += x; cz += z; });
  cx /= pts.length;
  cz /= pts.length;

  const height = Math.max(0.5, topY - bottomY);
  const stepsY = Math.max(2, Math.min(5, Math.round(height / 2.2)));
  const shape = makeShapeFromXZ(pts);

  const rawGeo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: stepsY,
    bevelEnabled: false,
    curveSegments: 1
  });
  rawGeo.rotateX(-Math.PI / 2);
  rawGeo.translate(0, bottomY, 0);

  const pos = rawGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);

    const tY = THREE.MathUtils.clamp((topY - vy) / height, 0, 1); // 0 at top, 1 at bottom
    const dx = vx - cx;
    const dz = vz - cz;
    const dist = Math.hypot(dx, dz) || 1;

    // Taper outward toward ocean floor + faceted rock crags along cliff sides
    const flare = 1 + tY * flareStrength;
    const crag =
      (Math.sin(vx * 0.24 + vy * 0.65 + seed * 3.1) * 0.55 +
        Math.cos(vz * 0.22 - vy * 0.52 + seed * 1.9) * 0.55) *
      (0.35 + tY * 0.65);

    const nx = cx + dx * flare + (dx / dist) * crag;
    const nz = cz + dz * flare + (dz / dist) * crag;
    pos.setXYZ(i, nx, vy, nz);
  }

  const faceted = rawGeo.toNonIndexed();
  rawGeo.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

function createOverhangingGrassCap(pointsXZ, topY, capThickness = 0.62, overhang = 0.55) {
  const pts = subdividePolygon(pointsXZ, 5.5);
  const shape = makeShapeFromXZ(pts);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.25, capThickness - 0.16),
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: overhang,
    bevelSegments: 1,
    curveSegments: 1
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  // Pin flat top face to exact topY for crisp raycasting & alignment
  geo.translate(0, topY - geo.boundingBox.max.y, 0);

  const faceted = geo.toNonIndexed();
  geo.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

/* =========================================================
   Saturated Azure Sky Dome & Sparkling 600x600 Ocean
   ========================================================= */

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(420, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(PALETTE.skyZenith) },
      bottomColor: { value: new THREE.Color(PALETTE.skyHorizon) },
      offset: { value: 38 },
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

function createOcean() {
  const geo = new THREE.PlaneGeometry(600, 600, 52, 52);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  waterBasePositions = new Float32Array(pos.array.length);
  waterBasePositions.set(pos.array);

  const mat = new THREE.MeshStandardMaterial({
    color: PALETTE.oceanDeep,
    roughness: 0.24,
    metalness: 0.08,
    flatShading: true,
    transparent: true,
    opacity: 0.94
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.92;
  mesh.receiveShadow = true;
  mesh.name = 'ocean-water';
  return mesh;
}

function createOceanSparkles() {
  sparkleSeeds = [];
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2 + (i % 7) * 0.17;
    const radius = 52 + (i % 11) * 10.5;
    sparkleSeeds.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius * 0.9,
      phase: i * 0.67,
      speed: 1.5 + (i % 5) * 0.3
    });
  }

  const geo = new THREE.OctahedronGeometry(0.45, 0);
  geo.scale(1.8, 0.2, 1.0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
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
        Math.sin(x * 0.055 + elapsed * 1.05) * 0.16 +
        Math.cos(z * 0.05 + elapsed * 0.85) * 0.13;
    }
    pos.needsUpdate = true;
  }

  if (sparkleInstanced) {
    sparkleSeeds.forEach((s, idx) => {
      const pulse = Math.max(0, Math.sin(elapsed * s.speed + s.phase));
      const scale = pulse * pulse * 1.15;
      dummy.position.set(s.x, -0.78, s.z);
      dummy.rotation.set(0, s.phase, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      sparkleInstanced.setMatrixAt(idx, dummy.matrix);
    });
    sparkleInstanced.instanceMatrix.needsUpdate = true;
  }
}

/* =========================================================
   Build All 5 Grand Zones of the 96 x 84 Starter Island
   ========================================================= */

function createIslandGeography(groundMeshes) {
  const island = new THREE.Group();
  island.name = 'starter-island-96x84';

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
    woodWarm: new THREE.MeshStandardMaterial({ color: PALETTE.woodWarm, roughness: 0.88, flatShading: true }),
    riverTurquoise: new THREE.MeshStandardMaterial({
      color: PALETTE.riverTurquoise,
      roughness: 0.22,
      metalness: 0.06,
      flatShading: true,
      transparent: true,
      opacity: 0.9
    }),
    foam: new THREE.MeshBasicMaterial({ color: PALETTE.foam, transparent: true, opacity: 0.56 })
  };

  function addPlateau(pointsXZ, topY, bottomY, grassMat, cliffMat, {
    name = '',
    seed = 1,
    overhang = 0.55,
    capThickness = 0.65,
    flare = 0.085,
    isGround = true
  } = {}) {
    const cliff = new THREE.Mesh(
      createOrganicCliffGeometry(pointsXZ, topY - capThickness * 0.72, bottomY, seed, flare),
      cliffMat
    );
    cliff.castShadow = true;
    cliff.receiveShadow = true;
    island.add(cliff);

    const cap = new THREE.Mesh(
      createOverhangingGrassCap(pointsXZ, topY, capThickness, overhang),
      grassMat
    );
    cap.castShadow = true;
    cap.receiveShadow = true;
    if (name) cap.name = name;
    island.add(cap);
    if (isGround) groundMeshes.push(cap);
    return cap;
  }

  function addBox(w, h, d, x, topY, z, mat, { name = '', isGround = false, castShadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, topY - h / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (name) mesh.name = name;
    island.add(mesh);
    if (isGround) groundMeshes.push(mesh);
    return mesh;
  }

  /* -------------------------------------------------------
     ORGANIC MAIN ISLAND BASE (Y = 0.0, ~96 x 84 sculpted footprint)
     Split cleanly along the east river gorge & carved for the NE cove + SE harbor bay
     ------------------------------------------------------- */

  // Main West + Central landmass (X: -46..+15, Z: -40..+36)
  const mainWestPoly = [
    [-40, -37], [-24, -40], [-6, -39], [7, -36],
    [10, -24], [11, -15], [14.5, -8], [15.5, 4],
    [14.5, 16], [12.5, 29], [6, 33], [-6, 35],
    [-21, 35], [-36, 34], [-42, 26], [-44, 12],
    [-45, -4], [-44, -22]
  ];
  addPlateau(mainWestPoly, 0.0, -5.2, mats.emeraldGrass, mats.cliffMid, {
    name: 'island-main-west-central',
    seed: 1,
    overhang: 0.7,
    capThickness: 0.72,
    flare: 0.09
  });

  // East Bank landmass (East Sakura Hill base + southern bank down to Harbor Cove: X: +21..+45, Z: -36..+22)
  const mainEastPoly = [
    [25, -35], [37, -35], [44, -26], [45, -12],
    [43, 2], [38, 15], [32, 20.5], [24, 21.5],
    [20.5, 15], [22, 4], [21.5, -8], [23.5, -20]
  ];
  addPlateau(mainEastPoly, 0.0, -5.2, mats.emeraldGrass, mats.cliffMid, {
    name: 'island-main-east-bank',
    seed: 2,
    overhang: 0.65,
    capThickness: 0.72,
    flare: 0.09
  });

  // Submerged rocky river gorge floor linking the viaduct cove to the waterfall mouth
  const gorgeBed = new THREE.Mesh(
    createOrganicCliffGeometry([
      [8, -33], [26, -33], [25, 18], [21, 31], [11, 31], [12, 16], [9, -12]
    ], -1.05, -5.0, 3, 0.06),
    mats.cliffDark
  );
  gorgeBed.receiveShadow = true;
  island.add(gorgeBed);

  // Sandy beach cove on the North-East shore beneath the 3-arch viaduct
  const neCovePoly = [
    [7, -27], [24, -27], [24, -17], [19, -13], [11, -14], [7, -19]
  ];
  const neBeach = new THREE.Mesh(
    createOverhangingGrassCap(neCovePoly, -0.32, 0.65, 0.4),
    mats.sand
  );
  neBeach.receiveShadow = true;
  neBeach.name = 'ne-viaduct-sandy-cove';
  island.add(neBeach);
  groundMeshes.push(neBeach);

  // Sandy beach shelf along the SE harbor cove
  const seBeachPoly = [[22, 17], [36, 16], [39, 21], [32, 24], [23, 23]];
  const seBeach = new THREE.Mesh(
    createOverhangingGrassCap(seBeachPoly, -0.35, 0.6, 0.35),
    mats.sand
  );
  seBeach.receiveShadow = true;
  seBeach.name = 'se-harbor-beach';
  island.add(seBeach);
  groundMeshes.push(seBeach);

  /* -------------------------------------------------------
     ZONE 1 — North-West Train Ridge (Y = 4.5) & Mountain Peak (Y = 8.0)
     Bounds: x: -38 to 6, z: -36 to -18, Y = 4.5 | West Tunnel: (-32, 4.5, -25)
     ------------------------------------------------------- */

  const nwRidgePoly = [
    [-39, -36], [-18, -37.5], [4, -36], [7, -31],
    [6.5, -22], [5, -17.8], [-12, -17.5], [-29, -17.8],
    [-38.5, -19.5], [-40, -28]
  ];
  addPlateau(nwRidgePoly, 4.5, -0.2, mats.lushGrass, mats.cliffLight, {
    name: 'nw-train-ridge',
    seed: 4,
    overhang: 0.55,
    capThickness: 0.65,
    flare: 0.08
  });

  // Tall Mountain Peak (Y = 8.0) wrapping behind the station AND enclosing the West Tunnel at x = -32, z = -25
  const nwPeakPoly = [
    [-41, -38], [-26, -40], [-10, -38.5], [-6, -32.5],
    [-16, -29.5], [-29.5, -29.5], [-32.2, -27.2],
    [-32.4, -22.2], [-37.5, -20.5], [-41.5, -27]
  ];
  addPlateau(nwPeakPoly, 8.0, 4.0, mats.emeraldGrass, mats.cliffMid, {
    name: 'nw-mountain-peak',
    seed: 5,
    overhang: 0.5,
    capThickness: 0.65,
    flare: 0.075
  });

  // Recessed dark West Stone Tunnel Portal at (-32, 4.5, -25) opening East (+X)
  buildTunnelPortal(island, mats, { x: -32, y: 4.5, z: -25, facing: 1 });

  // Rail ballast gravel bed along z = -25 from West Tunnel (-32) to Viaduct Start (6)
  addBox(38.4, 0.12, 3.8, -13, 4.58, -25, mats.viaductTrim, {
    name: 'nw-rail-ballast',
    isGround: true,
    castShadow: false
  });

  // Wooden safety railing south of the train tracks so station visitors stay clear of the line
  buildSafetyRailing(island, mats.woodBeam, {
    startX: -27,
    endX: 4.5,
    y: 4.5,
    z: -21.8,
    posts: 11
  });

  /* -------------------------------------------------------
     ZONE 2 — Grand 3-Arch Stone Viaduct (Y = 4.5, x: 6..26, z: -25),
     East Tunnel (26.5, 4.5, -25) & East Sakura Hill (Y = 7.2, x: 24..42, z: -34..-6)
     ------------------------------------------------------- */

  buildGrandThreeArchViaduct(island, groundMeshes, mats, {
    startX: 6.0,
    endX: 26.5,
    z: -25.0,
    deckY: 4.5,
    baseY: -0.95,
    width: 4.8
  });

  // East Sakura Hill (Y = 7.2, x: 24..42, z: -34..-6) rising cleanly ABOVE the East Tunnel
  const eastHillPoly = [
    [27, -34], [38, -33.5], [43, -25], [43, -13],
    [39, -6], [30, -5.5], [24.2, -9], [23.8, -17.5],
    [26.2, -22.2], [26.2, -28]
  ];
  addPlateau(eastHillPoly, 7.2, -0.2, mats.lushGrass, mats.cliffLight, {
    name: 'east-sakura-hill',
    seed: 6,
    overhang: 0.55,
    capThickness: 0.65,
    flare: 0.08
  });

  // Matching East Stone Tunnel Portal at (26.5, 4.5, -25) opening West (-X) under East Sakura Hill
  buildTunnelPortal(island, mats, { x: 26.5, y: 4.5, z: -25, facing: -1 });

  // Winding stone staircase descending south from East Sakura Hill (Y = 7.2 -> Y = 0.0) toward the river footbridge
  const eastStairCount = 15;
  for (let i = 0; i < eastStairCount; i++) {
    const t = (i + 1) / eastStairCount;
    const stepTop = 7.2 * (1 - t);
    if (stepTop <= 0.08) continue;
    const angleCurve = Math.sin(t * Math.PI) * 3.2;
    const sx = THREE.MathUtils.lerp(29.2, 22.8, t) + angleCurve * 0.55;
    const sz = THREE.MathUtils.lerp(-5.6, 8.8, t);
    const ry = Math.atan2(6.4, 14.4) * 0.45 * Math.cos(t * Math.PI * 0.8);

    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, stepTop + 0.35, 1.35), mats.plazaMid);
    stepMesh.position.set(sx, (stepTop - 0.35) * 0.5, sz);
    stepMesh.rotation.y = ry;
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    stepMesh.name = `east-hill-stair-${i + 1}`;
    island.add(stepMesh);
    groundMeshes.push(stepMesh);
  }

  /* -------------------------------------------------------
     ZONE 3 — Mid-Left Market Terrace (Y = 2.4, x: -40..-20, z: -15..3)
     ------------------------------------------------------- */

  const marketPoly = [
    [-40, -15], [-21, -15.2], [-19.5, -10], [-19.8, 2.5],
    [-26, 3.8], [-38, 3.2], [-41.5, -4], [-41, -11]
  ];
  addPlateau(marketPoly, 2.4, -0.2, mats.emeraldGrass, mats.cliffLight, {
    name: 'west-market-terrace',
    seed: 7,
    overhang: 0.48,
    capThickness: 0.58,
    flare: 0.075
  });

  // Inlaid cobblestone square on Market Terrace (Y = 2.45)
  addBox(16.6, 0.08, 13.8, -30, 2.44, -6, mats.plazaCurb, { castShadow: false });
  addBox(15.6, 0.08, 12.8, -30, 2.47, -6, mats.plazaLight, {
    name: 'market-cobble-pad',
    isGround: true,
    castShadow: false
  });

  // Wide walled stone stairs descending East from Market Terrace (Y = 2.4 -> Y = 0) into Center Plaza
  const marketPlazaSteps = 7;
  for (let i = 0; i < marketPlazaSteps; i++) {
    const stepTop = 2.4 * (1 - (i + 1) / marketPlazaSteps);
    const sx = -19.6 + i * 0.62;
    if (stepTop > 0.05) {
      addBox(0.7, stepTop, 4.4, sx, stepTop, -5.0, mats.plazaLight, {
        name: `market-plaza-step-${i + 1}`,
        isGround: true
      });
    }
    const wallTop = Math.max(0.65, stepTop + 0.65);
    addBox(0.74, wallTop, 0.45, sx, wallTop, -7.45, mats.viaductStone);
    addBox(0.74, wallTop, 0.45, sx, wallTop, -2.55, mats.viaductStone);
  }

  // Safe stone stairs + wooden railing climbing North from Market Terrace (Y = 2.4 -> Y = 4.5) up to Station Terrace
  const marketStationSteps = 6;
  for (let i = 0; i < marketStationSteps; i++) {
    const stepTop = 2.4 + ((i + 1) / marketStationSteps) * 2.1;
    const sz = -15.3 - i * 0.56;
    addBox(3.4, stepTop, 0.64, -24.5, stepTop, sz, mats.plazaLight, {
      name: `market-station-step-${i + 1}`,
      isGround: true
    });
    // Left & right timber railing posts
    addBox(0.22, 0.85, 0.22, -26.1, stepTop + 0.85, sz, mats.woodBeam);
    addBox(0.22, 0.85, 0.22, -22.9, stepTop + 0.85, sz, mats.woodBeam);
  }

  /* -------------------------------------------------------
     ZONE 4 — Grand Center Cobblestone Plaza (Y = 0, x: -16..14, z: -12..14)
     + Wooden Gate Opening to SW Farm Valley (Y = 0, x: -38..-18, z: 8..32)
     ------------------------------------------------------- */

  // Outer curb & grand multi-tone stone plaza pad (30 x 26)
  addBox(31.2, 0.08, 27.2, -1, 0.03, 1, mats.plazaCurb, { name: 'plaza-outer-curb', castShadow: false });
  addBox(29.8, 0.08, 25.8, -1, 0.06, 1, mats.plazaLight, {
    name: 'center-cobblestone-plaza',
    isGround: true,
    castShadow: false
  });

  // Subtle multi-tone paver zones & central circular fountain court inlay
  const plazaInlays = [
    [-9.5, -6.5, 9.5, 7.5, mats.plazaMid],
    [7.2, -6.2, 9.8, 8.0, mats.plazaWarm],
    [-9.0, 8.2, 10.0, 7.2, mats.plazaWarm],
    [7.4, 8.0, 9.2, 7.6, mats.plazaMid]
  ];
  plazaInlays.forEach(([px, pz, pw, pd, pmat], idx) => {
    addBox(pw, 0.04, pd, px, 0.08, pz, pmat, { name: `plaza-inlay-${idx}`, castShadow: false });
  });

  const courtRing = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 6.0, 0.07, 16), mats.plazaCurb);
  courtRing.position.set(-1, 0.055, 2);
  courtRing.receiveShadow = true;
  island.add(courtRing);

  const courtCenter = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.1, 0.08, 16), mats.plazaMid);
  courtCenter.position.set(-1, 0.065, 2);
  courtCenter.receiveShadow = true;
  island.add(courtCenter);

  // Grand stone staircase climbing North from Center Plaza (Y = 0 -> Y = 4.5) to NW Train Station Ridge
  const plazaStationSteps = 10;
  for (let i = 0; i < plazaStationSteps; i++) {
    const stepTop = ((i + 1) / plazaStationSteps) * 4.5;
    const sz = -12.4 - i * 0.6;
    addBox(4.8, stepTop, 0.68, -6.0, stepTop, sz, mats.plazaLight, {
      name: `plaza-station-step-${i + 1}`,
      isGround: true
    });
    const wallTop = stepTop + 0.65;
    addBox(0.45, wallTop, 0.72, -8.65, wallTop, sz, mats.viaductStone);
    addBox(0.45, wallTop, 0.72, -3.35, wallTop, sz, mats.viaductStone);
  }

  // Wide flat South-West Farm Valley (Y = 0, x: -38..-18, z: 8..32)
  addBox(21.4, 0.06, 25.0, -28, 0.025, 20, mats.meadowGrass, {
    name: 'sw-farm-valley-grass',
    isGround: true,
    castShadow: false
  });
  addBox(18.0, 0.06, 21.2, -28.4, 0.05, 20.4, mats.farmSoil, {
    name: 'sw-farm-valley-soil',
    isGround: true,
    castShadow: false
  });

  // Subtle dirt path connecting SW Plaza opening through a cozy wooden farm gate into the Farm Valley
  addBox(6.0, 0.06, 4.4, -17.4, 0.055, 11.2, mats.plazaWarm, {
    name: 'plaza-farm-path',
    isGround: true,
    castShadow: false
  });
  buildWoodenFarmGate(island, mats, { x: -17.2, y: 0.0, z: 11.2 });

  // Exposed tree roots clinging along the South-West farm cliff edge (x: -38..-18, z ≈ 34.5)
  addExposedCliffRoots(island, mats.rootWood);

  /* -------------------------------------------------------
     ZONE 5 — Spring Basin, Winding Turquoise River, Animated Waterfall & SE Harbor Pier
     ------------------------------------------------------- */

  buildRiverAndWaterfall(island, groundMeshes, mats);
  buildHarborPier(island, groundMeshes, mats);

  /* -------------------------------------------------------
     Organic Shoreline Foam, Boulders & Framing Perimeter Trees
     ------------------------------------------------------- */

  addShorelineFoam(island, mats.foam, mainWestPoly, mainEastPoly);
  addInstancedShoreBoulders(island, mats.cliffMid);
  addInstancedPerimeterTrees(island);

  return island;
}

/* =========================================================
   Sub-Builders: Viaduct, Tunnels, Farm Gate, River, Waterfall & Pier
   ========================================================= */

function buildTunnelPortal(parent, mats, { x, y, z, facing = 1 }) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  if (facing === -1) group.rotation.y = Math.PI;

  // Deep dark recessed tunnel cavity
  const cavity = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.0, 3.3), mats.tunnelDark);
  cavity.position.set(-1.1, 1.5, 0);
  group.add(cavity);

  // Heavy masonry side piers & keystone arch lintel
  const leftPier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.5, 0.95), mats.viaductStone);
  leftPier.position.set(0.1, 1.75, -2.05);
  leftPier.castShadow = true;
  leftPier.receiveShadow = true;

  const rightPier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.5, 0.95), mats.viaductStone);
  rightPier.position.set(0.1, 1.75, 2.05);
  rightPier.castShadow = true;
  rightPier.receiveShadow = true;

  const archCrown = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 5.2), mats.viaductTrim);
  archCrown.position.set(0.14, 3.55, 0);
  archCrown.castShadow = true;
  archCrown.receiveShadow = true;

  const keystone = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.95), mats.plazaLight);
  keystone.position.set(0.22, 3.75, 0);

  group.add(leftPier, rightPier, archCrown, keystone);
  parent.add(group);
  return group;
}

function buildGrandThreeArchViaduct(parent, groundMeshes, mats, { startX, endX, z, deckY, baseY, width }) {
  const viaduct = new THREE.Group();
  viaduct.name = 'grand-3-arch-stone-viaduct';

  const totalLen = endX - startX; // 20.5
  const centerX = (startX + endX) * 0.5;
  const deckThickness = 0.7;
  const archTopY = deckY - deckThickness; // 3.8

  // Top railway deck slab (raycastable ground at exact Y = 4.5)
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(totalLen, deckThickness, width), mats.viaductStone);
  deckMesh.position.set(centerX, deckY - deckThickness * 0.5, z);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  deckMesh.name = 'viaduct-rail-deck';
  viaduct.add(deckMesh);
  groundMeshes.push(deckMesh);

  // Raised stone parapet walls on both sides of the viaduct deck
  [-1, 1].forEach((side) => {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.45, 0.42), mats.viaductTrim);
    curb.position.set(centerX, deckY + 0.225, z + side * (width * 0.5 - 0.21));
    curb.castShadow = true;
    curb.receiveShadow = true;
    viaduct.add(curb);
  });

  // 4 Massive Stone Piers framing 3 Wide Semicircular Arches
  const numArches = 3;
  const pierW = 1.65;
  const clearSpan = (totalLen - pierW * (numArches + 1)) / numArches; // ~4.63 per arch
  const pierH = archTopY - baseY;

  for (let p = 0; p <= numArches; p++) {
    const px = startX + pierW * 0.5 + p * (clearSpan + pierW);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(pierW, pierH, width - 0.3), mats.viaductStone);
    pier.position.set(px, baseY + pierH * 0.5, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    viaduct.add(pier);

    // Cutwater stone footing plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.55, 0.9, width + 0.35), mats.viaductTrim);
    plinth.position.set(px, baseY + 0.45, z);
    viaduct.add(plinth);
  }

  // Faceted stone arch rings & spandrels over each span
  const archRadius = clearSpan * 0.5;
  const archSpringY = archTopY - archRadius - 0.3;
  const segments = 9;

  for (let a = 0; a < numArches; a++) {
    const archCenterX = startX + pierW + clearSpan * 0.5 + a * (clearSpan + pierW);
    for (let s = 0; s < segments; s++) {
      const tMid = ((s + 0.5) / segments) * Math.PI;
      const vx = archCenterX - Math.cos(tMid) * (archRadius + 0.22);
      const vy = archSpringY + Math.sin(tMid) * (archRadius + 0.22);
      const segLen = (Math.PI / segments) * (archRadius + 0.35) * 1.16;

      const voussoir = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, 0.58, width - 0.32),
        s === 4 ? mats.plazaLight : mats.viaductTrim
      );
      voussoir.position.set(vx, vy, z);
      voussoir.rotation.z = tMid - Math.PI / 2;
      voussoir.castShadow = true;
      voussoir.receiveShadow = true;
      viaduct.add(voussoir);

      const fillH = Math.max(0.12, archTopY - vy);
      if (fillH > 0.14) {
        const spandrel = new THREE.Mesh(
          new THREE.BoxGeometry(segLen * 0.96, fillH, width - 0.45),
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

function buildSafetyRailing(parent, woodMat, { startX, endX, y, z, posts = 10 }) {
  const group = new THREE.Group();
  const len = endX - startX;
  const midX = (startX + endX) * 0.5;

  const topRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.14), woodMat);
  topRail.position.set(midX, y + 0.82, z);
  topRail.castShadow = true;
  group.add(topRail);

  const midRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.1), woodMat);
  midRail.position.set(midX, y + 0.45, z);
  group.add(midRail);

  for (let i = 0; i < posts; i++) {
    const px = startX + (i / Math.max(1, posts - 1)) * len;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.18), woodMat);
    post.position.set(px, y + 0.475, z);
    post.castShadow = true;
    group.add(post);
  }
  parent.add(group);
}

function buildWoodenFarmGate(parent, mats, { x, y, z }) {
  const gate = new THREE.Group();
  gate.position.set(x, y, z);

  // Two stout timber gateposts framing the wide plaza-to-farm entrance
  [-2.35, 2.35].forEach((oz) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.6, 0.42), mats.woodBeam);
    post.position.set(0, 1.3, oz);
    post.castShadow = true;
    post.receiveShadow = true;
    gate.add(post);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.56), mats.woodDeck);
    cap.position.set(0, 2.65, oz);
    gate.add(cap);
  });

  // Overhead rustic crossbeam
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 5.4), mats.woodWarm);
  beam.position.set(0, 2.45, 0);
  beam.castShadow = true;
  gate.add(beam);

  // Short flanking fence wing segments inviting players into the SW Farm Valley
  [-3.8, 3.8].forEach((oz) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.25, 0.28), mats.woodBeam);
    post.position.set(0, 0.625, oz);
    post.castShadow = true;
    gate.add(post);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 2.9), mats.woodDeck);
    rail.position.set(0, 0.9, oz - Math.sign(oz) * 0.72);
    gate.add(rail);
  });

  parent.add(gate);
}

function buildRiverAndWaterfall(parent, groundMeshes, mats) {
  const river = new THREE.Group();
  river.name = 'turquoise-river-and-waterfall';
  animatedWaterEffects = [];

  // 1. Elevated rocky spring basin behind the viaduct (Y = 1.6 at x = 16, z = -30)
  const basinRock = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.6, 2.2, 10), mats.cliffLight);
  basinRock.position.set(16, 0.65, -30);
  basinRock.castShadow = true;
  basinRock.receiveShadow = true;
  river.add(basinRock);

  const springPool = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.24, 10), mats.riverTurquoise);
  springPool.position.set(16, 1.65, -30);
  river.add(springPool);

  // Small frothy cascade spilling south from spring basin (Y = 1.6 -> 0.7) beneath viaduct
  const upperSpill = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.05, 0.9), mats.riverTurquoise);
  upperSpill.position.set(16.2, 1.1, -25.4);
  river.add(upperSpill);

  const upperFoam = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.95, 0.25), mats.foam);
  upperFoam.position.set(16.2, 1.12, -24.9);
  upperFoam.userData.phase = 0.5;
  river.add(upperFoam);
  animatedWaterEffects.push({ mesh: upperFoam, kind: 'cascade', baseY: 1.12 });

  // 2. Winding turquoise river channel curving south-east between Plaza & East Hill
  const riverSegments = [
    // [x, y, z, width, length, rotY]
    [16.2, 0.68, -21.5, 6.2, 7.6, -0.08],
    [17.4, 0.38, -14.2, 6.8, 8.2, -0.18],
    [18.6, 0.16, -6.5, 7.0, 8.6, -0.06],
    [18.8, 0.04, 1.5, 7.0, 8.8, 0.06],
    [18.2, -0.02, 9.6, 6.8, 8.8, 0.14],
    [17.1, -0.05, 17.6, 6.6, 8.8, 0.14],
    [16.2, -0.08, 25.0, 6.2, 7.8, 0.06]
  ];

  riverSegments.forEach(([rx, ry, rz, rw, rd, rotY], idx) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.26, rd), mats.riverTurquoise);
    strip.position.set(rx, ry, rz);
    strip.rotation.y = rotY;
    strip.receiveShadow = true;
    strip.name = `river-water-${idx}`;
    river.add(strip);

    const ripple = new THREE.Mesh(new THREE.PlaneGeometry(rw * 0.58, rd * 0.72), mats.foam);
    ripple.rotation.x = -Math.PI / 2;
    ripple.rotation.z = rotY;
    ripple.position.set(rx, ry + 0.145, rz);
    ripple.userData.phase = idx * 0.9;
    river.add(ripple);
    animatedWaterEffects.push({ mesh: ripple, kind: 'river' });
  });

  // Cozy arched wooden footbridge crossing the river at (18.2, 0.35, 9.2)
  const bridge = new THREE.Group();
  bridge.position.set(18.2, 0.05, 9.2);
  bridge.rotation.y = 0.08;

  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.3, 3.4), mats.woodDeck);
  bridgeDeck.position.y = 0.32;
  bridgeDeck.castShadow = true;
  bridgeDeck.receiveShadow = true;
  bridgeDeck.name = 'river-footbridge';
  bridge.add(bridgeDeck);
  groundMeshes.push(bridgeDeck);

  [-1.55, 1.55].forEach((bz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.14, 0.14), mats.woodBeam);
    rail.position.set(0, 1.12, bz);
    rail.castShadow = true;
    bridge.add(rail);
    [-3.9, -1.95, 0, 1.95, 3.9].forEach((bx) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 0.18), mats.woodBeam);
      post.position.set(bx, 0.72, bz);
      post.castShadow = true;
      bridge.add(post);
    });
  });
  river.add(bridge);

  // 3. Foamy Animated Waterfall plunging into the ocean at (16, -0.8, 30)
  const wf = new THREE.Group();
  wf.name = 'animated-waterfall';

  const fallCore = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.35, 1.15), mats.riverTurquoise);
  fallCore.position.set(16, -0.5, 29.2);
  wf.add(fallCore);

  [-1.75, -0.58, 0.58, 1.75].forEach((ox, idx) => {
    const streak = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.25, 0.28), mats.foam);
    streak.position.set(16 + ox, -0.48, 29.78);
    streak.userData.phase = idx * 1.65;
    wf.add(streak);
    animatedWaterEffects.push({ mesh: streak, kind: 'fall' });
  });

  // Pulsing foam splash rings in the ocean at (16, -0.8, 30)
  waterfallSplashGroup = new THREE.Group();
  waterfallSplashGroup.position.set(16, -0.82, 30.2);

  const outerSplash = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.3, 0.12, 14), mats.foam);
  const innerSplash = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 0.16, 12), mats.foam);
  innerSplash.position.y = 0.05;
  waterfallSplashGroup.add(outerSplash, innerSplash);
  wf.add(waterfallSplashGroup);

  river.add(wf);
  parent.add(river);
}

function updateWaterfall(elapsed) {
  for (const entry of animatedWaterEffects) {
    if (entry.kind === 'river') {
      entry.mesh.scale.x = 0.86 + 0.16 * Math.sin(elapsed * 2.0 + entry.mesh.userData.phase);
      entry.mesh.material.opacity = 0.34 + 0.2 * Math.sin(elapsed * 2.3 + entry.mesh.userData.phase);
    } else if (entry.kind === 'fall') {
      const t = (elapsed * 2.1 + entry.mesh.userData.phase) % 1;
      entry.mesh.position.y = -0.18 - t * 0.62;
      entry.mesh.scale.y = 0.55 + Math.sin(t * Math.PI) * 0.55;
    } else if (entry.kind === 'cascade') {
      entry.mesh.scale.y = 0.85 + Math.sin(elapsed * 3.4 + entry.mesh.userData.phase) * 0.18;
    }
  }

  if (waterfallSplashGroup) {
    const s = 0.92 + Math.sin(elapsed * 3.8) * 0.11;
    waterfallSplashGroup.scale.set(s, 1, s);
  }
}

function buildHarborPier(parent, groundMeshes, mats) {
  const harbor = new THREE.Group();
  harbor.name = 'se-wooden-harbor-pier';

  // Wide wooden ramp/steps descending from East Bank (Y = 0) down to Harbor Pier (Y = -0.45)
  const ramp1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 1.8), mats.woodDeck);
  ramp1.position.set(29.0, -0.14, 18.8);
  ramp1.castShadow = true;
  ramp1.receiveShadow = true;
  harbor.add(ramp1);
  groundMeshes.push(ramp1);

  const ramp2 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 1.8), mats.woodDeck);
  ramp2.position.set(29.0, -0.32, 20.2);
  ramp2.castShadow = true;
  ramp2.receiveShadow = true;
  harbor.add(ramp2);
  groundMeshes.push(ramp2);

  // Main wooden harbor quay deck (Y = -0.45, x: 24..37, z: 20.5..28.5)
  const mainQuay = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.28, 8.0), mats.woodDeck);
  mainQuay.position.set(30.5, -0.59, 24.5);
  mainQuay.castShadow = true;
  mainQuay.receiveShadow = true;
  mainQuay.name = 'harbor-main-quay';
  harbor.add(mainQuay);
  groundMeshes.push(mainQuay);

  // Long south-east pier finger extending to (x: 40, z: 34) with generous open seaplane water to the east/south
  const southJetty = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.26, 6.2), mats.woodDeck);
  southJetty.position.set(32.5, -0.58, 31.2);
  southJetty.castShadow = true;
  southJetty.receiveShadow = true;
  southJetty.name = 'harbor-south-jetty';
  harbor.add(southJetty);
  groundMeshes.push(southJetty);

  // East seaplane boarding finger extending out to x = 40
  const eastFinger = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.26, 3.6), mats.woodDeck);
  eastFinger.position.set(37.2, -0.58, 29.8);
  eastFinger.castShadow = true;
  eastFinger.receiveShadow = true;
  eastFinger.name = 'harbor-seaplane-finger';
  harbor.add(eastFinger);
  groundMeshes.push(eastFinger);

  // Instanced timber pilings & mooring bollards
  const pilings = [
    [24.4, 20.9], [28.5, 20.9], [32.5, 20.9], [36.6, 20.9],
    [24.4, 24.6], [36.6, 24.6],
    [24.4, 28.2], [29.8, 28.2], [35.2, 28.2],
    [29.9, 33.9], [35.0, 33.9],
    [39.9, 28.3], [39.9, 31.3]
  ];
  const pilingGeo = new THREE.CylinderGeometry(0.26, 0.3, 3.2, 8);
  const pilingInst = new THREE.InstancedMesh(pilingGeo, mats.woodBeam, pilings.length);
  pilings.forEach(([px, pz], idx) => {
    dummy.position.set(px, -1.75, pz);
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
   Cliff Roots, Shoreline Foam, Boulders & Instanced Trees
   ========================================================= */

function addExposedCliffRoots(parent, rootMat) {
  const roots = [
    [-37, -1.5, 34.4, 0.2], [-34, -1.7, 34.8, -0.15],
    [-30.5, -1.6, 35.0, 0.18], [-27, -1.8, 35.1, -0.22],
    [-23.5, -1.5, 35.0, 0.16], [-19.5, -1.7, 34.8, -0.14]
  ];
  const geo = new THREE.ConeGeometry(0.28, 2.7, 5);
  geo.rotateX(Math.PI);

  const inst = new THREE.InstancedMesh(geo, rootMat, roots.length);
  roots.forEach(([rx, ry, rz, rzRot], idx) => {
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(0.14, 0, rzRot);
    dummy.scale.set(1, 1, 0.72);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  });
  parent.add(inst);
}

function addShorelineFoam(parent, foamMat, westPoly, eastPoly) {
  [westPoly, eastPoly].forEach((poly) => {
    const ring = new THREE.Mesh(
      createOverhangingGrassCap(poly, -0.84, 0.1, 2.3),
      foamMat
    );
    parent.add(ring);
  });
}

function addInstancedShoreBoulders(parent, cliffMat) {
  const boulders = [
    [-46.5, -0.65, -30, 3.2, 2.0, 2.8, 0.4],
    [-47.5, -0.65, -8, 2.8, 1.9, 3.4, 1.3],
    [-46.0, -0.65, 22, 3.5, 2.1, 3.0, 2.1],
    [-33.0, -0.65, 37.5, 3.0, 1.7, 2.5, 0.8],
    [-12.0, -0.65, 37.5, 2.9, 1.8, 2.6, 1.9],
    [8.5, -0.65, 34.5, 2.6, 1.6, 2.4, 0.5],
    [22.0, -0.65, 28.0, 2.3, 1.5, 2.2, 1.2],
    [46.8, -0.65, -24, 3.4, 2.2, 2.9, 0.7],
    [47.0, -0.65, -2, 3.0, 1.9, 2.8, 2.5],
    [42.0, -0.65, 16, 2.5, 1.6, 2.4, 1.4],
    [13.5, -0.65, -36, 2.8, 1.8, 2.5, 0.9]
  ];

  const geo = new THREE.DodecahedronGeometry(1.15, 0);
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
  // Evergreen Pines crowning the NW Peak (Y = 8.0), East Hill back rim, and outer cliff shoulders
  const pines = [
    [-38, 8.0, -35.5, 2.1], [-33, 8.0, -37.2, 2.35], [-26, 8.0, -37.8, 2.5],
    [-19, 8.0, -36.8, 2.15], [-12, 8.0, -35.5, 1.95], [-38.5, 8.0, -28.5, 2.05],
    [39.5, 7.2, -30.5, 2.2], [40.5, 7.2, -23.0, 2.05], [39.0, 7.2, -13.0, 1.95],
    [35.5, 0.0, 10.5, 1.9], [39.5, 0.0, 3.0, 2.05], [-42.5, 0.0, 8.0, 1.85],
    [-41.5, 0.0, 22.0, 1.95], [-15.0, 4.5, -33.5, 1.75], [2.5, 4.5, -33.2, 1.85]
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1.15, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: PALETTE.trunk, roughness: 0.92, flatShading: true });
  const coneLowerGeo = new THREE.ConeGeometry(0.95, 1.65, 7);
  const coneUpperGeo = new THREE.ConeGeometry(0.68, 1.35, 7);
  const pineMat = new THREE.MeshStandardMaterial({ color: PALETTE.pineLeaf, roughness: 0.85, flatShading: true });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pines.length);
  const lowerCones = new THREE.InstancedMesh(coneLowerGeo, pineMat, pines.length);
  const upperCones = new THREE.InstancedMesh(coneUpperGeo, pineMat, pines.length);

  pines.forEach(([x, y, z, s], i) => {
    dummy.rotation.set(0, i * 0.85, 0);
    dummy.scale.set(s, s, s);

    dummy.position.set(x, y + 0.56 * s, z);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.55 * s, z);
    dummy.updateMatrix();
    lowerCones.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 2.45 * s, z);
    dummy.updateMatrix();
    upperCones.setMatrixAt(i, dummy.matrix);
  });

  [trunks, lowerCones, upperCones].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
  });

  // Pink Sakura Trees framing East Sakura Hill (Y = 7.2) leaving center clear for future cottage/shrine
  const sakuras = [
    [27.5, 7.2, -14.5, 2.25],
    [37.8, 7.2, -19.5, 2.35],
    [35.2, 7.2, -8.5, 2.1],
    [30.5, 7.2, -29.5, 2.0]
  ];
  const crownGeo = new THREE.IcosahedronGeometry(1.0, 1);
  const sakuraMat = new THREE.MeshStandardMaterial({ color: PALETTE.sakuraLeaf, roughness: 0.8, flatShading: true });
  const sTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuras.length);
  const sCrowns = new THREE.InstancedMesh(crownGeo, sakuraMat, sakuras.length);

  sakuras.forEach(([x, y, z, s], i) => {
    dummy.rotation.set(0, i * 1.4, 0);
    dummy.scale.set(s, s, s);

    dummy.position.set(x, y + 0.56 * s, z);
    dummy.updateMatrix();
    sTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.62 * s, z);
    dummy.scale.set(s * 1.12, s * 0.9, s * 1.12);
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
   Instanced Stylized Low-Poly Drifting Clouds
   ========================================================= */

function createInstancedClouds() {
  cloudSeeds = [
    { x: -105, y: 31, z: -118, sx: 13.5, sy: 4.2, sz: 7.2, speed: 0.45 },
    { x: 46, y: 35, z: -135, sx: 16.0, sy: 4.8, sz: 8.4, speed: 0.36 },
    { x: 132, y: 28, z: -48, sx: 12.2, sy: 3.8, sz: 6.5, speed: 0.32 },
    { x: -128, y: 32, z: 38, sx: 14.2, sy: 4.4, sz: 7.4, speed: 0.42 },
    { x: 24, y: 36, z: 126, sx: 15.0, sy: 4.5, sz: 7.8, speed: 0.34 },
    { x: -62, y: 27, z: -84, sx: 9.8, sy: 3.2, sz: 5.5, speed: 0.5 },
    { x: 92, y: 33, z: 74, sx: 12.8, sy: 3.9, sz: 6.8, speed: 0.38 }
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
    if (c.x > 185) c.x = -185;
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    targetMesh.setMatrixAt(idx, dummy.matrix);
  });
  targetMesh.instanceMatrix.needsUpdate = true;
}

/* =========================================================
   Warm Golden Sun, Camera Framing & 60 FPS Render Loop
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

  const hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.85);
  hemiLight.position.set(0, 65, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(PALETTE.sunLight, 1.44);
  sunLight.position.set(52, 74, 42);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 190;
  sunLight.shadow.camera.left = -55;
  sunLight.shadow.camera.right = 55;
  sunLight.shadow.camera.top = 55;
  sunLight.shadow.camera.bottom = -55;
  sunLight.shadow.bias = -0.0004;
  scene.add(sunLight);
}

function frameCameraForViewport(camera) {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  camera.aspect = aspect;
  const isPortrait = aspect < 0.85;
  camera.fov = isPortrait ? 52 : 42;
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
  scene.fog = new THREE.Fog(PALETTE.fog, 145, 360);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.4, 650);
  camera.position.set(0, 58, 72);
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
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.75;
  controls.minDistance = 12;
  controls.maxDistance = 165;
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = Math.PI * 0.465;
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
  console.info('[Sunrail] Grand 96x84 Multi-Tier Miyazaki Island initialized (organic cliffs, 5 zones, 600x600 ocean, DPR <= 2).');
  return townContext;
}
