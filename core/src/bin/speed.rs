// How many simulated seconds per real second, on one core, averaged over 12 fights:  speed
use bone_sinew::{ai::*, data::*, world::*};
fn main() {
    let g = Genome::trained(&std::fs::read_to_string("src/sim/trained.js").unwrap()); let (mut sim, start) = (0.0, std::time::Instant::now());
    for seed in 0..12 {
        let (mut w, mut r, mut ai) = (World::new([g, g], 2.0, true, 5.2), Rng(seed), [Ai::new(0.5), Ai::new(0.5)]);
        while w.t < 12.0 { for i in 0..2 { ai[i].update(1.0 / 60.0, &mut w, i, &mut r); } w.run(20); }
        sim += w.t;
    }
    println!("{:.1}x real time", sim / start.elapsed().as_secs_f64());
}
