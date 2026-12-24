// Skills: balance, footwork, guard, strikes, falling and getting up.
// Everything here only sets goals for Nerves; the muscles decide what actually happens.
use crate::body::*;
use crate::data::*;
use crate::nerves::{Contact, Nerves};
use crate::walk::{self, Sample, Who, IN, MID, OUT, SCALE};

pub const L: usize = 0;
pub const R: usize = 1;
const SIDES: [usize; 2] = [L, R];
const SGN: [f64; 2] = [1.0, -1.0];
const FOOT: [usize; 2] = [FOOT_L, FOOT_R];
const SHANK: [usize; 2] = [SHANK_L, SHANK_R];
const THIGH: [usize; 2] = [THIGH_L, THIGH_R];
const UARM: [usize; 2] = [UARM_L, UARM_R];
const FARM: [usize; 2] = [FARM_L, FARM_R];
const ANKLE_H: f64 = 0.07;
const STANCE: f64 = 0.60;
const UNLOAD: f64 = 0.05;
const REACH: [f64; 2] = [0.82, 0.90]; // from the shoulder at rest to the middle of the target; the turn brings the rear shoulder further
const GUARD: [[f64; 2]; 2] = [[0.75, 2.0], [0.45, 2.3]]; // [shoulder, elbow]
const COVER: [[f64; 2]; 2] = [[1.15, 2.3], [0.95, 2.4]];
const ORIGIN: [f64; 2] = [0.0, 0.0];
const KNEE: [f64; 2] = [0.05, -0.43];
const BALL: [f64; 2] = [0.10, -0.05];
const FREE: f64 = 12.0; // no cap on a contact

#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Mode { Stand, Down, Rise, Out }
#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Phase { Load, Shift, Chamber, Drive, Back }
#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Strike { Jab, Cross, Kick, Knee }
#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Aim { Head, Belly, Leg }
#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Stage { A, B, C, Press }

#[derive(Clone, Copy, Default)]
pub struct Eye { pub back: f64, pub gap: f64, pub head: [f64; 4], pub belly: [f64; 4], pub leg: [f64; 4] }
impl Eye { pub fn aim(&self, a: Aim) -> [f64; 4] { match a { Aim::Head => self.head, Aim::Belly => self.belly, Aim::Leg => self.leg } } }
#[derive(Clone, Copy, Default)]
pub struct Intent { pub mv: f64, pub crouch: f64, pub guard: bool, pub lift: Option<usize> }
#[derive(Clone, Copy, Default)]
pub struct Sole { pub heel: f64, pub toe: f64, pub low: f64, pub mid: f64 }
#[derive(Clone, Copy)]
pub struct Swing { pub id: u32, pub ctl: bool, pub keep: bool, pub up: bool, pub dir: f64, pub t: f64, pub age: f64, pub tt: f64, pub x0: f64, pub to: f64, pub w: f64, pub mv: f64, pub h0: f64, pub catching: f64, pub lift: f64 }
#[derive(Clone, Copy)]
pub struct Punch { pub t: f64, pub phase: Phase, pub aim: Aim, pub kind: Strike, pub far: bool, pub hit: bool }
#[derive(Clone, Copy)]
pub struct Kick { pub kind: Strike, pub side: usize, pub t: f64, pub phase: Phase, pub aim: Aim, pub hit: bool }
#[derive(Clone, Copy)]
struct Prep { ctl: bool, s: usize, to: f64, keep: bool, dir: f64, t0: f64, tt: f64, h: f64 } // tt, h: swing time and height, 0 = as usual

#[derive(Clone)]
pub struct Brain {
    pub n: Nerves, pub g: Genome, pub intent: Intent, pub drive: f64, // 0 = unconscious
    pub mode: Mode, pub t: f64, pub mode_t: f64, pub crouch: f64, step_t: f64, last_step: usize,
    pub feet: [Option<Swing>; 2], pub punch: [Option<Punch>; 2], pub kick: Option<Kick>, prep: Option<Prep>, pub heel_up: [f64; 2],
    pub eye: Option<Eye>, pub c: [f64; 4], pub xi: f64, pub s: Option<[Sole; 2]>, xi_ref: Option<f64>, tall: f64,
    pub stumble_t: f64, pub stumble: f64, lunge: f64, tries: f64, last: Option<Mode>, swings: u32,
    pub who: Who, pub stage: Option<Stage>, stage_t: f64, gathered: bool, pub face_down: bool, // face_down: getting up from the front
}

struct Pose { hip: f64, knee: f64, trunk: f64, arm: f64, elbow: f64, ankle: f64, t: f64 }
fn key_pose(g: &Genome, face_down: bool, s: Stage) -> Pose {
    let p = |hip, knee, trunk, arm, elbow, ankle, t| Pose { hip, knee, trunk, arm, elbow, ankle, t };
    match (face_down, s) {
        (false, Stage::A) => p(g.uAHip, g.uAKnee, g.uATrunk, g.uAArm, g.uAElbow, g.uAAnkle, g.uAT),
        (false, Stage::B) => p(g.uBHip, g.uBKnee, g.uBTrunk, g.uBArm, g.uBElbow, g.uBAnkle, g.uBT),
        (false, _) => p(g.uCHip, g.uCKnee, g.uCTrunk, g.uCArm, g.uCElbow, g.uCAnkle, g.uCT),
        (true, Stage::A) => p(g.vAHip, g.vAKnee, g.vATrunk, g.vAArm, g.vAElbow, g.vAAnkle, 0.0),
        (true, Stage::B) => p(g.vBHip, g.vBKnee, g.vBTrunk, g.vBArm, g.vBElbow, g.vBAnkle, 0.0),
        (true, _) => p(g.vCHip, g.vCKnee, g.vCTrunk, g.vCArm, g.vCElbow, g.vCAnkle, 0.0),
    }
}
fn sign(x: f64) -> f64 { if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 } }

impl Brain {
    pub fn new(g: Genome) -> Brain {
        Brain { n: Nerves::new(), g, intent: Intent::default(), drive: 1.0, mode: Mode::Stand, t: 0.0, mode_t: 0.0, crouch: 0.0, step_t: 1.0, last_step: R,
            feet: [None; 2], punch: [None; 2], kick: None, prep: None, heel_up: [0.0; 2], eye: None, c: [0.0; 4], xi: 0.0, s: None, xi_ref: None, tall: 0.0,
            stumble_t: -9.0, stumble: 0.0, lunge: 0.0, tries: 0.0, last: None, swings: 0, who: walk::walker(), stage: None, stage_t: 0.0, gathered: false, face_down: false }
    }
    pub fn set_mode(&mut self, m: Mode) {
        if m != self.mode { self.mode = m; self.mode_t = 0.0; self.feet = [None; 2]; self.punch = [None; 2]; self.kick = None; self.prep = None; self.stage = None; self.heel_up = [0.0; 2]; }
    }
    pub fn strike(&mut self, b: &Body, kind: Strike, aim: Aim) -> bool {
        if self.mode != Mode::Stand || self.t - self.stumble_t < 0.25 { return false; }
        if matches!(kind, Strike::Jab | Strike::Cross) {
            let s = if kind == Strike::Jab { L } else { R }; if self.punch[s].is_some() || self.kick.is_some() { return false; }
            // out of reach: step in with the punch, so the falling body weight goes into it
            let sh = b.point(UARM[s], ORIGIN); let far = self.eye.is_some_and(|e| { let d = e.aim(aim)[0] - sh[0]; d > REACH[s] && d < REACH[s] + 0.58 });
            self.lunge = if far { 0.15 } else { 0.0 };
            self.punch[s] = Some(Punch { t: 0.0, phase: Phase::Load, aim, kind, far, hit: false }); return true;
        }
        if self.kick.is_some() || self.feet[L].is_some() || self.feet[R].is_some() { return false; }
        self.kick = Some(Kick { kind, side: R, t: 0.0, phase: Phase::Shift, aim, hit: false }); self.prep = None; true
    }
    pub fn sole(&self, b: &Body, s: usize) -> Sole { let (h, t) = (b.point(FOOT[s], HEEL), b.point(FOOT[s], TOE)); Sole { heel: h[0], toe: t[0], low: h[1].min(t[1]) - SOLE_R, mid: lerp(h[0], t[0], 0.42) } }

