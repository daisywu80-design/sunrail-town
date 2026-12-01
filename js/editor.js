/**
 * Sunrail Town — In-Game 3D Map Builder & Layout Exporter
 * Chapter 1, Micro-Step 3
 *
 * Features:
 * - Toggleable Build Mode (auto-closes during Focus Mode)
 * - Fetches ./data/asset_catalog.json (supports multiple JSON layouts + offline fallback)
 * - Category filter + live search with paginated rendering (keeps mobile 60 FPS)
 * - GLTFLoader with in-memory template cache & translucent ghost placement preview
 * - Select placed objects to Move, adjust Y-Height, Rotate (Q/E), Scale (+/-), or Delete
 * - Export town_layout.json matching { placements: [{ id, modelPath, position, rotation, scale }] }
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { townContext } from './town.js';
import { gameData, on } from './state.js';

const CATALOG_URL = './data/asset_catalog.json';
const PAGE_SIZE = 60;
const DRAG_THRESHOLD_PX = 7;

const FALLBACK_CATALOG = [
  { name: 'Clocktower', category: 'Buildings', path: './assets/buildings/clocktower.glb' },
  { name: 'Town Cafe', category: 'Buildings', path: './assets/buildings/cafe.glb' },
  { name: 'Sunrail Library', category: 'Buildings', path: './assets/buildings/library.glb' },
  { name: 'Pine Tree', category: 'Nature', path: './assets/nature/pine_tree.glb' },
  { name: 'Stone Fountain', category: 'Props', path: './assets/props/fountain.glb' },
  { name: 'Wooden Bench', category: 'Props', path: './assets/props/bench.glb' }
];

const loader = new GLTFLoader();
const modelCache = new Map(); // normalizedUrl -> Promise<THREE.Group>

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

const editorState = {
  active: false,
  mode: 'select', // 'select' | 'place' | 'move'
  catalog: [],
  categories: ['All'],
  selectedCategory: 'All',
  searchQuery: '',
  visibleLimit: PAGE_SIZE,
  activeAsset: null, // { name, category, path }
  ghostGroup: null,
  ghostRotationY: 0,
  ghostScale: 1,
  ghostYOffset: 0,
  placedGroup: null,
  placedItems: [], // [{ id, modelPath, name, object }]
  selectedItem: null,
  selectionBox: null,
  nextIdCounter: 1,
  isPointerDown: false,
  pointerDownPos: { x: 0, y: 0 },
  ui: {}
};

/* =========================================================
   Catalog Fetcher & Flexible Normalizer
   ========================================================= */

function cleanDisplayName(pathStr, explicitName) {
  if (explicitName && typeof explicitName === 'string') return explicitName.trim();
  const file = String(pathStr).split('/').pop() || 'Model';
  return file
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferCategoryFromPath(pathStr) {
  const cleaned = String(pathStr).replace(/^\.?\//, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 3 && parts[0].toLowerCase() === 'assets') {
    return parts[1];
  }
  if (parts.length >= 2) {
    return parts[0];
  }
  return 'Uncategorized';
}

function normalizeModelPath(rawPath) {
  const str = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!str) return '';
  if (/^https?:\/\//i.test(str)) return str;
  if (str.startsWith('./')) return str;
  if (str.startsWith('/')) return `.${str}`;
  return `./${str}`;
}

function formatCategoryLabel(cat) {
  const s = String(cat || 'Uncategorized').replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Uncategorized';
}

function parseCatalogJson(raw) {
  const results = [];
  const seen = new Set();

  function pushEntry(pathVal, categoryVal, nameVal) {
    const path = normalizeModelPath(pathVal);
    if (!path || !/\.(glb|gltf)(\?.*)?$/i.test(path)) return;
    if (seen.has(path)) return;
    seen.add(path);
    const category = formatCategoryLabel(categoryVal || inferCategoryFromPath(path));
    const name = cleanDisplayName(path, nameVal);
    results.push({ name, category, path });
  }

  function walk(node, inheritedCategory = null) {
    if (!node) return;

    if (typeof node === 'string') {
      pushEntry(node, inheritedCategory);
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string') {
          pushEntry(item, inheritedCategory);
        } else if (item && typeof item === 'object') {
          const itemPath = item.path || item.modelPath || item.file || item.url || item.src;
          if (itemPath) {
            pushEntry(itemPath, item.category || item.folder || item.group || inheritedCategory, item.name || item.label || item.id);
          } else {
            walk(item, item.category || item.name || inheritedCategory);
          }
        }
      }
      return;
    }

    if (typeof node === 'object') {
      if (Array.isArray(node.assets)) {
        walk(node.assets, inheritedCategory);
        return;
      }
      if (Array.isArray(node.models)) {
        walk(node.models, inheritedCategory);
        return;
      }
      if (Array.isArray(node.items)) {
        walk(node.items, inheritedCategory);
        return;
      }
      if (node.categories && typeof node.categories === 'object') {
        walk(node.categories, inheritedCategory);
        return;
      }

      const skipKeys = new Set(['version', 'generatedAt', 'total', 'count', 'basePath']);
      for (const [key, val] of Object.entries(node)) {
        if (skipKeys.has(key)) continue;
        walk(val, key);
      }
    }
  }

  walk(raw);
  return results;
}

