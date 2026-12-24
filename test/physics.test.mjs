// The laws of nature should hold no matter how the fighters are trained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Body, NB, NQ, G } from '../src/sim/body.js';
import { BONES, LIMITS, FIST, B, X, baseName } from '../src/sim/anatomy.js';
import { World, crate } from '../src/sim/world.js';

const limp = (y) => { const b = new Body(0, 1); b.act.fill(0); b.exc.fill(0); b.q[1] = y; b.kinematics(); return b; };
const spin = (b) => { const c = b.com(); let L = 0; for (let i = 0; i < NB; i++) { const p = b.point(i, BONES[i].com), m = BONES[i].m; L += m * ((p[0] - c.x) * (p[3] - c.vy) - (p[1] - c.y) * (p[2] - c.vx)) + BONES[i].I * b.v[2 + i]; } return L; };

test('a body in the air keeps its momentum and spin', () => {
  const b = limp(8); b.v.set([1, 2, 1, -3, 2, 4, 0, -4, 1, 3, -2]); b.v.set([4, -5, 0.4, -0.3], X.hipTurn); b.kinematics(); const c0 = b.com(), L0 = spin(b);
  for (let i = 0; i < 600; i++) b.step(1 / 1200, [-9, 9]);
  const c = b.com(); assert.ok(Math.abs(c.vx - c0.vx) < 0.01); assert.ok(Math.abs(c.vy - (c0.vy - G * 0.5)) < 0.01); assert.ok(Math.abs(spin(b) - L0) < 0.05 * Math.abs(L0) + 0.05);
});
test('turning hips and chest and sliding shoulder blades move the fist exactly as the equations say', () => {
  const b = limp(8), h = 1e-6, Jx = new Float64Array(NQ), Jy = new Float64Array(NQ); for (let i = 0; i < NQ; i++) { b.q[i] += 0.3 * Math.sin(i * 7); b.v[i] = 2 * Math.cos(i * 5); } b.kinematics();
  for (const [bone, r] of [[B.farmL, FIST], [B.farmR, FIST], [B.footR, [0.1, 0]], [B.footL, [0, 0]]]) {
    const p = b.point(bone, r), bias = b.jacobian(bone, r, Jx, Jy); let vx = 0, vy = 0; for (let i = 0; i < NQ; i++) { vx += Jx[i] * b.v[i]; vy += Jy[i] * b.v[i]; }
    assert.ok(Math.hypot(vx - p[2], vy - p[3]) < 1e-9, 'velocity'); const q = b.q.slice(); for (let i = 0; i < NQ; i++) b.q[i] += h * b.v[i]; b.kinematics(); const n = b.point(bone, r); b.q.set(q); b.kinematics();
    assert.ok(Math.hypot((n[0] - p[0]) / h - p[2], (n[1] - p[1]) / h - p[3]) < 1e-4, 'position'); assert.ok(Math.hypot((n[2] - p[2]) / h - bias[0], (n[3] - p[3]) / h - bias[1]) < 1e-3, 'acceleration');
  }
});
test('a limp body collapses, comes to rest and weighs what it should', () => {
  const b = limp(1.1); b.v[3] = 0.4; for (let i = 0; i < 7200; i++) b.step(1 / 1200, [-9, 9]);
  const N = b.pts.reduce((s, p) => s + p.N, 0), c = b.com(); assert.ok(Math.abs(N - c.m * G) < 12, `floor carries ${N} N`); assert.ok(Math.hypot(c.vx, c.vy) < 0.02); assert.ok(c.y < 0.45);
});
test('joints hold their anatomical range in a violent fall', () => {
  const b = limp(2.5); b.v[0] = 5; b.v[2] = -8; b.kinematics(); let worst = 0;
  for (let i = 0; i < 3600; i++) { b.step(1 / 1200, [-9, 9]); for (let j = 1; j < NB; j++) { const [lo, hi] = LIMITS[baseName(BONES[j].name)], a = b.joint(j); worst = Math.max(worst, lo - a, a - hi); } }
  assert.ok(worst < 0.25, `overstretched by ${worst} rad`);
});
test('contact forces are equal and opposite', () => {
  const w = new World({ gap: 8, props: false, half: 40 }); w.props = [crate(20, 5), crate(20.3, 5.1)]; w.props[0].vx = 3; w.props[0].w = 2; const p = () => w.props.reduce((s, q) => [s[0] + q.m * q.vx, s[1] + q.m * q.vy], [0, 0]), p0 = p();
  for (let i = 0; i < 360; i++) w.step();
  const p1 = p(), M = w.props.reduce((s, q) => s + q.m, 0); assert.ok(Math.abs(p1[0] - p0[0]) < 0.05); assert.ok(Math.abs(p1[1] - (p0[1] - M * G * 0.3)) < 0.1);
});
test('a long press counts as one hit, a harder blow is reported again', () => {
  const w = new World({ gap: 8, props: false, half: 40 }), [A, C] = w.f, c = (peak) => ({ A, C, fa: A.caps[0].f, fc: C.caps[0].f, peak, J: 1, speed: 1, va: 2, vc: 1, x: 0, y: 0, nx: 1, ny: 0, told: false });
  for (let i = 0; i < 100; i++) { w.t += 0.005; w.report(c(500)); } assert.equal(w.events.length, 1); w.report(c(900)); assert.equal(w.events.length, 2); w.t += 0.3; w.report(c(500)); assert.equal(w.events.length, 3);
});
