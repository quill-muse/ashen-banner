// combat.js — the arithmetic of violence, and the forecast panel's numbers.
//
// Design rule: nothing in combat is hidden. Before the player commits, the
// forecast shows damage, hit chance and whether a counterattack is coming,
// with the terrain and speed reasons spelled out. When a swing misses, the
// log says why ("the forest swallowed it") instead of leaving a bare MISS
// to feel like the dice cheated. The same forecast function feeds the
// panel, the enemy AI's target scoring and the resolution, so what is
// promised is exactly what is rolled.

import { dist, terrainAt } from "./terrain.js";
import { classOf, reachOf } from "./units.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// One direction of an exchange: attacker swinging at defender, both
// standing where they currently stand. Returns everything the forecast
// panel prints and everything resolution needs.
//
//   damage  = attacker's ATK minus defender's DEF and terrain defence,
//             floored at 1 so armour never makes a unit literally immune.
//   hit     = 78 base, +4 per point of SPD advantage, +10 if the attacker
//             holds a hill, minus the defender's terrain avoid. Clamped
//             to 25..97: there is always a chance, never a certainty.
//   crit    = 6 + SPD advantage, clamped 2..25, for 1.6x damage.
export function swing(attacker, defender) {
  const ground = terrainAt(defender.x, defender.y);
  const perch = terrainAt(attacker.x, attacker.y);
  const damage = Math.max(1, attacker.atk - defender.def - ground.def);
  const speedEdge = attacker.spd - defender.spd;
  const hit = clamp(
    78 + speedEdge * 4 + (perch.name === "Hill" ? 10 : 0) - ground.avoid,
    25, 97,
  );
  const crit = clamp(6 + speedEdge, 2, 25);
  return { damage, hit, crit, ground, perch };
}

// Can `defender` answer `attacker`? Only if the attacker stands inside the
// defender's weapon reach from the defender's tile (an archer cannot
// counter an adjacent swordsman; a mage splashing from 2 tiles invites no
// answer from a brute). Splash attacks never draw a counter at all — the
// fireball arrives from too far and too fast.
export function canCounter(attacker, defender) {
  if (classOf(attacker).splash) return false;
  const [minR, maxR] = reachOf(defender);
  const d = dist(attacker.x, attacker.y, defender.x, defender.y);
  return d >= minR && d <= maxR;
}

// The full forecast for attacker -> defender, including splash victims and
// the counter. `splash` lists the extra units a fireball would catch
// (enemies of the attacker orthogonally adjacent to the target tile) with
// their halved damage. The panel renders this object; the AI scores it.
export function forecast(units, attacker, defender) {
  const main = swing(attacker, defender);
  const cls = classOf(attacker);
  let splash = [];
  if (cls.splash) {
    splash = units
      .filter((u) => !u.dead && u.side !== attacker.side && u.id !== defender.id
        && dist(u.x, u.y, defender.x, defender.y) === 1)
      .map((u) => ({
        unit: u,
        damage: Math.max(1, Math.floor(swing(attacker, u).damage / 2)),
      }));
  }
  const counter = canCounter(attacker, defender) && defender.hp > main.damage
    ? swing(defender, attacker)
    : null;
  return {
    attacker, defender,
    damage: main.damage, hit: main.hit, crit: main.crit,
    lethal: main.damage >= defender.hp,
    splash,
    counter, // null = no counter coming (out of reach, splash, or lethal)
    counterBlockedByDeath: canCounter(attacker, defender) && defender.hp <= main.damage,
  };
}

// Why a swing missed, in words. The biggest single contributor to the
// miss is named: forest cover, fort walls, the hill the defender holds,
// or plain speed. This one line of explanation is the difference between
// "the game cheated me" and "I should not have shot into the trees".
export function missReason(attacker, defender) {
  const ground = terrainAt(defender.x, defender.y);
  if (ground.name === "Forest") return "the forest swallowed it";
  if (ground.name === "Fort") return "it broke on the fort wall";
  if (ground.name === "Hill") return "it fell short up the hill";
  if (defender.spd - attacker.spd >= 3) return `${defender.name} was too quick`;
  return "it went wide";
}

// Resolve one swing against the dice. `rng` is injected so screenshot
// scenes and playtests can be deterministic. Returns an event describing
// what happened; applying HP and writing the log is the caller's job, so
// animation timing stays in one place (main.js).
export function rollSwing(attacker, defender, rng) {
  const s = swing(attacker, defender);
  const roll = Math.floor(rng() * 100);
  if (roll >= s.hit) {
    return { hit: false, crit: false, damage: 0, roll, needed: s.hit,
             reason: missReason(attacker, defender) };
  }
  const crit = rng() * 100 < s.crit;
  const damage = crit ? Math.round(s.damage * 1.6) : s.damage;
  return { hit: true, crit, damage, roll, needed: s.hit, reason: "" };
}

// Expected damage of a forecast, for AI scoring: damage weighted by hit
// chance, plus splash, minus the expected counter. A kill is worth a
// premium because a dead unit deals no damage next phase either.
export function expectedValue(f) {
  let v = (f.damage * f.hit) / 100;
  if (f.lethal) v += 6 + f.defender.atk * 0.4;
  for (const s of f.splash) v += (s.damage * f.hit) / 100 + (s.damage >= s.unit.hp ? 5 : 0);
  if (f.counter) v -= (f.counter.damage * f.counter.hit) / 100 * 0.8;
  return v;
}
