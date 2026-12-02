/**
 * Sunrail Town — Grand 96 x 84 Dramatic Miyazaki Diorama Island
 * Chapter 1, Sub-Step 4B Terrain & Slope Engine
 *
 * Dramatic Elevation Tiers:
 *   - Ocean Surface:                  Y = -0.60
 *   - SE Wooden Harbor Pier:          Y = -0.50
 *   - Center Plaza & SW Farm Valley:  Y =  0.00
 *   - SE Harbor Headland:             Y =  1.20 (smoothly sloped from East Sakura Hill crest)
 *   - Mid-Left Market Terrace:        Y =  4.50 (multi-flight stone stairs to Plaza & Station)
 *   - NW Train Ridge & 3-Arch Viaduct:Y =  8.50 (West & East Stone Tunnel Portals at Y = 8.5)
 *   - East Sakura Hill Crest:         Y = 11.50 (smooth continuous hillside descending to Y = 1.2)
 *   - Rear NW Mountain Peak:          Y = 14.00
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { initLandmarks, updateLandmarks } from './landmarks.js';

export const TOWN_ZONES = Object.freeze({
  islandFootprint: { width: 96, depth: 84, center: { x: 0, y: 0, z: 0 } },
  nwTrainRidge: {
    id: 'nw_train_ridge',
    label: 'North-West Train Ridge & Mountain Peak',
    bounds: { minX: -38, maxX: 6, minZ: -36, maxZ: -18 },
    y: 8.5,
    anchor: { x: -12, y: 8.5, z: -21 },
    trackZ: -25,
    westTunnel: { x: -32, y: 8.5, z: -25 },
    peakY: 14.0,
    peakAnchor: { x: -26, y: 14.0, z: -34 }
  },
  viaductAndEastHill: {
    id: 'viaduct_east_sakura_hill',
    label: 'Grand 3-Arch Stone Viaduct, East Tunnel & Sloped East Hill',
    viaductBounds: { minX: 6, maxX: 26.5, z: -25, y: 8.5 },
    eastTunnel: { x: 26.5, y: 8.5, z: -25 },
    eastHillBounds: { minX: 23, maxX: 43, minZ: -35, maxZ: 21 },
    eastHillCrestY: 11.5,
    seHeadlandY: 1.2,
    eastHillAnchor: { x: 33, y: 11.5, z: -21 },
    seHeadlandAnchor: { x: 32, y: 1.2, z: 14 }
  },
  westMarketTerrace: {
    id: 'west_market_terrace',
    label: 'Mid-Left Market Terrace',
    bounds: { minX: -40, maxX: -20, minZ: -15, maxZ: 3 },
    y: 4.5,
    anchor: { x: -30, y: 4.5, z: -6 },
    plazaStairs: { x: -18, y: 2.25, z: -5 },
    stationStairs: { x: -24, y: 6.5, z: -16.5 }
  },
  centerPlaza: {
    id: 'center_plaza',
    label: 'Grand Center Cobblestone Plaza',
    bounds: { minX: -16, maxX: 14, minZ: -12, maxZ: 14 },
    y: 0.0,
    anchor: { x: -1, y: 0.0, z: 1 },
    fountainSpot: { x: -1, y: 0.06, z: 2 },
    clocktowerSpot: { x: 5.5, y: 0.06, z: -7.5 },
    farmGate: { x: -17, y: 0.0, z: 11 }
  },
  swFarmValley: {
    id: 'sw_farm_valley',
    label: 'South-West Farm Valley',
    bounds: { minX: -38, maxX: -18, minZ: 8, maxZ: 40 },
    y: 0.0,
    anchor: { x: -28, y: 0.0, z: 24 }
  },
  riverAndHarbor: {
    id: 'river_waterfall_harbor',
    label: 'Smooth Turquoise River, Waterfall & SE Harbor Pier',
    springBasin: { x: 16, y: 3.2, z: -30 },
    footbridgeUpper: { x: 18.6, y: 0.55, z: 2.8 },
    footbridgeLower: { x: 16.9, y: 0.02, z: 22.8 },
    waterfallLip: { x: 15.8, y: 0.02, z: 24.4 },
    waterfallSplash: { x: 15.8, y: -0.6, z: 26.6 },
    pierBounds: { minX: 22.4, maxX: 35.4, minZ: 20.4, maxZ: 32.4 },
    pierY: -0.35,
    pierTip: { x: 33.8, y: -0.35, z: 30.8 },
    seaplaneBay: { x: 36.0, y: -0.52, z: 36.2 }
  }
});

// Editable Terrain Zone definitions exposed to Map Builder's Terrain Tab
export const EDITABLE_TERRAIN_DEFS = Object.freeze([
  {
    id: 'northRidge',
    label: 'North Ridge & Viaduct',
    defaultY: 8.5,
    minY: 4.0,
    maxY: 14.0,
    pivot: { x: -10, y: 8.5, z: -25 }
  },
  {
    id: 'marketTerrace',
    label: 'Market Terrace (West)',
    defaultY: 4.5,
    minY: 1.5,
    maxY: 9.0,
    pivot: { x: -30, y: 4.5, z: -6 }
  },
  {
    id: 'eastHillSlope',
    label: 'East Hill Slope',
    defaultY: 11.5,
    minY: 6.0,
    maxY: 16.0,
    pivot: { x: 33, y: 11.5, z: -20 }
  },
  {
    id: 'seHeadland',
    label: 'South-East Headland',
    defaultY: 1.2,
    minY: 0.2,
    maxY: 5.5,
    pivot: { x: 31, y: 1.2, z: 12 }
  },
  {
    id: 'farmValley',
    label: 'SW Farm Valley',
    defaultY: 0.0,
    minY: -0.2,
    maxY: 3.5,
    pivot: { x: -28, y: 0.0, z: 20 }
  }
]);

export const DEFAULT_SURFACE_TEXTURES = Object.freeze({
  road: 'GroundTiles',   // 'GroundTiles' | 'GroundTiles2' | 'GroundTilesBroken' | 'none'
  roadRepeatScale: 1.0,  // 0.4 .. 3.0
  plaza: 'default',      // 'default' | 'GroundTiles' | 'GroundTiles2' | 'GroundTilesBroken'
  grass: 'default',      // 'default' | 'GroundGrass'
  sand: 'default'        // 'default' | 'GroundSand'
});

export const townContext = {
  scene: null,
  camera: null,
  renderer: null,
  controls: null,
  islandGroup: null,
  groundMeshes: [],
  walkableStructureMeshes: [],
  zones: TOWN_ZONES,
  terrainGroups: {},
  terrainOverrides: {},
  surfaceTextures: { ...DEFAULT_SURFACE_TEXTURES },
  builtinEditables: [],
  sculptMeshes: [],
  initialized: false
};

const PALETTE = Object.freeze({
  skyZenith: 0x2c7ec2,
  skyHorizon: 0xaed2e4,
  fog: 0xcbe0ea,
  sunLight: 0xffdfaa,
  hemiSky: 0xfff4e0,
  hemiGround: 0x7a5c4b,

  emeraldGrass: 0x83c251,
  lushGrass: 0x94d15d,
  meadowGrass: 0x73b046,
  farmSoil: 0xa67a4e,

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
  sakuraLeaf: 0xf4a6c1,
  trunk: 0x7a5438,
  cloud: 0xffffff
});

let waterMesh = null;
let oceanMaterial = null;
let riverShaderMaterial = null;
let waterfallShaderMaterial = null;
let shorelineFoamMeshes = [];
let sparkleInstanced = null;
let sparkleSeeds = [];
let animatedWaterEffects = [];
let waterfallSprayInst = null;
let waterfallSpraySeeds = [];
let waterfallSplashRings = [];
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
  const stepsY = Math.max(2, Math.min(6, Math.round(height / 2.2)));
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

    const tY = THREE.MathUtils.clamp((topY - vy) / height, 0, 1);
    const dx = vx - cx;
    const dz = vz - cz;
    const dist = Math.hypot(dx, dz) || 1;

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

function createOverhangingGrassCap(pointsXZ, topY, capThickness = 0.65, overhang = 0.55) {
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
  geo.translate(0, topY - geo.boundingBox.max.y, 0);

  const faceted = geo.toNonIndexed();
  geo.dispose();
  faceted.computeVertexNormals();
  applyWorldPlanarUVs(faceted, 7.5);
  return faceted;
}

function applyWorldPlanarUVs(geometry, tileSize = 7.5) {
  const pos = geometry.attributes.position;
  if (!pos) return;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / tileSize;
    uvs[i * 2 + 1] = pos.getZ(i) / tileSize;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function applyBoxWorldUVs(geometry, width, depth, tileSize = 4.0) {
  const uv = geometry.attributes.uv;
  const norm = geometry.attributes.normal;
  if (!uv || !norm) return;
  const repX = Math.max(0.5, width / tileSize);
  const repZ = Math.max(0.5, depth / tileSize);
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(norm.getY(i)) > 0.5) {
      uv.setXY(i, uv.getX(i) * repX, uv.getY(i) * repZ);
    }
  }
  uv.needsUpdate = true;
}

/* =========================================================
   Smooth Continuous Sloped Hillside Builder (East Sakura Hill -> SE Headland)
   ========================================================= */

export function evaluateEastSlopeY(x, z) {
  // Smooth S-curve descent from East Sakura Hill crest (Y = 11.5 at z <= -14)
  // down to the South-East Harbor Headland (Y = 1.2 at z >= 12)
  const z0 = -14.0;
  const z1 = 12.0;
  const t = THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1);
  const smoothT = t * t * (3 - 2 * t);
  let y = THREE.MathUtils.lerp(11.5, 1.2, smoothT);

  // Subtle cross-slope roll toward the river gorge on the west edge
  const westEdge = THREE.MathUtils.clamp((26.5 - x) / 6.0, 0, 1);
  y -= westEdge * 0.45 * (1 - smoothT * 0.5);
  return y;
}

function buildSlopedHillsideMesh(pointsXZ, evalTopY, bottomY, grassMat, cliffMat, {
  name = 'east-sloped-hillside',
  segLen = 3.0,
  capThickness = 0.68,
  overhang = 0.52,
  seed = 9
} = {}) {
  const group = new THREE.Group();
  const pts = subdividePolygon(pointsXZ, segLen);
  const n = pts.length;

  let cx = 0;
  let cz = 0;
  pts.forEach(([x, z]) => { cx += x; cz += z; });
  cx /= n;
  cz /= n;

  // Build dense grid inside polygon bounding box so the top grass surface curves smoothly
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  pts.forEach(([x, z]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  });

  // 1. Smoothly contoured top grass cap using extruded polygon with per-vertex top Y
  const shape = makeShapeFromXZ(pts);
  const capGeo = new THREE.ExtrudeGeometry(shape, {
    depth: capThickness,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: overhang,
    bevelSegments: 1,
    curveSegments: 1
  });
  capGeo.rotateX(-Math.PI / 2);
  capGeo.computeBoundingBox();
  const rawMinY = capGeo.boundingBox.min.y;
  const rawMaxY = capGeo.boundingBox.max.y;
  const rawSpanY = Math.max(0.001, rawMaxY - rawMinY);

  const capPos = capGeo.attributes.position;
  for (let i = 0; i < capPos.count; i++) {
    const vx = capPos.getX(i);
    const vy = capPos.getY(i);
    const vz = capPos.getZ(i);
    const localDepth = rawMaxY - vy; // 0 on top face, rawSpanY on bottom face
    const targetTopY = evalTopY(vx, vz);
    capPos.setY(i, targetTopY - (localDepth / rawSpanY) * capThickness);
  }

  // Subdivide top cap triangles for smooth hillside curvature by building a high-res grid cap
  capGeo.dispose();

  const gridStep = 2.4;
  const cols = Math.max(4, Math.ceil((maxX - minX) / gridStep));
  const rows = Math.max(4, Math.ceil((maxZ - minZ) / gridStep));
  const dxGrid = (maxX - minX) / cols;
  const dzGrid = (maxZ - minZ) / rows;

  function pointInPoly(px, pz) {
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, zi] = pts[i];
      const [xj, zj] = pts[j];
      const intersect = ((zi > pz) !== (zj > pz)) &&
        (px < ((xj - xi) * (pz - zi)) / ((zj - zi) || 1e-6) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Build smooth top grass surface + overhanging rim skirt
  const topVerts = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * dxGrid;
      const x1 = x0 + dxGrid;
      const z0 = minZ + r * dzGrid;
      const z1 = z0 + dzGrid;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      if (!pointInPoly(mx, mz)) continue;

      const y00 = evalTopY(x0, z0);
      const y10 = evalTopY(x1, z0);
      const y01 = evalTopY(x0, z1);
      const y11 = evalTopY(x1, z1);

      topVerts.push(
        x0, y00, z0, x0, y01, z1, x1, y10, z0,
        x1, y10, z0, x0, y01, z1, x1, y11, z1
      );
    }
  }

  // Also add polygon-clipped perimeter cap + grass overhang lip so silhouette matches cliff wall 100%
  const rimVerts = [];
  const cliffVerts = [];
  const ringTop = pts.map(([x, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    const dist = Math.hypot(dx, dz) || 1;
    const ox = x + (dx / dist) * overhang;
    const oz = z + (dz / dist) * overhang;
    const ty = evalTopY(x, z);
    return { x, z, ox, oz, ty };
  });

  // Triangulate perimeter grass ring between inner grid & exact overhanging polygon edge
  for (let i = 0; i < n; i++) {
    const a = ringTop[i];
    const b = ringTop[(i + 1) % n];

    // Overhanging grass lip top
    rimVerts.push(
      a.x, a.ty, a.z, b.x, b.ty, b.z, a.ox, a.ty, a.oz,
      b.x, b.ty, b.z, b.ox, b.ty, b.oz, a.ox, a.ty, a.oz
    );

    // Grass lip outer vertical fascia
    const aBot = a.ty - capThickness;
    const bBot = b.ty - capThickness;
    rimVerts.push(
      a.ox, a.ty, a.oz, b.ox, b.ty, b.oz, a.ox, aBot, a.oz,
      b.ox, b.ty, b.oz, b.ox, bBot, b.oz, a.ox, aBot, a.oz
    );

    // Multi-tier faceted rocky cliff wall descending from grass underside down to bottomY
    const vLevels = 4;
    for (let lv = 0; lv < vLevels; lv++) {
      const t0 = lv / vLevels;
      const t1 = (lv + 1) / vLevels;

      const ay0 = THREE.MathUtils.lerp(aBot + 0.08, bottomY, t0);
      const ay1 = THREE.MathUtils.lerp(aBot + 0.08, bottomY, t1);
      const by0 = THREE.MathUtils.lerp(bBot + 0.08, bottomY, t0);
      const by1 = THREE.MathUtils.lerp(bBot + 0.08, bottomY, t1);

      const displace = (px, py, pz, tDepth) => {
        const dx = px - cx;
        const dz = pz - cz;
        const dist = Math.hypot(dx, dz) || 1;
        const flare = 1 + tDepth * 0.085;
        const crag =
          (Math.sin(px * 0.25 + py * 0.6 + seed * 2.7) * 0.5 +
            Math.cos(pz * 0.23 - py * 0.5 + seed * 1.4) * 0.5) *
          (0.3 + tDepth * 0.7);
        return [
          cx + dx * flare + (dx / dist) * crag,
          py,
          cz + dz * flare + (dz / dist) * crag
        ];
      };

      const pA0 = displace(a.x, ay0, a.z, t0);
      const pB0 = displace(b.x, by0, b.z, t0);
      const pA1 = displace(a.x, ay1, a.z, t1);
      const pB1 = displace(b.x, by1, b.z, t1);

      cliffVerts.push(
        ...pA0, ...pB0, ...pA1,
        ...pB0, ...pB1, ...pA1
      );
    }
  }

  // Merge top grid + perimeter grass lip into one clean raycastable grass surface
  const allGrassVerts = new Float32Array(topVerts.length + rimVerts.length);
  allGrassVerts.set(topVerts, 0);
  allGrassVerts.set(rimVerts, topVerts.length);

  const grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.BufferAttribute(allGrassVerts, 3));
  grassGeo.computeVertexNormals();
  applyWorldPlanarUVs(grassGeo, 7.5);

  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.castShadow = true;
  grassMesh.receiveShadow = true;
  grassMesh.name = name;
  group.add(grassMesh);

  const cliffGeo = new THREE.BufferGeometry();
  cliffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cliffVerts), 3));
  cliffGeo.computeVertexNormals();

  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  cliffMesh.castShadow = true;
  cliffMesh.receiveShadow = true;
  cliffMesh.name = `${name}-cliff`;
  group.add(cliffMesh);

  return { group, grassMesh };
}


