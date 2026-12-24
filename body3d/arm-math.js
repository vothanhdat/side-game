// The exact answer for small test A: the equation of motion of a moving base + one elbow, in very small time steps.
// Written separately from the physics engine, so the two can check each other. Same formulas as nexus/one.py.
import { BONES, JOINTS, bone, joint } from './body.js';

const G = 9.81, STEP = 1 / 240, PALM = -0.0625, SMALL = 0.02;
const J = JOINTS[joint.elbowL], [UP, DOWN] = J.torque, FAST = J.speed, KP = Math.max(UP, DOWN) / 0.5, KV = KP / 15, DAMP = 0.5, ARM = 0.01;
const LIMIT = J.lim.map((d) => d * Math.PI / 180), RAIL_KP = [1e5, 1e5, 3e4], RAIL_KV = [2500, 2500, 1000];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function capsule({ a, b, r, m }, dz = 0) {
  const h = Math.hypot(...a.map((x, i) => b[i] - x)), vc = Math.PI * r * r * h, vs = 4 / 3 * Math.PI * r ** 3, mc = m * vc / (vc + vs), ms = m * vs / (vc + vs);
  return { m, x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2 + dz, i: mc * (r * r / 4 + h * h / 12) + ms * (0.4 * r * r + h * h / 4 + 3 / 8 * h * r) };
}
function lump(parts) {
  const m = parts.reduce((s, p) => s + p.m, 0), x = parts.reduce((s, p) => s + p.m * p.x, 0) / m, z = parts.reduce((s, p) => s + p.m * p.z, 0) / m;
  return { m, r: -z, i: parts.reduce((s, p) => s + p.i + p.m * ((p.x - x) ** 2 + (p.z - z) ** 2), 0) };
}
const part = (n) => BONES[bone[n]], LONG = -part('forearmL').at[2], HAND = part('handL').at[2], UPPER = lump(part('upperArmL').shapes.map((s) => capsule(s)));
const lower = (kg) => { const m = Math.max(kg, 0.001); return lump([...part('forearmL').shapes.map((s) => capsule(s)), ...part('handL').shapes.map((s) => capsule(s, HAND)), { m, x: 0, z: HAND + PALM, i: 0.4 * m * SMALL ** 2 }]); };

/** Solves M x = y for a small symmetric matrix (changes M and y). */
function solve(M, y) {
  const n = y.length;
  for (let c = 0; c < n; c++) for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k < n; k++) M[r][k] -= f * M[c][k]; y[r] -= f * y[c]; }
  for (let r = n - 1; r >= 0; r--) { for (let k = r + 1; k < n; k++) y[r] -= M[r][k] * y[k]; y[r] /= M[r][r]; }
  return y;
}

export class ArmMath {
  constructor(q = [0, 0, 0, 0]) { this.q = [...q]; this.w = [0, 0, 0, 0]; this.used = 0; }
  /** One physics step (1/240 s). goal: elbow order in radians; rails: base forward (m), up (m), turn (radians). */
  step(goal, rails, kg, limp = false, fine = 96) {
    const { q, w } = this, a = UPPER, b = lower(kg), dt = STEP / fine, want = KP * (goal - q[3]) - KV * w[3], full = want > 0 ? UP : DOWN;
    const most = limp ? 0 : full * clamp(1 - Math.sign(want) * w[3] / FAST, 0, 1.4); this.used = limp ? 0 : Math.min(Math.abs(want), full) / full;
    for (let n = 0; n < fine; n++) {
      const s1 = Math.sin(q[2]), c1 = Math.cos(q[2]), s2 = Math.sin(q[2] + q[3]), c2 = Math.cos(q[2] + q[3]), v1 = w[2] ** 2, v2 = (w[2] + w[3]) ** 2;
      const A = [[1, 0, a.r * c1, 0], [0, 1, a.r * s1, 0]], B = [[1, 0, LONG * c1 + b.r * c2, b.r * c2], [0, 1, LONG * s1 + b.r * s2, b.r * s2]];
      const fa = [-a.r * v1 * s1, a.r * v1 * c1 + G], fb = [-LONG * v1 * s1 - b.r * v2 * s2, LONG * v1 * c1 + b.r * v2 * c2 + G];
      const M = q.map((_, i) => q.map((_, j) => a.m * (A[0][i] * A[0][j] + A[1][i] * A[1][j]) + b.m * (B[0][i] * B[0][j] + B[1][i] * B[1][j]) + (i > 1 && j > 1 ? b.i + (i === 2 && j === 2 ? a.i : 0) : 0) + (i === 3 && j === 3 ? ARM : 0)));
      const y = q.map((_, i) => (i < 3 ? RAIL_KP[i] * (rails[i] - q[i]) - RAIL_KV[i] * w[i] : clamp(KP * (goal - q[3]) - KV * w[3], -most, most) - DAMP * w[3])
        - a.m * (A[0][i] * fa[0] + A[1][i] * fa[1]) - b.m * (B[0][i] * fb[0] + B[1][i] * fb[1]));
      solve(M, y).forEach((acc, i) => { w[i] += dt * acc; q[i] += dt * w[i]; });
      if (q[3] < LIMIT[0] || q[3] > LIMIT[1]) { q[3] = clamp(q[3], ...LIMIT); w[3] = 0; }
    }
  }
}
