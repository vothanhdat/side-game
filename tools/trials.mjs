// Physical exams for the motor skills. Each returns a score (higher is better).
import { AI } from '../src/ai.js';
import { World, DT } from '../src/sim/world.js';
import { B, FIST } from '../src/sim/anatomy.js';
import { genome } from '../src/sim/genome.js';

const secs = (w, T, each) => { for (let i = 0, n = Math.round(T / DT); i < n; i++) { each?.(w, i * DT); w.step(); } };
const solo = (g) => { const w = new World({ genomes: [g, g], gap: 7.6, half: 40, props: false }); return w; };
const push = (f, J, t, t0, y = 0.25) => { if (t >= t0 && t < t0 + 0.05) { const p = f.body.point(B.chest, [0, y]); f.body.applyForceAt(B.chest, p[0], p[1], J / 0.05, 0); } };
// A knockdown: a shove spread over pelvis, chest and head, like running into a whole body.
const topple = (f, J, t, t0) => { if (t >= t0 && t < t0 + 0.05) for (const [b, y, q] of [[B.pelvis, 0.07, 0.25], [B.chest, 0.2, 0.61], [B.head, 0.16, 0.14]]) { const p = f.body.point(b, [0, y]); f.body.applyForceAt(b, p[0], p[1], J * q / 0.05, 0); } };
const upright = (f) => (f.brain.mode === 'stand' ? 1 : 0);
const effort = (f) => { let s = 0; for (const a of f.body.act) s += a * a; return s; };

function rise(g, r, side) {
  let score = 0;
  for (const real of [0, 1]) {
    const w = solo(g), T = 6, best = [0, 0], up = [0, 0], seen = [0, 0], load = [0, 0], over = [0, 0];
    if (!real) for (const f of w.f) { const b = f.body, R = () => 0.35 * (r() - 0.5); for (let i = 0; i < 13; i++) b.q[2 + i] = side * 1.5 + (i > 2 ? R() * 2 - side * 0.1 : 0); b.q[2 + B.farmL] += 0.6; b.q[2 + B.farmR] += 0.6; b.q[2 + B.thighL] += 0.25; b.q[2 + B.thighR] += 0.35; b.q[2 + B.shankL] -= 0.2; b.q[2 + B.shankR] -= 0.3; b.q[1] = 0.32; b.kinematics(); f.brain.setMode('down'); }
    const J = w.f.map(() => -side * (210 + 80 * r()));
    secs(w, T, (w, t) => {
      if (real) w.f.forEach((f, i) => topple(f, J[i], t, 0.1));
      if (w.tick % 40 === 0) w.f.forEach((f, i) => { const m = f.brain.mode; if (m !== 'stand') { up[i] = 0; seen[i] = 1; } else if (seen[i]) up[i] += 1 / 30;
        if (m === 'rise' && side < 0 && f.brain.k === 'v') over[i] = Math.max(over[i], f.brain.stage === 'C' ? 1 : f.brain.stage === 'B' ? 0.3 : 0);
        if (m === 'rise') { const c = f.brain.c, x = (f.brain.sole('L').mid + f.brain.sole('R').mid) / 2, feet = f.brain.sole('L').low + f.brain.sole('R').low; let N = 0, A = 0; for (const p of f.body.pts) { A += p.N; if (p.flesh.part === 'foot') N += p.N; } if (A > 300) load[i] += N / A * Math.min(1, c.y / 0.5) / 30;
          best[i] = Math.max(best[i], Math.min(1, c.y / 0.6) * Math.exp(-Math.abs(c.x - x) / 0.35) * Math.exp(-3 * Math.max(0, feet)) * (1.2 - 0.6 * Math.min(1, Math.abs(f.body.q[3]) / 1.5))); } });
    });
    for (const i of [0, 1]) score += seen[i] ? 3 * best[i] + 1.5 * over[i] + 2 * Math.min(1, load[i]) + Math.min(1, up[i]) * 4 + up[i] * 0.4 : 7;
  }
  return score;
}

