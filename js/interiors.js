/**
 * Sunrail Town — First-Person Perspective (FPP) Enclosed Pocket-World Interiors
 * Chapter 2, Step 5B (FPP Controls, 4 Full Walls + Ceiling Roof, Live Town Vista, Full My House)
 *
 * Key Upgrades:
 *  1. True First-Person Perspective (y = 1.55 standing, y = 1.15 seated, player mesh hidden indoors)
 *     - Mouse/touch drag smoothly rotates head (yaw & clamped pitch +-65 deg)
 *     - Click any glowing floor spot, seat, desk, bed, or stairs to smoothly glide there
 *     - WASD / Arrow keys for gentle first-person walking with room wall collision bounds
 *  2. Full 4 Walls (y = 0..3.4, or 0..6.2 in Library) + Solid Enclosed Ceiling Roof + Beams +
 *     Warm Brass Hanging Pendant Lamps — zero dollhouse void!
 *  3. Live ACTUAL Sunrail Town Vista outside wide floor-to-ceiling panoramic glass windows
 *     (opacity: 0.14) using 0 extra VRAM (hides only the single exterior building shell entered)
 *  4. Fully Furnished My House (10x10) with live Modern / Warm Cottage / Grand Bazaar switcher,
 *     <=512px texture downscaling, modelCache reuse & 0 shadow-casting lights
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { townContext } from './town.js';
import { on, startTimer, selectPreset, state as gameState, getTimerSnapshot } from './state.js';

const ENTERABLE_INTERIOR_IDS = new Set(['cafe', 'library', 'my_house']);
const HOUSE_STYLE_STORAGE_KEY = 'sunrail_my_house_style';
const HOUSE_STYLES = Object.freeze(['modern', 'cottage', 'bazaar']);
const HOUSE_STYLE_LABELS = Object.freeze({
  modern: 'Modern',
  cottage: 'Warm Cottage',
  bazaar: 'Grand Bazaar'
});

const STAND_EYE_Y = 1.65;
const SIT_EYE_Y = 1.15;
const DESK_SIT_EYE_Y = 1.15;
const BED_EYE_Y = 0.98;
const MIN_EYE_ABOVE_FLOOR = 0.35;
const LIBRARY_MEZZ_Y = 2.8;
const WALL_HEIGHT = 3.4;

const FPP_GLIDE_SPEED = 4.8;
const FPP_WASD_SPEED = 3.6;
const MAX_UP_PITCH_RAD = THREE.MathUtils.degToRad(62);
const MAX_DOWN_PITCH_RAD = THREE.MathUtils.degToRad(58);
const LOOK_SENSITIVITY_X = 0.0044;
const LOOK_SENSITIVITY_Y = 0.0038;
const DRAG_THRESHOLD_PX = 7;
const MODEL_LOAD_TIMEOUT_MS = 12000;
const MAX_TEXTURE_DIM = 512;
const MAX_UNDO_HISTORY = 30;
const INTERIOR_LAYOUT_STORAGE_PREFIX = 'sunrail_interior_layout_v1_';
const FURNITURE_GRID_SNAP = 0.5;
const TABLETOP_GRID_SNAP = 0.15;
const MIN_FURN_SCALE = 0.4;
const MAX_FURN_SCALE = 2.5;
const FURN_SCALE_STEP = 0.15;

const FLOOR_STYLE_PALETTE = Object.freeze([
  { key: 'library_tile', label: 'Library Tile',    tint: 0xffffff, swatch: '#7c583b', isLibraryTex: true },
  { key: 'oak',          label: 'Warm Oak',        tint: 0xe6c89f, swatch: '#dfb886' },
  { key: 'walnut',       label: 'Dark Walnut',     tint: 0x8a6445, swatch: '#7a5539' },
  { key: 'terracotta',   label: 'Terracotta Tile', tint: 0xc97b55, swatch: '#c4714b' },
  { key: 'slate',        label: 'Modern Slate',    tint: 0x6d7785, swatch: '#65707e' },
  { key: 'cream_tile',   label: 'Cafe Cream Tile', tint: 0xf2e5cf, swatch: '#ecdcc2' }
]);

const WALL_TYPE_OPTIONS = Object.freeze([
  { key: 'solid',   label: 'Solid Wall' },
  { key: 'window',  label: 'Panoramic Window' },
  { key: 'doorway', label: 'Doorway' }
]);

const WALL_FINISH_PALETTE = Object.freeze([
  { key: 'library_wall', label: 'Library Wood/Wall', tint: 0xffffff, swatch: '#6b4a33', isLibraryTex: true },
  { key: 'cream',        label: 'Warm Cream',        tint: 0xfef4e4, swatch: '#f6ebd7' },
  { key: 'charcoal',     label: 'Modern Charcoal',   tint: 0x8d98a6, swatch: '#7e8997' },
  { key: 'mahogany',     label: 'Espresso Wood',     tint: 0x694a35, swatch: '#694a35' },
  { key: 'sage',         label: 'Cozy Sage',         tint: 0xa7bfa4, swatch: '#99b396' },
  { key: 'terracotta',   label: 'Terracotta',        tint: 0xd99573, swatch: '#d48d6a' },
  { key: 'ochre',        label: 'Warm Ochre',        tint: 0xf2d3a2, swatch: '#ebc892' }
]);

const CEILING_STYLE_PALETTE = Object.freeze([
  { key: 'beams',        label: 'Warm Timber Beams',   ceilingColor: 0xf7eee0, beamColor: 0x8a5d3b, showBeams: true },
  { key: 'dark_modern',  label: 'Dark Modern Ceiling', ceilingColor: 0x4f4944, beamColor: 0x35312f, showBeams: true },
  { key: 'cozy_plaster', label: 'Cozy Plaster',        ceilingColor: 0xfcf6ea, beamColor: 0xc4a482, showBeams: false }
]);

const FURNITURE_CATEGORY_TABS = Object.freeze([
  { key: 'library', label: '📚 Library' },
  { key: 'seating', label: '🛋️ Seating' },
  { key: 'tables',  label: '🪵 Tables & Storage' },
  { key: 'decor',   label: '🪴 Decor & Lighting' }
]);

const STACKABLE_SUPPORT_REGEX = /(table_big|table1|table_medium_long|table_medium|table_low|table_small|tableRound|tableCross|table\b|deskCorner|desk\b|cabinet_small|cabinet_medium|kitchenBar|kitchenCabinet|sideTableDrawers|sideTable)/i;
const NO_STACK_ON_TABLE_REGEX = /(staircase|stairs|rug|bed|couch|bookshelf|bookcase|shelf_A_big|shelf_B_large|kitchenFridge|kitchenStove|kitchenBar|kitchenCabinet|table_big|table_medium_long|tableCross)/i;

const INTERIOR_FURNITURE_PALETTE = Object.freeze([
  // === 📚 LIBRARY TAB (10 special Library .glb + 4 Library .gltf) ===
  { key: 'lib_staircase',                category: 'library', label: 'Grand Staircase',   path: './assets/library_interior/staircase.glb',    height: 2.80, kind: 'prop', shadowRadius: 1.35 },
  { key: 'lib_bookshelf',                category: 'library', label: 'Library Shelf',     path: './assets/library_interior/bookshelf.glb',    height: 2.45, kind: 'prop', shadowRadius: 0.95 },
  { key: 'lib_table_big',                category: 'library', label: 'Big Study Table',   path: './assets/library_interior/table_big.glb',    height: 0.80, kind: 'prop', shadowRadius: 1.25 },
  { key: 'lib_table1',                   category: 'library', label: 'Study Desk',        path: './assets/library_interior/table1.glb',       height: 0.82, kind: 'prop', shadowRadius: 0.88 },
  { key: 'lib_chair1',                   category: 'library', label: 'Reading Chair',     path: './assets/library_interior/chair1.glb',       height: 0.90, kind: 'seat', shadowRadius: 0.46 },
  { key: 'lib_banker_lamp',              category: 'library', label: 'Banker Lamp',       path: './assets/library_interior/banker_lamp.glb',  height: 0.42, kind: 'prop', lampGlow: true, shadowRadius: 0.24 },
  { key: 'lib_desk_lamp',                category: 'library', label: 'Desk Lamp',         path: './assets/library_interior/desk_lamp.glb',    height: 0.44, kind: 'prop', lampGlow: true, shadowRadius: 0.24 },
  { key: 'lib_book',                     category: 'library', label: 'Closed Book',       path: './assets/library_interior/book.glb',         height: 0.14, kind: 'prop', shadowRadius: 0.18 },
  { key: 'lib_open_book',                category: 'library', label: 'Open Book',         path: './assets/library_interior/open_book.glb',    height: 0.12, kind: 'prop', shadowRadius: 0.20 },
  { key: 'lib_laptop',                   category: 'library', label: 'Library Laptop',    path: './assets/library_interior/laptop.glb',       height: 0.26, kind: 'prop', shadowRadius: 0.24 },
  { key: 'gltf_book_set',                category: 'library', label: 'Book Set',          path: './assets/furniture/book_set.gltf',                 height: 0.30, kind: 'prop', shadowRadius: 0.22 },
  { key: 'gltf_book_single',             category: 'library', label: 'Single Book',       path: './assets/furniture/book_single.gltf',              height: 0.24, kind: 'prop', shadowRadius: 0.16 },
  { key: 'gltf_shelf_A_big',             category: 'library', label: 'Big Shelf A',       path: './assets/furniture/shelf_A_big.gltf',              height: 2.25, kind: 'prop', shadowRadius: 0.85 },
  { key: 'gltf_shelf_B_large_decorated', category: 'library', label: 'Decorated Shelf B', path: './assets/furniture/shelf_B_large_decorated.gltf',  height: 2.30, kind: 'prop', shadowRadius: 0.88 },

  // === 🛋️ SEATING TAB ===
  { key: 'gltf_armchair',         category: 'seating', label: 'Armchair',         path: './assets/furniture/armchair.gltf',         height: 0.92, kind: 'seat', shadowRadius: 0.62 },
  { key: 'gltf_armchair_pillows', category: 'seating', label: 'Armchair Pillows', path: './assets/furniture/armchair_pillows.gltf', height: 0.94, kind: 'seat', shadowRadius: 0.64 },
  { key: 'gltf_couch',            category: 'seating', label: 'Couch',            path: './assets/furniture/couch.gltf',            height: 0.92, kind: 'seat', shadowRadius: 1.05 },
  { key: 'gltf_couch_pillows',    category: 'seating', label: 'Couch Pillows',    path: './assets/furniture/couch_pillows.gltf',    height: 0.94, kind: 'seat', shadowRadius: 1.08 },
  { key: 'gltf_chair_A',          category: 'seating', label: 'Chair A',          path: './assets/furniture/chair_A.gltf',          height: 0.88, kind: 'seat', shadowRadius: 0.45 },
  { key: 'gltf_chair_A_wood',     category: 'seating', label: 'Chair A (Wood)',   path: './assets/furniture/chair_A_wood.gltf',     height: 0.88, kind: 'seat', shadowRadius: 0.45 },
  { key: 'gltf_chair_B',          category: 'seating', label: 'Chair B',          path: './assets/furniture/chair_B.gltf',          height: 0.88, kind: 'seat', shadowRadius: 0.45 },
  { key: 'gltf_chair_B_wood',     category: 'seating', label: 'Chair B (Wood)',   path: './assets/furniture/chair_B_wood.gltf',     height: 0.88, kind: 'seat', shadowRadius: 0.45 },
  { key: 'gltf_chair_C',          category: 'seating', label: 'Chair C',          path: './assets/furniture/chair_C.gltf',          height: 0.88, kind: 'seat', shadowRadius: 0.45 },
  { key: 'gltf_chair_stool',      category: 'seating', label: 'Stool',            path: './assets/furniture/chair_stool.gltf',      height: 0.56, kind: 'seat', shadowRadius: 0.34 },
  { key: 'gltf_chair_stool_wood', category: 'seating', label: 'Wood Stool',       path: './assets/furniture/chair_stool_wood.gltf', height: 0.56, kind: 'seat', shadowRadius: 0.34 },
  { key: 'gltf_bed_single_A',     category: 'seating', label: 'Single Bed A',     path: './assets/furniture/bed_single_A.gltf',     height: 0.82, kind: 'bed',  shadowRadius: 1.05 },
  { key: 'gltf_bed_single_B',     category: 'seating', label: 'Single Bed B',     path: './assets/furniture/bed_single_B.gltf',     height: 0.82, kind: 'bed',  shadowRadius: 1.05 },
  { key: 'gltf_bed_double_A',     category: 'seating', label: 'Double Bed A',     path: './assets/furniture/bed_double_A.gltf',     height: 0.85, kind: 'bed',  shadowRadius: 1.38 },
  { key: 'gltf_bed_double_B',     category: 'seating', label: 'Double Bed B',     path: './assets/furniture/bed_double_B.gltf',     height: 0.85, kind: 'bed',  shadowRadius: 1.38 },
  { key: 'gltf_pillow_A',         category: 'seating', label: 'Pillow A',         path: './assets/furniture/pillow_A.gltf',         height: 0.24, kind: 'prop', shadowRadius: 0.20 },
  { key: 'gltf_pillow_B',         category: 'seating', label: 'Pillow B',         path: './assets/furniture/pillow_B.gltf',         height: 0.24, kind: 'prop', shadowRadius: 0.20 },

  // === 🪵 TABLES & STORAGE TAB ===
  { key: 'gltf_table_low',                category: 'tables', label: 'Low Coffee Table',     path: './assets/furniture/table_low.gltf',                height: 0.48, kind: 'prop', shadowRadius: 0.72 },
  { key: 'gltf_table_medium',             category: 'tables', label: 'Medium Table',         path: './assets/furniture/table_medium.gltf',             height: 0.78, kind: 'prop', shadowRadius: 0.85 },
  { key: 'gltf_table_medium_long',        category: 'tables', label: 'Long Table',           path: './assets/furniture/table_medium_long.gltf',        height: 0.78, kind: 'prop', shadowRadius: 1.10 },
  { key: 'gltf_table_small',              category: 'tables', label: 'Small Side Table',     path: './assets/furniture/table_small.gltf',              height: 0.62, kind: 'prop', shadowRadius: 0.48 },
  { key: 'gltf_cabinet_small',            category: 'tables', label: 'Small Cabinet',        path: './assets/furniture/cabinet_small.gltf',            height: 0.78, kind: 'prop', shadowRadius: 0.56 },
  { key: 'gltf_cabinet_small_decorated',  category: 'tables', label: 'Small Cabinet (Dec)',  path: './assets/furniture/cabinet_small_decorated.gltf',  height: 0.92, kind: 'prop', shadowRadius: 0.56 },
  { key: 'gltf_cabinet_medium',           category: 'tables', label: 'Medium Cabinet',       path: './assets/furniture/cabinet_medium.gltf',           height: 0.88, kind: 'prop', shadowRadius: 0.72 },
  { key: 'gltf_cabinet_medium_decorated', category: 'tables', label: 'Medium Cabinet (Dec)', path: './assets/furniture/cabinet_medium_decorated.gltf', height: 1.05, kind: 'prop', shadowRadius: 0.72 },
  { key: 'gltf_shelf_A_small',            category: 'tables', label: 'Small Shelf A',        path: './assets/furniture/shelf_A_small.gltf',            height: 1.25, kind: 'prop', shadowRadius: 0.62 },
  { key: 'gltf_shelf_B_large',            category: 'tables', label: 'Large Shelf B',        path: './assets/furniture/shelf_B_large.gltf',            height: 2.25, kind: 'prop', shadowRadius: 0.88 },
  { key: 'gltf_shelf_B_small',            category: 'tables', label: 'Small Shelf B',        path: './assets/furniture/shelf_B_small.gltf',            height: 1.25, kind: 'prop', shadowRadius: 0.60 },
  { key: 'gltf_shelf_B_small_decorated',  category: 'tables', label: 'Small Shelf B (Dec)',  path: './assets/furniture/shelf_B_small_decorated.gltf',  height: 1.32, kind: 'prop', shadowRadius: 0.60 },

  // === 🪴 DECOR & LIGHTING TAB (.gltf Decor + Classic Starter Staples) ===
  { key: 'gltf_lamp_standing',    category: 'decor', label: 'Standing Lamp',    path: './assets/furniture/lamp_standing.gltf',            height: 1.78, kind: 'prop', lampGlow: true, shadowRadius: 0.36 },
  { key: 'gltf_lamp_table',       category: 'decor', label: 'Table Lamp',       path: './assets/furniture/lamp_table.gltf',               height: 0.48, kind: 'prop', lampGlow: true, shadowRadius: 0.26 },
  { key: 'gltf_rug_oval_A',       category: 'decor', label: 'Oval Rug A',       path: './assets/furniture/rug_oval_A.gltf',               isRug: true, width: 3.4, kind: 'prop' },
  { key: 'gltf_rug_oval_B',       category: 'decor', label: 'Oval Rug B',       path: './assets/furniture/rug_oval_B.gltf',               isRug: true, width: 3.4, kind: 'prop' },
  { key: 'gltf_rug_rect_A',       category: 'decor', label: 'Rect Rug A',       path: './assets/furniture/rug_rectangle_A.gltf',          isRug: true, width: 4.2, kind: 'prop' },
  { key: 'gltf_rug_rect_B',       category: 'decor', label: 'Rect Rug B',       path: './assets/furniture/rug_rectangle_B.gltf',          isRug: true, width: 4.2, kind: 'prop' },
  { key: 'gltf_rug_stripes_A',    category: 'decor', label: 'Striped Rug A',    path: './assets/furniture/rug_rectangle_stripes_A.gltf',  isRug: true, width: 4.0, kind: 'prop' },
  { key: 'gltf_rug_stripes_B',    category: 'decor', label: 'Striped Rug B',    path: './assets/furniture/rug_rectangle_stripes_B.gltf',  isRug: true, width: 4.0, kind: 'prop' },
  { key: 'gltf_cactus_small_A',   category: 'decor', label: 'Small Cactus A',   path: './assets/furniture/cactus_small_A.gltf',           height: 0.44, kind: 'prop', shadowRadius: 0.22 },
  { key: 'gltf_cactus_small_B',   category: 'decor', label: 'Small Cactus B',   path: './assets/furniture/cactus_small_B.gltf',           height: 0.44, kind: 'prop', shadowRadius: 0.22 },
  { key: 'gltf_cactus_med_A',     category: 'decor', label: 'Medium Cactus A',  path: './assets/furniture/cactus_medium_A.gltf',          height: 0.96, kind: 'prop', shadowRadius: 0.36 },
  { key: 'gltf_cactus_med_B',     category: 'decor', label: 'Medium Cactus B',  path: './assets/furniture/cactus_medium_B.gltf',          height: 0.96, kind: 'prop', shadowRadius: 0.36 },
  { key: 'gltf_frame_large_A',    category: 'decor', label: 'Large Frame A',    path: './assets/furniture/pictureframe_large_A.gltf',     height: 1.05, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_large_B',    category: 'decor', label: 'Large Frame B',    path: './assets/furniture/pictureframe_large_B.gltf',     height: 1.05, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_medium',     category: 'decor', label: 'Medium Frame',     path: './assets/furniture/pictureframe_medium.gltf',      height: 0.78, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_small_A',    category: 'decor', label: 'Small Frame A',    path: './assets/furniture/pictureframe_small_A.gltf',     height: 0.52, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_small_B',    category: 'decor', label: 'Small Frame B',    path: './assets/furniture/pictureframe_small_B.gltf',     height: 0.52, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_small_C',    category: 'decor', label: 'Small Frame C',    path: './assets/furniture/pictureframe_small_C.gltf',     height: 0.52, kind: 'prop', shadowRadius: 0.0 },
  { key: 'gltf_frame_standing_A', category: 'decor', label: 'Standing Frame A', path: './assets/furniture/pictureframe_standing_A.gltf',  height: 0.34, kind: 'prop', shadowRadius: 0.18 },
  { key: 'gltf_frame_standing_B', category: 'decor', label: 'Standing Frame B', path: './assets/furniture/pictureframe_standing_B.gltf',  height: 0.34, kind: 'prop', shadowRadius: 0.18 },

  // Classic starter .glb items neatly sorted into Decor & Lighting
  { key: 'desk',           category: 'decor', label: 'Modern Desk',    path: './assets/interior/desk.glb',                 height: 0.84, kind: 'prop', shadowRadius: 0.95 },
  { key: 'chairDesk',      category: 'decor', label: 'Desk Chair',     path: './assets/interior/chairDesk.glb',            height: 0.90, kind: 'seat', shadowRadius: 0.48 },
  { key: 'loungeChair',    category: 'decor', label: 'Lounge Chair',   path: './assets/interior/loungeChair.glb',          height: 0.90, kind: 'seat', shadowRadius: 0.56 },
  { key: 'chairCushion',   category: 'decor', label: 'Cushion Chair',  path: './assets/interior/chairCushion.glb',         height: 0.88, kind: 'seat', shadowRadius: 0.46 },
  { key: 'benchCushion',   category: 'decor', label: 'Window Bench',   path: './assets/interior/benchCushion.glb',         height: 0.78, kind: 'seat', shadowRadius: 0.88 },
  { key: 'tableRound',     category: 'decor', label: 'Round Table',    path: './assets/interior/tableRound.glb',           height: 0.76, kind: 'prop', shadowRadius: 0.72 },
  { key: 'tableCross',     category: 'decor', label: 'Cross Table',    path: './assets/interior/tableCross.glb',           height: 0.82, kind: 'prop', shadowRadius: 1.00 },
  { key: 'bedDouble',      category: 'decor', label: 'Double Bed',     path: './assets/interior/bedDouble.glb',            height: 0.82, kind: 'bed',  shadowRadius: 1.35 },
  { key: 'sideTable',      category: 'decor', label: 'Side Table',     path: './assets/interior/sideTableDrawers.glb',     height: 0.64, kind: 'prop', shadowRadius: 0.50 },
  { key: 'bookcaseWide',   category: 'decor', label: 'Tall Bookcase',  path: './assets/interior/bookcaseClosedWide.glb',   height: 2.35, kind: 'prop', shadowRadius: 0.90 },
  { key: 'bookcaseLow',    category: 'decor', label: 'Low Bookcase',   path: './assets/interior/bookcaseOpenLow.glb',      height: 1.15, kind: 'prop', shadowRadius: 0.68 },
  { key: 'lampRoundTable', category: 'decor', label: 'Round Lamp',     path: './assets/interior/lampRoundTable.glb',       height: 0.48, kind: 'prop', lampGlow: true, shadowRadius: 0.30 },
  { key: 'lampSquareTbl',  category: 'decor', label: 'Modern Lamp',    path: './assets/interior/lampSquareTable.glb',      height: 0.46, kind: 'prop', lampGlow: true, shadowRadius: 0.30 },
  { key: 'lampFloor',      category: 'decor', label: 'Floor Lamp',     path: './assets/interior/lampRoundFloor.glb',       height: 1.80, kind: 'prop', lampGlow: true, shadowRadius: 0.36 },
  { key: 'pottedPlant',    category: 'decor', label: 'Potted Plant',   path: './assets/interior/pottedPlant.glb',          height: 1.45, kind: 'prop', shadowRadius: 0.44 },
  { key: 'laptop',         category: 'decor', label: 'Laptop',         path: './assets/interior/laptop.glb',               height: 0.28, kind: 'prop', shadowRadius: 0.25 },
  { key: 'books',          category: 'decor', label: 'Book Stack',     path: './assets/interior/books.glb',                height: 0.28, kind: 'prop', shadowRadius: 0.25 },
  { key: 'bear',           category: 'decor', label: 'Plush Bear',     path: './assets/interior/bear.glb',                 height: 0.45, kind: 'prop', shadowRadius: 0.28 },
  { key: 'rugRounded',     category: 'decor', label: 'Round Rug',      path: './assets/interior/rugRounded.glb',           isRug: true, width: 3.0, kind: 'prop' },
  { key: 'rugRectangle',   category: 'decor', label: 'Rect Rug',       path: './assets/interior/rugRectangle.glb',         isRug: true, width: 3.0, kind: 'prop' },
  { key: 'kitchenBar',     category: 'decor', label: 'Cafe Counter',   path: './assets/interior/kitchenBar.glb',           height: 1.00, kind: 'prop', shadowRadius: 0.85 },
  { key: 'coffeeMachine',  category: 'decor', label: 'Coffee Machine', path: './assets/interior/kitchenCoffeeMachine.glb', height: 0.56, kind: 'prop', shadowRadius: 0.32 },
  { key: 'tvModern',       category: 'decor', label: 'Modern TV',      path: './assets/interior/televisionModern.glb',     height: 1.32, kind: 'prop', shadowRadius: 0.65 },
  { key: 'kitchenFridge',  category: 'decor', label: 'Fridge',         path: './assets/interior/kitchenFridge.glb',        height: 1.95, kind: 'prop', shadowRadius: 0.70 },
  { key: 'kitchenStove',   category: 'decor', label: 'Stove',          path: './assets/interior/kitchenStove.glb',         height: 1.00, kind: 'prop', shadowRadius: 0.74 },
  { key: 'kitchenCabinet', category: 'decor', label: 'Cabinet',        path: './assets/interior/kitchenCabinet.glb',       height: 1.00, kind: 'prop', shadowRadius: 0.74 }
]);

// Strict on-demand GLB template cache (reuses geometries & <=512px downscaled textures)
const loggedMissingTex = new Set();
const interiorLoadingManager = new THREE.LoadingManager();
interiorLoadingManager.onError = (url) => {
  if (loggedMissingTex.has(url)) return;
  loggedMissingTex.add(url);
  console.warn(`[Sunrail Interiors] Missing resource (continuing safely): ${url}`);
};

const interiorLoader = new GLTFLoader(interiorLoadingManager);
interiorLoader.setMeshoptDecoder(MeshoptDecoder);

const modelCache = new Map(); // encodedUrl -> { scene, rawSize, rawCenter, rawMinY }

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();
const tmpBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
const tmpCenter = new THREE.Vector3();
const yAxis = new THREE.Vector3(0, 1, 0);

// Shared tiny 64x64 radial contact shadow disc (0 shadow-map VRAM)
let sharedContactShadowGeo = null;
let sharedContactShadowMat = null;

function getContactShadowResources() {
  if (sharedContactShadowGeo && sharedContactShadowMat) {
    return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(26, 20, 18, 0.34)');
  grad.addColorStop(0.55, 'rgba(26, 20, 18, 0.15)');
  grad.addColorStop(1, 'rgba(26, 20, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedContactShadowGeo = new THREE.PlaneGeometry(1, 1);
  sharedContactShadowGeo.rotateX(-Math.PI / 2);
  sharedContactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85
  });
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

function addContactShadow(parent, x, y, z, radiusX = 0.72, radiusZ = null) {
  const { geo, mat } = getContactShadowResources();
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, y + 0.014, z);
  disc.scale.set(radiusX * 2, 1, (radiusZ ?? radiusX) * 2);
  disc.castShadow = false;
  disc.receiveShadow = false;
  disc.renderOrder = 2;
  parent.add(disc);
  return disc;
}

// Shared tiny 64x64 radial warm amber floor glow pool beneath interior lamps (~0 VRAM)
let sharedLampGlowGeo = null;
let sharedLampGlowMat = null;

function getLampFloorGlowResources() {
  if (sharedLampGlowGeo && sharedLampGlowMat) {
    return { geo: sharedLampGlowGeo, mat: sharedLampGlowMat };
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255, 207, 135, 0.34)');
  grad.addColorStop(0.5, 'rgba(255, 198, 118, 0.14)');
  grad.addColorStop(1, 'rgba(255, 190, 100, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedLampGlowGeo = new THREE.PlaneGeometry(1, 1);
  sharedLampGlowGeo.rotateX(-Math.PI / 2);
  sharedLampGlowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.75
  });
  return { geo: sharedLampGlowGeo, mat: sharedLampGlowMat };
}

function addLampFloorGlow(parent, x, floorY, z, radius = 1.35) {
  const { geo, mat } = getLampFloorGlowResources();
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, floorY + 0.022, z);
  disc.scale.set(radius * 2, 1, radius * 2);
  disc.castShadow = false;
  disc.receiveShadow = false;
  disc.renderOrder = 3;
  parent.add(disc);
  return disc;
}

function loadSavedHouseStyle() {
  try {
    const saved = window.localStorage.getItem(HOUSE_STYLE_STORAGE_KEY);
    if (saved && HOUSE_STYLES.includes(saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return 'modern';
}

function saveHouseStyle(styleKey) {
  try {
    window.localStorage.setItem(HOUSE_STYLE_STORAGE_KEY, styleKey);
  } catch {
    // Ignore storage errors
  }
}

const interiorState = {
  active: false,
  transitioning: false,
  roomId: null, // 'cafe' | 'library' | 'my_house'
  houseStyle: loadSavedHouseStyle(),
  buildingTarget: null,
  hiddenExteriorBuilding: null,
  exteriorPlayerPos: new THREE.Vector3(),
  exteriorPlayerRotY: 0,
  savedExteriorPixelRatio: 1,
  savedExteriorShadowEnabled: true,

  // Dedicated 3D Pocket-World Scene + First-Person Camera + Synced Live Exterior Vista Camera
  scene: null,
  camera: null,
  vistaCamera: null,
  vistaAnchor: {
    pos: new THREE.Vector3(32, 12.6, -19),
    yaw: 2.25,
    quat: new THREE.Quaternion(),
    windowHalfD: 5.0
  },
  roomGroup: null,
  roomBounds: { minX: -4.25, maxX: 4.25, minZ: -4.25, maxZ: 4.25 },
  mezzBounds: { minX: -5.2, maxX: 5.2, minZ: -5.2, maxZ: -0.55 },
  walkableFloors: [],

  // First-Person Pose & Smooth Look/Glide State
  fpp: {
    pos: new THREE.Vector3(0, STAND_EYE_Y, 3.2),
    yaw: 0,
    pitch: -0.04,
    targetYaw: 0,
    targetPitch: -0.04,
    autoLookActive: false,
    stepPhase: 0
  },
  pressedKeys: new Set(),

  // Interior Interactive Spots & Navigation
  interactables: [],
  hoveredSpot: null,
  hoverRing: null,
  floorClickRing: null,
  floorClickAge: 99,
  pathQueue: [], // Array<THREE.Vector3> (eye-level target positions)
  pendingArrivalSpot: null,
  activeActionSpot: null,
  seatedSpot: null,
  currentFloor: 1,

  // Full Room Editor State (Floor, Walls, Roof/Ceiling, Furniture) + Undo Stack
  editMode: false,
  editTab: 'floor', // 'floor' | 'walls' | 'ceiling' | 'furniture'
  editFloorStyle: 'oak',
  editWallType: 'window',
  editWallFinish: 'cream',
  editFurnitureCategory: 'library', // 'library' | 'seating' | 'tables' | 'decor'
  editFurnitureSubMode: 'select',   // 'select' | 'place' | 'move'
  editPlaceFurnitureKey: 'lib_bookshelf',
  editPlaceRotY: 0,
  editPlaceScale: 1.0,
  lastHoverSurface: null,
  selectedFurnitureId: null,
  floorTopY: { 1: 0, 2: LIBRARY_MEZZ_Y },
  libFloorTex: null,
  libWallTex: null,
  selectionBoxHelper: null,
  editHoverOutline: null,
  placementMarker: null,

  roomCustomData: null,       // Active room's persisted customization JSON
  undoHistoryByRoom: {},      // { [roomId]: Array<{ label, snapshot }> } (capped at 30)
  editableFloorMeshes: [],    // [{ key, floor, c, r, mesh }]
  editableWallMeshes: [],     // [{ key, floor, side, idx, mesh, defaultType }]
  editableFurnitureList: [],  // [{ id, label, isCustom, kind, floor, x, y, z, rotY, object }]
  ceilingGroup: null,
  builtinSeq: 0,

  // Pointer Tracking (Mouse/Touch Drag-to-Look vs Click-to-Glide)
  activePointers: new Set(),
  pointerDownId: null,
  pointerDownPos: null,
  lastDragPos: null,
  pointerDragged: false,
  pointerWasMultiTouch: false,
  lastHoverCheckTs: 0,

  ui: {}
};

let activeRoomMeta = null;

export function isInteriorActive() {
  return interiorState.active || interiorState.transitioning;
}

export function isEnterableInteriorId(interiorId) {
  return ENTERABLE_INTERIOR_IDS.has(String(interiorId || ''));
}

/* =========================================================
   Per-Room Customization Persistence & Undo Stack (Max 30)
   ========================================================= */

