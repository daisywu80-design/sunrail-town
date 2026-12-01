# Sunrail Town — Project Anchor & Status

## 1. Links & Stack
- **GitHub Repo:** https://github.com/daisywu80-design/sunrail-town
- **Live GitHub Pages:** https://daisywu80-design.github.io/sunrail-town/
- **Stack:** Vanilla HTML / CSS / ES Module JavaScript + Three.js (no build tools, no frameworks)
- **Assets Folder:** `/assets/` (CC0 low-poly `.glb` models & transparent `.png` stickers)
- **Master Blueprint:** Sunrail Town — Master Game Design Blueprint v2 (Google Doc / PDF)

## 2. Non-Negotiable Rules
- **1 Micro-Step Per Prompt:** Only build the single active step below. Do NOT add future chapters or placeholders.
- **No Unnecessary Rewrites:** Only update the specific module file(s) needed for this step; never overwrite `data/town_layout.json` or untouched modules.
- **Mobile 60 FPS Cap:** Keep `Math.min(window.devicePixelRatio, 2)`, lightweight lighting, and `InstancedMesh` for repeated trees/crops.
- **Zero-Distraction Focus Mode:** Minimal transparent HUD during active timers; no mid-session popups.
- **Pause Before Timeout:** If an edit is large, build it in small safe chunks instead of cutting off code.

## 3. Active File Map
- `index.html` / `style.css` — App shell, touch HUD, focus timer, sticker tray
- `js/state.js` — Coins, inventory, friendship hearts, unlocks, `localStorage` save
- `js/town.js` — 3D island, exterior gathering zones, farming/chopping/mining/fishing
- `js/travel.js` — Two-carriage train (Quiet Study Car + Market/Cargo Car), Ship, Seaplane
- `js/city_factories.js` — Ironbrook Market City, train-window shoppers, 5 factories
- `js/editor.js` — In-game World & NPC Customizer + JSON exporter
- `data/` — `town_layout.json`, `npcs.json`, `missions.json`, `items.json`

## 4. Progress Tracker
- **Current Chapter:** Chat 1 — Core Engine & Editor (Steps 1–4)
- **Completed:** None yet
- **Next Micro-Step:** Step 1 — Create `index.html`, `style.css`, and `js/state.js` with Focus Timer (`15s` test, `25m`, `50m`), coins, and `localStorage` auto-save.
- **Known Bugs / Notes:** None yet.