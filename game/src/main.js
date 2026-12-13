// main.js — Ashen Banner: game state, turn flow, and the glue.
//
// The rules modules (terrain, units, pathfinding, combat, enemy-ai) are
// pure; the render modules only draw; input only translates. This file
// owns the one mutable state object `g` and every transition it can make:
//
//   idle ──click ready banner──▶ selected ──click blue tile──▶ moved
//     ▲                            │  │                          │
//     │                            │  └─click bracketed foe──────┤
//     │                            ▼                             ▼
//     └──── unit done ◀── confirm ── forecast ◀──click bracketed foe
//   Esc walks back one step (forecast → moved → undo move → idle).
//   End Turn (or every banner done) ─▶ enemy phase ─▶ next player phase.
//
// Combat resolution is async so swings, counters, fireballs and deaths
// land one readable beat at a time; `g.busy` locks input while the field
// is moving. The enemy phase is the same machinery driven by enemy-ai.js.

import { COLS, ROWS, dist, terrainAt } from "./terrain.js";
import { classOf, freshArmies, living, unitAt } from "./units.js";
import {
  healTargetsFrom, pathTo, reachable, standable, strikeTiles, targetsFrom,
} from "./pathfinding.js";
import { forecast, rollSwing } from "./combat.js";
import { activationOrder, planActivation } from "./enemy-ai.js";
import { isMuted, setMuted, sfx } from "./audio.js";
import { LAYOUT, drawBoard } from "./render-board.js";
import { drawUnits } from "./render-units.js";
import {
  drawBanner, drawEffects, drawGameOver, drawHelp, drawSidePanel, drawStrip,
} from "./render-panels.js";
import { attachInput } from "./input.js";

// --- deterministic dice ----------------------------------------------------
// A seeded RNG so screenshot scenes and playtests replay identically, and
// so a player who shares a ?seed= link shares the same battle's luck.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed")) || 20261213;
const rng = mulberry32(seed);
const shot = params.get("shot");

// --- state -----------------------------------------------------------------

const g = {
  units: freshArmies(),
  turn: 1,
  phase: "player", // "player" | "enemy"
  over: null, // null | "victory" | "defeat"
  busy: false, // animation / enemy phase in progress: input locked
  mode: "idle", // idle | selected | moved | forecast | heal
  selectedId: null,
  activeId: null, // enemy currently activating (ring highlight)
  inspect: null, // unit shown in the side panel card
  moveTiles: null, // Map of standable tiles for the selected unit
  reachMap: null, // full Dijkstra map behind moveTiles (for paths)
  strikeSet: null, // Set of red overlay tile indices
  targets: [], // bracketed units clickable right now
  path: null, // hovered path preview
  forecast: null,
  healForecast: null,
  origin: null, // where the selected unit stood before moving (undo)
  cursor: { x: 3, y: 4 },
  hover: null,
  mouse: null,
  buttons: [],
  prompt: "",
  hint: "",
  log: [],
  floaters: [],
  particles: [],
  showHelp: false,
  muted: false,
  bannerPulse: 0,
  stats: { dealt: 0, taken: 0, healed: 0 },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, shot ? Math.min(ms, 30) : ms));
const selected = () => g.units.find((u) => u.id === g.selectedId) || null;

function log(text, colour) {
  g.log.push({ text, colour });
  if (g.log.length > 60) g.log.shift();
}

function floater(unit, text, colour, size = 21) {
  g.floaters.push({ x: unit.x, y: unit.y, text, colour, size, rise: 0, life: 1 });
}

function burst(unit, colour, n = 16, speed = 1) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const v = (0.4 + rng()) * 26 * speed;
    g.particles.push({
      x: unit.x, y: unit.y, dx: 0, dy: -6,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 18,
      r: 2 + rng() * 3.4, colour, life: 0.7 + rng() * 0.5,
    });
  }
}

// --- selection & overlays --------------------------------------------------

