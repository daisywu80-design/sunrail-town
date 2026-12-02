/**
 * Sunrail Town — Modular Application Bootstrap
 * Orchestrates 3D Town, Game State, Map Builder Editor, Player Travel & Pocket-World Interiors.
 */

import * as THREE from 'three';
import { initState } from './state.js';
import { initTown } from './town.js';
import { initEditor } from './editor.js';
import { initPlayer, updatePlayer } from './player.js';
import { initInteriors, updateInterior, isInteriorActive } from './interiors.js';

const mainClock = new THREE.Clock();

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

  // 2. Initialize Coins, Focus Timer, Auto-Save & Data JSONs
  await initState();

  // 3. Initialize Map Builder & Auto-Load town_layout.json (strict lazy-loading preserved)
  await initEditor();

  // 4. Spawn Player Character on Central Plaza + Waypoint Travel & Avatar Customizer
  await initPlayer();

  // 5. Initialize Enterable Pocket-World Interiors (My House, Cozy Cafe, Two-Story Library)
  initInteriors();

  // 6. Run lightweight 60 FPS Exterior/Interior Loop
  startMainLoop();
}

bootstrap().catch((err) => {
  console.error('[Sunrail] Startup error:', err);
});
