// Physical exams for the motor skills. Each returns a score (higher is better).
use crate::ai::*;
use crate::body::*;
use crate::brain::*;
use crate::data::*;
use crate::world::*;
use std::cell::Cell;

thread_local! { static BAD: Cell<bool> = const { Cell::new(false) }; }
fn secs(w: &mut World, t: f64, mut each: impl FnMut(&mut World, f64)) { for i in 0..(t / DT).round() as usize { each(w, i as f64 * DT); w.step(); } if w.blown { BAD.set(true); } }
fn idle(w: &mut World, t: f64) { secs(w, t, |_, _| ()); }
fn solo(g: Genome) -> World { World::new([g, g], 7.6, false, 40.0) }
fn shove(f: &mut Fighter, bone: usize, y: f64, j: f64) { let p = f.body.point(bone, [0.0, y]); f.body.apply_force_at(bone, p[0], p[1], j / 0.05, 0.0); }
fn push(f: &mut Fighter, j: f64, t: f64, t0: f64, y: f64) { if t >= t0 && t < t0 + 0.05 { shove(f, CHEST, y, j); } }
// A knockdown: a shove spread over pelvis, chest and head, like running into a whole body.
fn topple(f: &mut Fighter, j: f64, t: f64, t0: f64) { if t >= t0 && t < t0 + 0.05 { for (b, y, q) in [(PELVIS, 0.07, 0.25), (CHEST, 0.2, 0.61), (HEAD, 0.16, 0.14)] { shove(f, b, y, j * q); } } }
fn upright(f: &Fighter) -> f64 { if f.standing() { 1.0 } else { 0.0 } }
fn effort(f: &Fighter) -> f64 { f.body.act.iter().map(|a| a * a).sum() }

fn rise(g: Genome, r: &mut Rng, side: f64) -> f64 {
    let mut score = 0.0;
    for real in [false, true] {
        let mut w = solo(g); let (mut best, mut up, mut seen, mut load, mut over) = ([0.0f64; 2], [0.0f64; 2], [false; 2], [0.0f64; 2], [0.0f64; 2]);
        if !real { for f in &mut w.f {
            let b = &mut f.body; for i in 0..NB { b.q[2 + i] = side * 1.5 + if i > 2 { 0.35 * (r.next() - 0.5) * 2.0 - side * 0.1 } else { 0.0 }; }
            for (i, a) in [(FARM_L, 0.6), (FARM_R, 0.6), (THIGH_L, 0.25), (THIGH_R, 0.35), (SHANK_L, -0.2), (SHANK_R, -0.3)] { b.q[2 + i] += a; } b.q[1] = 0.32; b.kinematics(); f.brain.set_mode(Mode::Down);
        } }
        let j = [0, 1].map(|_| -side * (210.0 + 80.0 * r.next()));
        secs(&mut w, 6.0, |w, t| {
            if real { for i in 0..2 { topple(&mut w.f[i], j[i], t, 0.1); } }
            if w.tick % 40 == 0 { for i in 0..2 {
                let f = &w.f[i]; let br = &f.brain; if br.mode != Mode::Stand { up[i] = 0.0; seen[i] = true; } else if seen[i] { up[i] += 1.0 / 30.0; }
                if br.mode != Mode::Rise { continue; }
                if side < 0.0 && br.face_down { over[i] = over[i].max(match br.stage { Some(Stage::C) => 1.0, Some(Stage::B) => 0.3, _ => 0.0 }); }
                let (c, l, q) = (br.c, br.sole(&f.body, L), br.sole(&f.body, R)); let (x, feet) = ((l.mid + q.mid) / 2.0, l.low + q.low);
                let (mut n, mut a) = (0.0, 0.0); for p in &f.body.pts { a += p.n; if FLESH[p.flesh].part == Part::Foot { n += p.n; } } if a > 300.0 { load[i] += n / a * (c[1] / 0.5).min(1.0) / 30.0; }
                best[i] = best[i].max((c[1] / 0.6).min(1.0) * (-(c[0] - x).abs() / 0.35).exp() * (-3.0 * feet.max(0.0)).exp() * (1.2 - 0.6 * (f.body.q[3].abs() / 1.5).min(1.0)));
            } }
        });
        for i in 0..2 { score += if seen[i] { 3.0 * best[i] + 1.5 * over[i] + 2.0 * load[i].min(1.0) + up[i].min(1.0) * 4.0 + up[i] * 0.4 } else { 7.0 }; }
    }
    score
}