function clearSelection() {
  g.mode = "idle";
  g.selectedId = null;
  g.moveTiles = null;
  g.reachMap = null;
  g.strikeSet = null;
  g.targets = [];
  g.path = null;
  g.forecast = null;
  g.healForecast = null;
  g.origin = null;
}

function selectUnit(unit) {
  g.selectedId = unit.id;
  g.inspect = unit;
  g.cursor = { x: unit.x, y: unit.y };
  g.origin = { x: unit.x, y: unit.y };
  g.forecast = null;
  g.healForecast = null;
  if (unit.moved) {
    enterMoved(unit);
  } else {
    g.mode = "selected";
    g.reachMap = reachable(g.units, unit);
    g.moveTiles = standable(g.units, unit, g.reachMap);
    g.strikeSet = strikeTiles(g.units, unit, g.moveTiles);
    g.targets = [
      ...targetsFrom(g.units, unit),
      ...(classOf(unit).heal ? healTargetsFrom(g.units, unit) : []),
    ];
  }
  sfx.select();
}

// After movement (or when re-selecting a unit that already moved): the
// choice is strike, mend, or wait. Brackets show exactly who is in reach.
function enterMoved(unit) {
  g.mode = "moved";
  g.moveTiles = null;
  g.strikeSet = null;
  g.path = null;
  g.targets = [
    ...targetsFrom(g.units, unit),
    ...(classOf(unit).heal ? healTargetsFrom(g.units, unit) : []),
  ];
}

function openForecast(attacker, defender) {
  g.forecast = forecast(g.units, attacker, defender);
  g.healForecast = null;
  g.mode = "forecast";
  g.inspect = defender;
  sfx.select();
}

function openHeal(healer, target) {
  const amount = Math.min(classOf(healer).heal, target.maxHp - target.hp);
  g.healForecast = { healer, target, amount };
  g.forecast = null;
  g.mode = "heal";
  g.inspect = target;
  sfx.select();
}

// --- movement animation ------------------------------------------------------

// Walk a unit tile by tile along a path, easing between tiles. The unit's
// logical x/y jump to the destination first (so targeting maths during
// the walk already sees the truth); px/py are purely cosmetic.
async function walk(unit, path) {
  if (!path || path.length < 2) return;
  const [dx, dy] = path[path.length - 1];
  unit.x = dx; unit.y = dy;
  for (let i = 1; i < path.length; i++) {
    const [tx, ty] = path[i];
    const [fx, fy] = path[i - 1];
    const steps = shot ? 2 : 9;
    for (let s = 1; s <= steps; s++) {
      unit.px = fx + ((tx - fx) * s) / steps;
      unit.py = fy + ((ty - fy) * s) / steps;
      await sleep(16);
    }
    sfx.step();
  }
  unit.px = dx; unit.py = dy;
}

// --- combat resolution -------------------------------------------------------

function applyDamage(source, target, amount) {
  target.hp = Math.max(0, target.hp - amount);
  if (source && source.side === "player") g.stats.dealt += amount;
  if (target.side === "player") g.stats.taken += amount;
  target.flash = 1;
  target.shake = 1;
  if (target.hp <= 0 && !target.dead) {
    target.dead = true;
    floater(target, "FALLEN", "#ff8a70", 24);
    burst(target, target.side === "player" ? "#7fb0ec" : "#e07a6a", 26, 1.3);
    log(`${target.name} the ${classOf(target).title} falls!`,
      target.side === "player" ? "#ff9a86" : "#8fe3a8");
    sfx.fall();
  }
}

