// The motor cortex: given a list of "I want this body part to accelerate like so" goals,
// find the muscle activations (0..1) and foot pressures (push only, inside the friction cone)
// that come closest. No torque or force is ever applied directly - the only output is muscle
// excitation, so weak, tired or damaged muscles really do fail.
use crate::body::*;
use crate::data::*;

const MAXC: usize = 10;
const NZ: usize = NM + 2 * MAXC;
const MAXR: usize = 80;
const FS: f64 = 600.0;
const HORIZON: f64 = 0.02;

#[derive(Clone, Copy)]
pub struct Contact { pub body: usize, pub r: [f64; 2], pub rad: f64, pub cap: f64 }

#[derive(Clone)]
pub struct Nerves {
    l: [f64; NQ * NQ], b: Box<[[f64; NZ]; NQ]>, a0: Row,
    pub z: [f64; NZ], h: Box<[[f64; NZ]; NZ]>, g: [f64; NZ], t: Box<[[f64; NZ]; MAXR]>, res: [f64; MAXR],
    lo: [f64; NZ], hi: [f64; NZ], a: Box<[f64; NZ * NZ]>, d: [f64; NZ],
    nr: usize, pub nz: usize, mass: f64, up: f64, down: f64, pub iters: usize,
}

impl Nerves {
    pub fn new() -> Nerves {
        Nerves { l: [0.0; NQ * NQ], b: Box::new([[0.0; NZ]; NQ]), a0: [0.0; NQ], z: [0.05; NZ], h: Box::new([[0.0; NZ]; NZ]), g: [0.0; NZ], t: Box::new([[0.0; NZ]; MAXR]), res: [0.0; MAXR],
            lo: [0.0; NZ], hi: [12.0; NZ], a: Box::new([0.0; NZ * NZ]), d: [0.0; NZ], nr: 0, nz: NM, mass: BONES.iter().fold(0.0, |s, x| s + x.m), up: 1.0, down: 1.0, iters: 0 }
    }
    pub fn begin(&mut self, b: &mut Body, contacts: &[Contact], leaving: impl Fn(&Pt) -> bool) { // leaving(point): about to be lifted, so do not count on its support
        let mu = 0.7;
        b.mass_matrix(); self.l = b.m; self.a0 = b.bias;
        // Ligaments are predicted over the next few hundredths of a second, not at this instant.
        // Otherwise a joint resting on its stop looks explosive and gets clamped there by its muscles.
        for j in &JOINTS { let (t, c) = b.passive(j, HORIZON); self.a0[j.i] += t; if j.j != NONE { self.a0[j.j] -= t; } add_pair(&mut self.l, j.i, j.j, j.i, j.j, HORIZON * c); }
        cholesky(&mut self.l, NQ, NQ);
        let (mut jx, mut jy) = ([0.0; NQ], [0.0; NQ]);
        // sense of touch: floor contact that is not part of the plan is felt and compensated
        for p in &b.pts {
            if p.n <= 0.0 || leaving(p) || contacts.iter().any(|c| c.body == p.body && c.r == p.r) { continue; }
            b.jacobian(p.body, p.r, &mut jx, &mut jy); jx[2 + p.body] += p.rad;
            for i in 0..NQ { self.a0[i] += jy[i] * p.n + jx[i] * p.t; }
        }
        chol_back(&self.l, NQ, NQ, &mut self.a0);
        // b: what each muscle and each contact force would do to every joint, one row per joint
        for row in self.b.iter_mut() { *row = [0.0; NZ]; }
        for m in 0..NM {
            b.muscle_state(m, false); let k = b.gain[m].max(1.0); 
            for j in MUSCLES[m].via { self.b[j.i][m] += k * j.r; if j.j != NONE { self.b[j.j][m] -= k * j.r; } }
        }
        let mut z = NM;
        for c in contacts.iter().take(MAXC) {
            b.jacobian(c.body, c.r, &mut jx, &mut jy); jx[2 + c.body] += c.rad; // force acts at the sole
            for s in [mu, -mu] { self.hi[z] = c.cap; for i in 0..NQ { self.b[i][z] = FS * (jy[i] + s * jx[i]); } z += 1; }
        }
        for i in 0..NQ { let (top, low) = self.b.split_at_mut(i); let l = &self.l[i * NQ..=i * NQ + i]; for k in 0..i { if l[k] != 0.0 { axpy(&mut low[0], -l[k], &top[k]); } } for x in &mut low[0] { *x *= l[i]; } }
        for i in (0..NQ).rev() { let (top, low) = self.b.split_at_mut(i); let l = &self.l[i * NQ..=i * NQ + i]; for x in &mut low[0] { *x *= l[i]; } for k in 0..i { if l[k] != 0.0 { axpy(&mut top[k], -l[k], &low[0]); } } }
        self.nz = z; self.nr = 0;
    }
    fn add_row(&mut self, j: &Row, target: f64, w: f64) { // want J*qdd = target
        if self.nr >= MAXR || !(w > 0.0) { return; }
        let r = self.nr; self.nr += 1; let sw = w.sqrt(); let mut t = target;
        for i in 0..NQ { t -= j[i] * self.a0[i]; }
        self.res[r] = t * sw;
        let row = &mut self.t[r]; *row = [0.0; NZ]; for i in 0..NQ { if j[i] != 0.0 { axpy(row, j[i] * sw, &self.b[i]); } }
    }
    pub fn point(&mut self, b: &Body, body: usize, r: [f64; 2], ax: f64, ay: f64, wx: f64, wy: f64) {
        let (mut jx, mut jy) = ([0.0; NQ], [0.0; NQ]); let bias = b.jacobian(body, r, &mut jx, &mut jy);
        self.add_row(&jx, ax - bias[0], wx); self.add_row(&jy, ay - bias[1], wy);
    }
    pub fn com(&mut self, b: &Body, ax: f64, ay: f64, wx: f64, wy: f64) { // rows 0 and 1 of M/m are the centre-of-mass Jacobian
        for (k, a, w) in [(0, ax, wx), (1, ay, wy)] {
            let mut row = [0.0; NQ]; for i in k..NQ { row[i] = b.m[i * NQ + k] / self.mass; }
            let centrifugal = -b.bias[k] / self.mass - if k == 1 { G } else { 0.0 };
            self.add_row(&row, a - centrifugal, w);
        }
    }
    /// Any entry of the state vector, relative to another one or on its own.
    pub fn slot(&mut self, i: usize, j: usize, a: f64, w: f64) { let mut row = [0.0; NQ]; row[i] = 1.0; if j != NONE { row[j] = -1.0; } self.add_row(&row, a, w); }
    pub fn angle(&mut self, i: usize, a: f64, w: f64) { self.slot(2 + i, NONE, a, w); }
    pub fn joint(&mut self, i: usize, a: f64, w: f64) { self.slot(2 + i, 2 + BONES[i].p, a, w); }