/* =========================================================
   Unified Builtin Editable Registry (Landmarks + Structural Pieces)
   Allows EVERY hero landmark & structural piece to be selected,
   moved, raised/lowered, rotated, scaled, or deleted in Map Builder.
   ========================================================= */

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function parseOverrideVec3(val, fallback) {
  if (Array.isArray(val)) {
    return {
      x: Number.isFinite(Number(val[0])) ? Number(val[0]) : fallback.x,
      y: Number.isFinite(Number(val[1])) ? Number(val[1]) : fallback.y,
      z: Number.isFinite(Number(val[2])) ? Number(val[2]) : fallback.z
    };
  }
  if (val && typeof val === 'object') {
    return {
      x: Number.isFinite(Number(val.x)) ? Number(val.x) : fallback.x,
      y: Number.isFinite(Number(val.y)) ? Number(val.y) : fallback.y,
      z: Number.isFinite(Number(val.z)) ? Number(val.z) : fallback.z
    };
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return { x: val, y: val, z: val };
  }
  return { ...fallback };
}

export function registerBuiltinEditable(builtinId, name, object, { category = 'structure' } = {}) {
  if (!builtinId || !object) return null;
  object.userData.builtinId = builtinId;
  object.userData.isBuiltinEditable = true;
  object.userData.builtinName = name;
  object.userData.builtinCategory = category;

  const defaultTransform = {
    position: { x: round3(object.position.x), y: round3(object.position.y), z: round3(object.position.z) },
    rotation: { x: round3(object.rotation.x), y: round3(object.rotation.y), z: round3(object.rotation.z) },
    scale: { x: round3(object.scale.x), y: round3(object.scale.y), z: round3(object.scale.z) }
  };

  const record = {
    id: builtinId,
    builtinId,
    name,
    category,
    object,
    defaultTransform,
    deleted: false,
    isBuiltinEditable: true
  };

  const idx = townContext.builtinEditables.findIndex((b) => b.id === builtinId);
  if (idx >= 0) {
    townContext.builtinEditables[idx] = record;
  } else {
    townContext.builtinEditables.push(record);
  }
  return record;
}

/**
 * Wraps a world-authored structural group into a clean bottom-center pivot group
 * so Move, Rotate (Q/E), and Scale (+/-) pivot naturally around its own center.
 */
function wrapAsPivotBuiltin(parent, builtinId, name, contentGroup, opts = {}) {
  contentGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(contentGroup);
  if (box.isEmpty()) {
    parent.add(contentGroup);
    return registerBuiltinEditable(builtinId, name, contentGroup, opts);
  }

  const center = box.getCenter(new THREE.Vector3());
  const pivotX = round3(center.x);
  const pivotY = round3(box.min.y);
  const pivotZ = round3(center.z);

  const pivotGroup = new THREE.Group();
  pivotGroup.name = `builtin-pivot-${builtinId}`;
  pivotGroup.position.set(pivotX, pivotY, pivotZ);

  contentGroup.position.set(-pivotX, -pivotY, -pivotZ);
  pivotGroup.add(contentGroup);
  parent.add(pivotGroup);

  return registerBuiltinEditable(builtinId, name, pivotGroup, opts);
}

export function getBuiltinEditables() {
  return townContext.builtinEditables;
}

export function setBuiltinDeleted(builtinId, deleted = true) {
  const rec = townContext.builtinEditables.find((b) => b.id === builtinId);
  if (!rec) return false;
  rec.deleted = Boolean(deleted);
  rec.object.visible = !rec.deleted;
  return true;
}

export function applyBuiltinOverrides(overrides = {}, legacyLandmarkOverrides = null) {
  const merged = {
    ...(legacyLandmarkOverrides && typeof legacyLandmarkOverrides === 'object' ? legacyLandmarkOverrides : {}),
    ...(overrides && typeof overrides === 'object' ? overrides : {})
  };

  for (const rec of townContext.builtinEditables) {
    const def = rec.defaultTransform;
    const cfg = merged[rec.id];

    if (!cfg || typeof cfg !== 'object') {
      rec.object.position.set(def.position.x, def.position.y, def.position.z);
      rec.object.rotation.set(def.rotation.x, def.rotation.y, def.rotation.z);
      rec.object.scale.set(def.scale.x, def.scale.y, def.scale.z);
      rec.deleted = false;
      rec.object.visible = true;
      rec.object.updateMatrixWorld(true);
      continue;
    }

    const pos = parseOverrideVec3(cfg.position, def.position);
    const rot = parseOverrideVec3(cfg.rotation, def.rotation);
    const scl = parseOverrideVec3(cfg.scale, def.scale);

    rec.object.position.set(round3(pos.x), round3(pos.y), round3(pos.z));
    rec.object.rotation.set(round3(rot.x), round3(rot.y), round3(rot.z));
    rec.object.scale.set(
      THREE.MathUtils.clamp(round3(scl.x), 0.05, 20),
      THREE.MathUtils.clamp(round3(scl.y), 0.05, 20),
      THREE.MathUtils.clamp(round3(scl.z), 0.05, 20)
    );
    rec.deleted = Boolean(cfg.deleted);
    rec.object.visible = !rec.deleted;
    rec.object.updateMatrixWorld(true);
  }
}

export function getBuiltinOverrides() {
  const out = {};
  const eps = 0.002;
  const vecChanged = (cur, def) =>
    Math.abs(cur.x - def.x) > eps ||
    Math.abs(cur.y - def.y) > eps ||
    Math.abs(cur.z - def.z) > eps;

  for (const rec of townContext.builtinEditables) {
    const obj = rec.object;
    const def = rec.defaultTransform;
    const pos = { x: round3(obj.position.x), y: round3(obj.position.y), z: round3(obj.position.z) };
    const rot = { x: round3(obj.rotation.x), y: round3(obj.rotation.y), z: round3(obj.rotation.z) };
    const scl = { x: round3(obj.scale.x), y: round3(obj.scale.y), z: round3(obj.scale.z) };

    const modified =
      rec.deleted ||
      vecChanged(pos, def.position) ||
      vecChanged(rot, def.rotation) ||
      vecChanged(scl, def.scale);

    if (modified) {
      out[rec.id] = {
        position: pos,
        rotation: rot,
        scale: scl,
        ...(rec.deleted ? { deleted: true } : {})
      };
    }
  }
  return out;
}

export function resetAllBuiltins() {
  applyBuiltinOverrides({});
}

/* =========================================================
   Subdivided Watertight Sculptable Plateau Builder +
   Cities: Skylines-Style 3D Drag-to-Bend Terrain Sculptor
   ========================================================= */

function chaikinSmoothPolygonXZ(points, iterations = 1) {
  let cur = points.map(([x, z]) => [x, z]);
  for (let it = 0; it < iterations; it++) {
    const nxt = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = cur[i];
      const [x1, z1] = cur[(i + 1) % n];
      nxt.push([0.75 * x0 + 0.25 * x1, 0.75 * z0 + 0.25 * z1]);
      nxt.push([0.25 * x0 + 0.75 * x1, 0.25 * z0 + 0.75 * z1]);
    }
    cur = nxt;
  }
  return cur;
}

function ensureClockwiseXZ(points) {
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % points.length];
    area2 += x0 * z1 - x1 * z0;
  }
  return area2 < 0 ? [...points].reverse() : points;
}

function pointInPolyXZ(px, pz, pts) {
  let inside = false;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    const intersect =
      (zi > pz) !== (zj > pz) &&
      px < ((xj - xi) * (pz - zi)) / ((zj - zi) || 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnPolyXZ(px, pz, pts) {
  let bestD2 = Infinity;
  let bestX = px;
  let bestZ = pz;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % n];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
    const cx = ax + t * dx;
    const cz = az + t * dz;
    const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestX = cx;
      bestZ = cz;
    }
  }
  return [bestX, bestZ];
}

function registerSculptableMesh(id, mesh, { yWeights = null, yLocked = false, planarUVTile = 0 } = {}) {
  const posAttr = mesh.geometry?.attributes?.position;
  if (!posAttr) return null;

  const basePositions = new Float32Array(posAttr.array.length);
  basePositions.set(posAttr.array);

  const entry = {
    id,
    mesh,
    basePositions,
    yWeights, // Optional Float32Array [0..1] per vertex so deep cliff bottoms stay anchored underwater
    yLocked,  // True for shoreline foam so Bend Coast shifts XZ while keeping foam on ocean surface
    planarUVTile,
    dirty: false
  };

  const idx = townContext.sculptMeshes.findIndex((s) => s.id === id);
  if (idx >= 0) {
    townContext.sculptMeshes[idx] = entry;
  } else {
    townContext.sculptMeshes.push(entry);
  }
  return entry;
}

/**
 * Builds an indexed, watertight, subdivided plateau (top grass grid + overhanging lip +
 * multi-tier faceted rock cliff wall) supporting smooth Cities: Skylines sculpting at 60 FPS.
 */
function buildSculptablePlateauMeshes(pointsXZ, evalTopY, bottomY, grassMat, cliffMat, {
  id = 'plateau',
  name = 'sculptable-plateau',
  gridStep = 1.8,
  segLen = 1.8,
  smoothIters = 1,
  capThickness = 0.68,
  overhang = 0.52,
  flare = 0.085,
  seed = 1
} = {}) {
  const ordered = ensureClockwiseXZ(pointsXZ);
  const rounded = smoothIters > 0 ? chaikinSmoothPolygonXZ(ordered, smoothIters) : ordered;
  const pts = subdividePolygon(rounded, segLen);
  const n = pts.length;

  let cx = 0;
  let cz = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  pts.forEach(([x, z]) => {
    cx += x;
    cz += z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  });
  cx /= n;
  cz /= n;

  // --- 1. Indexed Subdivided Top Grass Surface + Overhanging Grass Rim ---
  const cols = Math.max(4, Math.ceil((maxX - minX) / gridStep));
  const rows = Math.max(4, Math.ceil((maxZ - minZ) / gridStep));
  const dxGrid = (maxX - minX) / cols;
  const dzGrid = (maxZ - minZ) / rows;

  const grassVerts = [];
  const grassIndices = [];
  const vertIndexMap = new Map();

  function getGridVertex(r, c) {
    const key = `${r},${c}`;
    if (vertIndexMap.has(key)) return vertIndexMap.get(key);
    let gx = minX + c * dxGrid;
    let gz = minZ + r * dzGrid;
    if (!pointInPolyXZ(gx, gz, pts)) {
      [gx, gz] = closestPointOnPolyXZ(gx, gz, pts);
    }
    const gy = evalTopY(gx, gz);
    const vIdx = grassVerts.length / 3;
    grassVerts.push(gx, gy, gz);
    vertIndexMap.set(key, vIdx);
    return vIdx;
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * dxGrid;
      const x1 = x0 + dxGrid;
      const z0 = minZ + r * dzGrid;
      const z1 = z0 + dzGrid;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      if (
        pointInPolyXZ(mx, mz, pts) ||
        pointInPolyXZ(x0, z0, pts) ||
        pointInPolyXZ(x1, z0, pts) ||
        pointInPolyXZ(x0, z1, pts) ||
        pointInPolyXZ(x1, z1, pts)
      ) {
        const i00 = getGridVertex(r, c);
        const i10 = getGridVertex(r, c + 1);
        const i01 = getGridVertex(r + 1, c);
        const i11 = getGridVertex(r + 1, c + 1);

        const triAreaY = (ia, ib, ic) => {
          const ax = grassVerts[ia * 3], az = grassVerts[ia * 3 + 2];
          const bx = grassVerts[ib * 3], bz = grassVerts[ib * 3 + 2];
          const cx_ = grassVerts[ic * 3], cz_ = grassVerts[ic * 3 + 2];
          return (bz - az) * (cx_ - ax) - (bx - ax) * (cz_ - az);
        };

        const a1 = triAreaY(i00, i01, i10);
        const a2 = triAreaY(i10, i01, i11);
        const b1 = triAreaY(i00, i01, i11);
        const b2 = triAreaY(i00, i11, i10);

        const chosen = Math.min(b1, b2) > Math.min(a1, a2)
          ? [[b1, i00, i01, i11], [b2, i00, i11, i10]]
          : [[a1, i00, i01, i10], [a2, i10, i01, i11]];

        for (const [ny, t0, t1, t2] of chosen) {
          if (ny > 1e-4) {
            grassIndices.push(t0, t1, t2);
          }
        }
      }
    }
  }

  // Add indexed overhanging grass lip rings (inner perimeter, outer overhang top, outer lip bottom)
  const rimInnerStart = grassVerts.length / 3;
  const ringMeta = pts.map(([x, z], idx) => {
    const [px, pz] = pts[(idx - 1 + n) % n];
    const [nx, nz] = pts[(idx + 1) % n];
    // For clockwise XZ polygon (area2 > 0), outward edge normal of tangent (tx, tz) is (+tz, -tx)
    const tx = nx - px;
    const tz = nz - pz;
    const tLen = Math.hypot(tx, tz) || 1;
    let outX = tz / tLen;
    let outZ = -tx / tLen;

    const rdx = x - cx;
    const rdz = z - cz;
    const rLen = Math.hypot(rdx, rdz) || 1;
    // Gently blend with radial vector only if needed for smooth convex corners
    outX = outX * 0.88 + (rdx / rLen) * 0.12;
    outZ = outZ * 0.88 + (rdz / rLen) * 0.12;
    const oLen = Math.hypot(outX, outZ) || 1;
    outX /= oLen;
    outZ /= oLen;

    const ox = x + outX * overhang;
    const oz = z + outZ * overhang;
    const ty = evalTopY(x, z);
    return { x, z, ox, oz, outX, outZ, ty, botY: ty - capThickness };
  });

  ringMeta.forEach((p) => grassVerts.push(p.x, p.ty, p.z));
  const rimOuterTopStart = grassVerts.length / 3;
  ringMeta.forEach((p) => grassVerts.push(p.ox, p.ty, p.oz));
  const rimOuterBotStart = grassVerts.length / 3;
  ringMeta.forEach((p) => grassVerts.push(p.ox, p.botY, p.oz));

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const aIn = rimInnerStart + i;
    const bIn = rimInnerStart + next;
    const aTop = rimOuterTopStart + i;
    const bTop = rimOuterTopStart + next;
    const aBot = rimOuterBotStart + i;
    const bBot = rimOuterBotStart + next;

    // Top overhanging grass bevel (+Y normal)
    grassIndices.push(aIn, bIn, aTop, bIn, bTop, aTop);
    // Vertical grass lip fascia (outward normal)
    grassIndices.push(aTop, bTop, aBot, bTop, bBot, aBot);
  }

  const grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(grassVerts, 3));
  grassGeo.setIndex(grassIndices);
  grassGeo.computeVertexNormals();
  applyWorldPlanarUVs(grassGeo, 7.5);

  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.castShadow = true;
  grassMesh.receiveShadow = true;
  grassMesh.name = name;

  registerSculptableMesh(`${id}_grass`, grassMesh, { planarUVTile: 7.5 });

  // --- 2. Indexed Multi-Tier Faceted Rock Cliff Wall ---
  const vLevels = 5; // 6 rings (lv = 0..5) for smooth faceted cliff sculpting
  const cliffVerts = [];
  const cliffYWeights = [];
  const cliffIndices = [];

  for (let lv = 0; lv <= vLevels; lv++) {
    const tDepth = lv / vLevels; // 0 at top under grass, 1 at deep ocean floor
    const yWeight = Math.max(0, 1 - tDepth); // Anchors underwater floor at bottomY during vertical sculpt
    for (let i = 0; i < n; i++) {
      const p = ringMeta[i];
      const py = THREE.MathUtils.lerp(p.botY + 0.14, bottomY, tDepth);
      const flareDist = tDepth * (flare * 18.0);
      const crag =
        (Math.sin(p.x * 0.24 + py * 0.62 + seed * 3.1) * 0.42 +
          Math.cos(p.z * 0.22 - py * 0.52 + seed * 1.8) * 0.42) *
        (0.25 + tDepth * 0.75);
      const pushOut = flareDist + crag;
      const nx = p.x + p.outX * pushOut;
      const nz = p.z + p.outZ * pushOut;
      cliffVerts.push(nx, py, nz);
      cliffYWeights.push(yWeight);
    }
  }

  for (let lv = 0; lv < vLevels; lv++) {
    const rowA = lv * n;
    const rowB = (lv + 1) * n;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const a0 = rowA + i;
      const b0 = rowA + next;
      const a1 = rowB + i;
      const b1 = rowB + next;
      cliffIndices.push(a0, b0, a1, b0, b1, a1);
    }
  }

  const cliffGeo = new THREE.BufferGeometry();
  cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cliffVerts, 3));
  cliffGeo.setIndex(cliffIndices);
  cliffGeo.computeVertexNormals();

  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  cliffMesh.castShadow = true;
  cliffMesh.receiveShadow = true;
  cliffMesh.name = `${name}-cliff`;

  registerSculptableMesh(`${id}_cliff`, cliffMesh, {
    yWeights: new Float32Array(cliffYWeights)
  });

  return { grassMesh, cliffMesh };
}