// One swing, with its beat of animation and its line in the log. Misses
// explain themselves (combat.js names the reason).
async function resolveSwing(attacker, defender, { splash = false } = {}) {
  sfx.swing();
  await sleep(190);
  const result = rollSwing(attacker, defender, rng);
  if (!result.hit) {
    floater(defender, "MISS", "#cfd8e3", 19);
    log(`${attacker.name} ${splash ? "splashes" : "strikes"} ${defender.name} — miss, ${result.reason}.`, "#b7a888");
    sfx.miss();
    await sleep(330);
    return result;
  }
  const amount = splash ? Math.max(1, Math.floor(result.damage / 2)) : result.damage;
  floater(defender, result.crit ? `CRIT ${amount}` : `-${amount}`,
    result.crit ? "#ffd94e" : defender.side === "player" ? "#ff9a86" : "#ffe9b0",
    result.crit ? 27 : 22);
  burst(defender, result.crit ? "#ffd94e" : "#f0d9a8", result.crit ? 22 : 13);
  log(`${attacker.name} ${splash ? "splashes" : "hits"} ${defender.name} for ${amount}${result.crit ? " — critical!" : ""}.`,
    defender.side === "player" ? "#f0b8a8" : "#e8dcc4");
  if (result.crit) sfx.crit(); else sfx.hit();
  applyDamage(attacker, defender, amount);
  await sleep(400);
  return result;
}

// A full attack: main swing, fireball splash, then the counter if the
// defender lives and can reach. Mirrors forecast() exactly.
async function resolveAttack(attacker, defender) {
  const cls = classOf(attacker);
  if (cls.splash) {
    sfx.fireball();
    burst(defender, "#f08232", 30, 1.5);
    burst(defender, "#ffd94e", 16, 1);
    await sleep(240);
  }
  const promised = cls.splash ? forecast(g.units, attacker, defender).splash : [];
  const main = await resolveSwing(attacker, defender);
  if (cls.splash) {
    // Splash victims take exactly the halved damage the forecast promised
    // (no second dice roll): if the fireball lands, the edges burn too.
    for (const { unit: victim, damage } of promised) {
      if (victim.dead) continue;
      if (main.hit) {
        floater(victim, `-${damage}`, "#f0a35e", 19);
        burst(victim, "#f08232", 10, 0.9);
        log(`${attacker.name} splashes ${victim.name} for ${damage}.`, "#f0a35e");
        applyDamage(attacker, victim, damage);
        await sleep(300);
      } else {
        floater(victim, "MISS", "#cfd8e3", 17);
        await sleep(160);
      }
    }
  }
  if (!defender.dead && !attacker.dead) {
    const f = forecast(g.units, attacker, defender);
    if (f.counter || (cls.splash === undefined && f.counter)) {
      log(`${defender.name} counters!`, "#b7a888");
      await resolveSwing(defender, attacker);
    } else if (!cls.splash && f.counterBlockedByDeath) {
      // Defender died to the main swing; applyDamage already logged it.
    }
  }
  checkGameOver();
}

async function resolveHeal(healer, target) {
  const amount = Math.min(classOf(healer).heal, target.maxHp - target.hp);
  target.hp += amount;
  g.stats.healed += amount;
  floater(target, `+${amount}`, "#8fe3a8", 23);
  burst(target, "#8fe3a8", 18, 0.7);
  log(`${healer.name} mends ${target.name} for ${amount} HP.`, "#8fe3a8");
  sfx.heal();
  await sleep(420);
}

function checkGameOver() {
  if (g.over) return;
  if (living(g.units, "enemy").length === 0) {
    g.over = "victory";
    log(`Victory on turn ${g.turn}. The ford holds.`, "#8fe3a8");
    sfx.victory();
  } else if (living(g.units, "player").length === 0) {
    g.over = "defeat";
    log("Every banner has fallen.", "#ff9a86");
    sfx.defeat();
  }
  if (g.over) clearSelection();
}

// --- finishing a player unit -------------------------------------------------

async function finishUnit(unit) {
  unit.acted = true;
  clearSelection();
  g.inspect = unit;
  if (!g.over && living(g.units, "player").every((u) => u.acted)) {
    log("Every banner has acted — enemy phase.", "#b7a888");
    await sleep(350);
    await enemyPhase();
  }
}

