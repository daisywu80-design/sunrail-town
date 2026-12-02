/**
 * Sunrail Town — Procedural 1:1 Hero Landmarks Module
 * Chapter 1, Step 4B
 *
 * Signature Miyazaki diorama landmarks not present in the .glb packs:
 *  1. Circular Animated Town Fountain (Center Plaza)
 *  2. Tall Brick Clocktower with 4 animated clock faces (NE Plaza)
 *  3. SW Harvest Farm Ensemble: Rotating Windmill, Red Barn, Glass Greenhouse,
 *     Instanced Wheat / Pumpkin / Veggie Crop Beds & Wooden Perimeter Fence
 *  4. Red-and-White Coastal Lighthouse with rotating beacon beam + Harbor Shed (SE Headland)
 *  5. Bobbing Yellow Seaplane with spinning propeller (moored beside SE Harbor Pier)
 *  6. Layered Pink Sakura Trees + Drifting Blossom Petals (East Sakura Hill Slope)
 *
 * Mobile 60 FPS Standard: InstancedMesh for wheat, pumpkins, veggies, fence posts/rails,
 * fountain droplets, and drifting sakura petals.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const ACTIVE_LANDMARK_GLBS = Object.freeze({
  lighthouse: './assets/landmarks/Lighthouse by Poly by Google - bk72ChfpGo-.glb'
});

// Editable hero landmark registry (mirrors into unified townContext.builtinEditables when registered)
export const editableLandmarks = [];
let externalRegisterBuiltin = null;

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function registerEditableLandmark(id, name, object) {
  object.userData.landmarkId = id;
  object.userData.landmarkName = name;

  if (typeof externalRegisterBuiltin === 'function') {
    const unified = externalRegisterBuiltin(id, name, object, { category: 'landmark' });
    const existingIdx = editableLandmarks.findIndex((item) => item.id === id);
    if (existingIdx >= 0) editableLandmarks[existingIdx] = unified;
    else editableLandmarks.push(unified);
    return unified;
  }

  const defaultTransform = {
    position: { x: round3(object.position.x), y: round3(object.position.y), z: round3(object.position.z) },
    rotation: { x: round3(object.rotation.x), y: round3(object.rotation.y), z: round3(object.rotation.z) },
    scale: { x: round3(object.scale.x), y: round3(object.scale.y), z: round3(object.scale.z) }
  };

  const existingIdx = editableLandmarks.findIndex((item) => item.id === id);
  const record = { id, builtinId: id, name, object, defaultTransform, deleted: false, isBuiltinEditable: true, isLandmark: true };
  if (existingIdx >= 0) {
    editableLandmarks[existingIdx] = record;
  } else {
    editableLandmarks.push(record);
  }
  return record;
}

function wrapLandmarkPivot(parent, id, name, contentGroup) {
  contentGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(contentGroup);
  if (box.isEmpty()) {
    parent.add(contentGroup);
    return registerEditableLandmark(id, name, contentGroup);
  }
  const center = box.getCenter(new THREE.Vector3());
  const px = round3(center.x);
  const py = round3(box.min.y);
  const pz = round3(center.z);

  const pivot = new THREE.Group();
  pivot.name = `landmark-pivot-${id}`;
  pivot.position.set(px, py, pz);
  contentGroup.position.set(-px, -py, -pz);
  pivot.add(contentGroup);
  parent.add(pivot);
  return registerEditableLandmark(id, name, pivot);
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

export function getEditableLandmarks() {
  return editableLandmarks;
}

export function setLandmarkDeleted(landmarkId, deleted = true) {
  const rec = editableLandmarks.find((l) => l.id === landmarkId);
  if (!rec) return false;
  rec.deleted = Boolean(deleted);
  rec.object.visible = !rec.deleted;
  return true;
}

export function applyLandmarkOverrides(overrides = {}) {
  const map = overrides && typeof overrides === 'object' ? overrides : {};
  for (const rec of editableLandmarks) {
    const def = rec.defaultTransform;
    const cfg = map[rec.id];

    if (!cfg || typeof cfg !== 'object') {
      rec.object.position.set(def.position.x, def.position.y, def.position.z);
      rec.object.rotation.set(def.rotation.x, def.rotation.y, def.rotation.z);
      rec.object.scale.set(def.scale.x, def.scale.y, def.scale.z);
      rec.deleted = false;
      rec.object.visible = true;
      continue;
    }

    const pos = parseOverrideVec3(cfg.position, def.position);
    const rot = parseOverrideVec3(cfg.rotation, def.rotation);
    const scl = parseOverrideVec3(cfg.scale, def.scale);

    rec.object.position.set(round3(pos.x), round3(pos.y), round3(pos.z));
    rec.object.rotation.set(round3(rot.x), round3(rot.y), round3(rot.z));
    rec.object.scale.set(
      Math.min(20, Math.max(0.05, round3(scl.x))),
      Math.min(20, Math.max(0.05, round3(scl.y))),
      Math.min(20, Math.max(0.05, round3(scl.z)))
    );
    rec.deleted = Boolean(cfg.deleted);
    rec.object.visible = !rec.deleted;
    rec.object.updateMatrixWorld(true);
  }
}

export function getLandmarkOverrides() {
  const out = {};
  const eps = 0.002;
  const vecChanged = (cur, def) =>
    Math.abs(cur.x - def.x) > eps ||
    Math.abs(cur.y - def.y) > eps ||
    Math.abs(cur.z - def.z) > eps;

  for (const rec of editableLandmarks) {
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

export function resetAllLandmarks() {
  applyLandmarkOverrides({});
}

const landmarkLoader = new GLTFLoader();
landmarkLoader.setMeshoptDecoder(MeshoptDecoder);

async function loadGroundedLandmarkGLB(modelPath, targetHeight) {
  const url = encodeURI(modelPath);
  try {
    await MeshoptDecoder?.ready;
  } catch {
    // Continue even if ready promise is absent
  }
  return new Promise((resolve, reject) => {
    landmarkLoader.load(
      url,
      (gltf) => {
        const model = gltf.scene || gltf.scenes?.[0];
        if (!model) {
          reject(new Error(`Empty GLB scene: ${modelPath}`));
          return;
        }
        model.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
          const hasVertexColors = Boolean(child.geometry?.attributes?.color);
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((mat) => {
            if (!mat) return;
            if (hasVertexColors && 'vertexColors' in mat) mat.vertexColors = true;
            if (mat.map) {
              mat.map.colorSpace = THREE.SRGBColorSpace;
              mat.map.needsUpdate = true;
            }
            if (mat.emissiveMap) {
              mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
              mat.emissiveMap.needsUpdate = true;
            }
            if (mat.isMeshStandardMaterial && !mat.metalnessMap && mat.metalness > 0.85 && mat.roughness > 0.65) {
              mat.metalness = 0.15;
            }
            mat.needsUpdate = true;
          });
        });
        model.updateMatrixWorld(true);
        const rawBox = new THREE.Box3().setFromObject(model);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        if (rawSize.y > 0.01 && targetHeight > 0) {
          const s = targetHeight / rawSize.y;
          model.scale.multiplyScalar(s);
        }
        model.updateMatrixWorld(true);
        const groundedBox = new THREE.Box3().setFromObject(model);
        const center = groundedBox.getCenter(new THREE.Vector3());
        const finalSize = groundedBox.getSize(new THREE.Vector3());
        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= groundedBox.min.y;
        const root = new THREE.Group();
        root.add(model);
        resolve({ root, height: finalSize.y });
      },
      undefined,
      (err) => reject(err)
    );
  });
}

const PALETTE = Object.freeze({
  stoneLight: 0xe6dcc9,
  stoneMid: 0xc9bca4,
  stoneDark: 0x9b8d77,
  waterBright: 0x45d0e3,
  waterFoam: 0xeefcff,

  brickWarm: 0xc4674a,
  brickDeep: 0xa64e35,
  roofTerracotta: 0xc9523c,
  roofRed: 0xb93c32,
  creamTrim: 0xf6eedf,
  clockFace: 0xfffdf7,
  clockHand: 0x2d241f,
  copperPatina: 0x5c9b8b,

  barnRed: 0xb63d34,
  barnTrim: 0xf7f2e8,
  woodWarm: 0xa87548,
  woodDark: 0x6f492c,
  sailCream: 0xf5ebd5,
  greenhouseFrame: 0x4e7e67,
  greenhouseGlass: 0x9fe0f2,

  soilTilled: 0x8a5e39,
  wheatGold: 0xe7b844,
  pumpkinOrange: 0xe47425,
  leafGreen: 0x4e9944,
  veggieLight: 0x74be51,

  lighthouseRed: 0xc93f37,
  lighthouseWhite: 0xf9f6ef,
  ironDark: 0x353b42,
  beaconGlow: 0xffe58f,

  planeYellow: 0xf2ba2e,
  planeStripe: 0xc94234,
  planeGlass: 0x2d4b5e,
  planeMetal: 0xd9dfe3,

  sakuraDeep: 0xed90b0,
  sakuraMid: 0xf7b0c8,
  sakuraLight: 0xffd1e0,
  trunkBark: 0x6d4a31
});

const dummy = new THREE.Object3D();

const animState = {
  fountainDrops: null,
  fountainSeeds: [],
  fountainRipples: [],
  clockMinuteHands: [],
  clockHourHands: [],
  beaconRig: null,
  seaplaneBobGroup: null,
  seaplaneProp: null,
  petalInst: null,
  petalSeeds: [],
  wheatInst: null,
  wheatBase: []
};

/* =========================================================
   1. Circular Animated Town Fountain (Center Plaza: -1, 0.06, 2)
   ========================================================= */

