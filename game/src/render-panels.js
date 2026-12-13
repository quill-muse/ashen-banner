// render-panels.js — everything that is not the board: the phase banner,
// the right-hand panel (objective, roster, unit card / forecast, combat
// log), the bottom action strip, floating combat text, particles, and the
// help / victory / defeat overlays.
//
// The forecast panel is the heart of the game's feel. It answers, before
// any commitment: how much damage, how likely, does it kill, who else does
// the fireball catch, and what comes back at me. Numbers are big, reasons
// are small underneath. If the player is surprised by an outcome, this
// panel has failed at its one job.

import { LAYOUT, tilePx, tilePy } from "./render-board.js";
import { SIDE_COLOURS } from "./render-units.js";
import { terrainAt } from "./terrain.js";
import { classOf, living, reachOf, statusOf } from "./units.js";

const INK = "#f0e4c8";
const DIM = "#b7a888";
const FAINT = "#8a7a5e";
const PANEL = "#241c12";
const PANEL_EDGE = "#57462c";

function panel(ctx, x, y, w, h, fill = PANEL) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function text(ctx, str, x, y, { font = "14px Georgia, serif", colour = INK, align = "left" } = {}) {
  ctx.font = font;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

// --- top banner ----------------------------------------------------------

export function drawBanner(ctx, g, time) {
  const { W } = LAYOUT;
  // Parchment-dark bar across the top of the canvas.
  const grad = ctx.createLinearGradient(0, 0, 0, 84);
  grad.addColorStop(0, "#332818");
  grad.addColorStop(1, "#241c12");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 84);
  ctx.fillStyle = "#d9a84e";
  ctx.fillRect(0, 84, W, 2);

  text(ctx, "ASHEN BANNER", 26, 30, { font: "bold 27px Georgia, serif", colour: "#f4e3b2" });
  text(ctx, "hold the ford · break the Company", 27, 58, { font: "italic 13.5px Georgia, serif", colour: DIM });

  // Phase pill, centre: whose move it is, and which turn.
  const player = g.phase === "player";
  const label = g.over
    ? (g.over === "victory" ? "VICTORY" : "DEFEAT")
    : player ? "PLAYER PHASE" : "ENEMY PHASE";
  const pillW = 330, pillX = W / 2 - pillW / 2;
  ctx.fillStyle = g.over === "victory" ? "#3d5a2a" : player ? "#274a7d" : "#6e2a23";
  ctx.beginPath();
  ctx.roundRect(pillX, 14, pillW, 56, 10);
  ctx.fill();
  ctx.strokeStyle = player ? "#7fb0ec" : "#e07a6a";
  ctx.lineWidth = 2;
  ctx.stroke();
  const pulse = g.bannerPulse > 0 ? 1 + g.bannerPulse * 0.06 : 1;
  ctx.save();
  ctx.translate(W / 2, 33);
  ctx.scale(pulse, pulse);
  text(ctx, label, 0, 0, { font: "bold 25px Georgia, serif", colour: "#fff6de", align: "center" });
  ctx.restore();
  text(ctx, `Turn ${g.turn}   ·   banners ${living(g.units, "player").length}/5   ·   Company ${living(g.units, "enemy").length}/7`,
    W / 2, 57, { font: "13px ui-monospace, monospace", colour: "#e8dcc4", align: "center" });

  // Right: objective reminder + sound state.
  text(ctx, "Rout all 7 of the Ashen Company.", W - 26, 30,
    { font: "14.5px Georgia, serif", colour: INK, align: "right" });
  text(ctx, g.muted ? "sound off (M)" : "sound on (M) · help (H)", W - 26, 56,
    { font: "12.5px Georgia, serif", colour: FAINT, align: "right" });
}

// --- right panel ---------------------------------------------------------