    pub fn update(&mut self, b: &mut Body, dt: f64, eye: Eye) {
        self.t += dt; self.mode_t += dt; self.step_t += dt; self.eye = Some(eye);
        let turn = (b.q[2] / (2.0 * std::f64::consts::PI)).round() * 2.0 * std::f64::consts::PI;
        if turn != 0.0 { for i in 0..NB { b.q[2 + i] -= turn; } } // after a full flip
        let c = b.com(); self.c = c;
        self.crouch += clamp(self.intent.crouch - self.crouch, -dt * 6.0, dt * 6.0);
        if self.drive <= 0.02 { self.set_mode(Mode::Out); } else if self.mode == Mode::Out { self.set_mode(Mode::Down); }
        if self.mode == Mode::Stand && (b.q[2 + CHEST].abs() > 1.45 || b.q[1] < 0.30 || c[1] < 0.42) { self.set_mode(Mode::Down); }
        if self.mode == Mode::Stand && self.mode_t > 1.5 { self.tries = 0.0; }
        if self.mode == Mode::Out { b.exc = [0.0; NM]; return; }
        if Some(self.mode) != self.last { self.n.z.fill(0.05); self.last = Some(self.mode); }
        match self.mode { Mode::Stand => self.stand(b, dt), Mode::Down => self.fall(b), _ => self.rise(b, dt) }
        for m in 0..NM { b.exc[m] = self.n.excitation(b, m).max(0.02) * self.drive; }
    }

    // --- goals ------------------------------------------------------------------------------
    fn pose_slot(&mut self, b: &Body, i: usize, j: usize, target: f64, kp: f64, w: f64) { let kd = 2.0 * kp.sqrt(); self.n.slot(i, j, clamp(kp * (target - b.rel(i, j)) - kd * b.rel_vel(i, j), -900.0, 900.0), w); }
    fn pose_joint(&mut self, b: &Body, i: usize, target: f64, kp: f64, w: f64) { self.pose_slot(b, 2 + i, 2 + BONES[i].p, target, kp, w); }
    fn pose_angle(&mut self, b: &Body, i: usize, target: f64, kp: f64, w: f64) { self.pose_slot(b, 2 + i, NONE, target, kp, w); }
    // turn of hips and chest about the long axis of the trunk, and how far the shoulder blades reach (m)
    fn turn(&mut self, b: &Body, hips: f64, chest: f64, kp: f64, w: f64, bl: f64, br: f64) {
        self.pose_slot(b, HIP_TURN, NONE, hips, kp, w); self.pose_slot(b, CHEST_TURN, NONE, chest, kp, w);
        self.pose_slot(b, BLADE_L, NONE, bl, kp, w * 40.0); self.pose_slot(b, BLADE_R, NONE, br, kp, w * 40.0);
    }
    fn twist(&mut self, b: &Body, up: bool, s: &[Sole; 2]) {
        let g = self.g; let ph = |i: usize| self.punch[i].map(|p| p.phase); let k = clamp((s[L].mid - s[R].mid) / STANCE, -1.0, 1.0); // the hips follow whichever leg is in front
        let (mut hips, mut chest, mut kp, mut w, mut bl, mut br) = (g.bTurnH * k, g.bTurnC * (1.0 + k) / 2.0, g.bTurnK, g.bTurnW, 0.01, 0.01);
        if ph(R) == Some(Phase::Load) { hips += 0.5 * g.pWind; chest += g.pWind; br = -0.02; w = g.pTurnW * 0.5; kp = 200.0; }
        else if ph(L) == Some(Phase::Load) { hips -= 0.3 * g.pWind; chest -= 0.7 * g.pWind; bl = -0.02; w = g.pTurnW * 0.5; kp = 200.0; }
        if ph(R) == Some(Phase::Drive) { hips = -g.pHipR; chest = -g.pTurnR; br = 0.08; kp = g.pTurnK; w = g.pTurnW; }
        else if ph(L) == Some(Phase::Drive) { hips = g.pHipL; chest = g.pTurnL; bl = 0.08; kp = g.pTurnK; w = g.pTurnW; }
        else if up { hips = -g.kTurn; chest = g.kTurnC; kp = 200.0; w = g.kTurnW; } // the kicking hip comes through
        self.turn(b, hips, chest, kp, w, bl, br);
    }
    fn plant(&mut self, b: &Body, s: usize, low: f64, w: f64, heel_up: bool) { // keep a stance foot still on the floor, or bring it there
        if heel_up && low < 0.012 { let p = b.point(FOOT[s], TOE); self.n.point(b, FOOT[s], TOE, -25.0 * p[2], -25.0 * p[3], w, w); return; }
        let p = b.point(FOOT[s], ORIGIN); let air = low > 0.012;
        self.n.point(b, FOOT[s], ORIGIN, -25.0 * p[2], if air { clamp(200.0 * (ANKLE_H - p[1]) - 25.0 * p[3], -60.0, 60.0) } else { -25.0 * p[3] }, w, w);
        self.n.angle(FOOT[s], -200.0 * b.q[2 + FOOT[s]] - 25.0 * b.v[2 + FOOT[s]], w * if self.feet[1 - s].is_some() { 0.5 } else { 0.15 });
    }
    // parts of the foot that can push now; a rising heel hands its load over to the ball
    fn foot_points(&self, b: &Body, s: usize, out: &mut Vec<Contact>, cap: Option<f64>) {
        let age = self.heel_up[s]; let only = self.feet[1 - s].is_some() && age == 0.0; // the only foot on the floor: plan with a flat sole, which presses a lifted heel (or toe) back down
        for r in [HEEL, TOE] {
            if b.point(FOOT[s], r)[1] < SOLE_R + if only { 0.06 } else { 0.004 } && (r == TOE || age < UNLOAD) {
                out.push(Contact { body: FOOT[s], r, rad: SOLE_R, cap: cap.unwrap_or(if r == HEEL && age > 0.0 { 0.6 * (1.0 - age / UNLOAD) } else { FREE }) });
            }
        }
    }

