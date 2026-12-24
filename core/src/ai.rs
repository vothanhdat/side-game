// Opponent. It uses exactly the same buttons as the player: move, duck, guard, strike.
use crate::brain::*;
use crate::world::World;

/// Small seeded random generator (mulberry32).
#[derive(Clone)]
pub struct Rng(pub i32);
impl Rng {
    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5); let s = self.0; let ur = |x: i32, n: u32| ((x as u32) >> n) as i32;
        let mut t = (s ^ ur(s, 15)).wrapping_mul(1 | s); t = t.wrapping_add((t ^ ur(t, 7)).wrapping_mul(61 | t)) ^ t; (t ^ ur(t, 14)) as u32 as f64 / 4294967296.0
    }
}
#[derive(Clone, Copy, PartialEq)]
enum Mood { Close, Kick, Away, Wait }
#[derive(Clone)]
pub struct Ai { pub skill: f64, wait: f64, mood: Mood, mood_t: f64, guard_t: f64, seen: f64, duck: bool }
impl Ai {
    pub fn new(skill: f64) -> Ai { Ai { skill, wait: 0.6, mood: Mood::Close, mood_t: 0.0, guard_t: 0.0, seen: 0.0, duck: false } }
    pub fn update(&mut self, dt: f64, world: &mut World, i: usize, r: &mut Rng) {
        let half = world.half; let (a, b) = world.f.split_at_mut(1); let (me, foe) = if i == 0 { (&mut a[0], &b[0]) } else { (&mut b[0], &a[0]) };
        let Some(eye) = me.brain.eye.filter(|_| me.standing()) else { let it = &mut me.brain.intent; it.guard = false; it.crouch = 0.0; it.mv = 0.0; return; };
        let (gap, k, foe_up) = (eye.gap, self.skill, foe.standing()); self.wait -= dt; self.mood_t -= dt; self.guard_t -= dt;
        // notice an incoming strike after a human-like delay
        let fb = &foe.brain; let incoming = gap < 1.35 && (fb.punch.iter().flatten().any(|p| p.phase != Phase::Back) || fb.kick.is_some_and(|k| k.phase != Phase::Back));
        self.seen = if incoming { self.seen + dt } else { 0.0 };
        if self.seen > 0.20 - 0.12 * k && self.guard_t < -0.2 { self.guard_t = if r.next() < 0.25 + 0.6 * k { 0.35 } else { -0.05 }; self.duck = r.next() < 0.2; }
        if self.mood_t <= 0.0 {
            let tired = me.breath < 0.35 || me.aware < 0.45; let x = r.next();
            self.mood = if !foe_up { Mood::Wait } else if tired && x < 0.6 { Mood::Away } else if x < 0.7 { Mood::Close } else if x < 0.85 { Mood::Kick } else { Mood::Away };
            self.mood_t = 0.6 + r.next() * 1.2;
        }
        let d = gap - match self.mood { Mood::Close => 0.88, Mood::Kick => 1.12, Mood::Away => 1.7, Mood::Wait => 1.6 };
        let mut mv = if d.abs() < 0.07 { 0.0 } else { (d * 6.0).clamp(-1.0, 1.0) };
        if half - me.body.q[0].abs() < 0.7 && mv < 0.0 { mv = 0.0; }
        let guard = self.guard_t > 0.0; let it = &mut me.brain.intent; it.mv = mv; it.guard = guard; it.crouch = if guard && self.duck { 0.8 } else { 0.0 };
        if self.wait > 0.0 || guard || !foe_up || me.breath < 0.12 { return; }
        let x = r.next(); let (br, bd) = (&mut me.brain, &me.body); use Aim::*; use Strike::{Cross, Jab, Knee};
        let hit = if gap < 0.6 { if x < 0.6 { br.strike(bd, Knee, Belly) } else { br.strike(bd, Cross, Belly) } }
            else if gap < 1.04 { if x < 0.4 { br.strike(bd, Jab, Head) } else if x < 0.72 { let aim = if r.next() < 0.7 { Head } else { Belly }; br.strike(bd, Cross, aim) } else if x < 0.86 { br.strike(bd, Jab, Belly) } else { br.strike(bd, Strike::Kick, Belly) } }
            else if gap < 1.3 { br.strike(bd, Strike::Kick, if x < 0.55 { Belly } else if x < 0.8 { Leg } else { Head }) } else { false };
        if hit { self.wait = if r.next() < 0.35 + 0.3 * k { 0.12 } else { 0.9 - 0.5 * k } + r.next() * 0.35; }
    }
}
