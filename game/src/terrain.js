// terrain.js — the battlefield itself: one hand-drawn map, the rules each
// kind of ground obeys, and the small helpers every other module asks
// ("what am I standing on?", "what does it cost to enter?").
//
// The map is the whole argument of the game. A river cuts the field in two;
// the only dry crossing is a stone bridge in the middle, and the only other
// crossing is a shallow ford far to the south where a unit stands exposed.
// West of the river the player's five banners start around a fort and two
// forests. East of it the Ashen Company holds a fort, a hill for its
// slinger, and enough bodies to come over the bridge in force. Every plan
// is really a plan about the bridge, the ford, and who stands in the trees.

export const COLS = 12;
export const ROWS = 9;

// Legend:  . plains   F forest   H hill   ~ river (impassable)
//          B bridge   = ford     T fort
const MAP_ROWS = [
  "..F....~.F..",
  ".H..F..~..H.",
  "....F..~.T..",
  "..F....~....",
  ".T.....B..F.",
  "....H..~....",
  ".F.....~.H..",
  "....F..=..F.",
  "..H....~....",
];

// One entry per terrain kind. `cost` is movement points to enter (Infinity
// = cannot enter). `def` is subtracted from incoming physical damage.
// `avoid` is subtracted from the attacker's hit chance. `heal` is restored
// at the start of the owning side's phase. `reach` extends the maximum
// range of a unit whose weapon already reaches at least 2 tiles — a hill
// is an archer's friend and does nothing for a sword.
export const TERRAIN = {
  plains: {
    name: "Plains", cost: 1, def: 0, avoid: 0, heal: 0, reach: 0,
    blurb: "Open ground. No cover, no bonus.",
    base: "#8a9a58", dark: "#77864a", light: "#9cab68",
  },
  forest: {
    name: "Forest", cost: 2, def: 2, avoid: 20, heal: 0, reach: 0,
    blurb: "+2 DEF, +20 avoid. Slow to cross, hard to hit.",
    base: "#4d6b3c", dark: "#3d5730", light: "#5d7d49",
  },
  hill: {
    name: "Hill", cost: 2, def: 1, avoid: 10, heal: 0, reach: 1,
    blurb: "+1 DEF, +10 avoid, +1 range for bows & spells.",
    base: "#a08b5e", dark: "#8a774e", light: "#b39e6f",
  },
  river: {
    name: "River", cost: Infinity, def: 0, avoid: 0, heal: 0, reach: 0,
    blurb: "Too deep to cross. Use the bridge or the ford.",
    base: "#3e6d8e", dark: "#325a77", light: "#4f82a6",
  },
  bridge: {
    name: "Bridge", cost: 1, def: 0, avoid: 0, heal: 0, reach: 0,
    blurb: "The dry crossing. Whoever holds it holds the field.",
    base: "#9a8468", dark: "#7d6a52", light: "#b09a7a",
  },
  ford: {
    name: "Ford", cost: 2, def: -1, avoid: -10, heal: 0, reach: 0,
    blurb: "Shallow water: -1 DEF, easier to hit. A brave crossing.",
    base: "#6d93a8", dark: "#5a7f95", light: "#83a9bc",
  },
  fort: {
    name: "Fort", cost: 1, def: 2, avoid: 15, heal: 4, reach: 0,
    blurb: "+2 DEF, +15 avoid, restores 4 HP each phase.",
    base: "#8d8578", dark: "#71695c", light: "#a39a8a",
  },
};

const CHAR_TO_KIND = {
  ".": "plains", F: "forest", H: "hill", "~": "river",
  B: "bridge", "=": "ford", T: "fort",
};

// The parsed grid, built once. GRID[y][x] is a terrain kind string.
export const GRID = MAP_ROWS.map((row) => {
  if (row.length !== COLS) throw new Error(`map row "${row}" is not ${COLS} wide`);
  return [...row].map((ch) => {
    const kind = CHAR_TO_KIND[ch];
    if (!kind) throw new Error(`unknown map character "${ch}"`);
    return kind;
  });
});

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS;
}

export function kindAt(x, y) {
  return inBounds(x, y) ? GRID[y][x] : "river";
}

export function terrainAt(x, y) {
  return TERRAIN[kindAt(x, y)];
}

// Movement cost for a unit entering (x, y). Cavalry pays extra in forest —
// horses and undergrowth do not mix — which is the one place where the
// ground cares who is walking on it.
export function moveCost(unit, x, y) {
  const kind = kindAt(x, y);
  let cost = TERRAIN[kind].cost;
  if (kind === "forest" && unit && unit.cls === "cavalry") cost += 1;
  return cost;
}

// Manhattan distance: the only metric a square grid with 4-way movement
// needs, for ranges, splash areas and AI scoring alike.
export function dist(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

// The four orthogonal neighbours of a tile, clipped to the board.
export function neighbours(x, y) {
  const out = [];
  if (x > 0) out.push([x - 1, y]);
  if (x < COLS - 1) out.push([x + 1, y]);
  if (y > 0) out.push([x, y - 1]);
  if (y < ROWS - 1) out.push([x, y + 1]);
  return out;
}

// A stable little hash so decorative details (grass tufts, tree shapes,
// stone speckle) are identical on every load and in every screenshot,
// without storing a second map. Deterministic decoration is what lets two
// runs of the game look like the same place.
export function tileHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
