/**
 * Sunrail Town — Modular Application Bootstrap
 * Orchestrates 3D Town, Game State, Map Builder Editor & Fixed Waypoint Spine Player Travel.
 */

import * as THREE from 'three';
import { initState } from './state.js';
import { initTown } from './town.js';
import { initEditor } from './editor.js';
import { initPlayer, updatePlayer } from './player.js';

const playerClock = new THREE.Clock();

function startPlayerLoop() {
  function tick() {
    window.requestAnimationFrame(tick);
    if (document.hidden) return;
    const delta = Math.min(playerClock.getDelta(), 0.05);
    updatePlayer(delta, playerClock.elapsedTime);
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

  // 4. Spawn Player Character on Central Plaza + Fixed Waypoint Spine Travel & Avatar Customizer
  await initPlayer();

  // 5. Run lightweight 60 FPS Player Travel, Hover Highlight & Animation loop
  startPlayerLoop();
}

bootstrap().catch((err) => {
  console.error('[Sunrail] Startup error:', err);
});
