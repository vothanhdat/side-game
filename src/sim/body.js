// Articulated-body dynamics of one fighter in reduced coordinates:
//   q = [hip x, hip y, absolute angle of each bone, hip turn, chest turn, shoulder blades]
// Joints are exact (no stretching). Muscles, joint limits and ground contact are integrated
// linearly-implicitly, so stiff tissue stays stable at a sane time step.
import { BONES, MUSCLES, LIMITS, FLESH, EXTRA, SLIDE, X, baseName } from './anatomy.js';

export const NB = BONES.length, NQ = NB + 2 + EXTRA.length, NM = MUSCLES.length;
export const G = 9.81;
export const T_ON = 0.012, T_OFF = 0.03;     // how fast fibres wake up and relax, s

// chain[i] = bones from root to i
const chain = BONES.map((_, i) => { const c = []; for (let j = i; j >= 0; j = BONES[j].p) c.unshift(j); return c; });
const IDX = chain.map((c) => { const s = new Set([0, 1, ...c.map((j) => j + 2)]); for (const j of c) if (SLIDE[j]) { s.add(SLIDE[j].turn); if (SLIDE[j].blade) s.add(SLIDE[j].blade); } return [...s]; });
export const limits = BONES.map((b) => LIMITS[baseName(b.name)] || null);

// every joint: entry i of the state vector relative to entry j (-1: none), its range, stop stiffness and tissue drag
export const JOINTS = [
  ...BONES.slice(1).map((b, k) => ({ i: 3 + k, j: 2 + b.p, lim: limits[k + 1], k: 5000, d: 0.6, hit: 25, unit: 1 })),
  ...EXTRA.map((e) => ({ i: X[e.name], j: e.ref ? X[e.ref] : -1, lim: e.lim, k: e.k, d: e.d, hit: e.k / 200, unit: e.name.startsWith('blade') ? 0.1 : 1 })),
];

export function forceVelocity(v) {           // Hill curve; v>0 is shortening, 1 = vmax
  if (v >= 1) return 0;
  if (v >= 0) return (1 - v) / (1 + v / 0.3);
  return 1 + 0.45 * (-v) / (-v + 0.12);
}

