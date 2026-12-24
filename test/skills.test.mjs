// The trained motor skills, using nothing but muscles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, DT } from '../src/sim/world.js';
import { B, X } from '../src/sim/anatomy.js';

const run = (w, T, each) => { for (let i = 0, n = T / DT; i < n; i++) { each?.(i * DT); w.step(); } };
const solo = () => new World({ gap: 8, half: 40, props: false });
const shove = (f, J, t, t0) => { if (t >= t0 && t < t0 + 0.05) { const p = f.body.point(B.chest, [0, 0.25]); f.body.applyForceAt(B.chest, p[0], p[1], J / 0.05, 0); } };
const standing = (f) => f.brain.mode === 'stand';

test('stands still without effort', () => { const w = solo(); run(w, 5); for (const f of w.f) { assert.ok(standing(f)); assert.ok(Math.max(...f.body.act) < 0.6); } });
test('without muscles there is no standing', () => { const w = solo(); w.f[0].aware = 0; w.f[0].concussion = 1; run(w, 2); assert.ok(w.f[0].body.com().y < 0.5); assert.ok(standing(w.f[1])); });
test('keeps balance after a 60 Ns shove either way', () => { const w = solo(); run(w, 2.5, (t) => { shove(w.f[0], 60, t, 0.4); shove(w.f[1], -60, t, 0.4); }); assert.ok(standing(w.f[0]) && standing(w.f[1])); });
for (const dir of [1, -1]) test(dir > 0 ? 'walks forward' : 'walks backward', () => { const w = solo(), x = w.f[0].body.q[0]; w.f[0].brain.intent.move = dir; run(w, 3); assert.ok(standing(w.f[0])); assert.ok(dir * (w.f[0].body.q[0] - x) > 0.8, `moved ${(w.f[0].body.q[0] - x).toFixed(2)} m`); });
for (const s of ['L', 'R']) test(`stands on one foot with the ${s === 'L' ? 'lead' : 'rear'} leg raised, even when nudged`, () => {
  const w = solo(), f = w.f[0]; let air = 0, n = 0; run(w, 0.4); f.brain.intent.lift = s; run(w, 1); run(w, 3, (t) => { shove(f, 10, t, 1); n++; if (f.brain.S[s].low > 0.05) air++; }); assert.ok(standing(f)); assert.ok(air / n > 0.9, `foot in the air ${(100 * air / n).toFixed(0)}% of the time`); });
test('changes from one foot to the other', () => { const w = solo(), f = w.f[0]; let seen = ''; run(w, 7, (t) => { const s = t < 0.4 ? null : Math.floor((t - 0.4) / 1.3) % 2 ? 'R' : 'L'; f.brain.intent.lift = s; if (s && f.brain.S?.[s].low > 0.1 && !seen.endsWith(s)) seen += s; }); assert.ok(standing(f)); assert.ok(seen.length >= 5, seen); });
for (const dir of [1, -1]) test(`walks ${dir > 0 ? 'forward' : 'backward'} by changing feet, not by falling and catching`, () => { const w = solo(), f = w.f[0]; let saves = 0, last, steps = '', high = 0, low = 9; run(w, 0.5); f.brain.intent.move = dir; run(w, 6, () => { if (f.brain.stumbleT !== last) { saves++; last = f.brain.stumbleT; } const s = ['L', 'R'].find((x) => f.brain.feet[x].swing?.up); if (s) high = Math.max(high, f.brain.S[s].low); else if (high) { low = Math.min(low, high); high = 0; } if (s && !steps.endsWith(s)) steps += s; }); assert.ok(standing(f)); assert.ok(saves <= 1, `${saves} emergency steps`); assert.ok(steps.length >= 5, steps); assert.ok(low > 0.05, `a foot rose only ${(100 * low).toFixed(1)} cm`); });
test('ducks and comes back up', () => { const w = solo(), f = w.f[0]; run(w, 0.5); const h = f.body.com().y; f.brain.intent.crouch = 1; run(w, 1); assert.ok(f.body.com().y < h - 0.1); f.brain.intent.crouch = 0; run(w, 1); assert.ok(standing(f) && f.body.com().y > h - 0.06); });
for (const [type, aim, gap, part] of [['jab', 'head', 0.80, 'head'], ['cross', 'head', 0.80, 'head'], ['kick', 'belly', 1.12, 'belly|chest']]) test(`${type} to the ${aim} lands and does damage`, () => {
  const w = new World({ gap, props: false }), o = w.f[1]; run(w, 0.5); assert.ok(w.f[0].brain.strike(type, aim)); run(w, 1.2);
  const h = w.events.filter((e) => e.type === 'hit' && e.by === 0 && e.on === 1 && new RegExp(part).test(e.part)); assert.ok(h.length, 'no clean contact'); assert.ok(Math.max(...h.map((e) => e.force)) > 800);
  if (part === 'head') assert.ok(o.aware < 1); else assert.ok(o.breath < 1);
});
test('a cross turns the hips and chest and brings the rear shoulder through', () => {
  const w = solo(), b = w.f[0].body, ahead = () => b.point(B.uarmR, [0, 0])[0] - b.point(B.uarmL, [0, 0])[0]; run(w, 0.5);
  const a0 = ahead(), h0 = b.q[X.hipTurn]; let a1 = a0, h1 = h0; assert.ok(a0 < 0, 'stands with the lead shoulder in front'); assert.ok(w.f[0].brain.strike('cross', 'head')); run(w, 0.8, () => { a1 = Math.max(a1, ahead()); h1 = Math.min(h1, b.q[X.hipTurn]); });
  assert.ok(a1 - a0 > 0.15, `shoulder travelled ${(a1 - a0).toFixed(2)} m`); assert.ok(h0 - h1 > 0.2, `hips turned ${(h0 - h1).toFixed(2)} rad`); assert.ok(standing(w.f[0]));
});
// a knockdown shove is spread over pelvis, chest and head, so it topples without whiplash
const topple = (f, J, t, t0) => { if (t >= t0 && t < t0 + 0.05) for (const [b, y, q] of [[B.pelvis, 0.07, 0.25], [B.chest, 0.2, 0.61], [B.head, 0.16, 0.14]]) { const p = f.body.point(b, [0, y]); f.body.applyForceAt(b, p[0], p[1], J * q / 0.05, 0); } };
test('gets back up after being knocked down', () => { let up = 0; for (const J of [230, 260, 290]) { const w = solo(); run(w, 8, (t) => { topple(w.f[0], J, t, 0.3); topple(w.f[1], -J, t, 0.3); }); up += w.f.filter(standing).length; } assert.ok(up >= 4, `${up} of 6 got up`); });
