// audio.js — tiny WebAudio bleeps, synthesised, no assets.
//
// Sound is feedback, not decoration: a soft tick for selecting, a wooden
// knock for a step, a bright sting for a hit, a dull thud for a miss, a
// warm chime for healing, and a two-note banner call at each phase change.
// Everything is one oscillator (or a short noise burst) through a gain
// envelope. The context is created lazily on the first user gesture —
// browsers refuse audio before that anyway — and M mutes. Screenshot and
// playtest runs never gesture, so they stay silent and deterministic.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

// Call from any real input handler. Safe to call repeatedly.
export function wakeAudio() {
  if (ctx || typeof window === "undefined") return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { ctx = new AC(); } catch { ctx = null; }
}

function tone(freq, dur, { type = "sine", gain = 0.12, slideTo = null, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, { gain = 0.1, delay = 0, lowpass = 1200 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = lowpass;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t0);
}

// The vocabulary. Each name is one game event; main.js never touches
// frequencies directly.
export const sfx = {
  select() { tone(660, 0.07, { type: "triangle", gain: 0.07 }); },
  step() { noise(0.05, { gain: 0.035, lowpass: 700 }); },
  confirm() { tone(523, 0.09, { type: "triangle", gain: 0.09 }); tone(784, 0.12, { type: "triangle", gain: 0.09, delay: 0.07 }); },
  cancel() { tone(392, 0.09, { type: "triangle", gain: 0.07, slideTo: 311 }); },
  swing() { noise(0.14, { gain: 0.06, lowpass: 2600 }); },
  hit() { noise(0.12, { gain: 0.14, lowpass: 900 }); tone(180, 0.14, { type: "square", gain: 0.05, slideTo: 90 }); },
  crit() { noise(0.18, { gain: 0.16, lowpass: 1400 }); tone(880, 0.2, { type: "sawtooth", gain: 0.05, slideTo: 440 }); },
  miss() { noise(0.16, { gain: 0.05, lowpass: 3200 }); tone(300, 0.16, { type: "sine", gain: 0.04, slideTo: 190 }); },
  fireball() { noise(0.4, { gain: 0.13, lowpass: 600 }); tone(140, 0.4, { type: "sawtooth", gain: 0.05, slideTo: 60 }); },
  heal() { tone(659, 0.16, { type: "sine", gain: 0.08 }); tone(988, 0.22, { type: "sine", gain: 0.08, delay: 0.1 }); },
  fall() { tone(330, 0.45, { type: "triangle", gain: 0.1, slideTo: 110 }); },
  playerPhase() { tone(440, 0.14, { type: "triangle", gain: 0.1 }); tone(660, 0.2, { type: "triangle", gain: 0.1, delay: 0.12 }); },
  enemyPhase() { tone(220, 0.16, { type: "triangle", gain: 0.1 }); tone(185, 0.24, { type: "triangle", gain: 0.1, delay: 0.13 }); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: "triangle", gain: 0.1, delay: i * 0.14 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, { type: "triangle", gain: 0.1, delay: i * 0.16 })); },
};