async function confirmForecast() {
  if (g.busy || !g.forecast) return;
  const { attacker, defender } = g.forecast;
  g.busy = true;
  g.forecast = null;
  g.targets = [];
  sfx.confirm();
  await resolveAttack(attacker, defender);
  g.busy = false;
  if (!g.over) await finishUnit(attacker);
}

async function confirmHeal() {
  if (g.busy || !g.healForecast) return;
  const { healer, target } = g.healForecast;
  g.busy = true;
  g.healForecast = null;
  g.targets = [];
  await resolveHeal(healer, target);
  g.busy = false;
  if (!g.over) await finishUnit(healer);
}

async function waitUnit() {
  const unit = selected();
  if (!unit || g.busy) return;
  log(`${unit.name} holds position.`, "#8a7a5e");
  sfx.confirm();
  await finishUnit(unit);
}

// --- phases ------------------------------------------------------------------

function fortHealing(side) {
  for (const u of living(g.units, side)) {
    const ground = terrainAt(u.x, u.y);
    if (ground.heal > 0 && u.hp < u.maxHp) {
      const amount = Math.min(ground.heal, u.maxHp - u.hp);
      u.hp += amount;
      floater(u, `+${amount}`, "#8fe3a8", 18);
      log(`${u.name} rests in the fort (+${amount} HP).`, "#8fe3a8");
    }
  }
}

async function enemyPhase() {
  if (g.over) return;
  clearSelection();
  g.phase = "enemy";
  g.bannerPulse = 1;
  sfx.enemyPhase();
  log(`— Enemy phase, turn ${g.turn} —`, "#e07a6a");
  fortHealing("enemy");
  g.busy = true;
  await sleep(650);

  for (const unit of activationOrder(g.units)) {
    if (g.over || unit.dead) break;
    g.activeId = unit.id;
    g.inspect = unit;
    g.cursor = { x: unit.x, y: unit.y };
    const plan = planActivation(g.units, unit);
    if (plan.note) log(`${unit.name} ${plan.note}.`, "#b7a888");
    await walk(unit, plan.path);
    unit.moved = true;
    if (plan.target && !plan.target.dead) {
      // The plan was made from the destination tile; re-check reach in
      // case the target died to an earlier splash this phase.
      const stillThere = targetsFrom(g.units, unit).some((u) => u.id === plan.target.id);
      if (stillThere) await resolveAttack(unit, plan.target);
    }
    unit.acted = true;
    g.activeId = null;
    await sleep(240);
  }

  g.busy = false;
  if (g.over) return;
  g.turn += 1;
  g.phase = "player";
  g.bannerPulse = 1;
  for (const u of g.units) { u.acted = false; u.moved = false; }
  sfx.playerPhase();
  log(`— Player phase, turn ${g.turn} —`, "#7fb0ec");
  fortHealing("player");
  const first = living(g.units, "player")[0];
  if (first) { g.cursor = { x: first.x, y: first.y }; g.inspect = first; }
}

async function endTurn() {
  if (g.busy || g.over || g.phase !== "player") return;
  clearSelection();
  log("You end the phase. The Company moves.", "#b7a888");
  await enemyPhase();
}

function restart() {
  g.units = freshArmies();
  g.turn = 1;
  g.phase = "player";
  g.over = null;
  g.busy = false;
  g.activeId = null;
  g.log = [];
  g.floaters = [];
  g.particles = [];
  g.stats = { dealt: 0, taken: 0, healed: 0 };
  clearSelection();
  g.inspect = g.units[0];
  g.cursor = { x: g.units[0].x, y: g.units[0].y };
  g.bannerPulse = 1;
  log("Turn 1. The Company holds the far bank; the bridge is the prize.", "#e8dcc4");
  log("Click a banner-blue unit to move. Blue = move, red = strike range.", "#b7a888");
}