function buildTownFountain(parent, pos = { x: -1, y: 0.06, z: 2 }) {
  const group = new THREE.Group();
  group.name = 'hero-town-fountain';
  group.position.set(pos.x, pos.y, pos.z);

  const stoneMat = new THREE.MeshStandardMaterial({ color: PALETTE.stoneLight, roughness: 0.82, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.stoneMid, roughness: 0.88, flatShading: true });
  const waterMat = new THREE.MeshStandardMaterial({
    color: PALETTE.waterBright,
    roughness: 0.18,
    metalness: 0.06,
    transparent: true,
    opacity: 0.9,
    flatShading: true
  });
  const foamMat = new THREE.MeshBasicMaterial({ color: PALETTE.waterFoam, transparent: true, opacity: 0.72 });

  // Outer stepped circular stone curb & rim
  const outerBase = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.85, 0.42, 12), trimMat);
  outerBase.position.y = 0.21;
  outerBase.castShadow = true;
  outerBase.receiveShadow = true;
  group.add(outerBase);

  const outerRim = new THREE.Mesh(new THREE.TorusGeometry(3.32, 0.24, 6, 16), stoneMat);
  outerRim.rotation.x = Math.PI / 2;
  outerRim.position.y = 0.62;
  outerRim.castShadow = true;
  outerRim.receiveShadow = true;
  group.add(outerRim);

  // Main basin turquoise water surface
  const basinWater = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.14, 16), waterMat);
  basinWater.position.y = 0.52;
  group.add(basinWater);

  // Central carved pedestal + two tiered bowls
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.72, 2.35, 10), stoneMat);
  pedestal.position.y = 1.45;
  pedestal.castShadow = true;
  group.add(pedestal);

  const midBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 0.68, 0.46, 12), stoneMat);
  midBowl.position.y = 1.85;
  midBowl.castShadow = true;
  group.add(midBowl);

  const midWater = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 0.1, 12), waterMat);
  midWater.position.y = 2.06;
  group.add(midWater);

  const topSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.4, 1.1, 8), stoneMat);
  topSpire.position.y = 2.55;
  topSpire.castShadow = true;
  group.add(topSpire);

  const topBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.34, 0.34, 10), stoneMat);
  topBowl.position.y = 2.95;
  topBowl.castShadow = true;
  group.add(topBowl);

  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), stoneMat);
  finial.position.y = 3.32;
  group.add(finial);

  // Subtle expanding water ripple rings
  animState.fountainRipples = [];
  [0, 0.5].forEach((phase) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.02, 16), foamMat.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.61;
    ring.userData.phase = phase;
    group.add(ring);
    animState.fountainRipples.push(ring);
  });

  // Instanced parabolic water jet droplets (24 droplets arcing from top & mid bowls)
  const dropCount = 24;
  const dropGeo = new THREE.IcosahedronGeometry(0.12, 0);
  const dropInst = new THREE.InstancedMesh(dropGeo, foamMat, dropCount);
  animState.fountainSeeds = [];
  for (let i = 0; i < dropCount; i++) {
    const isTop = i < 12;
    const angle = ((i % 12) / 12) * Math.PI * 2;
    animState.fountainSeeds.push({
      angle,
      phase: (i % 6) / 6 + (isTop ? 0 : 0.3),
      startY: isTop ? 3.25 : 2.05,
      endY: isTop ? 2.05 : 0.6,
      startR: isTop ? 0.12 : 1.25,
      endR: isTop ? 1.15 : 2.55,
      peakBoost: isTop ? 0.85 : 0.55
    });
  }
  group.add(dropInst);
  animState.fountainDrops = dropInst;

  parent.add(group);
  registerEditableLandmark('landmark_fountain', 'Town Fountain', group);
  return group;
}