function drawRoster(ctx, g, x, y, w) {
  text(ctx, "YOUR BANNERS", x, y, { font: "bold 13px Georgia, serif", colour: "#7fb0ec" });
  text(ctx, "ASHEN COMPANY", x + w, y, { font: "bold 13px Georgia, serif", colour: "#e07a6a", align: "right" });
  const mine = g.units.filter((u) => u.side === "player");
  const foes = g.units.filter((u) => u.side === "enemy");
  const row = (u, rx, ry, alignRight) => {
    const cls = classOf(u);
    const dead = u.dead;
    const ready = u.side === "player" && !u.acted && !dead && g.phase === "player";
    ctx.fillStyle = dead ? "#4a4234" : cls.colour;
    ctx.beginPath();
    ctx.arc(alignRight ? rx - 6 : rx + 6, ry, 5.5, 0, Math.PI * 2);
    ctx.fill();
    const name = `${u.name} · ${cls.title}`;
    text(ctx, dead ? `${name} — fallen` : name, alignRight ? rx - 18 : rx + 18, ry,
      { font: `${ready ? "bold " : ""}13.5px Georgia, serif`,
        colour: dead ? FAINT : ready ? "#fff0c8" : DIM,
        align: alignRight ? "right" : "left" });
    if (!dead) {
      // Mini HP bar under the name.
      const bw = 118, bx = alignRight ? rx - 18 - bw : rx + 18;
      ctx.fillStyle = "rgba(0,0,0,.55)";
      ctx.fillRect(bx, ry + 8, bw, 4.5);
      const frac = u.hp / u.maxHp;
      ctx.fillStyle = frac > 0.5 ? "#6fbf5a" : frac > 0.25 ? "#e0b84e" : "#d94f3d";
      ctx.fillRect(bx, ry + 8, bw * frac, 4.5);
      text(ctx, `${u.hp}/${u.maxHp}`, alignRight ? bx - 6 : bx + bw + 6, ry + 10,
        { font: "11px ui-monospace, monospace", colour: DIM, align: alignRight ? "right" : "left" });
    }
  };
  mine.forEach((u, i) => row(u, x, y + 22 + i * 22, false));
  foes.forEach((u, i) => row(u, x + w, y + 22 + i * 22, true));
  return y + 22 + 7 * 22;
}

// One unit's card: identity, stats, weapon, ground, status, role line.
function drawUnitCard(ctx, g, unit, x, y, w) {
  const cls = classOf(unit);
  const side = SIDE_COLOURS[unit.side];
  ctx.fillStyle = cls.colour;
  ctx.beginPath();
  ctx.arc(x + 13, y + 14, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = side.main;
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, `${unit.name} — ${cls.title}`, x + 34, y + 14,
    { font: "bold 19px Georgia, serif", colour: "#fff0c8" });
  text(ctx, statusOf(unit, g.phase), x + w, y + 14,
    { font: "italic 13px Georgia, serif", colour: DIM, align: "right" });

  const [minR, maxR] = reachOf(unit);
  const range = minR === maxR ? `${minR}` : `${minR}-${maxR}`;
  const stats = [
    ["HP", `${unit.hp}/${unit.maxHp}`], ["ATK", unit.atk], ["DEF", unit.def],
    ["SPD", unit.spd], ["MOVE", unit.move], ["RANGE", range],
  ];
  stats.forEach(([k, v], i) => {
    const sx = x + (i % 3) * (w / 3), sy = y + 44 + Math.floor(i / 3) * 26;
    text(ctx, k, sx, sy, { font: "bold 11px ui-monospace, monospace", colour: FAINT });
    text(ctx, String(v), sx + 52, sy, { font: "bold 16px ui-monospace, monospace", colour: INK });
  });

  const ground = terrainAt(unit.x, unit.y);
  text(ctx, `${cls.weapon} · standing on ${ground.name}`, x, y + 104,
    { font: "14px Georgia, serif", colour: INK });
  text(ctx, ground.blurb, x, y + 124, { font: "italic 12.5px Georgia, serif", colour: DIM });
  wrapText(ctx, cls.role, x, y + 144, w, 16,
    { font: "italic 12.5px Georgia, serif", colour: FAINT });
}

function wrapText(ctx, str, x, y, w, lineH, opts) {
  const words = str.split(" ");
  let line = "", ly = y;
  ctx.font = opts.font;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > w && line) {
      text(ctx, line, x, ly, opts);
      line = word; ly += lineH;
    } else line = trial;
  }
  if (line) text(ctx, line, x, ly, opts);
  return ly;
}