// Short drill: flat on the back, one attempt. Cheap, so evolution can discover the rocking motion.
fn rock_up(g: Genome, r: &mut Rng) -> f64 {
    let mut w = solo(g); let (mut best, mut up) = ([0.0f64; 2], [0.0f64; 2]);
    for (k, f) in w.f.iter_mut().enumerate() {
        let b = &mut f.body; for i in 0..NB { b.q[2 + i] = 1.52 + if i > 2 { -0.1 + 0.1 * (r.next() - 0.5) } else { 0.0 }; }
        let th = 0.3 + 0.2 * k as f64; for (i, a) in [(FARM_L, 0.6), (FARM_R, 0.6), (THIGH_L, th), (THIGH_R, th), (SHANK_L, -0.2), (SHANK_R, -0.2)] { b.q[2 + i] += a; } b.q[1] = 0.17; b.kinematics(); f.brain.mode = Mode::Rise;
    }
    secs(&mut w, 2.8, |w, _| { if w.tick % 20 != 0 { return; } for i in 0..2 {
        let f = &w.f[i]; let (c, l, q) = (f.body.com(), f.brain.sole(&f.body, L), f.brain.sole(&f.body, R)); let (x, h, t) = ((l.mid + q.mid) / 2.0, (c[1] / 0.55).min(1.0), f.body.q[3]);
        if f.standing() { up[i] += 1.0 / 60.0; } else { up[i] *= 0.97; }
        // trunk upright, weight coming forward over feet that are on the floor
        best[i] = best[i].max((0.3 + h) * (-(c[0] + 0.15 * c[2] - x).abs() / 0.3).exp() * (-2.5 * (l.low + q.low).max(0.0)).exp() * (1.5 - ((t + 0.3).max(0.0) * 0.8).min(1.2)));
    } });
    (0..2).map(|i| 3.0 * best[i] + up[i].min(1.2) * 5.0).sum()
}

// Runs for a while; returns who stayed up, and for what share of the time.
fn alive(w: &mut World, t: f64, mut each: impl FnMut(&mut World, f64)) -> ([f64; 2], [f64; 2]) {
    let (mut up, mut n, mut s) = ([1.0; 2], 0.0, [0.0; 2]);
    secs(w, t, |w, t| { each(w, t); if w.tick % 60 == 0 { n += 1.0; for i in 0..2 { up[i] *= upright(&w.f[i]); s[i] += up[i]; } } }); (up, s.map(|x| x / n))
}
struct Saves { last: [f64; 2], n: [f64; 2] }
impl Saves { fn new() -> Saves { Saves { last: [-9.0; 2], n: [0.0; 2] } } fn count(&mut self, w: &World) { for i in 0..2 { let t = w.f[i].brain.stumble_t; if t != self.last[i] { self.n[i] += 1.0; self.last[i] = t; } } } }