    // --- standing ---------------------------------------------------------------------------
    fn stand(&mut self, b: &mut Body, dt: f64) {
        let (g, c) = (self.g, self.c); let w0 = (G / c[1].max(0.5)).sqrt();
        let xi = c[0] + c[2] / w0; self.xi = xi; // where my weight is going ("capture point")
        let s = [self.sole(b, L), self.sole(b, R)]; self.s = Some(s); let mid = (s[L].mid + s[R].mid) / 2.0;
        self.footwork(b, &s, xi, w0, mid);
        let kick = self.kick; let up = kick.is_some_and(|k| k.phase != Phase::Shift); let kside = kick.map_or(NONE, |k| k.side);
        let stance: Vec<usize> = SIDES.into_iter().filter(|&i| self.feet[i].is_none() && !(up && kside == i)).collect();
        let mut ground: Vec<usize> = stance.iter().copied().filter(|&i| s[i].low < 0.02).collect();
        let sw = SIDES.into_iter().find(|&i| self.feet[i].is_some());
        // A leg that trails behind rolls onto the ball of the foot: the ankle cannot bend far enough
        // to keep the heel down, and a stretched ankle pushes off.
        for i in SIDES {
            let a = b.point(FOOT[i], ORIGIN); let (lean, reach, h) = (-b.q[2 + SHANK[i]], hypot(b.q[0] - a[0], b.q[1] - a[1]), self.heel_up[i] > 0.0);
            let rolls = b.q[0] - a[0] > 0.05 && xi > s[i].toe + if h { 0.0 } else { 0.06 } && (lean > if h { 0.40 } else { 0.52 } || (c[2] > 0.1 && reach > if h { 0.79 } else { 0.825 }) || (i == R && self.crouch > 0.3));
            self.heel_up[i] = if rolls { self.heel_up[i] + dt } else { 0.0 };
        }
        let hu = self.heel_up; let mut touch = Vec::with_capacity(8); for &i in &ground { self.foot_points(b, i, &mut touch, None); }
        let off = sw.is_some_and(|i| self.feet[i].unwrap().age < UNLOAD);
        // a foot gives up its load over a few hundredths of a second, then lifts
        if off { let i = sw.unwrap(); self.foot_points(b, i, &mut touch, Some(0.6 * (1.0 - self.feet[i].unwrap().age / UNLOAD))); }
        self.n.begin(b, &touch, |p| (!off && sw.is_some_and(|i| p.body == FOOT[i])) || (up && p.body == FOOT[kside]) || SIDES.iter().any(|&i| hu[i] > 0.0 && p.body == FOOT[i] && p.r[0] < 0.0));
        if ground.is_empty() { ground = if stance.is_empty() { SIDES.to_vec() } else { stance.clone() }; }
        let lo = ground.iter().map(|&i| if hu[i] > 0.0 { s[i].toe - 0.03 } else { s[i].heel }).fold(f64::INFINITY, f64::min) + 0.015;
        let hi = ground.iter().map(|&i| s[i].toe).fold(f64::NEG_INFINITY, f64::max) - 0.025;

        // centre of mass: steered by choosing where to press on the floor
        let drv = SIDES.into_iter().find_map(|i| self.punch[i].filter(|p| p.phase == Phase::Drive));
        let mut rf = self.xi_ref.unwrap_or(mid + g.bRef); if drv.is_some() && stance.len() == 2 { rf += g.pPush; }
        let going = self.punch.iter().flatten().any(|p| p.far && p.phase != Phase::Back); // closing in: the rear leg drives the weight onto the front foot
        if going && stance.len() == 2 { rf = rf.max(s[L].mid + g.pDrive); }
        // During a step the body falls freely over the standing foot; the swinging foot is re-aimed at
        // where the weight will arrive, so balance and travel come from the same prediction.
        let ctl = sw.is_some_and(|i| self.feet[i].unwrap().ctl);
        let p = match sw { Some(i) if ctl && self.learned() && !self.feet[i].unwrap().keep => { let y = self.decide(b, &s, xi, w0, mid, self.intent.mv, 0.0); clamp(xi + g.bIcp * (xi - s[1 - i].mid - y[3]), lo, hi) }
            Some(i) if ctl => self.one_foot(i, xi, &s, lo, hi), Some(i) => self.replan(b, i, xi, w0, &s), None => clamp(xi + g.bIcp * (xi - rf), lo, hi) };
        let mut hip = 9.0f64; // never stand taller than the legs will reach a moment from now
        for &i in &ground {
            let a = b.point(FOOT[i], ORIGIN); let dx = b.q[0] + 0.1 * c[2] - a[0];
            hip = hip.min(if hu[i] > 0.0 { 0.13 } else { a[1] } + if self.prep.is_some_and(|p| p.ctl && p.s == i) { 0.06 } else { 0.0 } + (0.825f64 * 0.825 - dx * dx).max(0.1).sqrt());
        }
        self.tall = if self.mode_t < 0.02 || self.tall == 0.0 { c[1] } else { self.tall + clamp(g.bHeight.min(hip + c[1] - b.q[1]) - self.tall, -1.2 * dt, if ctl { g.sRise } else { 0.8 } * dt) };
        let height = lerp(self.tall, 0.74, self.crouch);
        self.n.com(b, w0 * w0 * (c[0] - p), clamp(g.bKy * (height - c[1]) - 2.0 * g.bKy.sqrt() * c[3], -9.0, 25.0), if up { g.kCom } else if ctl { g.bComX * g.sCom } else { g.bComX }, g.bComY);
        for &i in &stance { self.plant(b, i, s[i].low, g.bPlant, hu[i] > 0.0); }

        let knee = kick.is_some_and(|k| k.kind == Strike::Knee);
        let tw = if ctl { lerp(1.0, g.sHip, clamp(((xi - s[1 - sw.unwrap()].mid).abs() - 0.03) / 0.06, 0.0, 1.0)) } else if up { g.kTw } else if drv.is_some() || going { g.pTrunkW } else { 1.0 };
        let lean = g.bLean - 0.5 * self.crouch + if up { if knee { g.nLean } else { g.kLean } } else { 0.0 } + if self.punch[R].is_some_and(|p| p.phase == Phase::Load) { 0.1 } else { 0.0 }
            - match drv { Some(p) => g.pLean * if p.kind == Strike::Jab { 0.6 } else { 1.0 }, None => if going { g.pLean } else { 0.0 } };
        self.pose_angle(b, PELVIS, lean * 0.45 + if up { g.kPel } else { 0.0 }, g.bTrunkK * 0.85, g.bPelvisW * tw);
        self.pose_angle(b, CHEST, lean, g.bTrunkK, g.bTrunkW * tw);
        self.pose_angle(b, HEAD, lean * 0.3 - if self.intent.guard { 0.2 } else { 0.05 }, 260.0, 0.25);
        for &i in &stance { // soft knees: a locked leg cannot be steered
            let straight = clamp((b.joint(SHANK[i]) + 0.32) / 0.2, 0.0, 1.0) * if hu[i] > 0.0 { 0.3 } else { 1.0 };
            self.pose_joint(b, SHANK[i], -0.4, 30.0 + 170.0 * straight, 0.004 + g.bKnee * straight);
        }
        self.twist(b, up, &s);
        for i in SIDES { self.arm(b, i, dt); }
        for i in SIDES { if self.feet[i].is_some() { self.swing_foot(b, i, dt, &s); } }
        if kick.is_some() { self.kick_leg(b, dt, &s, xi, w0); }
        self.n.solve(b, if drv.is_some() || up { g.bEffort * 0.4 } else { g.bEffort });
    }

