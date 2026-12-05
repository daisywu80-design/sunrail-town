/**
 * Sunrail Town — Modular Application Bootstrap
 * Orchestrates 3D Town, Game State, Map Builder Editor, Player Travel & Level First-Person Interiors.
 * Enforces velvety matte miniature materials, ACESFilmic exposure (1.02) & single soft 1024x1024 shadow across exterior & interior scenes.
 */

import * as THREE from 'three';
import { initState } from './state.js';
import { initTown, townContext, enforceMatteDioramaMaterials } from './town.js';
import { initEditor } from './editor.js';
import { initPlayer, updatePlayer } from './player.js';
import { initInteriors, updateInterior, isInteriorActive } from './interiors.js';

const mainClock = new THREE.Clock();

function installExteriorRenderGuard() {
  const renderer = townContext.renderer;
  if (!renderer || renderer.__sunrailGuarded) return;

  // Warm golden-hour miniature tone mapping & single soft PCF shadow map
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const rawRender = renderer.render.bind(renderer);
  townContext.renderRaw = rawRender;

  renderer.render = (sceneArg, cameraArg) => {
    // Pause town.js's exterior-camera draw pass while indoors, while letting
    // interiors.js render townContext.scene via its level high-altitude vistaCamera!
    if (isInteriorActive() && sceneArg === townContext.scene && cameraArg === townContext.camera) {
      return;
    }
    return rawRender(sceneArg, cameraArg);
  };
  renderer.__sunrailGuarded = true;

  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.error('[WebGL] Context LOST!');
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    console.info('[WebGL] Context RESTORED.');
  }, false);
}

function applyMattePassToLoadedTown() {
  if (townContext.scene) {
    enforceMatteDioramaMaterials(townContext.scene);
  }
}

function startMainLoop() {
  function tick() {
    window.requestAnimationFrame(tick);
    if (document.hidden) return;
    const delta = Math.min(mainClock.getDelta(), 0.05);
    const elapsed = mainClock.elapsedTime;

    if (isInteriorActive()) {
      if (townContext.controls && townContext.controls.enabled) {
        townContext.controls.enabled = false;
      }
      updateInterior(delta, elapsed);
    } else {
      updatePlayer(delta, elapsed);
    }
  }
  tick();
}

async function bootstrap() {
  // 1. Initialize 3D Miyazaki Island, Matte Lighting, Water & OrbitControls
  initTown('canvas-container');
  installExteriorRenderGuard();

  // 2. Initialize Coins, Focus Timer, Auto-Save & Data JSONs
  await initState();

  // 3. Initialize Map Builder & Auto-Load town_layout.json (strict lazy-loading preserved)
  await initEditor();
  applyMattePassToLoadedTown();

  // Re-apply velvety matte finish whenever new buildings/props are placed or swapped
  window.addEventListener('sunrail:layout-changed', () => {
    window.setTimeout(applyMattePassToLoadedTown, 150);
  });

  // 4. Spawn Player Character on Central Plaza + Waypoint Travel & Avatar Customizer
  await initPlayer();

  // 5. Initialize Level High-Altitude First-Person Enclosed Interiors (My House, Cafe, Library)
  initInteriors();

  // 6. Run lightweight 60 FPS Exterior/Interior Loop
  startMainLoop();
}

bootstrap().catch((err) => {
  console.error('[Sunrail] Startup error:', err);
});
