/**
 * Sunrail Town — Modular Application Bootstrap
 * Orchestrates 3D Town, Game State, Map Builder Editor, Player Travel & Pocket-World Interiors.
 * Guards exterior renderer.render() while inside an interior so GPU VRAM & frame rate stay safe.
 */

import * as THREE from 'three';
import { initState } from './state.js';
import { initTown, townContext } from './town.js';
import { initEditor } from './editor.js';
import { initPlayer, updatePlayer } from './player.js';
import { initInteriors, updateInterior, isInteriorActive } from './interiors.js';

const mainClock = new THREE.Clock();

function installExteriorRenderGuard() {
  const renderer = townContext.renderer;
  if (!renderer || renderer.__sunrailGuarded) return;

  const rawRender = renderer.render.bind(renderer);
  renderer.render = (sceneArg, cameraArg) => {
    // Completely pause exterior island draw calls & shadow passes while indoors or transitioning!
    if (isInteriorActive() && sceneArg === townContext.scene) {
      return;
    }
    return rawRender(sceneArg, cameraArg);
  };
  renderer.__sunrailGuarded = true;

  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.error('[WebGL] Context LOST! (ANGLE/GPU memory pressure or shader error)');
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    console.info('[WebGL] Context RESTORED.');
  }, false);
}

function startMainLoop() {
  function tick() {
    window.requestAnimationFrame(tick);
    if (document.hidden) return;
    const delta = Math.min(mainClock.getDelta(), 0.05);
    const elapsed = mainClock.elapsedTime;

    if (isInteriorActive()) {
      updateInterior(delta, elapsed);
    } else {
      updatePlayer(delta, elapsed);
    }
  }
  tick();
}

async function bootstrap() {
  // 1. Initialize 3D Miyazaki Island, Lighting, Water & OrbitControls
  initTown('canvas-container');
  installExteriorRenderGuard();

  // 2. Initialize Coins, Focus Timer, Auto-Save & Data JSONs
  await initState();

  // 3. Initialize Map Builder & Auto-Load town_layout.json (strict lazy-loading preserved)
  await initEditor();

  // 4. Spawn Player Character on Central Plaza + Waypoint Travel & Avatar Customizer
  await initPlayer();

  // 5. Initialize Enterable Pocket-World Interiors (Diagnostic VRAM-Safe Build)
  initInteriors();

  // 6. Run lightweight 60 FPS Exterior/Interior Loop
  startMainLoop();
}

bootstrap().catch((err) => {
  console.error('[Sunrail] Startup error:', err);
});
