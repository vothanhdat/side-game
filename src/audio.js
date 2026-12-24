// All sounds are synthesised from the physics: louder and deeper with impact force.
let ctx = null, out = null, noise = null; export const audio = { muted: false };
export function wake() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); out = ctx.createDynamicsCompressor(); const g = ctx.createGain(); g.gain.value = 0.7; out.connect(g).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function burst(freq, q, vol, len, type = 'lowpass', at = 0) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5, len);
}
function tone(f0, f1, vol, len, type = 'sine', at = 0) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len);
}
const on = () => ctx && !audio.muted && ctx.state === 'running';
export const sfx = {
  hit(F) { if (!on()) return; const v = Math.min(1, F / 5000); burst(500 + 1800 * v, 0.7, 0.25 + 0.6 * v, 0.06 + 0.08 * v); tone(150 - 60 * v, 45, 0.3 + 0.6 * v, 0.12 + 0.14 * v); },
  thud(F) { if (!on()) return; const v = Math.min(1, F / 6000); burst(260, 0.5, 0.5 * v, 0.16); tone(80, 35, 0.6 * v, 0.2); },
  crack() { if (!on()) return; for (let i = 0; i < 4; i++) burst(2600 + 900 * Math.random(), 4, 0.8, 0.03, 'bandpass', i * 0.018); },
  smash() { if (!on()) return; for (let i = 0; i < 7; i++) burst(700 + 1500 * Math.random(), 3, 0.5, 0.07, 'bandpass', i * 0.03 * Math.random()); },
  whoosh(v) { if (!on()) return; burst(500 + 60 * v, 1.2, Math.min(0.16, v * 0.012), 0.12, 'bandpass'); },
  drum() { if (!on()) return; tone(110, 48, 0.9, 0.7); burst(400, 0.6, 0.3, 0.08); },
  gong() { if (!on()) return; for (const [f, v] of [[98, 0.5], [147, 0.25], [233, 0.16], [311, 0.1]]) tone(f, f * 0.985, v, 2.6); },
};
