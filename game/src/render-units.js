// render-units.js — drawing the fighters.
//
// Every class has a silhouette you can name from across the room, because
// in a tactics game "which one is the mage" must never be a question:
//   knight   broad shield + plume          brute   huge maul, hunched bulk
//   archer   tall bow curve                raider  hooked axe, lean
//   mage     pointed hat + orb             slinger whirling sling overhead
//   cleric   hood + staff with sun disc    hexer   horned hood + green orb
//   cavalry  horse body, lance couched     lancer  horse body, spear up
// Side is read from the banner colour under the unit (banner-blue for the
// player, ash-red for the Company) and the HP bar; class colour accents
// the cloak. Spent units grey out and lose their banner glow, so "who can
// still act" is visible without clicking anyone.

import { LAYOUT, tilePx, tilePy } from "./render-board.js";
import { classOf } from "./units.js";

export const SIDE_COLOURS = {
  player: { main: "#3f7fd9", dark: "#2b5aa0", light: "#7fb0ec", name: "banner-blue" },
  enemy: { main: "#c0453a", dark: "#8e2f27", light: "#e07a6a", name: "ash-red" },
};

function ellipse(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// Shared body: shadow, side-coloured base disc, cloak, head. The class
// painters add their silhouette on top. `f` is facing (+1 east, -1 west):
// player units face east toward the river, Company units face west.
function body(ctx, u, cx, cy, opts = {}) {
  const side = SIDE_COLOURS[u.side];
  const cls = classOf(u);
  const spent = u.acted && u.side === "player";
  ctx.save();
  if (spent) ctx.globalAlpha = 0.62;

  // Ground shadow + side disc: the disc is the unit's "base", like a
  // tabletop miniature, and carries the side colour.
  ctx.fillStyle = "rgba(15,10,4,.38)";
  ellipse(ctx, cx, cy + 21, 21, 7);
  ctx.fillStyle = side.dark;
  ellipse(ctx, cx, cy + 19, 20, 7.5);
  ctx.fillStyle = side.main;
  ellipse(ctx, cx, cy + 17.5, 20, 7.5);
  ctx.fillStyle = side.light;
  ellipse(ctx, cx - 5, cy + 15.5, 9, 3);

  if (!opts.mounted) {
    // Cloak: a tapered shape, class-coloured, darker at the hem.
    ctx.fillStyle = cls.colour;
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy + 18);
    ctx.quadraticCurveTo(cx - 13, cy - 4, cx - 6, cy - 12);
    ctx.lineTo(cx + 6, cy - 12);
    ctx.quadraticCurveTo(cx + 13, cy - 4, cx + 11, cy + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,.22)";
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy + 18);
    ctx.quadraticCurveTo(cx, cy + 12, cx + 11, cy + 18);
    ctx.lineTo(cx + 11, cy + 18);
    ctx.closePath();
    ctx.fill();
    // Belt + chest strap so the cloak reads as clothing, not a bell.
    ctx.fillStyle = "rgba(40,28,16,.85)";
    ctx.fillRect(cx - 9, cy + 5, 18, 3.4);
    ctx.strokeStyle = "rgba(40,28,16,.6)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 9);
    ctx.lineTo(cx + 7, cy + 5);
    ctx.stroke();
  }

  // Head: skin tone, hair cap in a per-class shade.
  ctx.fillStyle = "#e8c39a";
  ctx.beginPath();
  ctx.arc(cx, cy - 17, 7.6, 0, Math.PI * 2);
  ctx.fill();
  if (!opts.bareHead) {
    ctx.fillStyle = opts.hair || "#4a3421";
    ctx.beginPath();
    ctx.arc(cx, cy - 19.4, 7.6, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
  }
  ctx.restore();
  return { side, cls, spent };
}

function sword(ctx, cx, cy, f, colour = "#d8dee6") {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx + f * 11, cy + 2);
  ctx.lineTo(cx + f * 21, cy - 14);
  ctx.stroke();
  ctx.strokeStyle = "#8a6a34";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + f * 8, cy + 5);
  ctx.lineTo(cx + f * 13, cy - 1);
  ctx.stroke();
}

