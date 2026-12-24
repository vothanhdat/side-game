// Articulated-body dynamics of one fighter in reduced coordinates:
//   q = [hip x, hip y, absolute angle of each bone, hip turn, chest turn, shoulder blades]
// Joints are exact (no stretching). Muscles, joint limits and ground contact are integrated
// linearly-implicitly, so stiff tissue stays stable at a sane time step.
use crate::data::*;

pub const G: f64 = 9.81;
pub const T_ON: f64 = 0.012; // how fast fibres wake up and relax, s
pub const T_OFF: f64 = 0.03;
pub const NP: usize = 28; // body circles that can touch the ground / walls
pub type Row = [f64; NQ];

#[inline(always)]
pub fn clamp(x: f64, a: f64, b: f64) -> f64 { a.max(b.min(x)) }
#[inline(always)]
pub fn lerp(a: f64, b: f64, t: f64) -> f64 { a + (b - a) * t }
#[inline(always)]
pub fn hypot(x: f64, y: f64) -> f64 { (x * x + y * y).sqrt() }

#[inline(always)]
pub fn force_velocity(v: f64) -> f64 { // Hill curve; v>0 is shortening, 1 = vmax
    if v >= 1.0 { 0.0 } else if v >= 0.0 { (1.0 - v) / (1.0 + v / 0.3) } else { 1.0 + 0.45 * (-v) / (-v + 0.12) }
}

/// a * b + c in one instruction where the processor has one (WebAssembly does not).
#[inline(always)]
pub fn fma(a: f64, b: f64, c: f64) -> f64 { if cfg!(target_arch = "wasm32") { a * b + c } else { a.mul_add(b, c) } }
/// Sum of products, eight at a time.
#[inline(always)]
pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len().min(b.len()); let (a, b) = (&a[..n], &b[..n]); let mut s = [0.0; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8)); let mut t = 0.0;
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) { t = fma(*x, *y, t); }
    for (x, y) in ca.zip(cb) { for i in 0..8 { s[i] = fma(x[i], y[i], s[i]); } }
    t + ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]))
}
/// y += k * x
#[inline(always)]
pub fn axpy(y: &mut [f64], k: f64, x: &[f64]) { for (y, x) in y.iter_mut().zip(x) { *y = fma(k, *x, *y); } }

/// Factor a symmetric matrix (lower triangle given) in place: A = L L'. Rows are `w` apart.
/// The diagonal is stored inverted, because dividing is slow and it is only ever divided by.
pub fn cholesky(a: &mut [f64], n: usize, w: usize) {
    for i in 0..n {
        let (top, low) = a.split_at_mut(i * w); let ri = &mut low[..=i];
        for j in 0..i { let rj = &top[j * w..=j * w + j]; ri[j] = (ri[j] - dot(&ri[..j], &rj[..j])) * rj[j]; }
        ri[i] = 1.0 / (ri[i] - dot(&ri[..i], &ri[..i])).max(1e-9).sqrt();
    }
}
/// The same for the upper triangle, A = U'U: each row is updated by four earlier rows at a time. Faster for large matrices.
pub fn cholesky_up(a: &mut [f64], n: usize, w: usize) {
    for i in 0..n {
        let (top, low) = a.split_at_mut(i * w); let ri = &mut low[i..n]; let len = ri.len(); let mut k = 0;
        while k + 4 <= i {
            let r = |q: usize| &top[(k + q) * w + i..][..len]; let (r0, r1, r2, r3) = (r(0), r(1), r(2), r(3)); let (a, b, c, d) = (-r0[0], -r1[0], -r2[0], -r3[0]);
            for j in 0..len { ri[j] = fma(a, r0[j], fma(b, r1[j], fma(c, r2[j], fma(d, r3[j], ri[j])))); }
            k += 4;
        }
        while k < i { let r = &top[k * w + i..][..len]; axpy(ri, -r[0], r); k += 1; }
        let d = 1.0 / ri[0].max(1e-9).sqrt(); ri[0] = d; for x in &mut ri[1..] { *x *= d; }
    }
}
pub fn chol_up_back(u: &[f64], n: usize, w: usize, b: &mut [f64]) {
    for i in 0..n { let r = &u[i * w + i..i * w + n]; b[i] *= r[0]; let x = b[i]; axpy(&mut b[i + 1..n], -x, &r[1..]); }
    for i in (0..n).rev() { let r = &u[i * w + i..i * w + n]; b[i] = (b[i] - dot(&r[1..], &b[i + 1..n])) * r[0]; }
}
pub fn chol_back(l: &[f64], n: usize, w: usize, b: &mut [f64]) {
    for i in 0..n { let r = &l[i * w..=i * w + i]; b[i] = (b[i] - dot(&r[..i], &b[..i])) * r[i]; }
    for i in (0..n).rev() { let r = &l[i * w..=i * w + i]; b[i] *= r[i]; let x = b[i]; axpy(&mut b[..i], -x, &r[..i]); }
}