// Short drill: flat on the back, one attempt. Cheap, so evolution can discover the rocking motion.
function rockUp(g, r) {
  const w = solo(g), best = [0, 0], up = [0, 0]; let live = [1, 1];
  w.f.forEach((f, k) => { const b = f.body; for (let i = 0; i < 13; i++) b.q[2 + i] = 1.52 + (i > 2 ? -0.1 + 0.1 * (r() - 0.5) : 0); b.q[2 + B.farmL] += 0.6; b.q[2 + B.farmR] += 0.6; for (const n of ['thigh', 'shank']) for (const s of 'LR') b.q[2 + B[n + s]] += n === 'thigh' ? 0.3 + 0.2 * k : -0.2; b.q[1] = 0.17; b.kinematics(); f.brain.mode = 'rise'; });
  secs(w, 2.8, () => { if (w.tick % 20) return; w.f.forEach((f, i) => {
    const m = f.brain.mode, b = f.body, c = b.com(), sl = f.brain.sole('L'), sr = f.brain.sole('R'), x = (sl.mid + sr.mid) / 2, h = Math.min(1, c.y / 0.55), t = b.q[3];
    if (m === 'stand') up[i] += 1 / 60; else up[i] *= 0.97;
    // trunk upright, weight coming forward over feet that are on the floor
    best[i] = Math.max(best[i], (0.3 + h) * Math.exp(-Math.abs(c.x + 0.15 * c.vx - x) / 0.3) * Math.exp(-2.5 * Math.max(0, sl.low + sr.low)) * (1.5 - Math.min(1.2, Math.max(0, t + 0.3) * 0.8))); }); });
  return [0, 1].reduce((s, i) => s + 3 * best[i] + Math.min(1.2, up[i]) * 5, 0);
}