const PAINTERS = {
  knight(ctx, u, cx, cy, f) {
    body(ctx, u, cx, cy, { hair: "#2e2a26" });
    // Great shield on the facing side, boss and cross.
    ctx.fillStyle = "#b9c2cc";
    ctx.beginPath();
    ctx.moveTo(cx + f * 8, cy - 12);
    ctx.lineTo(cx + f * 20, cy - 10);
    ctx.lineTo(cx + f * 19, cy + 8);
    ctx.quadraticCurveTo(cx + f * 14, cy + 17, cx + f * 8, cy + 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#6d7885";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "#d9a84e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + f * 14, cy - 9);
    ctx.lineTo(cx + f * 14, cy + 11);
    ctx.moveTo(cx + f * 10, cy - 2);
    ctx.lineTo(cx + f * 18, cy - 2);
    ctx.stroke();
    // Helm plume.
    ctx.fillStyle = "#d9a84e";
    ctx.beginPath();
    ctx.ellipse(cx - f * 2, cy - 26, 9, 3.6, f * -0.35, 0, Math.PI * 2);
    ctx.fill();
    sword(ctx, cx - f * 4, cy, -f);
  },
  archer(ctx, u, cx, cy, f) {
    body(ctx, u, cx, cy, { hair: "#6b4a2a" });
    // Tall bow: a deep curve with string and nocked arrow.
    ctx.strokeStyle = "#7a5527";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(cx + f * 10, cy - 4, 17, f > 0 ? -1.25 : Math.PI - 1.25, f > 0 ? 1.25 : Math.PI + 1.25, f < 0);
    ctx.stroke();
    const topX = cx + f * 10 + f * Math.cos(1.25) * 17;
    const botX = cx + f * 10 + f * Math.cos(1.25) * 17;
    ctx.strokeStyle = "rgba(240,235,220,.85)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(topX, cy - 4 - Math.sin(1.25) * 17);
    ctx.lineTo(cx + f * 4, cy - 4);
    ctx.lineTo(botX, cy - 4 + Math.sin(1.25) * 17);
    ctx.stroke();
    ctx.strokeStyle = "#d8c9a3";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + f * 4, cy - 4);
    ctx.lineTo(cx + f * 24, cy - 4);
    ctx.stroke();
    ctx.fillStyle = "#e8e2d2";
    ctx.beginPath();
    ctx.moveTo(cx + f * 24, cy - 4);
    ctx.lineTo(cx + f * 19, cy - 7);
    ctx.lineTo(cx + f * 19, cy - 1);
    ctx.closePath();
    ctx.fill();
    // Quiver on the back.
    ctx.fillStyle = "#5d4630";
    ctx.save();
    ctx.translate(cx - f * 11, cy - 2);
    ctx.rotate(f * 0.4);
    ctx.fillRect(-3, -10, 6, 18);
    ctx.restore();
  },
  mage(ctx, u, cx, cy, f, time) {
    body(ctx, u, cx, cy, { bareHead: true });
    // Pointed hat with a bent tip — the oldest silhouette in the book,
    // because it works.
    ctx.fillStyle = "#b85c28";
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 20);
    ctx.quadraticCurveTo(cx - 2, cy - 38, cx + f * 8, cy - 40);
    ctx.quadraticCurveTo(cx + 4, cy - 30, cx + 8, cy - 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#8f451e";
    ellipse(ctx, cx, cy - 19.5, 11.5, 3.4);
    // Ember orb hovering over the raised hand, breathing with time.
    const bob = Math.sin(time * 0.004 + u.id) * 2;
    const ox = cx + f * 16, oy = cy - 14 + bob;
    const glow = ctx.createRadialGradient(ox, oy, 1, ox, oy, 13);
    glow.addColorStop(0, "rgba(255,214,140,.95)");
    glow.addColorStop(0.45, "rgba(240,130,50,.75)");
    glow.addColorStop(1, "rgba(240,90,30,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(ox, oy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffe9b0";
    ctx.beginPath();
    ctx.arc(ox, oy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#e8c39a";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + f * 7, cy - 4);
    ctx.lineTo(cx + f * 14, cy - 9 + bob);
    ctx.stroke();
  },
  cleric(ctx, u, cx, cy, f, time) {
    body(ctx, u, cx, cy, { hair: "#c9b48a" });
    // Hood.
    ctx.strokeStyle = "#e6d9b8";
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.arc(cx, cy - 17, 9, Math.PI * 0.9, Math.PI * 2.1);
    ctx.stroke();
    // Dawn staff: tall pole, sun disc, rays.
    const sx = cx + f * 14;
    ctx.strokeStyle = "#8a6a34";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(sx, cy + 17);
    ctx.lineTo(sx, cy - 26);
    ctx.stroke();
    const pulse = 1 + Math.sin(time * 0.003 + u.id * 2) * 0.08;
    ctx.fillStyle = "#f4c95d";
    ctx.beginPath();
    ctx.arc(sx, cy - 30, 6.4 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#e0a83e";
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + time * 0.0004;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 8, cy - 30 + Math.sin(a) * 8);
      ctx.lineTo(sx + Math.cos(a) * 11.5, cy - 30 + Math.sin(a) * 11.5);
      ctx.stroke();
    }
  },
  cavalry(ctx, u, cx, cy, f) { mounted(ctx, u, cx, cy, f, true); },
  lancer(ctx, u, cx, cy, f) { mounted(ctx, u, cx, cy, f, false); },
  brute(ctx, u, cx, cy, f) {
    // Bulk first: wider cloak, lower head, then the gate maul.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1.22, 1.08);
    ctx.translate(-cx, -cy);
    body(ctx, u, cx, cy + 2, { hair: "#1f1b18" });
    ctx.restore();
    ctx.strokeStyle = "#5d4630";
    ctx.lineWidth = 4.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + f * 10, cy + 8);
    ctx.lineTo(cx + f * 22, cy - 16);
    ctx.stroke();
    ctx.fillStyle = "#6d7885";
    ctx.save();
    ctx.translate(cx + f * 23, cy - 19);
    ctx.rotate(f * 0.7);
    ctx.fillRect(-6, -8, 12, 16);
    ctx.fillStyle = "#8b96a3";
    ctx.fillRect(-6, -8, 12, 4);
    ctx.restore();
  },
  raider(ctx, u, cx, cy, f) {
    body(ctx, u, cx, cy, { hair: "#7a3a2a" });
    // Hook axe raised.
    ctx.strokeStyle = "#5d4630";
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + f * 9, cy + 6);
    ctx.lineTo(cx + f * 19, cy - 16);
    ctx.stroke();
    ctx.fillStyle = "#c8cfd8";
    ctx.beginPath();
    ctx.moveTo(cx + f * 19, cy - 20);
    ctx.quadraticCurveTo(cx + f * 30, cy - 16, cx + f * 27, cy - 4);
    ctx.quadraticCurveTo(cx + f * 21, cy - 9, cx + f * 17, cy - 9);
    ctx.closePath();
    ctx.fill();
  },
  slinger(ctx, u, cx, cy, f, time) {
    body(ctx, u, cx, cy, { hair: "#3a2c1c" });
    // Sling whirling overhead: two cords and the stone, mid-spin.
    const a = time * 0.012 + u.id * 1.7;
    const hx = cx + f * 9, hy = cy - 14;
    const sx = hx + Math.cos(a) * 13, sy = hy + Math.sin(a) * 7 - 4;
    ctx.strokeStyle = "rgba(230,220,200,.9)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.fillStyle = "#9aa3ad";
    ctx.beginPath();
    ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#e8c39a";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + f * 6, cy - 6);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  },
  hexer(ctx, u, cx, cy, f, time) {
    body(ctx, u, cx, cy, { bareHead: true });
    // Horned hood.
    ctx.fillStyle = "#4e3a6e";
    ctx.beginPath();
    ctx.arc(cx, cy - 16, 10, Math.PI * 0.85, Math.PI * 2.15);
    ctx.quadraticCurveTo(cx, cy - 4, cx - 10, cy - 13);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#d8cdb8";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 7, cy - 23);
      ctx.quadraticCurveTo(cx + s * 14, cy - 28, cx + s * 13, cy - 35);
      ctx.stroke();
    }
    // Cinder orb, green where the mage's is amber.
    const bob = Math.sin(time * 0.005 + u.id) * 2;
    const ox = cx + f * 16, oy = cy - 12 + bob;
    const glow = ctx.createRadialGradient(ox, oy, 1, ox, oy, 12);
    glow.addColorStop(0, "rgba(200,255,190,.95)");
    glow.addColorStop(0.5, "rgba(110,220,130,.7)");
    glow.addColorStop(1, "rgba(80,200,110,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(ox, oy, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#eaffdf";
    ctx.beginPath();
    ctx.arc(ox, oy, 3.8, 0, Math.PI * 2);
    ctx.fill();
  },
};