function createEmptyRoomCustomData() {
  return {
    version: 1,
    floorTiles: {},
    walls: {},
    ceilingStyle: null,
    ceilingVisible: true,
    furnitureOverrides: {},
    customFurniture: []
  };
}

function cloneRoomCustomData(data) {
  return JSON.parse(JSON.stringify(data || createEmptyRoomCustomData()));
}

function loadRoomCustomData(roomId) {
  const base = createEmptyRoomCustomData();
  if (!roomId) return base;
  try {
    const raw = window.localStorage.getItem(`${INTERIOR_LAYOUT_STORAGE_PREFIX}${roomId}`);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      version: 1,
      floorTiles: parsed.floorTiles && typeof parsed.floorTiles === 'object' ? { ...parsed.floorTiles } : {},
      walls: parsed.walls && typeof parsed.walls === 'object' ? { ...parsed.walls } : {},
      ceilingStyle: typeof parsed.ceilingStyle === 'string' ? parsed.ceilingStyle : null,
      ceilingVisible: parsed.ceilingVisible !== false,
      furnitureOverrides: parsed.furnitureOverrides && typeof parsed.furnitureOverrides === 'object' ? { ...parsed.furnitureOverrides } : {},
      customFurniture: Array.isArray(parsed.customFurniture) ? parsed.customFurniture.map((c) => ({ ...c })) : []
    };
  } catch {
    return base;
  }
}

function saveRoomCustomData(roomId, data) {
  if (!roomId || !data) return;
  try {
    window.localStorage.setItem(`${INTERIOR_LAYOUT_STORAGE_PREFIX}${roomId}`, JSON.stringify(data));
  } catch (err) {
    console.warn('[Sunrail Interiors] Could not persist room layout:', err?.message || err);
  }
}

function getRoomUndoStack(roomId = interiorState.roomId) {
  if (!roomId) return [];
  if (!interiorState.undoHistoryByRoom[roomId]) {
    interiorState.undoHistoryByRoom[roomId] = [];
  }
  return interiorState.undoHistoryByRoom[roomId];
}

function pushUndoSnapshot(actionLabel = 'Edit') {
  if (!interiorState.roomId || !interiorState.roomCustomData) return;
  const stack = getRoomUndoStack(interiorState.roomId);
  stack.push({
    label: actionLabel,
    snapshot: cloneRoomCustomData(interiorState.roomCustomData)
  });
  if (stack.length > MAX_UNDO_HISTORY) {
    stack.shift();
  }
  syncInteriorEditUI();
}

function snapCoord(v) {
  return Math.round(v / FURNITURE_GRID_SNAP) * FURNITURE_GRID_SNAP;
}

/* =========================================================
   Safe URL Normalization, <=512px Texture Downscaling & VRAM Cleanup
   ========================================================= */

function safeDecodeURI(str) {
  try {
    return decodeURI(String(str || ''));
  } catch {
    return String(str || '');
  }
}

function normalizeAssetUrl(rawPath) {
  const val = (rawPath && typeof rawPath === 'object' && 'path' in rawPath) ? rawPath.path : rawPath;
  const str = String(val || '').trim().replace(/\\/g, '/');
  const prefixed = str.startsWith('./') ? str : (str.startsWith('/') ? `.${str}` : `./${str}`);
  return encodeURI(safeDecodeURI(prefixed));
}

function downscaleTextureIfNeeded(tex) {
  if (!tex || !tex.image || tex.userData?.__downscaled512) return;
  const img = tex.image;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w <= MAX_TEXTURE_DIM && h <= MAX_TEXTURE_DIM) {
    tex.userData.__downscaled512 = true;
    return;
  }
  try {
    const scale = MAX_TEXTURE_DIM / Math.max(w, h);
    const nw = Math.max(2, Math.round(w * scale));
    const nh = Math.max(2, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = nw;
    canvas.height = nh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, nw, nh);
    tex.image = canvas;
    tex.generateMipmaps = true;
    tex.userData.__downscaled512 = true;
    tex.needsUpdate = true;
  } catch {
    // Keep original if image cannot be drawn
  }
}

function fixTemplateMaterials(root) {
  const glassRegex = /(glass|window|transparent|lens|water|screen_glare)/i;
  root.traverse((child) => {
    if (!child.isMesh) return;
    const matsList = Array.isArray(child.material) ? child.material : [child.material];
    const isGlassMesh =
      glassRegex.test(child.name || '') ||
      matsList.some((m) => m && (glassRegex.test(m.name || '') || (m.transparent && m.opacity < 0.8)));

    child.castShadow = !isGlassMesh;
    child.receiveShadow = !isGlassMesh;

    const hasVertColors = Boolean(child.geometry?.attributes?.color);
    const fixMat = (mat) => {
      if (!mat) return mat;
      if (hasVertColors && 'vertexColors' in mat) mat.vertexColors = true;
      if (!isGlassMesh) {
        if ('metalness' in mat) mat.metalness = 0.0;
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.9, 0.88);
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.12;
      }
      if ('metalnessMap' in mat && mat.metalnessMap) mat.metalnessMap = null;
      if (mat.map) {
        downscaleTextureIfNeeded(mat.map);
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.needsUpdate = true;
      }
      if (mat.emissiveMap) {
        downscaleTextureIfNeeded(mat.emissiveMap);
        mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        mat.emissiveMap.needsUpdate = true;
      }
      if (mat.normalMap) downscaleTextureIfNeeded(mat.normalMap);
      if (mat.roughnessMap) downscaleTextureIfNeeded(mat.roughnessMap);
      mat.needsUpdate = true;
      return mat;
    };

    if (Array.isArray(child.material)) child.material = child.material.map(fixMat);
    else if (child.material) child.material = fixMat(child.material);
  });
}

function createProceduralFallbackTemplate(label = 'Prop') {
  const g = new THREE.Group();
  const key = String(label || '').toLowerCase();

  const makeMat = (color, opts = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.12,
      ...opts
    });

  const addBox = (w, h, d, mat, x, y, z, cast = true, receive = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = receive;
    g.add(m);
    return m;
  };

  const woodDark = makeMat(0x6e4a32);
  const woodMid = makeMat(0x8c5f3f);
  const fabricMat = makeMat(0x8e4a44);

  if (/(staircase|stairs)/.test(key)) {
    // Multi-step wooden library staircase placeholder
    const steps = 10;
    for (let i = 0; i < steps; i++) {
      const sh = ((i + 1) / steps) * 2.8;
      const sz = -1.4 + (i + 0.5) * (2.8 / steps);
      addBox(1.4, sh, 2.8 / steps + 0.02, woodDark, 0, sh * 0.5, sz);
    }
  } else if (/(bookshelf|bookcase|shelf)/.test(key)) {
    // Tall wooden bookshelf with recessed shelves & matte book rows
    addBox(1.6, 2.4, 0.44, woodDark, 0, 1.2, 0);
    const bookColors = [0x9c423b, 0x3f6e5c, 0xc79846, 0x4b5c82];
    for (let s = 0; s < 4; s++) {
      const sy = 0.36 + s * 0.54;
      addBox(1.46, 0.06, 0.48, woodMid, 0, sy, 0.02);
      for (let b = 0; b < 5; b++) {
        addBox(0.22, 0.34, 0.28, makeMat(bookColors[(s + b) % bookColors.length]), -0.52 + b * 0.26, sy + 0.20, 0.06);
      }
    }
  } else if (/(table_big|table_medium_long|tablecross)/.test(key)) {
    // Large reading table with 4 legs
    addBox(2.3, 0.09, 1.15, woodMid, 0, 0.76, 0);
    for (const [lx, lz] of [[-1.02, -0.46], [1.02, -0.46], [-1.02, 0.46], [1.02, 0.46]]) {
      addBox(0.10, 0.72, 0.10, woodDark, lx, 0.36, lz);
    }
  } else if (/(table1|table|desk)/.test(key)) {
    // Study desk / table with 4 legs
    addBox(1.45, 0.08, 0.78, woodMid, 0, 0.78, 0);
    for (const [lx, lz] of [[-0.64, -0.32], [0.64, -0.32], [-0.64, 0.32], [0.64, 0.32]]) {
      addBox(0.08, 0.74, 0.08, woodDark, lx, 0.37, lz);
    }
  } else if (/(couch|bench)/.test(key)) {
    addBox(1.9, 0.36, 0.82, fabricMat, 0, 0.28, 0);
    addBox(1.9, 0.56, 0.22, fabricMat, 0, 0.66, -0.30);
    addBox(0.22, 0.42, 0.82, woodDark, -0.88, 0.45, 0);
    addBox(0.22, 0.42, 0.82, woodDark, 0.88, 0.45, 0);
  } else if (/(chair|armchair|stool)/.test(key)) {
    addBox(0.56, 0.08, 0.54, fabricMat, 0, 0.46, 0);
    addBox(0.56, 0.46, 0.08, woodDark, 0, 0.69, -0.24);
    for (const [lx, lz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
      addBox(0.06, 0.44, 0.06, woodDark, lx, 0.22, lz);
    }
  } else if (/(banker_lamp|desk_lamp|lamp)/.test(key)) {
    const shadeMat = makeMat(0x47805a, { emissive: 0xffcf87, emissiveIntensity: 0.45 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.05, 10), makeMat(0xb89048));
    base.position.y = 0.025;
    base.castShadow = false;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.30, 8), makeMat(0xb89048));
    stem.position.y = 0.18;
    stem.castShadow = false;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.12, 12), shadeMat);
    shade.position.y = 0.34;
    shade.castShadow = false;
    g.add(base, stem, shade);
  } else if (/(open_book|book)/.test(key)) {
    addBox(0.32, 0.06, 0.24, makeMat(0x8e3b38), 0, 0.03, 0);
    addBox(0.28, 0.02, 0.21, makeMat(0xf5ecd9), 0, 0.065, 0);
  } else if (/laptop/.test(key)) {
    addBox(0.36, 0.025, 0.26, makeMat(0x4a505c), 0, 0.012, 0);
    const screen = addBox(0.36, 0.24, 0.02, makeMat(0x3a404a), 0, 0.13, -0.12);
    screen.rotation.x = -0.18;
  } else if (/rug/.test(key)) {
    addBox(2.6, 0.03, 1.8, makeMat(0x9a4842), 0, 0.015, 0, false, true);
  } else if (/(cactus|plant)/.test(key)) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.26, 8), makeMat(0xb86644));
    pot.position.y = 0.13;
    pot.castShadow = true;
    pot.receiveShadow = true;
    const foliage = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), makeMat(0x528a46));
    foliage.position.y = 0.44;
    foliage.castShadow = true;
    foliage.receiveShadow = true;
    g.add(pot, foliage);
  } else {
    addBox(0.9, 0.72, 0.9, woodMid, 0, 0.36, 0);
  }

  g.userData.fallbackLabel = label;
  return { scene: g, ...measureTemplateBounds(g) };
}

function measureTemplateBounds(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) {
    return {
      rawSize: new THREE.Vector3(1, 1, 1),
      rawCenter: new THREE.Vector3(0, 0.5, 0),
      rawMinY: 0
    };
  }
  return {
    rawSize: box.getSize(new THREE.Vector3()),
    rawCenter: box.getCenter(new THREE.Vector3()),
    rawMinY: box.min.y
  };
}

function disposeRoomGroup(group) {
  if (!group) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();

  group.traverse((node) => {
    if (node.isLight && node.shadow && node.shadow.map) {
      node.shadow.map.dispose();
      node.shadow.map = null;
      return;
    }
    if (!node.isMesh) return;
    if (node.userData?.isRoomProcedural && node.geometry && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      node.geometry.dispose();
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      if (!m || disposedMats.has(m)) continue;
      if (node.userData?.isRoomProcedural || m.userData?.isClonedTintMat) {
        disposedMats.add(m);
        if (m.map && m.userData?.ownsTexture) m.map.dispose();
        m.dispose();
      }
    }
  });

  if (group.parent) group.parent.remove(group);
  group.clear();
  townContext.renderer?.renderLists?.dispose?.();
}

function prepareExteriorForLiveVista(buildingTarget) {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (renderer) {
    interiorState.savedExteriorPixelRatio = renderer.getPixelRatio();
    interiorState.savedExteriorShadowEnabled = Boolean(renderer.shadowMap?.enabled);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  // Pause exterior sun shadow map while indoors so strictly ONLY ONE 1024x1024 shadow map is active!
  if (extScene) {
    extScene.visible = true;
    extScene.traverse((obj) => {
      if (obj.isLight && obj.castShadow) {
        obj.userData.__savedCastShadow = true;
        obj.castShadow = false;
        if (obj.shadow && obj.shadow.map) {
          obj.shadow.map.dispose();
          obj.shadow.map = null;
        }
      }
    });
  }

  // Hide ONLY the single exterior building shell we entered so its roof/walls never block the window!
  if (interiorState.hiddenExteriorBuilding) {
    interiorState.hiddenExteriorBuilding.visible = true;
    interiorState.hiddenExteriorBuilding = null;
  }
  if (buildingTarget?.object) {
    buildingTarget.object.visible = false;
    interiorState.hiddenExteriorBuilding = buildingTarget.object;
  }

  renderer?.renderLists?.dispose?.();
}

function restoreExteriorAfterInterior() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;

  if (interiorState.hiddenExteriorBuilding) {
    interiorState.hiddenExteriorBuilding.visible = true;
    interiorState.hiddenExteriorBuilding = null;
  }
  if (extScene) {
    extScene.visible = true;
    extScene.traverse((obj) => {
      if (obj.isLight && obj.userData?.__savedCastShadow) {
        obj.castShadow = true;
        delete obj.userData.__savedCastShadow;
      }
    });
  }
  if (renderer) {
    renderer.autoClear = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.renderLists?.dispose?.();
  }
}

/* =========================================================
   Live Exterior Vista Anchor & Synced First-Person Vista Camera
   ========================================================= */

/**
 * Keeps every interior room 100% GROUNDED at its building's real-world elevation and strictly
 * FLAT & LEVEL (rotation.x = 0, rotation.z = 0 — ZERO artificial sky lift or tilt/roll!).
 * On Two-Story Library Floor 2, the 2.8u mezzanine naturally rises above Floor 1.
 */
function getFloorTopY(floorNum = 1) {
  return floorNum === 2
    ? (typeof interiorState.floorTopY?.[2] === 'number' ? interiorState.floorTopY[2] : LIBRARY_MEZZ_Y)
    : (typeof interiorState.floorTopY?.[1] === 'number' ? interiorState.floorTopY[1] : 0);
}

/**
 * Guarantees the first-person camera Y can NEVER clip below `floorTopY + 0.35` or look underground.
 */
function clampEyeHeightAboveFloor(y, floorNum = interiorState.currentFloor) {
  const floorTop = getFloorTopY(floorNum);
  const minY = floorTop + MIN_EYE_ABOVE_FLOOR;
  const maxY = floorTop + WALL_HEIGHT - 0.30;
  return THREE.MathUtils.clamp(y, minY, maxY);
}

function computeVistaAnchorForRoom(roomId, buildingTarget, halfD) {
  const bc = buildingTarget?.center;
  // Never allow a building foundation below ground (box.min.y < 0) to pull the exterior vista camera underground!
  const safeBaseY = Math.max(
    0.06,
    Number.isFinite(buildingTarget?.entryPos?.y) ? buildingTarget.entryPos.y : 0.06,
    Number.isFinite(buildingTarget?.box?.min?.y) ? buildingTarget.box.min.y : 0.06
  );

  let anchorPos;
  let lookTarget;
  let forwardNudge = 0;

  if (roomId === 'my_house') {
    const hx = bc ? bc.x : 32.5;
    const hz = bc ? bc.z : -18.5;
    const hy = Math.max(11.5, safeBaseY);
    anchorPos = new THREE.Vector3(hx, hy + STAND_EYE_Y, hz);
    lookTarget = new THREE.Vector3(-4.0, 2.0, 10.0);
    forwardNudge = 1.8;
  } else if (roomId === 'cafe') {
    const cx = bc ? bc.x : 8.4;
    const cz = bc ? bc.z : 0.5;
    anchorPos = new THREE.Vector3(cx, safeBaseY + STAND_EYE_Y, cz);
    lookTarget = new THREE.Vector3(-1.5, 0.8, 2.0);
    forwardNudge = 1.6;
  } else {
    // Grounded at Two-Story Library's normal Floor-1 elevation (strictly above plaza ground; 2F rises +2.8u naturally!)
    const lx = bc ? bc.x : 3.5;
    const lz = bc ? bc.z : -7.5;
    anchorPos = new THREE.Vector3(lx, safeBaseY + STAND_EYE_Y, lz);
    lookTarget = new THREE.Vector3(-1.0, 0.8, 6.0);
    forwardNudge = 1.6;
  }

  const dx = lookTarget.x - anchorPos.x;
  const dz = lookTarget.z - anchorPos.z;
  const len = Math.hypot(dx, dz) || 1;
  const yaw = Math.atan2(-(dx / len), -(dz / len));

  if (forwardNudge > 0) {
    anchorPos.x += -Math.sin(yaw) * forwardNudge;
    anchorPos.z += -Math.cos(yaw) * forwardNudge;
  }

  // Pure horizontal Y-rotation ONLY (rotation.x = 0, rotation.z = 0) -> strictly level room & horizon!
  const yawQuat = new THREE.Quaternion().setFromAxisAngle(yAxis, yaw);

  interiorState.vistaAnchor = {
    pos: anchorPos,
    minY: safeBaseY + MIN_EYE_ABOVE_FLOOR,
    yaw,
    yawQuat,
    quat: yawQuat,
    windowHalfD: halfD
  };
}

function syncVistaCameraFromFPP() {
  const ic = interiorState.camera;
  const vc = interiorState.vistaCamera;
  const anc = interiorState.vistaAnchor;
  if (!ic || !vc || !anc) return;

  vc.fov = ic.fov;
  vc.aspect = ic.aspect;
  vc.updateProjectionMatrix();

  const floor1Top = getFloorTopY(1);
  const relX = THREE.MathUtils.clamp(ic.position.x * 0.28, -2.0, 2.0);
  const relY = THREE.MathUtils.clamp(ic.position.y - (floor1Top + STAND_EYE_Y), -0.5, 4.0);
  const relZ = THREE.MathUtils.clamp((ic.position.z + anc.windowHalfD) * 0.06, -0.1, 0.45);

  tmpVec.set(relX, relY, relZ).applyQuaternion(anc.yawQuat);
  vc.position.copy(anc.pos).add(tmpVec);
  if (typeof anc.minY === 'number') {
    vc.position.y = Math.max(anc.minY, vc.position.y);
  }
  vc.quaternion.copy(anc.yawQuat).multiply(ic.quaternion);
  vc.updateMatrixWorld(true);
}

function renderTwoPassInteriorFrame() {
  const renderer = townContext.renderer;
  const extScene = townContext.scene;
  if (!renderer || !interiorState.scene || !interiorState.camera) return;

  syncVistaCameraFromFPP();

  const renderFn = townContext.renderRaw || renderer.render.bind(renderer);
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = false;
  renderer.clear();

  // PASS 1: Render ACTUAL live Sunrail Town island outside the panoramic glass windows (0 extra VRAM!)
  if (extScene && interiorState.vistaCamera) {
    renderFn(extScene, interiorState.vistaCamera);
  }

  // PASS 2: Clear depth buffer and render enclosed first-person room on top
  renderer.clearDepth();
  renderFn(interiorState.scene, interiorState.camera);
  renderer.autoClear = prevAutoClear;
}

/* =========================================================
   Zero-404 Verified Repo Asset Resolver + Repeating Texture Cache
   + Sequential Meshopt GLB/GLTF Loader
   ========================================================= */

const REPO_TREE_CACHE_KEY = 'sunrail_interior_repo_tree_v2';
const REPO_TREE_API_URL = 'https://api.github.com/repos/daisywu80-design/sunrail-town/git/trees/main?recursive=1';

// Guaranteed verified paths inside assets/library_interior/ (always loaded directly, never skipped!)
const KNOWN_LIBRARY_INTERIOR_PATHS = Object.freeze([
  './assets/library_interior/library_floor_tile.png',
  './assets/library_interior/library_wall.png',
  './assets/library_interior/staircase.glb',
  './assets/library_interior/bookshelf.glb',
  './assets/library_interior/table_big.glb',
  './assets/library_interior/table1.glb',
  './assets/library_interior/chair1.glb',
  './assets/library_interior/banker_lamp.glb',
  './assets/library_interior/desk_lamp.glb',
  './assets/library_interior/book.glb',
  './assets/library_interior/open_book.glb',
  './assets/library_interior/laptop.glb'
]);

let verifiedCatalogExact = new Set();   // Set<normalizedDecodedLowerPath>
let verifiedCatalogByFile = new Map();  // Map<lowercaseFilename, Array<exactPath>>
let repoTreeHydrated = false;
let repoTreeFetchedSuccess = false;
let repoTreeHydratePromise = null;

const interiorTextureLoader = new THREE.TextureLoader(interiorLoadingManager);
const interiorTextureCache = new Map(); // encodedUrl -> Promise<THREE.Texture | null>

function registerVerifiedAssetPath(rawPath) {
  const str = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!str) return;
  const norm = str.startsWith('./') ? str : (str.startsWith('/') ? `.${str}` : `./${str}`);
  const lower = safeDecodeURI(norm).toLowerCase();
  verifiedCatalogExact.add(lower);
  const fname = lower.split('/').pop();
  if (!fname) return;
  if (!verifiedCatalogByFile.has(fname)) {
    verifiedCatalogByFile.set(fname, []);
  }
  const arr = verifiedCatalogByFile.get(fname);
  if (!arr.some((p) => safeDecodeURI(p).toLowerCase() === lower)) {
    arr.push(norm);
  }
}

function indexEditorCatalogEntries() {
  const editorCatalog = window.SunrailEditor?.editorState?.catalog;
  if (!Array.isArray(editorCatalog) || editorCatalog.length === 0) return false;
  for (const entry of editorCatalog) {
    if (entry?.path) registerVerifiedAssetPath(entry.path);
  }
  return true;
}

/**
 * Hydrates exact on-disk paths under `assets/` from:
 *  1) `window.SunrailEditor.editorState.catalog` (`./data/asset_catalog.json`)
 *  2) Session-cached GitHub repository tree (`assets/` `.glb`, `.gltf`, `.png`) so newly uploaded
 *     `assets/library_interior/` and any subfolder holding the 48+ `.gltf` files resolve to their
 *     exact path on disk BEFORE GLTFLoader fetches them — guaranteeing ZERO 404s!
 */
function seedKnownLibraryPaths() {
  for (const p of KNOWN_LIBRARY_INTERIOR_PATHS) {
    registerVerifiedAssetPath(p);
  }
}
seedKnownLibraryPaths();

async function ensureRepoAssetIndexReady() {
  seedKnownLibraryPaths();
  indexEditorCatalogEntries();
  if (repoTreeHydrated) return;
  if (repoTreeHydratePromise) return repoTreeHydratePromise;

  repoTreeHydratePromise = (async () => {
    // 1. Check sessionStorage cache first (0ms on repeat visits)
    let paths = null;
    try {
      const cached = window.sessionStorage.getItem(REPO_TREE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) paths = parsed;
      }
    } catch {
      // Ignore storage errors
    }

    // 2. If not cached yet, query GitHub git/trees API once for exact `assets/` folder layout
    if (!paths) {
      try {
        const controller = new AbortController();
        const tid = window.setTimeout(() => controller.abort(), 5500);
        const res = await fetch(REPO_TREE_API_URL, {
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal
        });
        window.clearTimeout(tid);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.tree)) {
            paths = data.tree
              .filter((n) => n.type === 'blob' && /^assets\/.+\.(glb|gltf|png|jpg|jpeg)$/i.test(n.path))
              .map((n) => `./${n.path}`);
            try {
              window.sessionStorage.setItem(REPO_TREE_CACHE_KEY, JSON.stringify(paths));
            } catch {
              // Ignore quota errors
            }
          }
        }
      } catch (err) {
        console.info('[Interior] Repo tree discovery skipped (offline/rate-limit):', err?.message || err);
      }
    }

    if (Array.isArray(paths) && paths.length > 0) {
      for (const p of paths) registerVerifiedAssetPath(p);
      repoTreeFetchedSuccess = true;
      console.info(`[Interior] Indexed ${paths.length} verified asset paths under ./assets/ (zero-404 mode).`);
    }
    repoTreeHydrated = true;
  })();

  return repoTreeHydratePromise;
}

function pickBestPathForRequested(normPath, lowerPath, matches) {
  if (!matches || matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  // Prefer matching subfolder hint (e.g., library_interior for library_interior/laptop.glb vs interior/laptop.glb)
  const parts = lowerPath.split('/');
  const folderHint = parts.length >= 3 ? parts[parts.length - 2] : '';
  if (folderHint) {
    const folderHit = matches.find((m) => safeDecodeURI(m).toLowerCase().includes(`/${folderHint}/`));
    if (folderHit) return folderHit;
  }
  return matches[0];
}

function resolveVerifiedCandidates(rawPath, fallbackPaths = []) {
  indexEditorCatalogEntries();
  const rawList = [rawPath, ...fallbackPaths].filter(Boolean);
  const hasIndex = verifiedCatalogExact.size > 0;

  const verified = [];
  const seen = new Set();
  const pushUnique = (p) => {
    const l = safeDecodeURI(p).toLowerCase();
    if (!seen.has(l)) {
      seen.add(l);
      verified.push(p);
    }
  };

  for (const cand of rawList) {
    const str = String(cand).trim().replace(/\\/g, '/');
    const norm = str.startsWith('./') ? str : (str.startsWith('/') ? `.${str}` : `./${str}`);
    const lower = safeDecodeURI(norm).toLowerCase();

    if (verifiedCatalogExact.has(lower)) {
      pushUnique(norm);
      continue;
    }

    const fname = lower.split('/').pop();
    if (fname && verifiedCatalogByFile.has(fname)) {
      const best = pickBestPathForRequested(norm, lower, verifiedCatalogByFile.get(fname));
      if (best) {
        pushUnique(best);
        continue;
      }
    }

    // Only prune unindexed paths if live GitHub repo tree actually succeeded!
    // If GitHub API was rate-limited/offline, still allow direct attempt so newly added files load cleanly.
    if (!repoTreeFetchedSuccess) {
      pushUnique(norm);
    }
  }

  return verified;
}

let cachedProceduralLibFloorTex = null;
let cachedProceduralLibWallTex = null;

function getProceduralLibraryFloorTexture() {
  if (cachedProceduralLibFloorTex) return cachedProceduralLibFloorTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  // Warm walnut parquet library tile fallback
  ctx.fillStyle = '#7c583b';
  ctx.fillRect(0, 0, 256, 256);
  const plankColors = ['#856041', '#745136', '#8d6646', '#6e4c32'];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      ctx.fillStyle = plankColors[(row * 3 + col) % plankColors.length];
      ctx.fillRect(col * 64 + 2, row * 64 + 2, 60, 60);
      ctx.strokeStyle = 'rgba(42, 26, 15, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(col * 64 + 1, row * 64 + 1, 62, 62);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedProceduralLibFloorTex = tex;
  return tex;
}

function getProceduralLibraryWallTexture() {
  if (cachedProceduralLibWallTex) return cachedProceduralLibWallTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  // Warm espresso wood wainscot & cozy cream-parchment upper library paneling fallback
  ctx.fillStyle = '#c8b396';
  ctx.fillRect(0, 0, 256, 168);
  ctx.fillStyle = '#6b4a33';
  ctx.fillRect(0, 168, 256, 88);
  ctx.fillStyle = '#573a26';
  ctx.fillRect(0, 162, 256, 10);
  for (let x = 16; x < 256; x += 64) {
    ctx.strokeStyle = 'rgba(48, 30, 18, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, 180, 44, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedProceduralLibWallTex = tex;
  return tex;
}

async function loadRepeatingInteriorTexture(rawPath, { repeatX = 1, repeatY = 1, fallbackFactory = null } = {}) {
  try {
    await ensureRepoAssetIndexReady();
    const candidates = resolveVerifiedCandidates(rawPath);
    if (candidates.length > 0) {
      const resolvedPath = candidates[0];
      const url = normalizeAssetUrl(resolvedPath);

      if (!interiorTextureCache.has(url)) {
        const p = new Promise((resolve) => {
          try {
            interiorTextureLoader.load(
              url,
              (tex) => {
                downscaleTextureIfNeeded(tex);
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                tex.anisotropy = 2;
                tex.needsUpdate = true;
                resolve(tex);
              },
              undefined,
              () => resolve(null)
            );
          } catch {
            resolve(null);
          }
        });
        interiorTextureCache.set(url, p);
      }

      const baseTex = await interiorTextureCache.get(url);
      if (baseTex) {
        if (repeatX === 1 && repeatY === 1) return baseTex;
        const cloned = baseTex.clone();
        cloned.wrapS = THREE.RepeatWrapping;
        cloned.wrapT = THREE.RepeatWrapping;
        cloned.repeat.set(repeatX, repeatY);
        cloned.needsUpdate = true;
        return cloned;
      }
    }
  } catch (err) {
    console.warn(`[Interior] Texture fallback triggered for "${rawPath}":`, err?.message || err);
  }

  const fallback = typeof fallbackFactory === 'function' ? fallbackFactory() : null;
  if (fallback && (repeatX !== 1 || repeatY !== 1)) {
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.RepeatWrapping;
    fallback.repeat.set(repeatX, repeatY);
    fallback.needsUpdate = true;
  }
  return fallback;
}

/**
 * Ensures `libFloorTex` and `libWallTex` are loaded with `THREE.RepeatWrapping` (`repeat.set(6, 6)`)
 * and cached on `interiorState` (with clean procedural canvas fallbacks if 404).
 */
async function ensureLibraryTexturesLoaded() {
  if (!interiorState.libFloorTex) {
    interiorState.libFloorTex = await loadRepeatingInteriorTexture('./assets/library_interior/library_floor_tile.png', {
      repeatX: 6,
      repeatY: 6,
      fallbackFactory: getProceduralLibraryFloorTexture
    });
  }
  if (!interiorState.libWallTex) {
    interiorState.libWallTex = await loadRepeatingInteriorTexture('./assets/library_interior/library_wall.png', {
      repeatX: 6,
      repeatY: 6,
      fallbackFactory: getProceduralLibraryWallTexture
    });
  }
  return {
    libFloorTex: interiorState.libFloorTex,
    libWallTex: interiorState.libWallTex
  };
}

async function loadSingleGLB(rawPath, fallbackPaths = []) {
  const primaryUrl = normalizeAssetUrl(rawPath);
  if (modelCache.has(primaryUrl)) return modelCache.get(primaryUrl);

  await ensureRepoAssetIndexReady();

  try {
    await MeshoptDecoder?.ready;
  } catch (err) {
    console.warn('[Interior] MeshoptDecoder.ready warning:', err?.message || err);
  }

  const candidates = resolveVerifiedCandidates(rawPath, fallbackPaths);
  for (const cand of candidates) {
    const candUrl = normalizeAssetUrl(cand);
    if (modelCache.has(candUrl)) {
      const cached = modelCache.get(candUrl);
      modelCache.set(primaryUrl, cached);
      return cached;
    }

    let timeoutId = null;
    try {
      const loadPromise = interiorLoader.loadAsync(candUrl);
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error(`Timeout (${MODEL_LOAD_TIMEOUT_MS}ms)`)), MODEL_LOAD_TIMEOUT_MS);
      });
      const gltf = await Promise.race([loadPromise, timeoutPromise]);
      window.clearTimeout(timeoutId);

      const scene = gltf?.scene || gltf?.scenes?.[0];
      if (!scene) throw new Error('Empty GLB scene');
      fixTemplateMaterials(scene);
      const entry = { scene, ...measureTemplateBounds(scene) };
      modelCache.set(candUrl, entry);
      modelCache.set(primaryUrl, entry);
      return entry;
    } catch (err) {
      if (timeoutId) window.clearTimeout(timeoutId);
      console.warn(`[Interior] Safe fallback for "${candUrl}":`, err?.message || err);
    }
  }

  const fallback = createProceduralFallbackTemplate(rawPath);
  modelCache.set(primaryUrl, fallback);
  return fallback;
}