export const TRIALS = {
  // Stand calmly for a long time, absorb shoves, walk at a steady pace, stop, duck and come up.
  // Falling costs in proportion to how early it happens, so half-learned skills still show progress.
  balance(g, r) {
    let score = 0; const T = 4, W = 6.5, PACE = 0.8;
    const alive = (w, secs_, each) => { const up = [1, 1]; let n = 0, s = [0, 0]; secs(w, secs_, (w, t) => { each?.(w, t); if (w.tick % 60 === 0) { n++; w.f.forEach((f, i) => { up[i] &= upright(f); s[i] += up[i]; }); } }); return [up, s.map((x) => x / n)]; };
    { // calm: no wandering, no stepping, little effort
      const w = solo(g), x0 = w.f.map((f) => f.body.q[0]); w.f[0].body.v[0] = 0.2 * (r() - 0.5); w.f[1].body.v[0] = 0.2 * (r() - 0.5); let e = 0, n = 0, moves = 0;
      const [up, s] = alive(w, T, (w) => { if (w.tick % 60 === 0) for (const f of w.f) { e += Math.min(8, effort(f)); n++; moves += f.brain.feet.L.swing || f.brain.feet.R.swing ? 1 : 0; } });
      w.f.forEach((f, i) => { score += 1.5 * s[i] + 1.5 * up[i] - (up[i] ? Math.min(1, 2 * Math.abs(f.body.q[0] - x0[i])) : 0); }); score -= 0.3 * e / n + 3 * moves / n;
    }
    // one foot: hold it, take a small knock, then change feet again and again. Walking is built on this.
    const saves = (w) => { const last = [undefined, undefined], n = [0, 0]; return [n, () => w.f.forEach((f, i) => { if (f.brain.stumbleT !== last[i]) { n[i]++; last[i] = f.brain.stumbleT; } })]; };
    { const w = solo(g), J = 10 + 20 * r(), [n, count] = saves(w), air = [0, 0]; let N = 0, e = 0;
      const [up] = alive(w, 6.5, (w, t) => { w.f.forEach((f, i) => { const s = i ? 'R' : 'L', o = i ? 'L' : 'R', want = t < 0.4 ? null : t < 3.2 ? s : Math.floor((t - 3.2) / 0.9) % 2 ? s : o; f.brain.intent.lift = want; push(f, i ? -J : J, t, 2);
          if (w.tick % 60 === 0 && want && f.brain.S?.[want].low > 0.05) { air[i]++; e += Math.min(8, effort(f)); } }); count(); if (w.tick % 60 === 0) N++; });
      w.f.forEach((f, i) => { score += 5 * air[i] / N + 1.5 * up[i] - 0.4 * Math.min(6, n[i]); }); score -= 0.4 * e / N; }
    for (const J of [40, 65, 90]) {
      const w = solo(g), k = 0.92 + 0.16 * r(), y = 0.15 + 0.25 * r();
      const [up, s] = alive(w, 2.6, (w, t) => { push(w.f[0], J * k, t, 0.4, y); push(w.f[1], -J * k, t, 0.4, y); });
      w.f.forEach((f, i) => { score += s[i] + 1.5 * up[i] - (up[i] ? 0.5 * Math.min(1, Math.hypot(f.body.v[0], f.body.v[1])) : 0); });
    }
    for (const dir of [1, -1]) {   // a long walk each way, then stop
      const w = solo(g), x0 = w.f.map((f) => f.body.q[0]), late = 0.4 + 0.4 * r(), [n1, count] = saves(w); w.f[1].body.v[0] = 0.2 * (r() - 0.5); let tilt = 0, n = 0;
      const step = [{}, {}]; let drag = 0, steps = 0;      // every step must lift the foot clear of the floor until it reaches its place
      const lifted = () => w.f.forEach((f, i) => { const s = ['L', 'R'].find((x) => f.brain.feet[x].swing?.ctl), W = s && f.brain.feet[s].swing, q = step[i]; if (W && W !== q.W) { q.W = W; q.s = s; q.high = 0; } if (W) q.high = Math.max(q.high, f.brain.S[s].low); else if (q.W) { steps++; if (q.high < 0.05 || Math.abs(f.brain.S[q.s].mid - q.W.to - 0.04) > 0.12) drag++; q.W = null; } });
      const [up, s] = alive(w, W, (w, t) => { lifted(); w.f[0].brain.intent.move = t > 0.3 ? dir : 0; w.f[1].brain.intent.move = t > late ? dir : 0; count(); if (w.tick % 60 === 0) { n++; for (const f of w.f) tilt += Math.min(1, Math.abs(f.body.q[3] + 0.1)); } });
      w.f.forEach((f, i) => { const v = dir * (f.body.q[0] - x0[i]) / (W * s[i] + 0.3), good = v < PACE ? Math.max(-0.5, v / PACE) : Math.max(0, 1 - (v - PACE) / 0.6); score += 3 * s[i] + 3 * up[i] + (dir > 0 ? 8 : 4) * good * s[i]; });
      score -= 0.7 * tilt / n + 3 * drag / Math.max(1, steps) + 0.4 * (Math.min(6, n1[0]) + Math.min(6, n1[1]));      // walking is changing feet, not falling and catching
      const [up2] = alive(w, 1.2, (w) => { for (const f of w.f) f.brain.intent.move = 0; }); score += 1.0 * (up2[0] * up[0] + up2[1] * up[1]);
    }
    { // sparring drill in the empty hall: random orders, one after the other
      const w = solo(g), next = [0.3, 0.3], bump = [1 + r(), 1 + r()], J = [0, 0], y = [0.2, 0.2];
      const [up, s] = alive(w, 8, (w, t) => w.f.forEach((f, i) => {
        if (t > bump[i] + 0.05) { bump[i] = t + 0.7 + r(); J[i] = (r() < 0.65 ? -1 : 1) * (15 + 35 * r()); y[i] = 0.5 * r() - 0.1; } push(f, J[i], t, bump[i], y[i]);   // knocks from an invisible opponent
        if (t < next[i]) return; next[i] = t + 0.25 + 0.7 * r(); const b = f.brain, x = r();
        b.intent.guard = r() < 0.2; b.intent.crouch = 0; if (x < 0.55) b.intent.move = x < 0.2 ? 1 : x < 0.4 ? -1 : 0; else if (x < 0.65) b.intent.crouch = 0.8; else b.strike(['jab', 'cross', 'kick', 'kick'][Math.floor((x - 0.65) / 0.35 * 3.99)], ['head', 'belly', 'leg'][Math.floor(r() * 2.99)]); }));
      score += 6 * (s[0] + s[1]) + 2 * (up[0] + up[1]); }
    { const w = solo(g); secs(w, 0.4); const h = w.f[0].body.com().y, [up] = alive(w, 1.6, (w) => { w.f[0].brain.intent.crouch = 1; w.f[1].brain.intent.crouch = 1; w.f[1].brain.intent.move = w.t < 1 ? 1 : 0; });
      w.f.forEach((f, i) => { score += up[i] * Math.min(1, Math.max(0, h - f.body.com().y) / 0.15); f.brain.intent.crouch = 0; });
      const [up3] = alive(w, 1); w.f.forEach((f, i) => { score += 1.5 * up[i] * up3[i]; }); }
    return score;
  },
  // everything in balance, plus real fights: stay on your feet while two AIs go at it
  spar(g, r) {
    let score = TRIALS.balance(g, r); const real = Math.random; Math.random = r;
    try { for (let k = 0; k < 3; k++) {
      const w = new World({ genomes: [g, g], gap: 1.6 + 0.6 * r() }), ai = [new AI(0.5), new AI(0.5)], was = [1, 1]; let up = 0, n = 0, falls = 0;
      for (const f of w.f) f.fatigue.fill(0.4 * r());
      while (w.t < 18) { ai.forEach((x, i) => x.update(1 / 60, w, i)); secs(w, 1 / 60); w.events.length = 0; w.f.forEach((f, i) => { const u = upright(f); up += u; n++; if (was[i] && !u) falls++; was[i] = u; }); }
      score += 10 * up / n - 4 * falls;
    } } finally { Math.random = real; }
    return score;
  },
  // hurt a real opponent with the hands without losing balance
  punch(g, r) {
    let score = 0;
    for (const [type, aim, gap] of [['jab', 'head', 0.82], ['cross', 'head', 0.82], ['cross', 'belly', 0.88], ['cross', 'head', 1.0], ['jab', 'head', 1.02]]) {
      const w = new World({ genomes: [g, genome()], gap: gap + 0.04 * (r() - 0.5), props: false }); let v = 0;
      secs(w, 0.5); w.f[0].brain.strike(type, aim); const s = type === 'jab' ? B.farmL : B.farmR;
      secs(w, 1.1, (w) => { const p = w.f[0].body.point(s, FIST); v = Math.max(v, p[2]); });
      const want = aim === 'head' ? ['head'] : ['belly', 'chest'];
      const h = w.events.filter((e) => e.type === 'hit' && e.by === 0 && e.with === 'fist'), good = h.filter((e) => want.includes(e.part));
      const imp = Math.max(0, ...good.map((e) => e.impulse)), F = Math.max(0, ...good.map((e) => e.force));
      score += Math.min(F, 6000) / 1500 + Math.min(imp, 40) / 12 + 0.12 * Math.min(v, 14) + (good.length ? 0.6 : h.length ? 0.2 : 0);
      secs(w, 0.8); score += upright(w.f[0]) ? 1 : -2;
    }
    return score;
  },
  kick(g, r) {
    let score = 0;
    for (const [type, aim, gap] of [['kick', 'belly', 1.12], ['kick', 'head', 1.08], ['kick', 'leg', 1.12], ['knee', 'belly', 0.75], ['kick', 'belly', 1.2]]) {
      const w = new World({ genomes: [g, genome()], gap: gap + 0.05 * (r() - 0.5), props: false }); let near = 9, vmax = 0;
      secs(w, 0.4); w.f[0].brain.strike(type, aim); let tHit = 0;
      secs(w, 1.3, (w, t) => { const f = w.f[0], K = f.brain.kick; if (!K || K.phase === 'shift') return; const p = type === 'knee' ? f.body.point(B.thighR, [0.05, -0.43]) : f.body.point(B.footR, [0.1, -0.05]), e = f.brain.eye[aim]; near = Math.min(near, Math.hypot(p[0] - e[0], p[1] - e[1])); if (p[1] > 0.3) vmax = Math.max(vmax, p[2]); if (!tHit && w.events.some((e) => e.by === 0)) tHit = t; });
      const want = { head: ['head', 'chest'], belly: ['belly', 'chest'], leg: ['leg'] }[aim];
      const h = w.events.filter((e) => e.type === 'hit' && e.by === 0 && /leg/.test(e.limb || '')), good = h.filter((e) => want.includes(e.part));
      const first = (e) => (aim === 'head' && e.part !== 'head' ? 0.5 : 1);
      score += Math.max(0, ...good.map((e) => (Math.min(e.force, 9000) / 2000 + Math.min(e.impulse, 90) / 20) * first(e))) + (good.length ? 1 : 0) - 1.5 * Math.min(near, 1) + 0.1 * Math.min(vmax, 12) - (tHit || 1.3) * 0.8;
      secs(w, 1.0); score += upright(w.f[0]) ? 2 : -1.5;
    }
    return score;
  },
  // get back on your feet, from the back and from the front
  rockUp, riseBack: (g, r) => rise(g, r, 1), riseFront: (g, r) => rise(g, r, -1),
};
export const GROUPS = { balance: /^[bsc][A-Z]/, spar: /^[bsc][A-Z]/, punch: /^p/, kick: /^[kn]/, rockUp: /^u/, riseBack: /^u/, riseFront: /^v/ };