// The forecast: attacker on the left, defender on the right, the exchange
// in the middle. Splash victims and the counter get their own lines so a
// fireball into a clump reads as the bargain it is.
function drawForecast(ctx, g, x, y, w) {
  const f = g.forecast;
  text(ctx, "FORECAST — read before you commit", x, y,
    { font: "bold 13px Georgia, serif", colour: "#f4c95d" });

  const sideBox = (unit, bx, alignRight) => {
    const cls = classOf(unit);
    ctx.fillStyle = cls.colour;
    ctx.beginPath();
    ctx.arc(alignRight ? bx + w / 2 - 14 : bx + 14, y + 34, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = SIDE_COLOURS[unit.side].main;
    ctx.lineWidth = 3;
    ctx.stroke();
    text(ctx, unit.name, alignRight ? bx + w / 2 - 34 : bx + 34, y + 28,
      { font: "bold 18px Georgia, serif", colour: "#fff0c8", align: alignRight ? "right" : "left" });
    text(ctx, `${cls.title} · ${terrainAt(unit.x, unit.y).name}`,
      alignRight ? bx + w / 2 - 34 : bx + 34, y + 48,
      { font: "12.5px Georgia, serif", colour: DIM, align: alignRight ? "right" : "left" });
    // HP bar with the forecast damage ghosted in red.
    const bw = w / 2 - 16, barX = alignRight ? bx + 8 : bx + 8, barY = y + 62;
    ctx.fillStyle = "rgba(0,0,0,.6)";
    ctx.fillRect(barX, barY, bw, 11);
    const frac = unit.hp / unit.maxHp;
    ctx.fillStyle = "#6fbf5a";
    ctx.fillRect(barX + 1, barY + 1, (bw - 2) * frac, 9);
    const incoming = unit === f.defender ? f.damage
      : f.counter ? f.counter.damage : 0;
    if (incoming > 0) {
      const ghostW = Math.min(frac, incoming / unit.maxHp) * (bw - 2);
      ctx.fillStyle = "rgba(224,60,44,.9)";
      ctx.fillRect(barX + 1 + (bw - 2) * frac - ghostW, barY + 1, ghostW, 9);
    }
    text(ctx, `${unit.hp}/${unit.maxHp} HP`, barX + bw / 2, barY + 22,
      { font: "12px ui-monospace, monospace", colour: DIM, align: "center" });
  };
  sideBox(f.attacker, x, false);
  sideBox(f.defender, x + w / 2, true);
  text(ctx, "➜", x + w / 2, y + 34, { font: "22px Georgia, serif", colour: "#f4c95d", align: "center" });

  let ly = y + 104;
  const line = (left, right, colour = INK, bold = false) => {
    text(ctx, left, x, ly, { font: `${bold ? "bold " : ""}15px Georgia, serif`, colour });
    text(ctx, right, x + w, ly,
      { font: `${bold ? "bold " : ""}15px ui-monospace, monospace`, colour, align: "right" });
    ly += 22;
  };
  line(`${f.attacker.name} strikes with ${classOf(f.attacker).weapon}`,
    `${f.damage} dmg · ${f.hit}% · crit ${f.crit}%`, "#fff0c8", true);
  if (f.lethal) line("That is a killing blow.", "✕ lethal", "#ff9a86", true);
  if (f.splash.length) {
    line(`Splash: ${f.splash.map((s) => `${s.unit.name} ${s.damage}${s.damage >= s.unit.hp ? " lethal" : ""}`).join(", ")}`,
      "half dmg", "#f0a35e");
  }
  if (f.counter) {
    line(`${f.defender.name} counters`, `${f.counter.damage} dmg · ${f.counter.hit}% hit`,
      f.counter.damage >= f.attacker.hp ? "#ff9a86" : INK,
      f.counter.damage >= f.attacker.hp);
    if (f.counter.damage >= f.attacker.hp) {
      line("The counter would kill your unit!", "danger", "#ff9a86", true);
    }
  } else if (f.counterBlockedByDeath) {
    line("No counter — the target falls first.", "safe", "#8fe3a8");
  } else if (classOf(f.attacker).splash) {
    line("No counter — the fireball strikes first.", "safe", "#8fe3a8");
  } else {
    line("No counterattack from that range.", "safe", "#8fe3a8");
  }
  const ground = terrainAt(f.defender.x, f.defender.y);
  if (ground.avoid > 0) {
    text(ctx, `${ground.name} gives ${f.defender.name} +${ground.def} DEF, +${ground.avoid} avoid.`,
      x, ly + 2, { font: "italic 12.5px Georgia, serif", colour: FAINT });
  }
  return ly;
}

function drawHealForecast(ctx, g, x, y, w) {
  const { healer, target, amount } = g.healForecast;
  text(ctx, "FORECAST — mending", x, y, { font: "bold 13px Georgia, serif", colour: "#8fe3a8" });
  text(ctx, `${healer.name} mends ${target.name}`, x, y + 32,
    { font: "bold 18px Georgia, serif", colour: "#fff0c8" });
  text(ctx, `+${amount} HP  (${target.hp} → ${Math.min(target.maxHp, target.hp + amount)} of ${target.maxHp})`,
    x, y + 60, { font: "16px ui-monospace, monospace", colour: "#8fe3a8" });
  text(ctx, "Healing never misses and draws no counter.", x, y + 86,
    { font: "italic 13px Georgia, serif", colour: DIM });
  return y + 104;
}

function drawLog(ctx, g, x, y, w, h) {
  text(ctx, "BATTLE LOG", x, y, { font: "bold 13px Georgia, serif", colour: DIM });
  const lines = g.log.slice(-9);
  lines.forEach((entry, i) => {
    const alpha = 0.45 + 0.55 * ((i + 1) / lines.length);
    ctx.save();
    ctx.globalAlpha = alpha;
    text(ctx, entry.text, x, y + 22 + i * 19,
      { font: "13px Georgia, serif", colour: entry.colour || INK });
    ctx.restore();
  });
}

export function drawSidePanel(ctx, g) {
  const x = LAYOUT.panelX, w = LAYOUT.panelW;
  panel(ctx, x - 8, LAYOUT.boardY - 6, w + 16, 582);
  let y = drawRoster(ctx, g, x + 8, LAYOUT.boardY + 12, w - 16);
  y += 14;
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + 8, y);
  ctx.lineTo(x + w - 8, y);
  ctx.stroke();
  y += 20;
  if (g.forecast) drawForecast(ctx, g, x + 8, y, w - 16);
  else if (g.healForecast) drawHealForecast(ctx, g, x + 8, y, w - 16);
  else if (g.inspect) drawUnitCard(ctx, g, g.inspect, x + 8, y, w - 16);
  else {
    text(ctx, "Select a banner-blue unit.", x + 8, y + 16,
      { font: "bold 17px Georgia, serif", colour: "#fff0c8" });
    wrapText(ctx,
      "Blue tiles are where it can move (the number is the movement cost), "
      + "red tiles are where it could strike. Forest and forts protect, "
      + "hills extend bows and spells, and the river only opens at the "
      + "bridge and the southern ford.",
      x + 8, y + 44, w - 16, 20, { font: "14px Georgia, serif", colour: DIM });
  }
  drawLog(ctx, g, x + 8, 492, w - 16, 180);
}