async function preloadRoomAssets(assetSpecs) {
  const unique = [];
  const seen = new Set();
  for (const spec of assetSpecs) {
    const rawPath = typeof spec === 'string' ? spec : spec.path;
    const fallbackPaths = typeof spec === 'string' ? [] : (spec.fallbackPaths || []);
    const url = normalizeAssetUrl(rawPath);
    if (seen.has(url)) continue;
    seen.add(url);
    unique.push({ rawPath, fallbackPaths });
  }

  for (const item of unique) {
    try {
      await loadSingleGLB(item.rawPath, item.fallbackPaths);
    } catch (err) {
      console.warn(`[Interior] Preload fallback for "${item.rawPath}":`, err?.message || err);
    }
  }
}

/* =========================================================
   Real-World Proportional Placement & Full 4-Wall + Roof Architecture
   ========================================================= */

function applyInstanceTint(instance, tintHex = null, emissiveHex = null, emissiveIntensity = 0) {
  if (tintHex === null && emissiveHex === null) return;
  const tintColor = tintHex !== null ? new THREE.Color(tintHex) : null;
  const emissiveColor = emissiveHex !== null ? new THREE.Color(emissiveHex) : null;

  instance.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const cloneAndTint = (src) => {
      if (!src) return src;
      const m = src.clone();
      m.userData.isClonedTintMat = true;
      if (tintColor && m.color) m.color.multiply(tintColor);
      if (emissiveColor && 'emissive' in m) {
        m.emissive.copy(emissiveColor);
        m.emissiveIntensity = emissiveIntensity;
      }
      m.needsUpdate = true;
      return m;
    };
    if (Array.isArray(child.material)) child.material = child.material.map(cloneAndTint);
    else child.material = cloneAndTint(child.material);
  });
}

function placeFloorTile(parent, rawPath, { x = 0, topY = 0, z = 0, sizeX = 2.0, sizeZ = 2.0, thickness = 0.15, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const sx = entry.rawSize.x > 0.01 ? (sizeX + 0.01) / entry.rawSize.x : 1;
  const sy = entry.rawSize.y > 0.005 ? thickness / entry.rawSize.y : 1;
  const sz = entry.rawSize.z > 0.01 ? (sizeZ + 0.01) / entry.rawSize.z : 1;

  instance.scale.set(sx, sy, sz);
  instance.position.set(
    -entry.rawCenter.x * sx,
    -(entry.rawMinY + entry.rawSize.y) * sy,
    -entry.rawCenter.z * sz
  );

  instance.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = false;
      c.receiveShadow = true;
    }
  });
  const holder = new THREE.Group();
  holder.position.set(x, topY, z);
  holder.add(instance);
  parent.add(holder);
  return holder;
}

function placeWallPanel(parent, rawPath, { x = 0, y = 0, z = 0, rotY = 0, width = 2.0, height = WALL_HEIGHT, tint = null } = {}) {
  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const wideAlongX = entry.rawSize.x >= entry.rawSize.z;
  const rawW = wideAlongX ? entry.rawSize.x : entry.rawSize.z;
  const rawT = wideAlongX ? entry.rawSize.z : entry.rawSize.x;
  const rawH = entry.rawSize.y;

  const sW = rawW > 0.01 ? (width + 0.03) / rawW : 1;
  const sH = rawH > 0.01 ? height / rawH : 1;
  const targetDepth = Math.min(0.28, Math.max(0.18, rawT * sW));
  const sT = rawT > 0.01 ? targetDepth / rawT : sW;

  if (wideAlongX) {
    instance.scale.set(sW, sH, sT);
    instance.position.set(-entry.rawCenter.x * sW, -entry.rawMinY * sH, -entry.rawCenter.z * sT);
  } else {
    const inner = new THREE.Group();
    instance.scale.set(sT, sH, sW);
    instance.position.set(-entry.rawCenter.x * sT, -entry.rawMinY * sH, -entry.rawCenter.z * sW);
    inner.rotation.y = Math.PI / 2;
    inner.add(instance);
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    holder.add(inner);
    parent.add(holder);
    return holder;
  }

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;
  holder.add(instance);
  parent.add(holder);
  return holder;
}

function prettyPropLabel(rawPath) {
  const val = (rawPath && typeof rawPath === 'object' && 'path' in rawPath) ? rawPath.path : rawPath;
  const base = safeDecodeURI(String(val || 'Prop')).split('/').pop().replace(/\.(glb|gltf)$/i, '');
  return base.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()).trim();
}

function placeFurniture(parent, rawPath, {
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  height = 0.85,
  scaleMul = 1.0,
  tint = null,
  emissive = null,
  emissiveIntensity = 0,
  shadowRadius = 0,
  lampGlow = false,
  isCeilingPendant = false,
  editId = null,
  editLabel = null,
  isCustom = false,
  editable = true
} = {}) {
  const itemId = editId || `${interiorState.roomId || 'room'}_f_${interiorState.builtinSeq++}`;
  const override = (!isCustom && editable) ? interiorState.roomCustomData?.furnitureOverrides?.[itemId] : null;

  if (override?.deleted) {
    const dummy = new THREE.Group();
    dummy.visible = false;
    dummy.userData.__deletedItem = true;
    dummy.userData.editItemId = itemId;
    return dummy;
  }

  const finalX = typeof override?.x === 'number' ? override.x : x;
  const finalY = typeof override?.y === 'number' ? override.y : y;
  const finalZ = typeof override?.z === 'number' ? override.z : z;
  const finalRotY = typeof override?.rotY === 'number' ? override.rotY : rotY;
  const userScale = THREE.MathUtils.clamp(
    typeof override?.scale === 'number' ? override.scale : 1.0,
    MIN_FURN_SCALE,
    MAX_FURN_SCALE
  );

  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint, emissive, emissiveIntensity);

  const s = (entry.rawSize.y > 0.01 ? height / entry.rawSize.y : 1) * scaleMul * userScale;
  instance.scale.setScalar(s);
  instance.position.set(-entry.rawCenter.x * s, -entry.rawMinY * s, -entry.rawCenter.z * s);

  const holder = new THREE.Group();
  holder.position.set(finalX, finalY, finalZ);
  holder.rotation.y = finalRotY;
  holder.userData.editItemId = itemId;
  holder.userData.defaultPos = { x, y, z, rotY };
  holder.userData.finalPos = { x: finalX, y: finalY, z: finalZ, rotY: finalRotY };
  holder.add(instance);

  if (lampGlow) {
    const bulbR = isCeilingPendant ? 0.16 : Math.min(0.15, Math.max(0.08, height * 0.14));
    const bulbY = isCeilingPendant ? height * 0.26 : height * 0.74;
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffcf87, transparent: true, opacity: 0.96 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(bulbR, 10, 8), bulbMat);
    bulb.position.set(0, bulbY, 0);
    bulb.castShadow = false;
    bulb.receiveShadow = false;
    bulb.userData.isRoomProcedural = true;

    const innerHaloMat = new THREE.MeshBasicMaterial({ color: 0xffcf87, transparent: true, opacity: 0.36, depthWrite: false });
    const innerHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.95, 10, 8), innerHaloMat);
    innerHalo.position.set(0, bulbY, 0);
    innerHalo.castShadow = false;
    innerHalo.receiveShadow = false;
    innerHalo.userData.isRoomProcedural = true;

    const outerHaloMat = new THREE.MeshBasicMaterial({ color: 0xffbe6b, transparent: true, opacity: 0.16, depthWrite: false });
    const outerHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 3.4, 10, 8), outerHaloMat);
    outerHalo.position.set(0, bulbY, 0);
    outerHalo.castShadow = false;
    outerHalo.receiveShadow = false;
    outerHalo.userData.isRoomProcedural = true;

    holder.add(bulb, innerHalo, outerHalo);
  }

  parent.add(holder);
  if (shadowRadius > 0) addContactShadow(parent, finalX, finalY, finalZ, shadowRadius);
  if (lampGlow) {
    const glowFloorY = finalY >= LIBRARY_MEZZ_Y - 0.1 ? LIBRARY_MEZZ_Y : 0;
    addLampFloorGlow(parent, finalX, glowFloorY, finalZ, height > 1.2 ? 1.55 : 1.15);
  }

  if (editable && !isCeilingPendant) {
    const floor = finalY >= LIBRARY_MEZZ_Y - 0.2 ? 2 : 1;
    const rawStr = String((rawPath && typeof rawPath === 'object' ? rawPath.path : rawPath) || '');
    const labelStr = editLabel || prettyPropLabel(rawPath);
    const isSupportSurface = STACKABLE_SUPPORT_REGEX.test(`${rawStr} ${labelStr}`);
    const canStackOnTable = !NO_STACK_ON_TABLE_REGEX.test(`${rawStr} ${labelStr}`);
    interiorState.editableFurnitureList.push({
      id: itemId,
      label: labelStr,
      path: rawStr,
      isCustom: Boolean(isCustom),
      isRug: false,
      isSupportSurface,
      canStackOnTable,
      floor,
      x: finalX,
      y: finalY,
      z: finalZ,
      rotY: finalRotY,
      scale: isCustom ? THREE.MathUtils.clamp(scaleMul, MIN_FURN_SCALE, MAX_FURN_SCALE) : userScale,
      defaultY: y,
      object: holder
    });
  }
  return holder;
}

function placeRug(parent, rawPath, {
  x = 0,
  y = 0.01,
  z = 0,
  rotY = 0,
  width = 2.6,
  tint = null,
  editId = null,
  editLabel = null,
  isCustom = false,
  editable = true
} = {}) {
  const itemId = editId || `${interiorState.roomId || 'room'}_r_${interiorState.builtinSeq++}`;
  const override = (!isCustom && editable) ? interiorState.roomCustomData?.furnitureOverrides?.[itemId] : null;

  if (override?.deleted) {
    const dummy = new THREE.Group();
    dummy.visible = false;
    dummy.userData.__deletedItem = true;
    dummy.userData.editItemId = itemId;
    return dummy;
  }

  const finalX = typeof override?.x === 'number' ? override.x : x;
  const finalY = typeof override?.y === 'number' ? override.y : y;
  const finalZ = typeof override?.z === 'number' ? override.z : z;
  const finalRotY = typeof override?.rotY === 'number' ? override.rotY : rotY;
  const userScale = THREE.MathUtils.clamp(
    typeof override?.scale === 'number' ? override.scale : 1.0,
    MIN_FURN_SCALE,
    MAX_FURN_SCALE
  );

  const url = normalizeAssetUrl(rawPath);
  const entry = modelCache.get(url) || createProceduralFallbackTemplate(rawPath);
  const instance = entry.scene.clone(true);
  applyInstanceTint(instance, tint);

  const maxHoriz = Math.max(entry.rawSize.x, entry.rawSize.z, 0.05);
  const s = (width * userScale) / maxHoriz;
  const sY = entry.rawSize.y > 0.005 ? Math.min(s, 0.045 / entry.rawSize.y) : s;
  instance.scale.set(s, sY, s);
  instance.position.set(-entry.rawCenter.x * s, -entry.rawMinY * sY, -entry.rawCenter.z * s);

  instance.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = false;
      c.receiveShadow = true;
    }
  });
  const holder = new THREE.Group();
  holder.position.set(finalX, finalY, finalZ);
  holder.rotation.y = finalRotY;
  holder.userData.editItemId = itemId;
  holder.userData.defaultPos = { x, y, z, rotY };
  holder.userData.finalPos = { x: finalX, y: finalY, z: finalZ, rotY: finalRotY };
  holder.add(instance);
  parent.add(holder);

  if (editable) {
    const floor = finalY >= LIBRARY_MEZZ_Y - 0.2 ? 2 : 1;
    const rawStr = String((rawPath && typeof rawPath === 'object' ? rawPath.path : rawPath) || '');
    interiorState.editableFurnitureList.push({
      id: itemId,
      label: editLabel || prettyPropLabel(rawPath),
      path: rawStr,
      isCustom: Boolean(isCustom),
      isRug: true,
      isSupportSurface: false,
      canStackOnTable: false,
      floor,
      x: finalX,
      y: finalY,
      z: finalZ,
      rotY: finalRotY,
      scale: userScale,
      defaultY: y,
      object: holder
    });
  }
  return holder;
}

/**
 * Adds a soft, non-shadow-casting warm amber tabletop light pool directly on a desk/table surface
 * beneath banker_lamp.glb, desk_lamp.glb, or lamp_table.glb for rich cozy depth.
 */
function addLampTableGlow(parent, x, tableTopY, z, radius = 0.62) {
  const { geo, mat } = getLampFloorGlowResources();
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, tableTopY + 0.008, z);
  disc.scale.set(radius * 2, 1, radius * 2);
  disc.castShadow = false;
  disc.receiveShadow = false;
  disc.renderOrder = 4;
  parent.add(disc);
  return disc;
}

/**
 * Auto-snaps tabletop props (banker_lamp.glb, desk_lamp.glb, book.glb, open_book.glb, laptop.glb,
 * cactus_small_A.gltf, pictureframe_standing_A.gltf, lamp_table.gltf) onto the EXACT world-space
 * top bounding box (`Box3.max.y`) of a host table/desk so nothing ever floats or sinks!
 */
function placeOnTableTop(parent, tableHolder, rawPath, {
  offsetX = 0,
  offsetZ = 0,
  rotY = 0,
  height = 0.28,
  scaleMul = 1.0,
  tint = null,
  emissive = null,
  emissiveIntensity = 0,
  lampGlow = false,
  tableGlowRadius = 0.58,
  editLabel = null
} = {}) {
  if (!tableHolder || tableHolder.userData?.__deletedItem) return null;

  tableHolder.updateMatrixWorld(true);
  const tBox = new THREE.Box3().setFromObject(tableHolder);
  const topY = tBox.isEmpty() ? (tableHolder.position.y + 0.8) : tBox.max.y;
  const hostRot = tableHolder.rotation.y || 0;
  const cosR = Math.cos(hostRot);
  const sinR = Math.sin(hostRot);

  const wx = tableHolder.position.x + offsetX * cosR + offsetZ * sinR;
  const wz = tableHolder.position.z - offsetX * sinR + offsetZ * cosR;
  const finalRotY = hostRot + rotY;

  const prop = placeFurniture(parent, rawPath, {
    x: wx,
    y: topY,
    z: wz,
    rotY: finalRotY,
    height,
    scaleMul,
    tint,
    emissive: lampGlow ? (emissive ?? 0xffcf87) : emissive,
    emissiveIntensity: lampGlow ? Math.max(0.55, emissiveIntensity) : emissiveIntensity,
    lampGlow,
    shadowRadius: 0,
    editLabel
  });

  if (lampGlow && prop && !prop.userData?.__deletedItem) {
    prop.traverse((c) => { if (c.isMesh) c.castShadow = false; });
    addLampTableGlow(parent, prop.position.x, topY, prop.position.z, tableGlowRadius);
  }
  return prop;
}

/**
 * Wide Floor-to-Ceiling Panoramic Glass Window Wall (y = 0.25 .. y = 3.25)
 * Sleek dark oak/charcoal architectural mullions + transparent tinted glass (opacity: 0.14)
 * looking directly out onto the ACTUAL live Sunrail Town island!
 */
function buildPanoramicGlassWall(parent, {
  roomWidth = 10.0,
  windowWidth = 8.6,
  yBase = 0,
  wallHeight = WALL_HEIGHT,
  zPos = -5.0,
  frameColor = 0x4b3b30,
  wallColor = 0xf4ead8,
  bays = 4
} = {}) {
  const group = new THREE.Group();
  group.name = 'panoramic-glass-wall';

  const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.88, metalness: 0.05, envMapIntensity: 0.12 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdff4ff,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const addPart = (geo, mat, px, py, pz) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.userData.isRoomProcedural = true;
    group.add(m);
    return m;
  };

  // Narrow solid corner returns
  const sidePillarW = Math.max(0.45, (roomWidth - windowWidth) * 0.5);
  addPart(new THREE.BoxGeometry(sidePillarW, wallHeight, 0.26), pillarMat, -roomWidth * 0.5 + sidePillarW * 0.5, yBase + wallHeight * 0.5, zPos);
  addPart(new THREE.BoxGeometry(sidePillarW, wallHeight, 0.26), pillarMat, roomWidth * 0.5 - sidePillarW * 0.5, yBase + wallHeight * 0.5, zPos);

  const sillH = 1.00;
  const headerH = 0.24;
  const glassH = wallHeight - sillH - headerH; // 2.95u tall panoramic glass!

  addPart(new THREE.BoxGeometry(windowWidth + 0.14, sillH, 0.26), frameMat, 0, yBase + sillH * 0.5, zPos);
  addPart(new THREE.BoxGeometry(windowWidth + 0.24, headerH, 0.28), frameMat, 0, yBase + wallHeight - headerH * 0.5, zPos);

  // Thin upper architectural transom bar
  addPart(new THREE.BoxGeometry(windowWidth, 0.055, 0.12), frameMat, 0, yBase + wallHeight - 0.68, zPos);

  // Sleek vertical mullions
  for (let i = 0; i <= bays; i++) {
    const mx = -windowWidth * 0.5 + (i / bays) * windowWidth;
    const postW = (i === 0 || i === bays) ? 0.14 : 0.08;
    addPart(new THREE.BoxGeometry(postW, glassH + 0.04, 0.18), frameMat, mx, yBase + sillH + glassH * 0.5, zPos);
  }

  // Transparent panoramic glass pane
  const glassPane = addPart(new THREE.PlaneGeometry(windowWidth - 0.08, glassH), glassMat, 0, yBase + sillH + glassH * 0.5, zPos);
  glassPane.renderOrder = 8;

  parent.add(group);
  return group;
}

/**
 * Full 4-Wall Enclosed Room Shell + Solid Ceiling Roof + Recessed Timber Beams +
 * Warm Brass Hanging Pendant Lamps + Architectural Baseboards & Wall Art.
 * ZERO open dollhouse void in any direction!
 */
/**
 * Builds a single editable 2.0W x 3.4H wall segment supporting 3 swappable types:
 *  - 'solid'   : Matte wall.glb with custom finish tint
 *  - 'window'  : Floor-to-ceiling panoramic glass bay (y=0.25..3.2, opacity 0.14) showing live Sunrail Town!
 *  - 'doorway' : Matte wall.glb with carved wooden door, trim frame & brass knob
 */
function buildEditableWallSegment(parent, {
  key,
  floor = 1,
  side = 'back',
  idx = 0,
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  defaultType = 'solid',
  defaultWallTint = 0xfef4e4,
  wallTexture = null,
  frameColor = 0x5c4636,
  trimColor = 0x855a3a,
  baseboardColor = 0xf4ead8
} = {}) {
  const custom = interiorState.roomCustomData?.walls?.[key];
  const segType = custom?.type || defaultType;
  const finishDef = custom?.finish ? WALL_FINISH_PALETTE.find((f) => f.key === custom.finish) : null;
  const resolvedTint = finishDef ? finishDef.tint : defaultWallTint;

  const segGroup = new THREE.Group();
  segGroup.position.set(x, y, z);
  segGroup.rotation.y = rotY;
  segGroup.userData.editWallKey = key;

  if (segType === 'window') {
    const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.12 });
    const activeWainscotTex = finishDef?.isLibraryTex
      ? (interiorState.libWallTex || wallTexture || getProceduralLibraryWallTexture())
      : (finishDef ? null : wallTexture);
    const wainscotMat = activeWainscotTex
      ? new THREE.MeshStandardMaterial({
          map: activeWainscotTex,
          color: 0xffffff,
          roughness: 0.90,
          metalness: 0.0,
          envMapIntensity: 0.12
        })
      : new THREE.MeshStandardMaterial({
          color: resolvedTint,
          roughness: 0.90,
          metalness: 0.0,
          envMapIntensity: 0.12
        });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdff4ff, roughness: 0.08, metalness: 0.05,
      transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide
    });

    const addPart = (geo, mat, px, py, pz, castShad = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.castShadow = castShad;
      m.receiveShadow = castShad;
      m.userData.isRoomProcedural = true;
      segGroup.add(m);
      return m;
    };

    // Raised solid wainscot wall & window sill at y = 1.0 (>= 0.95) so ZERO blue sky/void ever shows below windows!
    const sillH = 1.00;
    const headerH = 0.28;
    const glassH = WALL_HEIGHT - sillH - headerH; // 2.12u tall clear window glass (y = 1.00 .. 3.12)

    // Solid enclosed lower wall below window sill (y = 0 .. 0.92) + protruding wooden sill ledge (y = 0.92 .. 1.02)
    addPart(new THREE.BoxGeometry(2.04, sillH - 0.06, 0.26), wainscotMat, 0, (sillH - 0.06) * 0.5, 0, true);
    addPart(new THREE.BoxGeometry(2.06, 0.09, 0.34), frameMat, 0, sillH - 0.02, 0.03, true);

    // Upper header beam, architectural transom bar & vertical mullions
    addPart(new THREE.BoxGeometry(2.04, headerH, 0.28), frameMat, 0, WALL_HEIGHT - headerH * 0.5, 0, true);
    addPart(new THREE.BoxGeometry(2.0, 0.055, 0.12), frameMat, 0, WALL_HEIGHT - 0.72, 0, true);
    addPart(new THREE.BoxGeometry(0.09, glassH + 0.04, 0.18), frameMat, -0.98, sillH + glassH * 0.5, 0, true);
    addPart(new THREE.BoxGeometry(0.09, glassH + 0.04, 0.18), frameMat, 0.98, sillH + glassH * 0.5, 0, true);

    // Transparent glass never casts shadows so golden sunlight streams freely across the floor!
    const glassPane = addPart(new THREE.PlaneGeometry(1.94, glassH), glassMat, 0, sillH + glassH * 0.5, 0, false);
    glassPane.renderOrder = 8;
  } else {
    // Solid wall or Doorway base panel (uses repeating Library Wood/Wall texture when selected or default!)
    const activeWallTex = finishDef?.isLibraryTex
      ? (interiorState.libWallTex || wallTexture || getProceduralLibraryWallTexture())
      : (finishDef ? null : wallTexture);

    if (activeWallTex) {
      const wGeo = new THREE.BoxGeometry(2.02, WALL_HEIGHT, 0.24);
      // Map UVs so repeat.set(6, 6) tiles 1x horizontally per 2.0u panel and 1x vertically per wall height!
      const uvAttr = wGeo.attributes.uv;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, (idx + uvAttr.getX(i)) / 6, uvAttr.getY(i) / 6);
      }
      uvAttr.needsUpdate = true;

      const wMat = new THREE.MeshStandardMaterial({
        map: activeWallTex,
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.12
      });
      const wPanel = new THREE.Mesh(wGeo, wMat);
      wPanel.position.set(0, WALL_HEIGHT * 0.5, 0);
      wPanel.castShadow = true;
      wPanel.receiveShadow = true;
      wPanel.userData.isRoomProcedural = true;
      segGroup.add(wPanel);
    } else {
      placeWallPanel(segGroup, './assets/interior/wall.glb', {
        x: 0, y: 0, z: 0, rotY: 0, width: 2.0, height: WALL_HEIGHT, tint: resolvedTint
      });
    }

    if (segType === 'doorway') {
      const doorMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
      const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.35, 0.08), doorMat);
      doorLeaf.position.set(0, 1.175, 0.16);
      doorLeaf.userData.isRoomProcedural = true;

      const fMat = new THREE.MeshStandardMaterial({ color: baseboardColor, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
      const topTrim = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.12, 0.12), fMat);
      topTrim.position.set(0, 2.4, 0.16);
      topTrim.userData.isRoomProcedural = true;

      const knobMat = new THREE.MeshStandardMaterial({ color: 0xd9b25f, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.15 });
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), knobMat);
      knob.position.set(-0.46, 1.12, 0.22);
      knob.userData.isRoomProcedural = true;

      segGroup.add(doorLeaf, topTrim, knob);
    }
  }

  // Dedicated invisible 2.0 x 3.4 hitbox on the interior face for crisp wall-segment hover & click editing
  const hitMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.96, WALL_HEIGHT - 0.06),
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  );
  hitMesh.position.set(0, WALL_HEIGHT * 0.5, 0.18);
  hitMesh.userData.isRoomProcedural = true;
  hitMesh.userData.editWallKey = key;
  segGroup.add(hitMesh);

  parent.add(segGroup);
  interiorState.editableWallMeshes.push({
    key,
    floor,
    side,
    idx,
    x,
    y,
    z,
    rotY,
    defaultType,
    mesh: hitMesh,
    group: segGroup
  });
  return segGroup;
}

