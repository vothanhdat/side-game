// Two fighters, loose props, contact between everything, injuries, and the rules of a bout.
use crate::body::*;
use crate::brain::*;
use crate::data::*;

pub const DT: f64 = 1.0 / 1200.0; // physics at 1200 Hz, nerves at 240 Hz
pub const CTRL: u64 = 5;

// closest points of two segments (2D); returns (s, t)
#[inline]
fn closest(a: &Seg, b: &Seg) -> (f64, f64) {
    let (ux, uy, vx, vy, wx, wy) = (a.bx - a.ax, a.by - a.ay, b.bx - b.ax, b.by - b.ay, a.ax - b.ax, a.ay - b.ay);
    let (aa, e, f) = (ux * ux + uy * uy, vx * vx + vy * vy, vx * wx + vy * wy);
    if aa < 1e-9 && e < 1e-9 { return (0.0, 0.0); }
    if aa < 1e-9 { return (0.0, clamp(f / e, 0.0, 1.0)); }
    let c = ux * wx + uy * wy;
    if e < 1e-9 { return (clamp(-c / aa, 0.0, 1.0), 0.0); }
    let b = ux * vx + uy * vy; let den = aa * e - b * b;
    let s = if den > 1e-9 { clamp((b * f - c * e) / den, 0.0, 1.0) } else { 0.5 };
    let t = (b * s + f) / e;
    if t < 0.0 { (clamp(-c / aa, 0.0, 1.0), 0.0) } else if t > 1.0 { (clamp((b - c) / aa, 0.0, 1.0), 1.0) } else { (s, t) }
}

/// A piece of flesh or wood in world coordinates.
#[derive(Clone, Copy, Default)]
pub struct Seg { pub ax: f64, pub ay: f64, pub bx: f64, pub by: f64, pub r: f64 }
impl Seg {
    #[inline(always)]
    fn apart(&self, o: &Seg) -> bool {
        let r = self.r + o.r;
        self.ax.min(self.bx) - r > o.ax.max(o.bx) || self.ax.max(self.bx) + r < o.ax.min(o.bx) || self.ay.min(self.by) - r > o.ay.max(o.by) || self.ay.max(self.by) + r < o.ay.min(o.by)
    }
}