// --- bottom strip: prompt + buttons --------------------------------------

export function drawStrip(ctx, g) {
  const x = LAYOUT.boardX - 6, y = LAYOUT.stripY, w = 12 * LAYOUT.tile + 12;
  panel(ctx, x, y, w, 96);
  text(ctx, g.prompt, x + 18, y + 26, { font: "bold 17px Georgia, serif", colour: "#fff0c8" });
  text(ctx, g.hint, x + 18, y + 47, { font: "13.5px Georgia, serif", colour: DIM });

  for (const b of g.buttons) {
    const hover = g.mouse && g.mouse.x >= b.x && g.mouse.x <= b.x + b.w
      && g.mouse.y >= b.y && g.mouse.y <= b.y + b.h;
    ctx.fillStyle = !b.enabled ? "#2c2317" : b.primary ? "#7a5a22" : hover ? "#453620" : "#372b1a";
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 7);
    ctx.fill();
    ctx.strokeStyle = !b.enabled ? "#453a28" : b.primary ? "#f4c95d" : PANEL_EDGE;
    ctx.lineWidth = b.primary ? 2.2 : 1.5;
    ctx.stroke();
    text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2,
      { font: "bold 15px Georgia, serif",
        colour: !b.enabled ? FAINT : "#fff0c8", align: "center" });
  }
  // End-turn lives at the strip's right end, always in the same place.
}

// --- floating text & particles -------------------------------------------