function buildEnclosedRoomShell(parent, {
  gridCols = 5,
  gridRows = 5,
  floorPath = './assets/shop interior/floor-wood.glb',
  floorTexture = null,
  wallTexture = null,
  floorTint = null,
  wallTint = null,
  ceilingColor = 0xf7eee0,
  panoramicFrameColor = 0x5c4636,
  panoramicPillarColor = 0xf4ead8,
  trimColor = 0x855a3a,
  baseboardColor = 0xf4ead8,
  hasMezzanine = false,
  mezzRows = 3,
  mezzFloorTint = null,
  brassRailing = false,
  includeWoodSlats = false,
  artPalette = ['#5da9d6', '#ffa7c4', '#74c25d']
} = {}) {
  const width = gridCols * 2.0;
  const depth = gridRows * 2.0;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const totalCeilingY = hasMezzanine ? (LIBRARY_MEZZ_Y + WALL_HEIGHT) : WALL_HEIGHT;
  const mezzFrontEdgeZ = -halfD + mezzRows * 2.0;

  interiorState.roomBounds = {
    minX: -halfW + 0.72,
    maxX: halfW - 0.72,
    minZ: -halfD + 0.72,
    maxZ: halfD - 0.72
  };
  interiorState.mezzBounds = {
    minX: -halfW + 0.72,
    maxX: halfW - 0.72,
    minZ: -halfD + 0.72,
    maxZ: mezzFrontEdgeZ - 0.55
  };

  const shell = new THREE.Group();
  shell.name = 'enclosed-room-shell';

  const customData = interiorState.roomCustomData || createEmptyRoomCustomData();

  // Record exact interior floor top surface elevations for camera eye-height clamping
  interiorState.floorTopY = { 1: 0, 2: LIBRARY_MEZZ_Y };

  // Helper to place an individually editable 2.0 x 2.0 floor tile (supports Library Tile PNG in any room!)
  const addEditableFloorTile = (floorNum, c, r, fx, topY, fz, defaultTint) => {
    const key = `f${floorNum}_${c}_${r}`;
    const styleKey = customData.floorTiles?.[key];
    const styleDef = styleKey ? FLOOR_STYLE_PALETTE.find((s) => s.key === styleKey) : null;
    const resolvedTint = styleDef ? styleDef.tint : defaultTint;

    const useLibraryFloorTex = Boolean(styleDef?.isLibraryTex || (!styleDef && floorTexture));
    const activeFloorTex = useLibraryFloorTex
      ? (interiorState.libFloorTex || floorTexture || getProceduralLibraryFloorTexture())
      : null;

    if (activeFloorTex) {
      const tileGeo = new THREE.BoxGeometry(2.01, 0.15, 2.01);
      // Map seamless room-wide UVs so tex.repeat.set(6, 6) tiles cleanly across the full room!
      const uvAttr = tileGeo.attributes.uv;
      for (let i = 0; i < uvAttr.count; i++) {
        const u = (c + uvAttr.getX(i)) / gridCols;
        const v = (r + uvAttr.getY(i)) / gridRows;
        uvAttr.setXY(i, u, v);
      }
      uvAttr.needsUpdate = true;

      const fMat = new THREE.MeshStandardMaterial({
        map: activeFloorTex,
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.12
      });
      const tileMesh = new THREE.Mesh(tileGeo, fMat);
      tileMesh.position.set(fx, topY - 0.075, fz);
      tileMesh.castShadow = false;
      tileMesh.receiveShadow = true;
      tileMesh.userData.isRoomProcedural = true;
      shell.add(tileMesh);
    } else if (floorTexture && styleDef) {
      const tileGeo = new THREE.BoxGeometry(2.01, 0.15, 2.01);
      const uvAttr = tileGeo.attributes.uv;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, (c + uvAttr.getX(i)) / gridCols, (r + uvAttr.getY(i)) / gridRows);
      }
      uvAttr.needsUpdate = true;

      const fMat = new THREE.MeshStandardMaterial({
        map: floorTexture,
        color: styleDef.tint,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.12
      });
      const tileMesh = new THREE.Mesh(tileGeo, fMat);
      tileMesh.position.set(fx, topY - 0.075, fz);
      tileMesh.castShadow = false;
      tileMesh.receiveShadow = true;
      tileMesh.userData.isRoomProcedural = true;
      shell.add(tileMesh);
    } else {
      placeFloorTile(shell, floorPath, {
        x: fx, topY, z: fz, sizeX: 2.0, sizeZ: 2.0, thickness: 0.15, tint: resolvedTint
      });
    }

    const hitMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.96, 1.96),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.rotation.x = -Math.PI / 2;
    hitMesh.position.set(fx, topY + 0.012, fz);
    hitMesh.userData.isRoomProcedural = true;
    hitMesh.userData.editFloorKey = key;
    shell.add(hitMesh);

    interiorState.editableFloorMeshes.push({
      key,
      floor: floorNum,
      c,
      r,
      x: fx,
      y: topY,
      z: fz,
      mesh: hitMesh
    });
  };

  // 1. Exact 2.0 x 2.0 Editable Wood Floor Grid at y = 0
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const fx = -halfW + (c + 0.5) * 2.0;
      const fz = -halfD + (r + 0.5) * 2.0;
      addEditableFloorTile(1, c, r, fx, 0, fz, floorTint);
    }
  }

  // Click-to-glide raycast plane for Ground Floor
  const f1Plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.8, depth - 0.8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  f1Plane.rotation.x = -Math.PI / 2;
  f1Plane.position.set(0, 0.01, 0);
  f1Plane.userData.isRoomProcedural = true;
  shell.add(f1Plane);
  interiorState.walkableFloors.push({ mesh: f1Plane, floor: 1, eyeY: STAND_EYE_Y });

  // 2. All 4 Floor-1 Walls (Individually Editable 2.0W x 3.4H Segments)
  const centerCol = Math.floor(gridCols / 2);

  // Back wall (-Z): inner columns default to Panoramic Window, corners solid
  for (let c = 0; c < gridCols; c++) {
    const wx = -halfW + (c + 0.5) * 2.0;
    const isWindowDefault = c > 0 && c < gridCols - 1;
    buildEditableWallSegment(shell, {
      key: `w1_back_${c}`,
      floor: 1,
      side: 'back',
      idx: c,
      x: wx,
      y: 0,
      z: -halfD,
      rotY: 0,
      defaultType: isWindowDefault ? 'window' : 'solid',
      defaultWallTint: isWindowDefault ? panoramicPillarColor : wallTint,
      wallTexture,
      frameColor: panoramicFrameColor,
      trimColor,
      baseboardColor
    });
  }

  // Front wall (+Z): center column defaults to Doorway, others solid
  for (let c = 0; c < gridCols; c++) {
    const wx = -halfW + (c + 0.5) * 2.0;
    buildEditableWallSegment(shell, {
      key: `w1_front_${c}`,
      floor: 1,
      side: 'front',
      idx: c,
      x: wx,
      y: 0,
      z: halfD,
      rotY: Math.PI,
      defaultType: c === centerCol ? 'doorway' : 'solid',
      defaultWallTint: wallTint,
      wallTexture,
      frameColor: panoramicFrameColor,
      trimColor,
      baseboardColor
    });
  }

  // Left (-X) & Right (+X) walls
  for (let r = 0; r < gridRows; r++) {
    const wz = -halfD + (r + 0.5) * 2.0;
    buildEditableWallSegment(shell, {
      key: `w1_left_${r}`,
      floor: 1,
      side: 'left',
      idx: r,
      x: -halfW,
      y: 0,
      z: wz,
      rotY: Math.PI / 2,
      defaultType: 'solid',
      defaultWallTint: wallTint,
      wallTexture,
      frameColor: panoramicFrameColor,
      trimColor,
      baseboardColor
    });
    buildEditableWallSegment(shell, {
      key: `w1_right_${r}`,
      floor: 1,
      side: 'right',
      idx: r,
      x: halfW,
      y: 0,
      z: wz,
      rotY: -Math.PI / 2,
      defaultType: 'solid',
      defaultWallTint: wallTint,
      wallTexture,
      frameColor: panoramicFrameColor,
      trimColor,
      baseboardColor
    });
  }

  // 3. Optional 2nd-Floor Mezzanine Balcony & Upper Editable Walls (Two-Story Library)
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
  if (hasMezzanine) {
    const mezzY = LIBRARY_MEZZ_Y;
    for (let r = 0; r < mezzRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        if (c === 0 && r === mezzRows - 1) continue; // Stair landing opening on left side
        const fx = -halfW + (c + 0.5) * 2.0;
        const fz = -halfD + (r + 0.5) * 2.0;
        addEditableFloorTile(2, c, r, fx, mezzY, fz, mezzFloorTint || floorTint);
      }
    }

    // Upper Back, Front, Left & Right Editable Wall Segments
    for (let c = 0; c < gridCols; c++) {
      const wx = -halfW + (c + 0.5) * 2.0;
      const isWin = c > 0 && c < gridCols - 1;
      buildEditableWallSegment(shell, {
        key: `w2_back_${c}`,
        floor: 2,
        side: 'back',
        idx: c,
        x: wx,
        y: mezzY,
        z: -halfD,
        rotY: 0,
        defaultType: isWin ? 'window' : 'solid',
        defaultWallTint: isWin ? panoramicPillarColor : wallTint,
        wallTexture,
        frameColor: panoramicFrameColor,
        trimColor,
        baseboardColor
      });
      buildEditableWallSegment(shell, {
        key: `w2_front_${c}`,
        floor: 2,
        side: 'front',
        idx: c,
        x: wx,
        y: mezzY,
        z: halfD,
        rotY: Math.PI,
        defaultType: 'solid',
        defaultWallTint: wallTint,
        wallTexture,
        frameColor: panoramicFrameColor,
        trimColor,
        baseboardColor
      });
    }
    for (let r = 0; r < gridRows; r++) {
      const wz = -halfD + (r + 0.5) * 2.0;
      buildEditableWallSegment(shell, {
        key: `w2_left_${r}`,
        floor: 2,
        side: 'left',
        idx: r,
        x: -halfW,
        y: mezzY,
        z: wz,
        rotY: Math.PI / 2,
        defaultType: 'solid',
        defaultWallTint: wallTint,
        wallTexture,
        frameColor: panoramicFrameColor,
        trimColor,
        baseboardColor
      });
      buildEditableWallSegment(shell, {
        key: `w2_right_${r}`,
        floor: 2,
        side: 'right',
        idx: r,
        x: halfW,
        y: mezzY,
        z: wz,
        rotY: -Math.PI / 2,
        defaultType: 'solid',
        defaultWallTint: wallTint,
        wallTexture,
        frameColor: panoramicFrameColor,
        trimColor,
        baseboardColor
      });
    }

    // Mezzanine Wooden & Brass Balcony Railing spanning from stair opening to right wall
    const railSpan = width - 2.4;
    const railCenterX = 1.15;
    const railZ = mezzFrontEdgeZ - 0.08;
    const brassMat = new THREE.MeshStandardMaterial({
      color: brassRailing ? 0xe5b85c : trimColor,
      roughness: 0.45,
      metalness: 0.2,
      envMapIntensity: 0.15
    });

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.1, 0.14), trimMat);
    topRail.position.set(railCenterX, mezzY + 0.92, railZ);
    topRail.userData.isRoomProcedural = true;

    const midRail = new THREE.Mesh(new THREE.BoxGeometry(railSpan, 0.06, 0.08), brassMat);
    midRail.position.set(railCenterX, mezzY + 0.48, railZ);
    midRail.userData.isRoomProcedural = true;
    shell.add(topRail, midRail);

    for (let p = 0; p <= 10; p++) {
      const px = railCenterX - railSpan * 0.5 + (p / 10) * railSpan;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), p % 2 === 0 ? trimMat : brassMat);
      post.position.set(px, mezzY + 0.46, railZ);
      post.userData.isRoomProcedural = true;
      shell.add(post);
    }

    const f2Plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.8, mezzRows * 2.0 - 0.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    f2Plane.rotation.x = -Math.PI / 2;
    f2Plane.position.set(0, mezzY + 0.01, -halfD + mezzRows);
    f2Plane.userData.isRoomProcedural = true;
    shell.add(f2Plane);
    interiorState.walkableFloors.push({ mesh: f2Plane, floor: 2, eyeY: mezzY + STAND_EYE_Y });
  }

  // 4. EDITABLE ENCLOSED ROOF / CEILING GROUP (swappable style + visibility toggle)
  const ceilStyleDef = customData.ceilingStyle
    ? CEILING_STYLE_PALETTE.find((s) => s.key === customData.ceilingStyle)
    : null;
  const resolvedCeilColor = ceilStyleDef ? ceilStyleDef.ceilingColor : ceilingColor;
  const resolvedBeamColor = ceilStyleDef ? ceilStyleDef.beamColor : trimColor;
  const showBeams = ceilStyleDef ? ceilStyleDef.showBeams : true;

  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'editable-ceiling-group';
  ceilingGroup.visible = customData.ceilingVisible !== false;

  const ceilMat = new THREE.MeshStandardMaterial({
    color: resolvedCeilColor,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.12,
    side: THREE.DoubleSide
  });
  const beamMat = new THREE.MeshStandardMaterial({
    color: resolvedBeamColor,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.12
  });

  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.45, 0.22, depth + 0.45), ceilMat);
  roofSlab.position.set(0, totalCeilingY + 0.08, 0);
  roofSlab.castShadow = true;
  roofSlab.receiveShadow = true;
  roofSlab.userData.isRoomProcedural = true;
  ceilingGroup.add(roofSlab);

  if (showBeams) {
    const beamCount = gridRows - 1;
    for (let b = 1; b <= beamCount; b++) {
      const bz = -halfD + b * 2.0;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width - 0.1, 0.18, 0.22), beamMat);
      beam.position.set(0, totalCeilingY - 0.1, bz);
      beam.userData.isRoomProcedural = true;
      ceilingGroup.add(beam);
    }
  }

  const crownGeoEW = new THREE.BoxGeometry(width, 0.14, 0.14);
  const crownGeoNS = new THREE.BoxGeometry(0.14, 0.14, depth);
  [
    [crownGeoEW, 0, totalCeilingY - 0.07, -halfD + 0.12],
    [crownGeoEW, 0, totalCeilingY - 0.07, halfD - 0.12],
    [crownGeoNS, -halfW + 0.12, totalCeilingY - 0.07, 0],
    [crownGeoNS, halfW - 0.12, totalCeilingY - 0.07, 0]
  ].forEach(([geo, px, py, pz]) => {
    const m = new THREE.Mesh(geo, beamMat);
    m.position.set(px, py, pz);
    m.userData.isRoomProcedural = true;
    ceilingGroup.add(m);
  });

  const addWarmPendant = (px, py, pz, scale = 1.0) => {
    const pGroup = new THREE.Group();
    pGroup.position.set(px, py, pz);
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xf5dfb2, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.12,
      emissive: 0xffcf87, emissiveIntensity: 0.5
    });
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48 * scale, 6), cordMat);
    cord.position.y = -0.24 * scale;
    cord.userData.isRoomProcedural = true;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * scale, 0.34 * scale, 0.24 * scale, 12), shadeMat);
    shade.position.y = -0.52 * scale;
    shade.userData.isRoomProcedural = true;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11 * scale, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffcf87 }));
    bulb.position.y = -0.60 * scale;
    bulb.userData.isRoomProcedural = true;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.34 * scale, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffcf87, transparent: true, opacity: 0.22, depthWrite: false })
    );
    halo.position.y = -0.60 * scale;
    halo.userData.isRoomProcedural = true;
    pGroup.add(cord, shade, bulb, halo);
    ceilingGroup.add(pGroup);

    // Subtle warm golden glow pool cast onto the floor directly beneath each hanging pendant
    const glowY = (hasMezzanine && pz < -0.3) ? LIBRARY_MEZZ_Y : 0;
    addLampFloorGlow(shell, px, glowY, pz, 1.85 * scale);
  };

  const pendantPositions = hasMezzanine
    ? [[-3.4, -3.2, 1.15], [3.4, -3.2, 1.15], [-2.4, 2.2, 1.25], [2.8, 2.2, 1.25]]
    : [[-2.0, -0.6, 1.0], [2.0, 1.0, 1.0]];
  for (const [px, pz, sc] of pendantPositions) {
    addWarmPendant(px, totalCeilingY, pz, sc);
  }

  shell.add(ceilingGroup);
  interiorState.ceilingGroup = ceilingGroup;

  // 5. Baseboards + Optional Modern Wood Slats + Framed Art (skipping any wall segment converted to window/doorway)
  const baseMat = new THREE.MeshStandardMaterial({ color: baseboardColor, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.12 });
  const addBox = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.userData.isRoomProcedural = true;
    shell.add(m);
  };
  const wallTypeOf = (key, defType) => customData.walls?.[key]?.type || defType;

  // Add subtle baseboards per solid left/right segment
  for (let r = 0; r < gridRows; r++) {
    const wz = -halfD + (r + 0.5) * 2.0;
    if (wallTypeOf(`w1_left_${r}`, 'solid') === 'solid') {
      addBox(0.08, 0.22, 1.98, baseMat, -halfW + 0.15, 0.11, wz);
    }
    if (wallTypeOf(`w1_right_${r}`, 'solid') === 'solid') {
      addBox(0.08, 0.22, 1.98, baseMat, halfW - 0.15, 0.11, wz);
    }
  }

  if (includeWoodSlats && wallTypeOf('w1_left_2', 'solid') === 'solid' && wallTypeOf('w1_left_3', 'solid') === 'solid') {
    const slatMat = new THREE.MeshStandardMaterial({ color: 0xc99663, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.12 });
    const slatBack = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.12 });
    addBox(0.04, 2.85, 3.3, slatBack, -halfW + 0.15, 1.62, 0.9);
    for (let i = 0; i < 14; i++) {
      addBox(0.07, 2.82, 0.11, slatMat, -halfW + 0.18, 1.62, -0.6 + i * 0.23);
    }
  }

  const addFramedArt = (x, y, z, rotY, w, h, colors) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 96;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, colors[0]);
    g.addColorStop(0.65, colors[1]);
    g.addColorStop(1, colors[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = 'rgba(255,252,240,0.85)';
    ctx.beginPath();
    ctx.arc(92, 28, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(42,64,54,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, 96);
    ctx.quadraticCurveTo(44, 52, 92, 74);
    ctx.lineTo(128, 60);
    ctx.lineTo(128, 96);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const artMat = new THREE.MeshBasicMaterial({ map: tex });
    artMat.userData.ownsTexture = true;

    const frameG = new THREE.Group();
    frameG.position.set(x, y, z);
    frameG.rotation.y = rotY;

    const outer = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.06), trimMat);
    outer.userData.isRoomProcedural = true;
    const canvasPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), artMat);
    canvasPlane.position.z = 0.036;
    canvasPlane.userData.isRoomProcedural = true;
    frameG.add(outer, canvasPlane);
    shell.add(frameG);
  };

  if (wallTypeOf('w1_left_1', 'solid') === 'solid') {
    addFramedArt(-halfW + 0.19, 1.9, -2.3, Math.PI / 2, 1.35, 0.95, artPalette);
  }
  if (wallTypeOf(`w1_right_${Math.min(gridRows - 1, 3)}`, 'solid') === 'solid') {
    addFramedArt(halfW - 0.19, 1.9, 3.2, -Math.PI / 2, 1.2, 0.88, [artPalette[1], artPalette[0], artPalette[2]]);
  }

  // 6. SOLID EXTERIOR GROUND & GARDEN TERRACE OUTSIDE ALL WINDOWS
  //    Guarantees warm town stone terrace & lush greenery below the horizon (ZERO empty blue void!)
  const gardenGroup = new THREE.Group();
  gardenGroup.name = 'exterior-window-garden-terrace';

  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0x7cb857, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.10
  });
  const patioMat = new THREE.MeshStandardMaterial({
    color: 0xdccab0, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.10
  });
  const hedgeMat = new THREE.MeshStandardMaterial({
    color: 0x568c42, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.10
  });
  const blossomMat = new THREE.MeshStandardMaterial({
    color: 0xf4a8c0, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.10
  });

  // Wide solid matte grass meadow outside all 4 walls (sits just beneath interior floor at y = -0.14)
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(width + 80, depth + 80), lawnMat);
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(0, -0.14, 0);
  meadow.castShadow = false;
  meadow.receiveShadow = false;
  meadow.userData.isRoomProcedural = true;
  gardenGroup.add(meadow);

  // Warm stone garden terrace apron right outside the back (-Z) windows
  const backPatio = new THREE.Mesh(new THREE.BoxGeometry(width + 8, 0.12, 4.6), patioMat);
  backPatio.position.set(0, -0.09, -halfD - 2.35);
  backPatio.castShadow = false;
  backPatio.receiveShadow = false;
  backPatio.userData.isRoomProcedural = true;
  gardenGroup.add(backPatio);

  // Low manicured garden hedges & cherry-blossom shrubs outside the terrace so window views feel lush & grounded
  const hedgeSegs = [
    [-halfW * 0.65, -halfD - 4.7, 3.8, 0.85, 0.85],
    [0,             -halfD - 4.7, 4.2, 0.78, 0.85],
    [halfW * 0.65,  -halfD - 4.7, 3.8, 0.85, 0.85],
    [-halfW - 2.2,  -halfD * 0.4, 0.9, 0.95, 5.2],
    [halfW + 2.2,   -halfD * 0.4, 0.9, 0.95, 5.2]
  ];
  for (const [hx, hz, hw, hh, hd] of hedgeSegs) {
    const hMesh = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), hedgeMat);
    hMesh.position.set(hx, -0.08 + hh * 0.5, hz);
    hMesh.castShadow = false;
    hMesh.receiveShadow = false;
    hMesh.userData.isRoomProcedural = true;
    gardenGroup.add(hMesh);
  }

  // Framing sakura & leafy shrubs just beyond the terrace edge
  const gardenTrees = [
    [-halfW - 1.2, -halfD - 5.4, 1.35, true],
    [halfW + 1.2,  -halfD - 5.2, 1.40, true],
    [-halfW * 0.45, -halfD - 7.8, 1.55, false],
    [halfW * 0.5,   -halfD - 8.2, 1.60, true]
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4a30, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.1 });
  for (const [tx, tz, r, isSakura] of gardenTrees) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.9, 6), trunkMat);
    trunk.position.set(tx, 0.85, tz);
    trunk.castShadow = false;
    trunk.receiveShadow = false;
    trunk.userData.isRoomProcedural = true;

    const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), isSakura ? blossomMat : hedgeMat);
    canopy.position.set(tx, 2.35, tz);
    canopy.castShadow = false;
    canopy.receiveShadow = false;
    canopy.userData.isRoomProcedural = true;
    gardenGroup.add(trunk, canopy);
  }

  shell.add(gardenGroup);

  parent.add(shell);
  return { shell, width, depth, halfW, halfD };
}

function registerInteriorSpot(spec) {
  if (!spec?.object || spec.object.userData?.__deletedItem) return;

  spec.object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(spec.object);
  const center = box.isEmpty() ? new THREE.Vector3(spec.x || 0, spec.y || 0, spec.z || 0) : box.getCenter(new THREE.Vector3());
  const size = box.isEmpty() ? new THREE.Vector3(1.2, 1.0, 1.2) : box.getSize(new THREE.Vector3());

  // Automatically shift walkPts, seatEyePos & seatYaw if the user moved/rotated this furniture in Edit Mode!
  const defPos = spec.object.userData?.defaultPos;
  const finPos = spec.object.userData?.finalPos;
  let walkPts = spec.walkPts;
  let seatEyePos = spec.seatEyePos;
  let seatYaw = spec.seatYaw;
  let floor = spec.floor || 1;

  if (defPos && finPos) {
    const dx = finPos.x - defPos.x;
    const dy = finPos.y - defPos.y;
    const dz = finPos.z - defPos.z;
    const dRot = finPos.rotY - defPos.rotY;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) + Math.abs(dRot) > 0.001) {
      floor = finPos.y >= LIBRARY_MEZZ_Y - 0.2 ? 2 : 1;
      if (Array.isArray(spec.walkPts)) {
        walkPts = spec.walkPts.map((pt) => ({
          x: pt.x + dx,
          y: pt.y + dy,
          z: pt.z + dz
        }));
      }
      if (spec.seatEyePos) {
        seatEyePos = new THREE.Vector3(spec.seatEyePos.x + dx, spec.seatEyePos.y + dy, spec.seatEyePos.z + dz);
      }
      if (typeof spec.seatYaw === 'number') {
        seatYaw = spec.seatYaw + dRot;
      }
    }
  }

  interiorState.interactables.push({
    ...spec,
    floor,
    walkPts,
    seatEyePos,
    seatYaw,
    box,
    center,
    size
  });
}

/* =========================================================
   Crash-Safe Circular Iris-Wipe Overlay (#141824)
   ========================================================= */

function ensureIrisOverlay() {
  let el = document.getElementById('ac-iris-wipe');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ac-iris-wipe';
    el.className = 'ac-iris-wipe';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  el.style.position = 'fixed';
  el.style.inset = '0';
  el.style.zIndex = '9999';
  el.style.background = '#141824';
  el.style.pointerEvents = 'none';
  el.style.transition = 'clip-path 360ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease';
  if (!interiorState.transitioning) {
    el.style.display = 'none';
    el.style.opacity = '0';
    el.style.clipPath = 'circle(0% at 50% 50%)';
  }
  interiorState.ui.iris = el;
  return el;
}

function playIrisClose() {
  const el = ensureIrisOverlay();
  el.style.display = 'block';
  el.style.pointerEvents = 'auto';
  el.style.opacity = '1';
  el.style.clipPath = 'circle(0% at 50% 50%)';
  void el.offsetWidth;
  el.style.clipPath = 'circle(150% at 50% 50%)';
  return new Promise((resolve) => window.setTimeout(resolve, 380));
}

function playIrisOpen() {
  const el = ensureIrisOverlay();
  el.style.display = 'block';
  el.style.pointerEvents = 'none';
  el.style.clipPath = 'circle(0% at 50% 50%)';
  el.style.opacity = '0';
  return new Promise((resolve) => {
    window.setTimeout(() => {
      el.style.display = 'none';
      resolve();
    }, 380);
  });
}

/* =========================================================
   Dedicated First-Person Interior Scene & Bright Warm Lighting
   ========================================================= */

function ensureInteriorRendererScene() {
  if (interiorState.scene && interiorState.camera) return;

  const scene = new THREE.Scene();
  scene.background = null; // Lets Pass 1 live Sunrail Town shine through the panoramic glass!

  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(46, aspect, 0.08, 60);
  camera.rotation.order = 'YXZ';

  const vistaCamera = new THREE.PerspectiveCamera(46, aspect, 1.8, 420);

  window.addEventListener('resize', () => {
    if (!interiorState.camera) return;
    const nextAspect = window.innerWidth / window.innerHeight;
    interiorState.camera.aspect = nextAspect;
    interiorState.camera.updateProjectionMatrix();
    if (interiorState.vistaCamera) {
      interiorState.vistaCamera.aspect = nextAspect;
      interiorState.vistaCamera.updateProjectionMatrix();
    }
    if (interiorState.active && townContext.renderer) {
      townContext.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      townContext.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  });

  interiorState.scene = scene;
  interiorState.camera = camera;
  interiorState.vistaCamera = vistaCamera;
}

function addBrightCozyRoomLights(parent, {
  hemiSky = 0xfff5e4,
  hemiGround = 0x7a5642,
  hemiIntensity = 0.85,
  sunColor = 0xffe0ad,
  sunIntensity = 1.65,
  windowBounceColor = 0xffdba4,
  windowBounceIntensity = 0.30
} = {}) {
  // Warm sky-to-earth terracotta bounce so shaded areas stay warm amber, never cold grey
  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  hemi.castShadow = false;

  // ONLY ONE primary shadow-casting golden-hour sun (compact 1024x1024 PCFSoft shadow map)
  // Angled outside the back panoramic glass window so golden shafts of light stream across the floor!
  const goldenSun = new THREE.DirectionalLight(sunColor, sunIntensity);
  goldenSun.position.set(7.5, 6.4, -13.5);
  goldenSun.castShadow = true;
  goldenSun.shadow.mapSize.width = 1024;
  goldenSun.shadow.mapSize.height = 1024;
  goldenSun.shadow.camera.near = 2;
  goldenSun.shadow.camera.far = 36;
  goldenSun.shadow.camera.left = -15;
  goldenSun.shadow.camera.right = 15;
  goldenSun.shadow.camera.top = 15;
  goldenSun.shadow.camera.bottom = -15;
  goldenSun.shadow.bias = -0.0005;
  goldenSun.shadow.normalBias = 0.02;

  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(0, 0.4, 0.5);
  goldenSun.target = sunTarget;

  // Soft non-shadow interior ambient bounce (keeps VRAM ultra-light)
  const roomBounce = new THREE.DirectionalLight(windowBounceColor, windowBounceIntensity);
  roomBounce.position.set(-5.0, 4.5, 8.0);
  roomBounce.castShadow = false;

  parent.add(hemi, goldenSun, sunTarget, roomBounce);
}

/**
 * Lightweight cozy coffee mug + pastry saucer accent (zero extra GLB fetches) placed neatly
 * on the side of Cafe Window Booth tables so the panoramic window center stays 100% open.
 */
function addCoffeePastryAccent(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  const cupMat = new THREE.MeshStandardMaterial({ color: 0xfbf5ea, roughness: 0.45, metalness: 0.05 });
  const coffeeMat = new THREE.MeshStandardMaterial({ color: 0x4d2c19, roughness: 0.25, metalness: 0.05 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf4e4cc, roughness: 0.5, metalness: 0.05 });
  const pastryMat = new THREE.MeshStandardMaterial({ color: 0xd98a42, roughness: 0.72, metalness: 0.05 });

  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.018, 12), cupMat);
  saucer.position.set(-0.08, 0.01, 0.02);
  saucer.userData.isRoomProcedural = true;

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.09, 10), cupMat);
  cup.position.set(-0.08, 0.06, 0.02);
  cup.userData.isRoomProcedural = true;

  const brew = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.012, 10), coffeeMat);
  brew.position.set(-0.08, 0.102, 0.02);
  brew.userData.isRoomProcedural = true;

  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.018, 12), plateMat);
  plate.position.set(0.12, 0.01, -0.02);
  plate.userData.isRoomProcedural = true;

  const croissant = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.024, 7, 10, Math.PI * 1.15), pastryMat);
  croissant.rotation.x = Math.PI / 2;
  croissant.position.set(0.12, 0.038, -0.02);
  croissant.userData.isRoomProcedural = true;

  g.add(saucer, cup, brew, plate, croissant);
  parent.add(g);
  return g;
}

/* =========================================================
   Room 1: Fully Furnished My House (10 x 10 Enclosed FPP Room)
   Styles: Modern (Default) | Warm Cottage | Grand Bazaar
   ========================================================= */

const MY_HOUSE_THEME_PALETTES = Object.freeze({
  modern: {
    label: 'Modern',
    floorTint: 0xe6c89f,
    wallTint: 0x8d98a6,
    ceilingColor: 0xf4efe8,
    frameColor: 0x3b424c,
    pillarColor: 0xe8e2d8,
    trimColor: 0xa6794d,
    baseboardColor: 0xf4eee4,
    bedTint: 0xe8edf4,
    rugRoundTint: 0x6b7788,
    rugRectTint: 0x5c6675,
    hemiSky: 0xfff6e8,
    sunColor: 0xffe8c8,
    includeWoodSlats: true,
    showBear: false,
    artPalette: ['#62b8e8', '#f7d59c', '#589c78']
  },
  cottage: {
    label: 'Warm Cottage',
    floorTint: 0xf0d2a0,
    wallTint: 0xfef5e4,
    ceilingColor: 0xfcf2e1,
    frameColor: 0x7c5436,
    pillarColor: 0xfbf0db,
    trimColor: 0x9c6840,
    baseboardColor: 0xfaf0de,
    bedTint: 0xf8d0b8,
    rugRoundTint: 0xf0d4a8,
    rugRectTint: 0xe3be92,
    hemiSky: 0xfff2d6,
    sunColor: 0xffdfa8,
    includeWoodSlats: false,
    showBear: true,
    artPalette: ['#ffa6c2', '#ffe8b8', '#7ac766']
  },
  bazaar: {
    label: 'Grand Bazaar',
    floorTint: 0xdfb17d,
    wallTint: 0xf7e1be,
    ceilingColor: 0xf5e0c2,
    frameColor: 0x6e4326,
    pillarColor: 0xf3d7ae,
    trimColor: 0x854e2c,
    baseboardColor: 0xf0d4a8,
    bedTint: 0xf0a67a,
    rugRoundTint: 0xe27a58,
    rugRectTint: 0xefb45c,
    hemiSky: 0xffebd0,
    sunColor: 0xffd291,
    includeWoodSlats: false,
    showBear: true,
    artPalette: ['#e87d56', '#ffd27a', '#4ea89b']
  }
});