// Stand calmly for a long time, absorb shoves, walk at a steady pace, stop, duck and come up.
// Falling costs in proportion to how early it happens, so half-learned skills still show progress.
fn balance(g: Genome, r: &mut Rng) -> f64 {
    let mut score = 0.0; const W: f64 = 6.5; const PACE: f64 = 0.8;
    { // calm: no wandering, no stepping, little effort
        let mut w = solo(g); let x0 = [w.f[0].body.q[0], w.f[1].body.q[0]]; for f in &mut w.f { f.body.v[0] = 0.2 * (r.next() - 0.5); } let (mut e, mut n, mut moves) = (0.0, 0.0, 0.0);
        let (up, s) = alive(&mut w, 4.0, |w, _| if w.tick % 60 == 0 { for f in &w.f { e += effort(f).min(8.0); n += 1.0; if f.brain.feet.iter().any(|x| x.is_some()) { moves += 1.0; } } });
        for i in 0..2 { score += 1.5 * s[i] + 1.5 * up[i] - up[i] * (2.0 * (w.f[i].body.q[0] - x0[i]).abs()).min(1.0); } score -= 0.3 * e / n + 3.0 * moves / n;
    }
    { // one foot: hold it, take a small knock, then change feet again and again. Walking is built on this.
        let mut w = solo(g); let j = 10.0 + 20.0 * r.next(); let mut sv = Saves::new(); let (mut air, mut n, mut e) = ([0.0; 2], 0.0, 0.0);
        let (up, _) = alive(&mut w, 6.5, |w, t| {
            for i in 0..2 {
                let want = if t < 0.4 { None } else if t < 3.2 { Some(i) } else if ((t - 3.2) / 0.9).floor() as i64 % 2 != 0 { Some(i) } else { Some(1 - i) }; let f = &mut w.f[i];
                f.brain.intent.lift = want; push(f, if i == 1 { -j } else { j }, t, 2.0, 0.25);
                if w.tick % 60 == 0 && want.is_some_and(|k| f.brain.s.is_some_and(|s| s[k].low > 0.05)) { air[i] += 1.0; e += effort(f).min(8.0); }
            }
            sv.count(w); if w.tick % 60 == 0 { n += 1.0; }
        });
        for i in 0..2 { score += 5.0 * air[i] / n + 1.5 * up[i] - 0.4 * sv.n[i].min(6.0); } score -= 0.4 * e / n;
    }
    for j in [40.0, 65.0, 90.0] {
        let mut w = solo(g); let (k, y) = (0.92 + 0.16 * r.next(), 0.15 + 0.25 * r.next());
        let (up, s) = alive(&mut w, 2.6, |w, t| { push(&mut w.f[0], j * k, t, 0.4, y); push(&mut w.f[1], -j * k, t, 0.4, y); });
        for i in 0..2 { let v = &w.f[i].body.v; score += s[i] + 1.5 * up[i] - up[i] * 0.5 * hypot(v[0], v[1]).min(1.0); }
    }
    for dir in [1.0, -1.0] { // a long walk each way, then stop
        let mut w = solo(g); let x0 = [w.f[0].body.q[0], w.f[1].body.q[0]]; let late = 0.4 + 0.4 * r.next(); let mut sv = Saves::new(); w.f[1].body.v[0] = 0.2 * (r.next() - 0.5); let (mut tilt, mut n) = (0.0, 0.0);
        // every step must lift the foot clear of the floor until it reaches its place
        let mut step: [Option<(u32, usize, f64, f64)>; 2] = [None; 2]; let (mut drag, mut steps) = (0.0, 0.0f64); // which swing, foot, height reached, goal
        let (up, s) = alive(&mut w, W, |w, t| {
            for i in 0..2 {
                let br = &w.f[i].brain; let now = [L, R].into_iter().find_map(|s| br.feet[s].filter(|x| x.ctl).map(|x| (s, x)));
                if let Some((s, x)) = now { let low = br.s.unwrap()[s].low; let high = step[i].filter(|q| q.0 == x.id).map_or(0.0, |q| q.2); step[i] = Some((x.id, s, low.max(high), x.to)); }
                else if let Some((id, s, high, to)) = step[i].take() { let to = br.feet[s].filter(|x| x.id == id).map_or(to, |x| x.to); steps += 1.0; if high < 0.05 || (br.s.unwrap()[s].mid - to - 0.04).abs() > 0.12 { drag += 1.0; } }
            }
            w.f[0].brain.intent.mv = if t > 0.3 { dir } else { 0.0 }; w.f[1].brain.intent.mv = if t > late { dir } else { 0.0 }; sv.count(w);
            if w.tick % 60 == 0 { n += 1.0; for f in &w.f { tilt += (f.body.q[3] + 0.1).abs().min(1.0); } }
        });
        for i in 0..2 { let v = dir * (w.f[i].body.q[0] - x0[i]) / (W * s[i] + 0.3); let good = if v < PACE { (v / PACE).max(-0.5) } else { (1.0 - (v - PACE) / 0.6).max(0.0) }; score += 3.0 * s[i] + 3.0 * up[i] + if dir > 0.0 { 8.0 } else { 4.0 } * good * s[i]; }
        score -= 0.7 * tilt / n + 3.0 * drag / steps.max(1.0) + 0.4 * (sv.n[0].min(6.0) + sv.n[1].min(6.0)); // walking is changing feet, not falling and catching
        let (up2, _) = alive(&mut w, 1.2, |w, _| for f in &mut w.f { f.brain.intent.mv = 0.0; }); score += up2[0] * up[0] + up2[1] * up[1];
    }
    { // sparring drill in the empty hall: random orders, one after the other
        let mut w = solo(g); let mut next = [0.3; 2]; let mut bump = [1.0 + r.next(), 1.0 + r.next()]; let (mut j, mut y) = ([0.0; 2], [0.2; 2]);
        let (up, s) = alive(&mut w, 8.0, |w, t| for i in 0..2 {
            let f = &mut w.f[i];
            if t > bump[i] + 0.05 { bump[i] = t + 0.7 + r.next(); let sg = if r.next() < 0.65 { -1.0 } else { 1.0 }; j[i] = sg * (15.0 + 35.0 * r.next()); y[i] = 0.5 * r.next() - 0.1; } push(f, j[i], t, bump[i], y[i]); // knocks from an invisible opponent
            if t < next[i] { continue; } next[i] = t + 0.25 + 0.7 * r.next(); let x = r.next(); let it = &mut f.brain.intent;
            it.guard = r.next() < 0.2; it.crouch = 0.0;
            if x < 0.55 { it.mv = if x < 0.2 { 1.0 } else if x < 0.4 { -1.0 } else { 0.0 }; } else if x < 0.65 { it.crouch = 0.8; }
            else { let k = [Strike::Jab, Strike::Cross, Strike::Kick, Strike::Kick][((x - 0.65) / 0.35 * 3.99) as usize]; let aim = [Aim::Head, Aim::Belly, Aim::Leg][(r.next() * 2.99) as usize]; f.brain.strike(&f.body, k, aim); }
        });
        score += 6.0 * (s[0] + s[1]) + 2.0 * (up[0] + up[1]);
    }
    let mut w = solo(g); idle(&mut w, 0.4); let h = w.f[0].body.com()[1];
    let (up, _) = alive(&mut w, 1.6, |w, _| { w.f[0].brain.intent.crouch = 1.0; w.f[1].brain.intent.crouch = 1.0; w.f[1].brain.intent.mv = if w.t < 1.0 { 1.0 } else { 0.0 }; });
    for i in 0..2 { score += up[i] * ((h - w.f[i].body.com()[1]).max(0.0) / 0.15).min(1.0); w.f[i].brain.intent.crouch = 0.0; }
    let (up3, _) = alive(&mut w, 1.0, |_, _| ()); score + 1.5 * (up[0] * up3[0] + up[1] * up3[1])
}

