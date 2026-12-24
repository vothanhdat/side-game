// The motor cortex: given a list of "I want this body part to accelerate like so" goals,
// find the muscle activations (0..1) and foot pressures (push only, inside the friction cone)
// that come closest. No torque or force is ever applied directly - the only output is muscle
// excitation, so weak, tired or damaged muscles really do fail.
import { BONES, MUSCLES } from './anatomy.js';
import { NQ, NM, G, T_ON, T_OFF, JOINTS, choleskyInPlace, cholBack } from './body.js';

const MAXC = 10, NZ = NM + 2 * MAXC, MAXR = 80, FS = 600, HORIZON = 0.02;

export class Nerves {
  constructor(body) {
    this.b = body;
    this.L = new Float64Array(NQ * NQ);
    this.B = new Float64Array(NZ * NQ);     // column-major: B[z*NQ + i]
    this.a0 = new Float64Array(NQ);
    this.z = new Float64Array(NZ).fill(0.05);
    this.H = new Float64Array(NZ * NZ); this.g = new Float64Array(NZ);
    this.T = new Float64Array(MAXR * NZ); this.res = new Float64Array(MAXR);
    this.Jx = new Float64Array(NQ); this.Jy = new Float64Array(NQ); this.row = new Float64Array(NQ);
    this.lo = new Float64Array(NZ); this.hi = new Float64Array(NZ).fill(12);
    this.nr = 0; this.nz = NM; this.mass = BONES.reduce((s, x) => s + x.m, 0);
  }
  begin(contacts, leaving = null, mu = 0.7) {   // leaving(point): about to be lifted, so do not count on its support
    const b = this.b, { L, B, a0 } = this;
    b.massMatrix(); L.set(b.M); a0.set(b.bias);
    // Ligaments are predicted over the next few hundredths of a second, not at this instant.
    // Otherwise a joint resting on its stop looks explosive and gets clamped there by its muscles.
    for (const J of JOINTS) { const t = b.passive(J, HORIZON); a0[J.i] += t; if (J.j >= 0) a0[J.j] -= t; b.addJointPair(L, J.i, J.j, J.i, J.j, HORIZON * b.passiveC); }
    choleskyInPlace(L, NQ);
    // sense of touch: floor contact that is not part of the plan is felt and compensated
    for (const p of b.pts) {
      if (p.N <= 0 || leaving?.(p) || contacts.some((c) => c.body === p.body && c.r[0] === p.r[0] && c.r[1] === p.r[1])) continue;
      b.jacobian(p.body, p.r, this.Jx, this.Jy); this.Jx[2 + p.body] += p.rad;
      for (let i = 0; i < NQ; i++) a0[i] += this.Jy[i] * p.N + this.Jx[i] * p.T;
    }
    cholBack(L, NQ, a0);
    B.fill(0);
    for (let m = 0; m < NM; m++) {
      b.muscleState(m, false); const o = m * NQ, k = Math.max(b.gain[m], 1);
      for (const j of MUSCLES[m].via) { B[o + j.i] += k * j.r; if (j.j >= 0) B[o + j.j] -= k * j.r; }
      cholBack(L, NQ, B, o);
    }
    let z = NM;
    for (const c of contacts.slice(0, MAXC)) {
      b.jacobian(c.body, c.r, this.Jx, this.Jy); this.Jx[2 + c.body] += c.rad;   // force acts at the sole
      for (const s of [mu, -mu]) { this.hi[z] = c.cap ?? 12; const o = z * NQ; for (let i = 0; i < NQ; i++) B[o + i] = FS * (this.Jy[i] + s * this.Jx[i]); cholBack(L, NQ, B, o); z++; }
    }
    this.nz = z; this.nr = 0;
  }
  addRow(J, target, w) {           // want J*qdd = target
    if (this.nr >= MAXR || w <= 0) return;
    const { B, a0, T } = this, r = this.nr++, sw = Math.sqrt(w); let t = target;
    for (let i = 0; i < NQ; i++) t -= J[i] * a0[i];
    this.res[r] = t * sw;
    for (let z = 0; z < this.nz; z++) { let s = 0; const o = z * NQ; for (let i = 0; i < NQ; i++) if (J[i] !== 0) s += J[i] * B[o + i]; T[r * NZ + z] = s * sw; }
  }
  point(body, r, ax, ay, wx, wy = wx) {
    const bias = this.b.jacobian(body, r, this.Jx, this.Jy);
    if (wx) this.addRow(this.Jx, ax - bias[0], wx);
    if (wy) this.addRow(this.Jy, ay - bias[1], wy);
  }
  com(ax, ay, wx, wy) {            // rows 0 and 1 of M/m are the centre-of-mass Jacobian
    const { M, bias } = this.b, m = this.mass;
    for (const [k, a, w] of [[0, ax, wx], [1, ay, wy]]) {
      for (let i = 0; i < NQ; i++) this.row[i] = (i >= k ? M[i * NQ + k] : 0) / m;
      const centrifugal = -bias[k] / m - (k ? G : 0);
      this.addRow(this.row, a - centrifugal, w);
    }
  }
  angle(i, a, w) { this.row.fill(0); this.row[2 + i] = 1; this.addRow(this.row, a, w); }
  slot(i, j, a, w) { this.row.fill(0); this.row[i] = 1; if (j >= 0) this.row[j] = -1; this.addRow(this.row, a, w); }   // any entry of the state vector
  joint(i, a, w) { this.row.fill(0); this.row[2 + i] = 1; this.row[2 + BONES[i].p] = -1; this.addRow(this.row, a, w); }