async function buildMyHouseRoom(parent) {
  const styleKey = HOUSE_STYLES.includes(interiorState.houseStyle) ? interiorState.houseStyle : 'modern';
  const theme = MY_HOUSE_THEME_PALETTES[styleKey];

  addBrightCozyRoomLights(parent, {
    hemiSky: 0xfff5e4,
    hemiGround: 0x7a5642,
    hemiIntensity: 0.85,
    sunColor: 0xffe0ad,
    sunIntensity: 1.65
  });

  const assetsToLoad = [
    { path: './assets/shop interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floor-wood.glb', './assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    // Panoramic Window Study Nook
    './assets/interior/desk.glb',
    './assets/interior/chairDesk.glb',
    './assets/interior/laptop.glb',
    './assets/interior/books.glb',
    './assets/interior/lampSquareTable.glb',
    { path: './assets/interior/plantSmall1.glb', fallbackPaths: ['./assets/interior/pottedPlant.glb'] },
    // Cozy Bedroom Corner
    './assets/interior/bedDouble.glb',
    './assets/interior/pillow.glb',
    './assets/interior/pillowLong.glb',
    './assets/interior/sideTableDrawers.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/rugRounded.glb',
    './assets/interior/bookcaseOpenLow.glb',
    // Modern Living & Kitchenette Corner
    './assets/interior/loungeChair.glb',
    './assets/interior/rugRectangle.glb',
    './assets/interior/televisionModern.glb',
    './assets/interior/speaker.glb',
    './assets/interior/kitchenFridge.glb',
    './assets/interior/kitchenSink.glb',
    './assets/interior/kitchenStove.glb',
    './assets/interior/kitchenCabinet.glb',
    './assets/interior/kitchenMicrowave.glb',
    './assets/interior/toaster.glb',
    { path: './assets/interior/table.glb', fallbackPaths: ['./assets/interior/tableCross.glb'] },
    { path: './assets/interior/chair.glb', fallbackPaths: ['./assets/interior/chairCushion.glb'] },
    './assets/interior/coatRackStanding.glb',
    './assets/interior/pottedPlant.glb',
    { path: './assets/furniture/cactus_small_A.gltf', fallbackPaths: ['./assets/interior/plantSmall1.glb'] },
    { path: './assets/interior/rugDoormat.glb', fallbackPaths: ['./assets/interior/rugRectangle.glb'] }
  ];

  if (theme.showBear) assetsToLoad.push('./assets/interior/bear.glb');
  if (styleKey === 'bazaar') {
    assetsToLoad.push({
      path: './assets/dungeon pack/chest.glb',
      fallbackPaths: ['./assets/interior/chest.glb', './assets/interior/sideTableDrawers.glb']
    });
  }

  await preloadRoomAssets(assetsToLoad);

  buildEnclosedRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/shop interior/floor-wood.glb',
    floorTint: theme.floorTint,
    wallTint: theme.wallTint,
    ceilingColor: theme.ceilingColor,
    panoramicFrameColor: theme.frameColor,
    panoramicPillarColor: theme.pillarColor,
    trimColor: theme.trimColor,
    baseboardColor: theme.baseboardColor,
    includeWoodSlats: theme.includeWoodSlats,
    artPalette: theme.artPalette
  });

  // -------------------------------------------------------
  // A. Panoramic Window Study Nook (Back-Center, facing -Z glass — center 100% unobstructed!)
  // -------------------------------------------------------
  const deskCenterX = 0.0;
  const studyDesk = placeFurniture(parent, './assets/interior/desk.glb', {
    x: deskCenterX, y: 0, z: -4.08, rotY: 0, height: 0.84, scaleMul: 1.12, shadowRadius: 1.05
  });
  const studyChair = placeFurniture(parent, './assets/interior/chairDesk.glb', {
    x: deskCenterX, y: 0, z: -3.12, rotY: Math.PI, height: 0.9, shadowRadius: 0.5
  });
  // Auto-snapped onto exact studyDesk top: laptop left (-0.55), books & lamp right (+0.55) -> wide open center glass!
  placeOnTableTop(parent, studyDesk, './assets/interior/laptop.glb',          { offsetX: -0.55, offsetZ: 0.03, rotY: 0.38, height: 0.23 });
  placeOnTableTop(parent, studyDesk, './assets/interior/books.glb',           { offsetX:  0.55, offsetZ: 0.04, rotY: -0.22, height: 0.24 });
  placeOnTableTop(parent, studyDesk, './assets/interior/lampSquareTable.glb', { offsetX:  0.86, offsetZ: -0.07, height: 0.40, lampGlow: true, tableGlowRadius: 0.55 });
  placeOnTableTop(parent, studyDesk, './assets/furniture/cactus_small_A.gltf', { offsetX: -0.92, offsetZ: -0.08, height: 0.32, editLabel: 'Desk Cactus' });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', {
    x: 1.38, y: 0, z: -4.22, height: 0.85, shadowRadius: 0.34
  });

  // -------------------------------------------------------
  // B. Cozy Bedroom Corner (Left Wall: x = -3.6, z = 0.85)
  // -------------------------------------------------------
  placeRug(parent, './assets/interior/rugRounded.glb', {
    x: -3.1, y: 0.01, z: 0.85, width: 3.4, tint: theme.rugRoundTint
  });
  const doubleBed = placeFurniture(parent, './assets/interior/bedDouble.glb', {
    x: -3.55, y: 0, z: 0.85, rotY: Math.PI / 2, height: 0.82, tint: theme.bedTint, shadowRadius: 1.38
  });
  placeFurniture(parent, './assets/interior/pillow.glb', {
    x: -4.22, y: 0.54, z: 0.48, rotY: Math.PI / 2, height: 0.16
  });
  placeFurniture(parent, './assets/interior/pillowLong.glb', {
    x: -4.22, y: 0.54, z: 1.2, rotY: Math.PI / 2, height: 0.18
  });
  placeFurniture(parent, './assets/interior/sideTableDrawers.glb', {
    x: -4.3, y: 0, z: -0.78, rotY: Math.PI / 2, height: 0.64, shadowRadius: 0.52
  });
  placeFurniture(parent, './assets/interior/lampRoundTable.glb', {
    x: -4.3, y: 0.63, z: -0.78, height: 0.46, emissive: 0xffd28a, emissiveIntensity: 0.42, lampGlow: true
  });
  placeFurniture(parent, './assets/interior/bookcaseOpenLow.glb', {
    x: -4.35, y: 0, z: -2.4, rotY: Math.PI / 2, height: 1.15, shadowRadius: 0.7
  });
  if (theme.showBear) {
    placeFurniture(parent, './assets/interior/bear.glb', {
      x: -3.82, y: 0.56, z: 0.46, rotY: 1.15, height: 0.42
    });
  }
  if (styleKey === 'bazaar') {
    placeFurniture(parent, './assets/dungeon pack/chest.glb', {
      x: -2.15, y: 0, z: -4.15, rotY: 0, height: 0.7, shadowRadius: 0.6
    });
  }

  // -------------------------------------------------------
  // C. Modern Living Nook (Left-Front: TV, Speakers, Lounge Chair)
  // -------------------------------------------------------
  placeRug(parent, './assets/interior/rugRectangle.glb', {
    x: -3.05, y: 0.01, z: 3.35, width: 2.9, tint: theme.rugRectTint
  });
  const loungeChair = placeFurniture(parent, './assets/interior/loungeChair.glb', {
    x: -2.25, y: 0, z: 3.35, rotY: -Math.PI / 2, height: 0.9, shadowRadius: 0.58
  });
  placeFurniture(parent, './assets/interior/televisionModern.glb', {
    x: -4.45, y: 0, z: 3.35, rotY: Math.PI / 2, height: 1.32, shadowRadius: 0.68
  });
  placeFurniture(parent, './assets/interior/speaker.glb', {
    x: -4.45, y: 0, z: 2.38, rotY: Math.PI / 2, height: 0.85, shadowRadius: 0.28
  });
  placeFurniture(parent, './assets/interior/speaker.glb', {
    x: -4.45, y: 0, z: 4.32, rotY: Math.PI / 2, height: 0.85, shadowRadius: 0.28
  });

  // -------------------------------------------------------
  // D. Full Kitchenette & Dining Area (Right Wall & Right-Center)
  // -------------------------------------------------------
  placeFurniture(parent, './assets/interior/kitchenFridge.glb', {
    x: 4.22, y: 0, z: -3.55, rotY: -Math.PI / 2, height: 1.95, shadowRadius: 0.72
  });
  placeFurniture(parent, './assets/interior/kitchenStove.glb', {
    x: 4.25, y: 0, z: -2.05, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenCabinet.glb', {
    x: 4.25, y: 0, z: -0.65, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenMicrowave.glb', {
    x: 4.28, y: 0.99, z: -0.65, rotY: -Math.PI / 2, height: 0.38
  });
  placeFurniture(parent, './assets/interior/kitchenSink.glb', {
    x: 4.25, y: 0, z: 0.75, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/kitchenCabinet.glb', {
    x: 4.25, y: 0, z: 2.15, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.76
  });
  placeFurniture(parent, './assets/interior/toaster.glb', {
    x: 4.22, y: 0.99, z: 2.15, rotY: -Math.PI / 2, height: 0.24
  });

  // Dining Table + Chairs
  placeFurniture(parent, './assets/interior/table.glb', {
    x: 1.95, y: 0, z: 1.15, height: 0.8, shadowRadius: 0.9
  });
  const diningChairW = placeFurniture(parent, './assets/interior/chair.glb', {
    x: 0.98, y: 0, z: 1.15, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.44
  });
  const diningChairE = placeFurniture(parent, './assets/interior/chair.glb', {
    x: 2.92, y: 0, z: 1.15, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.44
  });

  // Entryway Coat Rack, Potted Plants & Exit Doormat
  placeFurniture(parent, './assets/interior/coatRackStanding.glb', {
    x: 1.6, y: 0, z: 4.25, height: 1.75, shadowRadius: 0.34
  });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', {
    x: -4.15, y: 0, z: -4.15, height: 1.48, shadowRadius: 0.46
  });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', {
    x: 3.95, y: 0, z: 4.1, height: 1.38, shadowRadius: 0.44
  });
  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', {
    x: 0, y: 0.015, z: 4.2, width: 1.85
  });

  // -------------------------------------------------------
  // E. First-Person Interactive Spots (Click to Glide & Sit/Focus!)
  // -------------------------------------------------------
  const studySpotSpec = {
    kind: 'seat',
    label: 'Panoramic Window Study Desk',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 1,
    walkPts: [{ x: 0.0, y: STAND_EYE_Y, z: -2.35 }],
    seatEyePos: new THREE.Vector3(0.0, DESK_SIT_EYE_Y, -3.08),
    seatYaw: 0,       // Raised eye height looking cleanly over desk, laptop & books through the panoramic glass!
    seatPitch: -0.20
  };
  registerInteriorSpot({ id: 'house_study_chair', object: studyChair, ...studySpotSpec });
  registerInteriorSpot({ id: 'house_study_desk', object: studyDesk, ...studySpotSpec });

  registerInteriorSpot({
    id: 'house_lounge_chair',
    kind: 'seat',
    label: 'Modern Lounge Chair',
    icon: '🛋️',
    action: 'Sit & Focus',
    floor: 1,
    object: loungeChair,
    walkPts: [{ x: -1.35, y: STAND_EYE_Y, z: 3.35 }],
    seatEyePos: new THREE.Vector3(-2.22, SIT_EYE_Y, 3.35),
    seatYaw: Math.PI / 2, // Faces TV on left wall
    seatPitch: -0.03
  });

  registerInteriorSpot({
    id: 'house_dining_west',
    kind: 'seat',
    label: 'Dining Table Seat',
    icon: '🍽️',
    action: 'Sit & Start Focus',
    floor: 1,
    object: diningChairW,
    walkPts: [{ x: 0.35, y: STAND_EYE_Y, z: 1.15 }],
    seatEyePos: new THREE.Vector3(1.02, SIT_EYE_Y, 1.15),
    seatYaw: -Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'house_dining_east',
    kind: 'seat',
    label: 'Kitchenette Seat',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: diningChairE,
    walkPts: [{ x: 3.4, y: STAND_EYE_Y, z: 1.9 }],
    seatEyePos: new THREE.Vector3(2.88, SIT_EYE_Y, 1.15),
    seatYaw: Math.PI / 2,
    seatPitch: -0.06
  });

  registerInteriorSpot({
    id: 'house_bed',
    kind: 'bed',
    label: `${theme.label} Bed`,
    icon: '🛏️',
    action: 'Rest / Nap Peacefully',
    floor: 1,
    object: doubleBed,
    walkPts: [{ x: -1.65, y: STAND_EYE_Y, z: 0.85 }],
    seatEyePos: new THREE.Vector3(-3.45, BED_EYE_Y, 0.85),
    seatYaw: -Math.PI * 0.3, // Cozy reclined view looking toward the panoramic window & room
    seatPitch: 0.04
  });

  registerInteriorSpot({
    id: 'house_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: STAND_EYE_Y, z: 3.7 }]
  });

  return {
    halfD: 5.0,
    spawnEyePos: new THREE.Vector3(0, STAND_EYE_Y, 3.15),
    spawnYaw: 0,
    spawnPitch: -0.02
  };
}

/* =========================================================
   Room 2: Two-Story Grand Library (16 x 14 Enclosed FPP Room)
   ========================================================= */

async function buildGrandLibraryRoom(parent) {
  addBrightCozyRoomLights(parent, {
    hemiSky: 0xfff5e4,
    hemiGround: 0x7a5642,
    hemiIntensity: 0.85,
    sunColor: 0xffe0ad,
    sunIntensity: 1.65,
    windowBounceColor: 0xffcf87,
    windowBounceIntensity: 0.35
  });

  // Properly define & load libFloorTex & libWallTex with RepeatWrapping (6, 6) & procedural fallback
  const { libFloorTex, libWallTex } = await ensureLibraryTexturesLoaded();

  // Preload Library Hero .glb assets (assets/library_interior/) + curated cozy .gltf decor sequentially
  await preloadRoomAssets([
    // Fallback shell tiles/walls if PNGs are missing
    { path: './assets/shop interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floor-wood.glb', './assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',

    // Library Hero Pieces (assets/library_interior/)
    { path: './assets/library_interior/staircase.glb',    fallbackPaths: ['./assets/interior/stairs.glb'] },
    { path: './assets/library_interior/bookshelf.glb',    fallbackPaths: ['./assets/interior/bookcaseClosedWide.glb'] },
    { path: './assets/library_interior/table_big.glb',    fallbackPaths: ['./assets/interior/tableCross.glb'] },
    { path: './assets/library_interior/table1.glb',       fallbackPaths: ['./assets/interior/desk.glb'] },
    { path: './assets/library_interior/chair1.glb',       fallbackPaths: ['./assets/interior/chairCushion.glb'] },
    { path: './assets/library_interior/banker_lamp.glb',  fallbackPaths: ['./assets/interior/lampSquareTable.glb'] },
    { path: './assets/library_interior/desk_lamp.glb',    fallbackPaths: ['./assets/interior/lampRoundTable.glb'] },
    { path: './assets/library_interior/book.glb',         fallbackPaths: ['./assets/interior/books.glb'] },
    { path: './assets/library_interior/open_book.glb',    fallbackPaths: ['./assets/interior/books.glb'] },
    { path: './assets/library_interior/laptop.glb',       fallbackPaths: ['./assets/interior/laptop.glb'] },

    // Cozy Modular .gltf Furniture & Decor (auto-resolved to exact disk subfolder under assets/)
    { path: './assets/furniture/rug_rectangle_A.gltf',          fallbackPaths: ['./assets/interior/rugRectangle.glb'] },
    { path: './assets/furniture/rug_oval_A.gltf',               fallbackPaths: ['./assets/interior/rugRounded.glb'] },
    { path: './assets/furniture/couch_pillows.gltf',            fallbackPaths: ['./assets/interior/benchCushion.glb'] },
    { path: './assets/furniture/armchair_pillows.gltf',         fallbackPaths: ['./assets/interior/chairModernCushion.glb'] },
    { path: './assets/furniture/table_low.gltf',                fallbackPaths: ['./assets/interior/tableRound.glb'] },
    { path: './assets/furniture/table_small.gltf',              fallbackPaths: ['./assets/interior/sideTableDrawers.glb'] },
    { path: './assets/furniture/shelf_B_large_decorated.gltf',  fallbackPaths: ['./assets/interior/bookcaseOpen.glb'] },
    { path: './assets/furniture/pictureframe_large_A.gltf',     fallbackPaths: ['./assets/interior/books.glb'] },
    { path: './assets/furniture/pictureframe_standing_A.gltf',  fallbackPaths: ['./assets/interior/books.glb'] },
    { path: './assets/furniture/cactus_small_A.gltf',           fallbackPaths: ['./assets/interior/plantSmall1.glb'] },
    { path: './assets/furniture/cactus_medium_A.gltf',          fallbackPaths: ['./assets/interior/pottedPlant.glb'] },
    { path: './assets/furniture/lamp_standing.gltf',            fallbackPaths: ['./assets/interior/lampRoundFloor.glb'] },
    { path: './assets/furniture/lamp_table.gltf',               fallbackPaths: ['./assets/interior/lampRoundTable.glb'] },
    { path: './assets/interior/rugDoormat.glb',                 fallbackPaths: ['./assets/interior/rugRectangle.glb'] }
  ]);

  // Expanded 16 x 14 Two-Story Enclosed Library (gridCols = 8, gridRows = 7 -> x in [-8..8], z in [-7..7])
  // Grounded at normal level elevation (rotation.x = 0, rotation.z = 0), all 4 walls + ceiling fully enclosed!
  buildEnclosedRoomShell(parent, {
    gridCols: 8,
    gridRows: 7,
    floorPath: './assets/shop interior/floor-wood.glb',
    floorTexture: libFloorTex,
    wallTexture: libWallTex,
    floorTint: 0x8a6445,
    wallTint: 0x694a35,
    ceilingColor: 0x543a28,
    panoramicFrameColor: 0x3b2619,
    panoramicPillarColor: 0x5c3e2b,
    trimColor: 0x452d1d,
    baseboardColor: 0x5c3e2b,
    hasMezzanine: true,
    mezzRows: 3, // Mezzanine spans back 6.0u (z: -7.0 .. -1.0) across full 16.0u width!
    mezzFloorTint: 0x946c4b,
    brassRailing: true,
    artPalette: ['#e2b457', '#8c3b3b', '#3a6658']
  });

  console.info(
    `[Sunrail Library] Built 16x14 enclosed Two-Story Library (floorTex=${Boolean(libFloorTex)}, wallTex=${Boolean(libWallTex)}, cachedModels=${modelCache.size}).`
  );
  const mezzY = LIBRARY_MEZZ_Y;

  // =======================================================
  // A. GRAND STAIRCASE (`staircase.glb`) — Left-Back Wall to Upper Mezzanine
  // =======================================================
  const grandStairs = placeFurniture(parent, './assets/library_interior/staircase.glb', {
    x: -6.55, y: 0, z: 0.35, rotY: Math.PI, height: mezzY, shadowRadius: 1.45, editLabel: 'Grand Staircase'
  });
  registerInteriorSpot({
    id: 'library_stairs',
    kind: 'stairs',
    label: 'Grand Mezzanine Staircase',
    icon: '🪜',
    action: 'Walk Upstairs / Downstairs',
    floor: 1,
    object: grandStairs,
    walkPts: [{ x: -6.55, y: STAND_EYE_Y, z: 2.6 }]
  });

  // =======================================================
  // B. GROUND FLOOR STUDY HALL (y = 0, 16 x 14 Spacious Layout)
  // =======================================================

  // Grounded Rugs defining study & lounge zones
  placeRug(parent, './assets/furniture/rug_rectangle_A.gltf', { x: -2.0, y: 0.012, z: 1.5, width: 4.8, editLabel: 'Study Rug West' });
  placeRug(parent, './assets/furniture/rug_rectangle_A.gltf', { x: 2.9, y: 0.012, z: 1.5, width: 4.8, editLabel: 'Study Rug East' });
  placeRug(parent, './assets/furniture/rug_oval_A.gltf', { x: -4.2, y: 0.012, z: 4.7, width: 4.0, editLabel: 'Lounge Oval Rug' });

  // Library Bookshelves (`bookshelf.glb`) flush against Ground-Floor walls
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: -7.25, y: 0, z: -4.6, rotY: Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: 'Library Bookshelf' });
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: -7.25, y: 0, z: -2.2, rotY: Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: 'Library Bookshelf' });
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: 7.25, y: 0, z: -4.8, rotY: -Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: 'Library Bookshelf' });
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: 7.25, y: 0, z: -2.4, rotY: -Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: 'Library Bookshelf' });
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: 7.25, y: 0, z: 0.0, rotY: -Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: 'Library Bookshelf' });
  placeFurniture(parent, './assets/furniture/shelf_B_large_decorated.gltf', { x: 7.2, y: 0, z: 2.6, rotY: -Math.PI / 2, height: 2.35, shadowRadius: 0.88, editLabel: 'Decorated Shelf' });

  // --- TWO LARGE READING TABLES (`table_big.glb`) WITH READING CHAIRS (`chair1.glb`) ---
  // West Study Table (x = -2.0, z = 1.5)
  const bigTableW = placeFurniture(parent, './assets/library_interior/table_big.glb', {
    x: -2.0, y: 0, z: 1.5, rotY: 0, height: 0.80, shadowRadius: 1.35, editLabel: 'West Reading Table'
  });
  placeOnTableTop(parent, bigTableW, './assets/library_interior/banker_lamp.glb', { offsetX: 0.0, offsetZ: -0.05, height: 0.42, lampGlow: true, tableGlowRadius: 0.68, editLabel: 'Banker Lamp' });
  placeOnTableTop(parent, bigTableW, './assets/library_interior/open_book.glb',   { offsetX: -0.62, offsetZ: 0.14, rotY: 0.18, height: 0.11, editLabel: 'Open Book' });
  placeOnTableTop(parent, bigTableW, './assets/library_interior/book.glb',        { offsetX: 0.65, offsetZ: -0.18, rotY: -0.25, height: 0.14, editLabel: 'Book' });

  const chairW1 = placeFurniture(parent, './assets/library_interior/chair1.glb', { x: -2.6, y: 0, z: 2.42, rotY: Math.PI, height: 0.90, shadowRadius: 0.46, editLabel: 'Reading Chair' });
  const chairW2 = placeFurniture(parent, './assets/library_interior/chair1.glb', { x: -1.4, y: 0, z: 0.58, rotY: 0, height: 0.90, shadowRadius: 0.46, editLabel: 'Reading Chair' });

  // East Study Table (x = 2.9, z = 1.5)
  const bigTableE = placeFurniture(parent, './assets/library_interior/table_big.glb', {
    x: 2.9, y: 0, z: 1.5, rotY: 0, height: 0.80, shadowRadius: 1.35, editLabel: 'East Reading Table'
  });
  placeOnTableTop(parent, bigTableE, './assets/library_interior/banker_lamp.glb', { offsetX: -0.58, offsetZ: -0.1, height: 0.42, lampGlow: true, tableGlowRadius: 0.68, editLabel: 'Banker Lamp' });
  placeOnTableTop(parent, bigTableE, './assets/library_interior/laptop.glb',      { offsetX: 0.52, offsetZ: 0.1, rotY: -0.22, height: 0.25, editLabel: 'Study Laptop' });
  placeOnTableTop(parent, bigTableE, './assets/library_interior/book.glb',        { offsetX: 0.05, offsetZ: -0.22, rotY: 0.35, height: 0.14, editLabel: 'Book' });

  const chairE1 = placeFurniture(parent, './assets/library_interior/chair1.glb', { x: 2.3, y: 0, z: 2.42, rotY: Math.PI, height: 0.90, shadowRadius: 0.46, editLabel: 'Reading Chair' });
  const chairE2 = placeFurniture(parent, './assets/library_interior/chair1.glb', { x: 3.5, y: 0, z: 0.58, rotY: 0, height: 0.90, shadowRadius: 0.46, editLabel: 'Reading Chair' });

  // Ground-Floor Window Alcove Study Desk (`table1.glb` + `chair1.glb` at back-center)
  const alcoveDesk1 = placeFurniture(parent, './assets/library_interior/table1.glb', {
    x: 0.4, y: 0, z: -5.75, rotY: 0, height: 0.82, shadowRadius: 0.9, editLabel: '1F Window Study Desk'
  });
  const alcoveChair1 = placeFurniture(parent, './assets/library_interior/chair1.glb', {
    x: 0.4, y: 0, z: -4.8, rotY: Math.PI, height: 0.90, shadowRadius: 0.46, editLabel: '1F Study Chair'
  });
  placeOnTableTop(parent, alcoveDesk1, './assets/library_interior/desk_lamp.glb', { offsetX: 0.55, offsetZ: -0.08, height: 0.44, lampGlow: true, tableGlowRadius: 0.58, editLabel: 'Desk Lamp' });
  placeOnTableTop(parent, alcoveDesk1, './assets/library_interior/open_book.glb', { offsetX: -0.45, offsetZ: 0.06, rotY: 0.15, height: 0.11, editLabel: 'Open Book' });

  // Ground-Floor Reception Check-In Desk (`table1.glb` right-front)
  const checkinDesk = placeFurniture(parent, './assets/library_interior/table1.glb', {
    x: 5.2, y: 0, z: 4.5, rotY: -0.45, height: 0.84, shadowRadius: 0.92, editLabel: 'Check-In Desk'
  });
  placeOnTableTop(parent, checkinDesk, './assets/library_interior/banker_lamp.glb',          { offsetX: 0.48, offsetZ: -0.08, height: 0.42, lampGlow: true, tableGlowRadius: 0.58, editLabel: 'Reception Lamp' });
  placeOnTableTop(parent, checkinDesk, './assets/furniture/pictureframe_standing_A.gltf',    { offsetX: -0.46, offsetZ: -0.05, rotY: 0.25, height: 0.30, editLabel: 'Standing Frame' });
  placeOnTableTop(parent, checkinDesk, './assets/library_interior/book.glb',                 { offsetX: 0.0, offsetZ: 0.12, rotY: 0.12, height: 0.14, editLabel: 'Check-In Ledger' });

  // --- COZY .GLTF READING LOUNGE CORNER (Front-Left) ---
  const loungeCouch = placeFurniture(parent, './assets/furniture/couch_pillows.gltf', {
    x: -4.6, y: 0, z: 5.5, rotY: Math.PI, height: 0.94, shadowRadius: 1.12, editLabel: 'Reading Couch'
  });
  const loungeArmchair = placeFurniture(parent, './assets/furniture/armchair_pillows.gltf', {
    x: -6.35, y: 0, z: 4.0, rotY: Math.PI * 0.42, height: 0.94, shadowRadius: 0.65, editLabel: 'Cozy Armchair'
  });
  const coffeeTableLow = placeFurniture(parent, './assets/furniture/table_low.gltf', {
    x: -4.5, y: 0, z: 4.15, rotY: 0, height: 0.48, shadowRadius: 0.72, editLabel: 'Low Reading Table'
  });
  placeOnTableTop(parent, coffeeTableLow, './assets/library_interior/open_book.glb', { offsetX: -0.22, offsetZ: 0.0, rotY: 0.2, height: 0.11, editLabel: 'Open Book' });
  placeOnTableTop(parent, coffeeTableLow, './assets/furniture/cactus_small_A.gltf',  { offsetX: 0.30, offsetZ: -0.06, height: 0.38, editLabel: 'Small Cactus' });

  const sideTableLounge = placeFurniture(parent, './assets/furniture/table_small.gltf', {
    x: -2.65, y: 0, z: 5.45, rotY: 0, height: 0.62, shadowRadius: 0.46, editLabel: 'Side Table'
  });
  placeOnTableTop(parent, sideTableLounge, './assets/furniture/lamp_table.gltf', { offsetX: 0, offsetZ: 0, height: 0.46, lampGlow: true, tableGlowRadius: 0.54, editLabel: 'Table Lamp' });

  // Standing Lamps, Potted Cacti & Wall-Mounted Framed Art
  placeFurniture(parent, './assets/furniture/lamp_standing.gltf', { x: -6.85, y: 0, z: 5.65, height: 1.80, lampGlow: true, shadowRadius: 0.36, editLabel: 'Standing Lamp' });
  placeFurniture(parent, './assets/furniture/lamp_standing.gltf', { x: 6.75, y: 0, z: 5.65, height: 1.80, lampGlow: true, shadowRadius: 0.36, editLabel: 'Standing Lamp' });
  placeFurniture(parent, './assets/furniture/cactus_medium_A.gltf', { x: 6.7, y: 0, z: -5.85, height: 0.98, shadowRadius: 0.38, editLabel: 'Potted Cactus' });
  placeFurniture(parent, './assets/furniture/cactus_medium_A.gltf', { x: -6.8, y: 0, z: -5.9, height: 0.96, shadowRadius: 0.38, editLabel: 'Potted Cactus' });
  placeFurniture(parent, './assets/furniture/pictureframe_large_A.gltf', { x: -7.78, y: 1.65, z: 2.55, rotY: Math.PI / 2, height: 1.05, shadowRadius: 0, editLabel: 'Framed Art' });

  // Ground-Floor Interactive Seating Spots
  registerInteriorSpot({
    id: 'lib_f1_west_s',
    kind: 'seat',
    label: 'West Study Table (South)',
    icon: '📖',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairW1,
    walkPts: [{ x: -2.6, y: STAND_EYE_Y, z: 3.1 }],
    seatEyePos: new THREE.Vector3(-2.6, DESK_SIT_EYE_Y, 2.38),
    seatYaw: 0,
    seatPitch: -0.10
  });
  registerInteriorSpot({
    id: 'lib_f1_west_n',
    kind: 'seat',
    label: 'West Study Table (North)',
    icon: '📖',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairW2,
    walkPts: [{ x: -1.4, y: STAND_EYE_Y, z: -0.15 }],
    seatEyePos: new THREE.Vector3(-1.4, DESK_SIT_EYE_Y, 0.62),
    seatYaw: Math.PI,
    seatPitch: -0.10
  });
  registerInteriorSpot({
    id: 'lib_f1_east_s',
    kind: 'seat',
    label: 'East Study Table (South)',
    icon: '💻',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairE1,
    walkPts: [{ x: 2.3, y: STAND_EYE_Y, z: 3.1 }],
    seatEyePos: new THREE.Vector3(2.3, DESK_SIT_EYE_Y, 2.38),
    seatYaw: 0,
    seatPitch: -0.10
  });
  registerInteriorSpot({
    id: 'lib_f1_east_n',
    kind: 'seat',
    label: 'East Study Table (North)',
    icon: '📖',
    action: 'Sit & Start Focus',
    floor: 1,
    object: chairE2,
    walkPts: [{ x: 3.5, y: STAND_EYE_Y, z: -0.15 }],
    seatEyePos: new THREE.Vector3(3.5, DESK_SIT_EYE_Y, 0.62),
    seatYaw: Math.PI,
    seatPitch: -0.10
  });
  const alcove1Spec = {
    kind: 'seat',
    label: '1F Window Study Alcove',
    icon: '🪟',
    action: 'Sit & Start Focus',
    floor: 1,
    walkPts: [{ x: 0.4, y: STAND_EYE_Y, z: -3.7 }],
    seatEyePos: new THREE.Vector3(0.4, DESK_SIT_EYE_Y, -4.78),
    seatYaw: 0,
    seatPitch: -0.07
  };
  registerInteriorSpot({ id: 'lib_f1_alcove_chair', object: alcoveChair1, ...alcove1Spec });
  registerInteriorSpot({ id: 'lib_f1_alcove_desk', object: alcoveDesk1, ...alcove1Spec });

  registerInteriorSpot({
    id: 'lib_f1_couch',
    kind: 'seat',
    label: 'Cozy Reading Couch',
    icon: '🛋️',
    action: 'Sit & Start Focus',
    floor: 1,
    object: loungeCouch,
    walkPts: [{ x: -4.6, y: STAND_EYE_Y, z: 4.8 }],
    seatEyePos: new THREE.Vector3(-4.6, SIT_EYE_Y, 5.45),
    seatYaw: 0,
    seatPitch: -0.04
  });
  registerInteriorSpot({
    id: 'lib_f1_armchair',
    kind: 'seat',
    label: 'Plush Reading Armchair',
    icon: '📚',
    action: 'Sit & Start Focus',
    floor: 1,
    object: loungeArmchair,
    walkPts: [{ x: -5.4, y: STAND_EYE_Y, z: 3.9 }],
    seatEyePos: new THREE.Vector3(-6.28, SIT_EYE_Y, 4.0),
    seatYaw: -Math.PI * 0.42,
    seatPitch: -0.04
  });

  // =======================================================
  // C. SECOND FLOOR MEZZANINE GALLERY (y = 2.8, z in [-7..-1])
  // =======================================================
  placeRug(parent, './assets/furniture/rug_oval_A.gltf', { x: 0.2, y: mezzY + 0.012, z: -3.6, width: 4.4, editLabel: '2F Gallery Rug' });

  // Upper Gallery Bookshelves flush against 2F side walls
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: -7.25, y: mezzY, z: -4.8, rotY: Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: '2F Bookshelf' });
  placeFurniture(parent, './assets/library_interior/bookshelf.glb', { x: 7.25, y: mezzY, z: -4.8, rotY: -Math.PI / 2, height: 2.45, shadowRadius: 0.95, editLabel: '2F Bookshelf' });
  placeFurniture(parent, './assets/furniture/shelf_B_large_decorated.gltf', { x: 7.2, y: mezzY, z: -2.3, rotY: -Math.PI / 2, height: 2.35, shadowRadius: 0.88, editLabel: '2F Decorated Shelf' });
  placeFurniture(parent, './assets/furniture/lamp_standing.gltf', { x: 6.4, y: mezzY, z: -6.0, height: 1.78, lampGlow: true, shadowRadius: 0.36, editLabel: '2F Standing Lamp' });

  // 2F Cozy Reading Corner Armchair + Side Table
  const f2Armchair = placeFurniture(parent, './assets/furniture/armchair_pillows.gltf', {
    x: 5.55, y: mezzY, z: -2.45, rotY: -Math.PI * 0.65, height: 0.94, shadowRadius: 0.64, editLabel: '2F Gallery Armchair'
  });
  const f2SideTbl = placeFurniture(parent, './assets/furniture/table_small.gltf', {
    x: 5.95, y: mezzY, z: -3.65, rotY: 0, height: 0.62, shadowRadius: 0.46, editLabel: '2F Side Table'
  });
  placeOnTableTop(parent, f2SideTbl, './assets/furniture/cactus_small_A.gltf', { offsetX: 0, offsetZ: 0, height: 0.38, editLabel: '2F Small Cactus' });

  // 3 Upper Gallery Window Study Desks (`table1.glb` + `chair1.glb` + auto-snapped lamps/books/laptop)
  const f2DeskConfigs = [
    { id: 'west',   x: -3.4, label: '2F Window Study Desk (West)',   lamp: './assets/library_interior/banker_lamp.glb', prop: './assets/library_interior/laptop.glb',    propH: 0.25 },
    { id: 'center', x:  0.2, label: '2F Window Study Desk (Center)', lamp: './assets/library_interior/desk_lamp.glb',   prop: './assets/library_interior/open_book.glb', propH: 0.11 },
    { id: 'east',   x:  3.6, label: '2F Window Study Desk (East)',   lamp: './assets/library_interior/banker_lamp.glb', prop: './assets/library_interior/book.glb',      propH: 0.14 }
  ];

  for (const cfg of f2DeskConfigs) {
    const desk = placeFurniture(parent, './assets/library_interior/table1.glb', {
      x: cfg.x, y: mezzY, z: -5.85, rotY: 0, height: 0.82, shadowRadius: 0.92, editLabel: cfg.label
    });
    const chair = placeFurniture(parent, './assets/library_interior/chair1.glb', {
      x: cfg.x, y: mezzY, z: -4.85, rotY: Math.PI, height: 0.90, shadowRadius: 0.46, editLabel: '2F Study Chair'
    });
    // Side-placed lamp & book/laptop auto-snapped to exact desk top so the panoramic window stays unobstructed!
    placeOnTableTop(parent, desk, cfg.lamp, { offsetX: 0.56, offsetZ: -0.08, height: 0.42, lampGlow: true, tableGlowRadius: 0.58, editLabel: 'Desk Lamp' });
    placeOnTableTop(parent, desk, cfg.prop, { offsetX: -0.50, offsetZ: 0.04, rotY: 0.25, height: cfg.propH, editLabel: 'Study Item' });

    const spotSpec = {
      kind: 'seat',
      label: cfg.label,
      icon: '🪟',
      action: 'Sit & Start Focus',
      floor: 2,
      walkPts: [{ x: cfg.x, y: mezzY + STAND_EYE_Y, z: -3.5 }],
      seatEyePos: new THREE.Vector3(cfg.x, mezzY + DESK_SIT_EYE_Y, -4.82),
      seatYaw: 0,
      seatPitch: -0.08
    };
    registerInteriorSpot({ id: `lib_f2_chair_${cfg.id}`, object: chair, ...spotSpec });
    registerInteriorSpot({ id: `lib_f2_desk_${cfg.id}`, object: desk, ...spotSpec });
  }

  registerInteriorSpot({
    id: 'lib_f2_armchair',
    kind: 'seat',
    label: '2F Balcony Reading Armchair',
    icon: '🛋️',
    action: 'Sit & Start Focus',
    floor: 2,
    object: f2Armchair,
    walkPts: [{ x: 4.5, y: mezzY + STAND_EYE_Y, z: -2.4 }],
    seatEyePos: new THREE.Vector3(5.48, mezzY + SIT_EYE_Y, -2.45),
    seatYaw: Math.PI * 0.65,
    seatPitch: -0.05
  });

  // Exit Doormat on Floor 1 (+Z center door)
  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 1.0, y: 0.015, z: 6.1, width: 2.1, editLabel: 'Exit Doormat' });
  registerInteriorSpot({
    id: 'lib_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 1.0, y: STAND_EYE_Y, z: 5.4 }]
  });

  return {
    halfD: 7.0,
    spawnEyePos: new THREE.Vector3(0.5, STAND_EYE_Y, 5.0),
    spawnYaw: 0,
    spawnPitch: -0.02,
    stairClimbPts: [
      new THREE.Vector3(-6.55, STAND_EYE_Y, 2.5),
      new THREE.Vector3(-6.55, mezzY * 0.5 + STAND_EYE_Y, 0.35),
      new THREE.Vector3(-6.55, mezzY + STAND_EYE_Y, -2.0)
    ]
  };
}