async function loadAssetCatalog() {
  try {
    const res = await fetch(CATALOG_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const parsed = parseCatalogJson(json);

    if (parsed.length === 0) {
      throw new Error('Catalog JSON parsed to 0 .glb/.gltf models');
    }

    editorState.catalog = parsed;
    console.info(`[Sunrail Editor] Loaded ${parsed.length} 3D models from ${CATALOG_URL}.`);
  } catch (err) {
    console.warn(`[Sunrail Editor] Using fallback catalog (${err.message}).`);
    editorState.catalog = [...FALLBACK_CATALOG];
  }

  const catSet = new Set(editorState.catalog.map((a) => a.category));
  editorState.categories = ['All', ...Array.from(catSet).sort((a, b) => a.localeCompare(b))];
  renderCategoryPills();
  renderAssetList();
}

/* =========================================================
   GLTFLoader Cache & Grounded Wrapper Factory
   ========================================================= */

function createFallbackMesh(label = 'Model') {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 1.1, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xe38c67, roughness: 0.75, flatShading: true })
  );
  mesh.position.y = 0.55;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  group.userData.fallbackLabel = label;
  return group;
}

function loadModelTemplate(modelPath) {
  const url = encodeURI(normalizeModelPath(modelPath));
  if (modelCache.has(url)) {
    return modelCache.get(url);
  }

  const promise = new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => {
        const root = new THREE.Group();
        const model = gltf.scene || gltf.scenes?.[0];

        if (!model) {
          resolve(createFallbackMesh(modelPath));
          return;
        }

        // Normalize pivot so the model rests cleanly on Y = 0
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        if (!box.isEmpty()) {
          const center = box.getCenter(new THREE.Vector3());
          model.position.x -= center.x;
          model.position.z -= center.z;
          model.position.y -= box.min.y;
        }

        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });

        root.add(model);
        resolve(root);
      },
      undefined,
      (err) => {
        console.warn(`[Sunrail Editor] Failed to load "${modelPath}":`, err?.message || err);
        resolve(createFallbackMesh(modelPath));
      }
    );
  });

  modelCache.set(url, promise);
  return promise;
}

function cloneForPlacement(template) {
  const clone = template.clone(true);
  clone.traverse((child) => {
    if (child.isMesh && child.material) {
      child.material = Array.isArray(child.material)
        ? child.material.map((m) => m.clone())
        : child.material.clone();
    }
  });
  return clone;
}

function applyGhostStyle(group) {
  group.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = false;
    const makeGhostMat = (mat) => {
      const m = mat.clone();
      m.transparent = true;
      m.opacity = 0.52;
      m.depthWrite = false;
      if ('emissive' in m && m.emissive) {
        m.emissive.setHex(0x2c6e5b);
        m.emissiveIntensity = 0.35;
      }
      return m;
    };
    child.material = Array.isArray(child.material)
      ? child.material.map(makeGhostMat)
      : makeGhostMat(child.material);
  });
}

/* =========================================================
   Ghost Preview, Placement & Selection
   ========================================================= */

function clearGhost() {
  if (editorState.ghostGroup && townContext.scene) {
    townContext.scene.remove(editorState.ghostGroup);
  }
  editorState.ghostGroup = null;
}