const _sculptWorldPt = new THREE.Vector3();
const _sculptLocalPt = new THREE.Vector3();
const _sculptLocalDrag = new THREE.Vector3();
const _sculptInvMat = new THREE.Matrix4();
const _sculptWorldCenter = new THREE.Vector3();
const _sculptTestBox = new THREE.Box3();
const _sculptTestSphere = new THREE.Sphere();

/**
 * Applies a live 3D brush sculpt step across all overlapping terrain meshes.
 * Supports: 'raise', 'lower', 'smooth', 'flatten', 'bend' (Coast / Expand).
 */
export function sculptTerrainAt({
  mode = 'raise',
  worldPoint,
  dragDeltaXZ = null,
  radius = 7.0,
  strength = 0.6,
  flattenTargetY = null
} = {}) {
  if (!worldPoint || mode === 'off') return false;

  const r = THREE.MathUtils.clamp(Number(radius) || 7.0, 1.5, 24.0);
  const str = THREE.MathUtils.clamp(Number(strength) || 0.6, 0.05, 2.0);
  const rSq = r * r;
  let anyModified = false;

  _sculptWorldPt.set(worldPoint.x, worldPoint.y, worldPoint.z);

  // For Smooth mode, compute one shared average world Y inside the brush across all grass caps
  let smoothAvgWorldY = worldPoint.y;
  if (mode === 'smooth') {
    let sumY = 0;
    let sumW = 0;
    const tmpV = new THREE.Vector3();
    for (const entry of townContext.sculptMeshes) {
      if (entry.yLocked || entry.yWeights) continue; // Sample top grass surfaces for clean smoothing
      const mesh = entry.mesh;
      if (!mesh.visible) continue;
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        tmpV.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const dx = tmpV.x - _sculptWorldPt.x;
        const dz = tmpV.z - _sculptWorldPt.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < rSq) {
          const w = 1 - Math.sqrt(dSq) / r;
          sumY += tmpV.y * w;
          sumW += w;
        }
      }
    }
    if (sumW > 0.0001) {
      smoothAvgWorldY = sumY / sumW;
    }
  }

  for (const entry of townContext.sculptMeshes) {
    const mesh = entry.mesh;
    if (!mesh.visible) continue;
    if (entry.yLocked && mode !== 'bend') continue;

    mesh.updateMatrixWorld(true);

    // Quick bounding-sphere reject in world space
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    _sculptTestBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    _sculptTestBox.getBoundingSphere(_sculptTestSphere);
    const centerDistXZ = Math.hypot(
      _sculptTestSphere.center.x - _sculptWorldPt.x,
      _sculptTestSphere.center.z - _sculptWorldPt.z
    );
    if (centerDistXZ > _sculptTestSphere.radius + r + 2.0) continue;

    _sculptInvMat.copy(mesh.matrixWorld).invert();
    _sculptLocalPt.copy(_sculptWorldPt).applyMatrix4(_sculptInvMat);

    // Compute local flatten / smooth target Y
    let localTargetY = _sculptLocalPt.y;
    if (mode === 'flatten' && Number.isFinite(flattenTargetY)) {
      const targetWorld = new THREE.Vector3(_sculptWorldPt.x, flattenTargetY, _sculptWorldPt.z);
      localTargetY = targetWorld.applyMatrix4(_sculptInvMat).y;
    } else if (mode === 'smooth') {
      const targetWorld = new THREE.Vector3(_sculptWorldPt.x, smoothAvgWorldY, _sculptWorldPt.z);
      localTargetY = targetWorld.applyMatrix4(_sculptInvMat).y;
    }

    // Compute local drag vector for Bend Coast / Expand
    if (mode === 'bend') {
      const dLen = dragDeltaXZ ? Math.hypot(dragDeltaXZ.x, dragDeltaXZ.z) : 0;
      let wx = 0;
      let wz = 0;
      if (dLen > 0.005) {
        wx = dragDeltaXZ.x;
        wz = dragDeltaXZ.z;
      } else {
        // Gentle radial outward expansion from island center when clicking/holding without moving
        const outLen = Math.hypot(_sculptWorldPt.x, _sculptWorldPt.z) || 1;
        wx = (_sculptWorldPt.x / outLen) * 0.25 * str;
        wz = (_sculptWorldPt.z / outLen) * 0.25 * str;
      }
      _sculptLocalDrag.set(wx, 0, wz).transformDirection(_sculptInvMat);
      const dragMag = Math.hypot(wx, wz);
      _sculptLocalDrag.multiplyScalar(dragMag);
    }

    const pos = mesh.geometry.attributes.position;
    const uv = entry.planarUVTile > 0 ? mesh.geometry.attributes.uv : null;
    let meshChanged = false;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);

      const dx = vx - _sculptLocalPt.x;
      const dz = vz - _sculptLocalPt.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= rSq) continue;

      const dist = Math.sqrt(dSq);
      // Smooth cosine bell falloff (1 at brush center -> 0 at edge)
      const falloff = 0.5 * (1 + Math.cos((Math.PI * dist) / r));

      if (mode === 'bend') {
        const bendFactor = THREE.MathUtils.clamp(str * 0.95, 0.15, 1.6);
        const nx = vx + _sculptLocalDrag.x * falloff * bendFactor;
        const nz = vz + _sculptLocalDrag.z * falloff * bendFactor;
        pos.setX(i, nx);
        pos.setZ(i, nz);
        if (uv) {
          uv.setXY(i, nx / entry.planarUVTile, nz / entry.planarUVTile);
        }
        meshChanged = true;
      } else {
        const yW = entry.yWeights ? entry.yWeights[i] : 1.0;
        if (yW <= 0.001) continue;

        let ny = vy;
        if (mode === 'raise') {
          ny = vy + str * 0.26 * falloff * yW;
        } else if (mode === 'lower') {
          ny = vy - str * 0.26 * falloff * yW;
        } else if (mode === 'flatten') {
          const blend = THREE.MathUtils.clamp(str * 0.34 * falloff * yW, 0, 1);
          ny = THREE.MathUtils.lerp(vy, localTargetY, blend);
        } else if (mode === 'smooth') {
          const blend = THREE.MathUtils.clamp(str * 0.28 * falloff * yW, 0, 1);
          ny = THREE.MathUtils.lerp(vy, localTargetY, blend);
        }

        // Clamp vertical height to safe playable range
        const minAllowedY = entry.yWeights ? -5.5 : -0.22;
        ny = THREE.MathUtils.clamp(ny, minAllowedY, 24.0);
        if (Math.abs(ny - vy) > 0.0001) {
          pos.setY(i, ny);
          meshChanged = true;
        }
      }
    }

    if (meshChanged) {
      pos.needsUpdate = true;
      if (uv) uv.needsUpdate = true;
      entry.dirty = true;
      anyModified = true;
    }
  }

  return anyModified;
}

export function finalizeSculptStroke() {
  for (const entry of townContext.sculptMeshes) {
    if (!entry.dirty) continue;
    entry.mesh.geometry.computeVertexNormals();
    entry.mesh.geometry.computeBoundingBox();
    entry.mesh.geometry.computeBoundingSphere();
    entry.dirty = false;
  }
}

export function getTerrainSculptData() {
  const QUANT = 100; // 0.01 world-unit quantization
  const meshes = {};

  for (const entry of townContext.sculptMeshes) {
    const pos = entry.mesh.geometry.attributes.position.array;
    const base = entry.basePositions;
    const deltas = [];

    for (let v = 0; v < pos.length / 3; v++) {
      const i3 = v * 3;
      const qx = Math.round((pos[i3] - base[i3]) * QUANT);
      const qy = Math.round((pos[i3 + 1] - base[i3 + 1]) * QUANT);
      const qz = Math.round((pos[i3 + 2] - base[i3 + 2]) * QUANT);
      if (qx !== 0 || qy !== 0 || qz !== 0) {
        deltas.push(v, qx, qy, qz);
      }
    }

    if (deltas.length > 0) {
      meshes[entry.id] = deltas;
    }
  }

  return { version: 4, quant: QUANT, meshes };
}

export function getSculptedVertexCount() {
  const data = getTerrainSculptData();
  let count = 0;
  for (const deltas of Object.values(data.meshes || {})) {
    count += Math.floor(deltas.length / 4);
  }
  return count;
}

export function applyTerrainSculptData(data) {
  // Only apply deltas matching the current high-density v3 mesh topology
  if (data && data.version !== 4) {
    return;
  }
  const quant = Number(data?.quant) > 0 ? Number(data.quant) : 100;
  const map = data?.meshes && typeof data.meshes === 'object' ? data.meshes : {};

  for (const entry of townContext.sculptMeshes) {
    const posAttr = entry.mesh.geometry.attributes.position;
    const pos = posAttr.array;
    const base = entry.basePositions;
    const uv = entry.planarUVTile > 0 ? entry.mesh.geometry.attributes.uv : null;

    // Reset to clean base positions first
    pos.set(base);

    const deltas = map[entry.id];
    if (Array.isArray(deltas) && deltas.length >= 4) {
      for (let k = 0; k <= deltas.length - 4; k += 4) {
        const vIdx = deltas[k];
        const i3 = vIdx * 3;
        if (i3 < 0 || i3 + 2 >= pos.length) continue;
        pos[i3] = base[i3] + deltas[k + 1] / quant;
        pos[i3 + 1] = base[i3 + 1] + deltas[k + 2] / quant;
        pos[i3 + 2] = base[i3 + 2] + deltas[k + 3] / quant;
      }
    }

    if (uv) {
      for (let v = 0; v < posAttr.count; v++) {
        const i3 = v * 3;
        uv.setXY(v, pos[i3] / entry.planarUVTile, pos[i3 + 2] / entry.planarUVTile);
      }
      uv.needsUpdate = true;
    }

    posAttr.needsUpdate = true;
    entry.mesh.geometry.computeVertexNormals();
    entry.mesh.geometry.computeBoundingBox();
    entry.mesh.geometry.computeBoundingSphere();
    entry.dirty = false;
  }
}

export function resetTerrainSculpt() {
  applyTerrainSculptData({ version: 4, quant: 100, meshes: {} });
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
  // Bright, luminous Studio Ghibli / Anime cerulean-turquoise sea shader (60 FPS GPU waves)
  // Includes Three.js tonemapping_fragment & colorspace_fragment so sRGB colors stay bright & vivid!
  const geo = new THREE.PlaneGeometry(600, 600, 96, 96);
  geo.rotateX(-Math.PI / 2);

  oceanMaterial = new THREE.ShaderMaterial({
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(0x63e8ef) },  // Luminous shallow anime aqua
      uMidColor: { value: new THREE.Color(0x36b8e3) },      // Bright sunny anime turquoise-cerulean
      uDeepColor: { value: new THREE.Color(0x389fd9) },     // Clear vibrant daytime azure (never dark navy!)
      uHorizonColor: { value: new THREE.Color(0x6ab8db) },  // Rich coastal sky-sea horizon (no white washout)
      uCausticColor: { value: new THREE.Color(0x88e3ec) },  // Soft matte-friendly caustic tint
      uFoamColor: { value: new THREE.Color(0xedf8fc) },
      uFogColor: { value: new THREE.Color(PALETTE.fog) },
      uFogDensity: { value: 0.0021 }
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vCamDist;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float w1 = sin(worldPos.x * 0.085 + worldPos.z * 0.04 + uTime * 1.25) * 0.16;
        float w2 = cos(worldPos.z * 0.095 - worldPos.x * 0.05 + uTime * 0.95) * 0.12;
        float w3 = sin((worldPos.x - worldPos.z) * 0.15 + uTime * 1.65) * 0.06;
        float wave = w1 + w2 + w3;

        worldPos.y += wave;
        vWorldPos = worldPos.xyz;
        vWaveH = wave;

        vec4 mvPos = viewMatrix * worldPos;
        vCamDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uMidColor;
      uniform vec3 uDeepColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uCausticColor;
      uniform vec3 uFoamColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vCamDist;

      // Smooth procedural hash & value noise for painterly anime water ribbons
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;

        // Soft bright turquoise shallow glow hugging the island & SE waterfall cove (no artificial radar rings!)
        float islandNorm = length(vec2(p.x / 52.0, (p.y - 2.0) / 48.0));
        float coveDist = length(p - vec2(16.0, 29.0));
        float shallowMask = clamp(1.0 - smoothstep(0.70, 1.42, islandNorm), 0.0, 1.0);
        shallowMask = max(shallowMask, (1.0 - smoothstep(4.0, 18.0, coveDist)) * 0.92);

        float farMask = smoothstep(1.2, 3.0, islandNorm);
        vec3 col = mix(uMidColor, uDeepColor, farMask * 0.72);
        col = mix(col, uShallowColor, shallowMask * 0.78);

        // Soft painterly anime wave bands (horizontal sunlit water ripples like Ghibli / Wind Waker)
        vec2 uv1 = vec2(p.x * 0.065 + uTime * 0.14, p.y * 0.155 - uTime * 0.12);
        vec2 uv2 = vec2(p.x * 0.10 - uTime * 0.10, p.y * 0.22 + uTime * 0.16);
        float n1 = vnoise(uv1);
        float n2 = vnoise(uv2 + vec2(4.2, 7.1));
        float cellEdge = abs(n1 - n2);

        // Bright turquoise-aqua caustic lattice (delicate thin anime lines, not chunky blobs)
        float causticLine = 1.0 - smoothstep(0.015, 0.095, cellEdge);
        col = mix(col, uCausticColor, causticLine * (0.28 + shallowMask * 0.24));

        // Gentle sunlit horizontal shimmer dashes dancing across swells
        float shimmerWave = vnoise(vec2(p.x * 0.16 + uTime * 0.45, p.y * 0.42 - uTime * 0.35));
        float shimmerLine = smoothstep(0.76, 0.89, shimmerWave + vWaveH * 0.45);
        col = mix(col, uFoamColor, shimmerLine * 0.32);

        // Subtle sunlit horizon brighten + scene fog blend
        float horizonGlow = smoothstep(115.0, 290.0, vCamDist);
        col = mix(col, uHorizonColor, horizonGlow * 0.42);

        float fogExp = 1.0 - exp(-pow(vCamDist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogExp, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });

  const mesh = new THREE.Mesh(geo, oceanMaterial);
  mesh.position.y = -0.68;
  mesh.name = 'ocean-water';
  return mesh;
}

function createOceanSparkles() {
  // Subtle, tiny anime sunlight glints (no big snow-like polka dots!)
  sparkleSeeds = [];
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2 + (i % 5) * 0.23;
    const radius = 50 + (i % 8) * 11.0;
    sparkleSeeds.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius * 0.88,
      phase: i * 0.91,
      speed: 2.2 + (i % 4) * 0.45
    });
  }

  const geo = new THREE.PlaneGeometry(0.95, 0.16);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.65,
    depthWrite: false
  });
  const inst = new THREE.InstancedMesh(geo, mat, sparkleSeeds.length);
  inst.name = 'ocean-sparkles';
  return inst;
}