#[derive(Clone, Copy)]
pub struct Pt { pub body: usize, pub r: [f64; 2], pub rad: f64, pub flesh: usize, pub ax: f64, pub n: f64, pub t: f64 } // ax: NaN = not touching

#[derive(Clone)]
pub struct Body {
    pub s: f64, // world x = s * local x
    pub q: Row, pub v: Row,
    pub r: [f64; NB * 2], // cos, sin
    pub p: [f64; NB * 2], // joint (proximal) position
    pub vel: [f64; NB * 2],
    pub d: [f64; NB * 2], // rotated offset parent joint -> this joint
    sv: [f64; NB], sb: [f64; NB], sk: [f64; NB], // sliding joints: speed, own acceleration, reach per radian of turn
    pub load: f64, // how firmly the feet are planted, 0..1
    pub m: [f64; NQ * NQ],
    pub bias: Row, pub f: Row,
    pub act: [f64; NM], pub exc: [f64; NM], pub strength: [f64; NM], pub force: [f64; NM], pub gain: [f64; NM],
    pub pts: [Pt; NP],
}

impl Body {
    pub fn new(x: f64, facing: f64) -> Body {
        let mut pts = Vec::with_capacity(NP);
        for (i, f) in FLESH.iter().enumerate() {
            pts.push(Pt { body: f.body, r: f.a, rad: f.r, flesh: i, ax: f64::NAN, n: 0.0, t: 0.0 });
            if f.a != f.b { pts.push(Pt { body: f.body, r: f.b, rad: f.r, flesh: i, ax: f64::NAN, n: 0.0, t: 0.0 }); }
        }
        let mut b = Body { s: facing, q: [0.0; NQ], v: [0.0; NQ], r: [0.0; NB * 2], p: [0.0; NB * 2], vel: [0.0; NB * 2], d: [0.0; NB * 2], sv: [0.0; NB], sb: [0.0; NB], sk: [0.0; NB], load: 1.0,
            m: [0.0; NQ * NQ], bias: [0.0; NQ], f: [0.0; NQ], act: [0.03; NM], exc: [0.0; NM], strength: [1.0; NM], force: [0.0; NM], gain: [0.0; NM], pts: pts.try_into().ok().unwrap() };
        b.q[0] = x * facing; b.q[1] = 0.93; b.kinematics(); b
    }
    #[inline(always)]
    pub fn rel(&self, i: usize, j: usize) -> f64 { if j == NONE { self.q[i] } else { self.q[i] - self.q[j] } }
    #[inline(always)]
    pub fn rel_vel(&self, i: usize, j: usize) -> f64 { if j == NONE { self.v[i] } else { self.v[i] - self.v[j] } }
    pub fn joint(&self, i: usize) -> f64 { self.q[2 + i] - self.q[2 + BONES[i].p] }
    pub fn joint_vel(&self, i: usize) -> f64 { self.v[2 + i] - self.v[2 + BONES[i].p] }

