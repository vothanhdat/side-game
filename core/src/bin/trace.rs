// Prints the state of a scripted scene every 0.05 s, for comparison with core/trace.mjs:  trace <scene> <seconds> [seed]
use bone_sinew::{ai::*, brain::*, data::*, walk::*, world::*};
fn main() {
    let a: Vec<String> = std::env::args().collect(); let scene = a[1].as_str(); let secs: f64 = a[2].parse().unwrap(); let seed: i32 = a.get(3).map_or(1, |x| x.parse().unwrap());
    let g = Genome::trained(&std::fs::read_to_string("src/sim/trained.js").unwrap());
    if let Some(n) = std::fs::read_to_string("src/sim/net.js").ok().and_then(|t| Net::read(&t)) { if a.get(4).is_none_or(|x| x != "rules") { set_walker(Who::Net(std::rc::Rc::new(n))); } }
    let fight = scene == "fight"; let mut w = if fight { World::new([g, g], 2.0, true, 5.2) } else if scene == "strikes" { World::new([g, g], 0.9, false, 5.2) } else { World::new([g, g], 7.6, false, 40.0) };
    let (mut r, mut ai) = (Rng(seed), [Ai::new(0.5), Ai::new(0.5)]); let mut out = String::new(); let mut events = 0;
    for n in 0..(secs / DT).round() as usize {
        let t = n as f64 * DT;
        match scene {
            "limp" => { for f in &mut w.f { f.aware = 0.0; } }
            "walk" => { w.f[0].brain.intent.mv = if t > 0.3 { 1.0 } else { 0.0 }; w.f[1].brain.intent.mv = if t > 0.3 { -1.0 } else { 0.0 }; }
            "stopgo" => { for i in 0..2 { w.f[i].brain.intent.mv = [0.0, 1.0, -1.0, 0.0, -1.0, 1.0][(t / 0.9) as usize % 6]; } }
            "foot" => { w.f[0].brain.intent.lift = if t > 0.4 { Some(0) } else { None }; w.f[1].brain.intent.lift = if t > 0.4 { Some(1) } else { None }; }
            "down" => { if n >= 120 && n < 180 { for (i, f) in w.f.iter_mut().enumerate() { let j = if i == 0 { -250.0 } else { 250.0 }; for (b, y, q) in [(PELVIS, 0.07, 0.25), (CHEST, 0.2, 0.61), (HEAD, 0.16, 0.14)] { let p = f.body.point(b, [0.0, y]); f.body.apply_force_at(b, p[0], p[1], j * q / 0.05, 0.0); } } } }
            "strikes" => { if n % 900 == 600 { let k = [Strike::Jab, Strike::Cross, Strike::Kick, Strike::Knee][n / 900 % 4]; let f = &mut w.f[0]; f.brain.strike(&f.body, k, if n / 900 % 2 == 0 { Aim::Head } else { Aim::Belly }); } }
            _ => { if n % 20 == 0 { for i in 0..2 { ai[i].update(1.0 / 60.0, &mut w, i, &mut r); } } }
        }
        w.step(); events += w.events.len(); w.events.clear();
        if (n + 1) % 60 == 0 { for f in &w.f { for x in f.body.q.iter().chain(&f.body.act) { out += &format!("{x} "); } out += &format!("{} {} {} ", f.aware, f.breath, f.brain.mode as u8); } out += &format!("{events}\n"); }
    }
    print!("{out}");
}