// --- input intentions --------------------------------------------------------

async function onTile(x, y) {
  if (g.showHelp) { g.showHelp = false; return; }
  if (g.over || g.busy || g.phase !== "player") return;
  g.cursor = { x, y };
  const clicked = unitAt(g.units, x, y);
  const unit = selected();

  if (g.mode === "forecast" || g.mode === "heal") {
    // Clicking the forecast target again confirms; clicking elsewhere
    // backs out to target choice. No accidental commitments.
    const target = g.forecast ? g.forecast.defender : g.healForecast.target;
    if (clicked && clicked.id === target.id) {
      if (g.mode === "forecast") await confirmForecast(); else await confirmHeal();
    } else {
      g.forecast = null; g.healForecast = null;
      if (unit) enterMoved(unit);
      sfx.cancel();
    }
    return;
  }

  if (unit && (g.mode === "selected" || g.mode === "moved")) {
    // Strike / mend a bracketed unit.
    if (clicked && g.targets.some((u) => u.id === clicked.id)) {
      if (clicked.side === "player") openHeal(unit, clicked);
      else openForecast(unit, clicked);
      return;
    }
    // Move to a blue tile.
    if (g.mode === "selected" && g.moveTiles && g.moveTiles.has(y * COLS + x)
        && !(x === unit.x && y === unit.y)) {
      const path = pathTo(g.reachMap, x, y);
      g.busy = true;
      g.moveTiles = null; g.strikeSet = null; g.path = null; g.targets = [];
      await walk(unit, path);
      unit.moved = true;
      g.busy = false;
      g.inspect = unit;
      enterMoved(unit);
      if (!g.targets.length) {
        log(`${unit.name} moves. Nothing in reach — Wait, or Esc to undo.`, "#8a7a5e");
      }
      return;
    }
    // Clicking the unit itself: stay and choose a target / wait.
    if (clicked && clicked.id === unit.id) {
      if (g.mode === "selected") { unit.moved = true; enterMoved(unit); }
      return;
    }
    // Clicking another ready banner switches selection (only before moving).
    if (clicked && clicked.side === "player" && !clicked.acted && !unit.moved) {
      selectUnit(clicked);
      return;
    }
    if (clicked) { g.inspect = clicked; return; }
    return;
  }

  // Idle: select a ready banner, otherwise inspect whatever was clicked.
  if (clicked && clicked.side === "player" && !clicked.acted) {
    selectUnit(clicked);
  } else if (clicked) {
    g.inspect = clicked;
    if (clicked.side === "player" && clicked.acted) {
      log(`${clicked.name} has already acted this phase.`, "#8a7a5e");
    }
  }
}

function onHover(tile) {
  g.hover = tile;
  if (!tile) { g.path = null; return; }
  const unit = selected();
  if (unit && g.mode === "selected" && g.moveTiles && g.moveTiles.has(tile.y * COLS + tile.x)) {
    g.path = pathTo(g.reachMap, tile.x, tile.y);
  } else {
    g.path = null;
  }
  if (!g.busy && g.phase === "player") {
    const u = unitAt(g.units, tile.x, tile.y);
    if (u && g.mode === "idle") g.inspect = u;
  }
}

function onBack() {
  if (g.showHelp) { g.showHelp = false; return; }
  if (g.busy || g.over) return;
  const unit = selected();
  if (g.mode === "forecast" || g.mode === "heal") {
    g.forecast = null; g.healForecast = null;
    if (unit) enterMoved(unit);
    sfx.cancel();
  } else if (g.mode === "moved" && unit && g.origin
      && (unit.x !== g.origin.x || unit.y !== g.origin.y)) {
    // Undo the move: back to the origin tile, movement restored.
    unit.x = g.origin.x; unit.y = g.origin.y;
    unit.px = unit.x; unit.py = unit.y;
    unit.moved = false;
    selectUnit(unit);
    log(`${unit.name} steps back. Move undone.`, "#8a7a5e");
    sfx.cancel();
  } else if (g.mode === "moved" && unit) {
    unit.moved = false;
    selectUnit(unit);
    sfx.cancel();
  } else if (g.mode === "selected") {
    clearSelection();
    sfx.cancel();
  }
}

