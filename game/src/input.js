// input.js — translating mouse and keyboard into game intentions.
//
// This module knows about pixels and key names; it knows nothing about
// tactics. It reports four intentions to main.js:
//   onTile(x, y)     a board tile was clicked / confirmed with Enter
//   onHover(x, y)    the pointer is over a tile (or null off-board)
//   onButton(id)     a strip button was clicked
//   onKey(action)    "up/down/left/right/back/end-turn/restart/help/mute"
// Keeping the translation here means main.js reads as pure game rules and
// the playtest can drive the same intentions the player can.

import { LAYOUT, pixelToTile } from "./render-board.js";
import { wakeAudio } from "./audio.js";

const KEY_ACTIONS = {
  ArrowUp: "up", w: "up", W: "up",
  ArrowDown: "down", s: "down", S: "down",
  ArrowLeft: "left", a: "left", A: "left",
  ArrowRight: "right", d: "right", D: "right",
  Escape: "back",
  e: "end-turn", E: "end-turn",
  r: "restart", R: "restart",
  h: "help", H: "help",
  m: "mute", M: "mute",
  " ": "wait",
};

// Convert a mouse event to canvas coordinates, accounting for the canvas
// being scaled by CSS to fit the window (its internal size never changes).
function canvasPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * LAYOUT.W,
    y: ((event.clientY - rect.top) / rect.height) * LAYOUT.H,
  };
}

export function attachInput(canvas, g, handlers) {
  canvas.addEventListener("mousemove", (event) => {
    const p = canvasPoint(canvas, event);
    g.mouse = p;
    const tile = pixelToTile(p.x, p.y);
    handlers.onHover(tile);
  });

  canvas.addEventListener("mouseleave", () => {
    g.mouse = null;
    handlers.onHover(null);
  });

  canvas.addEventListener("click", (event) => {
    wakeAudio();
    canvas.focus();
    const p = canvasPoint(canvas, event);
    // Buttons first: they live outside the board, but a fat-fingered
    // click should still land on the thing it visually overlaps.
    for (const b of g.buttons) {
      if (b.enabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        handlers.onButton(b.id);
        return;
      }
    }
    const tile = pixelToTile(p.x, p.y);
    if (tile) handlers.onTile(tile.x, tile.y);
    else handlers.onOutside();
  });

  // Right-click backs out, like Esc — the universal "never mind".
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    wakeAudio();
    handlers.onKey("back");
  });

  canvas.addEventListener("keydown", (event) => {
    wakeAudio();
    if (event.key === "Enter") {
      event.preventDefault();
      handlers.onConfirm();
      return;
    }
    const action = KEY_ACTIONS[event.key];
    if (action) {
      event.preventDefault();
      handlers.onKey(action);
    }
  });

  // Also listen at window level so keys work before the canvas has focus;
  // the canvas handler above would double-fire, so window only forwards
  // when the event target is not the canvas itself.
  window.addEventListener("keydown", (event) => {
    if (event.target === canvas) return;
    if (event.key === "Enter") { handlers.onConfirm(); return; }
    const action = KEY_ACTIONS[event.key];
    if (action) handlers.onKey(action);
  });
}