#[derive(Clone)]
pub struct Fighter {
    pub body: Body, pub brain: Brain, pub s: f64,
    pub fatigue: [f64; NM], // 0 fresh .. 1 exhausted
    pub bruise: [f64; NM],  // 0 healthy .. 1 useless
    pub bone: [f64; NB],    // 1 intact .. 0 broken
    pub broken: [bool; NB],
    pub aware: f64, pub concussion: f64, pub breath: f64, pub down: f64, pub out: bool,
    pub pain: [f64; NB], // recent force per bone, for drawing
    pub caps: [Seg; NF], head_v: Option<[f64; 4]>, pub head_g: f64,
}
impl Fighter {
    pub fn new(x: f64, facing: f64, g: Genome) -> Fighter {
        let mut b = Body::new(x, facing);
        b.q[1] = 0.88; b.q[HIP_TURN] = 0.4; b.q[CHEST_TURN] = 0.5;
        for (i, a) in [(THIGH_L, 0.55), (SHANK_L, 0.12), (THIGH_R, -0.10), (SHANK_R, -0.60), (UARM_L, 0.7), (FARM_L, 2.6), (UARM_R, 0.4), (FARM_R, 2.6)] { b.q[2 + i] = a; }
        b.kinematics();
        let mut f = Fighter { body: b, brain: Brain::new(g), s: facing, fatigue: [0.0; NM], bruise: [0.0; NM], bone: [1.0; NB], broken: [false; NB], aware: 1.0, concussion: 0.0, breath: 1.0, down: 0.0, out: false,
            pain: [0.0; NB], caps: [Seg::default(); NF], head_v: None, head_g: 0.0 };
        f.update_caps(); f
    }
    pub fn update_caps(&mut self) { // flesh in world coordinates
        for (c, f) in self.caps.iter_mut().zip(&FLESH) { let (p, q) = (self.body.point(f.body, f.a), self.body.point(f.body, f.b)); *c = Seg { ax: self.s * p[0], ay: p[1], bx: self.s * q[0], by: q[1], r: f.r }; }
    }
    fn striking_limb(&self) -> [bool; 4] { // limbs that currently sweep into the opponent's space
        let br = &self.brain; let mut o = [false; 4];
        for s in [L, R] { o[s] = br.punch[s].is_some_and(|p| p.phase != Phase::Load) || br.intent.guard; }
        if let Some(k) = br.kick { if k.phase != Phase::Shift { o[2 + k.side] = true; } }
        o
    }
    /// Tissue takes `f` newtons for dt seconds on one piece of flesh. Returns the bone if it breaks.
    fn hurt(&mut self, fl: &Flesh, f: f64, dt: f64) -> Option<usize> {
        let i = fl.body; self.pain[i] = self.pain[i].max(f); let mut snapped = None;
        if f < 250.0 { return None; }
        if matches!(fl.part, Part::Chest | Part::Belly) { self.breath = (self.breath - (f - 500.0).max(0.0) * dt * if fl.part == Part::Belly { 0.005 } else { 0.003 }).max(0.0); }
        let x = f / BONES[i].strength;
        if x > 0.45 { self.bone[i] = (self.bone[i] - dt * 28.0 * x * x * x * x).max(0.0); if self.bone[i] == 0.0 && !self.broken[i] { self.broken[i] = true; snapped = Some(i); } }
        let d = (f - 500.0).max(0.0) * dt * if fl.part == Part::Head { 0.001 } else { 0.0032 };
        if d > 0.0 { for m in 0..NM { let via = MUSCLES[m].via; if via.iter().any(|v| v.b == i || v.p == i) { self.bruise[m] = (self.bruise[m] + d * if via[0].b == i { 1.0 } else { 0.4 }).min(0.75); } } }
        snapped
    }
    fn shake(&mut self, dt: f64) { // brain injury follows how violently the skull is really accelerated
        let v = self.body.point(HEAD, BONES[HEAD].com); let k = dt / 0.003; let h = self.head_v.get_or_insert([v[2], v[3], 0.0, 0.0]);
        h[2] += ((v[2] - h[0]) / dt - h[2]) * k; h[3] += ((v[3] - h[1]) / dt - h[3]) * k; h[0] = v[2]; h[1] = v[3];
        self.head_g = hypot(h[2], h[3]) / G; let g = self.head_g - 7.0;
        if g > 0.0 { let d = g.powf(1.25) * dt * 0.6; self.aware = (self.aware - d).max(0.0); self.concussion = (self.concussion + d * 0.35).min(1.0); }
    }
    fn think(&mut self, dt: f64, eye: Eye) {
        let mut work = 0.0;
        for m in 0..NM {
            let a = self.body.act[m]; work += a * a;
            self.fatigue[m] = clamp(self.fatigue[m] + dt * (0.07 * a * a * a - (0.05 + 0.10 * self.breath) * self.fatigue[m] * (1.0 - a)), 0.0, 1.0);
            let mut s = (1.0 - 0.45 * self.fatigue[m]) * (1.0 - self.bruise[m]);
            for v in MUSCLES[m].via { if self.broken[v.b] { s *= 0.4; } }
            self.body.strength[m] = s * (0.75 + 0.25 * self.breath);
        }
        self.breath = clamp(self.breath + dt * (0.055 - 0.010 * work), 0.0, 1.0);
        let cap = 1.0 - 0.55 * self.concussion;
        self.aware = cap.min(self.aware + dt * if self.out { 0.07 } else { 0.035 });
        if self.aware < 0.10 { self.out = true; } else if self.out && self.aware > (cap - 0.02).min(0.38) { self.out = false; }
        self.brain.drive = if self.out { 0.0 } else { clamp(0.55 + self.aware * 0.6, 0.0, 1.0) };
        let fade = (-dt * 5.0).exp(); for p in &mut self.pain { *p *= fade; }
        self.brain.update(&mut self.body, dt, eye);
    }
    pub fn health(&self) -> f64 { clamp(1.0 - self.concussion * 0.6 - self.bruise.iter().sum::<f64>() / NM as f64 * 1.2, 0.0, 1.0) }
    pub fn standing(&self) -> bool { self.brain.mode == Mode::Stand }
}