/* =========================================================
   2. Tall Brick Clocktower (NE Plaza edge: 6.8, 0.06, -7.8)
   ========================================================= */

function buildBrickClocktower(parent, pos = { x: 6.8, y: 0.06, z: -7.8 }) {
  const tower = new THREE.Group();
  tower.name = 'hero-brick-clocktower';
  tower.position.set(pos.x, pos.y, pos.z);

  const brickMat = new THREE.MeshStandardMaterial({ color: PALETTE.brickWarm, roughness: 0.86, flatShading: true });
  const brickDarkMat = new THREE.MeshStandardMaterial({ color: PALETTE.brickDeep, roughness: 0.9, flatShading: true });
  const stoneMat = new THREE.MeshStandardMaterial({ color: PALETTE.stoneLight, roughness: 0.84, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.creamTrim, roughness: 0.8, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: PALETTE.roofTerracotta, roughness: 0.8, flatShading: true });
  const faceMat = new THREE.MeshStandardMaterial({ color: PALETTE.clockFace, roughness: 0.5 });
  const handMat = new THREE.MeshBasicMaterial({ color: PALETTE.clockHand });
  const woodMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.88, flatShading: true });
  const spireMat = new THREE.MeshStandardMaterial({ color: PALETTE.copperPatina, roughness: 0.45, metalness: 0.35 });

  // Stepped stone foundation plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.0, 4.4), stoneMat);
  plinth.position.y = 0.5;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  tower.add(plinth);

  // Main brick shaft
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(3.6, 9.6, 3.6), brickMat);
  shaft.position.y = 5.8;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  tower.add(shaft);

  // Horizontal stone stringcourses
  [3.6, 7.6, 10.6].forEach((cy) => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(3.95, 0.34, 3.95), stoneMat);
    band.position.y = cy;
    band.castShadow = true;
    tower.add(band);
  });

  // Entry doorway facing center plaza (+Z)
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.35, 0.25), stoneMat);
  doorFrame.position.set(0, 2.1, 1.8);
  const doorWood = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.05, 0.28), woodMat);
  doorWood.position.set(0, 2.0, 1.83);
  tower.add(doorFrame, doorWood);

  // Upper clock chamber
  const clockChamber = new THREE.Mesh(new THREE.BoxGeometry(3.85, 3.2, 3.85), brickDarkMat);
  clockChamber.position.y = 12.2;
  clockChamber.castShadow = true;
  clockChamber.receiveShadow = true;
  tower.add(clockChamber);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.42, 4.35), stoneMat);
  cornice.position.y = 13.9;
  cornice.castShadow = true;
  tower.add(cornice);

  // Four clock dials (N, S, E, W) with animated minute & hour hands
  animState.clockMinuteHands = [];
  animState.clockHourHands = [];
  const faces = [
    { x: 0, z: 1.96, ry: 0 },
    { x: 0, z: -1.96, ry: Math.PI },
    { x: 1.96, z: 0, ry: Math.PI / 2 },
    { x: -1.96, z: 0, ry: -Math.PI / 2 }
  ];

  faces.forEach((f) => {
    const dialGroup = new THREE.Group();
    dialGroup.position.set(f.x, 12.25, f.z);
    dialGroup.rotation.y = f.ry;

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.14, 16), trimMat);
    rim.rotation.x = Math.PI / 2;
    dialGroup.add(rim);

    const dial = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.17, 16), faceMat);
    dial.rotation.x = Math.PI / 2;
    dialGroup.add(dial);

    const hourPivot = new THREE.Group();
    hourPivot.position.z = 0.12;
    const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.56, 0.04), handMat);
    hourHand.position.y = 0.24;
    hourPivot.add(hourHand);
    dialGroup.add(hourPivot);
    animState.clockHourHands.push(hourPivot);

    const minPivot = new THREE.Group();
    minPivot.position.z = 0.14;
    const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.04), handMat);
    minHand.position.y = 0.36;
    minPivot.add(minHand);
    dialGroup.add(minPivot);
    animState.clockMinuteHands.push(minPivot);

    tower.add(dialGroup);
  });

  // Steep pyramidal terracotta roof + copper spire finial
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.25, 4.4, 4), roofMat);
  roof.position.y = 16.3;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  tower.add(roof);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.7, 6), spireMat);
  spire.position.y = 19.1;
  tower.add(spire);

  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), spireMat);
  orb.position.y = 18.6;
  tower.add(orb);

  parent.add(tower);
  registerEditableLandmark('landmark_clocktower', 'Brick Clocktower', tower);
  return tower;
}

/* =========================================================
   3. SW Harvest Farm Ensemble (Attached to farmValley Zone)
   Rotating Windmill, Red Barn, Glass Greenhouse, Crop Beds & Fence
   ========================================================= */