/* =========================================================
   Room 3: Cozy Cafe (10 x 10 Enclosed FPP Room)
   ========================================================= */

async function buildCozyCafeRoom(parent) {
  addBrightCozyRoomLights(parent, {
    hemiSky: 0xfff5e4,
    hemiGround: 0x7a5642,
    hemiIntensity: 0.85,
    sunColor: 0xffe0ad,
    sunIntensity: 1.65,
    windowBounceColor: 0xffcf87,
    windowBounceIntensity: 0.32
  });

  await preloadRoomAssets([
    { path: './assets/shop interior/floor-wood.glb', fallbackPaths: ['./assets/interior/floor-wood.glb', './assets/interior/floorFull.glb'] },
    './assets/interior/wall.glb',
    './assets/interior/kitchenBar.glb',
    './assets/interior/kitchenCoffeeMachine.glb',
    './assets/shop interior/display-bread.glb',
    { path: './assets/shop interior/display-cake.glb', fallbackPaths: ['./assets/shop interior/display-bread.glb'] },
    './assets/shop interior/cash-register.glb',
    { path: './assets/interior/stoolBar.glb', fallbackPaths: ['./assets/interior/chairCushion.glb'] },
    './assets/interior/tableRound.glb',
    { path: './assets/interior/chair.glb', fallbackPaths: ['./assets/interior/chairCushion.glb'] },
    './assets/interior/benchCushion.glb',
    './assets/interior/lampRoundTable.glb',
    './assets/interior/pottedPlant.glb',
    { path: './assets/interior/plantSmall1.glb', fallbackPaths: ['./assets/interior/pottedPlant.glb'] },
    './assets/interior/rugRounded.glb',
    { path: './assets/furniture/cactus_small_A.gltf', fallbackPaths: ['./assets/interior/plantSmall1.glb'] },
    { path: './assets/furniture/pictureframe_standing_A.gltf', fallbackPaths: ['./assets/interior/books.glb'] },
    { path: './assets/interior/rugDoormat.glb', fallbackPaths: ['./assets/interior/rugRectangle.glb'] }
  ]);

  buildEnclosedRoomShell(parent, {
    gridCols: 5,
    gridRows: 5,
    floorPath: './assets/shop interior/floor-wood.glb',
    floorTint: 0xebc99c,
    wallTint: 0xfef4e4,
    ceilingColor: 0xfcf3e4,
    panoramicFrameColor: 0x6b472d,
    panoramicPillarColor: 0xf8ecda,
    trimColor: 0x8d5b36,
    baseboardColor: 0xf6ebda,
    artPalette: ['#d97b54', '#ffe2b3', '#528f7b']
  });

  // Full Espresso & Pastry Counter Bar (Right Wall, z = -1.6 .. +2.6)
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.55, y: 0, z: -1.4, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.88 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.55, y: 0, z: 0.35, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.88 });
  placeFurniture(parent, './assets/interior/kitchenBar.glb', { x: 3.55, y: 0, z: 2.1, rotY: -Math.PI / 2, height: 1.0, shadowRadius: 0.88 });

  placeFurniture(parent, './assets/interior/kitchenCoffeeMachine.glb', { x: 3.6, y: 0.99, z: -1.5, rotY: -Math.PI / 2, height: 0.56 });
  placeFurniture(parent, './assets/shop interior/display-bread.glb', { x: 3.56, y: 0.99, z: -0.25, rotY: -Math.PI / 2, height: 0.52 });
  placeFurniture(parent, './assets/shop interior/display-cake.glb', { x: 3.56, y: 0.99, z: 0.95, rotY: -Math.PI / 2, height: 0.5 });
  placeFurniture(parent, './assets/shop interior/cash-register.glb', { x: 3.56, y: 0.99, z: 2.15, rotY: -Math.PI / 2, height: 0.44 });

  const stool1 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.35, y: 0, z: -1.2, height: 0.68, shadowRadius: 0.34 });
  const stool2 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.35, y: 0, z: 0.35, height: 0.68, shadowRadius: 0.34 });
  const stool3 = placeFurniture(parent, './assets/interior/stoolBar.glb', { x: 2.35, y: 0, z: 1.9, height: 0.68, shadowRadius: 0.34 });

  // 3 Clickable Panoramic Window Booths right against the wide glass wall (coffee/pastries & lamps placed neatly on the sides!)
  const boothConfigs = [
    { id: 'cafe_booth_west',   x: -3.05, label: 'West Window Booth',   lampSide: -0.44, cupSide: 0.34 },
    { id: 'cafe_booth_center', x: -0.25, label: 'Center Window Booth', lampSide:  0.44, cupSide: -0.32 },
    { id: 'cafe_booth_east',   x:  2.55, label: 'East Window Booth',   lampSide:  0.44, cupSide: -0.32 }
  ];

  for (const cfg of boothConfigs) {
    const booth = placeFurniture(parent, './assets/interior/benchCushion.glb', {
      x: cfg.x, y: 0, z: -2.95, rotY: Math.PI, height: 0.78, shadowRadius: 0.92
    });
    const tbl = placeFurniture(parent, './assets/interior/tableRound.glb', {
      x: cfg.x, y: 0, z: -3.92, height: 0.75, shadowRadius: 0.72
    });
    // Place lamp & coffee/pastry neatly on opposite sides of the table so the center view out the glass is wide open!
    placeFurniture(parent, './assets/interior/lampRoundTable.glb', {
      x: cfg.x + cfg.lampSide, y: 0.74, z: -4.02, height: 0.38, emissive: 0xffd28c, emissiveIntensity: 0.52, lampGlow: true
    });
    addCoffeePastryAccent(parent, cfg.x + cfg.cupSide, 0.74, -3.86);

    const boothSpot = {
      kind: 'seat',
      label: cfg.label,
      icon: '🪟',
      action: 'Sit & Start Focus',
      floor: 1,
      walkPts: [{ x: cfg.x, y: STAND_EYE_Y, z: -1.85 }],
      seatEyePos: new THREE.Vector3(cfg.x, DESK_SIT_EYE_Y, -2.90),
      seatYaw: 0,
      seatPitch: -0.08
    };
    registerInteriorSpot({ id: cfg.id, object: booth, ...boothSpot });
    registerInteriorSpot({ id: `${cfg.id}_tbl`, object: tbl, ...boothSpot });
  }

  // Cozy Salon Table + Chairs + Rug + Plants
  placeRug(parent, './assets/interior/rugRounded.glb', { x: -2.15, y: 0.01, z: 1.35, width: 3.4, tint: 0xe6b88e });
  const cafeSalonTbl = placeFurniture(parent, './assets/interior/tableRound.glb', { x: -2.15, y: 0, z: 1.35, height: 0.76, shadowRadius: 0.75 });
  placeOnTableTop(parent, cafeSalonTbl, './assets/interior/lampRoundTable.glb', { offsetX: -0.18, offsetZ: -0.06, height: 0.40, lampGlow: true, tableGlowRadius: 0.52 });
  placeOnTableTop(parent, cafeSalonTbl, './assets/furniture/cactus_small_A.gltf', { offsetX: 0.24, offsetZ: -0.14, height: 0.34, editLabel: 'Cafe Cactus' });
  addCoffeePastryAccent(parent, -1.9, 0.75, 1.48);

  const cafeChair1 = placeFurniture(parent, './assets/interior/chair.glb', { x: -3.25, y: 0, z: 1.35, rotY: Math.PI / 2, height: 0.88, shadowRadius: 0.45 });
  const cafeChair2 = placeFurniture(parent, './assets/interior/chair.glb', { x: -1.05, y: 0, z: 1.35, rotY: -Math.PI / 2, height: 0.88, shadowRadius: 0.45 });

  placeFurniture(parent, './assets/interior/pottedPlant.glb', { x: -4.25, y: 0, z: -4.15, height: 1.45, shadowRadius: 0.46 });
  placeFurniture(parent, './assets/interior/pottedPlant.glb', { x: 4.15, y: 0, z: -4.15, height: 1.4, shadowRadius: 0.44 });
  placeFurniture(parent, './assets/interior/plantSmall1.glb', { x: -4.2, y: 0, z: 3.85, height: 0.95, shadowRadius: 0.36 });

  const exitMat = placeRug(parent, './assets/interior/rugDoormat.glb', { x: 0, y: 0.015, z: 4.2, width: 1.85 });

  registerInteriorSpot({
    id: 'cafe_chair_1',
    kind: 'seat',
    label: 'Cafe Salon Table (West)',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: cafeChair1,
    walkPts: [{ x: -3.8, y: STAND_EYE_Y, z: 2.1 }],
    seatEyePos: new THREE.Vector3(-3.2, SIT_EYE_Y, 1.35),
    seatYaw: -Math.PI / 2,
    seatPitch: -0.05
  });

  registerInteriorSpot({
    id: 'cafe_chair_2',
    kind: 'seat',
    label: 'Cafe Salon Table (East)',
    icon: '☕',
    action: 'Sit & Start Focus',
    floor: 1,
    object: cafeChair2,
    walkPts: [{ x: -0.35, y: STAND_EYE_Y, z: 2.1 }],
    seatEyePos: new THREE.Vector3(-1.1, SIT_EYE_Y, 1.35),
    seatYaw: Math.PI / 2,
    seatPitch: -0.05
  });

  [
    { obj: stool1, id: 'cafe_stool_1', z: -1.2, label: 'Espresso Bar Stool' },
    { obj: stool2, id: 'cafe_stool_2', z: 0.35, label: 'Pastry Counter Stool' },
    { obj: stool3, id: 'cafe_stool_3', z: 1.9, label: 'Bakery Bar Stool' }
  ].forEach((s) => {
    registerInteriorSpot({
      id: s.id,
      kind: 'seat',
      label: s.label,
      icon: '🥐',
      action: 'Sit & Start Focus',
      floor: 1,
      object: s.obj,
      walkPts: [{ x: 1.5, y: STAND_EYE_Y, z: s.z }],
      seatEyePos: new THREE.Vector3(2.3, SIT_EYE_Y + 0.14, s.z),
      seatYaw: -Math.PI / 2,
      seatPitch: -0.05
    });
  });

  registerInteriorSpot({
    id: 'cafe_exit',
    kind: 'exit',
    label: 'Exit Outside to Sunrail Town',
    icon: '🚪',
    action: 'Go Outside',
    floor: 1,
    object: exitMat,
    walkPts: [{ x: 0, y: STAND_EYE_Y, z: 3.7 }]
  });

  return {
    halfD: 5.0,
    spawnEyePos: new THREE.Vector3(0, STAND_EYE_Y, 3.15),
    spawnYaw: 0,
    spawnPitch: -0.02
  };
}

/* =========================================================
   Room Entry, Live Style Switcher & Exit Orchestration
   ========================================================= */

function syncHouseStyleUI() {
  const btn = interiorState.ui.btnHouseStyle;
  const labelEl = interiorState.ui.houseStyleLabel;
  if (!btn) return;
  const show = interiorState.active && interiorState.roomId === 'my_house';
  btn.hidden = !show;
  if (labelEl) {
    labelEl.textContent = `Style: ${HOUSE_STYLE_LABELS[interiorState.houseStyle] || 'Modern'}`;
  }
}

function applyFPPToCamera() {
  const cam = interiorState.camera;
  if (!cam) return;
  // Strictly clamp eye level above the active floor surface (never below floorTopY + 0.35!)
  interiorState.fpp.pos.y = clampEyeHeightAboveFloor(interiorState.fpp.pos.y, interiorState.currentFloor);
  interiorState.fpp.pitch = THREE.MathUtils.clamp(interiorState.fpp.pitch, -MAX_DOWN_PITCH_RAD, MAX_UP_PITCH_RAD);
  cam.position.copy(interiorState.fpp.pos);
  cam.rotation.set(interiorState.fpp.pitch, interiorState.fpp.yaw, 0, 'YXZ');
  cam.updateMatrixWorld(true);
}

async function renderCustomPlacedFurniture(roomGroup) {
  const list = interiorState.roomCustomData?.customFurniture;
  if (!Array.isArray(list) || list.length === 0) return;

  // Preload any custom furniture GLBs sequentially via modelCache
  await preloadRoomAssets(list.map((c) => c.path));

  for (const item of list) {
    const def = INTERIOR_FURNITURE_PALETTE.find((p) => p.key === item.paletteKey);
    const floorBase = item.floor === 2 ? LIBRARY_MEZZ_Y : 0;
    const itemY = typeof item.y === 'number' ? item.y : (item.isRug ? floorBase + 0.012 : floorBase);

    let obj;
    const itemScale = THREE.MathUtils.clamp(
      typeof item.scale === 'number' ? item.scale : 1.0,
      MIN_FURN_SCALE,
      MAX_FURN_SCALE
    );
    const onElevatedSurface = itemY > floorBase + 0.15;

    if (item.isRug) {
      obj = placeRug(roomGroup, item.path, {
        x: item.x,
        y: itemY,
        z: item.z,
        rotY: item.rotY || 0,
        width: (item.width || def?.width || 3.0) * itemScale,
        editId: item.id,
        editLabel: item.label || def?.label || 'Rug',
        isCustom: true
      });
      const rec = interiorState.editableFurnitureList.find((f) => f.id === item.id);
      if (rec) rec.scale = itemScale;
    } else {
      obj = placeFurniture(roomGroup, item.path, {
        x: item.x,
        y: itemY,
        z: item.z,
        rotY: item.rotY || 0,
        height: item.height || def?.height || 0.85,
        scaleMul: itemScale,
        lampGlow: Boolean(item.lampGlow ?? def?.lampGlow),
        shadowRadius: onElevatedSurface ? 0 : (def?.shadowRadius ?? 0.55) * itemScale,
        editId: item.id,
        editLabel: item.label || def?.label || 'Furniture',
        isCustom: true
      });
      if ((item.lampGlow ?? def?.lampGlow) && onElevatedSurface && obj) {
        obj.traverse((c) => { if (c.isMesh) c.castShadow = false; });
        addLampTableGlow(roomGroup, item.x, itemY, item.z, 0.56 * itemScale);
      }
    }

    // Make newly placed seats & beds interactive for Sit & Start Focus / Rest!
    const kind = item.kind || def?.kind || 'prop';
    if (kind === 'seat' || kind === 'bed') {
      const fwdX = Math.sin(item.rotY || 0);
      const fwdZ = Math.cos(item.rotY || 0);
      const eyeY = kind === 'bed' ? (floorBase + BED_EYE_Y) : (floorBase + DESK_SIT_EYE_Y);
      registerInteriorSpot({
        id: `custom_spot_${item.id}`,
        kind,
        label: item.label || def?.label || 'Seat',
        icon: kind === 'bed' ? '🛏️' : '🪑',
        action: kind === 'bed' ? 'Rest / Nap Peacefully' : 'Sit & Start Focus',
        floor: item.floor || 1,
        object: obj,
        walkPts: [{ x: item.x + fwdX * 0.9, y: floorBase + STAND_EYE_Y, z: item.z + fwdZ * 0.9 }],
        seatEyePos: new THREE.Vector3(item.x, eyeY, item.z),
        seatYaw: Math.atan2(-fwdX, -fwdZ),
        seatPitch: kind === 'bed' ? 0.03 : -0.10
      });
    }
  }
}

async function buildActiveRoomContent(roomId, roomGroup) {
  interiorState.interactables = [];
  interiorState.walkableFloors = [];
  interiorState.editableFloorMeshes = [];
  interiorState.editableWallMeshes = [];
  interiorState.editableFurnitureList = [];
  interiorState.ceilingGroup = null;
  interiorState.builtinSeq = 0;

  if (!interiorState.roomCustomData) {
    interiorState.roomCustomData = loadRoomCustomData(roomId);
  }

  // Ensure Library Tile / Wall textures are ready if used in this room (even in My House or Cafe!)
  const usesLibFloor = Object.values(interiorState.roomCustomData.floorTiles || {}).includes('library_tile');
  const usesLibWall = Object.values(interiorState.roomCustomData.walls || {}).some((w) => w?.finish === 'library_wall');
  if (roomId === 'library' || usesLibFloor || usesLibWall) {
    await ensureLibraryTexturesLoaded();
  }

  if (roomId === 'cafe') {
    activeRoomMeta = await buildCozyCafeRoom(roomGroup);
  } else if (roomId === 'library') {
    activeRoomMeta = await buildGrandLibraryRoom(roomGroup);
  } else {
    activeRoomMeta = await buildMyHouseRoom(roomGroup);
  }

  await renderCustomPlacedFurniture(roomGroup);
  computeVistaAnchorForRoom(roomId, interiorState.buildingTarget, activeRoomMeta?.halfD || 5.0);
  refreshSelectionBoxVisual();
}

/**
 * Rebuilds the active interior room in-place after an edit or Undo while preserving
 * the player's current First-Person camera position & look angle (zero VRAM leak!).
 */
async function rebuildCurrentInteriorInPlace() {
  if (!interiorState.active || !interiorState.roomId || !interiorState.scene) return;
  const roomId = interiorState.roomId;

  clearSelectionBoxVisual();
  setEditHoverOutline(null);
  setHoveredInteriorSpot(null);

  if (interiorState.roomGroup) {
    disposeRoomGroup(interiorState.roomGroup);
  }

  const roomGroup = new THREE.Group();
  roomGroup.name = `interior-world-${roomId}`;
  interiorState.scene.add(roomGroup);
  interiorState.roomGroup = roomGroup;

  await buildActiveRoomContent(roomId, roomGroup);

  // Re-clamp FPP camera safely inside room bounds
  const bounds = interiorState.currentFloor === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
  interiorState.fpp.pos.x = THREE.MathUtils.clamp(interiorState.fpp.pos.x, bounds.minX, bounds.maxX);
  interiorState.fpp.pos.z = THREE.MathUtils.clamp(interiorState.fpp.pos.z, bounds.minZ, bounds.maxZ);
  applyFPPToCamera();

  townContext.renderer.compile(interiorState.scene, interiorState.camera);
  renderTwoPassInteriorFrame();
  syncInteriorEditUI();
}

export async function cycleMyHouseStyle() {
  if (!interiorState.active || interiorState.roomId !== 'my_house' || interiorState.transitioning) return;

  const idx = HOUSE_STYLES.indexOf(interiorState.houseStyle);
  const nextStyle = HOUSE_STYLES[(idx + 1) % HOUSE_STYLES.length];
  interiorState.houseStyle = nextStyle;
  saveHouseStyle(nextStyle);
  syncHouseStyleUI();

  interiorState.transitioning = true;
  try {
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();
    standUpFromFPPSeat();

    if (interiorState.roomGroup) disposeRoomGroup(interiorState.roomGroup);

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-my_house-${nextStyle}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    await buildActiveRoomContent('my_house', roomGroup);

    applyFPPToCamera();
    townContext.renderer.compile(interiorState.scene, interiorState.camera);
    renderTwoPassInteriorFrame();
    showToast(`🏡 Switched My House to ${HOUSE_STYLE_LABELS[nextStyle]} style!`);
  } finally {
    interiorState.transitioning = false;
  }
}

export async function enterInterior(buildingTarget) {
  const roomId = buildingTarget?.interiorId;
  if (!isEnterableInteriorId(roomId) || interiorState.transitioning) return false;

  interiorState.transitioning = true;
  try {
    ensureInteriorRendererScene();
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();
    interiorState.pressedKeys.clear();
    const extEnterPill = document.getElementById('enter-building-pill');
    if (extEnterPill) {
      extEnterPill.classList.remove('is-visible');
      extEnterPill.hidden = true;
    }
    const extBenchCard = document.getElementById('bench-focus-card');
    if (extBenchCard) {
      extBenchCard.classList.remove('is-visible');
      extBenchCard.hidden = true;
    }

    await playIrisClose();

    // Hide the player avatar mesh while indoors in First-Person Perspective so the head never blocks the camera!
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && !interiorState.active) {
      interiorState.exteriorPlayerPos.copy(playerRoot.position);
      interiorState.exteriorPlayerRotY = playerRoot.rotation.y;
    }
    if (playerRoot) {
      playerRoot.visible = false;
    }

    prepareExteriorForLiveVista(buildingTarget);

    interiorState.active = true;
    interiorState.roomId = roomId;
    interiorState.buildingTarget = buildingTarget;
    interiorState.roomCustomData = loadRoomCustomData(roomId);
    interiorState.editMode = false;
    interiorState.selectedFurnitureId = null;
    interiorState.editFurnitureSubMode = 'select';
    interiorState.pathQueue = [];
    interiorState.pendingArrivalSpot = null;
    interiorState.seatedSpot = null;
    interiorState.currentFloor = 1;

    document.body.classList.add('interior-active');

    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
      interiorState.roomGroup = null;
    }

    const roomGroup = new THREE.Group();
    roomGroup.name = `interior-world-${roomId}`;
    interiorState.scene.add(roomGroup);
    interiorState.roomGroup = roomGroup;

    await buildActiveRoomContent(roomId, roomGroup);

    // Disable exterior OrbitControls & spawn strictly at floorTopY + 1.65 standing eye level!
    if (townContext.controls) townContext.controls.enabled = false;
    const floor1Top = getFloorTopY(1);
    if (activeRoomMeta?.spawnEyePos) {
      interiorState.fpp.pos.set(
        activeRoomMeta.spawnEyePos.x,
        floor1Top + STAND_EYE_Y,
        activeRoomMeta.spawnEyePos.z
      );
      interiorState.fpp.yaw = activeRoomMeta.spawnYaw ?? 0;
      interiorState.fpp.pitch = activeRoomMeta.spawnPitch ?? -0.02;
      interiorState.fpp.targetYaw = interiorState.fpp.yaw;
      interiorState.fpp.targetPitch = interiorState.fpp.pitch;
      interiorState.fpp.autoLookActive = false;
    }

    // Set smart room defaults in Edit Mode (Library tab & Library Tile/Wall when inside Library)
    if (roomId === 'library') {
      interiorState.editFurnitureCategory = 'library';
      interiorState.editPlaceFurnitureKey = 'lib_bookshelf';
      interiorState.editFloorStyle = 'library_tile';
      interiorState.editWallFinish = 'library_wall';
    } else {
      interiorState.editFloorStyle = 'oak';
      interiorState.editWallFinish = 'cream';
    }
    applyFPPToCamera();

    townContext.renderer.compile(interiorState.scene, interiorState.camera);
    renderTwoPassInteriorFrame();

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = false;
    if (interiorState.ui.btnEditRoom) interiorState.ui.btnEditRoom.hidden = false;
    if (interiorState.ui.roomBadge) {
      interiorState.ui.roomBadge.textContent = `${buildingTarget.icon} ${buildingTarget.label}`;
      interiorState.ui.roomBadge.hidden = false;
    }
    syncHouseStyleUI();
    syncInteriorEditUI();

    return true;
  } catch (err) {
    console.error('[Interior] Safe recovery from interior entry error:', err);
    restoreExteriorAfterInterior();
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot) playerRoot.visible = true;
    interiorState.active = false;
    document.body.classList.remove('interior-active');
    if (townContext.controls) townContext.controls.enabled = true;
    return false;
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

export async function exitInteriorToTown() {
  if (!interiorState.active || interiorState.transitioning) return;

  interiorState.transitioning = true;
  try {
    setHoveredInteriorSpot(null);
    hideInteriorActionCard();
    interiorState.seatedSpot = null;
    interiorState.pressedKeys.clear();

    await playIrisClose();

    // Restore player avatar visibility & return right outside the building's front door
    const playerRoot = window.SunrailPlayer?.playerState?.root;
    if (playerRoot && townContext.scene) {
      if (playerRoot.parent !== townContext.scene) townContext.scene.add(playerRoot);
      playerRoot.visible = true;
      if (interiorState.buildingTarget?.entryPos) {
        playerRoot.position.copy(interiorState.buildingTarget.entryPos);
        const fp = interiorState.buildingTarget.facePos;
        if (fp) {
          playerRoot.rotation.y = Math.atan2(playerRoot.position.x - fp.x, playerRoot.position.z - fp.z);
        }
      } else {
        playerRoot.position.copy(interiorState.exteriorPlayerPos);
        playerRoot.rotation.y = interiorState.exteriorPlayerRotY;
      }
    }

    if (interiorState.roomGroup) {
      disposeRoomGroup(interiorState.roomGroup);
      interiorState.roomGroup = null;
    }

    if (townContext.controls) townContext.controls.enabled = true;

    setInteriorEditMode(false);
    clearSelectionBoxVisual();
    setEditHoverOutline(null);
    hidePlacementMarker();

    if (interiorState.ui.btnOutside) interiorState.ui.btnOutside.hidden = true;
    if (interiorState.ui.btnEditRoom) interiorState.ui.btnEditRoom.hidden = true;
    if (interiorState.ui.roomBadge) interiorState.ui.roomBadge.hidden = true;
    if (interiorState.ui.btnHouseStyle) interiorState.ui.btnHouseStyle.hidden = true;

    interiorState.active = false;
    interiorState.roomId = null;
    interiorState.roomCustomData = null;
    interiorState.interactables = [];
    interiorState.walkableFloors = [];
    interiorState.editableFloorMeshes = [];
    interiorState.editableWallMeshes = [];
    interiorState.editableFurnitureList = [];
    interiorState.ceilingGroup = null;
    interiorState.pathQueue = [];
    document.body.classList.remove('interior-active');

    restoreExteriorAfterInterior();
  } finally {
    await playIrisOpen();
    interiorState.transitioning = false;
  }
}

/* =========================================================
   First-Person Interaction: Hover, Click-to-Glide, Seats & Focus Card
   ========================================================= */