    // Reflex: never drive a joint into its end stop. Muscles brake it just before the limit.
    fn protect_joints(&mut self, b: &Body) {
        let margin = 0.05;
        for j in &JOINTS {
            let u = j.unit; let (th, v, lo, hi) = (b.rel(j.i, j.j) / u, b.rel_vel(j.i, j.j) / u, j.lim[0] / u, j.lim[1] / u); let a = th + 0.03 * v; // where it is heading
            let e = if a < lo + margin { lo + margin - a } else if a > hi - margin { hi - margin - a } else { 0.0 };
            if e != 0.0 { self.slot(j.i, j.j, clamp(700.0 * e - 25.0 * v, -600.0, 600.0) * u, 0.4 * (e.abs() / margin).min(1.0) / (u * u)); }
        }
    }
    // Muscles cannot jump: only activations that are reachable within one nerve tick are offered to
    // the solver, so what it plans is what the body can really do.
    fn reach(&mut self, b: &Body, dt: f64) {
        self.up = 1.0 - (-dt / T_ON).exp(); self.down = 1.0 - (-dt / T_OFF).exp();
        for m in 0..NM { self.lo[m] = b.act[m] * (1.0 - self.down); self.hi[m] = b.act[m] + (1.0 - b.act[m]) * self.up; }
    }
    pub fn excitation(&self, b: &Body, m: usize) -> f64 { let a = b.act[m]; let d = self.z[m] - a; clamp(a + d / if d > 0.0 { self.up } else { self.down }, 0.0, 1.0) }