// everything in balance, plus real fights: stay on your feet while two AIs go at it
fn spar(g: Genome, r: &mut Rng) -> f64 {
    let mut score = balance(g, r);
    for _ in 0..3 {
        let mut w = World::new([g, g], 1.6 + 0.6 * r.next(), true, 5.2); let mut ai = [Ai::new(0.5), Ai::new(0.5)]; let mut was = [1.0; 2]; let (mut up, mut n, mut falls) = (0.0, 0.0, 0.0);
        for f in &mut w.f { f.fatigue = [0.4 * r.next(); NM]; }
        while w.t < 18.0 && !w.blown { for i in 0..2 { ai[i].update(1.0 / 60.0, &mut w, i, r); } idle(&mut w, 1.0 / 60.0); w.events.clear(); for i in 0..2 { let u = upright(&w.f[i]); up += u; n += 1.0; if was[i] > u { falls += 1.0; } was[i] = u; } }
        score += 10.0 * up / n - 4.0 * falls;
    }
    score
}

// hurt a real opponent with the hands without losing balance
fn punch(g: Genome, base: Genome, r: &mut Rng) -> f64 {
    let mut score = 0.0; use Strike::*;
    for (kind, aim, gap) in [(Jab, Aim::Head, 0.82), (Cross, Aim::Head, 0.82), (Cross, Aim::Belly, 0.88), (Cross, Aim::Head, 1.0), (Jab, Aim::Head, 1.02)] {
        let mut w = World::new([g, base], gap + 0.04 * (r.next() - 0.5), false, 5.2); let mut v = 0.0f64;
        idle(&mut w, 0.5); let f = &mut w.f[0]; f.brain.strike(&f.body, kind, aim); let s = if kind == Jab { FARM_L } else { FARM_R };
        secs(&mut w, 1.1, |w, _| v = v.max(w.f[0].body.point(s, FIST)[2]));
        let (mut any, mut good, mut imp, mut f) = (false, false, 0.0f64, 0.0f64);
        for e in w.events.iter().filter(|e| e.what == What::Hit && e.by == 0 && e.with == Part::Fist) { any = true; if if aim == Aim::Head { e.part == Part::Head } else { matches!(e.part, Part::Belly | Part::Chest) } { good = true; imp = imp.max(e.impulse); f = f.max(e.force); } }
        score += f.min(6000.0) / 1500.0 + imp.min(40.0) / 12.0 + 0.12 * v.min(14.0) + if good { 0.6 } else if any { 0.2 } else { 0.0 };
        idle(&mut w, 0.8); score += if w.f[0].standing() { 1.0 } else { -2.0 };
    }
    score
}
fn kick(g: Genome, base: Genome, r: &mut Rng) -> f64 {
    let mut score = 0.0; use Aim::*;
    for (kind, aim, gap) in [(Strike::Kick, Belly, 1.12), (Strike::Kick, Head, 1.08), (Strike::Kick, Leg, 1.12), (Strike::Knee, Belly, 0.75), (Strike::Kick, Belly, 1.2)] {
        let mut w = World::new([g, base], gap + 0.05 * (r.next() - 0.5), false, 5.2); let (mut near, mut vmax, mut t_hit) = (9.0f64, 0.0f64, 0.0);
        idle(&mut w, 0.4); let f = &mut w.f[0]; f.brain.strike(&f.body, kind, aim);
        secs(&mut w, 1.3, |w, t| {
            let f = &w.f[0]; if f.brain.kick.is_none_or(|k| k.phase == Phase::Shift) { return; }
            let p = if kind == Strike::Knee { f.body.point(THIGH_R, [0.05, -0.43]) } else { f.body.point(FOOT_R, [0.1, -0.05]) }; let e = f.brain.eye.unwrap().aim(aim);
            near = near.min(hypot(p[0] - e[0], p[1] - e[1])); if p[1] > 0.3 { vmax = vmax.max(p[2]); } if t_hit == 0.0 && w.events.iter().any(|e| e.by == 0) { t_hit = t; }
        });
        let (mut good, mut top) = (false, 0.0f64);
        for e in w.events.iter().filter(|e| e.what == What::Hit && e.by == 0 && matches!(e.limb, 2 | 3)) {
            if match aim { Head => matches!(e.part, Part::Head | Part::Chest), Belly => matches!(e.part, Part::Belly | Part::Chest), Leg => e.part == Part::Leg } { good = true; top = top.max((e.force.min(9000.0) / 2000.0 + e.impulse.min(90.0) / 20.0) * if aim == Head && e.part != Part::Head { 0.5 } else { 1.0 }); }
        }
        score += top + if good { 1.0 } else { 0.0 } - 1.5 * near.min(1.0) + 0.1 * vmax.min(12.0) - if t_hit == 0.0 { 1.3 } else { t_hit } * 0.8;
        idle(&mut w, 1.0); score += if w.f[0].standing() { 2.0 } else { -1.5 };
    }
    score
}