function updateOceanAndSparkles(elapsed) {
  if (oceanMaterial) {
    oceanMaterial.uniforms.uTime.value = elapsed;
  }

  // Gentle breathing shoreline foam hugging the island cliffs
  shorelineFoamMeshes.forEach((mesh, idx) => {
    const wave = Math.sin(elapsed * 2.0 + idx * 1.4);
    const s = 1.0 + wave * 0.011;
    mesh.scale.set(s, 1, s);
    mesh.position.y = wave * 0.03;
    if (mesh.material) {
      mesh.material.opacity = 0.52 + (wave * 0.5 + 0.5) * 0.22;
    }
  });

  if (sparkleInstanced) {
    sparkleSeeds.forEach((s, idx) => {
      const pulse = Math.max(0, Math.sin(elapsed * s.speed + s.phase));
      const scale = pulse * pulse * pulse;
      dummy.position.set(s.x, -0.49, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(scale, 1, scale);
      dummy.updateMatrix();
      sparkleInstanced.setMatrixAt(idx, dummy.matrix);
    });
    sparkleInstanced.instanceMatrix.needsUpdate = true;
  }
}

/* =========================================================
   Editable Terrain Zone Pivot Group Helper
   ========================================================= */

function createEditableZoneGroup(zoneId, pivot) {
  const def = EDITABLE_TERRAIN_DEFS.find((d) => d.id === zoneId);
  const p = pivot || def?.pivot || { x: 0, y: 0, z: 0 };

  // Outer anchor placed at zone pivot so height (Y) and tilt (rotation X/Z) rotate naturally around the zone center
  const holder = new THREE.Group();
  holder.name = `terrain-zone-${zoneId}`;
  holder.position.set(p.x, p.y, p.z);

  // Inner content group offset by -pivot so child geometry can be authored in clean world coordinates
  const content = new THREE.Group();
  content.position.set(-p.x, -p.y, -p.z);
  holder.add(content);

  townContext.terrainGroups[zoneId] = {
    id: zoneId,
    holder,
    content,
    baseY: p.y,
    defaultY: def?.defaultY ?? p.y,
    minY: def?.minY ?? (p.y - 4),
    maxY: def?.maxY ?? (p.y + 6)
  };

  return { holder, content };
}

export function applyTerrainOverrides(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') return;
  townContext.terrainOverrides = { ...overrides };

  for (const def of EDITABLE_TERRAIN_DEFS) {
    const entry = townContext.terrainGroups[def.id];
    if (!entry) continue;

    const cfg = overrides[def.id];
    const targetY = cfg && Number.isFinite(Number(cfg.y)) ? Number(cfg.y) : entry.defaultY;
    const tiltXDeg = cfg && Number.isFinite(Number(cfg.tiltX)) ? Number(cfg.tiltX) : 0;
    const tiltZDeg = cfg && Number.isFinite(Number(cfg.tiltZ)) ? Number(cfg.tiltZ) : 0;

    entry.holder.position.y = targetY;
    entry.holder.rotation.x = THREE.MathUtils.degToRad(tiltXDeg);
    entry.holder.rotation.z = THREE.MathUtils.degToRad(tiltZDeg);
    entry.holder.updateMatrixWorld(true);
  }
}

export function setTerrainZoneTransform(zoneId, { y, tiltX, tiltZ } = {}) {
  const entry = townContext.terrainGroups[zoneId];
  if (!entry) return null;

  const prev = townContext.terrainOverrides[zoneId] || {
    y: entry.defaultY,
    tiltX: 0,
    tiltZ: 0
  };

  const next = {
    y: Number.isFinite(Number(y)) ? Math.round(Number(y) * 100) / 100 : prev.y,
    tiltX: Number.isFinite(Number(tiltX)) ? Math.round(Number(tiltX) * 10) / 10 : prev.tiltX,
    tiltZ: Number.isFinite(Number(tiltZ)) ? Math.round(Number(tiltZ) * 10) / 10 : prev.tiltZ
  };

  townContext.terrainOverrides[zoneId] = next;
  entry.holder.position.y = next.y;
  entry.holder.rotation.x = THREE.MathUtils.degToRad(next.tiltX);
  entry.holder.rotation.z = THREE.MathUtils.degToRad(next.tiltZ);
  entry.holder.updateMatrixWorld(true);

  return next;
}

export function getTerrainOverrides() {
  const out = {};
  for (const def of EDITABLE_TERRAIN_DEFS) {
    const entry = townContext.terrainGroups[def.id];
    if (!entry) continue;
    out[def.id] = {
      y: Math.round(entry.holder.position.y * 100) / 100,
      tiltX: Math.round(THREE.MathUtils.radToDeg(entry.holder.rotation.x) * 10) / 10,
      tiltZ: Math.round(THREE.MathUtils.radToDeg(entry.holder.rotation.z) * 10) / 10
    };
  }
  return out;
}

/* =========================================================
   Build All Dramatic Zones of the 96 x 84 Starter Island
   ========================================================= */

function createIslandGeography(groundMeshes) {
  const island = new THREE.Group();
  island.name = 'starter-island-96x84';

  const mats = {
    emeraldGrass: new THREE.MeshStandardMaterial({ color: PALETTE.emeraldGrass, roughness: 0.86, flatShading: true }),
    lushGrass: new THREE.MeshStandardMaterial({ color: PALETTE.lushGrass, roughness: 0.84, flatShading: true }),
    meadowGrass: new THREE.MeshStandardMaterial({ color: PALETTE.meadowGrass, roughness: 0.88, flatShading: true }),
    farmSoil: new THREE.MeshStandardMaterial({ color: PALETTE.farmSoil, roughness: 0.94, flatShading: true }),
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

  function addPlateau(targetParent, pointsXZ, topY, bottomY, grassMat, cliffMat, {
    name = '',
    seed = 1,
    overhang = 0.52,
    capThickness = 0.65,
    flare = 0.085,
    gridStep = 1.8,
    segLen = 1.8,
    smoothIters = 1,
    evalTopY = null,
    isGround = true
  } = {}) {
    const sculptId = (name || `plateau_${seed}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const { grassMesh, cliffMesh } = buildSculptablePlateauMeshes(
      pointsXZ,
      typeof evalTopY === 'function' ? evalTopY : () => topY,
      bottomY,
      grassMat,
      cliffMat,
      {
        id: sculptId,
        name: name || sculptId,
        gridStep,
        segLen,
        smoothIters,
        capThickness,
        overhang,
        flare,
        seed
      }
    );
    targetParent.add(cliffMesh);
    targetParent.add(grassMesh);
    if (isGround) groundMeshes.push(grassMesh);
    return grassMesh;
  }

  // Save references to terrain materials so live surface texture swaps update every zone immediately
  surfaceRefs.grassMats = [
    { mat: mats.emeraldGrass, baseColor: PALETTE.emeraldGrass, texturedTint: 0xf4ffe8 },
    { mat: mats.lushGrass, baseColor: PALETTE.lushGrass, texturedTint: 0xffffff },
    { mat: mats.meadowGrass, baseColor: PALETTE.meadowGrass, texturedTint: 0xe6f5d8 }
  ];
  surfaceRefs.sandMats = [
    { mat: mats.sand, baseColor: PALETTE.sand, texturedTint: 0xffffff }
  ];
  surfaceRefs.plazaMats = [
    { mat: mats.plazaLight, baseColor: PALETTE.plazaLight, texturedTint: 0xffffff },
    { mat: mats.plazaMid, baseColor: PALETTE.plazaMid, texturedTint: 0xf3ebe0 },
    { mat: mats.plazaWarm, baseColor: PALETTE.plazaWarm, texturedTint: 0xebe0d0 }
  ];

  function addBox(targetParent, w, h, d, x, topY, z, mat, { name = '', isGround = false, castShadow = true, uvTileSize = 0 } = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (uvTileSize > 0) {
      applyBoxWorldUVs(geo, w, d, uvTileSize);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, topY - h / 2, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (name) mesh.name = name;
    targetParent.add(mesh);
    if (isGround) groundMeshes.push(mesh);
    return mesh;
  }

  /* -------------------------------------------------------
     MAIN WEST & CENTRAL BASE (Y = 0.0)
     ------------------------------------------------------- */

  // 1:1 Dream-Image organic island silhouette:
  // - West edge tucked cleanly under the Market Terrace & NW Mountain cliffs (no lower shelf poking out)
  // - SW Farm peninsula snug around the fence & crops
  // - South-central bank curves gracefully around the 3 southern trees into the rocky Waterfall Cove
  const mainWestPoly = [
    [-38.5, -36.5], [-24.0, -39.5], [-6.0, -38.5], [7.0, -36.0],
    [10.0, -24.0], [11.0, -15.0], [14.5, -8.0], [15.2, 4.0],
    [14.0, 15.8], [12.6, 22.8], [8.2, 26.2], [2.2, 28.8],
    [-4.8, 31.8], [-11.2, 35.6], [-16.8, 39.4], [-22.5, 41.2],
    [-29.5, 41.6], [-37.0, 40.8], [-40.2, 37.2], [-40.4, 28.0],
    [-40.4, 17.5], [-39.6, 8.2], [-39.4, -3.5], [-39.4, -15.5],
    [-39.2, -27.5]
  ];
  addPlateau(island, mainWestPoly, 0.0, -5.2, mats.emeraldGrass, mats.cliffMid, {
    name: 'island-main-west-central',
    seed: 1,
    overhang: 0.7,
    capThickness: 0.72,
    flare: 0.09
  });

  // Submerged rocky river gorge floor linking viaduct cove to waterfall mouth
  const gorgeBed = new THREE.Mesh(
    createOrganicCliffGeometry([
      [8, -33], [26, -33], [25, 18], [21, 31], [11, 31], [12, 16], [9, -12]
    ], -0.85, -5.0, 3, 0.06),
    mats.cliffDark
  );
  gorgeBed.receiveShadow = true;
  island.add(gorgeBed);

  // Sandy beach cove on the North-East shore beneath the 3-arch viaduct
  const neCovePoly = [
    [7, -27], [24, -27], [24, -17], [19, -13], [11, -14], [7, -19]
  ];
  const neBeach = new THREE.Mesh(
    createOverhangingGrassCap(neCovePoly, -0.22, 0.65, 0.4),
    mats.sand
  );
  neBeach.receiveShadow = true;
  neBeach.name = 'ne-viaduct-sandy-cove';
  island.add(neBeach);
  groundMeshes.push(neBeach);

  // Subtle sandy cove edge tucked strictly behind the boardwalk (never pokes under dock or bridge)
  const seBeachPoly = [[22.4, 15.6], [34.0, 15.2], [35.4, 19.6], [28.0, 20.0], [22.6, 19.2]];
  const seBeach = new THREE.Mesh(
    createOverhangingGrassCap(seBeachPoly, -0.28, 0.6, 0.35),
    mats.sand
  );
  seBeach.receiveShadow = true;
  seBeach.name = 'se-harbor-beach';
  island.add(seBeach);
  groundMeshes.push(seBeach);

  /* -------------------------------------------------------
     ZONE 1 — Dramatic North-West Train Ridge (Y = 8.5), Peak (Y = 14.0)
     & Grand 3-Arch Stone Viaduct (Y = 8.5) [Editable Zone: northRidge]
     ------------------------------------------------------- */

  const northZone = createEditableZoneGroup('northRidge');
  island.add(northZone.holder);
  const northParent = northZone.content;

  const nwRidgePoly = [
    [-39, -36], [-18, -37.5], [4, -36], [7, -31],
    [6.5, -22], [5, -17.8], [-12, -17.5], [-29, -17.8],
    [-38.5, -19.5], [-40, -28]
  ];
  addPlateau(northParent, nwRidgePoly, 8.5, -0.4, mats.lushGrass, mats.cliffLight, {
    name: 'nw-train-ridge',
    seed: 4,
    overhang: 0.58,
    capThickness: 0.72,
    flare: 0.08
  });

  // Dramatic rear mountain peak (Y = 14.0) wrapping behind station & enclosing West Tunnel at (-32, 8.5, -25)
  const nwPeakPoly = [
    [-38.2, -36.0], [-28.5, -39.2], [-16.0, -38.6], [-8.0, -35.2],
    [-7.6, -30.8], [-15.8, -29.2], [-28.6, -29.2], [-31.8, -27.2],
    [-32.2, -22.4], [-36.4, -21.8], [-39.2, -26.5], [-39.2, -32.0]
  ];
  // Gentle organic mountain hilltop contour (smooth rise in the center, 14.0u rim)
  const evalNwPeakY = (x, z) => {
    const dx = (x + 23.5) / 14.5;
    const dz = (z + 33.8) / 6.2;
    const r2 = dx * dx + dz * dz;
    const crown = Math.max(0, 1 - r2);
    return 13.85 + crown * crown * 1.75;
  };
  addPlateau(northParent, nwPeakPoly, 14.0, 8.0, mats.emeraldGrass, mats.cliffMid, {
    name: 'nw-mountain-peak',
    seed: 5,
    gridStep: 1.6,
    segLen: 1.6,
    evalTopY: evalNwPeakY,
    overhang: 0.5,
    capThickness: 0.7,
    flare: 0.075
  });

  // Recessed West Stone Tunnel Portal at (-32, 8.5, -25) opening East (+X)
  const westTunnel = buildTunnelPortal(northParent, mats, { x: -32, y: 8.5, z: -25, facing: 1 });
  registerBuiltinEditable('struct_tunnel_west', 'West Stone Tunnel Portal', westTunnel);

  // Stone ballast bed along z = -25 from West Tunnel (-32) to Viaduct Start (6)
  addBox(northParent, 38.4, 0.14, 3.8, -13, 8.58, -25, mats.viaductTrim, {
    name: 'nw-rail-ballast',
    isGround: true,
    castShadow: false
  });

  // Platform safety railing south of tracks [Editable Structure]
  const stationRailing = buildSafetyRailing(null, mats.woodBeam, {
    startX: -27,
    endX: 4.5,
    y: 8.5,
    z: -21.8,
    posts: 11
  });
  wrapAsPivotBuiltin(northParent, 'struct_station_railing', 'Station Safety Railing', stationRailing);

  // Grand 3-Arch Stone Viaduct at Y = 8.5 spanning river gorge [Editable Structure]
  const viaductGroup = buildGrandThreeArchViaduct(null, groundMeshes, mats, {
    startX: 6.0,
    endX: 26.5,
    z: -25.0,
    deckY: 8.5,
    baseY: -0.75,
    width: 4.8
  });
  wrapAsPivotBuiltin(northParent, 'struct_stone_viaduct', '3-Arch Stone Viaduct', viaductGroup);

  /* -------------------------------------------------------
     ZONE 2 — East Side Coherent Smooth Slope:
     East Sakura Hill Crest (Y = 11.5) -> Smooth Hillside -> SE Headland (Y = 1.2)
     + East Train Tunnel Portal at (26.5, 8.5, -25) carved cleanly beneath the crest
     ------------------------------------------------------- */

  const eastSlopeZone = createEditableZoneGroup('eastHillSlope');
  island.add(eastSlopeZone.holder);
  const eastSlopeParent = eastSlopeZone.content;

  // Smooth continuous hillside descending from Y = 11.5 (north) down to Y = 1.2 (south headland)
  const eastHillSlopePoly = [
    [26.6, -34.5], [38.5, -34.0], [43.5, -25.0], [43.5, -11.0],
    [40.5, 2.0], [36.5, 13.0], [27.0, 14.5], [22.2, 10.5],
    [22.5, -2.0], [23.8, -16.5], [26.3, -22.0], [26.3, -28.0]
  ];
  const { grassMesh: slopedHillGrass, cliffMesh: slopedHillCliff } = buildSculptablePlateauMeshes(
    eastHillSlopePoly,
    evaluateEastSlopeY,
    -5.0,
    mats.lushGrass,
    mats.cliffLight,
    {
      id: 'east_sakura_sloped_hill',
      name: 'east-sakura-sloped-hill',
      gridStep: 1.6,
      segLen: 1.6,
      capThickness: 0.72,
      overhang: 0.55,
      flare: 0.085,
      seed: 6
    }
  );
  eastSlopeParent.add(slopedHillCliff);
  eastSlopeParent.add(slopedHillGrass);
  groundMeshes.push(slopedHillGrass);

  // Matching East Stone Tunnel Portal at (26.5, 8.5, -25) opening West (-X) under the Y = 11.5 East Hill crest
  const eastTunnel = buildTunnelPortal(eastSlopeParent, mats, { x: 26.5, y: 8.5, z: -25, facing: -1 });
  registerBuiltinEditable('struct_tunnel_east', 'East Stone Tunnel Portal', eastTunnel);

  // Stone stepping-stones embedded directly into the smooth sloped hillside [Editable Structure]
  const eastStepsGroup = new THREE.Group();
  eastStepsGroup.name = 'east-slope-stepping-stones';
  const steppingStoneCount = 18;
  for (let i = 0; i < steppingStoneCount; i++) {
    const t = (i + 0.5) / steppingStoneCount;
    const sz = THREE.MathUtils.lerp(-13.5, 11.5, t);
    const sx = THREE.MathUtils.lerp(31.2, 26.4, t) + Math.sin(t * Math.PI * 1.4) * 2.1;
    const sy = evaluateEastSlopeY(sx, sz);

    const stone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 0.34, 7),
      i % 2 === 0 ? mats.plazaLight : mats.plazaMid
    );
    stone.position.set(sx, sy + 0.08, sz);
    stone.rotation.set(0.16, i * 0.65, -0.05);
    stone.scale.set(1.25, 1, 0.9);
    stone.castShadow = true;
    stone.receiveShadow = true;
    stone.name = `east-slope-stepping-stone-${i + 1}`;
    eastStepsGroup.add(stone);
    groundMeshes.push(stone);
  }
  wrapAsPivotBuiltin(eastSlopeParent, 'struct_east_stepping_stones', 'East Hill Stepping-Stones', eastStepsGroup);

  // South-East Harbor Headland Terrace (Y = 1.2) [Editable Zone: seHeadland]
  const seHeadlandZone = createEditableZoneGroup('seHeadland');
  island.add(seHeadlandZone.holder);
  const seHeadlandParent = seHeadlandZone.content;

  // SE Harbor Headland raised by +0.32 across z >= 12 (blending seamlessly from 1.20 at the east-hill seam to 1.52)
  const seHeadlandPoly = [
    [23.2, 11.4], [36.8, 10.8], [38.2, 16.5], [35.2, 19.8],
    [27.8, 19.6], [22.8, 16.2]
  ];
  const evalSeHeadlandY = (_x, z) => {
    const t = THREE.MathUtils.clamp((z - 11.2) / 3.2, 0, 1);
    return 1.2 + (t * t * (3 - 2 * t)) * 0.32;
  };
  addPlateau(seHeadlandParent, seHeadlandPoly, 1.52, -5.0, mats.emeraldGrass, mats.cliffMid, {
    name: 'se-harbor-headland',
    seed: 10,
    gridStep: 1.5,
    segLen: 1.5,
    evalTopY: evalSeHeadlandY,
    overhang: 0.48,
    capThickness: 0.64,
    flare: 0.085
  });

  // Curved SE Harbor Peninsula raised by +0.32 (-0.02 -> +0.30) across x ≈ 20..38, z ≈ 12..32
  // so lush green grass meets the top wooden pier step cleanly with zero floating steps
  const seHarborPeninsulaPoly = [
    [22.6, 13.8], [36.8, 13.8], [38.6, 17.6], [38.0, 21.8],
    [35.2, 25.8], [30.8, 29.6], [25.6, 32.8], [19.6, 35.4],
    [13.8, 36.2], [11.6, 34.4], [13.2, 31.8], [17.8, 29.2],
    [20.6, 25.4], [21.4, 20.5], [22.0, 16.5]
  ];
  const evalSePeninsulaY = (x, z) => {
    // Full +0.32 lift across SE Harbor Dock / boathouse / pier stairs (x: 19..38, z: 12..32),
    // tapering smoothly into the SW crescent spit
    const xBlend = THREE.MathUtils.clamp((x - 14.5) / 5.5, 0, 1);
    const zBlend = 1 - THREE.MathUtils.clamp((z - 32.5) / 4.0, 0, 1);
    const lift = 0.32 * (0.35 + 0.65 * xBlend * zBlend);
    return -0.02 + lift;
  };
  addPlateau(seHeadlandParent, seHarborPeninsulaPoly, 0.30, -5.0, mats.emeraldGrass, mats.cliffMid, {
    name: 'se-harbor-peninsula',
    seed: 11,
    gridStep: 1.5,
    segLen: 1.5,
    evalTopY: evalSePeninsulaY,
    overhang: 0.48,
    capThickness: 0.68,
    flare: 0.085
  });

  // Gentle stone steps descending from SE Headland (Y = 1.2) down to River Footbridge bank [Editable Structure]
  const headlandStepsGroup = new THREE.Group();
  headlandStepsGroup.name = 'headland-bridge-stairs';
  for (let i = 0; i < 4; i++) {
    const stepTop = 1.2 * (1 - (i + 1) / 4);
    if (stepTop <= 0.05) continue;
    addBox(headlandStepsGroup, 3.0, stepTop, 0.95, 22.8, stepTop, 11.2 - i * 0.65, mats.plazaMid, {
      name: `headland-bridge-step-${i + 1}`,
      isGround: true
    });
  }
  wrapAsPivotBuiltin(seHeadlandParent, 'struct_stairs_headland', 'Headland Stone Steps', headlandStepsGroup);

  /* -------------------------------------------------------
     ZONE 3 — Mid-Left Market Terrace (Y = 4.5) [Editable Zone: marketTerrace]
     with multi-flight stone stairs down to Center Plaza (Y = 0) & up to Station (Y = 8.5)
     ------------------------------------------------------- */

  const marketZone = createEditableZoneGroup('marketTerrace');
  island.add(marketZone.holder);
  const marketParent = marketZone.content;

  const marketPoly = [
    [-39.8, -14.8], [-21.0, -14.8], [-19.8, -9.5], [-20.0, 2.6],
    [-26.5, 3.6], [-38.2, 3.2], [-40.8, -3.5], [-40.6, -10.8]
  ];
  addPlateau(marketParent, marketPoly, 4.5, -0.3, mats.emeraldGrass, mats.cliffLight, {
    name: 'west-market-terrace',
    seed: 7,
    gridStep: 1.6,
    segLen: 1.6,
    overhang: 0.48,
    capThickness: 0.62,
    flare: 0.08
  });

  // Cobblestone market square pad inlaid on Market Terrace (Y = 4.55)
  addBox(marketParent, 16.6, 0.08, 13.8, -30, 4.54, -6, mats.plazaCurb, { castShadow: false });
  addBox(marketParent, 15.6, 0.08, 12.8, -30, 4.57, -6, mats.plazaLight, {
    name: 'market-cobble-pad',
    isGround: true,
    castShadow: false,
    uvTileSize: 4.0
  });

  // Multi-flight walled stone staircase descending East from Market Terrace to Center Plaza [Editable Structure]
  const marketPlazaStairs = new THREE.Group();
  marketPlazaStairs.name = 'stairs-market-to-plaza';
  const upperFlightSteps = 5;
  for (let i = 0; i < upperFlightSteps; i++) {
    const stepTop = 4.5 - ((i + 1) / upperFlightSteps) * 2.25;
    const sx = -19.6 + i * 0.52;
    addBox(marketPlazaStairs, 0.58, stepTop, 4.4, sx, stepTop, -5.0, mats.plazaLight, {
      name: `market-plaza-upper-step-${i + 1}`,
      isGround: true
    });
    const wallTop = stepTop + 0.68;
    addBox(marketPlazaStairs, 0.62, wallTop, 0.45, sx, wallTop, -7.45, mats.viaductStone);
    addBox(marketPlazaStairs, 0.62, wallTop, 0.45, sx, wallTop, -2.55, mats.viaductStone);
  }

  addBox(marketPlazaStairs, 2.2, 2.25, 4.4, -16.1, 2.25, -5.0, mats.plazaWarm, {
    name: 'market-plaza-landing',
    isGround: true
  });
  addBox(marketPlazaStairs, 2.25, 2.93, 0.45, -16.1, 2.93, -7.45, mats.viaductStone);
  addBox(marketPlazaStairs, 2.25, 2.93, 0.45, -16.1, 2.93, -2.55, mats.viaductStone);

  const lowerFlightSteps = 5;
  for (let i = 0; i < lowerFlightSteps; i++) {
    const stepTop = 2.25 * (1 - (i + 1) / lowerFlightSteps);
    const sx = -14.7 + i * 0.52;
    if (stepTop > 0.05) {
      addBox(marketPlazaStairs, 0.58, stepTop, 4.4, sx, stepTop, -5.0, mats.plazaLight, {
        name: `market-plaza-lower-step-${i + 1}`,
        isGround: true
      });
    }
    const wallTop = Math.max(0.68, stepTop + 0.68);
    addBox(marketPlazaStairs, 0.62, wallTop, 0.45, sx, wallTop, -7.45, mats.viaductStone);
    addBox(marketPlazaStairs, 0.62, wallTop, 0.45, sx, wallTop, -2.55, mats.viaductStone);
  }
  wrapAsPivotBuiltin(island, 'struct_stairs_market_plaza', 'Market-to-Plaza Stone Stairs', marketPlazaStairs);

  // Safe stone stairs + wooden railing climbing North from Market Terrace to Station Terrace [Editable Structure]
  const marketStationStairs = new THREE.Group();
  marketStationStairs.name = 'stairs-market-to-station';
  const marketStationSteps = 9;
  for (let i = 0; i < marketStationSteps; i++) {
    const stepTop = 4.5 + ((i + 1) / marketStationSteps) * 4.0;
    const sz = -15.1 - i * 0.42;
    addBox(marketStationStairs, 3.4, stepTop, 0.48, -24.5, stepTop, sz, mats.plazaLight, {
      name: `market-station-step-${i + 1}`,
      isGround: true
    });
    addBox(marketStationStairs, 0.22, 0.85, 0.22, -26.1, stepTop + 0.85, sz, mats.woodBeam);
    addBox(marketStationStairs, 0.22, 0.85, 0.22, -22.9, stepTop + 0.85, sz, mats.woodBeam);
  }
  wrapAsPivotBuiltin(island, 'struct_stairs_market_station', 'Market-to-Station Stone Stairs', marketStationStairs);

  /* -------------------------------------------------------
     ZONE 4 — Grand Center Cobblestone Plaza (Y = 0) & SW Farm Valley [Editable Zone: farmValley]
     ------------------------------------------------------- */

  addBox(island, 31.2, 0.08, 27.2, -1, 0.03, 1, mats.plazaCurb, { name: 'plaza-outer-curb', castShadow: false });
  addBox(island, 29.8, 0.08, 25.8, -1, 0.06, 1, mats.plazaLight, {
    name: 'center-cobblestone-plaza',
    isGround: true,
    castShadow: false,
    uvTileSize: 4.0
  });

  const plazaInlays = [
    [-9.5, -6.5, 9.5, 7.5, mats.plazaMid],
    [7.2, -6.2, 9.8, 8.0, mats.plazaWarm],
    [-9.0, 8.2, 10.0, 7.2, mats.plazaWarm],
    [7.4, 8.0, 9.2, 7.6, mats.plazaMid]
  ];
  plazaInlays.forEach(([px, pz, pw, pd, pmat], idx) => {
    addBox(island, pw, 0.02, pd, px, 0.064, pz, pmat, { name: `plaza-inlay-${idx}`, castShadow: false, uvTileSize: 4.0 });
  });

  const courtRing = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 6.0, 0.04, 16), mats.plazaCurb);
  courtRing.position.set(-1, 0.045, 2);
  courtRing.receiveShadow = true;
  island.add(courtRing);

  const courtCenter = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.1, 0.04, 16), mats.plazaMid);
  courtCenter.position.set(-1, 0.05, 2);
  courtCenter.receiveShadow = true;
  island.add(courtCenter);

  // Textured stone/cobblestone road network at Y = 0.075 (cleanly above plaza inlays, zero z-fighting)
  buildTexturedTownRoads(island, groundMeshes);

  // Grand multi-flight walled staircase climbing North from Center Plaza to NW Station Ridge [Editable Structure]
  const plazaStationStairs = new THREE.Group();
  plazaStationStairs.name = 'stairs-plaza-to-station';
  const plazaStationSteps = 16;
  for (let i = 0; i < plazaStationSteps; i++) {
    const stepTop = ((i + 1) / plazaStationSteps) * 8.5;
    const sz = -11.8 - i * 0.42;
    addBox(plazaStationStairs, 4.8, stepTop, 0.5, -6.0, stepTop, sz, mats.plazaLight, {
      name: `plaza-station-step-${i + 1}`,
      isGround: true
    });
    const wallTop = stepTop + 0.68;
    addBox(plazaStationStairs, 0.45, wallTop, 0.54, -8.65, wallTop, sz, mats.viaductStone);
    addBox(plazaStationStairs, 0.45, wallTop, 0.54, -3.35, wallTop, sz, mats.viaductStone);
  }
  wrapAsPivotBuiltin(island, 'struct_stairs_plaza_station', 'Plaza-to-Station Stone Stairs', plazaStationStairs);

  // South-West Farm Valley (Y = 0) [Editable Zone: farmValley]
  const farmZone = createEditableZoneGroup('farmValley');
  island.add(farmZone.holder);
  const farmParent = farmZone.content;

  // Keep north edge fixed (grass z=7.5, soil z=9.8) so Barn/Windmill/Greenhouse/van stay untouched;
  // extend southern boundary smoothly down to z=40.5 (grass) and z=38.8 (soil)
  addBox(farmParent, 21.4, 0.45, 33.0, -28, 0.03, 24.0, mats.meadowGrass, {
    name: 'sw-farm-valley-grass',
    isGround: true,
    castShadow: false,
    uvTileSize: 7.5
  });
  addBox(farmParent, 18.0, 0.06, 29.0, -28.4, 0.055, 24.3, mats.farmSoil, {
    name: 'sw-farm-valley-soil',
    isGround: true,
    castShadow: false
  });

  // Dirt path + wooden gate connecting SW Plaza opening to Farm Valley
  addBox(island, 6.0, 0.06, 4.4, -17.4, 0.055, 11.2, mats.plazaWarm, {
    name: 'plaza-farm-path',
    isGround: true,
    castShadow: false
  });
  const farmGate = buildWoodenFarmGate(island, mats, { x: -17.2, y: 0.0, z: 11.2 });
  registerBuiltinEditable('struct_farm_gate', 'Wooden Farm Gate', farmGate);

  // Exposed tree roots clinging along South-West farm cliff edge
  addExposedCliffRoots(island, mats.rootWood);

  /* -------------------------------------------------------
     ZONE 5 — Smooth Turquoise River, Waterfall & SE Harbor Pier (Y = -0.5)
     ------------------------------------------------------- */

  buildSmoothRiverAndWaterfall(island, groundMeshes, mats);
  buildHarborPier(island, groundMeshes, mats);

  /* -------------------------------------------------------
     Organic Shoreline Foam, Boulders & Framing Perimeter Trees
     ------------------------------------------------------- */

  addShorelineFoam(island, mats.foam, mainWestPoly, seHeadlandPoly, seHarborPeninsulaPoly);
  addInstancedShoreBoulders(island, mats.cliffMid);
  addInstancedPerimeterTrees(island, northParent, eastSlopeParent);

  return island;
}


/* =========================================================
   Editable 8-PNG Surface & Road Texture Engine (./assets/texture png/)
   - GroundTilesColor/Normal, GroundTiles2Color/Normal, GroundTilesBrokenColor/Normal
   - GroundGrassColor, GroundSandColor
   ========================================================= */

const SURFACE_TEXTURE_PATHS = Object.freeze({
  GroundTiles: {
    color: './assets/texture png/GroundTilesColor.png',
    normal: './assets/texture png/GroundTilesNormal.png'
  },
  GroundTiles2: {
    color: './assets/texture png/GroundTiles2Color.png',
    normal: './assets/texture png/GroundTiles2Normal.png'
  },
  GroundTilesBroken: {
    color: './assets/texture png/GroundTilesBrokenColor.png',
    normal: './assets/texture png/GroundTilesBrokenNormal.png'
  },
  GroundGrass: {
    color: './assets/texture png/GroundGrassColor.png',
    normal: null
  },
  GroundSand: {
    color: './assets/texture png/GroundSandColor.png',
    normal: null
  }
});

const surfaceImageLoader = new THREE.ImageLoader();
const surfaceImageCache = new Map();
const surfaceTexturePairCache = new Map(); // presetKey -> Promise<{ colorTex, normalTex }>

const surfaceRefs = {
  grassMats: [],
  sandMats: [],
  plazaMats: [],
  roadsGroup: null,
  roadEntries: [] // [{ mesh, mat, baseRepeatX, baseRepeatY, weathered }]
};

function loadSharedSurfaceImage(rawPath) {
  if (!rawPath) return Promise.resolve(null);
  if (surfaceImageCache.has(rawPath)) return surfaceImageCache.get(rawPath);
  const url = encodeURI(rawPath);
  const promise = new Promise((resolve) => {
    surfaceImageLoader.load(
      url,
      (img) => resolve(img),
      undefined,
      (err) => {
        console.warn(`[Sunrail Surfaces] Texture unavailable (${url}):`, err?.message || err);
        resolve(null);
      }
    );
  });
  surfaceImageCache.set(rawPath, promise);
  return promise;
}

function createTiledTextureFromImage(img, isColor, repeatX = 1, repeatY = 1) {
  if (!img) return null;
  const tex = new THREE.Texture(img);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function getSharedSurfaceTextures(presetKey) {
  const spec = SURFACE_TEXTURE_PATHS[presetKey];
  if (!spec) return Promise.resolve({ colorTex: null, normalTex: null });
  if (surfaceTexturePairCache.has(presetKey)) return surfaceTexturePairCache.get(presetKey);

  const promise = Promise.all([
    loadSharedSurfaceImage(spec.color),
    loadSharedSurfaceImage(spec.normal)
  ]).then(([colorImg, normalImg]) => ({
    colorTex: createTiledTextureFromImage(colorImg, true, 1, 1),
    normalTex: createTiledTextureFromImage(normalImg, false, 1, 1)
  }));

  surfaceTexturePairCache.set(presetKey, promise);
  return promise;
}

async function applyRoadSurfaceTextures(roadPreset, repeatScale) {
  if (!surfaceRefs.roadsGroup) return;

  const isOff = roadPreset === 'none';
  surfaceRefs.roadsGroup.visible = !isOff;
  if (isOff) return;

  const activeKey = SURFACE_TEXTURE_PATHS[roadPreset] ? roadPreset : 'GroundTiles';
  const spec = SURFACE_TEXTURE_PATHS[activeKey];
  const [colorImg, normalImg] = await Promise.all([
    loadSharedSurfaceImage(spec.color),
    loadSharedSurfaceImage(spec.normal)
  ]);

  // Guard if user switched presets while async load was in flight
  if (townContext.surfaceTextures.road !== roadPreset) return;

  const scale = THREE.MathUtils.clamp(Number(repeatScale) || 1.0, 0.35, 3.5);
  for (const entry of surfaceRefs.roadEntries) {
    const repX = Math.max(0.25, entry.baseRepeatX * scale);
    const repY = Math.max(0.25, entry.baseRepeatY * scale);

    entry.mat.map?.dispose();
    entry.mat.normalMap?.dispose();

    const cTex = createTiledTextureFromImage(colorImg, true, repX, repY);
    const nTex = createTiledTextureFromImage(normalImg, false, repX, repY);

    entry.mat.map = cTex;
    entry.mat.normalMap = nTex;
    entry.mat.normalScale.set(0.65, 0.65);
    entry.mat.color.setHex(cTex ? (entry.weathered ? 0xf3eadc : 0xffffff) : (entry.weathered ? 0xd8cbb6 : 0xe3d8c6));
    entry.mat.roughness = entry.weathered ? 0.92 : 0.86;
    entry.mat.needsUpdate = true;
  }
}

async function applyMaterialGroupTexture(matEntries, presetKey, expectedField) {
  if (!matEntries?.length) return;

  if (!presetKey || presetKey === 'default' || !SURFACE_TEXTURE_PATHS[presetKey]) {
    for (const item of matEntries) {
      item.mat.map = null;
      item.mat.normalMap = null;
      item.mat.color.setHex(item.baseColor);
      item.mat.flatShading = true;
      item.mat.needsUpdate = true;
    }
    return;
  }

  const { colorTex, normalTex } = await getSharedSurfaceTextures(presetKey);
  if (townContext.surfaceTextures[expectedField] !== presetKey) return;

  for (const item of matEntries) {
    item.mat.map = colorTex;
    item.mat.normalMap = normalTex;
    if (normalTex) item.mat.normalScale.set(0.55, 0.55);
    item.mat.color.setHex(colorTex ? item.texturedTint : item.baseColor);
    item.mat.flatShading = !colorTex;
    item.mat.needsUpdate = true;
  }
}

export function applySurfaceTextures(partial = {}) {
  const cfg = partial && typeof partial === 'object' ? partial : {};
  const next = {
    ...townContext.surfaceTextures,
    ...(typeof cfg.road === 'string' ? { road: cfg.road } : {}),
    ...(Number.isFinite(Number(cfg.roadRepeatScale))
      ? { roadRepeatScale: Math.round(THREE.MathUtils.clamp(Number(cfg.roadRepeatScale), 0.4, 3.0) * 100) / 100 }
      : {}),
    ...(typeof cfg.plaza === 'string' ? { plaza: cfg.plaza } : {}),
    ...(typeof cfg.grass === 'string' ? { grass: cfg.grass } : {}),
    ...(typeof cfg.sand === 'string' ? { sand: cfg.sand } : {})
  };

  townContext.surfaceTextures = next;

  applyRoadSurfaceTextures(next.road, next.roadRepeatScale);
  applyMaterialGroupTexture(surfaceRefs.plazaMats, next.plaza, 'plaza');
  applyMaterialGroupTexture(surfaceRefs.grassMats, next.grass, 'grass');
  applyMaterialGroupTexture(surfaceRefs.sandMats, next.sand, 'sand');

  return { ...next };
}

export function getSurfaceTextures() {
  return { ...townContext.surfaceTextures };
}

function buildTexturedTownRoads(parent, groundMeshes) {
  const roads = new THREE.Group();
  roads.name = 'textured-town-roads';
  surfaceRefs.roadsGroup = roads;
  surfaceRefs.roadEntries = [];

  const ROAD_TOP_Y = 0.075;
  const SLAB_H = 0.022;
  const TILE_SIZE = 3.2;

  function addRoadStrip({ name, x, z, width, depth, rotY = 0, broken = false, yBoost = 0 }) {
    const mat = new THREE.MeshStandardMaterial({
      color: broken ? 0xd8cbb6 : 0xe3d8c6,
      roughness: broken ? 0.92 : 0.86,
      metalness: 0.02
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, SLAB_H, depth), mat);
    mesh.position.set(x, ROAD_TOP_Y + yBoost - SLAB_H * 0.5, z);
    mesh.rotation.y = rotY;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = name;
    roads.add(mesh);
    groundMeshes.push(mesh);

    surfaceRefs.roadEntries.push({
      mesh,
      mat,
      baseRepeatX: Math.max(0.5, width / TILE_SIZE),
      baseRepeatY: Math.max(0.5, depth / TILE_SIZE),
      weathered: broken
    });
    return mesh;
  }

  // -------------------------------------------------------
  // 1. Main Plaza Promenade (Market Terrace stairs x = -12.5 -> Fountain z = 2 -> lower river bridge x = 13.2)
  // -------------------------------------------------------

  addRoadStrip({
    name: 'road-promenade-west',
    x: -8.7,
    z: 2.0,
    width: 7.6,
    depth: 3.4
  });

  addRoadStrip({
    name: 'road-market-stairs-link',
    x: -12.1,
    z: -2.4,
    width: 3.0,
    depth: 5.5,
    yBoost: 0.002
  });

  // Circular Tiled Stone Apron wrapping smoothly around the Town Fountain (-1, 2)
  const ringOuterR = 5.65;
  const ringInnerR = 3.65;
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xe3d8c6,
    roughness: 0.86,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  const fountainApron = new THREE.Mesh(new THREE.RingGeometry(ringInnerR, ringOuterR, 28), ringMat);
  fountainApron.rotation.x = -Math.PI / 2;
  fountainApron.position.set(-1.0, ROAD_TOP_Y + 0.005, 2.0);
  fountainApron.receiveShadow = true;
  fountainApron.name = 'road-fountain-ring';
  roads.add(fountainApron);
  groundMeshes.push(fountainApron);
  surfaceRefs.roadEntries.push({
    mesh: fountainApron,
    mat: ringMat,
    baseRepeatX: (ringOuterR * 2) / TILE_SIZE,
    baseRepeatY: (ringOuterR * 2) / TILE_SIZE,
    weathered: false
  });

  addRoadStrip({
    name: 'road-promenade-east',
    x: 8.05,
    z: 2.0,
    width: 10.3,
    depth: 3.4
  });

  addRoadStrip({
    name: 'road-se-bridge-avenue',
    x: 11.8,
    z: 13.4,
    width: 3.2,
    depth: 19.4,
    broken: true,
    yBoost: 0.002
  });

  // -------------------------------------------------------
  // 2. North-South Avenue (North Station stairs z = -11.5 -> Clocktower/Cafe -> South Plaza z = 11.5)
  // -------------------------------------------------------

  addRoadStrip({
    name: 'road-north-station-crosswalk',
    x: -0.6,
    z: -10.3,
    width: 12.6,
    depth: 2.8,
    yBoost: 0.003
  });

  addRoadStrip({
    name: 'road-ns-avenue-north',
    x: -1.0,
    z: -7.45,
    width: 3.4,
    depth: 8.1
  });

  addRoadStrip({
    name: 'road-clocktower-cafe-spur',
    x: 4.2,
    z: -4.4,
    width: 7.0,
    depth: 2.6,
    yBoost: 0.002
  });

  addRoadStrip({
    name: 'road-ns-avenue-south',
    x: -1.0,
    z: 9.8,
    width: 3.4,
    depth: 5.2
  });

  addRoadStrip({
    name: 'road-south-plaza-walkway',
    x: 5.4,
    z: 11.2,
    width: 11.8,
    depth: 2.8,
    broken: true,
    yBoost: 0.003
  });

  // -------------------------------------------------------
  // 3. Farm Lane (branching west through wooden Farm Gate x = -17.2, z = 11.2 into SW Farm yard)
  // -------------------------------------------------------

  addRoadStrip({
    name: 'road-farm-lane-approach',
    x: -10.4,
    z: 11.2,
    width: 16.0,
    depth: 3.0,
    broken: true,
    yBoost: 0.003
  });

  addRoadStrip({
    name: 'road-farm-yard-entry',
    x: -22.2,
    z: 11.6,
    width: 7.8,
    depth: 2.8,
    rotY: -0.14,
    broken: true,
    yBoost: 0.001
  });

  parent.add(roads);
  // Apply initial default surface textures (GroundTiles on roads; flat defaults on plaza/grass/sand)
  applySurfaceTextures(townContext.surfaceTextures);
  return roads;
}

/* =========================================================
   Sub-Builders: Viaduct, Tunnels, Farm Gate, Smooth River, Waterfall & Pier
   ========================================================= */

function buildTunnelPortal(parent, mats, { x, y, z, facing = 1 }) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  if (facing === -1) group.rotation.y = Math.PI;

  const cavity = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.0, 3.3), mats.tunnelDark);
  cavity.position.set(-1.1, 1.5, 0);
  group.add(cavity);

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
  const deckThickness = 0.75;
  const archTopY = deckY - deckThickness; // 7.75

  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(totalLen, deckThickness, width), mats.viaductStone);
  deckMesh.position.set(centerX, deckY - deckThickness * 0.5, z);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  deckMesh.name = 'viaduct-rail-deck';
  viaduct.add(deckMesh);
  groundMeshes.push(deckMesh);

  [-1, 1].forEach((side) => {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.45, 0.42), mats.viaductTrim);
    curb.position.set(centerX, deckY + 0.225, z + side * (width * 0.5 - 0.21));
    curb.castShadow = true;
    curb.receiveShadow = true;
    viaduct.add(curb);
  });

  const numArches = 3;
  const pierW = 1.65;
  const clearSpan = (totalLen - pierW * (numArches + 1)) / numArches;
  const pierH = archTopY - baseY;

  for (let p = 0; p <= numArches; p++) {
    const px = startX + pierW * 0.5 + p * (clearSpan + pierW);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(pierW, pierH, width - 0.3), mats.viaductStone);
    pier.position.set(px, baseY + pierH * 0.5, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    viaduct.add(pier);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.55, 1.1, width + 0.35), mats.viaductTrim);
    plinth.position.set(px, baseY + 0.55, z);
    viaduct.add(plinth);
  }

  const archRadius = clearSpan * 0.5;
  const archSpringY = archTopY - archRadius - 0.35;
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

  if (parent) parent.add(viaduct);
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
  if (parent) parent.add(group);
  return group;
}

function buildWoodenFarmGate(parent, mats, { x, y, z }) {
  const gate = new THREE.Group();
  gate.position.set(x, y, z);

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

  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 5.4), mats.woodWarm);
  beam.position.set(0, 2.45, 0);
  beam.castShadow = true;
  gate.add(beam);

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
  return gate;
}

/* =========================================================
   Smooth Continuous Turquoise River & Foamy Waterfall (Y = 3.2 -> Y = -0.6)
   ========================================================= */

function createFlowingRiverMaterial() {
  riverShaderMaterial = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uWaterDeep: { value: new THREE.Color(0x36cde0) },    // Bright sunlit anime turquoise
      uWaterBright: { value: new THREE.Color(0x76f0f8) },  // Luminous aqua current highlights
      uFoamColor: { value: new THREE.Color(0xf7feff) }
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.y += sin(uv.y * 24.0 - uTime * 4.0 + uv.x * 4.0) * 0.035;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uWaterDeep;
      uniform vec3 uWaterBright;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      void main() {
        float flow = vUv.y * 12.0 - uTime * 2.2;
        float s1 = sin(vUv.x * 11.0 + sin(flow * 1.3) * 1.1) * sin(flow * 2.1);
        float s2 = cos(vUv.x * 17.0 - flow * 2.9 + sin(vUv.y * 14.0));
        float current = smoothstep(0.18, 0.80, (s1 + s2) * 0.5 + 0.4);

        vec3 col = mix(uWaterDeep, uWaterBright, current * 0.72);

        // Clean frothy white foam edges hugging both banks
        float edgeDist = min(vUv.x, 1.0 - vUv.x);
        float bankFoam = (1.0 - smoothstep(0.0, 0.14, edgeDist)) * (0.65 + 0.35 * sin(flow * 3.2 + vUv.x * 7.0));

        // Delicate anime white current lines down the stream + frothy crest approaching the waterfall lip
        float centerRibbon = smoothstep(0.72, 0.95, s1) * 0.42;
        float lipRush = smoothstep(0.84, 1.0, vUv.y) * 0.72;

        float foam = clamp(bankFoam * 0.75 + centerRibbon + lipRush, 0.0, 0.94);
        col = mix(col, uFoamColor, foam);

        gl_FragColor = vec4(col, 0.95);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  return riverShaderMaterial;
}

function createWaterfallSheetMaterial() {
  waterfallShaderMaterial = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWaterTop: { value: new THREE.Color(0x5ae7f5) },
      uWaterMid: { value: new THREE.Color(0x39cbe2) },
      uFoamColor: { value: new THREE.Color(0xf8ffff) }
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float wave = sin(uv.x * 12.0 + uTime * 5.0) * 0.045 * sin(uv.y * 3.14159);
        p.z += wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uWaterTop;
      uniform vec3 uWaterMid;
      uniform vec3 uFoamColor;
      varying vec2 vUv;

      void main() {
        // vUv.y = 0 at waterfall lip, 1 at ocean plunge base
        float rush = vUv.y * 4.5 - uTime * 4.2;

        // Crisp anime vertical rushing water ribbons
        float streamA = sin(vUv.x * 22.0 + sin(rush * 0.9) * 0.4) * 0.5 + 0.5;
        float streamB = sin(vUv.x * 36.0 - sin(rush * 1.4) * 0.35) * 0.5 + 0.5;
        float verticalStreaks = smoothstep(0.45, 0.85, streamA * 0.65 + streamB * 0.45);
        float downwardPulse = smoothstep(0.25, 0.85, sin(rush * 3.2 + streamA * 4.0) * 0.5 + 0.5);

        vec3 baseCol = mix(uWaterTop, uWaterMid, smoothstep(0.1, 0.85, vUv.y));

        // Bright white anime foam at top crest + vertical white streaks + billowing white foot cushion
        float topCrest = 1.0 - smoothstep(0.0, 0.20, vUv.y);
        float bottomSplash = smoothstep(0.72, 0.98, vUv.y);
        float sideFade = smoothstep(0.0, 0.10, vUv.x) * (1.0 - smoothstep(0.90, 1.0, vUv.x));

        float foam = clamp(
          verticalStreaks * (0.48 + downwardPulse * 0.38) +
          topCrest * 0.78 +
          bottomSplash * 0.88,
          0.0,
          0.98
        );

        vec3 col = mix(baseCol, uFoamColor, foam);
        float alpha = (0.92 - smoothstep(0.90, 1.0, vUv.y) * 0.25) * (0.65 + 0.35 * sideFade);

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  return waterfallShaderMaterial;
}

/**
 * Builds a single smooth, continuously curved 3D parabolic waterfall sheet
 * bending organically from the river lip right below the lower bridge into the sea plunge pool.
 */
function createCurvedWaterfallGeometry({
  startX = 16.0,
  endX = 15.2,
  lipZ = 24.3,
  baseZ = 27.6,
  lipY = 0.08,
  baseY = -0.76,
  topWidth = 6.2,
  bottomWidth = 7.8,
  segU = 18,
  segV = 14
} = {}) {
  const verts = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = top crest lip, 1 = plunge foot in sea
    // Smooth parabolic waterfall drop: stays flat at lip then curves gracefully downward
    const zCurve = THREE.MathUtils.lerp(lipZ, baseZ, Math.pow(v, 0.82));
    const yCurve = THREE.MathUtils.lerp(lipY, baseY, v * v * (2.2 - 1.2 * v));
    const cx = THREE.MathUtils.lerp(startX, endX, v);
    const halfW = THREE.MathUtils.lerp(topWidth, bottomWidth, v) * 0.5;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const uCentered = (u - 0.5) * 2; // -1..+1
      // Subtle forward convex bow across the waterfall curtain so it looks sculptural, never flat
      const bowZ = (1 - uCentered * uCentered) * 0.55 * Math.sin(v * Math.PI);
      const px = cx + uCentered * halfW;
      const pz = zCurve + bowZ;
      verts.push(px, yCurve, pz);
      uvs.push(u, v);
    }
  }

  const rowStride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * rowStride + iu;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildSmoothRiverAndWaterfall(parent, groundMeshes, mats) {
  const river = new THREE.Group();
  river.name = 'smooth-turquoise-river-waterfall';
  animatedWaterEffects = [];
  waterfallSplashRings = [];
  waterfallSpraySeeds = [];

  const flowingMat = createFlowingRiverMaterial();
  const sheetMat = createWaterfallSheetMaterial();

  // 1. Elevated rocky spring basin behind the viaduct (Y = 3.2 at x = 16, z = -30)
  const basinRock = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.8, 4.2, 11), mats.cliffLight);
  basinRock.position.set(16, 1.2, -30);
  basinRock.castShadow = true;
  basinRock.receiveShadow = true;
  river.add(basinRock);

  const springPool = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.28, 11), mats.riverTurquoise);
  springPool.position.set(16, 3.25, -30);
  river.add(springPool);

  // 2. Smooth bright anime turquoise river flowing cleanly under BOTH bridges right up to the waterfall lip (z = 24.4)
  const riverWaypoints = [
    { x: 16.0, y: 3.18, z: -26.5, w: 5.4 },
    { x: 16.3, y: 2.35, z: -21.0, w: 6.0 },
    { x: 17.2, y: 1.55, z: -14.0, w: 6.6 },
    { x: 18.2, y: 0.95, z: -6.0, w: 7.0 },
    { x: 18.6, y: 0.55, z: 2.0, w: 7.0 },
    { x: 18.2, y: 0.26, z: 9.5, w: 6.8 },
    { x: 17.4, y: 0.15, z: 16.2, w: 6.6 },
    { x: 16.5, y: 0.10, z: 21.4, w: 6.3 },
    { x: 16.0, y: 0.08, z: 24.4, w: 6.2 } // Clean horizontal waterfall crest right south of lower bridge
  ];

  const stepsPerSeg = 6;
  const samples = [];
  for (let i = 0; i < riverWaypoints.length - 1; i++) {
    const a = riverWaypoints[i];
    const b = riverWaypoints[i + 1];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const smoothT = t * t * (3 - 2 * t);
      samples.push({
        x: THREE.MathUtils.lerp(a.x, b.x, t),
        y: THREE.MathUtils.lerp(a.y, b.y, smoothT),
        z: THREE.MathUtils.lerp(a.z, b.z, t),
        w: THREE.MathUtils.lerp(a.w, b.w, t)
      });
    }
  }
  samples.push(riverWaypoints[riverWaypoints.length - 1]);

  const waterVerts = [];
  const waterUVs = [];
  const bedVerts = [];
  const thickness = 0.36;
  const totalSegs = samples.length - 1;

  for (let i = 0; i < totalSegs; i++) {
    const p0 = samples[i];
    const p1 = samples[i + 1];
    const v0 = i / totalSegs;
    const v1 = (i + 1) / totalSegs;

    const l0x = p0.x - p0.w * 0.5;
    const r0x = p0.x + p0.w * 0.5;
    const l1x = p1.x - p1.w * 0.5;
    const r1x = p1.x + p1.w * 0.5;

    waterVerts.push(
      l0x, p0.y, p0.z, l1x, p1.y, p1.z, r0x, p0.y, p0.z,
      r0x, p0.y, p0.z, l1x, p1.y, p1.z, r1x, p1.y, p1.z
    );
    waterUVs.push(0, v0, 0, v1, 1, v0, 1, v0, 0, v1, 1, v1);

    const by0 = p0.y - thickness;
    const by1 = p1.y - thickness;
    bedVerts.push(
      l0x - 0.35, by0, p0.z, l1x - 0.35, by1, p1.z, r0x + 0.35, by0, p0.z,
      r0x + 0.35, by0, p0.z, l1x - 0.35, by1, p1.z, r1x + 0.35, by1, p1.z
    );
  }

  const riverWaterGeo = new THREE.BufferGeometry();
  riverWaterGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(waterVerts), 3));
  riverWaterGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(waterUVs), 2));
  riverWaterGeo.computeVertexNormals();
  const riverWaterMesh = new THREE.Mesh(riverWaterGeo, flowingMat);
  riverWaterMesh.name = 'animated-turquoise-river';
  river.add(riverWaterMesh);

  const riverBedGeo = new THREE.BufferGeometry();
  riverBedGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bedVerts), 3));
  riverBedGeo.computeVertexNormals();
  const riverBedMesh = new THREE.Mesh(riverBedGeo, mats.cliffLight);
  riverBedMesh.receiveShadow = true;
  river.add(riverBedMesh);

  // Reusable arched wooden footbridge spanning the turquoise river
  function addArchedFootbridge({ name, x, y, z, span, width, archHeight, rotY }) {
    const bridge = new THREE.Group();
    bridge.name = name;
    bridge.position.set(x, y, z);
    bridge.rotation.y = rotY;

    const segs = 5;
    const segLen = span / segs;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const tMid = (t0 + t1) * 0.5;
      const sx = (tMid - 0.5) * span;
      const y0 = Math.sin(t0 * Math.PI) * archHeight;
      const y1 = Math.sin(t1 * Math.PI) * archHeight;
      const sy = (y0 + y1) * 0.5;
      const slopeZ = Math.atan2(y1 - y0, segLen);

      const plank = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.12, 0.26, width), mats.woodDeck);
      plank.position.set(sx, sy, 0);
      plank.rotation.z = slopeZ;
      plank.castShadow = true;
      plank.receiveShadow = true;
      plank.name = `${name}-plank-${s + 1}`;
      bridge.add(plank);
      groundMeshes.push(plank);

      [-width * 0.45, width * 0.45].forEach((bz) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.08, 0.14, 0.14), mats.woodBeam);
        rail.position.set(sx, sy + 0.88, bz);
        rail.rotation.z = slopeZ;
        rail.castShadow = true;
        bridge.add(rail);
      });
    }

    for (let p = 0; p <= segs; p++) {
      const t = p / segs;
      const px = (t - 0.5) * span;
      const py = Math.sin(t * Math.PI) * archHeight;
      [-width * 0.45, width * 0.45].forEach((bz) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 0.18), mats.woodBeam);
        post.position.set(px, py + 0.46, bz);
        post.castShadow = true;
        bridge.add(post);
      });
    }

    river.add(bridge);
    return bridge;
  }

  // Bridge 1 (Upper North Arched Wooden Footbridge) [Editable Structure]
  const upperBridge = addArchedFootbridge({
    name: 'river-footbridge-upper',
    x: 18.6,
    y: 0.55,
    z: 2.8,
    span: 8.6,
    width: 2.8,
    archHeight: 0.72,
    rotY: -0.05
  });
  registerBuiltinEditable('struct_bridge_upper', 'Upper Wooden River Bridge', upperBridge);

  const sePlazaWalkway = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 9.6), mats.plazaMid);
  sePlazaWalkway.position.set(11.5, 0.01, 18.6);
  sePlazaWalkway.rotation.y = 0.06;
  sePlazaWalkway.receiveShadow = true;
  sePlazaWalkway.name = 'se-plaza-bridge-walkway';
  river.add(sePlazaWalkway);
  groundMeshes.push(sePlazaWalkway);

  // Bridge 2 (Lower Grand Arched Wooden Bridge) [Editable Structure]
  const lowerBridge = addArchedFootbridge({
    name: 'river-footbridge-lower',
    x: 16.9,
    y: 0.02,
    z: 22.8,
    span: 10.2,
    width: 3.8,
    archHeight: 1.35,
    rotY: -0.04
  });
  registerBuiltinEditable('struct_bridge_lower', 'Lower Wooden River Bridge', lowerBridge);

  // 3. Single Seamless Curved 3D Anime Waterfall Sheet plunging cleanly south of the lower bridge!
  //    Zero flat intersecting planes, zero checkerboard patches.
  const waterfallGeo = createCurvedWaterfallGeometry({
    startX: 16.0,
    endX: 15.2,
    lipZ: 24.3,
    baseZ: 28.0,
    lipY: 0.08,
    baseY: -0.78,
    topWidth: 6.2,
    bottomWidth: 7.8,
    segU: 18,
    segV: 14
  });
  const waterfallMesh = new THREE.Mesh(waterfallGeo, sheetMat);
  waterfallMesh.name = 'curved-anime-waterfall';
  river.add(waterfallMesh);

  // Sculpted dark cliff rock sill directly behind the waterfall curtain (so nothing hollow shows through)
  const sillRock = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.3, 1.4), mats.cliffMid);
  sillRock.position.set(15.9, -0.58, 24.4);
  river.add(sillRock);

  // 4. Clean Luminous Anime Splash Pool & 2 Delicate Expanding Foam Ripples at Base (z = 28.2)
  const splashCushion = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 24),
    new THREE.MeshBasicMaterial({
      color: 0xeefdff,
      transparent: true,
      opacity: 0.58,
      depthWrite: false
    })
  );
  splashCushion.rotation.x = -Math.PI / 2;
  splashCushion.scale.set(1.22, 0.72, 1);
  splashCushion.position.set(15.2, -0.55, 28.2);
  river.add(splashCushion);

  [0.0, 0.5].forEach((phase) => {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf4feff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.6, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(15.1, -0.53, 28.4);
    ring.userData = { phase };
    river.add(ring);
    waterfallSplashRings.push(ring);
  });

  // 5. 48 Instanced Soft Anime Spray Droplets & Billowing Mist Puffs rising cleanly at the waterfall foot
  const sprayCount = 48;
  const sprayGeo = new THREE.IcosahedronGeometry(0.32, 1);
  const sprayMat = new THREE.MeshBasicMaterial({
    color: 0xf8ffff,
    transparent: true,
    opacity: 0.78,
    depthWrite: false
  });
  waterfallSprayInst = new THREE.InstancedMesh(sprayGeo, sprayMat, sprayCount);
  waterfallSprayInst.name = 'waterfall-spray-mist';

  for (let i = 0; i < sprayCount; i++) {
    const isMist = i >= 24;
    const u = ((i * 0.6180339) % 1) * 2 - 1;
    waterfallSpraySeeds.push({
      isMist,
      u,
      phase: i / sprayCount,
      speed: isMist ? (0.42 + (i % 5) * 0.07) : (0.9 + (i % 4) * 0.14),
      size: isMist ? (1.05 + (i % 4) * 0.32) : (0.42 + (i % 3) * 0.15)
    });
  }
  river.add(waterfallSprayInst);

  parent.add(river);
}

function updateWaterfall(elapsed) {
  if (riverShaderMaterial) {
    riverShaderMaterial.uniforms.uTime.value = elapsed;
  }
  if (waterfallShaderMaterial) {
    waterfallShaderMaterial.uniforms.uTime.value = elapsed;
  }

  for (const ring of waterfallSplashRings) {
    const t = (elapsed * 0.55 + ring.userData.phase) % 1;
    const scaleX = 0.85 + t * 0.95;
    const scaleY = 0.65 + t * 0.72;
    ring.scale.set(scaleX, scaleY, 1);
    ring.material.opacity = Math.sin(t * Math.PI) * 0.65;
  }

  if (waterfallSprayInst && waterfallSpraySeeds.length > 0) {
    for (let i = 0; i < waterfallSpraySeeds.length; i++) {
      const s = waterfallSpraySeeds[i];
      const t = (elapsed * s.speed + s.phase) % 1;

      if (!s.isMist) {
        // Arcing white spray droplets tumbling cleanly along the curved waterfall drop
        const x = THREE.MathUtils.lerp(16.0 + s.u * 2.7, 15.1 + s.u * 3.6, t);
        const z = THREE.MathUtils.lerp(24.5, 28.4, t);
        const y = THREE.MathUtils.lerp(0.14, -0.54, t * t) + Math.sin(t * Math.PI) * 0.25;
        const sc = s.size * (0.65 + Math.sin(t * Math.PI) * 0.5);
        dummy.position.set(x, y, z);
        dummy.rotation.set(elapsed * 2.5 + i, elapsed * 1.8, i);
        dummy.scale.setScalar(sc);
      } else {
        // Soft billowing white anime mist clouds cushioning the waterfall plunge
        const x = 15.1 + s.u * 3.8 + Math.sin(elapsed * 0.9 + i) * 0.5;
        const z = 28.0 + Math.cos(elapsed * 0.8 + i) * 0.55;
        const y = -0.52 + t * 1.55;
        const sc = s.size * Math.sin(t * Math.PI) * 1.28;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, elapsed * 0.6 + i, 0);
        dummy.scale.set(sc * 1.25, sc * 0.8, sc * 1.25);
      }

      dummy.updateMatrix();
      waterfallSprayInst.setMatrixAt(i, dummy.matrix);
    }
    waterfallSprayInst.instanceMatrix.needsUpdate = true;
  }
}

function buildHarborPier(parent, groundMeshes, mats) {
  const harbor = new THREE.Group();
  harbor.name = 'se-wooden-harbor-pier';

  const dockTopY = -0.35;
  const deckH = 0.28;

  function addDeckSegment(name, w, d, x, topY, z, mat = mats.woodDeck) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, deckH, d), mat);
    mesh.position.set(x, topY - deckH * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    harbor.add(mesh);
    groundMeshes.push(mesh);
    return mesh;
  }

  // 1. Smooth 2-step wooden bridge-to-boardwalk landing right off the lower arched bridge (x: 21.5..23.2, z: 23.0)
  addDeckSegment('harbor-bridge-ramp-1', 1.2, 3.8, 21.9, -0.10, 23.0);
  addDeckSegment('harbor-bridge-ramp-2', 1.2, 4.0, 22.8, -0.23, 23.1);

  [-1.9, 1.9].forEach((oz) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 0.18), mats.woodBeam);
    beam.position.set(22.35, -0.06, 23.05 + oz);
    beam.rotation.z = -0.13;
    harbor.add(beam);
  });

  // 2. Continuous Cozy Wooden Boardwalk hugging the SE rocky Lighthouse Headland (x: 22.8..35.4, z: 20.4..25.8)
  // Hosts the Wooden Boathouse (28.4, -0.35, 22.6) directly beside the Lighthouse cliff foot!
  addDeckSegment('harbor-boardwalk-main', 12.6, 5.4, 29.1, dockTopY, 23.1);

  // Cozy wooden deck wrap hugging the southern cliff edge directly under the Lighthouse (x: 32.0..36.4, z: 18.8..22.6)
  addDeckSegment('harbor-lighthouse-apron', 4.4, 3.8, 34.2, dockTopY, 20.7);

  // Gentle 3-step timber stairway meeting the raised +0.32 SE Lighthouse Headland (Y = 1.52) & peninsula (Y = +0.30) cleanly
  [1.16, 0.74, 0.32].forEach((topY, idx) => {
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.42, 0.95), mats.woodWarm);
    step.position.set(32.8, topY - 0.21, 18.9 + idx * 0.85);
    step.castShadow = true;
    step.receiveShadow = true;
    step.name = `harbor-headland-step-${idx + 1}`;
    harbor.add(step);
    groundMeshes.push(step);
  });

  // 3. Compact, Cozy T-Shaped Wooden Jetty matching the dream concept art (Y = -0.35)
  // Stem: x: 25.6..29.8 (width 4.2), z: 25.6..32.0 (length 6.4)
  addDeckSegment('harbor-pier-stem', 4.2, 6.4, 27.7, dockTopY, 28.8);
  // Seaplane Boarding Crossbar: x: 23.8..32.4 (width 8.6), z: 28.6..32.0 (depth 3.4)
  addDeckSegment('harbor-pier-crossbar', 8.6, 3.4, 28.1, dockTopY, 30.3);

  // Crisp plank seam strips across boardwalk & jetty
  const plankStrips = [
    [24.2, 23.1, 0.16, 5.2], [26.6, 23.1, 0.16, 5.2], [29.0, 23.1, 0.16, 5.2],
    [31.4, 23.1, 0.16, 5.2], [33.8, 23.1, 0.16, 5.2],
    [27.8, 26.8, 4.2, 0.16], [27.8, 28.2, 4.2, 0.16],
    [25.4, 30.7, 0.16, 3.2], [27.6, 30.7, 0.16, 3.2], [29.8, 30.7, 0.16, 3.2], [32.2, 30.7, 0.16, 3.2]
  ];
  plankStrips.forEach(([px, pz, pw, pd]) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.03, pd), mats.woodWarm);
    strip.position.set(px, dockTopY + 0.015, pz);
    strip.receiveShadow = true;
    harbor.add(strip);
  });

  // 4. Sturdy Underwater Wooden Pilings
  const pilings = [
    [21.6, 21.2], [21.6, 24.8],
    [23.2, 20.8], [26.8, 20.8], [30.4, 20.8], [34.8, 20.8],
    [23.2, 25.5], [25.8, 25.5], [29.8, 25.5], [35.0, 25.5],
    [25.8, 28.0], [29.8, 28.0],
    [24.3, 29.3], [27.8, 29.3], [31.2, 29.3], [33.5, 29.3],
    [24.3, 32.1], [27.8, 32.1], [31.2, 32.1], [33.5, 32.1]
  ];
  const pilingGeo = new THREE.CylinderGeometry(0.24, 0.28, 3.4, 8);
  const pilingInst = new THREE.InstancedMesh(pilingGeo, mats.woodBeam, pilings.length);
  pilings.forEach(([px, pz], idx) => {
    dummy.position.set(px, -1.85, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pilingInst.setMatrixAt(idx, dummy.matrix);
  });
  pilingInst.castShadow = true;
  pilingInst.receiveShadow = true;
  harbor.add(pilingInst);

  // 5. Wooden Mooring Bollards & Corner Dock Posts
  const dockPosts = [
    [23.2, 25.5, 0.72], [35.0, 25.5, 0.76], [36.1, 22.3, 0.72],
    [24.3, 29.3, 0.65], [24.3, 32.1, 0.78],
    [33.5, 29.3, 0.72], [33.5, 32.1, 0.82],
    [29.2, 32.1, 0.56]
  ];
  const postGeo = new THREE.CylinderGeometry(0.2, 0.23, 1.0, 8);
  const capGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.14, 8);
  const ropeRingMat = new THREE.MeshStandardMaterial({ color: 0xcbb692, roughness: 0.9, flatShading: true });

  const dockPostInst = new THREE.InstancedMesh(postGeo, mats.woodBeam, dockPosts.length);
  const dockCapInst = new THREE.InstancedMesh(capGeo, ropeRingMat, dockPosts.length);
  dockPosts.forEach(([px, pz, h], idx) => {
    dummy.position.set(px, dockTopY + h * 0.5, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    dockPostInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(px, dockTopY + h * 0.72, pz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dockCapInst.setMatrixAt(idx, dummy.matrix);
  });
  dockPostInst.castShadow = true;
  harbor.add(dockPostInst, dockCapInst);

  wrapAsPivotBuiltin(parent, 'struct_harbor_pier', 'Harbor Wooden Pier & Dock', harbor);
}

/* =========================================================
   Cliff Roots, Shoreline Foam, Boulders & Instanced Trees
   ========================================================= */

function addExposedCliffRoots(parent, rootMat) {
  // Roots hugging the sculpted southern SW farm cliff rim (z ≈ 39.2..42.4)
  const roots = [
    [-39.2, -1.5, 39.8, 0.24], [-35.8, -1.7, 41.6, -0.16],
    [-32.2, -1.6, 42.1, 0.18], [-28.5, -1.8, 42.3, -0.22],
    [-24.6, -1.5, 42.0, 0.16], [-20.8, -1.7, 41.6, -0.14],
    [-16.8, -1.6, 39.8, 0.2]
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

function addShorelineFoam(parent, foamMat, westPoly, eastPoly, peninsulaPoly = null) {
  const rings = [
    { id: 'foam_west', poly: westPoly },
    { id: 'foam_east', poly: eastPoly }
  ];
  if (peninsulaPoly) {
    rings.push({ id: 'foam_peninsula', poly: peninsulaPoly });
  }
  rings.forEach(({ id, poly }) => {
    const smoothPoly = chaikinSmoothPolygonXZ(ensureClockwiseXZ(poly), 1);
    const ring = new THREE.Mesh(
      createOverhangingGrassCap(smoothPoly, -0.6, 0.1, 2.1),
      foamMat
    );
    ring.name = `shoreline-${id}`;
    ring.material = foamMat.clone();
    parent.add(ring);
    shorelineFoamMeshes.push(ring);
    registerSculptableMesh(id, ring, { yLocked: true });
  });
}

function addInstancedShoreBoulders(parent, cliffMat) {
  const boulders = [
    [-43.2, -0.45, -28, 3.1, 2.0, 2.7, 0.4],
    [-44.0, -0.45, -6, 2.8, 1.9, 3.2, 1.3],
    [-44.2, -0.45, 20, 3.3, 2.1, 2.9, 2.1],
    [-43.2, -0.45, 34.5, 3.0, 1.8, 2.5, 1.1],
    [-36.2, -0.45, 43.8, 3.1, 1.8, 2.6, 0.8],
    [-25.5, -0.45, 44.2, 3.0, 1.7, 2.5, 2.2],
    [-13.8, -0.45, 38.8, 2.7, 1.7, 2.4, 1.9],
    [-4.8, -0.45, 33.4, 2.5, 1.6, 2.2, 0.7],
    [8.8, -0.45, 28.2, 2.5, 1.7, 2.2, 0.5],
    [11.4, -0.45, 37.2, 2.3, 1.6, 2.1, 1.2],
    [46.8, -0.45, -24, 3.4, 2.2, 2.9, 0.7],
    [47.0, -0.45, -2, 3.0, 1.9, 2.8, 2.5],
    [41.5, -0.45, 16, 2.5, 1.6, 2.4, 1.4],
    [13.5, -0.45, -36, 2.8, 1.8, 2.5, 0.9]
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

function addInstancedPerimeterTrees(island, northParent, eastSlopeParent) {
  // Pines on Rear NW Mountain Peak (Y = 14.0) & NW Ridge back rim (Y = 8.5)
  const northPines = [
    [-38, 14.0, -35.5, 2.1], [-33, 14.0, -37.2, 2.35], [-26, 14.0, -37.8, 2.5],
    [-19, 14.0, -36.8, 2.15], [-12, 14.0, -35.5, 1.95], [-38.5, 14.0, -28.5, 2.05],
    [-15.0, 8.5, -33.5, 1.75], [2.5, 8.5, -33.2, 1.85]
  ];

  const islandPines = [
    [-39.8, 0.0, 8.2, 1.85], [-39.8, 0.0, 22.0, 1.95]
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1.15, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: PALETTE.trunk, roughness: 0.92, flatShading: true });
  const coneLowerGeo = new THREE.ConeGeometry(0.95, 1.65, 7);
  const coneUpperGeo = new THREE.ConeGeometry(0.68, 1.35, 7);
  const pineMat = new THREE.MeshStandardMaterial({ color: PALETTE.pineLeaf, roughness: 0.85, flatShading: true });

  function buildPineGroup(targetParent, list) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const lowerCones = new THREE.InstancedMesh(coneLowerGeo, pineMat, list.length);
    const upperCones = new THREE.InstancedMesh(coneUpperGeo, pineMat, list.length);

    list.forEach(([x, y, z, s], i) => {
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
      targetParent.add(m);
    });
  }

  buildPineGroup(northParent, northPines);
  buildPineGroup(island, islandPines);

  // East Hill Sakura Trees & drifting petals are built in js/landmarks.js
}

/* =========================================================
   Instanced Stylized Low-Poly Drifting Clouds
   ========================================================= */

function createInstancedClouds() {
  cloudSeeds = [
    { x: -110, y: 38, z: -122, sx: 13.5, sy: 4.2, sz: 7.2, speed: 0.42 },
    { x: 46, y: 42, z: -138, sx: 16.0, sy: 4.8, sz: 8.4, speed: 0.34 },
    { x: 132, y: 36, z: -96, sx: 12.2, sy: 3.8, sz: 6.5, speed: 0.30 },
    { x: -128, y: 40, z: -92, sx: 14.2, sy: 4.4, sz: 7.4, speed: 0.38 },
    { x: 24, y: 44, z: 138, sx: 15.0, sy: 4.5, sz: 7.8, speed: 0.32 },
    { x: -62, y: 36, z: -108, sx: 10.2, sy: 3.2, sz: 5.6, speed: 0.46 },
    { x: 96, y: 40, z: -118, sx: 12.8, sy: 3.9, sz: 6.8, speed: 0.36 }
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
      scene.environmentIntensity = 0.14;
    }
    roomEnv.dispose();
    pmrem.dispose();
  } catch (err) {
    console.warn('[Sunrail] Subtle environment map skipped:', err?.message || err);
  }

  const hemiLight = new THREE.HemisphereLight(0xfff4e0, 0x7a5c4b, 0.95);
  hemiLight.position.set(0, 68, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffdfaa, 1.35);
  sunLight.position.set(-32, 42, 24);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 160;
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

export function enforceMatteDioramaMaterials(root) {
  if (!root) return;
  const skipRegex = /(water|ocean|river|waterfall|foam|glass|window|sparkle|beam|glint|halo|bulb|sky)/i;
  root.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const objName = `${child.name || ''} ${child.parent?.name || ''}`;
    if (skipRegex.test(objName)) return;

    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat || !mat.isMeshStandardMaterial) continue;
      if (skipRegex.test(mat.name || '')) continue;
      if (mat.transparent && mat.opacity < 0.72) continue;

      mat.roughness = Math.max(mat.roughness ?? 0.9, 0.88);
      mat.metalness = Math.min(mat.metalness ?? 0, 0.05);
      if ('envMapIntensity' in mat) mat.envMapIntensity = 0.12;
      mat.needsUpdate = true;
    }
  });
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
  scene.fog = new THREE.FogExp2(PALETTE.fog, 0.0021);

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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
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

  townContext.landmarks = initLandmarks({
    islandGroup,
    terrainGroups: townContext.terrainGroups,
    evaluateEastSlopeY,
    registerBuiltinEditable
  });

  // Keep Lighthouse & Harbor Boathouse flush on the +0.32 raised SE Harbor Dock peninsula terrain
  for (const id of ['landmark_lighthouse', 'landmark_harbor_shack']) {
    const rec = townContext.builtinEditables.find((b) => b.id === id);
    if (rec?.object) {
      rec.object.position.y = round3(rec.object.position.y + 0.32);
      rec.defaultTransform.position.y = rec.object.position.y;
      rec.object.updateMatrixWorld(true);
    }
  }

  cloudInstanced = createInstancedClouds();
  scene.add(cloudInstanced);

  townContext.scene = scene;
  townContext.camera = camera;
  townContext.renderer = renderer;
  townContext.controls = controls;
  townContext.islandGroup = islandGroup;
  townContext.groundMeshes = groundMeshes;
  townContext.zones = TOWN_ZONES;
  // Enforce velvety matte diorama finish on all non-water / non-glass island & landmark meshes
  enforceMatteDioramaMaterials(islandGroup);
  townContext.enforceMatteDioramaMaterials = enforceMatteDioramaMaterials;
  townContext.initialized = true;

  townContext.applySurfaceTextures = applySurfaceTextures;
  townContext.getSurfaceTextures = getSurfaceTextures;
  townContext.sculptTerrainAt = sculptTerrainAt;
  townContext.finalizeSculptStroke = finalizeSculptStroke;
  townContext.getTerrainSculptData = getTerrainSculptData;
  townContext.applyTerrainSculptData = applyTerrainSculptData;
  townContext.resetTerrainSculpt = resetTerrainSculpt;
  townContext.getSculptedVertexCount = getSculptedVertexCount;
  townContext.getBuiltinEditables = getBuiltinEditables;
  townContext.applyBuiltinOverrides = applyBuiltinOverrides;
  townContext.getBuiltinOverrides = getBuiltinOverrides;
  townContext.resetAllBuiltins = resetAllBuiltins;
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
    updateLandmarks(delta, elapsed);
    updateClouds(delta);
    controls.update();
    renderer.render(scene, camera);
  }

  animate();
  console.info('[Sunrail] Dramatic 96x84 Miyazaki Island initialized (Y = -0.5 to 14.0, smooth East slope, editable terrain zones).');
  return townContext;
}
