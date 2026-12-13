// render-board.js — drawing the ground and everything painted on it:
// terrain tiles, movement/attack overlays, the path preview, the cursor.
//
// Two rules govern this file. First, the overlay never hides the board:
// move tiles are a translucent blue wash with a bright rim, strike tiles a
// translucent red wash, and the terrain art stays readable underneath —
// a player deciding between forest and plains must still see which is
// which while the overlay is up. Second, decoration is deterministic:
// tileHash() seeds every grass tuft and tree so the field looks identical
// on every load, which keeps screenshots honest and the map learnable.

import { COLS, ROWS, GRID, TERRAIN, tileHash } from "./terrain.js";

// Canvas geometry, shared by every renderer and by input hit-testing.
// Board: 12x9 tiles of 64px at (24, 96). Right panel from x=816.
// Bottom strip under the board carries the selected unit and buttons.
export const LAYOUT = {
  W: 1280, H: 800,
  boardX: 24, boardY: 96, tile: 64,
  panelX: 816, panelW: 440,
  stripY: 688,
};

export const tilePx = (x) => LAYOUT.boardX + x * LAYOUT.tile;
export const tilePy = (y) => LAYOUT.boardY + y * LAYOUT.tile;

// Inverse mapping for mouse input: pixel -> tile, or null off-board.
export function pixelToTile(px, py) {
  const x = Math.floor((px - LAYOUT.boardX) / LAYOUT.tile);
  const y = Math.floor((py - LAYOUT.boardY) / LAYOUT.tile);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// --- terrain tiles -------------------------------------------------------

function drawPlains(ctx, x, y, px, py, t) {
  const c = TERRAIN.plains;
  ctx.fillStyle = (x + y) % 2 ? c.base : c.light;
  ctx.fillRect(px, py, t, t);
  // Grass tufts: three deterministic strokes per tile.
  ctx.strokeStyle = "rgba(70,92,44,.55)";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    const gx = px + 8 + tileHash(x, y, i) * (t - 16);
    const gy = py + 12 + tileHash(x, y, i + 9) * (t - 20);
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx - 3, gy - 7);
    ctx.moveTo(gx + 3, gy);
    ctx.lineTo(gx + 5, gy - 8);
    ctx.stroke();
  }
}