export function choleskyInPlace(A, n) { // factor lower triangle in place
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    d = Math.sqrt(Math.max(d, 1e-9)); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / d;
    }
  }
}
export function cholBack(L, n, b, o = 0) {
  for (let i = 0; i < n; i++) { let s = b[o + i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * b[o + k]; b[o + i] = s / L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[o + i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * b[o + k]; b[o + i] = s / L[i * n + i]; }
}

export class Body {
  constructor(x, facing) {
    this.s = facing;                       // world x = s * local x
    this.q = new Float64Array(NQ); this.v = new Float64Array(NQ);
    this.q[0] = x * facing; this.q[1] = 0.93;
    this.R = new Float64Array(NB * 2);     // cos, sin
    this.P = new Float64Array(NB * 2);     // joint (proximal) position
    this.V = new Float64Array(NB * 2);     // its velocity
    this.D = new Float64Array(NB * 2);     // rotated offset parent joint -> this joint
    this.sv = new Float64Array(NB); this.sb = new Float64Array(NB); this.sk = new Float64Array(NB);   // sliding joints: speed, own acceleration, reach per radian of turn
    this.load = 1;                         // how firmly the feet are planted, 0..1
    this.M = new Float64Array(NQ * NQ); this.L = new Float64Array(NQ * NQ);
    this.bias = new Float64Array(NQ);      // gravity + centrifugal, as generalized force
    this.f = new Float64Array(NQ);         // external + accumulated generalized force
    this.acc = new Float64Array(NQ);
    this.act = new Float64Array(NM).fill(0.03);    // muscle activation (what the fibres do)
    this.exc = new Float64Array(NM);               // excitation (what the nerves ask)
    this.strength = new Float64Array(NM).fill(1);  // fatigue x injury
    this.force = new Float64Array(NM);             // tendon force, N
    this.gain = new Float64Array(NM);              // force per unit activation right now
    this.pts = [];                                 // body circles that can touch the ground / walls
    for (const f of FLESH) {
      this.pts.push({ body: f.body, r: f.a, rad: f.r, flesh: f, ax: null, N: 0, T: 0, wx: null });
      if (f.a[0] !== f.b[0] || f.a[1] !== f.b[1]) this.pts.push({ body: f.body, r: f.b, rad: f.r, flesh: f, ax: null, N: 0, T: 0, wx: null });
    }
    this.J = [new Float64Array(NQ), new Float64Array(NQ)];
    this.kinematics();
  }
  rel(i, j) { return j < 0 ? this.q[i] : this.q[i] - this.q[j]; }
  relVel(i, j) { return j < 0 ? this.v[i] : this.v[i] - this.v[j]; }
  joint(i) { return this.q[2 + i] - this.q[2 + BONES[i].p]; }
  jointVel(i) { return this.v[2 + i] - this.v[2 + BONES[i].p]; }

  kinematics() {
    const { q, v, R, P, V, D } = this;
    for (let i = 0; i < NB; i++) {
      R[2 * i] = Math.cos(q[2 + i]); R[2 * i + 1] = Math.sin(q[2 + i]);
      const p = BONES[i].p;
      if (p < 0) { P[0] = q[0]; P[1] = q[1]; V[0] = v[0]; V[1] = v[1]; continue; }
      const sl = SLIDE[i], c = R[2 * p], s = R[2 * p + 1]; let [ax, ay] = BONES[i].at;
      if (sl) { const t = q[sl.turn], td = v[sl.turn], sn = Math.sin(t); this.sk[i] = sl.w * Math.cos(t); this.sv[i] = this.sk[i] * td; this.sb[i] = -sl.w * sn * td * td; ax += sl.w * sn; if (sl.blade) { ax += q[sl.blade]; this.sv[i] += v[sl.blade]; } }
      const dx = c * ax - s * ay, dy = s * ax + c * ay, w = v[2 + p];
      D[2 * i] = dx; D[2 * i + 1] = dy;
      P[2 * i] = P[2 * p] + dx; P[2 * i + 1] = P[2 * p + 1] + dy;
      V[2 * i] = V[2 * p] - w * dy + c * this.sv[i]; V[2 * i + 1] = V[2 * p + 1] + w * dx + s * this.sv[i];
    }
  }
  // local point r on bone i -> [x, y, vx, vy]
  point(i, r, out = [0, 0, 0, 0]) {
    const c = this.R[2 * i], s = this.R[2 * i + 1], w = this.v[2 + i];
    const dx = c * r[0] - s * r[1], dy = s * r[0] + c * r[1];
    out[0] = this.P[2 * i] + dx; out[1] = this.P[2 * i + 1] + dy;
    out[2] = this.V[2 * i] - w * dy; out[3] = this.V[2 * i + 1] + w * dx;
    return out;
  }
  // Jacobian rows (x and y) of a point; returns the velocity-product acceleration.
  jacobian(i, r, Jx, Jy, bias = [0, 0]) {
    Jx.fill(0); Jy.fill(0); Jx[0] = 1; Jy[1] = 1; bias[0] = bias[1] = 0;
    const ch = chain[i];
    for (let k = 0; k < ch.length; k++) {
      const j = ch[k]; let dx, dy;
      if (k + 1 < ch.length) { dx = this.D[2 * ch[k + 1]]; dy = this.D[2 * ch[k + 1] + 1]; }
      else { const c = this.R[2 * i], s = this.R[2 * i + 1]; dx = c * r[0] - s * r[1]; dy = s * r[0] + c * r[1]; }
      Jx[2 + j] = -dy; Jy[2 + j] = dx;
      const w2 = this.v[2 + j] ** 2; bias[0] -= w2 * dx; bias[1] -= w2 * dy;
      const sl = SLIDE[j];
      if (sl) { const p = BONES[j].p, c = this.R[2 * p], s = this.R[2 * p + 1], co = 2 * this.v[2 + p] * this.sv[j], a = this.sb[j];
        Jx[sl.turn] = c * this.sk[j]; Jy[sl.turn] = s * this.sk[j]; if (sl.blade) { Jx[sl.blade] = c; Jy[sl.blade] = s; }
        bias[0] += c * a - s * co; bias[1] += s * a + c * co; }
    }
    return bias;
  }
  // Apply a world-independent local-frame force at a point given in fighter coordinates.
  applyForceAt(i, px, py, fx, fy) {
    const { f, P } = this, ch = chain[i];
    f[0] += fx; f[1] += fy;
    for (let k = 0; k < ch.length; k++) {
      const j = ch[k]; let dx, dy;
      if (k + 1 < ch.length) { dx = this.D[2 * ch[k + 1]]; dy = this.D[2 * ch[k + 1] + 1]; }
      else { dx = px - P[2 * i]; dy = py - P[2 * i + 1]; }
      f[2 + j] += dx * fy - dy * fx;
      const sl = SLIDE[j]; if (sl) { const p = BONES[j].p, along = this.R[2 * p] * fx + this.R[2 * p + 1] * fy; f[sl.turn] += along * this.sk[j]; if (sl.blade) f[sl.blade] += along; }
    }
  }
  massMatrix() {
    const { M, bias } = this, [Jx, Jy] = this.J, b = [0, 0];
    M.fill(0); bias.fill(0);
    for (let i = 0; i < NB; i++) {
      const { m, I, com } = BONES[i], ch = chain[i];
      this.jacobian(i, com, Jx, Jy, b);
      const idx = IDX[i];
      for (const a of idx) {
        for (const c of idx) if (c <= a) M[a * NQ + c] += m * (Jx[a] * Jx[c] + Jy[a] * Jy[c]);
        bias[a] -= m * (Jx[a] * b[0] + Jy[a] * (b[1] + G));
      }
      M[(2 + i) * NQ + 2 + i] += I;
      const sl = SLIDE[i]; if (sl) { const t = this.q[sl.turn], z = sl.zm * sl.w * sl.w; M[sl.turn * NQ + sl.turn] += z * Math.sin(t) ** 2; bias[sl.turn] -= z * Math.sin(t) * Math.cos(t) * this.v[sl.turn] ** 2; }   // the part of the swing we do not see
    }
    for (const e of EXTRA) M[X[e.name] * (NQ + 1)] += e.I;
  }
  com() {
    let x = 0, y = 0, vx = 0, vy = 0, m = 0; const p = [0, 0, 0, 0];
    for (let i = 0; i < NB; i++) { this.point(i, BONES[i].com, p); const w = BONES[i].m; m += w; x += w * p[0]; y += w * p[1]; vx += w * p[2]; vy += w * p[3]; }
    return { x: x / m, y: y / m, vx: vx / m, vy: vy / m, m };
  }
  // Muscle state: gain = force available per unit activation; returns damping for implicit step
  muscleState(m, wantDamping) {
    const mu = MUSCLES[m]; let len = 0, vel = 0;
    for (const k of mu.via) { len -= k.r * (this.rel(k.i, k.j) - k.best); vel += k.r * this.relVel(k.i, k.j); }
    const l = len / mu.lopt, fl = Math.max(0.35, Math.exp(-((l / 0.75) ** 2)));
    const vn = vel / mu.vmax, k = mu.F * fl * this.strength[m] * (mu.grounded ? this.load : 1);
    const fv = forceVelocity(vn);
    this.gain[m] = k * fv;
    if (!wantDamping) return 0;
    return Math.max(0, k * (fv - forceVelocity(vn + 0.02)) / (0.02 * mu.vmax));
  }

  // Ligaments: free inside the joint range, stiff at its ends.
  passive(J, dt) {
    const th = this.rel(J.i, J.j), [lo, hi] = J.lim, over = th < lo ? lo - th : th > hi ? hi - th : 0;
    const k = over === 0 ? 0 : J.k;
    this.passiveC = J.d + (k ? J.hit + dt * k : 0);
    return k * over - this.passiveC * this.relVel(J.i, J.j);
  }

  // One physics step. `walls` = [minX, maxX] in local coordinates.
  step(dt, walls, mu = 0.95) {
    const { M, L, f, v, q, acc } = this;
    this.massMatrix();
    L.set(M);
    for (let i = 0; i < NQ; i++) f[i] += this.bias[i];
    // muscles
    for (let m = 0; m < NM; m++) {
      const e = this.exc[m], a = this.act[m];
      this.act[m] = a + (e - a) * (1 - Math.exp(-dt / (e > a ? T_ON : T_OFF)));
      const d = this.muscleState(m, true) * this.act[m];
      const F = this.force[m] = this.gain[m] * this.act[m];
      const via = MUSCLES[m].via;
      for (const k of via) { f[k.i] += F * k.r; if (k.j >= 0) f[k.j] -= F * k.r; }
      if (d > 0) for (const a of via) for (const b of via) this.addJointPair(L, a.i, a.j, b.i, b.j, dt * d * a.r * b.r);
    }
    // passive tissue and joint limits
    for (const J of JOINTS) {
      const tau = this.passive(J, dt);
      f[J.i] += tau; if (J.j >= 0) f[J.j] -= tau;
      this.addJointPair(L, J.i, J.j, J.i, J.j, dt * this.passiveC);
    }
    // ground and walls
    const [Jx, Jy] = this.J, pt = [0, 0, 0, 0]; let onFeet = 0;
    for (const c of this.pts) {
      this.point(c.body, c.r, pt); c.N = c.T = 0;
      const pen = c.rad - pt[1];
      if (pen > 0) {
        const foot = c.flesh.part === 'foot', head = c.flesh.part === 'head', k = foot ? 7e4 : head ? 4000 : 1.8e4, d = foot ? 900 : head ? 200 : 420, cc = d + dt * k, N = k * pen - cc * pt[3];
        if (N > 0) {
          this.jacobian(c.body, c.r, Jx, Jy);
          this.implicitRow(L, Jy, dt * cc); this.addRow(Jy, N);
          // friction acts at the contact patch, below the circle centre
          const lever = c.rad - pen; Jx[2 + c.body] += lever;
          const vx = pt[2] + lever * v[2 + c.body];
          if (c.ax === null) c.ax = pt[0];
          const kt = 5e4, ct = 700 + dt * kt; let T = -kt * (pt[0] - c.ax) - ct * vx;
          const max = mu * N;
          if (Math.abs(T) > max) { T = Math.sign(T) * max; c.ax = pt[0] + T / kt * 0.9; }
          else this.implicitRow(L, Jx, dt * ct);
          this.addRow(Jx, T);
          c.N = N; c.T = T; if (foot) onFeet += N;
        }
      } else c.ax = null;
      const lo = walls[0] + c.rad - pt[0], hi = pt[0] - (walls[1] - c.rad);
      if (lo > 0 || hi > 0) {
        const pn = Math.max(lo, hi), sg = lo > 0 ? 1 : -1, k = 4e4, cc = 500 + dt * k, N = k * pn - cc * sg * pt[2];
        if (N > 0) { this.jacobian(c.body, c.r, Jx, Jy); this.implicitRow(L, Jx, dt * cc); this.addRow(Jx, sg * N); this.addRow(Jy, -Math.max(-0.4 * N, Math.min(0.4 * N, 200 * pt[3]))); c.wallN = N; }
      } else c.wallN = 0;
    }
    this.load += (Math.min(1, onFeet / 500) - this.load) * 0.1;
    choleskyInPlace(L, NQ);
    acc.set(f); cholBack(L, NQ, acc);
    for (let i = 0; i < NQ; i++) { v[i] += dt * acc[i]; q[i] += dt * v[i]; f[i] = 0; }
    this.kinematics();
  }
  addRow(J, s) { for (let i = 0; i < NQ; i++) if (J[i] !== 0) this.f[i] += J[i] * s; }
  implicitRow(L, J, s) { for (let i = 0; i < NQ; i++) if (J[i] !== 0) for (let j = 0; j <= i; j++) L[i * NQ + j] += s * J[i] * J[j]; }
  addJointPair(L, b1, p1, b2, p2, s) {
    const add = (i, j, x) => { if (j <= i && j >= 0) L[i * NQ + j] += x; };
    add(b1, b2, s); add(p1, p2, s); add(b1, p2, -s); add(p1, b2, -s);
  }
}