async function onConfirm() {
  if (g.showHelp) { g.showHelp = false; return; }
  if (g.over) { restart(); return; }
  if (g.mode === "forecast") { await confirmForecast(); return; }
  if (g.mode === "heal") { await confirmHeal(); return; }
  await onTile(g.cursor.x, g.cursor.y);
}

function onKey(action) {
  if (action === "help") { g.showHelp = !g.showHelp; return; }
  if (action === "mute") {
    setMuted(!isMuted());
    g.muted = isMuted();
    return;
  }
  if (action === "restart") { restart(); return; }
  if (g.showHelp) { g.showHelp = false; return; }
  if (action === "back") { onBack(); return; }
  if (action === "end-turn") { endTurn(); return; }
  if (action === "wait") { waitUnit(); return; }
  const delta = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[action];
  if (delta) {
    g.cursor = {
      x: Math.max(0, Math.min(COLS - 1, g.cursor.x + delta[0])),
      y: Math.max(0, Math.min(ROWS - 1, g.cursor.y + delta[1])),
    };
    onHover(g.cursor);
    const u = unitAt(g.units, g.cursor.x, g.cursor.y);
    if (u) g.inspect = u;
  }
}

function onButton(id) {
  if (id === "confirm") onConfirm();
  else if (id === "cancel") onBack();
  else if (id === "wait") waitUnit();
  else if (id === "end-turn") endTurn();
  else if (id === "help") g.showHelp = !g.showHelp;
  else if (id === "restart") restart();
}

// --- prompt + buttons (rebuilt every frame from state) -----------------------

function refreshChrome() {
  const unit = selected();
  const ready = living(g.units, "player").filter((u) => !u.acted).length;
  if (g.over === "victory") {
    g.prompt = "Victory — the ford holds.";
    g.hint = "Press R to refight the crossing.";
  } else if (g.over === "defeat") {
    g.prompt = "Defeat — the banner falls.";
    g.hint = "Press R and try the forest this time.";
  } else if (g.phase === "enemy") {
    g.prompt = "Enemy phase — the Company moves…";
    g.hint = "Watch who they hunt. The log explains every miss.";
  } else if (g.mode === "forecast" && g.forecast) {
    const f = g.forecast;
    g.prompt = `${f.attacker.name} → ${f.defender.name}: ${f.damage} dmg at ${f.hit}%${f.lethal ? " — lethal" : ""}.`;
    g.hint = "Confirm to strike, Esc to reconsider. The counter (if any) is in the forecast.";
  } else if (g.mode === "heal" && g.healForecast) {
    g.prompt = `${g.healForecast.healer.name} mends ${g.healForecast.target.name} for ${g.healForecast.amount} HP.`;
    g.hint = "Confirm to mend, Esc to reconsider.";
  } else if (g.mode === "selected" && unit) {
    g.prompt = `${unit.name} the ${classOf(unit).title} — move ${unit.move}. Blue tiles move, red tiles can be struck.`;
    g.hint = g.targets.length
      ? "A bracketed foe is already in reach: click it to strike without moving."
      : "Hover a blue tile to preview the path. Esc deselects.";
  } else if (g.mode === "moved" && unit) {
    g.prompt = g.targets.length
      ? `${unit.name} has moved. Click a bracketed target, or Wait.`
      : `${unit.name} has moved. Nothing in reach — Wait, or Esc to undo the move.`;
    g.hint = "Esc undoes the move while no strike has been made.";
  } else {
    g.prompt = ready
      ? `Player phase, turn ${g.turn}. ${ready} banner${ready === 1 ? "" : "s"} ready — click one.`
      : `Player phase, turn ${g.turn}.`;
    g.hint = "Forest hides, hills reach, the bridge decides. E ends the phase.";
  }

  const y = LAYOUT.stripY + 62, h = 28;
  const buttons = [];
  let bx = LAYOUT.boardX + 12;
  const add = (id, label, w, primary = false, enabled = true) => {
    buttons.push({ id, label, x: bx, y, w, h, primary, enabled });
    bx += w + 10;
  };
  if (g.mode === "forecast") { add("confirm", "⚔ Strike!", 130, true); add("cancel", "Back (Esc)", 120); }
  else if (g.mode === "heal") { add("confirm", "✚ Mend", 130, true); add("cancel", "Back (Esc)", 120); }
  else if (g.mode === "moved") { add("wait", "Wait (Space)", 140, true); add("cancel", "Undo move", 130); }
  else if (g.mode === "selected") { add("wait", "Wait here", 130); add("cancel", "Deselect", 120); }
  add("help", "Help (H)", 110);
  add("restart", "Restart (R)", 130);
  // End Turn pinned to the strip's right end.
  buttons.push({
    id: g.over ? "restart" : "end-turn",
    label: g.over ? "Play Again (R)" : "End Turn (E)",
    x: LAYOUT.boardX + 12 * LAYOUT.tile - 158, y, w: 170, h,
    primary: g.mode === "idle" && g.phase === "player",
    enabled: !g.busy && (g.over !== null || g.phase === "player"),
  });
  g.buttons = buttons;
}