    fn arm(&mut self, b: &Body, s: usize, dt: f64) {
        let (g, guard) = (self.g, self.intent.guard); let pose = if guard { COVER[s] } else { GUARD[s] };
        let Some(mut p) = self.punch[s] else { let (kp, w) = if guard { (420.0, 0.25) } else { (170.0, 0.08) }; self.pose_joint(b, UARM[s], pose[0], kp, w); self.pose_joint(b, FARM[s], pose[1], kp, w); return; };
        p.t += dt; let tg = self.eye.unwrap().aim(p.aim);
        match p.phase {
            Phase::Load => {
                self.pose_joint(b, UARM[s], if s == L { g.pBackL } else { g.pBackR }, 600.0, 0.15); self.pose_joint(b, FARM[s], g.pBend, 400.0, 0.1);
                let sh = b.point(UARM[s], ORIGIN); let near = tg[0] + 0.08 * tg[2] - sh[0] - 0.08 * sh[2] < REACH[s];
                if p.t > if s == L { g.pLoadL } else { g.pLoadR } && (near || !p.far || p.t > 0.5) { p.phase = Phase::Drive; p.t = 0.0; }
            }
            Phase::Drive => { // everything into fist speed towards the target
                let (f, sh) = (b.point(FARM[s], FIST), b.point(UARM[s], ORIGIN));
                let (mut dx, mut dy) = (tg[0] + 0.12 - f[0], tg[1] + g.pAim * (tg[0] - f[0]).max(0.0) - f[1]); let mut d = hypot(dx, dy); if d == 0.0 { d = 1.0; } dx /= d; dy /= d;
                self.n.point(b, FARM[s], FIST, g.pK * (g.pV * dx - f[2]), g.pK * (g.pV * dy - f[3]), g.pW, g.pW);
                if hypot(f[0] - sh[0], f[1] - sh[1]) > 0.625 || p.t > 0.28 || p.hit { p.phase = Phase::Back; p.t = 0.0; }
            }
            _ => { self.pose_joint(b, UARM[s], pose[0], 260.0, 0.12); self.pose_joint(b, FARM[s], pose[1], 260.0, 0.12); if p.t > 0.18 { self.punch[s] = None; return; } }
        }
        self.punch[s] = Some(p);
    }