#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Kind { Crate, Plank, Lantern }
/// Loose rigid body made of capsules
#[derive(Clone)]
pub struct Prop {
    pub kind: Kind, pub x: f64, pub y: f64, pub a: f64, pub vx: f64, pub vy: f64, pub w: f64, m: f64, i: f64, tough: f64, fx: f64, fy: f64, t: f64, strain: f64,
    pub pin: Option<[f64; 3]>, shape: Vec<[f64; 5]>, pub caps: Vec<Seg>,
}
const WOOD: f64 = 3e4;
impl Prop {
    fn new(kind: Kind, x: f64, y: f64, shape: Vec<[f64; 5]>, m: f64, i: f64, tough: f64) -> Prop {
        let mut p = Prop { kind, x, y, a: 0.0, vx: 0.0, vy: 0.0, w: 0.0, m, i, tough, fx: 0.0, fy: 0.0, t: 0.0, strain: 0.0, pin: None, caps: vec![Seg::default(); shape.len()], shape }; p.update_caps(); p
    }
    pub fn crate_(x: f64, y: f64) -> Prop { let h = 0.2; Prop::new(Kind::Crate, x, y, vec![[-h, -h, h, -h, 0.02], [h, -h, h, h, 0.02], [h, h, -h, h, 0.02], [-h, h, -h, -h, 0.02]], 9.0, 9.0 * h * h * 0.9, 1900.0) }
    fn plank(x: f64, y: f64, a: f64, l: f64) -> Prop { let mut p = Prop::new(Kind::Plank, x, y, vec![[-l, 0.0, l, 0.0, 0.022]], 1.6, 1.6 * l * l / 3.0 + 0.002, f64::INFINITY); p.a = a; p }
    pub fn lantern(x: f64, top: f64, len: f64) -> Prop { let mut p = Prop::new(Kind::Lantern, x, top - len, vec![[0.0, -0.08, 0.0, 0.08, 0.10]], 1.5, 0.012, f64::INFINITY); p.pin = Some([x, top, len]); p }
    fn update_caps(&mut self) { let (s, c) = self.a.sin_cos(); for (k, l) in self.caps.iter_mut().zip(&self.shape) { *k = Seg { ax: self.x + c * l[0] - s * l[1], ay: self.y + s * l[0] + c * l[1], bx: self.x + c * l[2] - s * l[3], by: self.y + s * l[2] + c * l[3], r: l[4] }; } }
    fn force(&mut self, px: f64, py: f64, fx: f64, fy: f64) { self.fx += fx; self.fy += fy; self.t += (px - self.x) * fy - (py - self.y) * fx; }
    fn vel(&self, px: f64, py: f64) -> [f64; 2] { [self.vx - self.w * (py - self.y), self.vy + self.w * (px - self.x)] }
}

#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum What { Hit, Break, Smash }
#[derive(Clone, Copy, Debug)]
pub struct Event { pub what: What, pub t: f64, pub x: f64, pub y: f64, pub nx: f64, pub ny: f64, pub force: f64, pub impulse: f64, pub speed: f64, pub by: i32, pub on: i32, pub with: Part, pub part: Part, pub limb: usize, pub bone: usize }
const QUIET: Event = Event { what: What::Hit, t: 0.0, x: 0.0, y: 0.0, nx: 0.0, ny: 0.0, force: 0.0, impulse: 0.0, speed: 0.0, by: -1, on: -1, with: Part::Prop, part: Part::Prop, limb: NONE, bone: NONE };

#[derive(Clone)]
struct Touch { key: usize, a: usize, c: usize, fa: usize, fc: usize, peak: f64, j: f64, speed: f64, va: f64, vc: f64, x: f64, y: f64, nx: f64, ny: f64, told: bool, tick: u64 }

#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum How { Ko, Count, Double }