async function startPlacingAsset(asset) {
  editorState.activeAsset = asset;
  editorState.mode = 'place';
  editorState.ghostRotationY = 0;
  editorState.ghostScale = 1;
  editorState.ghostYOffset = 0;
  selectPlacedItem(null);
  clearGhost();
  updateStatusBanner(`Loading ${asset.name}...`);
  renderAssetList();

  const template = await loadModelTemplate(asset.path);
  // Guard if user switched models or closed Build Mode while loading
  if (!editorState.active || editorState.mode !== 'place' || editorState.activeAsset?.path !== asset.path) {
    return;
  }

  const ghost = cloneForPlacement(template);
  applyGhostStyle(ghost);
  ghost.visible = false;
  townContext.scene.add(ghost);
  editorState.ghostGroup = ghost;

  updateStatusBanner(`Place: ${asset.name} — tap island to place · Q/E rotate · +/- scale`);
  updateInspectorUI();
}

function enterSelectMode() {
  clearGhost();
  editorState.activeAsset = null;
  editorState.mode = 'select';
  updateStatusBanner('Select Mode — tap any placed object to edit, or pick an asset');
  renderAssetList();
  updateInspectorUI();
}

function placeAtPoint(point) {
  if (!editorState.activeAsset) return;
  const asset = editorState.activeAsset;

  loadModelTemplate(asset.path).then((template) => {
    const placedObj = cloneForPlacement(template);
    const id = `obj_${Date.now().toString(36)}_${editorState.nextIdCounter++}`;

    placedObj.position.set(
      round3(point.x),
      round3(point.y + editorState.ghostYOffset),
      round3(point.z)
    );
    placedObj.rotation.set(0, editorState.ghostRotationY, 0);
    placedObj.scale.setScalar(editorState.ghostScale);
    placedObj.userData.placementId = id;
    placedObj.userData.modelPath = asset.path;

    editorState.placedGroup.add(placedObj);

    const record = {
      id,
      name: asset.name,
      modelPath: asset.path,
      object: placedObj
    };
    editorState.placedItems.push(record);
    updatePlacedCount();
  });
}

function selectPlacedItem(record) {
  editorState.selectedItem = record;
  if (editorState.mode === 'move' && !record) {
    editorState.mode = 'select';
  }

  if (editorState.selectionBox && townContext.scene) {
    townContext.scene.remove(editorState.selectionBox);
    editorState.selectionBox.geometry?.dispose();
    editorState.selectionBox = null;
  }

  if (record && townContext.scene) {
    const box = new THREE.BoxHelper(record.object, 0xffe066);
    townContext.scene.add(box);
    editorState.selectionBox = box;
    updateStatusBanner(`Selected: ${record.name}`);
  }

  updateInspectorUI();
}

function refreshSelectionBox() {
  if (editorState.selectionBox && editorState.selectedItem) {
    editorState.selectionBox.update();
  }
}

function mutateSelected({ dRotY = 0, dScale = 0, dY = 0, resetY = false } = {}) {
  const target = editorState.mode === 'place' ? editorState.ghostGroup : editorState.selectedItem?.object;
  if (!target) return;

  if (dRotY !== 0) {
    if (editorState.mode === 'place') {
      editorState.ghostRotationY = normalizeAngle(editorState.ghostRotationY + dRotY);
      target.rotation.y = editorState.ghostRotationY;
    } else {
      target.rotation.y = normalizeAngle(target.rotation.y + dRotY);
    }
  }

  if (dScale !== 0) {
    const currentScale = editorState.mode === 'place' ? editorState.ghostScale : target.scale.x;
    const nextScale = clamp(round3(currentScale + dScale), 0.15, 6.0);
    if (editorState.mode === 'place') {
      editorState.ghostScale = nextScale;
    }
    target.scale.setScalar(nextScale);
  }

  if (resetY) {
    if (editorState.mode === 'place') {
      editorState.ghostYOffset = 0;
    } else {
      const groundHit = raycastDownToGround(target.position.x, target.position.z);
      target.position.y = groundHit !== null ? round3(groundHit) : 0;
    }
  } else if (dY !== 0) {
    if (editorState.mode === 'place') {
      editorState.ghostYOffset = round3(editorState.ghostYOffset + dY);
    } else {
      target.position.y = round3(target.position.y + dY);
    }
  }

  refreshSelectionBox();
  updateInspectorUI();
}