    // --- footwork ---------------------------------------------------------------------------
    fn footwork(&mut self, b: &Body, s: &[Sole; 2], xi: f64, w0: f64, mid: f64) {
        let (g, intent, c) = (self.g, self.intent, self.c); self.xi_ref = None;
        if let Some(k) = self.kick { // losing balance in the middle of a kick: forget it and step
            let st = s[1 - k.side]; let lost = if k.phase == Phase::Shift { 0.0 } else if xi < st.heel - 0.06 { -1.0 } else if xi > st.toe + 0.3 { 1.0 } else { 0.0 };
            if lost != 0.0 { self.kick = None; self.start_step(b, k.side, xi, w0, s, lost, intent.mv); return; }
            self.xi_ref = Some(st.mid + if k.phase == Phase::Shift { g.kRef } else { g.kRef2 }); return;
        }
        if let Some(sw) = SIDES.into_iter().find(|&i| self.feet[i].is_some()) { // one foot can no longer hold the weight: only now is it a fall, and the step becomes a save
            let mut w = self.feet[sw].unwrap(); let st = s[1 - sw]; let free = if w.ctl && !w.keep && w.t > g.sFree * w.tt { 0.2 } else { 0.0 };
            if w.ctl && w.up && (xi > st.toe + 0.05 + if w.dir > 0.0 { free } else { 0.0 } || xi < st.heel - 0.05 - if w.dir < 0.0 { free } else { 0.0 }) {
                let dir = if xi > st.mid { 1.0 } else { -1.0 };
                if free == 0.0 || dir != w.dir { w.x0 = b.point(FOOT[sw], ORIGIN)[0]; w.h0 = s[sw].low; w.keep = false; w.ctl = false; w.t = 0.0; w.tt = g.cT; w.catching = dir; w.w = g.cW; self.stumble_t = self.t; self.stumble = dir; }
            } else if w.keep && intent.lift != Some(sw) { w.keep = false; w.t = 0.0; w.tt = 0.3; w.x0 = b.point(FOOT[sw], ORIGIN)[0]; w.h0 = s[sw].low; w.to = st.mid - 0.04 + SGN[sw] * if intent.lift.is_some() { 0.3 } else { STANCE }; w.dir = SGN[sw]; }
            self.feet[sw] = Some(w); return;
        }
        let (lo, hi) = (s[L].heel.min(s[R].heel), s[L].toe.max(s[R].toe));
        let roll = if intent.mv > 0.1 && self.crouch < 0.5 { g.sRoll * intent.mv } else { 0.0 }; // walking on purpose: the weight may roll on past the front foot
        // weight above the edge foot is a safe place to be; it is a fall when it is moving out, or already outside
        if xi > hi + roll - if c[2] > 0.2 { g.cEdge } else { -0.02 } || xi < lo + if c[2] < -0.2 { g.cEdge } else { -0.02 } { // toppling: step under the weight, now
            let dir = if xi > mid { 1.0 } else { -1.0 }; let front = if (s[L].mid - s[R].mid) * dir > 0.0 { L } else { R };
            let far = if self.learned() { let y = self.decide(b, s, xi, w0, mid, 0.0, dir); if y[L] > y[R] { L } else { R } } else { 1 - front }; // the rule: always the foot far from the weight, because the near one is carrying it
            self.start_step(b, far, xi, w0, s, dir, intent.mv); self.prep = None; return;
        }
        self.lunge = (self.lunge - 1.0 / 240.0).max(0.0); let lunge = self.lunge > 0.0; let spread = s[L].mid - s[R].mid; let shaky = self.t - self.stumble_t < 0.45; // find your feet before obeying orders against the stumble
        let mv = if self.crouch > 0.5 || self.mode_t < 0.25 || (shaky && intent.mv * self.stumble <= 0.0) || (intent.mv < 0.0 && self.eye.unwrap().back < 0.55) { 0.0 } else if lunge { 1.0 } else { intent.mv };
        if self.learned() && !lunge && self.crouch < 0.5 && intent.lift.is_none() && self.prep.is_none_or(|p| p.ctl && !p.keep) {
            let y = self.decide(b, s, xi, w0, mid, mv, 0.0); let i = if y[L] > y[R] { L } else { R };
            self.xi_ref = Some(mid + y[3]); self.prep = None;
            if y[i] > 0.0 {
                let to = clamp(y[4], -0.85, 0.85); let dir = if s[1 - i].mid + to - 0.04 > b.point(FOOT[i], ORIGIN)[0] { 1.0 } else { -1.0 };
                let p = Prep { ctl: true, s: i, to, keep: false, dir, t0: self.t, tt: clamp(y[5], 0.15, 0.7), h: clamp(y[6], 0.03, 0.25) }; self.prep = Some(p);
                if y[2] > 0.0 { self.lift(b, p, s); }
            }
            return;
        }
        if let Some(p) = self.prep { // shift weight, then lift
            let st = s[1 - p.s];
            if p.ctl { // put all the weight on one foot, then lift the other
                let e = xi - st.mid - if p.keep { 0.0 } else { p.dir * if p.dir > 0.0 { g.sCarry } else { g.sCarryB } }; self.xi_ref = Some(xi - e);
                if e.abs() < g.sHold || (p.dir * e > 0.0 && if p.dir > 0.0 { xi - st.mid < 0.13 } else { st.mid - xi < 0.055 }) { self.lift(b, p, s); } // the heel gives less room than the toes
                else if self.t - p.t0 > 1.2 { self.prep = None; }
                return;
            }
            let leading = SGN[p.s] * mv > 0.0 && spread > 0.05; // feet crossed: get the weight over the front foot first
            self.xi_ref = Some(st.mid + sign(mv) * g.sPrep);
            let off = if leading || mv == 0.0 { (xi - st.mid).abs() } else { sign(mv) * (st.mid - xi) }; // weight not yet over the other foot
            if off < if leading { g.sLead } else if mv < 0.0 { g.sTrailB } else { g.sTrail } { self.start_step(b, p.s, xi, w0, s, 0.0, mv); self.lunge = 0.0; self.prep = None; } else if self.t - p.t0 > 0.9 { self.prep = None; }
            return;
        }
        if self.step_t < 0.03 { return; }
        let t0 = self.t; let on = |s: usize, to: f64, dir: f64| Some(Prep { ctl: true, s, to, keep: false, dir, t0, tt: 0.0, h: 0.0 }); let old = |s: usize| Some(Prep { ctl: false, s, to: 0.0, keep: false, dir: 0.0, t0, tt: 0.0, h: 0.0 });
        if let Some(i) = intent.lift { self.prep = Some(Prep { ctl: true, s: i, to: 0.0, keep: true, dir: 0.0, t0, tt: 0.0, h: 0.0 }); return; }
        let restless = (spread - STANCE).abs() > 0.16 && c[2].abs() < 0.5;
        if !lunge && self.crouch < 0.5 { // walk: stand on one foot, bring the other one past it, change over
            if mv.abs() > 0.1 {
                let eye = self.eye.unwrap(); let far = if mv > 0.0 { eye.gap > g.sNear } else { eye.back > 1.0 };
                let dir = sign(mv); let behind = if spread * dir > 0.0 { R } else { L }; // the foot that is behind in the direction of travel
                self.prep = if far { on(behind, dir * if dir > 0.0 { g.sStrF } else { g.sStrB }, dir) }
                    else if spread * dir < 0.0 && dir > 0.0 { on(L, STANCE, dir) }
                    else if spread.abs() > 0.45 { on(behind, -dir * 0.28, dir) } else { on(1 - behind, dir * STANCE, dir) }; // close to the opponent: small steps, lead foot stays in front
                return;
            }
            if restless { let i = if spread < 0.1 { L } else { 1 - self.last_step }; self.prep = on(i, SGN[i] * STANCE, SGN[i]); return; }
        }
        if mv.abs() > 0.1 { let wide = spread > STANCE + 0.02; self.prep = old(if !lunge && (mv > 0.0) == wide { R } else { L }); }
        else if restless { self.prep = old(1 - self.last_step); }
    }
    // lift a foot and put it down `to` metres from the standing foot, or keep it in the air
    fn lift(&mut self, b: &Body, p: Prep, s: &[Sole; 2]) {
        let g = self.g; let a = b.point(FOOT[p.s], ORIGIN); let st = s[1 - p.s]; let x = if p.keep { clamp(a[0], st.mid - 0.25, st.mid + 0.25) } else { st.mid + p.to - 0.04 };
        self.swings += 1;
        self.feet[p.s] = Some(Swing { id: self.swings, ctl: true, keep: p.keep, up: false, dir: p.dir, t: 0.0, age: 0.0, tt: if p.keep { 0.35 } else if p.tt > 0.0 { p.tt } else { g.sTime.max((x - a[0]).abs() / g.sFast) }, x0: a[0], to: x, w: g.sW * g.sWalkW, mv: p.dir, h0: 0.0, catching: 0.0, lift: if p.h > 0.0 { p.h } else { g.sLift } });
        self.last_step = p.s; self.prep = None;
    }
    // balance on one foot: press on the heel or the ball so that the weight stays above it
    fn one_foot(&self, i: usize, xi: f64, s: &[Sole; 2], lo: f64, hi: f64) -> f64 {
        let g = &self.g; let w = self.feet[i].unwrap(); let st = s[1 - i];
        if !w.keep && w.t > g.sFree * w.tt { return clamp(st.mid - w.dir * g.sOver, lo, hi); } // the other foot is arriving: let the weight travel
        let rf = st.mid + if w.keep { 0.0 } else { w.dir * if w.dir > 0.0 { g.sCarry } else { g.sCarryB } }; clamp(xi + g.bIcp * (xi - rf), lo, hi)
    }
    fn start_step(&mut self, b: &Body, i: usize, xi: f64, w0: f64, s: &[Sole; 2], catching: f64, mv: f64) {
        let g = self.g; let save = catching != 0.0; let a = b.point(FOOT[i], ORIGIN); self.swings += 1;
        self.feet[i] = Some(Swing { id: self.swings, ctl: false, keep: false, up: false, dir: 0.0, t: 0.0, age: 0.0, tt: if save { g.cT } else { g.sT }, x0: a[0], to: a[0], w: if save { g.cW } else { g.sW }, mv, h0: 0.0, catching, lift: g.sLift });
        self.last_step = i; if save { self.stumble_t = self.t; self.stumble = catching; }
        self.replan(b, i, xi, w0, s);
    }
    fn replan(&mut self, b: &Body, i: usize, xi: f64, w0: f64, s: &[Sole; 2]) -> f64 {
        let g = self.g; let mut w = self.feet[i].unwrap(); let (st, sgn, mv, save) = (s[1 - i], SGN[i], w.mv, w.catching != 0.0);
        let p = if self.heel_up[1 - i] > 0.0 { st.toe - 0.03 } else { st.mid - if save { 0.0 } else { mv * if mv < 0.0 { g.sPressB } else { g.sPress } } };
        let end = p + clamp((xi - p) * (w0 * (w.tt - w.t + if w.up { 0.0 } else { 0.03 } + (UNLOAD - w.age).max(0.0)).max(0.0)).exp(), -0.75, 0.75);
        let mut to = if save { end + w.catching * if sgn == w.catching { g.cOut } else { g.cOut * 0.5 } }
            else if sgn * mv > 0.0 { clamp(end + sgn * STANCE * if mv < 0.0 { g.sGainB } else { g.sGain }, p - 0.74, p + 0.74) } else { p + sgn * STANCE };
        if !save && sgn * (to - p) < 0.2 { to = p + sgn * 0.2; }
        if save && w.t < 0.75 * w.tt && self.learned() { to = st.mid + self.decide(b, s, xi, w0, (s[L].mid + s[R].mid) / 2.0, mv, w.catching)[4]; }
        if w.t < 0.75 * w.tt { w.to = clamp(to, p - 0.85, p + 0.85) - 0.04; }
        self.feet[i] = Some(w); p
    }
    // --- learned footwork: the same questions, answered by the network ------------------------
    fn learned(&self) -> bool { !matches!(self.who, Who::Rules) }
    // Answers: [left, right, ready, weight target, landing place, swing time, height], see walk.rs. `fall`: direction of a fall, or 0.
    fn decide(&self, b: &Body, s: &[Sole; 2], xi: f64, w0: f64, mid: f64, mv: f64, fall: f64) -> [f64; OUT] {
        let y = match &self.who { Who::Net(n) => {
            let x = self.look(b, s, xi, w0, mv, fall); if walk::recording() { let (y, m) = self.teacher(b, s, xi, w0, mid, mv, fall); walk::note(Sample { x, y, m }); } n.run(&x) }
            _ => { let (y, m) = self.teacher(b, s, xi, w0, mid, mv, fall); if walk::recording() { walk::note(Sample { x: self.look(b, s, xi, w0, mv, fall), y, m }); } y } };
        std::array::from_fn(|i| MID[i] + SCALE[i] * y[i])
    }
    // where the weight will be when the foot comes down, measured from the standing foot
    fn arrival(&self, s: &[Sole; 2], xi: f64, w0: f64, fall: f64) -> (usize, f64) {
        let sw = [L, R].into_iter().find(|&i| self.feet[i].is_some()); let st = sw.map_or_else(|| if (s[L].mid - s[R].mid) * fall > 0.0 { L } else { R }, |i| 1 - i);
        let rest = sw.map_or(self.g.cT + 0.03 + UNLOAD, |i| { let w = self.feet[i].unwrap(); w.tt - w.t + if w.up { 0.0 } else { 0.03 } + (UNLOAD - w.age).max(0.0) }).max(0.0);
        let p = if self.heel_up[st] > 0.0 { s[st].toe - 0.03 } else { s[st].mid }; (st, p + clamp((xi - p) * (w0 * rest).exp(), -0.75, 0.75) - s[st].mid)
    }
    // what the network sees: where the feet and the weight are, how they move, and what is asked
    fn look(&self, b: &Body, s: &[Sole; 2], xi: f64, w0: f64, mv: f64, fall: f64) -> [f64; IN] {
        let e = self.eye.unwrap(); let c = self.c; let f = |x: bool| if x { 1.0 } else { 0.0 }; let sw = [L, R].into_iter().find(|&i| self.feet[i].is_some()); let w = sw.and_then(|i| self.feet[i]);
        let going = w.is_some() || fall != 0.0; let (chest, spin) = (b.q[2 + CHEST], b.v[2 + CHEST]);
        [(s[L].mid - xi) / 0.5, (s[R].mid - xi) / 0.5, c[2], (c[1] - 0.9) / 0.2, c[3], (s[L].low / 0.1).min(2.0), (s[R].low / 0.1).min(2.0), mv,
            clamp(e.gap - 1.5, -1.5, 1.5), clamp(e.back - 1.0, -1.0, 1.5), self.crouch, if self.last_step == L { 1.0 } else { -1.0 }, (self.step_t / 0.3).min(1.0),
            f(sw == Some(L)), f(sw == Some(R)), w.map_or(0.0, |w| w.t / w.tt), f(w.is_some_and(|w| w.up)), w.map_or(0.0, |w| (w.to - xi) / 0.5), w.map_or(0.0, |w| w.dir), fall,
            if going { self.arrival(s, xi, w0, fall).1 / 0.5 } else { 0.0 }, chest, clamp(spin / 5.0, -2.0, 2.0), f(self.heel_up[L] > 0.0), f(self.heel_up[R] > 0.0),
            f(self.punch.iter().any(|p| p.is_some())), sw.map_or(0.0, |i| b.vel[2 * FOOT[i]] / 3.0)]
    }
    // The rules above without their memory, as answers and how much each answer matters now.
    fn teacher(&self, b: &Body, s: &[Sole; 2], xi: f64, w0: f64, mid: f64, mv: f64, fall: f64) -> ([f64; OUT], [f64; OUT]) {
        let g = &self.g; let mut y = [-1.0, -1.0, -1.0, 0.0, 0.0, (g.cT - MID[5]) / SCALE[5], (g.sLift - MID[6]) / SCALE[6]]; let mut m = [0.0; OUT];
        let sw = [L, R].into_iter().find(|&i| self.feet[i].is_some());
        if fall != 0.0 { // a save
            let (st, at) = self.arrival(s, xi, w0, fall); let i = 1 - st; y[i] = 1.0; y[4] = (at + fall * if SGN[i] == fall { g.cOut } else { g.cOut * 0.5 }) / SCALE[4]; m[4] = 4.0; if sw.is_none() { m[L] = 4.0; m[R] = 4.0; } return (y, m);
        }
        if let Some(i) = sw { // one foot in the air: where the weight should be
            let w = self.feet[i].unwrap(); let st = s[1 - i];
            let r = if w.t > g.sFree * w.tt { let p = clamp(st.mid - w.dir * g.sOver, st.heel + 0.015, st.toe - 0.025); xi + (xi - p) / g.bIcp - st.mid } else { w.dir * if w.dir > 0.0 { g.sCarry } else { g.sCarryB } };
            y[3] = clamp(r, -0.45, 0.45) / SCALE[3]; m[3] = 4.0; return (y, m);
        }
        y[3] = g.bRef / SCALE[3]; m[L] = 1.0; m[R] = 1.0; m[3] = 4.0; if self.step_t < 0.03 { return (y, m); }
        let spread = s[L].mid - s[R].mid; let e = self.eye.unwrap();
        let (i, to, dir) = if mv.abs() > 0.1 {
            let far = if mv > 0.0 { e.gap > g.sNear } else { e.back > 1.0 }; let dir = sign(mv); let behind = if spread * dir > 0.0 { R } else { L };
            if far { (behind, dir * if dir > 0.0 { g.sStrF } else { g.sStrB }, dir) } else if spread * dir < 0.0 && dir > 0.0 { (L, STANCE, dir) } else if spread.abs() > 0.45 { (behind, -dir * 0.28, dir) } else { (1 - behind, dir * STANCE, dir) }
        } else if (spread - STANCE).abs() > 0.16 && self.c[2].abs() < 0.5 { let i = if spread < 0.1 { L } else { 1 - self.last_step }; (i, SGN[i] * STANCE, SGN[i]) } else { return (y, m); };
        let st = s[1 - i]; let rf = dir * if dir > 0.0 { g.sCarry } else { g.sCarryB }; let off = xi - st.mid - rf;
        let ready = (g.sHold - off.abs()).max((dir * off).min(if dir > 0.0 { 0.13 - (xi - st.mid) } else { 0.055 - (st.mid - xi) }));
        y[i] = 1.0; y[2] = clamp(ready / 0.05, -1.0, 1.0); y[3] = clamp(st.mid + rf - mid, -0.45, 0.45) / SCALE[3]; y[4] = to / SCALE[4];
        y[5] = (g.sTime.max((st.mid + to - 0.04 - b.point(FOOT[i], ORIGIN)[0]).abs() / g.sFast) - MID[5]) / SCALE[5]; ([y[0], y[1], y[2], y[3], y[4], y[5], y[6]], [1.0, 1.0, 2.0, 4.0, 4.0, 2.0, 2.0])
    }
    fn swing_foot(&mut self, b: &Body, i: usize, dt: f64, s: &[Sole; 2]) {
        let g = self.g; let mut w = self.feet[i].unwrap(); let (p, low) = (b.point(FOOT[i], ORIGIN), s[i].low); w.age += dt;
        if w.age < UNLOAD { self.feet[i] = Some(w); self.plant(b, i, low, g.bPlant * 0.3, self.heel_up[i] > 0.0); return; }
        w.t += dt;
        if low > 0.012 { w.up = true; } else if !w.up { w.t = w.t.min(0.35 * w.tt); } // the plan waits for real lift-off
        let u = (w.t / w.tt).min(1.0); let late = (w.t - w.tt).max(0.0); let k = u * u * (3.0 - 2.0 * u); let dk = 6.0 * u * (1.0 - u) / w.tt;
        // height is that of the lowest point of the foot, so pointed toes do not drag
        // walking: up first, then forward, so that the foot clears the floor before it travels
        let e = if w.ctl && !w.keep { g.sEarly } else { 0.0 }; let m = clamp((u - e) / (1.0 - e), 0.0, 1.0);
        let (x, vx, kd) = (lerp(w.x0, w.to, m * m * (3.0 - 2.0 * m)), (w.to - w.x0) * 6.0 * m * (1.0 - m) / (w.tt * (1.0 - e)), 2.0 * g.sK.sqrt());
        let h = if w.keep { 0.16 * k } else { w.h0 * (1.0 - k) + w.lift * 4.0 * u * (1.0 - u) - late * 0.6 };
        let vh = if w.keep { 0.16 * dk } else if w.up && u < 1.0 { w.lift * 4.0 * (1.0 - 2.0 * u) / w.tt - w.h0 * dk } else { 0.0 };
        self.n.point(b, FOOT[i], ORIGIN, if w.up { g.sK * (x - p[0]) + kd * (vx - p[2]) } else { 0.0 }, 1.5 * g.sK * (h - low) + kd * (vh - p[3]), w.w, w.w);
        self.pose_angle(b, FOOT[i], 0.0, 400.0, 0.3);
        let there = !w.ctl || (p[0] - w.to).abs() < 0.12; // brushing the floor half way is not a landing
        self.feet[i] = Some(w);
        if !w.keep && ((u > 0.6 && w.up && there && low < 0.006) || late > 0.15 || (!w.ctl && w.age > 0.65)) { self.feet[i] = None; self.step_t = 0.0; }
    }

