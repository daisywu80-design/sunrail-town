# Sunrail Town — Project Anchor & Progress Tracker
- **Repo:** https://github.com/daisywu80-design/sunrail-town
- **Live URL:** https://daisywu80-design.github.io/sunrail-town/
- **Stack:** Vanilla HTML, CSS, ES Module JS, Three.js (r170), GitHub Pages (Mobile 60 FPS cap: DPR <= 2)
- **Data Files:** `./data/items.json`, `./data/npcs.json`, `./data/missions.json`, `./data/town_layout.json`, `./data/asset_catalog.json`

## Chapter 1: Core Engine & Map Editor (COMPLETE)
- [x] **Step 1:** App shell (`index.html`), transparent Focus HUD (`style.css`), `js/state.js` (auto-save, 15s/25m/50m/90m timer, JSON fetch).
- [x] **Step 2:** `js/town.js` — 24×24 Starter Island (3 heights), azure sky, animated ocean, warm lighting, OrbitControls.
- [x] **Step 3:** `js/editor.js` — Build Mode, `asset_catalog.json` search/filter, GLTFLoader ghost placement, transform inspector, JSON export.
- [x] **Step 4:** Auto-load 24-piece `town_layout.json`, true-color `.glb`/`.gltf` materials + subtle PBR env light, character filter, cached left-bar asset previews, one-tap draggable 2D Sticker Tray.

## Next Up — Chapter 2: Farming, Shops & NPCs (Fresh Chat)
- [ ] **Step 5:** 16 tappable Harvest Farm plots tied to focus timer completion progress.
- [ ] **Step 6:** Pippa's Seed Shop + Theo's Café (+15% buff) & Eleanor's Library study spots.
- [ ] **Steps 7–9:** NPC Placer (`npcs.json`), Dialogue & 1–10 Hearts, Mission Board (`missions.json`).