export function drawEffects(ctx, g) {
  const t = LAYOUT.tile;
  for (const p of g.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(tilePx(p.x) + t / 2 + p.dx, tilePy(p.y) + t / 2 + p.dy, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const f of g.floaters) {
    const px = tilePx(f.x) + t / 2, py = tilePy(f.y) + 6 - f.rise;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
    ctx.font = `bold ${f.size}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = "rgba(12,8,4,.9)";
    ctx.strokeText(f.text, px, py);
    ctx.fillStyle = f.colour;
    ctx.fillText(f.text, px, py);
    ctx.restore();
  }
}

// --- overlays --------------------------------------------------------------

export function drawHelp(ctx, g) {
  if (!g.showHelp) return;
  ctx.fillStyle = "rgba(12,9,5,.78)";
  ctx.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
  const w = 760, h = 560, x = (LAYOUT.W - w) / 2, y = (LAYOUT.H - h) / 2;
  panel(ctx, x, y, w, h, "#2a2114");
  text(ctx, "HOW TO PLAY — ASHEN BANNER", LAYOUT.W / 2, y + 40,
    { font: "bold 24px Georgia, serif", colour: "#f4e3b2", align: "center" });
  const rows = [
    ["Goal", "Rout all 7 of the Ashen Company before they rout your 5 banners."],
    ["Your phase", "Each banner may move once and strike (or mend, or wait) once, in any order."],
    ["Moving", "Click a unit: blue tiles are reachable, the number is movement cost."],
    ["Striking", "Red tiles can be hit. Click a bracketed enemy to read the forecast, then confirm."],
    ["Forecast", "Damage, hit %, crit, splash victims and the counter — all shown before you commit."],
    ["Forest", "+2 DEF, +20 avoid, costs 2 to enter (3 for cavalry)."],
    ["Hill", "+1 DEF, +10 avoid, +1 range for bows and spells, +10 hit from the top."],
    ["Fort", "+2 DEF, +15 avoid, heals 4 HP at the start of the owner's phase."],
    ["River", "Impassable except the bridge (centre) and the ford (south, -1 DEF, exposed)."],
    ["Mage / Hexer", "Fireball splashes the target and every enemy beside it for half. No counter."],
    ["Cleric", "Mends an ally for 11 HP at range 1-2, or strikes weakly."],
    ["Keys", "Arrows move the cursor · Enter select/confirm · Esc back/undo move · E end turn · R restart · M mute · H close help"],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 84 + i * 36;
    text(ctx, k, x + 36, ry, { font: "bold 15px Georgia, serif", colour: "#f4c95d" });
    wrapText(ctx, v, x + 190, ry, w - 226, 19, { font: "14.5px Georgia, serif", colour: INK });
  });
  text(ctx, "Click anywhere or press H to return to the field.", LAYOUT.W / 2, y + h - 30,
    { font: "italic 14px Georgia, serif", colour: DIM, align: "center" });
}

export function drawGameOver(ctx, g) {
  if (!g.over) return;
  ctx.fillStyle = g.over === "victory" ? "rgba(20,32,12,.66)" : "rgba(34,12,10,.7)";
  ctx.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
  const w = 620, h = 340, x = (LAYOUT.W - w) / 2, y = (LAYOUT.H - h) / 2 - 20;
  panel(ctx, x, y, w, h, "#2a2114");
  const won = g.over === "victory";
  text(ctx, won ? "THE FORD HOLDS" : "THE BANNER FALLS", LAYOUT.W / 2, y + 62,
    { font: "bold 40px Georgia, serif", colour: won ? "#b8e39a" : "#f0a08a", align: "center" });
  text(ctx, won
    ? "The Ashen Company breaks and runs for the far bank."
    : "Ash settles over the river. The Company keeps the crossing.",
    LAYOUT.W / 2, y + 104, { font: "italic 16px Georgia, serif", colour: DIM, align: "center" });
  const survivors = living(g.units, "player");
  const lines = [
    `Turns used: ${g.turn}`,
    `Banners standing: ${survivors.length} of 5${survivors.length ? ` (${survivors.map((u) => u.name).join(", ")})` : ""}`,
    `Company routed: ${7 - living(g.units, "enemy").length} of 7`,
    `Damage dealt: ${g.stats.dealt} · taken: ${g.stats.taken} · mended: ${g.stats.healed}`,
  ];
  lines.forEach((line, i) => {
    text(ctx, line, LAYOUT.W / 2, y + 148 + i * 30,
      { font: "16px Georgia, serif", colour: INK, align: "center" });
  });
  text(ctx, "Press R or click Play Again to refight the crossing.",
    LAYOUT.W / 2, y + h - 34, { font: "italic 14px Georgia, serif", colour: FAINT, align: "center" });
}