function ensureInteriorRings() {
  if (!interiorState.scene) return;
  if (!interiorState.hoverRing) {
    const geo = new THREE.RingGeometry(0.5, 0.68, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffdf70,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    ring.renderOrder = 60;
    interiorState.scene.add(ring);
    interiorState.hoverRing = ring;
  }
  if (!interiorState.floorClickRing) {
    const geo = new THREE.RingGeometry(0.22, 0.36, 20);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x67f2b4,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    ring.renderOrder = 55;
    interiorState.scene.add(ring);
    interiorState.floorClickRing = ring;
  }
}

function pulseFloorClickRing(x, y, z) {
  ensureInteriorRings();
  const ring = interiorState.floorClickRing;
  if (!ring) return;
  ring.position.set(x, y + 0.025, z);
  ring.scale.set(0.7, 1, 0.7);
  ring.material.opacity = 0.9;
  ring.visible = true;
  interiorState.floorClickAge = 0;
}

function setHoveredInteriorSpot(spot) {
  interiorState.hoveredSpot = spot || null;
  const domEl = townContext.renderer?.domElement;
  if (domEl && interiorState.active && !interiorState.pointerDragged) {
    domEl.style.cursor = spot ? 'pointer' : 'grab';
  }

  ensureInteriorRings();
  const ring = interiorState.hoverRing;
  const tag = interiorState.ui.hoverTag;
  if (!spot) {
    if (ring) ring.visible = false;
    if (tag) tag.hidden = true;
    return;
  }

  if (ring) {
    if (ring.parent !== interiorState.scene) interiorState.scene.add(ring);
    const radius = Math.max(spot.size.x, spot.size.z) * 0.58 + 0.3;
    ring.scale.set(radius, 1, radius);
    ring.position.set(spot.center.x, spot.box.min.y + 0.035, spot.center.z);
    ring.visible = true;
  }

  if (tag && interiorState.camera) {
    if (interiorState.ui.hoverTitle) interiorState.ui.hoverTitle.textContent = `${spot.icon} ${spot.label}`;
    if (interiorState.ui.hoverSub) interiorState.ui.hoverSub.textContent = spot.action;
    tag.hidden = false;

    tmpVec.set(spot.center.x, spot.box.max.y + 0.38, spot.center.z).project(interiorState.camera);
    if (tmpVec.z > 1) {
      tag.style.opacity = '0';
    } else {
      const x = (tmpVec.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-tmpVec.y * 0.5 + 0.5) * window.innerHeight;
      tag.style.opacity = '1';
      tag.style.left = `${Math.min(window.innerWidth - 90, Math.max(90, x))}px`;
      tag.style.top = `${Math.min(window.innerHeight - 60, Math.max(66, y))}px`;
    }
  }
}

function standUpFromFPPSeat() {
  if (!interiorState.seatedSpot) return;
  const prev = interiorState.seatedSpot.spot;
  interiorState.seatedSpot = null;
  hideInteriorActionCard();

  const floorBase = (prev?.floor === 2) ? LIBRARY_MEZZ_Y : 0;
  if (prev?.walkPts?.length) {
    const exitPt = prev.walkPts[prev.walkPts.length - 1];
    interiorState.pathQueue = [new THREE.Vector3(exitPt.x, floorBase + STAND_EYE_Y, exitPt.z)];
    interiorState.pendingArrivalSpot = null;
  } else {
    interiorState.fpp.pos.y = floorBase + STAND_EYE_Y;
  }
}

function showInteriorActionCard(spot) {
  interiorState.activeActionSpot = spot;
  const card = interiorState.ui.actionCard;
  if (!card) return;
  if (interiorState.ui.actionTitle) interiorState.ui.actionTitle.textContent = `${spot.icon} ${spot.label}`;

  const isBed = spot.kind === 'bed';
  const presetsWrap = card.querySelector('.bench-focus-presets');
  if (presetsWrap) presetsWrap.hidden = isBed;

  if (interiorState.ui.actionPrimaryLabel) {
    interiorState.ui.actionPrimaryLabel.textContent = isBed ? 'Rest Peacefully' : 'Start Focus';
  }
  if (interiorState.ui.actionPrimaryIcon) {
    interiorState.ui.actionPrimaryIcon.textContent = isBed ? '💤' : '⏱';
  }

  card.querySelectorAll('.interior-preset-btn').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.preset === gameState.selectedPreset);
  });

  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('is-visible'));
}

function hideInteriorActionCard() {
  interiorState.activeActionSpot = null;
  const card = interiorState.ui.actionCard;
  if (!card) return;
  card.classList.remove('is-visible');
  card.hidden = true;
}

function appendStairWaypointsIfNeeded(waypoints, targetFloor) {
  if (interiorState.roomId !== 'library' || targetFloor === interiorState.currentFloor || !activeRoomMeta?.stairClimbPts) {
    return;
  }
  const climb = activeRoomMeta.stairClimbPts;
  if (targetFloor === 2) waypoints.push(climb[0].clone(), climb[1].clone(), climb[2].clone());
  else waypoints.push(climb[2].clone(), climb[1].clone(), climb[0].clone());
}

function glideToInteriorSpot(spot) {
  if (!spot) return;
  hideInteriorActionCard();

  if (interiorState.seatedSpot) {
    if (interiorState.seatedSpot.spot.id === spot.id) {
      showInteriorActionCard(spot);
      return;
    }
    interiorState.seatedSpot = null;
  }

  const targetFloor = spot.kind === 'stairs'
    ? (interiorState.currentFloor === 1 ? 2 : 1)
    : (spot.floor || 1);

  const waypoints = [];
  appendStairWaypointsIfNeeded(waypoints, targetFloor);

  if (spot.kind !== 'stairs' && Array.isArray(spot.walkPts)) {
    for (const pt of spot.walkPts) {
      waypoints.push(new THREE.Vector3(pt.x, pt.y, pt.z));
    }
  }
  if ((spot.kind === 'seat' || spot.kind === 'bed') && spot.seatEyePos) {
    waypoints.push(spot.seatEyePos.clone());
  }

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = spot;
  interiorState.fpp.autoLookActive = true;
}

function glideToFloorPoint(point, floorEntry) {
  if (!point || !floorEntry) return;
  hideInteriorActionCard();
  interiorState.seatedSpot = null;

  const bounds = floorEntry.floor === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
  const clampedX = THREE.MathUtils.clamp(point.x, bounds.minX, bounds.maxX);
  const clampedZ = THREE.MathUtils.clamp(point.z, bounds.minZ, bounds.maxZ);

  const waypoints = [];
  appendStairWaypointsIfNeeded(waypoints, floorEntry.floor);
  waypoints.push(new THREE.Vector3(clampedX, floorEntry.eyeY, clampedZ));

  interiorState.pathQueue = waypoints;
  interiorState.pendingArrivalSpot = { kind: 'floor', floor: floorEntry.floor };
  interiorState.fpp.autoLookActive = false;
  pulseFloorClickRing(clampedX, floorEntry.eyeY - STAND_EYE_Y, clampedZ);
}

function onInteriorArriveAtSpot(spot) {
  if (!spot) return;

  if (spot.kind === 'floor') {
    interiorState.currentFloor = spot.floor || 1;
    return;
  }
  if (spot.kind === 'exit') {
    exitInteriorToTown();
    return;
  }
  if (spot.kind === 'stairs') {
    interiorState.currentFloor = interiorState.currentFloor === 1 ? 2 : 1;
    interiorState.fpp.targetYaw = 0;
    interiorState.fpp.targetPitch = -0.05;
    interiorState.fpp.autoLookActive = true;
    return;
  }
  if (spot.kind === 'seat' || spot.kind === 'bed') {
    interiorState.currentFloor = spot.floor || 1;
    interiorState.seatedSpot = { kind: spot.kind, spot };
    if (spot.seatEyePos) interiorState.fpp.pos.copy(spot.seatEyePos);
    if (typeof spot.seatYaw === 'number') interiorState.fpp.targetYaw = spot.seatYaw;
    if (typeof spot.seatPitch === 'number') interiorState.fpp.targetPitch = spot.seatPitch;
    interiorState.fpp.autoLookActive = true;
    showInteriorActionCard(spot);
  }
}

function raycastInteriorSpot(clientX, clientY) {
  if (!interiorState.active || !interiorState.camera || interiorState.interactables.length === 0) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, interiorState.camera);

  const roots = interiorState.interactables.map((s) => s.object);
  const hits = raycaster.intersectObjects(roots, true);
  for (const h of hits) {
    let cur = h.object;
    while (cur) {
      const found = interiorState.interactables.find((s) => s.object === cur);
      if (found) return found;
      cur = cur.parent;
    }
  }

  let best = null;
  let bestDistSq = Infinity;
  const camPos = interiorState.camera.position;
  for (const s of interiorState.interactables) {
    tmpBox.copy(s.box).expandByScalar(0.24);
    if (raycaster.ray.intersectBox(tmpBox, tmpVec2)) {
      const dSq = camPos.distanceToSquared(tmpVec2);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = s;
      }
    }
  }
  return best;
}

function raycastWalkableFloor(clientX, clientY) {
  if (!interiorState.active || !interiorState.camera || interiorState.walkableFloors.length === 0) return null;
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, interiorState.camera);

  const meshes = interiorState.walkableFloors.map((f) => f.mesh);
  const hits = raycaster.intersectObjects(meshes, false);
  if (hits.length === 0) return null;

  const first = hits[0];
  const entry = interiorState.walkableFloors.find((f) => f.mesh === first.object);
  return entry ? { point: first.point, entry } : null;
}

/* =========================================================
   Per-Frame First-Person Update (Head Look, WASD, Glide & Two-Pass Render)
   ========================================================= */

function shortestAngleDelta(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updateInterior(delta) {
  if (!interiorState.active || interiorState.transitioning || !interiorState.scene || !interiorState.camera || !townContext.renderer) {
    return;
  }

  const dt = Math.min(delta, 0.05);
  const fpp = interiorState.fpp;

  // 1. Animate floor click ring
  if (interiorState.floorClickRing?.visible) {
    interiorState.floorClickAge += dt;
    const t = Math.min(1, interiorState.floorClickAge / 0.55);
    const sc = 0.7 + t * 1.1;
    interiorState.floorClickRing.scale.set(sc, 1, sc);
    interiorState.floorClickRing.material.opacity = (1 - t) * 0.85;
    if (t >= 1) interiorState.floorClickRing.visible = false;
  }

  // 2. WASD / Arrow Keys First-Person Walking with Strict Room Wall Collision Bounds
  const keys = interiorState.pressedKeys;
  const fwdInput = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const sideInput = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);

  let isMoving = false;
  if ((fwdInput !== 0 || sideInput !== 0) && !document.body.classList.contains('focus-active')) {
    // Cancel active auto-glide or smoothly stand up from seat when walking manually
    if (interiorState.seatedSpot) {
      interiorState.seatedSpot = null;
      hideInteriorActionCard();
    }
    interiorState.pathQueue = [];
    interiorState.pendingArrivalSpot = null;
    fpp.autoLookActive = false;

    const fwdX = -Math.sin(fpp.yaw);
    const fwdZ = -Math.cos(fpp.yaw);
    const rightX = Math.cos(fpp.yaw);
    const rightZ = -Math.sin(fpp.yaw);

    let mvX = fwdX * fwdInput + rightX * sideInput;
    let mvZ = fwdZ * fwdInput + rightZ * sideInput;
    const mvLen = Math.hypot(mvX, mvZ) || 1;
    mvX /= mvLen;
    mvZ /= mvLen;

    const bounds = interiorState.currentFloor === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
    const floorEyeY = (interiorState.currentFloor === 2 ? LIBRARY_MEZZ_Y : 0) + STAND_EYE_Y;

    fpp.pos.x = THREE.MathUtils.clamp(fpp.pos.x + mvX * FPP_WASD_SPEED * dt, bounds.minX, bounds.maxX);
    fpp.pos.z = THREE.MathUtils.clamp(fpp.pos.z + mvZ * FPP_WASD_SPEED * dt, bounds.minZ, bounds.maxZ);
    fpp.pos.y = THREE.MathUtils.lerp(fpp.pos.y, floorEyeY, Math.min(1, dt * 10));
    isMoving = true;
  }

  // 3. Smooth Click-to-Glide Waypoint Navigation (Stairs, Seats, Desks, Bed, Floor Spots)
  if (interiorState.pathQueue.length > 0) {
    const wp = interiorState.pathQueue[0];
    const dx = wp.x - fpp.pos.x;
    const dy = wp.y - fpp.pos.y;
    const dz = wp.z - fpp.pos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist <= 0.14) {
      fpp.pos.copy(wp);
      interiorState.currentFloor = wp.y > (LIBRARY_MEZZ_Y + 0.5) ? 2 : 1;
      interiorState.pathQueue.shift();
      if (interiorState.pathQueue.length === 0) {
        const arrived = interiorState.pendingArrivalSpot;
        interiorState.pendingArrivalSpot = null;
        onInteriorArriveAtSpot(arrived);
      }
    } else {
      const step = Math.min(dist, FPP_GLIDE_SPEED * dt);
      fpp.pos.x += (dx / dist) * step;
      fpp.pos.y += (dy / dist) * step;
      fpp.pos.z += (dz / dist) * step;
      isMoving = true;
    }
  }

  // 4. Smooth Head-Look Damping & Strict Above-Floor Camera Clamp (NEVER clips below floorTopY + 0.35!)
  fpp.targetPitch = THREE.MathUtils.clamp(fpp.targetPitch, -MAX_DOWN_PITCH_RAD, MAX_UP_PITCH_RAD);
  const lookSmooth = fpp.autoLookActive ? Math.min(1, dt * 5.2) : Math.min(1, dt * 16);
  fpp.yaw += shortestAngleDelta(fpp.yaw, fpp.targetYaw) * lookSmooth;
  fpp.pitch = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(fpp.pitch, fpp.targetPitch, lookSmooth),
    -MAX_DOWN_PITCH_RAD,
    MAX_UP_PITCH_RAD
  );
  if (fpp.autoLookActive && Math.abs(shortestAngleDelta(fpp.yaw, fpp.targetYaw)) < 0.01 && Math.abs(fpp.pitch - fpp.targetPitch) < 0.01) {
    fpp.autoLookActive = false;
  }

  // Subtle gentle first-person head bob while walking (zero bob when seated or standing still)
  let bobY = 0;
  if (isMoving && !interiorState.seatedSpot) {
    fpp.stepPhase += dt * 9.5;
    bobY = Math.sin(fpp.stepPhase) * 0.032;
  }

  // Enforce strict minimum Y above the current floor surface (floorTopY + 0.35)
  const clampedCamY = clampEyeHeightAboveFloor(fpp.pos.y + bobY, interiorState.currentFloor);
  fpp.pos.y = clampEyeHeightAboveFloor(fpp.pos.y, interiorState.currentFloor);

  interiorState.camera.position.set(fpp.pos.x, clampedCamY, fpp.pos.z);
  interiorState.camera.rotation.set(fpp.pitch, fpp.yaw, 0, 'YXZ');
  interiorState.camera.updateMatrixWorld(true);

  renderTwoPassInteriorFrame();
}

/* =========================================================
   UI, Mouse/Touch Drag-to-Look & WASD Event Binding
   ========================================================= */

function showToast(msg) {
  const toast = document.getElementById('session-toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => { toast.hidden = true; }, 280);
  }, 2800);
}

/* =========================================================
   Interior Edit Mode Visuals (Selection Box, Hover Outline, Placement Marker)
   ========================================================= */

function clearSelectionBoxVisual() {
  if (interiorState.selectionBoxHelper && interiorState.scene) {
    interiorState.scene.remove(interiorState.selectionBoxHelper);
    interiorState.selectionBoxHelper.geometry?.dispose();
    interiorState.selectionBoxHelper.material?.dispose();
    interiorState.selectionBoxHelper = null;
  }
}

function refreshSelectionBoxVisual() {
  clearSelectionBoxVisual();
  if (!interiorState.editMode || interiorState.editTab !== 'furniture' || !interiorState.selectedFurnitureId || !interiorState.scene) {
    return;
  }
  const rec = interiorState.editableFurnitureList.find((f) => f.id === interiorState.selectedFurnitureId);
  if (!rec?.object) {
    interiorState.selectedFurnitureId = null;
    return;
  }
  const helper = new THREE.BoxHelper(rec.object, 0xffe066);
  helper.renderOrder = 70;
  interiorState.scene.add(helper);
  interiorState.selectionBoxHelper = helper;
}

function ensureEditHoverOutline() {
  if (interiorState.editHoverOutline && interiorState.editHoverOutline.parent === interiorState.scene) {
    return interiorState.editHoverOutline;
  }
  if (!interiorState.scene) return null;

  const edgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
  const mat = new THREE.LineBasicMaterial({ color: 0x67f2b4, transparent: true, opacity: 0.95, depthWrite: false });
  const box = new THREE.LineSegments(edgesGeo, mat);
  box.visible = false;
  box.renderOrder = 68;
  interiorState.scene.add(box);
  interiorState.editHoverOutline = box;
  return box;
}

function setEditHoverOutline(spec) {
  const outline = ensureEditHoverOutline();
  if (!outline) return;
  if (!spec) {
    outline.visible = false;
    return;
  }
  outline.position.set(spec.x, spec.y, spec.z);
  outline.rotation.set(0, spec.rotY || 0, 0);
  outline.scale.set(spec.sx, spec.sy, spec.sz);
  outline.material.color.setHex(spec.color || 0x67f2b4);
  outline.visible = true;
}

function ensurePlacementMarker() {
  if (interiorState.placementMarker && interiorState.placementMarker.parent === interiorState.scene) {
    return interiorState.placementMarker;
  }
  if (!interiorState.scene) return null;

  const group = new THREE.Group();
  const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x67f2b4, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, ringMat);

  // Facing direction arrow
  const arrowGeo = new THREE.ConeGeometry(0.14, 0.34, 4);
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95 });
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(0, 0.08, 0.56);

  group.add(ring, arrow);
  group.visible = false;
  group.renderOrder = 66;
  interiorState.scene.add(group);
  interiorState.placementMarker = group;
  return group;
}

function hidePlacementMarker() {
  if (interiorState.placementMarker) {
    interiorState.placementMarker.visible = false;
  }
}

/* =========================================================
   Interior Edit Mode Actions, Undo & Reset Default
   ========================================================= */

export function setInteriorEditMode(enabled) {
  const next = Boolean(enabled) && interiorState.active;
  interiorState.editMode = next;
  if (next) {
    hideInteriorActionCard();
    setHoveredInteriorSpot(null);
    if (interiorState.seatedSpot) standUpFromFPPSeat();
    populateInteriorEditBarControls();
  } else {
    interiorState.selectedFurnitureId = null;
    interiorState.editFurnitureSubMode = 'select';
    clearSelectionBoxVisual();
    setEditHoverOutline(null);
    hidePlacementMarker();
  }
  syncInteriorEditUI();
}

export async function undoInteriorEdit() {
  if (!interiorState.active || interiorState.transitioning) return false;
  const stack = getRoomUndoStack(interiorState.roomId);
  if (stack.length === 0) return false;

  const prev = stack.pop();
  interiorState.roomCustomData = cloneRoomCustomData(prev.snapshot);
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  showToast(`↩ Undid: ${prev.label}`);
  return true;
}

export async function resetInteriorRoomToDefault() {
  if (!interiorState.active || interiorState.transitioning) return;
  pushUndoSnapshot('Reset Default');
  interiorState.roomCustomData = createEmptyRoomCustomData();
  interiorState.selectedFurnitureId = null;
  interiorState.editFurnitureSubMode = 'select';
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  showToast('🔄 Room reset to default layout (Ctrl+Z to undo)');
}

async function applyFloorTileEdit(tileKey, styleKey) {
  if (styleKey === 'library_tile') await ensureLibraryTexturesLoaded();
  pushUndoSnapshot('Floor Tile');
  interiorState.roomCustomData.floorTiles[tileKey] = styleKey;
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
}

async function applyFloorStyleToAll(styleKey) {
  if (styleKey === 'library_tile') await ensureLibraryTexturesLoaded();
  pushUndoSnapshot('Paint All Floors');
  for (const tile of interiorState.editableFloorMeshes) {
    interiorState.roomCustomData.floorTiles[tile.key] = styleKey;
  }
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  const label = FLOOR_STYLE_PALETTE.find((f) => f.key === styleKey)?.label || styleKey;
  showToast(`🪵 Applied ${label} to all floor tiles`);
}

async function applyWallSegmentEdit(wallKey, wallType, wallFinish) {
  if (wallFinish === 'library_wall') await ensureLibraryTexturesLoaded();
  pushUndoSnapshot('Wall Edit');
  interiorState.roomCustomData.walls[wallKey] = {
    type: wallType,
    finish: wallFinish
  };
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
}

async function applyWallFinishToAll(wallFinish) {
  if (wallFinish === 'library_wall') await ensureLibraryTexturesLoaded();
  pushUndoSnapshot('Paint All Walls');
  for (const seg of interiorState.editableWallMeshes) {
    const existing = interiorState.roomCustomData.walls[seg.key];
    interiorState.roomCustomData.walls[seg.key] = {
      type: existing?.type || seg.defaultType,
      finish: wallFinish
    };
  }
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  const label = WALL_FINISH_PALETTE.find((w) => w.key === wallFinish)?.label || wallFinish;
  showToast(`🎨 Applied ${label} to all walls`);
}

async function applyCeilingStyleEdit(styleKey) {
  pushUndoSnapshot('Ceiling Style');
  interiorState.roomCustomData.ceilingStyle = styleKey;
  interiorState.roomCustomData.ceilingVisible = true;
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
}

function toggleCeilingVisibilityEdit() {
  pushUndoSnapshot('Toggle Ceiling');
  const nextVis = interiorState.roomCustomData.ceilingVisible === false;
  interiorState.roomCustomData.ceilingVisible = nextVis;
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  if (interiorState.ceilingGroup) {
    interiorState.ceilingGroup.visible = nextVis;
  }
  syncInteriorEditUI();
  renderTwoPassInteriorFrame();
}

function snapTabletopCoord(v) {
  return Math.round(v / TABLETOP_GRID_SNAP) * TABLETOP_GRID_SNAP;
}

/**
 * Raycasts against BOTH already-placed table/desk/cabinet top surfaces AND the interior floor!
 * When hovering over a table/desk while placing or moving a stackable prop, snaps cleanly onto
 * the table's exact top surface (`bbox.max.y`) instead of sinking through to the floor.
 */
function raycastPlacementSurface(clientX, clientY, { allowSurfaceStacking = true, excludeFurnitureId = null } = {}) {
  if (!interiorState.camera) return null;
  setRayFromPointer(clientX, clientY);

  // 1. Raycast against stackable support furniture (tables, desks, cabinets, counters) first!
  if (allowSurfaceStacking && interiorState.editableFurnitureList.length > 0) {
    const supportItems = interiorState.editableFurnitureList.filter(
      (f) => f.isSupportSurface && f.id !== excludeFurnitureId && f.object?.visible
    );
    if (supportItems.length > 0) {
      const supportRoots = supportItems.map((f) => f.object);
      const hits = raycaster.intersectObjects(supportRoots, true);

      let matchedSupport = null;
      let hitPt = null;
      for (const h of hits) {
        let cur = h.object;
        while (cur) {
          const found = supportItems.find((f) => f.object === cur);
          if (found) {
            matchedSupport = found;
            hitPt = h.point;
            break;
          }
          cur = cur.parent;
        }
        if (matchedSupport) break;
      }

      // Expanded bounding-box ray fallback so thin tabletops are effortless to target
      if (!matchedSupport) {
        let bestDistSq = Infinity;
        const camPos = interiorState.camera.position;
        for (const f of supportItems) {
          tmpBox.setFromObject(f.object);
          if (tmpBox.isEmpty()) continue;
          if (raycaster.ray.intersectBox(tmpBox, tmpVec2)) {
            const dSq = camPos.distanceToSquared(tmpVec2);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              matchedSupport = f;
              hitPt = tmpVec2.clone();
            }
          }
        }
      }

      if (matchedSupport && hitPt) {
        tmpBox.setFromObject(matchedSupport.object);
        if (!tmpBox.isEmpty()) {
          const pad = 0.08;
          const minX = tmpBox.min.x + pad;
          const maxX = tmpBox.max.x - pad;
          const minZ = tmpBox.min.z + pad;
          const maxZ = tmpBox.max.z - pad;
          const sx = minX < maxX ? THREE.MathUtils.clamp(snapTabletopCoord(hitPt.x), minX, maxX) : (tmpBox.min.x + tmpBox.max.x) * 0.5;
          const sz = minZ < maxZ ? THREE.MathUtils.clamp(snapTabletopCoord(hitPt.z), minZ, maxZ) : (tmpBox.min.z + tmpBox.max.z) * 0.5;
          return {
            point: new THREE.Vector3(sx, tmpBox.max.y, sz),
            floor: matchedSupport.floor || 1,
            onSurface: true,
            surfaceLabel: matchedSupport.label
          };
        }
      }
    }
  }

  // 2. Fallback to interior floor (Ground Floor or Library 2nd-Floor Mezzanine)
  const floorHit = raycastWalkableFloor(clientX, clientY);
  if (!floorHit) return null;
  const floorNum = floorHit.entry.floor;
  const bounds = floorNum === 2 ? interiorState.mezzBounds : interiorState.roomBounds;
  const sx = THREE.MathUtils.clamp(snapCoord(floorHit.point.x), bounds.minX, bounds.maxX);
  const sz = THREE.MathUtils.clamp(snapCoord(floorHit.point.z), bounds.minZ, bounds.maxZ);
  const floorBase = getFloorTopY(floorNum);

  return {
    point: new THREE.Vector3(sx, floorBase, sz),
    floor: floorNum,
    onSurface: false,
    surfaceLabel: null
  };
}

function canPaletteItemStackOnTable(def) {
  if (!def || def.isRug || def.kind === 'bed' || def.kind === 'seat') return false;
  return !NO_STACK_ON_TABLE_REGEX.test(`${def.path || ''} ${def.key || ''} ${def.label || ''}`);
}