function buildHarvestFarmEnsemble(farmParent) {
  const farm = new THREE.Group();
  farm.name = 'hero-sw-farm-ensemble';

  const woodMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodWarm, roughness: 0.86, flatShading: true });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.9, flatShading: true });
  const stoneMat = new THREE.MeshStandardMaterial({ color: PALETTE.stoneMid, roughness: 0.92, flatShading: true });
  const ghFrameMat = new THREE.MeshStandardMaterial({ color: PALETTE.greenhouseFrame, roughness: 0.78, flatShading: true });
  const ghGlassMat = new THREE.MeshStandardMaterial({
    color: PALETTE.greenhouseGlass,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.48
  });

  // North-West farm space (-34.2, 13.6 and -27.6, 12.6) is intentionally open for custom .glb buildings.

  // --- Glass Greenhouse (-21.2, 0.05, 14.8) [Editable Landmark] ---
  const gh = new THREE.Group();
  gh.name = 'hero-glass-greenhouse';
  gh.position.set(-21.2, 0.05, 14.8);
  gh.rotation.y = -0.25;

  const ghBase = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.72, 3.2), stoneMat);
  ghBase.position.y = 0.36;
  ghBase.castShadow = true;
  ghBase.receiveShadow = true;
  gh.add(ghBase);

  const ghWalls = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.75, 3.0), ghGlassMat);
  ghWalls.position.y = 1.6;
  gh.add(ghWalls);

  const ghShape = new THREE.Shape();
  ghShape.moveTo(-2.1, 0);
  ghShape.lineTo(0, 1.15);
  ghShape.lineTo(2.1, 0);
  ghShape.closePath();
  const ghRoofGeo = new THREE.ExtrudeGeometry(ghShape, { depth: 3.15, bevelEnabled: false });
  ghRoofGeo.translate(0, 0, -1.575);
  const ghRoof = new THREE.Mesh(ghRoofGeo, ghGlassMat);
  ghRoof.position.y = 2.45;
  gh.add(ghRoof);

  [-1.98, 0, 1.98].forEach((gx) => {
    [-1.48, 1.48].forEach((gz) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.85, 0.12), ghFrameMat);
      post.position.set(gx, 1.6, gz);
      gh.add(post);
    });
  });
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 3.25), ghFrameMat);
  ridge.position.set(0, 3.58, 0);
  gh.add(ridge);

  const sproutMat = new THREE.MeshStandardMaterial({ color: PALETTE.veggieLight, roughness: 0.8, flatShading: true });
  [-0.95, 0.95].forEach((px) => {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 2.2), woodMat);
    bench.position.set(px, 0.95, 0);
    const greens = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 1.9), sproutMat);
    greens.position.set(px, 1.32, 0);
    gh.add(bench, greens);
  });

  farm.add(gh);
  registerEditableLandmark('landmark_greenhouse', 'Glass Greenhouse', gh);

  // --- D. Expanded Lush Instanced Wheat Field, Pumpkin Patch & Veggie Furrows (z: 19.6..37.8) ---
  // North edge stays clear of the delivery van at (-33.5, 0.055, 17.6) & upper farm buildings
  const soilMat = new THREE.MeshStandardMaterial({ color: PALETTE.soilTilled, roughness: 0.95, flatShading: true });

  // 1) Lush Golden Wheat Field [Editable Builtin: landmark_farm_wheat]
  const wheatGroup = new THREE.Group();
  wheatGroup.name = 'hero-farm-wheat';
  const wheatBed = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.12, 18.0), soilMat);
  wheatBed.position.set(-32.8, 0.08, 28.7);
  wheatBed.receiveShadow = true;
  wheatGroup.add(wheatBed);

  const wheatCols = 8;
  const wheatRows = 20;
  const wheatCount = wheatCols * wheatRows;
  const wheatGeo = new THREE.ConeGeometry(0.24, 1.32, 5);
  wheatGeo.translate(0, 0.66, 0);
  const wheatMat = new THREE.MeshStandardMaterial({ color: PALETTE.wheatGold, roughness: 0.82, flatShading: true });
  const wheatInst = new THREE.InstancedMesh(wheatGeo, wheatMat, wheatCount);
  animState.wheatBase = [];

  let wi = 0;
  for (let r = 0; r < wheatRows; r++) {
    for (let c = 0; c < wheatCols; c++) {
      const wx = -35.6 + c * 0.8 + ((r % 2) * 0.18 - 0.09);
      const wz = 20.2 + r * 0.88;
      const ws = 0.88 + ((wi * 17) % 10) * 0.032;
      animState.wheatBase.push({ x: wx, z: wz, s: ws, phase: wi * 0.37 });
      dummy.position.set(wx, 0.14, wz);
      dummy.rotation.set(0, (wi % 5) * 0.6, 0);
      dummy.scale.set(ws, ws, ws);
      dummy.updateMatrix();
      wheatInst.setMatrixAt(wi, dummy.matrix);
      wi++;
    }
  }
  wheatInst.castShadow = true;
  wheatInst.receiveShadow = true;
  wheatGroup.add(wheatInst);
  animState.wheatInst = wheatInst;
  wrapLandmarkPivot(farm, 'landmark_farm_wheat', 'Wheat Crop Bed', wheatGroup);

  // 2) Expanded Pumpkin Patch [Editable Builtin: landmark_farm_pumpkins]
  const pumpkinGroup = new THREE.Group();
  pumpkinGroup.name = 'hero-farm-pumpkins';
  const pumpBed = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.12, 15.6), soilMat);
  pumpBed.position.set(-25.8, 0.08, 29.8);
  pumpBed.receiveShadow = true;
  pumpkinGroup.add(pumpBed);

  const pumpPositions = [
    [-27.6, 23.2], [-25.8, 23.0], [-24.1, 23.3],
    [-27.5, 25.6], [-25.6, 25.8], [-24.0, 25.5],
    [-27.6, 28.2], [-25.8, 28.4], [-24.1, 28.1],
    [-27.4, 30.8], [-25.6, 31.0], [-24.0, 30.7],
    [-27.6, 33.4], [-25.8, 33.6], [-24.1, 33.3],
    [-27.4, 36.0], [-25.7, 36.2], [-24.1, 35.9]
  ];
  const pumpGeo = new THREE.DodecahedronGeometry(0.58, 1);
  pumpGeo.scale(1.16, 0.82, 1.16);
  const pumpMat = new THREE.MeshStandardMaterial({ color: PALETTE.pumpkinOrange, roughness: 0.72, flatShading: true });
  const stemGeo = new THREE.CylinderGeometry(0.06, 0.1, 0.34, 5);
  const leafMat = new THREE.MeshStandardMaterial({ color: PALETTE.leafGreen, roughness: 0.84, flatShading: true });
  const vineLeafGeo = new THREE.DodecahedronGeometry(0.36, 0);
  vineLeafGeo.scale(1.3, 0.28, 1.1);

  const pumpInst = new THREE.InstancedMesh(pumpGeo, pumpMat, pumpPositions.length);
  const stemInst = new THREE.InstancedMesh(stemGeo, leafMat, pumpPositions.length);
  const vineInst = new THREE.InstancedMesh(vineLeafGeo, leafMat, pumpPositions.length);
  pumpPositions.forEach(([px, pz], idx) => {
    const s = 0.86 + (idx % 3) * 0.14;
    dummy.position.set(px, 0.46 * s + 0.1, pz);
    dummy.rotation.set(0, idx * 0.9, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    pumpInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(px, 0.94 * s + 0.08, pz);
    dummy.rotation.set(0.15, idx * 0.9, 0.1);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    stemInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(px + (idx % 2 === 0 ? 0.52 : -0.52), 0.18, pz + 0.35);
    dummy.rotation.set(0, idx * 1.1, 0);
    dummy.scale.setScalar(0.85 + (idx % 3) * 0.15);
    dummy.updateMatrix();
    vineInst.setMatrixAt(idx, dummy.matrix);
  });
  pumpInst.castShadow = true;
  pumpInst.receiveShadow = true;
  pumpkinGroup.add(pumpInst, stemInst, vineInst);
  wrapLandmarkPivot(farm, 'landmark_farm_pumpkins', 'Pumpkin Patch', pumpkinGroup);

  // 3) Expanded Veggie Furrow Rows [Editable Builtin: landmark_farm_veggies]
  const veggieGroup = new THREE.Group();
  veggieGroup.name = 'hero-farm-veggies';
  const veggieRows = [-22.0, -20.6, -19.2];
  veggieRows.forEach((vx) => {
    const furrow = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.18, 16.8), soilMat);
    furrow.position.set(vx, 0.12, 28.8);
    furrow.receiveShadow = true;
    veggieGroup.add(furrow);
  });

  const vegPerRow = 13;
  const vegCount = veggieRows.length * vegPerRow;
  const vegGeo = new THREE.IcosahedronGeometry(0.34, 0);
  const vegMat = new THREE.MeshStandardMaterial({ color: PALETTE.veggieLight, roughness: 0.82, flatShading: true });
  const vegInst = new THREE.InstancedMesh(vegGeo, vegMat, vegCount);
  let vi = 0;
  veggieRows.forEach((vx) => {
    for (let k = 0; k < vegPerRow; k++) {
      const vz = 21.0 + k * 1.28;
      const s = 0.85 + (vi % 4) * 0.1;
      dummy.position.set(vx, 0.35, vz);
      dummy.rotation.set(0, vi * 0.7, 0);
      dummy.scale.set(s * 1.16, s * 0.86, s * 1.16);
      dummy.updateMatrix();
      vegInst.setMatrixAt(vi, dummy.matrix);
      vi++;
    }
  });
  vegInst.castShadow = true;
  veggieGroup.add(vegInst);
  wrapLandmarkPivot(farm, 'landmark_farm_veggies', 'Veggie Furrow Beds', veggieGroup);

  // --- E. Expanded Rustic Wooden Farm Perimeter Fence [Editable Builtin: landmark_farm_fence] ---
  const fenceGroup = new THREE.Group();
  fenceGroup.name = 'hero-farm-fence';
  const fenceLines = [
    { x0: -37.2, z0: 39.2, x1: -18.2, z1: 39.2 },
    { x0: -37.2, z0: 9.2, x1: -37.2, z1: 39.2 },
    { x0: -37.2, z0: 9.2, x1: -18.2, z1: 9.2 },
    { x0: -18.2, z0: 15.2, x1: -18.2, z1: 39.2 }
  ];

  const postCoords = [];
  const railSpans = [];
  fenceLines.forEach(({ x0, z0, x1, z1 }) => {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const segs = Math.max(2, Math.round(dist / 2.6));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      postCoords.push([THREE.MathUtils.lerp(x0, x1, t), THREE.MathUtils.lerp(z0, z1, t)]);
      if (i < segs) {
        const tNext = (i + 1) / segs;
        const ax = THREE.MathUtils.lerp(x0, x1, t);
        const az = THREE.MathUtils.lerp(z0, z1, t);
        const bx = THREE.MathUtils.lerp(x0, x1, tNext);
        const bz = THREE.MathUtils.lerp(z0, z1, tNext);
        railSpans.push({
          mx: (ax + bx) * 0.5,
          mz: (az + bz) * 0.5,
          len: Math.hypot(bx - ax, bz - az),
          ry: Math.atan2(bx - ax, bz - az)
        });
      }
    }
  });

  const postGeo = new THREE.BoxGeometry(0.22, 1.15, 0.22);
  const postInst = new THREE.InstancedMesh(postGeo, darkWoodMat, postCoords.length);
  postCoords.forEach(([px, pz], idx) => {
    dummy.position.set(px, 0.58, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(idx, dummy.matrix);
  });
  postInst.castShadow = true;
  fenceGroup.add(postInst);

  const railGeo = new THREE.BoxGeometry(0.11, 0.14, 1.0);
  const railInst = new THREE.InstancedMesh(railGeo, woodMat, railSpans.length * 2);
  railSpans.forEach((sp, idx) => {
    [0.44, 0.88].forEach((ryHeight, rIdx) => {
      dummy.position.set(sp.mx, ryHeight, sp.mz);
      dummy.rotation.set(0, sp.ry, 0);
      dummy.scale.set(1, 1, sp.len);
      dummy.updateMatrix();
      railInst.setMatrixAt(idx * 2 + rIdx, dummy.matrix);
    });
  });
  fenceGroup.add(railInst);
  wrapLandmarkPivot(farm, 'landmark_farm_fence', 'Farm Perimeter Fence', fenceGroup);

  farmParent.add(farm);
  return farm;
}