    pub fn solve(&mut self, b: &Body, effort: f64) {
        self.protect_joints(b); self.reach(b, 5.0 / 1200.0);
        let (nr, nz) = (self.nr, self.nz);
        // H = T'T, g = T'res, summed goal by goal (whole rows at once, so the processor can do several numbers per instruction)
        self.g[..nz].fill(0.0); for i in 0..nz { self.h[i][..=i].fill(0.0); }
        for r in 0..nr { axpy(&mut self.g[..nz], self.res[r], &self.t[r]); }
        self.t[nr..(nr + 3) & !3].fill([0.0; NZ]);
        for t in self.t[..(nr + 3) & !3].chunks_exact(4) { for i in 0..nz {
            let (a, b, c, d) = (t[0][i], t[1][i], t[2][i], t[3][i]); if a == 0.0 && b == 0.0 && c == 0.0 && d == 0.0 { continue; }
            let row = &mut self.h[i][..=i]; let n = row.len(); let (t0, t1, t2, t3) = (&t[0][..n], &t[1][..n], &t[2][..n], &t[3][..n]);
            for j in 0..n { row[j] = fma(a, t0[j], fma(b, t1[j], fma(c, t2[j], fma(d, t3[j], row[j])))); }
        } }
        for i in 0..nz { for j in 0..i { self.h[j][i] = self.h[i][j]; } }
        for i in 0..nz { self.h[i][i] += if i < NM { effort } else { 0.02 }; }
        self.z[nz..].fill(0.3);
        self.box_qp(nz, 60);
    }
    fn grad(&self, i: usize, n: usize) -> f64 { dot(&self.h[i][..n], &self.z[..n]) - self.g[i] }
    // min 1/2 z'Hz - g'z  with lo <= z <= hi. Primal active-set method, warm-started from the
    // previous tick, so it normally needs only a handful of small Cholesky solves.
    fn box_qp(&mut self, n: usize, iters: usize) {
        for _ in 0..2 { for i in 0..n { self.z[i] = self.lo[i].max(self.hi[i].min(self.z[i] - self.grad(i, n) / self.h[i][i])); } }
        let mut fixed = [false; NZ]; let mut free = [0usize; NZ];
        for i in 0..n { fixed[i] = self.z[i] <= self.lo[i] || self.z[i] >= self.hi[i]; }
        for it in 0..iters {
            let mut m = 0; for i in 0..n { if !fixed[i] { free[m] = i; m += 1; } }
            let (mut block, mut t) = (NONE, 1.0);
            if m > 0 {
                for a in 0..m { let row = &self.h[free[a]]; for b in a..m { self.a[a * NZ + b] = row[free[b]]; } self.d[a] = -self.grad(free[a], n); }
                cholesky_up(&mut self.a[..], m, NZ); chol_up_back(&self.a[..], m, NZ, &mut self.d[..m]);
                for a in 0..m {
                    let i = free[a]; let d = self.d[a]; let room = if d < 0.0 { (self.lo[i] - self.z[i]) / d } else if d > 0.0 { (self.hi[i] - self.z[i]) / d } else { 1.0 };
                    if room < t { t = room.max(0.0); block = i; }
                }
                for a in 0..m { let i = free[a]; self.z[i] = self.lo[i].max(self.hi[i].min(self.z[i] + t * self.d[a])); }
            }
            if block != NONE { fixed[block] = true; self.z[block] = if self.z[block] > (self.lo[block] + self.hi[block]) / 2.0 { self.hi[block] } else { self.lo[block] }; continue; }
            let (mut worst, mut rel) = (1e-3, NONE); // optimal on this set: release the most wrongly held one
            for i in 0..n { if fixed[i] { let s = self.grad(i, n); let w = if self.z[i] <= self.lo[i] { -s } else { s } / self.h[i][i].sqrt(); if w > worst { worst = w; rel = i; } } }
            if rel == NONE { self.iters = it + 1; return; }
            fixed[rel] = false;
        }
        self.iters = iters;
    }
}
