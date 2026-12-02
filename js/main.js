/**
 * Sunrail Town — Modular Application Bootstrap
 * Orchestrates 3D Town, Game State, Map Builder Editor, Player Travel & First-Person Interiors.
 * Guards town.js's exterior camera render while indoors so interiors.js can render the
 * live Sunrail Town vista + enclosed first-person room cleanly in two passes (0 extra VRAM).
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

  // Enforce golden-hour ACESFilmic tone mapping across both exterior town & interior rooms
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const rawRender = renderer.render.bind(renderer);
  townContext.renderRaw = rawRender;

  renderer.render = (sceneArg, cameraArg) => {
    // Pause town.js's exterior-camera draw pass while indoors, while letting
    // interiors.js render townContext.scene via its synced FPP vistaCamera!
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

  // 5. Initialize First-Person Enclosed Pocket-World Interiors (My House, Cafe, Library)
  initInteriors();

  // 6. Run lightweight 60 FPS Exterior/Interior Loop
  startMainLoop();
}

bootstrap().catch((err) => {
  console.error('[Sunrail] Startup error:', err);
});