// Things that touch are numbered: 0 and 1 are the fighters, 2.. the props.
#[derive(Clone)]
pub struct World {
    pub half: f64, pub t: f64, pub tick: u64, pub events: Vec<Event>, pub friction: f64, pub f: [Fighter; 2], pub props: Vec<Prop>, pub over: Option<(i32, How)>, pub blown: bool,
    pub mirage: Option<[[f64; 2]; 2]>, // practice alone: what each fighter believes about [distance to the opponent, free floor behind]
    contacts: Vec<Touch>, told: Vec<((i32, usize, i32, Part), f64, f64)>,
}
impl World {
    pub fn new(g: [Genome; 2], gap: f64, props: bool, half: f64) -> World {
        let props = if props { vec![Prop::crate_(-4.92, 0.22), Prop::crate_(-4.46, 0.22), Prop::crate_(-4.70, 0.66), Prop::crate_(4.90, 0.22), Prop::crate_(4.88, 0.66), Prop::crate_(4.44, 0.22), Prop::lantern(-3.1, 3.3, 1.32), Prop::lantern(3.1, 3.3, 1.32)] } else { vec![] };
        World { half, t: 0.0, tick: 0, events: vec![], friction: 0.95, f: [Fighter::new(-gap / 2.0, 1.0, g[0]), Fighter::new(gap / 2.0, -1.0, g[1])], props, over: None, blown: false, mirage: None, contacts: vec![], told: vec![] }
    }
    /// What fighter i sees of the other, in its own coordinates.
    pub fn eye(&self, i: usize) -> Eye {
        let (me, o) = (&self.f[i], &self.f[1 - i]); let q = me.s * o.s; let p = &o.body; let pt = |b, r| { let v = p.point(b, r); [v[0] * q, v[1], v[2] * q, v[3]] };
        let (lead, rear) = (pt(THIGH_L, [0.0, -0.3]), pt(THIGH_R, [0.0, -0.3]));
        // free floor behind me, up to the wall or whatever stands in the way
        let x = me.s * me.body.q[0]; let mut back = self.half + me.body.q[0];
        for pr in &self.props { let d = me.s * (x - pr.x) - 0.25; if pr.y < 1.2 && d > -0.25 { back = back.min(d); } }
        let mut gap = q * p.q[0] - me.body.q[0]; if let Some(m) = self.mirage { gap = m[i][0]; back = m[i][1]; }
        Eye { back, head: pt(HEAD, [0.02, 0.15]), belly: pt(PELVIS, [0.0, 0.12]), leg: if lead[0] < rear[0] { lead } else { rear }, gap }
    }
    pub fn step(&mut self) {
        if self.blown { return; }
        if self.tick % CTRL == 0 { let e = [self.eye(0), self.eye(1)]; for i in 0..2 { self.f[i].think(DT * CTRL as f64, e[i]); } }
        self.collide();
        for x in &mut self.f { x.body.step(DT, self.half, self.friction); x.update_caps(); }
        for i in 0..2 { for k in 0..NP { let p = self.f[i].body.pts[k]; let fl = &FLESH[p.flesh]; if p.n > 600.0 && fl.part != Part::Foot { self.hurt(i, fl, p.n * if fl.part == Part::Head { 0.6 } else { 0.45 }); } } } // a mat spreads the load
        for x in &mut self.f { x.shake(DT); }
        self.move_props();
        if !(self.f[0].body.q[0] + self.f[1].body.q[0]).is_finite() { self.blown = true; }
        self.tick += 1; self.t += DT;
    }
    pub fn run(&mut self, steps: usize) { for _ in 0..steps { self.step(); } }
    fn hurt(&mut self, i: usize, fl: &Flesh, n: f64) { if let Some(bone) = self.f[i].hurt(fl, n, DT) { self.events.push(Event { what: What::Break, on: i as i32, bone, t: self.t, ..QUIET }); } }