  // Reflex: never drive a joint into its end stop. Muscles brake it just before the limit.
  protectJoints(margin = 0.05) {
    for (const J of JOINTS) {
      const u = J.unit, th = this.b.rel(J.i, J.j) / u, v = this.b.relVel(J.i, J.j) / u, lo = J.lim[0] / u, hi = J.lim[1] / u, a = th + 0.03 * v;   // where it is heading
      const e = a < lo + margin ? lo + margin - a : a > hi - margin ? hi - margin - a : 0;
      if (e !== 0) this.slot(J.i, J.j, Math.max(-600, Math.min(600, 700 * e - 25 * v)) * u, 0.4 * Math.min(1, Math.abs(e) / margin) / (u * u));
    }
  }

  // Muscles cannot jump: only activations that are reachable within one nerve tick are offered to
  // the solver, so what it plans is what the body can really do.
  reach(dt) {
    const up = this.up = 1 - Math.exp(-dt / T_ON), down = this.down = 1 - Math.exp(-dt / T_OFF), { act } = this.b;
    for (let m = 0; m < NM; m++) { this.lo[m] = act[m] * (1 - down); this.hi[m] = act[m] + (1 - act[m]) * up; }
  }
  excitation(m) { const a = this.b.act[m], d = this.z[m] - a; return Math.max(0, Math.min(1, a + d / (d > 0 ? this.up : this.down))); }

  solve(effort = 1.5, iters = 60) {
    this.protectJoints(); this.reach(5 / 1200);
    const { T, H, g, z, res, nr, nz } = this;
    for (let i = 0; i < nz; i++) {
      let gi = 0; for (let r = 0; r < nr; r++) gi += T[r * NZ + i] * res[r]; g[i] = gi;
      for (let j = 0; j <= i; j++) { let s = 0; for (let r = 0; r < nr; r++) s += T[r * NZ + i] * T[r * NZ + j]; H[i * NZ + j] = H[j * NZ + i] = s; }
      H[i * NZ + i] += i < NM ? effort : 0.02;
    }
    for (let i = nz; i < NZ; i++) z[i] = 0.3;
    this.boxQP(nz, iters);
  }
  // min 1/2 z'Hz - g'z  with 0 <= z <= hi. Primal active-set method, warm-started from the
  // previous tick, so it normally needs only a handful of small Cholesky solves.
  boxQP(n, iters) {
    const { H, g, z, lo, hi } = this, A = this.A ??= new Float64Array(NZ * NZ), d = this.d ??= new Float64Array(NZ);
    const fixed = this.fixed ??= new Uint8Array(NZ), free = [];
    const grad = (i) => { let s = -g[i]; const o = i * NZ; for (let j = 0; j < n; j++) s += H[o + j] * z[j]; return s; };
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) z[i] = Math.max(lo[i], Math.min(hi[i], z[i] - grad(i) / H[i * NZ + i]));
    for (let i = 0; i < n; i++) fixed[i] = z[i] <= lo[i] || z[i] >= hi[i] ? 1 : 0;
    for (let it = 0; it < iters; it++) {
      free.length = 0; for (let i = 0; i < n; i++) if (!fixed[i]) free.push(i);
      const m = free.length; let block = -1, t = 1;
      if (m) {
        for (let a = 0; a < m; a++) { for (let b = 0; b <= a; b++) A[a * m + b] = H[free[a] * NZ + free[b]]; d[a] = -grad(free[a]); }
        choleskyInPlace(A, m); cholBack(A, m, d);
        for (let a = 0; a < m; a++) {
          const i = free[a], room = d[a] < 0 ? (lo[i] - z[i]) / d[a] : d[a] > 0 ? (hi[i] - z[i]) / d[a] : 1;
          if (room < t) { t = Math.max(0, room); block = i; }
        }
        for (let a = 0; a < m; a++) { const i = free[a]; z[i] = Math.max(lo[i], Math.min(hi[i], z[i] + t * d[a])); }
      }
      if (block >= 0) { fixed[block] = 1; z[block] = z[block] > (lo[block] + hi[block]) / 2 ? hi[block] : lo[block]; continue; }
      let worst = 1e-3, rel = -1;                 // optimal on this set: release the most wrongly held one
      for (let i = 0; i < n; i++) if (fixed[i]) { const s = grad(i), w = (z[i] <= lo[i] ? -s : s) / Math.sqrt(H[i * NZ + i]); if (w > worst) { worst = w; rel = i; } }
      if (rel < 0) { this.iters = it + 1; return; }
      fixed[rel] = 0;
    }
    this.iters = iters;
  }
}
