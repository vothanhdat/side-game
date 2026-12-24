// Where every bone is, for a given set of joint angles. Geometry only: no forces, nothing moves by itself.
import { BONES, JOINTS, MASS } from './body.js';

// 3x3 matrices, stored row by row
export const mul = (A, B) => { const C = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; return C; };
export const turn = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const rot = ([x, y, z], a) => {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
};
export const RAD = Math.PI / 180;

const onBone = BONES.map((_, i) => JOINTS.filter((j) => j.b === i));

// q: joint angles in radians. root: { at: [x,y,z], lean, roll, face } in metres and degrees (lean > 0 = forward).
// Returns, per bone, its joint position p and rotation R; and per joint direction its axis in the world.
export function place(q, root = {}) {
  const at = root.at || [0, 0, 0];
  const R0 = mul(rot([0, 0, 1], (root.face || 0) * RAD), mul(rot([0, 1, 0], (root.lean || 0) * RAD), rot([1, 0, 0], (root.roll || 0) * RAD)));
  const bones = [], axes = [];
  BONES.forEach((b, i) => {
    const P = b.p < 0 ? { p: at, R: R0 } : bones[b.p];
    const p = b.p < 0 ? at : add(P.p, turn(P.R, b.at));
    let R = P.R;
    for (const j of onBone[i]) { axes[j.i] = turn(R, j.axis); R = mul(R, rot(j.axis, q[j.i])); }
    bones[i] = { p, R };
  });
  return { bones, axes };
}

// Every shape in the world: { bone, a, b, r, m }
export const shapes = (placed) => BONES.flatMap((b, i) => b.shapes.map((s) => {
  const { p, R } = placed.bones[i];
  return { bone: i, a: add(p, turn(R, s.a)), b: add(p, turn(R, s.b)), r: s.r, m: s.m };
}));

export function centreOfMass(list) {
  const c = [0, 0, 0];
  for (const s of list) for (let k = 0; k < 3; k++) c[k] += s.m * (s.a[k] + s.b[k]) / 2 / MASS;
  return c;
}
export const lowest = (list) => Math.min(...list.map((s) => Math.min(s.a[2], s.b[2]) - s.r));

// Points that touch the floor (within `gap`), and the outline around them
export const touching = (list, gap = 0.006) => list.flatMap((s) => [s.a, s.b].filter((e) => e[2] - s.r < gap).map((e) => ({ bone: s.bone, at: [e[0], e[1], 0] })));
export function outline(points) {
  const P = points.map((p) => p.at).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const half = (list) => { const o = []; for (const p of list) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (p[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (p[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  return [...half(P), ...half(P.reverse())];
}
// Distance from the outline's edge: positive = the point is inside, so the weight is over the support
export function inside(c, hull) {
  if (hull.length < 3) return -Infinity;
  return Math.min(...hull.map((a, i) => { const b = hull[(i + 1) % hull.length], dx = b[0] - a[0], dy = b[1] - a[1]; return (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / Math.hypot(dx, dy); }));
}

// Shortest distance between two capsules' surfaces (negative = they overlap)
export function gapBetween(s, t) {
  const d1 = sub(s.b, s.a), d2 = sub(t.b, t.a), r = sub(s.a, t.a), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  let u = den > 1e-9 ? clamp((b * f - c * e) / den) : 0, v = (b * u + f) / e;
  if (v < 0) { v = 0; u = clamp(-c / a); } else if (v > 1) { v = 1; u = clamp((b - c) / a); }
  const D = [0, 1, 2].map((k) => r[k] + d1[k] * u - d2[k] * v);
  return Math.hypot(...D) - s.r - t.r;
}