/* =========================================================
   4. Red-and-White Coastal Lighthouse + Harbor Shed (SE Headland)
   ========================================================= */

function buildCoastalLighthouse(seHeadlandParent) {
  const group = new THREE.Group();
  group.name = 'hero-se-lighthouse';

  // Load user's Lighthouse .glb at (34.2, 1.2, 16.4), ~12.5u tall, with subtle warm lantern beacon glow
  const lh = new THREE.Group();
  lh.name = 'hero-glb-lighthouse';
  lh.position.set(34.2, 1.2, 17.6);

  const beaconRig = new THREE.Group();
  beaconRig.position.y = 10.6;

  // Soft warm glowing lantern halo + subtle rotating dual beacon beams
  const haloMat = new THREE.MeshBasicMaterial({
    color: PALETTE.beaconGlow,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  const lanternHalo = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), haloMat);
  beaconRig.add(lanternHalo);

  const beamMat = new THREE.MeshBasicMaterial({
    color: PALETTE.beaconGlow,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const beamGeo = new THREE.ConeGeometry(2.0, 13.5, 10, 1, true);
  beamGeo.translate(0, -6.75, 0);
  beamGeo.rotateX(Math.PI / 2);

  const beam1 = new THREE.Mesh(beamGeo, beamMat);
  beam1.position.z = 0.7;
  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.y = Math.PI;
  beam2.position.z = -0.7;
  beaconRig.add(beam1, beam2);

  lh.add(beaconRig);
  animState.beaconRig = beaconRig;

  loadGroundedLandmarkGLB(ACTIVE_LANDMARK_GLBS.lighthouse, 12.5)
    .then(({ root, height }) => {
      lh.add(root);
      beaconRig.position.y = Math.max(8.5, height * 0.84);
    })
    .catch((err) => {
      console.warn('[Sunrail Landmarks] Could not load Lighthouse GLB:', err?.message || err);
    });

  group.add(lh);
  seHeadlandParent.add(group);
  registerEditableLandmark('landmark_lighthouse', 'Coastal Lighthouse', lh);
  return group;
}

/* =========================================================
   4B. Cozy Wooden Harbor Boathouse/Shed + Barrels & Crates
   Placed directly ON the wooden dock boardwalk (Y = -0.35) at the base of the SE headland
   ========================================================= */

function buildHarborBoathouse(parent, pos = { x: 28.0, y: -0.02, z: 22.5 }) {
  const group = new THREE.Group();
  group.name = 'hero-harbor-boathouse';
  group.position.set(pos.x, pos.y, pos.z);

  const wallMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodWarm, roughness: 0.85, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.9, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: PALETTE.brickDeep, roughness: 0.82, flatShading: true });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.88, flatShading: true });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c4,
    emissive: 0xffc864,
    emissiveIntensity: 0.55,
    roughness: 0.35
  });
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x8f5d36, roughness: 0.86, flatShading: true });
  const hoopMat = new THREE.MeshStandardMaterial({ color: PALETTE.ironDark, roughness: 0.6, metalness: 0.35 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xc2915c, roughness: 0.86, flatShading: true });

  // Main timber boathouse body
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.35, 2.8), wallMat);
  body.position.y = 1.175;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Corner timber beams
  [-1.78, 1.78].forEach((bx) => {
    [-1.38, 1.38].forEach((bz) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), trimMat);
      post.position.set(bx, 1.2, bz);
      group.add(post);
    });
  });

  // Pitched gabled roof with cozy overhang
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-2.15, 0);
  roofShape.lineTo(0, 1.38);
  roofShape.lineTo(2.15, 0);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 3.35, bevelEnabled: false });
  roofGeo.translate(0, 0, -1.675);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 2.32;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Double wooden boathouse doors facing south toward the jetty (+Z)
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.75, 0.12), trimMat);
  doorFrame.position.set(0, 0.92, 1.41);
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.58, 0.15), doorMat);
  doorPanel.position.set(0, 0.88, 1.43);
  const doorSplit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.58, 0.18), trimMat);
  doorSplit.position.set(0, 0.88, 1.44);
  group.add(doorFrame, doorPanel, doorSplit);

  // Warm glowing side window facing the boardwalk & jetty (+X)
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.84), trimMat);
  winFrame.position.set(1.81, 1.38, 0.1);
  const winPane = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.62, 0.66), windowGlowMat);
  winPane.position.set(1.82, 1.38, 0.1);
  group.add(winFrame, winPane);

  // Small decorative wooden barrels & cargo crates stacked right beside the boathouse on the dock deck
  const barrelSpots = [
    [2.32, 0.42, 0.55],
    [2.85, 0.42, 0.12],
    [-2.25, 0.42, 0.85]
  ];
  barrelSpots.forEach(([bx, by, bz]) => {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.84, 8), barrelMat);
    barrel.position.set(bx, by, bz);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    group.add(barrel);

    [-0.22, 0.22].forEach((hy) => {
      const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.07, 8), hoopMat);
      hoop.position.set(bx, by + hy, bz);
      group.add(hoop);
    });
  });

  const crates = [
    { pos: [2.45, 0.36, -0.62], size: [0.76, 0.72, 0.76], ry: 0.18 },
    { pos: [3.22, 0.30, -0.45], size: [0.62, 0.60, 0.62], ry: -0.25 },
    { pos: [2.52, 0.98, -0.58], size: [0.54, 0.52, 0.54], ry: 0.42 }
  ];
  crates.forEach((c) => {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(...c.size), crateMat);
    crate.position.set(...c.pos);
    crate.rotation.y = c.ry;
    crate.castShadow = true;
    crate.receiveShadow = true;
    group.add(crate);
  });

  parent.add(group);
  registerEditableLandmark('landmark_harbor_shack', 'Harbor Boathouse', group);
  return group;
}