    fn kick_leg(&mut self, b: &Body, dt: f64, sl: &[Sole; 2], xi: f64, w0: f64) {
        let g = self.g; let mut k = self.kick.unwrap(); let s = k.side; let knee = k.kind == Strike::Knee; let st = sl[1 - s]; k.t += dt;
        let (p, tg, th) = (b.point(FOOT[s], ORIGIN), self.eye.unwrap().aim(k.aim), b.q[2 + THIGH[s]]);
        let high = if knee { 0.0 } else { match k.aim { Aim::Head => 0.4, Aim::Leg => -0.7, _ => 0.0 } };
        match k.phase {
            Phase::Shift => { if k.t > 0.6 { self.kick = None; return; } if xi > st.mid + g.kGo { k.phase = Phase::Chamber; k.t = 0.0; } } // never got the weight over the standing foot: no kick
            Phase::Chamber => {
                self.pose_angle(b, THIGH[s], if knee { g.nThigh } else { g.kThigh } + high, g.kChK, g.kChW); self.pose_joint(b, SHANK[s], if knee { -2.2 } else { g.kKnee }, 400.0, g.kChW * 0.4);
                self.pose_joint(b, FOOT[s], if knee { -0.4 } else { 0.2 }, 300.0, 0.05);
                if th > if knee { g.nLift } else { g.kLift + high * 0.8 } || k.t > 0.32 { k.phase = Phase::Drive; k.t = 0.0; }
            }
            Phase::Drive => {
                let (part, r) = if knee { (THIGH[s], KNEE) } else { (FOOT[s], BALL) }; let f = b.point(part, r);
                let (mut dx, mut dy) = (tg[0] + 0.15 - f[0], tg[1] + if knee { g.nUp } else { g.kUp * (tg[0] - f[0]).max(0.0) } - f[1]);
                let mut d = hypot(dx, dy); if d == 0.0 { d = 1.0; } let v = if knee { 10.0 } else { g.kV }; dx /= d; dy /= d; let w = if knee { g.nW } else { g.kW };
                self.n.point(b, part, r, g.kK * (v * dx - f[2]), g.kK * (v * dy - f[3]), w, w);
                self.pose_joint(b, if knee { SHANK[s] } else { FOOT[s] }, if knee { -2.2 } else { 0.1 }, 300.0, 0.05);
                let ext = hypot(p[0] - b.q[0], p[1] - b.q[1]);
                if k.hit || k.t > if knee { 0.22 } else { 0.30 } || (!knee && ext > 0.84) { k.phase = Phase::Back; k.t = 0.0; }
            }
            _ => { self.pose_angle(b, THIGH[s], 0.9, 260.0, 0.6); self.pose_joint(b, SHANK[s], -1.4, 260.0, 0.3); if k.t > g.kEnd { self.kick = None; self.start_step(b, s, xi, w0, sl, 0.0, self.intent.mv); return; } }
        }
        self.kick = Some(k);
    }