async function placeNewCustomFurniture(paletteKey, surfaceHit) {
  const def = INTERIOR_FURNITURE_PALETTE.find((p) => p.key === paletteKey);
  if (!def || !surfaceHit?.point) return;

  const floorBase = getFloorTopY(surfaceHit.floor);
  const finalY = def.isRug ? (floorBase + 0.012) : surfaceHit.point.y;
  const placeScale = THREE.MathUtils.clamp(interiorState.editPlaceScale || 1.0, MIN_FURN_SCALE, MAX_FURN_SCALE);

  pushUndoSnapshot(`Place ${def.label}`);
  const newId = `cf_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  interiorState.roomCustomData.customFurniture.push({
    id: newId,
    paletteKey: def.key,
    label: def.label,
    path: def.path,
    kind: def.kind || 'prop',
    isRug: Boolean(def.isRug),
    width: def.width || null,
    height: def.height || 0.85,
    scale: placeScale,
    lampGlow: Boolean(def.lampGlow),
    floor: surfaceHit.floor,
    x: surfaceHit.point.x,
    y: finalY,
    z: surfaceHit.point.z,
    rotY: interiorState.editPlaceRotY
  });
  interiorState.selectedFurnitureId = newId;
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  if (surfaceHit.onSurface) {
    showToast(`✨ Placed ${def.label} on top of ${surfaceHit.surfaceLabel}`);
  }
}

async function moveSelectedFurnitureTo(surfaceHit) {
  const selId = interiorState.selectedFurnitureId;
  if (!selId || !surfaceHit?.point) return;
  const rec = interiorState.editableFurnitureList.find((f) => f.id === selId);
  if (!rec) return;

  const floorBase = getFloorTopY(surfaceHit.floor);
  const newY = rec.isRug ? (floorBase + 0.012) : surfaceHit.point.y;

  pushUndoSnapshot(`Move ${rec.label}`);
  if (rec.isCustom) {
    const entry = interiorState.roomCustomData.customFurniture.find((c) => c.id === selId);
    if (entry) {
      entry.floor = surfaceHit.floor;
      entry.x = surfaceHit.point.x;
      entry.y = newY;
      entry.z = surfaceHit.point.z;
    }
  } else {
    const prevOv = interiorState.roomCustomData.furnitureOverrides[selId] || {};
    interiorState.roomCustomData.furnitureOverrides[selId] = {
      ...prevOv,
      x: surfaceHit.point.x,
      y: newY,
      z: surfaceHit.point.z,
      rotY: typeof prevOv.rotY === 'number' ? prevOv.rotY : rec.rotY,
      scale: typeof prevOv.scale === 'number' ? prevOv.scale : (rec.scale ?? 1.0)
    };
  }

  interiorState.editFurnitureSubMode = 'select';
  hidePlacementMarker();
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  if (surfaceHit.onSurface) {
    showToast(`✨ Moved ${rec.label} onto ${surfaceHit.surfaceLabel}`);
  }
}

async function scaleSelectedFurniture(deltaStep) {
  if (interiorState.editFurnitureSubMode === 'place') {
    const next = Math.round(THREE.MathUtils.clamp((interiorState.editPlaceScale || 1.0) + deltaStep, MIN_FURN_SCALE, MAX_FURN_SCALE) * 100) / 100;
    interiorState.editPlaceScale = next;
    syncInteriorEditUI();
    showToast(`📐 Placement size: ${next.toFixed(2)}×`);
    return;
  }

  const selId = interiorState.selectedFurnitureId;
  if (!selId) return;
  const rec = interiorState.editableFurnitureList.find((f) => f.id === selId);
  if (!rec) return;

  const curScale = typeof rec.scale === 'number' ? rec.scale : 1.0;
  const nextScale = Math.round(THREE.MathUtils.clamp(curScale + deltaStep, MIN_FURN_SCALE, MAX_FURN_SCALE) * 100) / 100;
  if (Math.abs(nextScale - curScale) < 0.005) return;

  pushUndoSnapshot(`Resize ${rec.label}`);
  if (rec.isCustom) {
    const entry = interiorState.roomCustomData.customFurniture.find((c) => c.id === selId);
    if (entry) entry.scale = nextScale;
  } else {
    const prevOv = interiorState.roomCustomData.furnitureOverrides[selId] || {};
    interiorState.roomCustomData.furnitureOverrides[selId] = {
      ...prevOv,
      x: typeof prevOv.x === 'number' ? prevOv.x : rec.x,
      y: typeof prevOv.y === 'number' ? prevOv.y : rec.y,
      z: typeof prevOv.z === 'number' ? prevOv.z : rec.z,
      rotY: typeof prevOv.rotY === 'number' ? prevOv.rotY : rec.rotY,
      scale: nextScale
    };
  }
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  showToast(`📐 ${rec.label}: ${nextScale.toFixed(2)}×`);
}

async function rotateSelectedOrPreview(deltaRad = Math.PI / 2) {
  if (interiorState.editFurnitureSubMode === 'place') {
    interiorState.editPlaceRotY = (interiorState.editPlaceRotY + deltaRad) % (Math.PI * 2);
    if (interiorState.placementMarker) {
      interiorState.placementMarker.rotation.y = interiorState.editPlaceRotY;
    }
    showToast(`↻ Placement angle: ${Math.round(((interiorState.editPlaceRotY * 180) / Math.PI + 360) % 360)}°`);
    return;
  }

  const selId = interiorState.selectedFurnitureId;
  if (!selId) return;
  const rec = interiorState.editableFurnitureList.find((f) => f.id === selId);
  if (!rec) return;

  pushUndoSnapshot(`Rotate ${rec.label}`);
  const nextRot = (rec.rotY + deltaRad) % (Math.PI * 2);
  if (rec.isCustom) {
    const entry = interiorState.roomCustomData.customFurniture.find((c) => c.id === selId);
    if (entry) entry.rotY = nextRot;
  } else {
    const prevOv = interiorState.roomCustomData.furnitureOverrides[selId] || {};
    interiorState.roomCustomData.furnitureOverrides[selId] = {
      ...prevOv,
      x: typeof prevOv.x === 'number' ? prevOv.x : rec.x,
      y: typeof prevOv.y === 'number' ? prevOv.y : rec.y,
      z: typeof prevOv.z === 'number' ? prevOv.z : rec.z,
      rotY: nextRot
    };
  }
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
}

async function deleteSelectedFurniture() {
  const selId = interiorState.selectedFurnitureId;
  if (!selId) return;
  const rec = interiorState.editableFurnitureList.find((f) => f.id === selId);
  if (!rec) return;

  pushUndoSnapshot(`Delete ${rec.label}`);
  if (rec.isCustom) {
    interiorState.roomCustomData.customFurniture = interiorState.roomCustomData.customFurniture.filter((c) => c.id !== selId);
  } else {
    interiorState.roomCustomData.furnitureOverrides[selId] = { deleted: true };
  }
  interiorState.selectedFurnitureId = null;
  interiorState.editFurnitureSubMode = 'select';
  saveRoomCustomData(interiorState.roomId, interiorState.roomCustomData);
  await rebuildCurrentInteriorInPlace();
  showToast(`🗑️ Deleted ${rec.label} (Ctrl+Z to undo)`);
}

/* =========================================================
   Interior Edit Mode Raycasters (Floor Tiles, Wall Segments, Furniture)
   ========================================================= */

function setRayFromPointer(clientX, clientY) {
  const rect = townContext.renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, interiorState.camera);
}

function raycastEditableFloorTile(clientX, clientY) {
  if (!interiorState.camera || interiorState.editableFloorMeshes.length === 0) return null;
  setRayFromPointer(clientX, clientY);
  const hits = raycaster.intersectObjects(interiorState.editableFloorMeshes.map((f) => f.mesh), false);
  if (hits.length === 0) return null;
  return interiorState.editableFloorMeshes.find((f) => f.mesh === hits[0].object) || null;
}

function raycastEditableWallSegment(clientX, clientY) {
  if (!interiorState.camera || interiorState.editableWallMeshes.length === 0) return null;
  setRayFromPointer(clientX, clientY);
  const hits = raycaster.intersectObjects(interiorState.editableWallMeshes.map((w) => w.mesh), false);
  if (hits.length === 0) return null;
  return interiorState.editableWallMeshes.find((w) => w.mesh === hits[0].object) || null;
}

function raycastEditableFurniture(clientX, clientY) {
  if (!interiorState.camera || interiorState.editableFurnitureList.length === 0) return null;
  setRayFromPointer(clientX, clientY);
  const roots = interiorState.editableFurnitureList.map((f) => f.object);
  const hits = raycaster.intersectObjects(roots, true);
  for (const h of hits) {
    let cur = h.object;
    while (cur) {
      const found = interiorState.editableFurnitureList.find((f) => f.object === cur);
      if (found) return found;
      cur = cur.parent;
    }
  }
  return null;
}

function handleInteriorEditHover(clientX, clientY) {
  const tab = interiorState.editTab;

  if (tab === 'floor') {
    hidePlacementMarker();
    const tile = raycastEditableFloorTile(clientX, clientY);
    if (tile) {
      setEditHoverOutline({ x: tile.x, y: tile.y + 0.04, z: tile.z, sx: 1.96, sy: 0.06, sz: 1.96, color: 0x67f2b4 });
    } else {
      setEditHoverOutline(null);
    }
    return;
  }

  if (tab === 'walls') {
    hidePlacementMarker();
    const seg = raycastEditableWallSegment(clientX, clientY);
    if (seg) {
      setEditHoverOutline({
        x: seg.x, y: seg.y + WALL_HEIGHT * 0.5, z: seg.z,
        rotY: seg.rotY, sx: 1.98, sy: WALL_HEIGHT - 0.04, sz: 0.34, color: 0xffe066
      });
    } else {
      setEditHoverOutline(null);
    }
    return;
  }

  if (tab === 'furniture') {
    setEditHoverOutline(null);
    if (interiorState.editFurnitureSubMode === 'place' || interiorState.editFurnitureSubMode === 'move') {
      const isPlace = interiorState.editFurnitureSubMode === 'place';
      const activeDef = isPlace
        ? INTERIOR_FURNITURE_PALETTE.find((p) => p.key === interiorState.editPlaceFurnitureKey)
        : null;
      const moveRec = !isPlace
        ? interiorState.editableFurnitureList.find((f) => f.id === interiorState.selectedFurnitureId)
        : null;
      const allowStack = isPlace ? canPaletteItemStackOnTable(activeDef) : Boolean(moveRec?.canStackOnTable);

      const surfaceHit = raycastPlacementSurface(clientX, clientY, {
        allowSurfaceStacking: allowStack,
        excludeFurnitureId: isPlace ? null : interiorState.selectedFurnitureId
      });
      interiorState.lastHoverSurface = surfaceHit;

      const marker = ensurePlacementMarker();
      if (surfaceHit && marker) {
        marker.position.set(surfaceHit.point.x, surfaceHit.point.y + 0.025, surfaceHit.point.z);
        marker.rotation.y = isPlace ? interiorState.editPlaceRotY : (moveRec?.rotY || 0);
        // Amber ring when snapping on top of a table/desk, emerald ring when on the floor!
        if (marker.children[0]?.material?.color) {
          marker.children[0].material.color.setHex(surfaceHit.onSurface ? 0xffcf70 : 0x67f2b4);
        }
        marker.visible = true;
        if (interiorState.ui.furnStatus) {
          const itemName = isPlace ? (activeDef?.label || 'item') : (moveRec?.label || 'item');
          interiorState.ui.furnStatus.textContent = surfaceHit.onSurface
            ? `Snap "${itemName}" onto ${surfaceHit.surfaceLabel} (R rotate · [ / ] size)`
            : `Click floor or table to ${isPlace ? 'place' : 'move'} "${itemName}"`;
        }
      } else {
        hidePlacementMarker();
      }
      return;
    }

    hidePlacementMarker();
    const furn = raycastEditableFurniture(clientX, clientY);
    if (furn) {
      tmpBox.setFromObject(furn.object);
      if (!tmpBox.isEmpty()) {
        tmpBox.getSize(tmpSize);
        tmpBox.getCenter(tmpCenter);
        setEditHoverOutline({
          x: tmpCenter.x, y: tmpCenter.y, z: tmpCenter.z,
          sx: Math.max(0.4, tmpSize.x + 0.08),
          sy: Math.max(0.2, tmpSize.y + 0.08),
          sz: Math.max(0.4, tmpSize.z + 0.08),
          color: 0x67f2b4
        });
      }
    } else {
      setEditHoverOutline(null);
    }
    return;
  }

  setEditHoverOutline(null);
  hidePlacementMarker();
}

function handleInteriorEditClick(clientX, clientY) {
  const tab = interiorState.editTab;

  if (tab === 'floor') {
    const tile = raycastEditableFloorTile(clientX, clientY);
    if (tile) applyFloorTileEdit(tile.key, interiorState.editFloorStyle);
    return;
  }

  if (tab === 'walls') {
    const seg = raycastEditableWallSegment(clientX, clientY);
    if (seg) applyWallSegmentEdit(seg.key, interiorState.editWallType, interiorState.editWallFinish);
    return;
  }

  if (tab === 'furniture') {
    if (interiorState.editFurnitureSubMode === 'place') {
      const activeDef = INTERIOR_FURNITURE_PALETTE.find((p) => p.key === interiorState.editPlaceFurnitureKey);
      const surfaceHit = raycastPlacementSurface(clientX, clientY, {
        allowSurfaceStacking: canPaletteItemStackOnTable(activeDef),
        excludeFurnitureId: null
      });
      if (surfaceHit) placeNewCustomFurniture(interiorState.editPlaceFurnitureKey, surfaceHit);
      return;
    }

    if (interiorState.editFurnitureSubMode === 'move' && interiorState.selectedFurnitureId) {
      const moveRec = interiorState.editableFurnitureList.find((f) => f.id === interiorState.selectedFurnitureId);
      const surfaceHit = raycastPlacementSurface(clientX, clientY, {
        allowSurfaceStacking: Boolean(moveRec?.canStackOnTable),
        excludeFurnitureId: interiorState.selectedFurnitureId
      });
      if (surfaceHit) moveSelectedFurnitureTo(surfaceHit);
      return;
    }

    const furn = raycastEditableFurniture(clientX, clientY);
    interiorState.selectedFurnitureId = furn ? furn.id : null;
    refreshSelectionBoxVisual();
    syncInteriorEditUI();
  }
}

/* =========================================================
   Interior Edit Bar UI Rendering & Sync
   ========================================================= */

function syncInteriorEditUI() {
  const ui = interiorState.ui;
  if (!ui.editBar) return;

  const isEdit = interiorState.active && interiorState.editMode;
  ui.editBar.hidden = !isEdit;
  if (ui.btnEditRoom) {
    ui.btnEditRoom.classList.toggle('is-active', isEdit);
    ui.btnEditRoom.setAttribute('aria-pressed', String(isEdit));
  }

  // Undo button count & disabled state
  const stack = getRoomUndoStack(interiorState.roomId);
  if (ui.btnUndo) {
    ui.btnUndo.disabled = stack.length === 0;
    ui.btnUndo.textContent = stack.length > 0 ? `↩ Undo (${stack.length})` : '↩ Undo';
  }

  if (!isEdit) return;

  // Sync active tab pill & pane visibility
  ui.editBar.querySelectorAll('.int-ed-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === interiorState.editTab);
  });
  ui.editBar.querySelectorAll('.int-ed-pane').forEach((pane) => {
    pane.hidden = pane.dataset.pane !== interiorState.editTab;
  });

  // Floor styles
  if (ui.floorSwatches) {
    ui.floorSwatches.querySelectorAll('.int-ed-chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.floorStyle === interiorState.editFloorStyle);
    });
  }

  // Wall types & finishes
  if (ui.wallTypes) {
    ui.wallTypes.querySelectorAll('.int-ed-chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.wallType === interiorState.editWallType);
    });
  }
  if (ui.wallFinishes) {
    ui.wallFinishes.querySelectorAll('.int-ed-chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.wallFinish === interiorState.editWallFinish);
    });
  }

  // Ceiling style & visibility toggle
  const curCeilStyle = interiorState.roomCustomData?.ceilingStyle || 'beams';
  const ceilVis = interiorState.roomCustomData?.ceilingVisible !== false;
  if (ui.ceilingStyles) {
    ui.ceilingStyles.querySelectorAll('.int-ed-chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.ceilingStyle === curCeilStyle);
    });
  }
  if (ui.btnToggleCeiling) {
    ui.btnToggleCeiling.textContent = ceilVis ? '👁️ Hide Ceiling' : '👁️ Show Ceiling';
    ui.btnToggleCeiling.classList.toggle('is-active', !ceilVis);
  }

  // Furniture sub-mode & selected item actions
  const selRec = interiorState.selectedFurnitureId
    ? interiorState.editableFurnitureList.find((f) => f.id === interiorState.selectedFurnitureId)
    : null;

  if (ui.furnStatus) {
    if (interiorState.editFurnitureSubMode === 'place') {
      const def = INTERIOR_FURNITURE_PALETTE.find((p) => p.key === interiorState.editPlaceFurnitureKey);
      ui.furnStatus.textContent = `Place ${def?.label || 'item'} (${(interiorState.editPlaceScale || 1).toFixed(2)}×) — click floor or table`;
    } else if (interiorState.editFurnitureSubMode === 'move' && selRec) {
      ui.furnStatus.textContent = `Click floor or table to move "${selRec.label}"`;
    } else if (selRec) {
      const scStr = (typeof selRec.scale === 'number' ? selRec.scale : 1.0).toFixed(2);
      ui.furnStatus.textContent = `Selected: ${selRec.label} (${scStr}×)`;
    } else {
      ui.furnStatus.textContent = 'Click furniture to select/resize, or pick a category below to place';
    }
  }

  if (ui.btnFurnSelect) ui.btnFurnSelect.classList.toggle('is-active', interiorState.editFurnitureSubMode === 'select');
  if (ui.btnFurnMove) {
    ui.btnFurnMove.disabled = !selRec;
    ui.btnFurnMove.classList.toggle('is-active', interiorState.editFurnitureSubMode === 'move');
  }
  const canTransform = Boolean(selRec) || interiorState.editFurnitureSubMode === 'place';
  if (ui.btnFurnRotate) ui.btnFurnRotate.disabled = !canTransform;
  if (ui.btnFurnScaleDown) ui.btnFurnScaleDown.disabled = !canTransform;
  if (ui.btnFurnScaleUp) ui.btnFurnScaleUp.disabled = !canTransform;
  if (ui.btnFurnDelete) ui.btnFurnDelete.disabled = !selRec;

  if (ui.furnCatTabs) {
    ui.furnCatTabs.querySelectorAll('.int-ed-chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.furnCat === interiorState.editFurnitureCategory);
    });
  }
  if (ui.furnPalette) {
    ui.furnPalette.querySelectorAll('.int-ed-chip').forEach((btn) => {
      const isActivePlace = interiorState.editFurnitureSubMode === 'place' && btn.dataset.furnKey === interiorState.editPlaceFurnitureKey;
      btn.classList.toggle('is-active', isActivePlace);
    });
  }
}

function populateInteriorEditBarControls() {
  const ui = interiorState.ui;

  if (ui.floorSwatches) {
    ui.floorSwatches.innerHTML = '';
    FLOOR_STYLE_PALETTE.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'int-ed-chip';
      btn.dataset.floorStyle = opt.key;
      btn.innerHTML = `<span class="int-ed-dot" style="background:${opt.swatch}"></span><span>${opt.label}</span>`;
      btn.addEventListener('click', () => {
        interiorState.editFloorStyle = opt.key;
        syncInteriorEditUI();
      });
      ui.floorSwatches.appendChild(btn);
    });
  }

  if (ui.wallTypes) {
    ui.wallTypes.innerHTML = '';
    WALL_TYPE_OPTIONS.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'int-ed-chip';
      btn.dataset.wallType = opt.key;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        interiorState.editWallType = opt.key;
        syncInteriorEditUI();
      });
      ui.wallTypes.appendChild(btn);
    });
  }

  if (ui.wallFinishes) {
    ui.wallFinishes.innerHTML = '';
    WALL_FINISH_PALETTE.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'int-ed-chip';
      btn.dataset.wallFinish = opt.key;
      btn.innerHTML = `<span class="int-ed-dot" style="background:${opt.swatch}"></span><span>${opt.label}</span>`;
      btn.addEventListener('click', () => {
        interiorState.editWallFinish = opt.key;
        syncInteriorEditUI();
      });
      ui.wallFinishes.appendChild(btn);
    });
  }

  if (ui.ceilingStyles) {
    ui.ceilingStyles.innerHTML = '';
    CEILING_STYLE_PALETTE.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'int-ed-chip';
      btn.dataset.ceilingStyle = opt.key;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => applyCeilingStyleEdit(opt.key));
      ui.ceilingStyles.appendChild(btn);
    });
  }

  // Dynamically inject Size - and Size + buttons next to Rotate (R) & Delete (zero index.html edits needed!)
  if (ui.btnFurnRotate && ui.btnFurnRotate.parentElement && !document.getElementById('btn-int-furn-scale-down')) {
    const actionsRow = ui.btnFurnRotate.parentElement;
    const btnDown = document.createElement('button');
    btnDown.type = 'button';
    btnDown.id = 'btn-int-furn-scale-down';
    btnDown.className = 'int-ed-btn';
    btnDown.disabled = true;
    btnDown.title = 'Shrink selected ([)';
    btnDown.textContent = 'Size −';
    btnDown.addEventListener('click', () => scaleSelectedFurniture(-FURN_SCALE_STEP));

    const btnUp = document.createElement('button');
    btnUp.type = 'button';
    btnUp.id = 'btn-int-furn-scale-up';
    btnUp.className = 'int-ed-btn';
    btnUp.disabled = true;
    btnUp.title = 'Enlarge selected (])';
    btnUp.textContent = 'Size +';
    btnUp.addEventListener('click', () => scaleSelectedFurniture(FURN_SCALE_STEP));

    if (ui.btnFurnDelete && ui.btnFurnDelete.parentElement === actionsRow) {
      actionsRow.insertBefore(btnDown, ui.btnFurnDelete);
      actionsRow.insertBefore(btnUp, ui.btnFurnDelete);
    } else {
      actionsRow.append(btnDown, btnUp);
    }
    ui.btnFurnScaleDown = btnDown;
    ui.btnFurnScaleUp = btnUp;
  }

  // Dynamically inject clean Furniture Category Filter Tabs right above the palette row!
  if (ui.furnPalette && ui.furnPalette.parentElement) {
    let catTabs = document.getElementById('int-furn-cat-tabs');
    if (!catTabs) {
      catTabs = document.createElement('div');
      catTabs.id = 'int-furn-cat-tabs';
      catTabs.className = 'int-ed-row';
      catTabs.setAttribute('role', 'tablist');
      catTabs.setAttribute('aria-label', 'Furniture Categories');
      ui.furnPalette.parentElement.insertBefore(catTabs, ui.furnPalette);
    }
    ui.furnCatTabs = catTabs;
    catTabs.innerHTML = '';

    FURNITURE_CATEGORY_TABS.forEach((cat) => {
      const count = INTERIOR_FURNITURE_PALETTE.filter((p) => p.category === cat.key).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'int-ed-chip';
      btn.dataset.furnCat = cat.key;
      btn.textContent = `${cat.label} (${count})`;
      btn.addEventListener('click', () => {
        interiorState.editFurnitureCategory = cat.key;
        renderFilteredFurniturePalette();
        syncInteriorEditUI();
      });
      catTabs.appendChild(btn);
    });

    renderFilteredFurniturePalette();
  }
}

function renderFilteredFurniturePalette() {
  const ui = interiorState.ui;
  if (!ui.furnPalette) return;
  ui.furnPalette.innerHTML = '';

  const activeCat = interiorState.editFurnitureCategory || 'library';
  const items = INTERIOR_FURNITURE_PALETTE.filter((opt) => opt.category === activeCat);
  items.forEach((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'int-ed-chip';
    btn.dataset.furnKey = opt.key;
    btn.textContent = `+ ${opt.label}`;
    btn.addEventListener('click', () => {
      interiorState.editPlaceFurnitureKey = opt.key;
      interiorState.editPlaceScale = 1.0;
      interiorState.editFurnitureSubMode = 'place';
      interiorState.selectedFurnitureId = null;
      clearSelectionBoxVisual();
      syncInteriorEditUI();
    });
    ui.furnPalette.appendChild(btn);
  });
}

export function initInteriors() {
  ensureIrisOverlay();

  interiorState.ui = {
    btnOutside: document.getElementById('btn-exit-interior'),
    btnEditRoom: document.getElementById('btn-edit-interior'),
    roomBadge: document.getElementById('interior-room-badge'),
    btnHouseStyle: document.getElementById('btn-house-style'),
    houseStyleLabel: document.getElementById('house-style-label'),
    editBar: document.getElementById('interior-edit-bar'),
    btnUndo: document.getElementById('btn-int-undo'),
    btnResetRoom: document.getElementById('btn-int-reset'),
    btnCloseEdit: document.getElementById('btn-int-close-edit'),
    floorSwatches: document.getElementById('int-floor-swatches'),
    btnFloorAll: document.getElementById('btn-int-floor-all'),
    wallTypes: document.getElementById('int-wall-types'),
    wallFinishes: document.getElementById('int-wall-finishes'),
    btnWallAll: document.getElementById('btn-int-wall-all'),
    ceilingStyles: document.getElementById('int-ceiling-styles'),
    btnToggleCeiling: document.getElementById('btn-int-toggle-ceiling'),
    furnStatus: document.getElementById('int-furn-status'),
    btnFurnSelect: document.getElementById('btn-int-furn-select'),
    btnFurnMove: document.getElementById('btn-int-furn-move'),
    btnFurnRotate: document.getElementById('btn-int-furn-rotate'),
    btnFurnDelete: document.getElementById('btn-int-furn-delete'),
    furnPalette: document.getElementById('int-furn-palette'),
    actionCard: document.getElementById('interior-action-card'),
    actionTitle: document.getElementById('interior-action-title'),
    actionPrimaryBtn: document.getElementById('btn-interior-primary'),
    actionPrimaryIcon: document.getElementById('interior-primary-icon'),
    actionPrimaryLabel: document.getElementById('interior-primary-label'),
    actionStandBtn: document.getElementById('btn-interior-stand'),
    hoverTag: document.getElementById('hover-landmark-tag'),
    hoverTitle: document.getElementById('hover-landmark-title'),
    hoverSub: document.getElementById('hover-landmark-sub')
  };

  populateInteriorEditBarControls();

  interiorState.ui.btnOutside?.addEventListener('click', () => exitInteriorToTown());
  interiorState.ui.btnEditRoom?.addEventListener('click', () => setInteriorEditMode(!interiorState.editMode));
  interiorState.ui.btnCloseEdit?.addEventListener('click', () => setInteriorEditMode(false));
  interiorState.ui.btnHouseStyle?.addEventListener('click', () => cycleMyHouseStyle());
  interiorState.ui.btnUndo?.addEventListener('click', () => undoInteriorEdit());
  interiorState.ui.btnResetRoom?.addEventListener('click', () => resetInteriorRoomToDefault());
  interiorState.ui.btnFloorAll?.addEventListener('click', () => applyFloorStyleToAll(interiorState.editFloorStyle));
  interiorState.ui.btnWallAll?.addEventListener('click', () => applyWallFinishToAll(interiorState.editWallFinish));
  interiorState.ui.btnToggleCeiling?.addEventListener('click', () => toggleCeilingVisibilityEdit());

  interiorState.ui.btnFurnSelect?.addEventListener('click', () => {
    interiorState.editFurnitureSubMode = 'select';
    hidePlacementMarker();
    syncInteriorEditUI();
  });
  interiorState.ui.btnFurnMove?.addEventListener('click', () => {
    if (!interiorState.selectedFurnitureId) return;
    interiorState.editFurnitureSubMode = interiorState.editFurnitureSubMode === 'move' ? 'select' : 'move';
    if (interiorState.editFurnitureSubMode !== 'move') hidePlacementMarker();
    syncInteriorEditUI();
  });
  interiorState.ui.btnFurnRotate?.addEventListener('click', () => rotateSelectedOrPreview(Math.PI / 2));
  interiorState.ui.btnFurnDelete?.addEventListener('click', () => deleteSelectedFurniture());

  interiorState.ui.editBar?.querySelectorAll('.int-ed-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      interiorState.editTab = tabBtn.dataset.tab || 'floor';
      setEditHoverOutline(null);
      hidePlacementMarker();
      refreshSelectionBoxVisual();
      syncInteriorEditUI();
    });
  });

  interiorState.ui.actionCard?.querySelectorAll('.interior-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (getTimerSnapshot().status === 'idle') selectPreset(btn.dataset.preset);
      interiorState.ui.actionCard.querySelectorAll('.interior-preset-btn').forEach((b) => {
        b.classList.toggle('is-selected', b.dataset.preset === btn.dataset.preset);
      });
    });
  });

  interiorState.ui.actionPrimaryBtn?.addEventListener('click', () => {
    const spot = interiorState.activeActionSpot;
    hideInteriorActionCard();
    if (spot?.kind === 'bed') {
      showToast('💤 Resting peacefully in your cozy bed...');
      return;
    }
    startTimer();
  });

  interiorState.ui.actionStandBtn?.addEventListener('click', () => {
    standUpFromFPPSeat();
  });

  on('timer:start', () => {
    setInteriorEditMode(false);
    hideInteriorActionCard();
    setHoveredInteriorSpot(null);
    interiorState.pressedKeys.clear();
  });

  on('timer:complete', () => {
    if (interiorState.active && interiorState.seatedSpot?.spot) {
      showInteriorActionCard(interiorState.seatedSpot.spot);
    }
  });

  window.addEventListener('sunrail:enter-building', (e) => {
    const target = e.detail;
    if (target && isEnterableInteriorId(target.interiorId)) {
      enterInterior(target);
    }
  });

  // First-Person WASD Walking + Interior Edit Shortcuts (Ctrl/Cmd+Z Undo, R Rotate, Del Delete, Esc)
  window.addEventListener('keydown', (e) => {
    if (!interiorState.active || interiorState.transitioning) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = e.key.toLowerCase();

    // Ctrl+Z / Cmd+Z -> Undo last interior edit!
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'z') {
      e.preventDefault();
      undoInteriorEdit();
      return;
    }

    if (interiorState.editMode) {
      if (key === 'r' && interiorState.editTab === 'furniture') {
        e.preventDefault();
        rotateSelectedOrPreview(Math.PI / 2);
        return;
      }
      if (key === '[' && interiorState.editTab === 'furniture') {
        e.preventDefault();
        scaleSelectedFurniture(-FURN_SCALE_STEP);
        return;
      }
      if (key === ']' && interiorState.editTab === 'furniture') {
        e.preventDefault();
        scaleSelectedFurniture(FURN_SCALE_STEP);
        return;
      }
      if ((key === 'delete' || key === 'backspace') && interiorState.editTab === 'furniture' && interiorState.selectedFurnitureId) {
        e.preventDefault();
        deleteSelectedFurniture();
        return;
      }
      if (key === 'escape') {
        e.preventDefault();
        if (interiorState.editFurnitureSubMode !== 'select' || interiorState.selectedFurnitureId) {
          interiorState.editFurnitureSubMode = 'select';
          interiorState.selectedFurnitureId = null;
          clearSelectionBoxVisual();
          hidePlacementMarker();
          syncInteriorEditUI();
        } else {
          setInteriorEditMode(false);
        }
        return;
      }
    }

    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      interiorState.pressedKeys.add(key);
    }
  });

  window.addEventListener('keyup', (e) => {
    interiorState.pressedKeys.delete(e.key.toLowerCase());
  });

  window.addEventListener('blur', () => {
    interiorState.pressedKeys.clear();
  });

  // First-Person Mouse/Touch Drag-to-Look & Click-to-Glide
  const domEl = townContext.renderer?.domElement;
  if (domEl) {
    domEl.addEventListener('pointerdown', (e) => {
      if (!interiorState.active || interiorState.transitioning) return;
      interiorState.activePointers.add(e.pointerId);
      if (interiorState.activePointers.size > 1) {
        interiorState.pointerWasMultiTouch = true;
        return;
      }
      if (e.button !== 0) return;

      interiorState.pointerWasMultiTouch = false;
      interiorState.pointerDragged = false;
      interiorState.pointerDownId = e.pointerId;
      interiorState.pointerDownPos = { x: e.clientX, y: e.clientY };
      interiorState.lastDragPos = { x: e.clientX, y: e.clientY };
      domEl.style.cursor = 'grabbing';
    });

    domEl.addEventListener('pointermove', (e) => {
      if (!interiorState.active || interiorState.transitioning) return;

      // Active Drag -> Smooth First-Person Head Look (works even during Focus Mode so you can admire the view!)
      if (interiorState.pointerDownId === e.pointerId && interiorState.lastDragPos && !interiorState.pointerWasMultiTouch) {
        const dx = e.clientX - interiorState.lastDragPos.x;
        const dy = e.clientY - interiorState.lastDragPos.y;
        interiorState.lastDragPos = { x: e.clientX, y: e.clientY };

        if (!interiorState.pointerDragged && interiorState.pointerDownPos) {
          const totalMoved = Math.hypot(e.clientX - interiorState.pointerDownPos.x, e.clientY - interiorState.pointerDownPos.y);
          if (totalMoved > DRAG_THRESHOLD_PX) {
            interiorState.pointerDragged = true;
            setHoveredInteriorSpot(null);
          }
        }

        if (interiorState.pointerDragged) {
          interiorState.fpp.autoLookActive = false;
          interiorState.fpp.targetYaw += dx * LOOK_SENSITIVITY_X;
          interiorState.fpp.targetPitch = THREE.MathUtils.clamp(
            interiorState.fpp.targetPitch + dy * LOOK_SENSITIVITY_Y,
            -MAX_DOWN_PITCH_RAD,
            MAX_UP_PITCH_RAD
          );
        }
        return;
      }

      if (document.body.classList.contains('focus-active')) return;
      if (interiorState.activePointers.size > 0) return;

      const now = performance.now();
      if (now - interiorState.lastHoverCheckTs < 24) return;
      interiorState.lastHoverCheckTs = now;

      if (interiorState.editMode) {
        handleInteriorEditHover(e.clientX, e.clientY);
        return;
      }

      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot !== interiorState.hoveredSpot) {
        setHoveredInteriorSpot(spot);
      }
    });

    const endPointer = (e, allowClick) => {
      interiorState.activePointers.delete(e.pointerId);
      if (!interiorState.active) return;
      if (interiorState.pointerDownId !== e.pointerId) return;

      const downPos = interiorState.pointerDownPos;
      const wasDragged = interiorState.pointerDragged;
      const wasMulti = interiorState.pointerWasMultiTouch;
      interiorState.pointerDownId = null;
      interiorState.pointerDownPos = null;
      interiorState.lastDragPos = null;
      interiorState.pointerDragged = false;
      domEl.style.cursor = interiorState.hoveredSpot ? 'pointer' : 'grab';

      if (!allowClick || interiorState.transitioning || wasMulti || wasDragged || !downPos) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > DRAG_THRESHOLD_PX) return;
      if (document.body.classList.contains('focus-active')) return;

      if (interiorState.editMode) {
        handleInteriorEditClick(e.clientX, e.clientY);
        return;
      }

      // 1. Clicked an interactive seat, study desk, bed, staircase, or exit doormat
      const spot = raycastInteriorSpot(e.clientX, e.clientY);
      if (spot) {
        glideToInteriorSpot(spot);
        return;
      }

      // 2. Clicked any walkable floor tile
      const floorHit = raycastWalkableFloor(e.clientX, e.clientY);
      if (floorHit) {
        glideToFloorPoint(floorHit.point, floorHit.entry);
      }
    };

    domEl.addEventListener('pointerup', (e) => endPointer(e, true));
    domEl.addEventListener('pointercancel', (e) => endPointer(e, false));
  }

  window.SunrailInteriors = {
    interiorState,
    modelCache,
    enterInterior,
    exitInteriorToTown,
    cycleMyHouseStyle,
    setInteriorEditMode,
    undoInteriorEdit,
    scaleSelectedFurniture,
    resetInteriorRoomToDefault,
    isInteriorActive
  };

  console.info('[Sunrail Interiors] Expanded 16x14 Two-Story Library, 53 .gltf catalog + Edit Room & 30-step Undo ready.');
}