// --- screenshot scenes ---------------------------------------------------------
// ?shot=1|2|3 stages a real mid-battle position using the game's own state
// (units relocated, HP spent, log written, a unit selected / a forecast
// open) so screenshots are honest renders of the game being played, not
// mock-ups. Normal play never takes this path.

function stageShot(which) {
  const byName = (n) => g.units.find((u) => u.name === n);
  const place = (n, x, y, hp) => {
    const u = byName(n);
    u.x = x; u.y = y; u.px = x; u.py = y;
    if (hp !== undefined) u.hp = hp;
    return u;
  };
  g.turn = 3;
  g.log = [];
  if (which === "1") {
    // Cover: Rook the cavalry selected at the bridge mouth, move + strike
    // overlays up, armies closing. The whole game in one frame.
    place("Bram", 5, 4, 26); place("Sella", 4, 5, 20); place("Ivo", 3, 6, 18);
    place("Maud", 4, 3, 17); place("Rook", 5, 5, 25);
    place("Ghor", 8, 4, 30); place("Vex", 8, 3, 19); place("Pell", 10, 1, 19);
    place("Odile", 9, 5, 18); place("Sten", 8, 7, 26);
    place("Marrow", 9, 3, 23); place("Hask", 8, 6, 34);
    log("— Player phase, turn 3 —", "#7fb0ec");
    log("Sella hits Vex for 6 from the trees.", "#e8dcc4");
    log("Ghor counters Bram — miss, it broke on the fort wall.", "#b7a888");
    log("Rook can reach the bridge. The Company is coming over.", "#e8dcc4");
    selectUnit(byName("Rook"));
    g.cursor = { x: 7, y: 4 };
    g.path = pathTo(g.reachMap, 7, 4);
  } else if (which === "2") {
    // Forecast: Ivo's fireball into the clump on the east bank, splash
    // victims and all. Bram holds the bridge tile itself.
    place("Bram", 7, 4, 21); place("Sella", 4, 3, 20); place("Ivo", 6, 5, 15);
    place("Maud", 5, 5, 20); place("Rook", 5, 7, 19);
    place("Ghor", 9, 4, 24); place("Vex", 8, 4, 14); place("Pell", 10, 1, 13);
    place("Odile", 8, 5, 18); place("Sten", 8, 7, 26);
    place("Marrow", 9, 5, 23); place("Hask", 8, 6, 29);
    byName("Bram").acted = true;
    log("— Player phase, turn 3 —", "#7fb0ec");
    log("Bram holds the bridge. Ivo steps to the bank.", "#e8dcc4");
    log("Odile's escort crowds around her. A mistake.", "#f0a35e");
    const ivo = byName("Ivo");
    selectUnit(ivo);
    ivo.moved = true;
    enterMoved(ivo);
    openForecast(ivo, byName("Odile"));
    g.cursor = { x: 8, y: 5 };
  } else if (which === "3") {
    // Enemy phase mid-resolution: hexer splashing the line, floaters up.
    g.turn = 4;
    place("Bram", 6, 4, 18); place("Sella", 4, 5, 14); place("Ivo", 4, 6, 11);
    place("Maud", 5, 5, 20); place("Rook", 6, 7, 16);
    place("Ghor", 7, 4, 19); place("Vex", 8, 4, 9); place("Pell", 9, 3, 19);
    place("Odile", 8, 5, 18); place("Sten", 7, 7, 21);
    place("Marrow", 9, 4, 23); place("Hask", 8, 6, 27);
    g.phase = "enemy";
    g.activeId = byName("Odile").id;
    g.inspect = byName("Odile");
    g.cursor = { x: 8, y: 5 };
    log("— Enemy phase, turn 4 —", "#e07a6a");
    log("Pell hits Sella for 5 from the hill.", "#f0b8a8");
    log("Odile's cinder hex bursts over the bridge line!", "#f0a35e");
    log("Bram takes 7. Rook is splashed for 3.", "#f0b8a8");
    floater(byName("Bram"), "-7", "#ff9a86", 24);
    floater(byName("Rook"), "-3", "#ff9a86", 20);
    floater(byName("Vex"), "MISS", "#cfd8e3", 18);
    burst(byName("Bram"), "#a8e063", 22, 1.3);
    burst(byName("Odile"), "#a8e063", 14, 0.9);
  }
  refreshChrome();
}