    pub fn kinematics(&mut self) {
        for i in 0..NB {
            let (sn, cs) = self.q[2 + i].sin_cos(); self.r[2 * i] = cs; self.r[2 * i + 1] = sn;
            let bone = &BONES[i]; let p = bone.p;
            if p == NONE { self.p[0] = self.q[0]; self.p[1] = self.q[1]; self.vel[0] = self.v[0]; self.vel[1] = self.v[1]; continue; }
            let (c, s) = (self.r[2 * p], self.r[2 * p + 1]); let [mut ax, ay] = bone.at;
            if let Some(sl) = &bone.slide {
                let (t, td) = (self.q[sl.turn], self.v[sl.turn]); let (sn, cs) = t.sin_cos();
                self.sk[i] = sl.w * cs; self.sv[i] = self.sk[i] * td; self.sb[i] = -sl.w * sn * td * td; ax += sl.w * sn;
                if sl.blade != NONE { ax += self.q[sl.blade]; self.sv[i] += self.v[sl.blade]; }
            }
            let (dx, dy, w) = (c * ax - s * ay, s * ax + c * ay, self.v[2 + p]);
            self.d[2 * i] = dx; self.d[2 * i + 1] = dy;
            self.p[2 * i] = self.p[2 * p] + dx; self.p[2 * i + 1] = self.p[2 * p + 1] + dy;
            self.vel[2 * i] = self.vel[2 * p] - w * dy + c * self.sv[i]; self.vel[2 * i + 1] = self.vel[2 * p + 1] + w * dx + s * self.sv[i];
        }
    }
    /// Local point r on bone i -> [x, y, vx, vy]
    #[inline]
    pub fn point(&self, i: usize, r: [f64; 2]) -> [f64; 4] {
        let (c, s, w) = (self.r[2 * i], self.r[2 * i + 1], self.v[2 + i]);
        let (dx, dy) = (c * r[0] - s * r[1], s * r[0] + c * r[1]);
        [self.p[2 * i] + dx, self.p[2 * i + 1] + dy, self.vel[2 * i] - w * dy, self.vel[2 * i + 1] + w * dx]
    }
    /// Jacobian rows (x and y) of a point; returns the velocity-product acceleration.
    pub fn jacobian(&self, i: usize, r: [f64; 2], jx: &mut Row, jy: &mut Row) -> [f64; 2] {
        *jx = [0.0; NQ]; *jy = [0.0; NQ]; jx[0] = 1.0; jy[1] = 1.0; let mut bias = [0.0, 0.0];
        let ch = BONES[i].chain;
        for k in 0..ch.len() {
            let j = ch[k];
            let (dx, dy) = if k + 1 < ch.len() { (self.d[2 * ch[k + 1]], self.d[2 * ch[k + 1] + 1]) }
                else { let (c, s) = (self.r[2 * i], self.r[2 * i + 1]); (c * r[0] - s * r[1], s * r[0] + c * r[1]) };
            jx[2 + j] = -dy; jy[2 + j] = dx;
            let w2 = self.v[2 + j] * self.v[2 + j]; bias[0] -= w2 * dx; bias[1] -= w2 * dy;
            if let Some(sl) = &BONES[j].slide {
                let p = BONES[j].p; let (c, s, co, a) = (self.r[2 * p], self.r[2 * p + 1], 2.0 * self.v[2 + p] * self.sv[j], self.sb[j]);
                jx[sl.turn] = c * self.sk[j]; jy[sl.turn] = s * self.sk[j]; if sl.blade != NONE { jx[sl.blade] = c; jy[sl.blade] = s; }
                bias[0] += c * a - s * co; bias[1] += s * a + c * co;
            }
        }
        bias
    }
    /// Apply a force at a point given in fighter coordinates.
    pub fn apply_force_at(&mut self, i: usize, px: f64, py: f64, fx: f64, fy: f64) {
        self.f[0] += fx; self.f[1] += fy; let ch = BONES[i].chain;
        for k in 0..ch.len() {
            let j = ch[k];
            let (dx, dy) = if k + 1 < ch.len() { (self.d[2 * ch[k + 1]], self.d[2 * ch[k + 1] + 1]) } else { (px - self.p[2 * i], py - self.p[2 * i + 1]) };
            self.f[2 + j] += dx * fy - dy * fx;
            if let Some(sl) = &BONES[j].slide { let p = BONES[j].p; let along = self.r[2 * p] * fx + self.r[2 * p + 1] * fy; self.f[sl.turn] += along * self.sk[j]; if sl.blade != NONE { self.f[sl.blade] += along; } }
        }
    }
    pub fn mass_matrix(&mut self) {
        let (mut jx, mut jy) = ([0.0; NQ], [0.0; NQ]);
        self.m = [0.0; NQ * NQ]; self.bias = [0.0; NQ];
        for (i, bone) in BONES.iter().enumerate() {
            let m = bone.m; let b = self.jacobian(i, bone.com, &mut jx, &mut jy);
            for &a in bone.idx {
                for &c in bone.idx { if c <= a { self.m[a * NQ + c] += m * (jx[a] * jx[c] + jy[a] * jy[c]); } }
                self.bias[a] -= m * (jx[a] * b[0] + jy[a] * (b[1] + G));
            }
            self.m[(2 + i) * NQ + 2 + i] += bone.I;
            if let Some(sl) = &bone.slide { let (sn, cs) = self.q[sl.turn].sin_cos(); let z = sl.zm * sl.w * sl.w; self.m[sl.turn * NQ + sl.turn] += z * (sn * sn); self.bias[sl.turn] -= z * sn * cs * (self.v[sl.turn] * self.v[sl.turn]); } // the part of the swing we do not see
        }
        for (i, inertia) in EXTRA { self.m[i * (NQ + 1)] += inertia; }
    }
    /// Centre of mass: x, y, vx, vy
    pub fn com(&self) -> [f64; 4] {
        let (mut o, mut m) = ([0.0; 4], 0.0);
        for (i, b) in BONES.iter().enumerate() { let p = self.point(i, b.com); m += b.m; for k in 0..4 { o[k] += b.m * p[k]; } }
        o.map(|x| x / m)
    }
    /// Sets `gain` = force available per unit activation; returns damping for the implicit step.
    #[inline]
    pub fn muscle_state(&mut self, m: usize, want_damping: bool) -> f64 {
        let mu = &MUSCLES[m]; let (mut len, mut vel) = (0.0, 0.0);
        for k in mu.via { len -= k.r * (self.rel(k.i, k.j) - k.best); vel += k.r * self.rel_vel(k.i, k.j); }
        let l = len / mu.lopt / 0.75; let fl = (-(l * l)).exp().max(0.35);
        let vn = vel / mu.vmax; let k = mu.F * fl * self.strength[m] * if mu.grounded { self.load } else { 1.0 };
        let fv = force_velocity(vn); self.gain[m] = k * fv;
        if !want_damping { return 0.0; }
        (k * (fv - force_velocity(vn + 0.02)) / (0.02 * mu.vmax)).max(0.0)
    }
    /// Ligaments: free inside the joint range, stiff at its ends. Returns torque and damping.
    #[inline]
    pub fn passive(&self, j: &Joint, dt: f64) -> (f64, f64) {
        let th = self.rel(j.i, j.j); let [lo, hi] = j.lim; let over = if th < lo { lo - th } else if th > hi { hi - th } else { 0.0 };
        let k = if over == 0.0 { 0.0 } else { j.k }; let c = j.d + if k != 0.0 { j.hit + dt * k } else { 0.0 };
        (k * over - c * self.rel_vel(j.i, j.j), c)
    }