function deleteSelected() {
  const item = editorState.selectedItem;
  if (!item) return;

  editorState.placedGroup.remove(item.object);
  editorState.placedItems = editorState.placedItems.filter((p) => p.id !== item.id);
  selectPlacedItem(null);
  updatePlacedCount();
  updateStatusBanner('Object deleted');
}

/* =========================================================
   Raycasting & Pointer Interaction
   ========================================================= */

function updatePointerNDC(clientX, clientY) {
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
}

function raycastGround(clientX, clientY) {
  if (!townContext.camera || !townContext.groundMeshes?.length) return null;
  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);
  return hits.length > 0 ? hits[0].point : null;
}

function raycastDownToGround(x, z) {
  if (!townContext.groundMeshes?.length) return null;
  raycaster.set(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0));
  const hits = raycaster.intersectObjects(townContext.groundMeshes, true);
  return hits.length > 0 ? hits[0].point.y : null;
}

function raycastPlacedObject(clientX, clientY) {
  if (!townContext.camera || editorState.placedItems.length === 0) return null;
  updatePointerNDC(clientX, clientY);
  raycaster.setFromCamera(pointerNDC, townContext.camera);
  const roots = editorState.placedItems.map((p) => p.object);
  const hits = raycaster.intersectObjects(roots, true);
  if (hits.length === 0) return null;

  let cur = hits[0].object;
  while (cur) {
    if (cur.userData?.placementId) {
      return editorState.placedItems.find((p) => p.id === cur.userData.placementId) || null;
    }
    cur = cur.parent;
  }
  return null;
}

function onCanvasPointerMove(e) {
  if (!editorState.active) return;

  if (editorState.mode === 'place' && editorState.ghostGroup) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) {
      editorState.ghostGroup.visible = true;
      editorState.ghostGroup.position.set(
        round3(pt.x),
        round3(pt.y + editorState.ghostYOffset),
        round3(pt.z)
      );
      editorState.ghostGroup.rotation.y = editorState.ghostRotationY;
      editorState.ghostGroup.scale.setScalar(editorState.ghostScale);
    } else {
      editorState.ghostGroup.visible = false;
    }
  } else if (editorState.mode === 'move' && editorState.selectedItem) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) {
      editorState.selectedItem.object.position.x = round3(pt.x);
      editorState.selectedItem.object.position.z = round3(pt.z);
      editorState.selectedItem.object.position.y = round3(pt.y);
      refreshSelectionBox();
      updateInspectorUI();
    }
  }
}

function onCanvasPointerDown(e) {
  if (!editorState.active || e.button !== 0) return;
  editorState.isPointerDown = true;
  editorState.pointerDownPos = { x: e.clientX, y: e.clientY };
}

function onCanvasPointerUp(e) {
  if (!editorState.active || !editorState.isPointerDown) return;
  editorState.isPointerDown = false;

  const dx = e.clientX - editorState.pointerDownPos.x;
  const dy = e.clientY - editorState.pointerDownPos.y;
  if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
    return; // Ignore OrbitControls camera drags
  }

  if (editorState.mode === 'place' && editorState.activeAsset) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) placeAtPoint(pt);
    return;
  }

  if (editorState.mode === 'move' && editorState.selectedItem) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) {
      editorState.selectedItem.object.position.set(round3(pt.x), round3(pt.y), round3(pt.z));
      refreshSelectionBox();
    }
    editorState.mode = 'select';
    updateStatusBanner(`Moved: ${editorState.selectedItem.name}`);
    updateInspectorUI();
    return;
  }

  // Select mode: pick placed object
  const hitItem = raycastPlacedObject(e.clientX, e.clientY);
  selectPlacedItem(hitItem);
  if (!hitItem) {
    updateStatusBanner('Select Mode — tap any placed object to edit, or pick an asset');
  }
}

function onKeyDown(e) {
  if (!editorState.active) return;

  // Don't hijack typing inside search input
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const key = e.key.toLowerCase();
  if (key === 'q') {
    e.preventDefault();
    mutateSelected({ dRotY: -Math.PI / 12 }); // -15 deg
  } else if (key === 'e') {
    e.preventDefault();
    mutateSelected({ dRotY: Math.PI / 12 }); // +15 deg
  } else if (e.key === '+' || e.key === '=') {
    e.preventDefault();
    mutateSelected({ dScale: 0.1 });
  } else if (e.key === '-' || e.key === '_') {
    e.preventDefault();
    mutateSelected({ dScale: -0.1 });
  } else if (key === 'r') {
    e.preventDefault();
    mutateSelected({ dY: 0.1 });
  } else if (key === 'f') {
    e.preventDefault();
    mutateSelected({ dY: -0.1 });
  } else if ((key === 'delete' || key === 'backspace') && editorState.selectedItem) {
    e.preventDefault();
    deleteSelected();
  } else if (key === 'escape') {
    e.preventDefault();
    if (editorState.mode === 'place' || editorState.mode === 'move') {
      enterSelectMode();
    } else if (editorState.selectedItem) {
      selectPlacedItem(null);
    }
  }
}

