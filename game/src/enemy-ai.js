// enemy-ai.js — how the Ashen Company thinks.
//
// The AI is deliberately legible rather than clever. Each enemy, in turn:
//   1. considers every tile it can stand on and every player unit it could
//      hit from there, scoring the exchange with the same forecast the
//      player reads (expected damage, kill premium, splash, counter risk);
//   2. adds a small bonus for ending on defensive ground and a small
//      penalty for ending where several player units can hit it back;
//   3. if nothing is in reach, advances toward the nearest player unit,
//      preferring ground that keeps it covered on the way;
//   4. a wounded enemy (under a third of its HP) with a fort in reach
//      falls back to heal instead of dying for nothing — unless it can
//      kill something first, because sellswords are pragmatic, not noble.
//
// Because scoring uses the shared forecast, the AI makes the same mistakes
// a player would: it will shoot into a forest if the expected value still
// wins, and it will walk onto the bridge into the knight. That is the
// point. A tactics game needs an opponent you can out-think, not a solver.

import { dist, kindAt, terrainAt } from "./terrain.js";
import { classOf, living } from "./units.js";
import { pathTo, reachable, standable, targetsFrom } from "./pathfinding.js";
import { expectedValue, forecast } from "./combat.js";

// How dangerous is it to end a turn on (x, y)? Count player units whose
// weapon ring covers the tile from where they stand now. Crude — they can
// move too — but it stops the AI from parking its hexer in front of the
// whole player line for a slightly better shot.
function exposure(units, unit, x, y) {
  let danger = 0;
  for (const foe of living(units, "player")) {
    const [minR, maxR] = [classOf(foe).range[0], classOf(foe).range[1] + 1];
    const d = dist(x, y, foe.x, foe.y);
    if (d >= minR && d <= maxR + foe.move - 1) danger += 1;
  }
  return danger;
}

// Score one candidate plan: stand on (x, y), optionally strike `target`.
// The unit's position is temporarily moved so forecast() reads the right
// terrain for both sides, then restored — forecast is pure arithmetic, so
// borrowing the unit for a moment is safe and keeps one source of truth.
function scorePlan(units, unit, x, y, target) {
  const home = { x: unit.x, y: unit.y };
  unit.x = x; unit.y = y;
  let score = 0;
  if (target) score += expectedValue(forecast(units, unit, target)) * 10;
  const ground = terrainAt(x, y);
  score += ground.def * 1.6 + ground.avoid * 0.05;
  if (kindAt(x, y) === "fort") score += 3;
  if (kindAt(x, y) === "ford") score -= 4; // nobody loiters in the river
  score -= exposure(units, unit, x, y) * 1.1;
  // Prefer not to wander: a tiny cost per tile keeps formations coherent
  // instead of every unit sprinting to its personal optimum.
  score -= dist(home.x, home.y, x, y) * 0.15;
  unit.x = home.x; unit.y = home.y;
  return score;
}

// Choose this enemy's whole activation: { path, target } where path is the
// tile list to walk (possibly just [start]) and target is a player unit or
// null for a pure advance. main.js animates the walk and resolves combat.
export function planActivation(units, unit) {
  const reach = reachable(units, unit);
  const stand = standable(units, unit, reach);
  const foes = living(units, "player");
  if (!foes.length) return { path: [[unit.x, unit.y]], target: null };

  let best = null; // { score, x, y, target }
  for (const node of stand.values()) {
    for (const target of targetsFrom(units, unit, node.x, node.y)) {
      const score = scorePlan(units, unit, node.x, node.y, target);
      if (!best || score > best.score) best = { score, x: node.x, y: node.y, target };
    }
  }

  const wounded = unit.hp <= unit.maxHp / 3;
  const canKill = best && best.target && forecast(units, unit, best.target).lethal;

  // Fall back to a fort to heal, if one is reachable and no kill is on.
  if (wounded && !canKill) {
    for (const node of stand.values()) {
      if (kindAt(node.x, node.y) !== "fort") continue;
      return { path: pathTo(reach, node.x, node.y), target: null, note: "falls back to the fort" };
    }
  }

  // A worthwhile attack beats advancing. The threshold stops the AI from
  // taking a hopeless 25%-into-the-forest shot when walking closer and
  // threatening properly next turn is worth more.
  if (best && best.score > 8) {
    return { path: pathTo(reach, best.x, best.y), target: best.target };
  }

  // Advance: minimise distance to the nearest foe, tie-broken by cover.
  // The bridge funnels this naturally — distance is measured through
  // reachable tiles only, so the river is never "crossed" by wishful
  // straight-line thinking; units queue for the bridge like everyone else.
  let advance = null;
  for (const node of stand.values()) {
    const nearest = Math.min(...foes.map((f) => dist(node.x, node.y, f.x, f.y)));
    const ground = terrainAt(node.x, node.y);
    let score = -nearest * 4 + ground.def * 1.6 + ground.avoid * 0.05;
    if (kindAt(node.x, node.y) === "ford") score -= 3;
    score -= exposure(units, unit, node.x, node.y) * 0.7;
    if (!advance || score > advance.score) advance = { score, x: node.x, y: node.y };
  }
  // If even the best advance is the tile it already occupies, hold ground.
  return { path: pathTo(reach, advance.x, advance.y), target: null };
}

// Activation order for the enemy phase: ranged and splash units first
// (they soften the line), then the fast, then the brutes last so their
// bulk does not block the bridge for everyone behind them.
export function activationOrder(units) {
  const weight = (u) => {
    const c = classOf(u);
    if (c.splash) return 0;
    if (c.range[1] >= 2) return 1;
    return 2 + (10 - u.spd) * 0.1;
  };
  return living(units, "enemy")
    .filter((u) => !u.acted)
    .sort((a, b) => weight(a) - weight(b) || a.id - b.id);
}