/* =========================================================
   5. Bobbing Yellow Vintage Seaplane (Moored Beside SE Pier)
   ========================================================= */

function buildYellowSeaplane(parent, pos = { x: 37.4, y: -0.52, z: 35.8 }) {
  const outer = new THREE.Group();
  outer.name = 'hero-yellow-seaplane';
  outer.position.set(pos.x, pos.y, pos.z);
  outer.rotation.y = -0.56;

  // Inner bobGroup animates gently while outer stays freely editable in Map Builder
  const plane = new THREE.Group();
  plane.name = 'seaplane-bob-rig';
  outer.add(plane);

  const yellowMat = new THREE.MeshStandardMaterial({ color: PALETTE.planeYellow, roughness: 0.45, metalness: 0.12, flatShading: true });
  const stripeMat = new THREE.MeshStandardMaterial({ color: PALETTE.planeStripe, roughness: 0.55, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: PALETTE.planeGlass, roughness: 0.18, metalness: 0.35 });
  const metalMat = new THREE.MeshStandardMaterial({ color: PALETTE.planeMetal, roughness: 0.4, metalness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: PALETTE.ironDark, roughness: 0.7 });

  [-1.25, 1.25].forEach((fx) => {
    const pontoon = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.52, 5.2), yellowMat);
    pontoon.position.set(fx, 0.14, 0.2);
    pontoon.castShadow = true;
    plane.add(pontoon);

    const prow = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 4), yellowMat);
    prow.rotation.x = Math.PI / 2;
    prow.rotation.z = Math.PI / 4;
    prow.position.set(fx, 0.16, 3.3);
    plane.add(prow);

    [-0.9, 1.0].forEach((sz) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.35, 0.11), darkMat);
      strut.position.set(fx * 0.72, 0.85, sz);
      strut.rotation.z = fx > 0 ? 0.36 : -0.36;
      plane.add(strut);
    });
  });

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.45, 3.4), yellowMat);
  cabin.position.set(0, 1.65, 0.6);
  cabin.castShadow = true;
  plane.add(cabin);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.78, 1.25, 8), yellowMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.62, 2.85);
  nose.castShadow = true;
  plane.add(nose);

  const cowling = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.35, 8), stripeMat);
  cowling.rotation.x = Math.PI / 2;
  cowling.position.set(0, 1.62, 3.55);
  plane.add(cowling);

  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.72, 3.6, 6), yellowMat);
  tailBoom.rotation.x = -Math.PI / 2;
  tailBoom.position.set(0, 1.72, -2.75);
  tailBoom.castShadow = true;
  plane.add(tailBoom);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.68, 1.2), glassMat);
  windshield.position.set(0, 2.02, 1.72);
  windshield.rotation.x = 0.22;
  plane.add(windshield);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 1.85), yellowMat);
  wing.position.set(0, 2.52, 0.85);
  wing.castShadow = true;
  plane.add(wing);

  [-4.1, 4.1].forEach((wx) => {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.26, 1.88), stripeMat);
    tip.position.set(wx, 2.52, 0.85);
    plane.add(tip);
  });

  [-1.95, 1.95].forEach((sx) => {
    const wStrut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.75, 0.1), darkMat);
    wStrut.position.set(sx, 1.82, 0.85);
    wStrut.rotation.z = sx > 0 ? -0.58 : 0.58;
    plane.add(wStrut);
  });

  const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.92), yellowMat);
  hTail.position.set(0, 2.0, -4.15);
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 1.15), stripeMat);
  vFin.position.set(0, 2.65, -4.1);
  plane.add(hTail, vFin);

  const propRig = new THREE.Group();
  propRig.position.set(0, 1.62, 3.82);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 8), metalMat);
  spinner.rotation.x = Math.PI / 2;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.18, 0.06), darkMat);
  propRig.add(spinner, blade);
  plane.add(propRig);

  animState.seaplaneBobGroup = plane;
  animState.seaplaneProp = propRig;

  parent.add(outer);
  registerEditableLandmark('landmark_seaplane', 'Yellow Seaplane', outer);
  return outer;
}

