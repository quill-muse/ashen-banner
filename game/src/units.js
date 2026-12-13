// units.js — who fights. Five player banners, seven Ashen Company sellswords,
// and the class table that gives each of them a silhouette, a weapon, a reach
// and a job. No class is a reskin of another: the knight holds ground, the
// archer owns the hill, the mage deletes a clump, the cleric undoes a turn of
// enemy work, and the cavalry is the only unit fast enough to threaten the
// ford and still come back.

import { terrainAt } from "./terrain.js";

// Class table. `range` is [min, max] in tiles. `splash` marks the mage's
// fireball: the target tile and every enemy orthogonally adjacent to it.
// `heal` marks the cleric's staff. Colours are the class colour used for
// the cloak/plume/accent so a unit can be read at a glance across the board;
// the side colour (blue banner / ash-red banner) is drawn separately.
export const CLASSES = {
  knight: {
    title: "Knight", weapon: "Oathblade", move: 4, range: [1, 1],
    hp: 30, atk: 11, def: 8, spd: 5, colour: "#d9a84e",
    role: "Armoured wall. Stands on the bridge and does not move.",
  },
  archer: {
    title: "Archer", weapon: "Yew Longbow", move: 5, range: [2, 3],
    hp: 20, atk: 10, def: 4, spd: 9, colour: "#7fb069",
    role: "Range 2-3, +1 from a hill. Cannot answer an adjacent foe.",
  },
  mage: {
    title: "Mage", weapon: "Ember Sigil", move: 4, range: [1, 2], splash: true,
    hp: 18, atk: 13, def: 3, spd: 7, colour: "#e07a3f",
    role: "Fireball splashes the target and its neighbours. Fragile.",
  },
  cleric: {
    title: "Cleric", weapon: "Dawn Staff", move: 5, range: [1, 2], heal: 11,
    hp: 20, atk: 6, def: 5, spd: 8, colour: "#f2e6c9",
    role: "Mends an ally for 11 HP at range 1-2, or bonks for a little.",
  },
  cavalry: {
    title: "Cavalry", weapon: "Ash Lance", move: 7, range: [1, 1],
    hp: 25, atk: 11, def: 6, spd: 10, colour: "#5b8e7d",
    role: "Move 7. First to the ford, first back. Hates forest.",
  },
  brute: {
    title: "Brute", weapon: "Gate Maul", move: 4, range: [1, 1],
    hp: 34, atk: 13, def: 6, spd: 4, colour: "#8d5a4a",
    role: "Slow, huge, hits like a falling gate.",
  },
  raider: {
    title: "Raider", weapon: "Hook Axe", move: 6, range: [1, 1],
    hp: 23, atk: 11, def: 5, spd: 9, colour: "#a44a3f",
    role: "Fast axe. Comes for whoever is already bleeding.",
  },
  slinger: {
    title: "Slinger", weapon: "Lead Sling", move: 5, range: [2, 3],
    hp: 19, atk: 9, def: 4, spd: 8, colour: "#97785a",
    role: "Stones from the hill. Annoying at exactly the wrong range.",
  },
  hexer: {
    title: "Hexer", weapon: "Cinder Hex", move: 4, range: [1, 2], splash: true,
    hp: 18, atk: 12, def: 3, spd: 7, colour: "#7d5ba6",
    role: "The Company's answer to your mage: splash damage, no mercy.",
  },
  lancer: {
    title: "Lancer", weapon: "Boar Spear", move: 6, range: [1, 1],
    hp: 26, atk: 11, def: 7, spd: 8, colour: "#6b7f8e",
    role: "Mounted spear. Punishes anyone who ends a turn in the open.",
  },
};

// The two rosters. Positions are chosen so turn one already has a decision:
// the cavalry can reach the bridge mouth, the archer can reach the west
// hill, and the knight has to choose between the fort and the ford road.
const PLAYER_ROSTER = [
  { name: "Bram", cls: "knight", x: 3, y: 4 },
  { name: "Sella", cls: "archer", x: 2, y: 5 },
  { name: "Ivo", cls: "mage", x: 1, y: 6 },
  { name: "Maud", cls: "cleric", x: 2, y: 3 },
  { name: "Rook", cls: "cavalry", x: 4, y: 6 },
];

const ENEMY_ROSTER = [
  { name: "Ghor", cls: "brute", x: 9, y: 4 },
  { name: "Vex", cls: "raider", x: 8, y: 3 },
  { name: "Pell", cls: "slinger", x: 10, y: 1 },
  { name: "Odile", cls: "hexer", x: 10, y: 5 },
  { name: "Sten", cls: "lancer", x: 9, y: 7 },
  { name: "Marrow", cls: "raider", x: 10, y: 3 },
  { name: "Hask", cls: "brute", x: 9, y: 6 },
];

let nextId = 1;

function makeUnit(entry, side) {
  const c = CLASSES[entry.cls];
  return {
    id: nextId++,
    name: entry.name,
    cls: entry.cls,
    side, // "player" | "enemy"
    x: entry.x, y: entry.y,
    // Render position in tile units; eases toward x/y so movement reads as
    // travel along a path instead of a teleport.
    px: entry.x, py: entry.y,
    hp: c.hp, maxHp: c.hp,
    atk: c.atk, def: c.def, spd: c.spd,
    move: c.move,
    acted: false, // has finished its activation this phase
    moved: false, // has spent its movement (may still attack / wait)
    flash: 0,     // hit-flash timer for the renderer
    shake: 0,     // shake timer for the renderer
    dead: false,
  };
}

// A fresh pair of armies. Called on load and on restart; ids keep counting
// up so a stale reference can never silently point at a new unit.
export function freshArmies() {
  return [
    ...PLAYER_ROSTER.map((e) => makeUnit(e, "player")),
    ...ENEMY_ROSTER.map((e) => makeUnit(e, "enemy")),
  ];
}

export function classOf(unit) {
  return CLASSES[unit.cls];
}

// Effective weapon reach from the tile the unit currently stands on: a hill
// stretches any weapon that already reaches 2+ tiles by one more.
export function reachOf(unit) {
  const [min, max] = CLASSES[unit.cls].range;
  const bonus = max >= 2 ? terrainAt(unit.x, unit.y).reach : 0;
  return [min, max + bonus];
}

export function living(units, side) {
  return units.filter((u) => !u.dead && (side === undefined || u.side === side));
}

export function unitAt(units, x, y) {
  return units.find((u) => !u.dead && u.x === x && u.y === y) || null;
}

// Short status word shown on the unit card: what this unit can still do.
export function statusOf(unit, phase) {
  if (unit.dead) return "fallen";
  if (unit.side !== phase) return unit.side === "player" ? "waiting" : "lurking";
  if (unit.acted) return "done";
  if (unit.moved) return "moved — may strike";
  return "ready";
}