// Horse and rider. The horse is the silhouette; the rider is a smaller
// version of the foot body. Cavalry couches the lance (charge), the
// Company lancer carries his spear upright (menace at rest).
function mounted(ctx, u, cx, cy, f, couched) {
  const cls = classOf(u);
  // Legs.
  ctx.strokeStyle = "#4c3a28";
  ctx.lineWidth = 4.6;
  ctx.lineCap = "round";
  for (const [lx, bend] of [[-14, 2], [-8, -2], [10, -2], [16, 3]]) {
    ctx.beginPath();
    ctx.moveTo(cx + f * lx, cy + 8);
    ctx.lineTo(cx + f * (lx + bend), cy + 19);
    ctx.stroke();
  }
  // Barrel, neck, head, tail.
  ctx.fillStyle = "#6b4e33";
  ellipse(ctx, cx, cy + 2, 21, 10.5);
  ctx.beginPath();
  ctx.moveTo(cx + f * 13, cy - 2);
  ctx.lineTo(cx + f * 24, cy - 15);
  ctx.lineTo(cx + f * 29, cy - 11);
  ctx.lineTo(cx + f * 20, cy + 5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + f * 22, cy - 16);
  ctx.lineTo(cx + f * 33, cy - 10);
  ctx.lineTo(cx + f * 31, cy - 4);
  ctx.lineTo(cx + f * 21, cy - 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#3d2c1c";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - f * 20, cy - 4);
  ctx.quadraticCurveTo(cx - f * 27, cy + 4, cx - f * 24, cy + 14);
  ctx.stroke();
  // Saddle blanket in class colour.
  ctx.fillStyle = cls.colour;
  ctx.fillRect(cx - 10, cy - 4, 20, 11);
  ctx.fillStyle = "rgba(0,0,0,.2)";
  ctx.fillRect(cx - 10, cy + 3, 20, 4);
  // Rider torso + head above the saddle.
  ctx.fillStyle = cls.colour;
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy - 2);
  ctx.quadraticCurveTo(cx - 9, cy - 16, cx - 4, cy - 20);
  ctx.lineTo(cx + 5, cy - 20);
  ctx.quadraticCurveTo(cx + 9, cy - 14, cx + 8, cy - 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e8c39a";
  ctx.beginPath();
  ctx.arc(cx, cy - 26, 7.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = couched ? "#2e4a3e" : "#33302c";
  ctx.beginPath();
  ctx.arc(cx, cy - 28.4, 7.2, Math.PI * 0.95, Math.PI * 2.05);
  ctx.fill();
  if (couched) {
    // Pennant on the couched lance, banner-blue.
    ctx.strokeStyle = "#8a6a34";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(cx - f * 6, cy - 10);
    ctx.lineTo(cx + f * 34, cy - 16);
    ctx.stroke();
    ctx.fillStyle = "#d8dee6";
    ctx.beginPath();
    ctx.moveTo(cx + f * 34, cy - 16);
    ctx.lineTo(cx + f * 27, cy - 19);
    ctx.lineTo(cx + f * 27, cy - 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = SIDE_COLOURS.player.main;
    ctx.beginPath();
    ctx.moveTo(cx + f * 18, cy - 14.6);
    ctx.lineTo(cx + f * 7, cy - 11);
    ctx.lineTo(cx + f * 18, cy - 9.4);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.strokeStyle = "#8a6a34";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(cx + f * 12, cy + 8);
    ctx.lineTo(cx + f * 15, cy - 34);
    ctx.stroke();
    ctx.fillStyle = "#d8dee6";
    ctx.beginPath();
    ctx.moveTo(cx + f * 15, cy - 40);
    ctx.lineTo(cx + f * 11.5, cy - 32);
    ctx.lineTo(cx + f * 18.5, cy - 32);
    ctx.closePath();
    ctx.fill();
  }
}

// Draw one unit at its render position (px/py in tile units), with hit
// flash, selection ring, name plate and HP bar. The HP bar is segmented
// every 10 HP so "two hits from death" can be counted, not estimated.
export function drawUnit(ctx, u, g, time) {
  if (u.dead) return;
  const t = LAYOUT.tile;
  let cx = tilePx(u.px) + t / 2;
  let cy = tilePy(u.py) + t / 2 + 4;
  if (u.shake > 0) cx += Math.sin(time * 0.09) * 3 * u.shake;
  const f = u.side === "player" ? 1 : -1;

  // Selection / active ring under the base disc.
  if (g.selectedId === u.id || g.activeId === u.id) {
    ctx.strokeStyle = g.activeId === u.id && u.side === "enemy" ? "#ff8a70" : "#ffe9b0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 19, 25 + Math.sin(time * 0.008) * 1.6, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Ready glow: a player unit that can still act carries a soft halo.
  if (u.side === "player" && !u.acted && g.phase === "player" && !g.over) {
    ctx.fillStyle = `rgba(255,220,130,${0.1 + 0.05 * Math.sin(time * 0.006 + u.id)})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 18, 26, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  PAINTERS[u.cls](ctx, u, cx, cy, f, time);

  if (u.flash > 0) {
    ctx.fillStyle = `rgba(255,240,230,${u.flash * 0.75})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 6, 22, 30, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Name plate + HP bar, pinned above the head.
  const label = `${u.name}`;
  ctx.font = "bold 11px Georgia, serif";
  const w = Math.max(44, ctx.measureText(label).width + 12);
  const bx = cx - w / 2, by = cy - 52;
  ctx.fillStyle = "rgba(18,13,8,.82)";
  ctx.beginPath();
  ctx.roundRect(bx, by, w, 15, 4);
  ctx.fill();
  ctx.strokeStyle = SIDE_COLOURS[u.side].main;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = "#f4ead2";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, by + 8);

  const barW = w, frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = "rgba(10,8,5,.85)";
  ctx.fillRect(bx, by + 16, barW, 6);
  ctx.fillStyle = frac > 0.5 ? "#6fbf5a" : frac > 0.25 ? "#e0b84e" : "#d94f3d";
  ctx.fillRect(bx + 1, by + 17, (barW - 2) * frac, 4);
  ctx.fillStyle = "rgba(10,8,5,.7)";
  for (let hp = 10; hp < u.maxHp; hp += 10) {
    ctx.fillRect(bx + (barW * hp) / u.maxHp, by + 16, 1.4, 6);
  }
  // HP number at the bar's right end, small but exact.
  ctx.font = "bold 10px ui-monospace, monospace";
  ctx.fillStyle = "#fff6de";
  ctx.textAlign = "left";
  ctx.fillText(String(u.hp), bx + barW + 3, by + 19.5);
}

export function drawUnits(ctx, g, time) {
  // North-to-south so southern units overlap northern ones naturally.
  const sorted = [...g.units].sort((a, b) => a.py - b.py);
  for (const u of sorted) drawUnit(ctx, u, g, time);
}