/// Movement only: go, stop, reverse, small steps near an imagined opponent, and shoves from both sides.
/// `hard` scales the shoves. Every number is the sum over both walkers.
#[derive(Clone, Copy, Default, Debug)]
pub struct Moves { pub score: f64, pub falls: f64, pub calm_falls: f64, pub time: f64, pub saves: f64, pub drags: f64, pub steps: f64, pub fwd: [f64; 2], pub bwd: [f64; 2], pub still: [f64; 2], pub effort: f64 } // fwd, bwd, still: [sum of speed, time]
pub fn moves(g: Genome, seed: i32, hard: f64) -> Moves {
    const T: f64 = 12.0; let r = &mut Rng(seed); let mut w = World::new([g, g], 30.0, false, 60.0); let mut o = Moves::default();
    // the order now, since when, until when; the shove: when, how hard, where; the step being watched
    #[derive(Clone, Copy)] struct Walker { mv: f64, since: f64, until: f64, hit: f64, j: f64, y: f64, up: bool, saved: f64, step: Option<(u32, usize, f64)>, pts: f64, shoved: f64 }
    let mut a = [0, 1].map(|_| Walker { mv: 0.0, since: 0.0, until: 0.4 + 0.4 * r.next(), hit: 1.0 + 2.5 * r.next(), j: 0.0, y: 0.2, up: true, saved: -9.0, step: None, pts: 0.0, shoved: -9.0 });
    let near = [0, 1].map(|_| r.next() < 0.3); w.mirage = Some(near.map(|n| if n { [1.0, 3.0] } else { [3.0, 3.0] })); for f in &mut w.f { f.body.v[0] = 0.3 * (r.next() - 0.5); }
    for n in 0..(T / DT) as usize {
        let t = n as f64 * DT;
        for i in 0..2 {
            let q = &mut a[i]; let f = &mut w.f[i];
            if t >= q.until { let x = r.next(); q.mv = if x < 0.40 { 1.0 } else if x < 0.72 { -1.0 } else { 0.0 }; q.since = t; q.until = t + 0.4 + 2.6 * r.next() * r.next().sqrt(); f.brain.intent.mv = q.mv; }
            if q.j == 0.0 && t >= q.hit { q.j = if r.next() < 0.5 { -1.0 } else { 1.0 } * hard * (15.0 + 55.0 * r.next()); q.y = 0.5 * r.next() - 0.1; }
            if q.j != 0.0 { push(f, q.j, t, q.hit, q.y); if t > q.hit + 0.05 { q.j = 0.0; q.hit = t + 1.5 + 2.5 * r.next(); } }
            if !q.up || n % 5 != 0 { continue; }
            let br = &f.brain; let dt = 5.0 * DT;
            if !f.standing() { q.up = false; o.falls += 1.0; if t - q.shoved > 2.0 { o.calm_falls += 1.0; } q.pts -= 6.0; continue; }
            o.time += dt; let v = br.c[2]; let e = effort(f).min(8.0); o.effort += e * dt;
            let good = if t - q.since < 0.6 { 0.0 } else if q.mv != 0.0 { let v = v * q.mv; let h = if q.mv > 0.0 { &mut o.fwd } else { &mut o.bwd }; if !near[i] { h[0] += v * dt; h[1] += dt; } let want = if near[i] { 0.35 } else { 0.7 }; 2.0 * clamp(v / want, -0.5, 1.0) } // obeying the order is most of the score: standing still is steady, but it is not walking
                else { o.still[0] += v.abs() * dt; o.still[1] += dt; 1.0 - (v.abs() / 0.25).min(1.0) };
            q.pts += dt * (0.2 + good - 0.05 * e - 0.3 * (f.body.q[3] + 0.1).abs().min(1.0));
            if br.stumble_t != q.saved && br.stumble_t > 0.0 { q.saved = br.stumble_t; let calm = t - q.shoved > 1.0; if calm { o.saves += 1.0; } q.pts -= if calm { 0.5 } else { 0.1 }; }
            let now = [L, R].into_iter().find_map(|s| br.feet[s].filter(|x| x.ctl).map(|x| (s, x.id))); let low = |s: usize| br.s.map_or(0.0, |x| x[s].low); // each step must clear the floor
            match (now, q.step) { (Some((s, id)), st) => { let h = st.filter(|z| z.0 == id).map_or(0.0, |z| z.2); q.step = Some((id, s, low(s).max(h))); } (None, Some((_, _, h))) => { o.steps += 1.0; if h < 0.05 { o.drags += 1.0; q.pts -= 0.3; } q.step = None; } _ => {} }
        }
        for q in &mut a { if q.j != 0.0 { q.shoved = t; } } // time of the last shove
        w.step(); if w.blown { return Moves { score: -50.0, ..o }; }
        if a.iter().all(|q| !q.up) { break; }
    }
    o.score = a[0].pts + a[1].pts; o
}

pub const SKILLS: [&str; 7] = ["balance", "spar", "punch", "kick", "rockUp", "riseBack", "riseFront"];
/// One exam. `base` is the opponent's genome.
pub fn exam(skill: &str, g: Genome, base: Genome, seed: i32) -> f64 {
    BAD.set(false); let r = &mut Rng(seed);
    let s = match skill { "balance" => balance(g, r), "spar" => spar(g, r), "punch" => punch(g, base, r), "kick" => kick(g, base, r), "rockUp" => rock_up(g, r), "riseBack" => rise(g, r, 1.0), "riseFront" => rise(g, r, -1.0), _ => panic!("no such skill: {skill}") };
    if BAD.get() || !s.is_finite() { -50.0 } else { s }
}
/// Which genes a skill may change.
pub fn trains(skill: &str, gene: &str) -> bool {
    let first = gene.chars().next().unwrap();
    match skill { "balance" | "spar" => "bsc".contains(first) && gene.chars().nth(1).unwrap().is_uppercase(), "punch" => first == 'p', "kick" => "kn".contains(first), "riseFront" => first == 'v', _ => first == 'u' }
}