/* =========================================================
   Export town_layout.json
   ========================================================= */

function exportTownLayout() {
  const existing = gameData.townLayout && typeof gameData.townLayout === 'object' ? gameData.townLayout : {};
  const sample = Array.isArray(existing.placements) ? existing.placements[0] : null;
  const useArrays = Array.isArray(sample?.position);

  const vecOut = (x, y, z) =>
    useArrays
      ? [round3(x), round3(y), round3(z)]
      : { x: round3(x), y: round3(y), z: round3(z) };

  const placements = editorState.placedItems.map((item) => {
    const obj = item.object;
    return {
      id: item.id,
      modelPath: item.modelPath,
      position: vecOut(obj.position.x, obj.position.y, obj.position.z),
      rotation: vecOut(obj.rotation.x, obj.rotation.y, obj.rotation.z),
      scale: vecOut(obj.scale.x, obj.scale.y, obj.scale.z)
    };
  });

  const payload = {
    ...existing,
    placements
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'town_layout.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  updateStatusBanner(`Exported town_layout.json (${placements.length} placement${placements.length === 1 ? '' : 's'})`);
}

/* =========================================================
   Build Mode UI Construction & Updates
   ========================================================= */

function buildEditorUI() {
  const root = document.createElement('div');
  root.id = 'editor-ui';
  root.className = 'editor-ui';
  root.hidden = true;

  root.innerHTML = `
    <aside class="editor-drawer" aria-label="3D Map Builder">
      <div class="editor-header">
        <div class="editor-title-row">
          <span class="editor-title">Map Builder</span>
          <span id="editor-placed-count" class="editor-badge">0 placed</span>
        </div>
        <div class="editor-header-actions">
          <button type="button" id="editor-btn-select" class="ed-btn ed-btn-soft" title="Switch to Select Mode (Esc)">Select</button>
          <button type="button" id="editor-btn-export" class="ed-btn ed-btn-primary">Export JSON</button>
        </div>
      </div>

      <div class="editor-search-wrap">
        <input
          type="search"
          id="editor-search"
          class="editor-search"
          placeholder="Search 798 models..."
          autocomplete="off"
        />
      </div>

      <div id="editor-categories" class="editor-categories" role="tablist" aria-label="Asset Categories"></div>
      <div id="editor-asset-list" class="editor-asset-list"></div>
    </aside>

    <div id="editor-status" class="editor-status">Select Mode — tap an asset to place</div>

    <div id="editor-inspector" class="editor-inspector" hidden>
      <div class="inspector-meta">
        <strong id="inspector-name">Object</strong>
        <span id="inspector-coords" class="inspector-coords">Y: 0.0 · 0° · 1.0x</span>
      </div>
      <div class="inspector-controls">
        <button type="button" id="insp-move" class="ed-btn ed-btn-soft" title="Tap island to relocate">Move</button>
        <button type="button" id="insp-y-down" class="ed-btn ed-btn-soft" title="Lower Y (F)">Y−</button>
        <button type="button" id="insp-y-up" class="ed-btn ed-btn-soft" title="Raise Y (R)">Y+</button>
        <button type="button" id="insp-rot-l" class="ed-btn ed-btn-soft" title="Rotate Left (Q)">↺ Q</button>
        <button type="button" id="insp-rot-r" class="ed-btn ed-btn-soft" title="Rotate Right (E)">↻ E</button>
        <button type="button" id="insp-scale-down" class="ed-btn ed-btn-soft" title="Scale Down (-)">−</button>
        <button type="button" id="insp-scale-up" class="ed-btn ed-btn-soft" title="Scale Up (+)">+</button>
        <button type="button" id="insp-delete" class="ed-btn ed-btn-danger" title="Delete (Del)">Delete</button>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  editorState.ui = {
    root,
    placedCount: root.querySelector('#editor-placed-count'),
    btnSelect: root.querySelector('#editor-btn-select'),
    btnExport: root.querySelector('#editor-btn-export'),
    search: root.querySelector('#editor-search'),
    categories: root.querySelector('#editor-categories'),
    assetList: root.querySelector('#editor-asset-list'),
    status: root.querySelector('#editor-status'),
    inspector: root.querySelector('#editor-inspector'),
    inspName: root.querySelector('#inspector-name'),
    inspCoords: root.querySelector('#inspector-coords'),
    inspMove: root.querySelector('#insp-move'),
    inspYDown: root.querySelector('#insp-y-down'),
    inspYUp: root.querySelector('#insp-y-up'),
    inspRotL: root.querySelector('#insp-rot-l'),
    inspRotR: root.querySelector('#insp-rot-r'),
    inspScaleDown: root.querySelector('#insp-scale-down'),
    inspScaleUp: root.querySelector('#insp-scale-up'),
    inspDelete: root.querySelector('#insp-delete')
  };

  // Wire UI events
  editorState.ui.btnSelect.addEventListener('click', () => enterSelectMode());
  editorState.ui.btnExport.addEventListener('click', () => exportTownLayout());

  editorState.ui.search.addEventListener('input', (e) => {
    editorState.searchQuery = e.target.value.trim().toLowerCase();
    editorState.visibleLimit = PAGE_SIZE;
    renderAssetList();
  });

  editorState.ui.inspMove.addEventListener('click', () => {
    if (!editorState.selectedItem) return;
    editorState.mode = editorState.mode === 'move' ? 'select' : 'move';
    updateStatusBanner(
      editorState.mode === 'move'
        ? `Move: tap anywhere on the island to place ${editorState.selectedItem.name}`
        : `Selected: ${editorState.selectedItem.name}`
    );
    updateInspectorUI();
  });

  editorState.ui.inspYDown.addEventListener('click', () => mutateSelected({ dY: -0.1 }));
  editorState.ui.inspYUp.addEventListener('click', () => mutateSelected({ dY: 0.1 }));
  editorState.ui.inspRotL.addEventListener('click', () => mutateSelected({ dRotY: -Math.PI / 12 }));
  editorState.ui.inspRotR.addEventListener('click', () => mutateSelected({ dRotY: Math.PI / 12 }));
  editorState.ui.inspScaleDown.addEventListener('click', () => mutateSelected({ dScale: -0.1 }));
  editorState.ui.inspScaleUp.addEventListener('click', () => mutateSelected({ dScale: 0.1 }));
  editorState.ui.inspDelete.addEventListener('click', () => deleteSelected());
}

function renderCategoryPills() {
  const container = editorState.ui.categories;
  if (!container) return;
  container.innerHTML = '';

  editorState.categories.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ed-cat-pill${cat === editorState.selectedCategory ? ' is-active' : ''}`;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      editorState.selectedCategory = cat;
      editorState.visibleLimit = PAGE_SIZE;
      renderCategoryPills();
      renderAssetList();
    });
    container.appendChild(btn);
  });
}