/* =========================================================
   6. Lush Multi-Cluster Pink Sakura Trees + Drifting Petals (East Hill)
   ========================================================= */

function buildEastHillSakuraGrove(eastSlopeParent, evaluateEastSlopeY) {
  const grove = new THREE.Group();
  grove.name = 'hero-east-sakura-grove';

  const trunkMat = new THREE.MeshStandardMaterial({ color: PALETTE.trunkBark, roughness: 0.92, flatShading: true });
  const deepMat = new THREE.MeshStandardMaterial({ color: PALETTE.sakuraDeep, roughness: 0.78, flatShading: true });
  const midMat = new THREE.MeshStandardMaterial({ color: PALETTE.sakuraMid, roughness: 0.78, flatShading: true });
  const lightMat = new THREE.MeshStandardMaterial({ color: PALETTE.sakuraLight, roughness: 0.76, flatShading: true });

  const treeSpots = [
    { x: 28.2, z: -18.8, s: 1.25 },
    { x: 38.6, z: -21.2, s: 1.32 },
    { x: 36.2, z: -9.0, s: 1.15 },
    { x: 31.2, z: -30.4, s: 1.18 },
    { x: 36.8, z: 2.8, s: 1.05 },
    { x: 26.8, z: -7.5, s: 1.08 }
  ];

  const puffGeo = new THREE.IcosahedronGeometry(1.45, 1);

  treeSpots.forEach((spot, idx) => {
    const y = evaluateEastSlopeY(spot.x, spot.z);
    const tree = new THREE.Group();
    tree.position.set(spot.x, y - 0.15, spot.z);
    tree.rotation.y = idx * 1.15;
    tree.scale.setScalar(spot.s);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 2.8, 6), trunkMat);
    trunk.position.y = 1.4;
    trunk.rotation.z = 0.08;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1.5, 5), trunkMat);
    branch.position.set(-0.55, 2.4, 0.25);
    branch.rotation.z = 0.65;
    tree.add(branch);

    const puffs = [
      { pos: [0, 3.65, 0], scl: [1.32, 0.95, 1.28], mat: midMat },
      { pos: [-1.1, 3.15, 0.55], scl: [0.95, 0.76, 0.92], mat: deepMat },
      { pos: [1.05, 3.25, -0.45], scl: [1.0, 0.8, 0.96], mat: lightMat },
      { pos: [0.15, 4.35, 0.25], scl: [0.85, 0.68, 0.85], mat: lightMat }
    ];
    puffs.forEach((p) => {
      const m = new THREE.Mesh(puffGeo, p.mat);
      m.position.set(...p.pos);
      m.scale.set(...p.scl);
      m.castShadow = true;
      m.receiveShadow = true;
      tree.add(m);
    });

    tree.name = `hero-sakura-tree-${idx + 1}`;
    grove.add(tree);
    registerEditableLandmark(`landmark_sakura_${idx + 1}`, `Sakura Tree #${idx + 1}`, tree);
  });

  // Instanced drifting pink sakura blossom petals
  const petalCount = 34;
  const petalGeo = new THREE.PlaneGeometry(0.32, 0.22);
  const petalMat = new THREE.MeshBasicMaterial({
    color: PALETTE.sakuraLight,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85
  });
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  animState.petalSeeds = [];
  for (let i = 0; i < petalCount; i++) {
    const px = 26 + ((i * 7.3) % 15);
    const pz = -30 + ((i * 9.7) % 34);
    const baseY = evaluateEastSlopeY(px, pz);
    animState.petalSeeds.push({
      x: px,
      z: pz,
      baseY,
      heightSpan: 5.5 + (i % 4),
      phase: i * 0.62,
      speed: 0.28 + (i % 5) * 0.05
    });
  }
  grove.add(petalInst);
  animState.petalInst = petalInst;

  eastSlopeParent.add(grove);
  return grove;
}