function drawForest(ctx, x, y, px, py, t) {
  const c = TERRAIN.forest;
  ctx.fillStyle = (x + y) % 2 ? c.base : c.light;
  ctx.fillRect(px, py, t, t);
  // Three pines per tile, back row darker. A pine is a trunk plus three
  // stacked triangles; sizes jitter by hash so no two tiles match exactly.
  const trees = [
    [0.26, 0.62, 0.95], [0.58, 0.5, 1.15], [0.8, 0.72, 0.85], [0.42, 0.82, 0.75],
  ];
  for (let i = 0; i < trees.length; i++) {
    const [fx, fy, s] = trees[i];
    const cx = px + fx * t + (tileHash(x, y, i + 20) - 0.5) * 6;
    const base = py + fy * t + 12;
    const h = 34 * s, w = 15 * s;
    ctx.fillStyle = "#5a4230";
    ctx.fillRect(cx - 2, base - 6, 4, 7);
    ctx.fillStyle = i % 2 ? "#2f4d2a" : "#385c31";
    for (let tier = 0; tier < 3; tier++) {
      const ty = base - 4 - tier * (h / 3.4);
      const tw = w * (1 - tier * 0.24);
      ctx.beginPath();
      ctx.moveTo(cx - tw, ty);
      ctx.lineTo(cx + tw, ty);
      ctx.lineTo(cx, ty - h / 2.6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "rgba(190,220,150,.35)";
    ctx.beginPath();
    ctx.arc(cx - w * 0.3, base - h * 0.72, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHill(ctx, x, y, px, py, t) {
  const c = TERRAIN.hill;
  ctx.fillStyle = (x + y) % 2 ? c.base : c.light;
  ctx.fillRect(px, py, t, t);
  // A stepped mound with a lit crest and a shadowed south face.
  ctx.fillStyle = c.dark;
  ctx.beginPath();
  ctx.ellipse(px + t / 2, py + t * 0.68, t * 0.42, t * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#b7a276";
  ctx.beginPath();
  ctx.ellipse(px + t / 2, py + t * 0.58, t * 0.36, t * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#cbb98d";
  ctx.beginPath();
  ctx.ellipse(px + t / 2 - 4, py + t * 0.48, t * 0.24, t * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  // Crest chevrons: the universal "high ground" glyph, readable small.
  ctx.strokeStyle = "rgba(90,72,40,.8)";
  ctx.lineWidth = 2.4;
  for (const dy of [0, 7]) {
    ctx.beginPath();
    ctx.moveTo(px + t * 0.36, py + t * 0.44 + dy);
    ctx.lineTo(px + t * 0.5, py + t * 0.34 + dy);
    ctx.lineTo(px + t * 0.64, py + t * 0.44 + dy);
    ctx.stroke();
  }
}

function drawRiver(ctx, x, y, px, py, t, time) {
  const c = TERRAIN.river;
  const grad = ctx.createLinearGradient(px, py, px + t, py);
  grad.addColorStop(0, c.dark);
  grad.addColorStop(0.5, c.base);
  grad.addColorStop(1, c.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, t, t);
  // Slow current lines drifting south; phase from the tile hash so the
  // whole river does not pulse in unison.
  ctx.strokeStyle = "rgba(210,235,250,.5)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const fx = 0.22 + i * 0.28;
    const drift = ((time * 0.00004 + tileHash(x, y, i + 40)) % 1) * t;
    const sy = py + ((drift + i * 21) % t);
    ctx.beginPath();
    ctx.moveTo(px + fx * t - 7, sy);
    ctx.quadraticCurveTo(px + fx * t, sy + 4, px + fx * t + 7, sy);
    ctx.stroke();
  }
}

function drawBridge(ctx, px, py, t) {
  // Stone deck over water: the river shows at both edges, planks run
  // east-west (the direction of travel), parapets north and south.
  ctx.fillStyle = TERRAIN.river.base;
  ctx.fillRect(px, py, t, t);
  ctx.fillStyle = "#8a755a";
  ctx.fillRect(px, py + 8, t, t - 16);
  ctx.fillStyle = "#9c8668";
  for (let i = 0; i < 5; i++) ctx.fillRect(px + 3 + i * 12.4, py + 11, 9.5, t - 22);
  ctx.fillStyle = "#6e5c46";
  ctx.fillRect(px, py + 5, t, 6);
  ctx.fillRect(px, py + t - 11, t, 6);
  ctx.fillStyle = "#7d6a52";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(px + 4 + i * 16, py + 2, 7, 9);
    ctx.fillRect(px + 4 + i * 16, py + t - 11, 7, 9);
  }
}

function drawFord(ctx, x, y, px, py, t, time) {
  const c = TERRAIN.ford;
  ctx.fillStyle = c.base;
  ctx.fillRect(px, py, t, t);
  // Stepping stones and foam: passable, but you will be standing in it.
  for (let i = 0; i < 5; i++) {
    const sx = px + 10 + tileHash(x, y, i + 60) * (t - 20);
    const sy = py + 10 + tileHash(x, y, i + 70) * (t - 20);
    ctx.fillStyle = i % 2 ? "#8d8578" : "#7a7264";
    ctx.beginPath();
    ctx.ellipse(sx, sy, 8 - i, 5.5 - i * 0.6, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(235,248,255,${0.35 + 0.25 * Math.sin(time * 0.003 + i)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, 11 - i, 7 - i * 0.6, 0.4, 0, Math.PI);
    ctx.stroke();
  }
}

function drawFort(ctx, px, py, t) {
  const c = TERRAIN.fort;
  ctx.fillStyle = "#7c8a58";
  ctx.fillRect(px, py, t, t);
  // Curtain wall with corner towers and a banner pole: a place to heal.
  ctx.fillStyle = c.base;
  ctx.fillRect(px + 8, py + 14, t - 16, t - 22);
  ctx.fillStyle = c.dark;
  ctx.fillRect(px + 8, py + t - 14, t - 16, 6);
  ctx.fillStyle = c.light;
  for (let i = 0; i < 4; i++) ctx.fillRect(px + 10 + i * 12, py + 9, 8, 8);
  for (const [tx, ty] of [[6, 8], [t - 18, 8]]) {
    ctx.fillStyle = c.base;
    ctx.fillRect(px + tx, py + ty, 12, 30);
    ctx.fillStyle = "#5d564b";
    ctx.beginPath();
    ctx.moveTo(px + tx - 2, py + ty + 2);
    ctx.lineTo(px + tx + 14, py + ty + 2);
    ctx.lineTo(px + tx + 6, py + ty - 8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#3d382f";
  ctx.fillRect(px + t / 2 - 6, py + t - 24, 12, 16); // gate
  ctx.strokeStyle = "#4a4234";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + t / 2, py + 16);
  ctx.lineTo(px + t / 2, py - 2);
  ctx.stroke();
  ctx.fillStyle = "#d9a84e";
  ctx.beginPath();
  ctx.moveTo(px + t / 2, py - 2);
  ctx.lineTo(px + t / 2 + 13, py + 2);
  ctx.lineTo(px + t / 2, py + 7);
  ctx.closePath();
  ctx.fill();
}

const TILE_PAINTERS = {
  plains: (ctx, x, y, px, py, t) => drawPlains(ctx, x, y, px, py, t),
  forest: drawForest,
  hill: drawHill,
  river: drawRiver,
  bridge: (ctx, x, y, px, py, t) => drawBridge(ctx, px, py, t),
  ford: drawFord,
  fort: (ctx, x, y, px, py, t) => drawFort(ctx, px, py, t),
};

// --- the board -----------------------------------------------------------

// Draws terrain, then overlays from game state `g`:
//   g.moveTiles  Map of standable tiles (blue) or null
//   g.strikeSet  Set of strikeable tile indices (red) or null
//   g.path       array of [x,y] preview path or null
//   g.cursor     {x,y} keyboard/mouse cursor
//   g.hover      {x,y} mouse tile or null
//   g.targets    units that can be clicked to strike/heal right now
export function drawBoard(ctx, g, time) {
  const t = LAYOUT.tile;
  // Board backing + frame.
  ctx.fillStyle = "#241c12";
  rr(ctx, LAYOUT.boardX - 6, LAYOUT.boardY - 6, COLS * t + 12, ROWS * t + 12, 8);
  ctx.fill();
  ctx.strokeStyle = "#57462c";
  ctx.lineWidth = 2;
  ctx.stroke();

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      TILE_PAINTERS[GRID[y][x]](ctx, x, y, tilePx(x), tilePy(y), t, time);
    }
  }

  // Grid lines: present but quiet — the terrain carries the readability.
  ctx.strokeStyle = "rgba(30,24,14,.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= COLS; x++) {
    ctx.moveTo(tilePx(x) + 0.5, LAYOUT.boardY);
    ctx.lineTo(tilePx(x) + 0.5, LAYOUT.boardY + ROWS * t);
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.moveTo(LAYOUT.boardX, tilePy(y) + 0.5);
    ctx.lineTo(LAYOUT.boardX + COLS * t, tilePy(y) + 0.5);
  }
  ctx.stroke();

  // Strike overlay first (red), move overlay over it (blue): where both
  // apply the tile is standable, and blue is the actionable truth.
  if (g.strikeSet) {
    for (const k of g.strikeSet) {
      const x = k % COLS, y = Math.floor(k / COLS);
      ctx.fillStyle = "rgba(214,69,56,.30)";
      ctx.fillRect(tilePx(x) + 1, tilePy(y) + 1, t - 2, t - 2);
      ctx.strokeStyle = "rgba(255,120,100,.55)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tilePx(x) + 2.5, tilePy(y) + 2.5, t - 5, t - 5);
    }
  }
  if (g.moveTiles) {
    for (const node of g.moveTiles.values()) {
      const px = tilePx(node.x), py = tilePy(node.y);
      ctx.fillStyle = "rgba(64,130,230,.25)";
      ctx.fillRect(px + 1, py + 1, t - 2, t - 2);
      ctx.strokeStyle = "rgba(150,200,255,.8)";
      ctx.lineWidth = 1.8;
      ctx.strokeRect(px + 2.5, py + 2.5, t - 5, t - 5);
      // Movement cost pips in the corner: why the forest tile is the last
      // one reachable is visible instead of mysterious.
      if (node.cost > 0) {
        ctx.fillStyle = "rgba(10,24,48,.75)";
        ctx.beginPath();
        ctx.arc(px + t - 11, py + 11, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#cfe6ff";
        ctx.font = "bold 10px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(node.cost), px + t - 11, py + 11.5);
      }
    }
  }

  // Path preview: a dotted road from the unit to the hovered tile.
  if (g.path && g.path.length > 1) {
    ctx.strokeStyle = "rgba(255,240,200,.95)";
    ctx.lineWidth = 4;
    ctx.setLineDash([1, 9]);
    ctx.lineCap = "round";
    ctx.beginPath();
    g.path.forEach(([x, y], i) => {
      const cx = tilePx(x) + t / 2, cy = tilePy(y) + t / 2;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const [ex, ey] = g.path[g.path.length - 1];
    ctx.strokeStyle = "#ffe9b0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(tilePx(ex) + t / 2, tilePy(ey) + t / 2, 12 + Math.sin(time * 0.008) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Target markers: pulsing corner brackets on clickable enemies/allies.
  if (g.targets) {
    for (const u of g.targets) {
      const px = tilePx(u.x), py = tilePy(u.y);
      const heal = u.side === "player";
      ctx.strokeStyle = heal ? "#8fe3a8" : "#ff5a47";
      ctx.lineWidth = 3.4;
      const inset = 3 + Math.sin(time * 0.01) * 1.6, len = 15;
      for (const [cx, cy, dx, dy] of [
        [px + inset, py + inset, 1, 1], [px + t - inset, py + inset, -1, 1],
        [px + inset, py + t - inset, 1, -1], [px + t - inset, py + t - inset, -1, -1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + dy * len);
        ctx.stroke();
      }
    }
  }

  // Cursor: the keyboard player's hand, always visible.
  if (g.cursor) {
    const px = tilePx(g.cursor.x), py = tilePy(g.cursor.y);
    ctx.strokeStyle = "#fff3cf";
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 1.5, py + 1.5, t - 3, t - 3);
    ctx.strokeStyle = "rgba(20,14,6,.65)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px + 4.5, py + 4.5, t - 9, t - 9);
  }
}