function getFilteredAssets() {
  const cat = editorState.selectedCategory;
  const q = editorState.searchQuery;

  return editorState.catalog.filter((item) => {
    if (cat !== 'All' && item.category !== cat) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.path.toLowerCase().includes(q)
    );
  });
}

function renderAssetList() {
  const list = editorState.ui.assetList;
  if (!list) return;

  const filtered = getFilteredAssets();
  const slice = filtered.slice(0, editorState.visibleLimit);
  const frag = document.createDocumentFragment();

  if (slice.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'editor-empty';
    empty.textContent = 'No models match your search.';
    frag.appendChild(empty);
  } else {
    slice.forEach((asset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = editorState.mode === 'place' && editorState.activeAsset?.path === asset.path;
      btn.className = `editor-asset-item${isSelected ? ' is-active' : ''}`;
      btn.title = asset.path;
      btn.innerHTML = `
        <span class="asset-name"></span>
        <span class="asset-cat"></span>
      `;
      btn.querySelector('.asset-name').textContent = asset.name;
      btn.querySelector('.asset-cat').textContent = asset.category;
      btn.addEventListener('click', () => startPlacingAsset(asset));
      frag.appendChild(btn);
    });

    if (filtered.length > slice.length) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ed-btn ed-btn-soft editor-load-more';
      moreBtn.textContent = `Show more (${filtered.length - slice.length} remaining)`;
      moreBtn.addEventListener('click', () => {
        editorState.visibleLimit += PAGE_SIZE;
        renderAssetList();
      });
      frag.appendChild(moreBtn);
    }
  }

  list.innerHTML = '';
  list.appendChild(frag);
}