    // --- on the floor -----------------------------------------------------------------------
    fn fall(&mut self, b: &mut Body) { // forward: catch the floor with the hands. backward: tuck the chin and roll
        let front = b.q[2 + CHEST] < -0.3; self.n.begin(b, &[], |_| false); self.turn(b, 0.0, 0.0, 60.0, 0.05, 0.01, 0.01);
        if front && self.mode_t > 0.12 && self.c[3] > -0.6 { // landed: stop pushing, lie flat with the hands beside the chest
            self.pose_joint(b, CHEST, 0.1, 60.0, 0.2); self.pose_joint(b, HEAD, 0.4, 150.0, 0.3);
            for s in SIDES { self.pose_joint(b, UARM[s], 0.1, 60.0, 0.05); self.pose_joint(b, FARM[s], 1.5, 60.0, 0.05); self.pose_joint(b, THIGH[s], 0.0, 80.0, 0.2); self.pose_joint(b, SHANK[s], -0.3, 80.0, 0.1); self.pose_joint(b, FOOT[s], 0.0, 60.0, 0.05); }
        } else {
            let f = |a: f64, c: f64| if front { a } else { c };
            self.pose_joint(b, CHEST, f(0.0, -0.5), 120.0, 0.5); self.pose_joint(b, HEAD, f(0.5, -0.6), 300.0, 0.6);
            for s in SIDES { self.pose_joint(b, UARM[s], f(1.7, 0.9), f(300.0, 90.0), 0.3); self.pose_joint(b, FARM[s], f(0.5, 1.3), f(200.0, 90.0), 0.3); self.pose_joint(b, THIGH[s], 0.7, 60.0, 0.1); self.pose_joint(b, SHANK[s], -1.1, 60.0, 0.1); self.pose_joint(b, FOOT[s], 0.0, 60.0, 0.05); }
        }
        self.n.solve(b, 3.0);
        if self.mode_t > 0.5 && hypot(self.c[2], self.c[3]) < 0.35 && self.drive > 0.5 { self.set_mode(Mode::Rise); }
    }
    fn rise(&mut self, b: &mut Body, dt: f64) {
        let (g, c) = (self.g, self.c); let s = [self.sole(b, L), self.sole(b, R)]; let chest = b.q[2 + CHEST];
        if self.stage.is_none() { self.stage = Some(if chest > -1.1 && chest < 0.5 { Stage::Press } else { Stage::A }); // already sitting up: just tuck and go
            self.gathered = false; self.stage_t = 0.0; self.face_down = chest <= -1.1; self.tries += 1.0; }
        self.stage_t += dt; let stage = self.stage.unwrap();
        let vary = 1.0 + 0.25 * ((self.tries - 1.0) * 2.4).sin(); let kp = if self.face_down { g.vKp } else { g.uKp } * vary; // a failed attempt is never repeated exactly
        let gather = stage == Stage::Press && !self.gathered;
        let planted: Vec<usize> = SIDES.into_iter().filter(|&i| s[i].low < 0.02).collect(); let mut pts = Vec::with_capacity(16);
        if !gather { for &i in &planted { self.foot_points(b, i, &mut pts, None); } }
        for p in &b.pts { if p.n > 15.0 && FLESH[p.flesh].part != Part::Foot { pts.push(Contact { body: p.body, r: p.r, rad: p.rad, cap: FREE }); } }
        self.n.begin(b, &pts, |_| false); self.pose_joint(b, HEAD, 0.0, 150.0, 0.2); self.turn(b, 0.0, 0.0, 80.0, 0.2, 0.01, 0.01);
        if self.face_down { // a forward roll. push up and pike (A), go over the shoulders (B), stay a ball (C) until sitting
            let lean = chest.sin().atan2(chest.cos()); let a = key_pose(&g, true, stage);
            self.pose_joint(b, HEAD, -0.65, 200.0, 0.4); self.pose_joint(b, CHEST, a.trunk, kp, 0.6);
            for i in SIDES { self.pose_joint(b, UARM[i], a.arm, kp * 2.0, 0.4); self.pose_joint(b, FARM[i], a.elbow, kp * 2.0, 0.4); self.pose_joint(b, THIGH[i], a.hip, kp, 0.5); self.pose_joint(b, SHANK[i], a.knee, kp, 0.5); self.pose_joint(b, FOOT[i], a.ankle, kp, 0.2); }
            self.n.solve(b, 0.4);
            if self.stage == Some(Stage::A) && lean < -g.vPike { self.stage = Some(Stage::B); self.stage_t = 0.0; }
            if self.stage != Some(Stage::C) && lean > 0.3 { self.stage = Some(Stage::C); self.stage_t = 0.0; }
            if self.stage == Some(Stage::C) && lean < g.uSit { self.face_down = false; self.stage = Some(Stage::Press); self.stage_t = 0.0; }
            else if self.stage_t > if self.stage == Some(Stage::C) { 0.9 } else { 1.6 } { self.stage = None; }
            return;
        }
        if stage != Stage::Press {
            let a = key_pose(&g, false, stage); self.pose_joint(b, CHEST, a.trunk, kp, 0.5);
            for i in SIDES { self.pose_joint(b, UARM[i], a.arm, kp, 0.4); self.pose_joint(b, FARM[i], a.elbow, kp, 0.4); self.pose_joint(b, THIGH[i], a.hip, kp, 1.0); self.pose_joint(b, SHANK[i], a.knee, kp, 1.0); self.pose_joint(b, FOOT[i], a.ankle, kp, 0.2); }
            self.n.solve(b, 0.4);
            if self.stage_t > a.t * vary { self.stage = Some(match stage { Stage::A => Stage::B, Stage::B => Stage::C, _ => Stage::Press }); self.stage_t = 0.0; }
            if chest < g.uSit { self.stage = Some(Stage::Press); self.stage_t = 0.0; } // sitting up: no need to rock any more
            return;
        }
        // gather: sit still, trunk folded, and draw the heels in before throwing the weight forward
        if gather {
            let knee = (b.q[2 + SHANK_L] - b.q[2 + THIGH_L]).max(b.q[2 + SHANK_R] - b.q[2 + THIGH_R]);
            self.n.com(b, clamp(-8.0 * c[2], -6.0, 6.0), clamp(-6.0 * c[3], -6.0, 6.0), 0.3, 0.3);
            self.pose_angle(b, CHEST, g.uGLean, 120.0, g.uLeanW); self.pose_angle(b, PELVIS, g.uPel, 100.0, g.uPelW);
            for i in SIDES { self.pose_angle(b, THIGH[i], g.uGHip, g.uTuckK, g.uTuck); self.pose_joint(b, SHANK[i], -2.55, g.uTuckK, g.uTuck); self.pose_angle(b, FOOT[i], 0.15, 150.0, 0.2); self.pose_angle(b, UARM[i], g.uGArm, 120.0, 0.4); self.pose_joint(b, FARM[i], g.uGElbow, 120.0, 0.3); }
            self.n.solve(b, 0.4);
            if knee < g.uKnee && chest < 0.2 { self.gathered = true; self.stage_t = 0.0; } else if chest > 0.9 || self.stage_t > 1.5 { self.stage = None; }
            return;
        }
        // press: tuck the feet in, fold and reach forward so the weight rolls over the feet, then push the floor away
        let mid = (s[L].mid + s[R].mid) / 2.0; let behind = mid - (c[0] + 0.15 * c[2]); let over = 1.0 - clamp(behind / g.uOver, 0.0, 1.0); let tuck = 1.0 - over; let kx = g.uKx;
        self.n.com(b, clamp(kx * (mid + 0.03 - c[0]) - 1.4 * kx.sqrt() * c[2], -20.0, 20.0), clamp(60.0 * (lerp(0.36, 0.78, over) - c[1]) - 12.0 * c[3], -9.0, 20.0), g.uCom, g.uCom * lerp(0.1, 0.8, over));
        self.pose_angle(b, CHEST, lerp(-0.5, g.uLean, tuck), 150.0, lerp(0.6, g.uLeanW, tuck));
        self.pose_angle(b, PELVIS, g.uPel, 100.0, g.uPelW * tuck);
        for i in SIDES {
            let far = c[0] - s[i].mid > 0.3; // feet trail far behind the hands: draw them in instead of standing on them
            if s[i].low < 0.03 && !far { self.plant(b, i, s[i].low, 4.0, over < 0.6 && g.uHeel > 0.3); self.pose_angle(b, SHANK[i], -0.55, 120.0, g.uShin * tuck); }
            let (pull, pk) = if far { (3.0, 200.0) } else { (g.uTuck * tuck, g.uTuckK) }; self.pose_joint(b, THIGH[i], 2.42, pk, pull); self.pose_joint(b, SHANK[i], -2.52, pk, pull + 0.01);
            if s[i].low >= 0.03 { self.pose_angle(b, FOOT[i], 0.0, 200.0, 0.3); }
            // sitting: hands on the floor behind the back push the weight over the feet; then the arms swing forward
            let prop = over < g.uPropTo;
            self.pose_angle(b, UARM[i], if prop { g.uProp } else { g.uArm + chest }, if prop { 300.0 } else { kp }, 0.5); self.pose_joint(b, FARM[i], if prop { g.uPropEl } else { g.uElbow }, kp, 0.3);
        }
        self.n.solve(b, 0.4);
        // close enough: the balance skill takes over, with catch-steps if needed
        let (xi, lo, hi) = (c[0] + c[2] * 0.25, s[L].heel.min(s[R].heel), s[L].toe.max(s[R].toe));
        if !planted.is_empty() && c[1] > 0.5 && b.q[1] > 0.36 && xi > lo - 0.22 && xi < hi + 0.22 && chest.abs() < 1.27 { self.set_mode(Mode::Stand); self.crouch = 0.9; }
        else if self.stage_t > if planted.is_empty() { 1.5 } else { 3.0 } || (self.stage_t > 0.6 && chest > 1.0) { self.stage = None; } // rolled back: try again
    }
}