/* =========================================================
   Public Init & 60 FPS Lightweight Landmark Animation Loop
   ========================================================= */

export function initLandmarks({
  islandGroup,
  terrainGroups = {},
  evaluateEastSlopeY,
  registerBuiltinEditable = null
} = {}) {
  if (!islandGroup) return null;
  externalRegisterBuiltin = registerBuiltinEditable;

  const farmParent = terrainGroups.farmValley?.content || islandGroup;
  const seHeadlandParent = terrainGroups.seHeadland?.content || islandGroup;
  const eastSlopeParent = terrainGroups.eastHillSlope?.content || islandGroup;

  const fountain = buildTownFountain(islandGroup, { x: -1, y: 0.06, z: 2 });
  const clocktower = buildBrickClocktower(islandGroup, { x: 6.8, y: 0.06, z: -7.8 });
  const farm = buildHarvestFarmEnsemble(farmParent);
  const lighthouse = buildCoastalLighthouse(seHeadlandParent);
  const boathouse = buildHarborBoathouse(islandGroup, { x: 28.0, y: -0.02, z: 22.5 });
  const seaplane = buildYellowSeaplane(islandGroup, { x: 37.4, y: -0.52, z: 35.8 });
  const sakura = typeof evaluateEastSlopeY === 'function'
    ? buildEastHillSakuraGrove(eastSlopeParent, evaluateEastSlopeY)
    : null;

  console.info('[Sunrail Landmarks] Hero landmarks initialized (6 editable landmarks registered; Windmill & Red Barn removed).');
  return { fountain, clocktower, farm, lighthouse, boathouse, seaplane, sakura, editableLandmarks };
}

export function updateLandmarks(delta, elapsed) {
  if (animState.fountainDrops) {
    animState.fountainSeeds.forEach((s, idx) => {
      const t = (elapsed * 0.95 + s.phase) % 1;
      const r = THREE.MathUtils.lerp(s.startR, s.endR, t);
      const y = THREE.MathUtils.lerp(s.startY, s.endY, t) + Math.sin(t * Math.PI) * s.peakBoost;
      const sc = 0.65 + Math.sin(t * Math.PI) * 0.55;
      dummy.position.set(Math.cos(s.angle) * r, y, Math.sin(s.angle) * r);
      dummy.rotation.set(elapsed * 2, s.angle, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      animState.fountainDrops.setMatrixAt(idx, dummy.matrix);
    });
    animState.fountainDrops.instanceMatrix.needsUpdate = true;
  }

  for (const ring of animState.fountainRipples) {
    const t = (elapsed * 0.55 + ring.userData.phase) % 1;
    const sc = 0.75 + t * 2.1;
    ring.scale.set(sc, sc, 1);
    ring.material.opacity = (1 - t) * 0.52;
  }

  if (animState.clockMinuteHands.length > 0) {
    const minAngle = -(elapsed * 0.08);
    const hourAngle = -(0.85 + elapsed * 0.008);
    for (const m of animState.clockMinuteHands) m.rotation.z = minAngle;
    for (const h of animState.clockHourHands) h.rotation.z = hourAngle;
  }

  if (animState.wheatInst && animState.wheatBase.length > 0) {
    for (let i = 0; i < animState.wheatBase.length; i++) {
      const w = animState.wheatBase[i];
      const sway = Math.sin(elapsed * 1.9 + w.phase) * 0.08;
      dummy.position.set(w.x, 0.14, w.z);
      dummy.rotation.set(sway, (i % 5) * 0.6, sway * 0.7);
      dummy.scale.set(w.s, w.s, w.s);
      dummy.updateMatrix();
      animState.wheatInst.setMatrixAt(i, dummy.matrix);
    }
    animState.wheatInst.instanceMatrix.needsUpdate = true;
  }

  if (animState.beaconRig) {
    animState.beaconRig.rotation.y += delta * 0.55;
  }

  if (animState.seaplaneBobGroup) {
    animState.seaplaneBobGroup.position.y = Math.sin(elapsed * 1.6) * 0.14;
    animState.seaplaneBobGroup.rotation.z = Math.sin(elapsed * 1.25) * 0.035;
    animState.seaplaneBobGroup.rotation.x = Math.cos(elapsed * 1.05) * 0.025;
  }
  if (animState.seaplaneProp) {
    animState.seaplaneProp.rotation.z += delta * 4.2;
  }

  if (animState.petalInst && animState.petalSeeds.length > 0) {
    for (let i = 0; i < animState.petalSeeds.length; i++) {
      const p = animState.petalSeeds[i];
      const t = (elapsed * p.speed + p.phase) % 1;
      const py = p.baseY + (1 - t) * p.heightSpan + 0.4;
      const px = p.x + Math.sin(elapsed * 1.2 + p.phase) * 1.15;
      const pz = p.z + Math.cos(elapsed * 0.9 + p.phase) * 0.85;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(elapsed * 1.5 + p.phase, elapsed * 1.1, p.phase);
      dummy.scale.setScalar(0.85 + Math.sin(t * Math.PI) * 0.35);
      dummy.updateMatrix();
      animState.petalInst.setMatrixAt(i, dummy.matrix);
    }
    animState.petalInst.instanceMatrix.needsUpdate = true;
  }
}