function updatePlacedCount() {
  if (editorState.ui.placedCount) {
    const n = editorState.placedItems.length;
    editorState.ui.placedCount.textContent = `${n} placed`;
  }
}

function updateStatusBanner(text) {
  if (editorState.ui.status) {
    editorState.ui.status.textContent = text;
  }
}

function updateInspectorUI() {
  const { inspector, inspName, inspCoords, inspMove, inspDelete } = editorState.ui;
  if (!inspector) return;

  const isPlacing = editorState.mode === 'place' && editorState.activeAsset;
  const item = editorState.selectedItem;

  if (!isPlacing && !item) {
    inspector.hidden = true;
    return;
  }

  inspector.hidden = false;

  if (isPlacing) {
    inspName.textContent = `Placing: ${editorState.activeAsset.name}`;
    const deg = Math.round((editorState.ghostRotationY * 180) / Math.PI);
    inspCoords.textContent = `ΔY: ${editorState.ghostYOffset.toFixed(1)} · ${deg}° · ${editorState.ghostScale.toFixed(2)}x`;
    inspMove.hidden = true;
    inspDelete.hidden = true;
  } else {
    const obj = item.object;
    inspName.textContent = item.name;
    const deg = Math.round((obj.rotation.y * 180) / Math.PI);
    inspCoords.textContent = `Y: ${obj.position.y.toFixed(2)} · ${deg}° · ${obj.scale.x.toFixed(2)}x`;
    inspMove.hidden = false;
    inspMove.textContent = editorState.mode === 'move' ? 'Cancel Move' : 'Move';
    inspDelete.hidden = false;
  }
}

/* =========================================================
   Toggle Build Mode & Initialization
   ========================================================= */

export function setBuildMode(enabled) {
  const next = Boolean(enabled);
  if (editorState.active === next) return;

  editorState.active = next;
  if (editorState.ui.root) {
    editorState.ui.root.hidden = !next;
  }

  const toggleBtn = document.getElementById('btn-build-mode');
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-active', next);
    toggleBtn.setAttribute('aria-pressed', String(next));
  }

  if (!next) {
    clearGhost();
    selectPlacedItem(null);
    editorState.mode = 'select';
    editorState.activeAsset = null;
  } else {
    enterSelectMode();
  }
}

export function toggleBuildMode() {
  setBuildMode(!editorState.active);
}

export async function initEditor() {
  if (!townContext.initialized || !townContext.scene || !townContext.renderer) {
    console.error('[Sunrail Editor] initTown() must run before initEditor().');
    return null;
  }

  editorState.placedGroup = new THREE.Group();
  editorState.placedGroup.name = 'placed-town-objects';
  townContext.scene.add(editorState.placedGroup);

  buildEditorUI();

  // Wire HUD toggle button
  const toggleBtn = document.getElementById('btn-build-mode');
  toggleBtn?.addEventListener('click', () => toggleBuildMode());

  // Enforce Zero-Distraction Focus Mode: auto-close Build Mode when timer starts
  on('timer:start', () => setBuildMode(false));

  // Canvas & keyboard listeners
  const domEl = townContext.renderer.domElement;
  domEl.addEventListener('pointermove', onCanvasPointerMove);
  domEl.addEventListener('pointerdown', onCanvasPointerDown);
  domEl.addEventListener('pointerup', onCanvasPointerUp);
  window.addEventListener('keydown', onKeyDown);

  // Expose debug handle
  window.SunrailEditor = {
    editorState,
    setBuildMode,
    toggleBuildMode,
    exportTownLayout
  };

  await loadAssetCatalog();
  return editorState;
}

/* =========================================================
   Math Helpers
   ========================================================= */

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function normalizeAngle(rad) {
  const twoPi = Math.PI * 2;
  let a = rad % twoPi;
  if (a > Math.PI) a -= twoPi;
  if (a < -Math.PI) a += twoPi;
  return round3(a);
}
