// pathfinding.js — Dijkstra over the terrain-cost grid.
//
// One search answers every movement question the game asks:
//   * which tiles can this unit end its move on (the blue overlay),
//   * what is the cheapest path to a chosen tile (the path preview and
//     the walk animation),
//   * where could this unit strike from (the red overlay is the union of
//     weapon rings around every reachable tile),
//   * and, for the enemy AI, every tile it could attack from this turn.
//
// Rules baked in here: a unit may pass through an ally but may not stop on
// one; it may neither pass through nor stop on an enemy (bodies block);
// the river costs Infinity so it simply never enters the frontier, and the
// bridge and ford become the only doors between the two halves — which is
// exactly the tactics problem the map was drawn to pose.

import { COLS, ROWS, dist, moveCost, neighbours } from "./terrain.js";
import { reachOf, unitAt } from "./units.js";

const key = (x, y) => y * COLS + x;

// Full Dijkstra from the unit's tile. Returns a Map keyed by tile index:
//   { x, y, cost, prev }  — prev is the previous tile index, for path rebuild.
// The start tile is included at cost 0. Tiles beyond the unit's movement
// allowance are pruned, so the map is exactly "everywhere it can reach".
export function reachable(units, unit) {
  const best = new Map();
  const start = key(unit.x, unit.y);
  best.set(start, { x: unit.x, y: unit.y, cost: 0, prev: -1 });

  // A tiny array-based priority queue: the board is 108 tiles, so a sorted
  // array beats a heap in clarity and loses nothing measurable.
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (frontier.length) {
    let bi = 0;
    for (let i = 1; i < frontier.length; i++) {
      if (frontier[i].cost < frontier[bi].cost) bi = i;
    }
    const cur = frontier.splice(bi, 1)[0];
    const curNode = best.get(key(cur.x, cur.y));
    if (!curNode || cur.cost > curNode.cost) continue; // stale queue entry

    for (const [nx, ny] of neighbours(cur.x, cur.y)) {
      const step = moveCost(unit, nx, ny);
      if (!Number.isFinite(step)) continue; // river
      const occupant = unitAt(units, nx, ny);
      if (occupant && occupant.side !== unit.side) continue; // enemy blocks
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      const k = key(nx, ny);
      const old = best.get(k);
      if (!old || cost < old.cost) {
        best.set(k, { x: nx, y: ny, cost, prev: key(cur.x, cur.y) });
        frontier.push({ x: nx, y: ny, cost });
      }
    }
  }
  return best;
}

// Tiles the unit may END its move on: reachable, and not occupied by an
// ally (passing through is fine, sharing a tile is not). The unit's own
// tile is always a legal "move" — staying put to attack is a real choice,
// especially for an archer already on the hill.
export function standable(units, unit, reach = reachable(units, unit)) {
  const out = new Map();
  for (const [k, node] of reach) {
    const occupant = unitAt(units, node.x, node.y);
    if (occupant && occupant.id !== unit.id) continue;
    out.set(k, node);
  }
  return out;
}

// Rebuild the tile-by-tile path to (tx, ty) from a reachable() map.
// Returns an array of [x, y] including both ends, or null if unreachable.
export function pathTo(reach, tx, ty) {
  let node = reach.get(key(tx, ty));
  if (!node) return null;
  const path = [];
  while (node) {
    path.push([node.x, node.y]);
    node = node.prev >= 0 ? reach.get(node.prev) : null;
  }
  return path.reverse();
}

// Every tile this unit could strike from some reachable standing tile:
// the red overlay. Computed by stamping the weapon ring (min..max
// Manhattan) around each standable tile. The unit's own tile and tiles it
// can stand on are excluded from the stamp so blue and red never fight
// over the same square — red means "an enemy here could be hit".
export function strikeTiles(units, unit, stand = standable(units, unit)) {
  const [minR, maxR] = reachOf(unit);
  const out = new Set();
  for (const node of stand.values()) {
    for (let dx = -maxR; dx <= maxR; dx++) {
      for (let dy = -maxR; dy <= maxR; dy++) {
        const d = Math.abs(dx) + Math.abs(dy);
        if (d < minR || d > maxR) continue;
        const x = node.x + dx, y = node.y + dy;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        if (stand.has(key(x, y))) continue;
        out.add(key(x, y));
      }
    }
  }
  return out;
}

// Enemies this unit can hit from where it stands right now (after moving,
// or without moving). This is the targeting list, as opposed to the
// overlay above which also counts tiles it would have to move to reach.
export function targetsFrom(units, unit, x = unit.x, y = unit.y) {
  const [minR, maxR] = reachOf(unit);
  return units.filter((u) => {
    if (u.dead || u.side === unit.side) return false;
    const d = dist(x, y, u.x, u.y);
    return d >= minR && d <= maxR;
  });
}

// Allies a cleric can mend from where she stands (herself included: a
// cleric who can only heal others is a cleric who dies at 3 HP next to a
// full-health knight, and that feels bad every single time).
export function healTargetsFrom(units, unit, x = unit.x, y = unit.y) {
  const [minR, maxR] = reachOf(unit);
  return units.filter((u) => {
    if (u.dead || u.side !== unit.side || u.hp >= u.maxHp) return false;
    const d = dist(x, y, u.x, u.y);
    return d >= minR && d <= maxR;
  });
}

export { key as tileKey };