    fn collide(&mut self) {
        let [a, b] = &self.f;
        if (a.s * a.body.q[0] - b.s * b.body.q[0]).abs() < 2.4 {
            let (sa, sb) = (a.striking_limb(), b.striking_limb()); let lying = !a.standing() || !b.standing();
            for i in 0..NF { for j in 0..NF {
                if self.f[0].caps[i].apart(&self.f[1].caps[j]) { continue; }
                // Side view: idle limbs pass beside each other in depth. A striking limb is in line with the
                // legs, but it gets past the arms unless they are guarding or striking too.
                let (la, lb) = (FLESH[i].limb, FLESH[j].limb);
                if la != NONE && lb != NONE && !lying { let (x, y) = (sa[la], sb[lb]); if (!x && !y) || (!x && la < 2) || (!y && lb < 2) { continue; } }
                self.touch(0, i, 1, j);
            } }
        }
        for i in 0..self.props.len() {
            for k in 0..2 { let x = &self.f[k]; if (x.s * x.body.q[0] - self.props[i].x).abs() < 1.8 { for c in 0..NF { for d in 0..self.props[i].caps.len() { if !self.f[k].caps[c].apart(&self.props[i].caps[d]) { self.touch(k, c, 2 + i, d); } } } } }
            for j in i + 1..self.props.len() {
                let (p, q) = (&self.props[i], &self.props[j]); let (dx, dy) = (p.x - q.x, p.y - q.y); if dx * dx + dy * dy >= 0.7 { continue; }
                for c in 0..self.props[i].caps.len() { for d in 0..self.props[j].caps.len() { if !self.props[i].caps[c].apart(&self.props[j].caps[d]) { self.touch(2 + i, c, 2 + j, d); } } }
            }
        }
        let mut i = 0; while i < self.contacts.len() { if self.contacts[i].tick != self.tick { let mut c = self.contacts.remove(i); self.report(&mut c); } else { i += 1; } }
    }
    fn seg(&self, o: usize, c: usize) -> (Seg, f64) { if o < 2 { (self.f[o].caps[c], FLESH[c].k) } else { (self.props[o - 2].caps[c], WOOD) } }
    fn touch(&mut self, a: usize, ca: usize, c: usize, cc: usize) {
        let ((sa, ka), (sc, kc)) = (self.seg(a, ca), self.seg(c, cc)); let r = sa.r + sc.r;
        let (s, t) = closest(&sa, &sc);
        let (px, py, qx, qy) = (sa.ax + s * (sa.bx - sa.ax), sa.ay + s * (sa.by - sa.ay), sc.ax + t * (sc.bx - sc.ax), sc.ay + t * (sc.by - sc.ay));
        let (mut nx, mut ny) = (px - qx, py - qy); let d = hypot(nx, ny); if d >= r { return; }
        if d < 1e-6 { nx = 0.0; ny = 1.0; } else { nx /= d; ny /= d; }
        let (x, y) = (qx + nx * (sc.r - (r - d) / 2.0), qy + ny * (sc.r - (r - d) / 2.0));
        let (va, vb) = (self.vel_at(a, ca, x, y), self.vel_at(c, cc, x, y)); let (rvx, rvy) = (va[0] - vb[0], va[1] - vb[1]); let vn = rvx * nx + rvy * ny;
        let k = ka * kc / (ka + kc); let pen = (r - d).min(0.09);
        let n = clamp(k * pen * (1.0 - 0.22 * clamp(vn, -9.0, 4.0)), 0.0, 14000.0); if n <= 0.0 { return; } // Hunt-Crossley flesh
        let vt = -rvx * ny + rvy * nx; let tf = -clamp(vt * 60.0, -0.35 * n, 0.35 * n);
        let (fx, fy) = (n * nx - tf * ny, n * ny + tf * nx);
        self.push(a, ca, x, y, fx, fy); self.push(c, cc, x, y, -fx, -fy);
        for (o, k) in [(a, ca), (c, cc)] { if o < 2 { self.hurt(o, &FLESH[k], n); } else { let p = &mut self.props[o - 2]; if n > p.tough { p.strain += n / p.tough * DT * 200.0; } } }
        // remember the collision so it can be reported as one hit with its peak force
        let (fa, fc) = (if a < 2 { ca } else { 50 }, if c < 2 { cc } else { 50 }); let key = a * 1_000_000 + c * 10_000 + fa * 60 + fc;
        let i = self.contacts.iter().position(|q| q.key == key).unwrap_or_else(|| { self.contacts.push(Touch { key, a, c, fa, fc, peak: 0.0, j: 0.0, speed: -vn, va: hypot(va[0], va[1]), vc: hypot(vb[0], vb[1]), x, y, nx, ny, told: false, tick: 0 }); self.contacts.len() - 1 });
        let q = &mut self.contacts[i]; q.tick = self.tick; q.j += n * DT;
        if n > q.peak { q.peak = n; q.x = x; q.y = y; q.nx = nx; q.ny = ny; } else if !q.told && n < q.peak * 0.7 { let mut q = self.contacts[i].clone(); self.report(&mut q); self.contacts[i].told = q.told; }
    }
    fn report(&mut self, c: &mut Touch) {
        if c.told || c.peak < 350.0 { return; } c.told = true;
        let mut e = Event { t: self.t, x: c.x, y: c.y, nx: c.nx, ny: c.ny, force: c.peak, impulse: c.j, speed: c.speed, ..QUIET };
        if c.a < 2 && c.c < 2 { // the faster part is the one that struck
            let (by, on, w, p) = if c.va >= c.vc { (c.a, c.c, c.fa, c.fc) } else { (c.c, c.a, c.fc, c.fa) };
            e.by = by as i32; e.on = on as i32; e.with = FLESH[w].part; e.part = FLESH[p].part; e.limb = FLESH[w].limb;
            let br = &mut self.f[by].brain; if e.limb < 2 { if let Some(p) = &mut br.punch[e.limb] { p.hit = true; } }
            if let Some(k) = &mut br.kick { if e.limb == 2 + k.side && c.peak > 600.0 { k.hit = true; } }
        } else if c.a < 2 { e.by = c.a as i32; e.with = FLESH[c.fa].part; }
        // a foot pressing on somebody is one hit, not hundreds: the same pair speaks again only after a pause, or when it lands clearly harder
        let id = (e.by, if e.limb != NONE { e.limb } else { 10 + e.with as usize }, e.on, e.part);
        if let Some(o) = self.told.iter_mut().find(|o| o.0 == id) { let again = self.t - o.1 < 0.15 && e.force < 1.3 * o.2; o.1 = self.t; if again { return; } o.2 = e.force; } else { self.told.push((id, self.t, e.force)); }
        self.events.push(e);
    }
    fn vel_at(&self, o: usize, c: usize, x: f64, y: f64) -> [f64; 2] {
        if o >= 2 { return self.props[o - 2].vel(x, y); }
        let s = self.f[o].s; let b = &self.f[o].body; let i = FLESH[c].body; let (w, lx, ly) = (b.v[2 + i], s * x - b.p[2 * i], y - b.p[2 * i + 1]);
        [s * (b.vel[2 * i] - w * ly), b.vel[2 * i + 1] + w * lx]
    }
    fn push(&mut self, o: usize, c: usize, x: f64, y: f64, fx: f64, fy: f64) { if o < 2 { let f = &mut self.f[o]; let s = f.s; f.body.apply_force_at(FLESH[c].body, s * x, y, s * fx, fy); } else { self.props[o - 2].force(x, y, fx, fy); } }
    fn move_props(&mut self) {
        let half = self.half; let mut add = vec![]; let mut dead = vec![];
        for (n, p) in self.props.iter_mut().enumerate() {
            for i in 0..p.caps.len() { let c = p.caps[i]; for (x, y) in [(c.ax, c.ay), (c.bx, c.by)] {
                let n = c.r - y;
                if n > 0.0 { let v = p.vel(x, 0.0); let f = (2.5e4 * n - 260.0 * v[1]).max(0.0); p.force(x, 0.0, clamp(-v[0] * 200.0, -0.5 * f, 0.5 * f), f); }
                let wl = (-half + c.r - x).max(x - half + c.r); if wl > 0.0 { let v = p.vel(x, y)[0]; p.force(x, y, if x < 0.0 { 1.0 } else { -1.0 } * 2.5e4 * wl - 200.0 * v, 0.0); }
            } }
            if let Some([px, py, len]) = p.pin {
                let (dx, dy) = (p.x - px, p.y + 0.18 - py); let mut l = hypot(dx, dy); if l == 0.0 { l = 1.0; }
                if l > len - 0.18 { let v = p.vel(p.x, p.y + 0.18); let t = -(6e3 * (l - len + 0.18) + 25.0 * (v[0] * dx + v[1] * dy) / l); p.force(p.x, p.y + 0.18, t * dx / l, t * dy / l); }
                p.fx -= 0.25 * p.vx; p.t -= 0.02 * p.w;
            }
            p.vx += DT * p.fx / p.m; p.vy += DT * (p.fy / p.m - G); p.w += DT * p.t / p.i;
            p.x += DT * p.vx; p.y += DT * p.vy; p.a += DT * p.w; p.fx = 0.0; p.fy = 0.0; p.t = 0.0; p.update_caps();
            if p.strain > 1.0 && p.kind == Kind::Crate {
                dead.push(n);
                for c in &p.caps { let mut q = Prop::plank((c.ax + c.bx) / 2.0, (c.ay + c.by) / 2.0, (c.by - c.ay).atan2(c.bx - c.ax), 0.17); let v = p.vel(q.x, q.y); q.vx = v[0]; q.vy = v[1]; q.w = p.w; add.push(q); }
                self.events.push(Event { what: What::Smash, x: p.x, y: p.y, t: self.t, ..QUIET });
            }
        }
        for n in dead.into_iter().rev() { self.props.remove(n); } self.props.append(&mut add);
    }
    /// Ten-count rule, checked once per frame.
    pub fn referee(&mut self, dt: f64) {
        if self.over.is_some() { return; }
        for (i, f) in self.f.iter_mut().enumerate() { f.down = if f.standing() { 0.0 } else { f.down + dt }; if f.down > 10.0 { self.over = Some((i as i32, if f.out { How::Ko } else { How::Count })); } }
        if self.f[0].down > 10.0 && self.f[1].down > 10.0 { self.over = Some((-1, How::Double)); }
    }
}