    /// One physics step between two walls at +-half.
    pub fn step(&mut self, dt: f64, half: f64, mu: f64) {
        self.mass_matrix(); let mut l = self.m;
        for i in 0..NQ { self.f[i] += self.bias[i]; }
        let (on, off) = (1.0 - (-dt / T_ON).exp(), 1.0 - (-dt / T_OFF).exp());
        for m in 0..NM {
            let (e, a) = (self.exc[m], self.act[m]);
            self.act[m] = a + (e - a) * if e > a { on } else { off };
            let d = self.muscle_state(m, true) * self.act[m]; let force = self.gain[m] * self.act[m]; self.force[m] = force;
            let via = MUSCLES[m].via;
            for k in via { self.f[k.i] += force * k.r; if k.j != NONE { self.f[k.j] -= force * k.r; } }
            if d > 0.0 { for a in via { for b in via { add_pair(&mut l, a.i, a.j, b.i, b.j, dt * d * a.r * b.r); } } }
        }
        for j in &JOINTS { let (tau, c) = self.passive(j, dt); self.f[j.i] += tau; if j.j != NONE { self.f[j.j] -= tau; } add_pair(&mut l, j.i, j.j, j.i, j.j, dt * c); }
        // ground and walls
        let (mut jx, mut jy) = ([0.0; NQ], [0.0; NQ]); let mut on_feet = 0.0;
        for ci in 0..NP {
            let mut c = self.pts[ci]; let pt = self.point(c.body, c.r); c.n = 0.0; c.t = 0.0; let part = FLESH[c.flesh].part;
            let pen = c.rad - pt[1];
            if pen > 0.0 {
                let (k, d) = match part { Part::Foot => (7e4, 900.0), Part::Head => (4000.0, 200.0), _ => (1.8e4, 420.0) };
                let cc = d + dt * k; let n = k * pen - cc * pt[3];
                if n > 0.0 {
                    self.jacobian(c.body, c.r, &mut jx, &mut jy);
                    implicit_row(&mut l, &jy, dt * cc); self.add_row(&jy, n);
                    let lever = c.rad - pen; jx[2 + c.body] += lever; // friction acts at the contact patch, below the circle centre
                    let vx = pt[2] + lever * self.v[2 + c.body];
                    if c.ax.is_nan() { c.ax = pt[0]; }
                    let kt = 5e4; let ct = 700.0 + dt * kt; let mut t = -kt * (pt[0] - c.ax) - ct * vx; let max = mu * n;
                    if t.abs() > max { t = max.copysign(t); c.ax = pt[0] + t / kt * 0.9; } else { implicit_row(&mut l, &jx, dt * ct); }
                    self.add_row(&jx, t); c.n = n; c.t = t; if part == Part::Foot { on_feet += n; }
                }
            } else { c.ax = f64::NAN; }
            let (lo, hi) = (-half + c.rad - pt[0], pt[0] - (half - c.rad));
            if lo > 0.0 || hi > 0.0 {
                let pn = lo.max(hi); let sg = if lo > 0.0 { 1.0 } else { -1.0 }; let k = 4e4; let cc = 500.0 + dt * k; let n = k * pn - cc * sg * pt[2];
                if n > 0.0 { self.jacobian(c.body, c.r, &mut jx, &mut jy); implicit_row(&mut l, &jx, dt * cc); self.add_row(&jx, sg * n); self.add_row(&jy, -(-0.4 * n).max((0.4 * n).min(200.0 * pt[3]))); }
            }
            self.pts[ci] = c;
        }
        self.load += ((on_feet / 500.0).min(1.0) - self.load) * 0.1;
        cholesky(&mut l, NQ, NQ); let mut acc = self.f; chol_back(&l, NQ, NQ, &mut acc);
        for i in 0..NQ { self.v[i] += dt * acc[i]; self.q[i] += dt * self.v[i]; self.f[i] = 0.0; }
        self.kinematics();
    }
    fn add_row(&mut self, j: &Row, s: f64) { for i in 0..NQ { self.f[i] += j[i] * s; } }
}
fn implicit_row(l: &mut [f64; NQ * NQ], j: &Row, s: f64) { for i in 0..NQ { if j[i] != 0.0 { axpy(&mut l[i * NQ..=i * NQ + i], s * j[i], j); } } }
#[inline(always)]
pub fn add_pair(l: &mut [f64; NQ * NQ], b1: usize, p1: usize, b2: usize, p2: usize, s: f64) {
    let mut add = |i: usize, j: usize, x: f64| if i != NONE && j != NONE && j <= i { l[i * NQ + j] += x; };
    add(b1, b2, s); add(p1, p2, s); add(b1, p2, -s); add(p1, b2, -s);
}