// --- boot & frame loop ---------------------------------------------------------

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");

restart();
if (shot) stageShot(shot);

attachInput(canvas, g, {
  onTile, onHover, onButton, onKey, onConfirm,
  onOutside: () => { if (g.showHelp) g.showHelp = false; },
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(50, now - last);
  last = now;
  // Decay timers and effects.
  g.bannerPulse = Math.max(0, g.bannerPulse - dt * 0.0022);
  for (const u of g.units) {
    u.flash = Math.max(0, u.flash - dt * 0.004);
    u.shake = Math.max(0, u.shake - dt * 0.003);
    if (!g.busy) { u.px += (u.x - u.px) * 0.2; u.py += (u.y - u.py) * 0.2; }
  }
  for (const f of g.floaters) { f.rise += dt * 0.045; f.life -= dt * 0.00075; }
  g.floaters = g.floaters.filter((f) => f.life > 0);
  for (const p of g.particles) {
    p.dx += (p.vx * dt) / 1000;
    p.dy += (p.vy * dt) / 1000;
    p.vy += dt * 0.05;
    p.life -= dt * 0.0011;
  }
  g.particles = g.particles.filter((p) => p.life > 0);

  refreshChrome();
  ctx.clearRect(0, 0, LAYOUT.W, LAYOUT.H);
  ctx.fillStyle = "#201913";
  ctx.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
  drawBanner(ctx, g, now);
  drawBoard(ctx, g, now);
  drawUnits(ctx, g, now);
  drawEffects(ctx, g);
  drawSidePanel(ctx, g);
  drawStrip(ctx, g);
  drawHelp(ctx, g);
  drawGameOver(ctx, g);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A small handle for the playtest harness: same intentions a player has,
// plus read access to state for assertions. Not used by the game itself.
window.ASHEN = { g, onTile, onKey, onConfirm, onButton, restart, endTurn };
