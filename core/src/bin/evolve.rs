// Evolution strategy (separable CMA-ES) over the skill genome, on all cores.
//   npm run train -- <balance|spar|punch|kick|rockUp|riseBack|riseFront> [generations] [population] [sigma]
//   npm run train -- exam <skill> [seeds]        only print the scores of the present genome
// WORKERS=4 limits the cores, so several skills can train side by side.
use bone_sinew::{ai::Rng, data::*, genome::pairs, trials::*};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
const FILE: &str = "src/sim/trained.js";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect(); let num = |i: usize, d: f64| args.get(i).map_or(d, |x| x.parse().unwrap_or(d));
    let g0 = Genome::trained(&std::fs::read_to_string(FILE).expect("run this from the project folder"));
    let workers = std::env::var("WORKERS").ok().and_then(|x| x.parse().ok()).unwrap_or_else(|| (std::thread::available_parallelism().map_or(4, |n| n.get())).saturating_sub(2).max(2));
    let eval = |skill: &str, jobs: &[(Genome, i32)]| -> Vec<f64> {
        let next = AtomicUsize::new(0); let mut out = vec![0.0; jobs.len()];
        std::thread::scope(|s| {
            let hs: Vec<_> = (0..workers.min(jobs.len())).map(|_| s.spawn(|| { let mut done = vec![]; loop { let i = next.fetch_add(1, Relaxed); if i >= jobs.len() { return done; } done.push((i, exam(skill, jobs[i].0, g0, jobs[i].1))); } })).collect();
            for h in hs { for (i, s) in h.join().unwrap() { out[i] = s; } }
        }); out
    };
    let skill = args.first().map_or("balance", |x| x.as_str());
    if skill == "exam" { let k = args[1].as_str(); let jobs: Vec<_> = (0..num(2, 4.0) as i32).map(|s| (g0, 9000 + s)).collect(); for (s, j) in eval(k, &jobs).iter().zip(&jobs) { println!("{k} {} {s:.6}", j.1); } return; }
    assert!(SKILLS.contains(&skill), "skills: {}", SKILLS.join(", "));
    let (gens, pop, sig) = (num(1, 40.0) as usize, num(2, 32.0) as usize, num(3, 0.18));
    let genes: Vec<usize> = (0..NG).filter(|&i| trains(skill, GENES[i].0)).collect(); let n = genes.len(); let nf = n as f64;
    let dec = |x: &[f64]| { let mut g = g0; for (&i, v) in genes.iter().zip(x) { let (_, _, lo, hi) = GENES[i]; g.values_mut()[i] = ((lo + v.clamp(0.0, 1.0) * (hi - lo)) * 1e4).round() / 1e4; } g };
    let robust = |xs: &[Vec<f64>], seed: i32| -> Vec<f64> { let jobs: Vec<_> = xs.iter().flat_map(|x| { let g = dec(x); [(g, seed), (g, seed + 1)] }).collect(); eval(skill, &jobs).chunks(2).map(|a| (a[0] + a[1]) / 2.0 * 0.7 + a[0].min(a[1]) * 0.3).collect() };
    let mut rng = Rng(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos() as i32);
    let mut gauss = || (-2.0 * (1.0 - rng.next()).ln()).sqrt() * (2.0 * std::f64::consts::PI * rng.next()).cos();
    let mut m: Vec<f64> = genes.iter().map(|&i| { let (_, _, lo, hi) = GENES[i]; (g0.values()[i] - lo) / (hi - lo) }).collect();
    let (mut sigma, mut c, mut ps, mut pc) = (sig, vec![1.0f64; n], vec![0.0; n], vec![0.0; n]);
    let mu = pop / 2; let mut w: Vec<f64> = (0..mu).map(|i| (mu as f64 + 0.5).ln() - (i as f64 + 1.0).ln()).collect(); let sw: f64 = w.iter().sum(); for x in &mut w { *x /= sw; }
    let me = 1.0 / w.iter().map(|x| x * x).sum::<f64>(); let cs = (me + 2.0) / (nf + me + 5.0); let (ds, cc) = (1.0 + cs, 4.0 / (nf + 4.0)); let c1 = 2.0 / ((nf + 1.3).powi(2) + me) * (nf + 2.0) / 3.0;
    let cm = (1.0 - c1).min(2.0 * (me - 2.0 + 1.0 / me) / ((nf + 2.0).powi(2) + me) * (nf + 2.0) / 3.0); let chi = nf.sqrt() * (1.0 - 1.0 / (4.0 * nf));
    let start = m.clone(); let mut hall = vec![start.clone()]; let t0 = std::time::Instant::now(); println!("{skill} {n} genes {workers} workers");
    let order = |s: &[f64]| { let mut o: Vec<usize> = (0..s.len()).collect(); o.sort_by(|&a, &b| s[b].total_cmp(&s[a])); o };
    for gen in 1..=gens {
        let x: Vec<Vec<f64>> = (0..pop).map(|_| (0..n).map(|i| m[i] + sigma * c[i].sqrt() * gauss()).collect()).collect();
        let clip: Vec<Vec<f64>> = x.iter().map(|x| x.iter().map(|v| v.clamp(0.0, 1.0)).collect()).collect(); let s = robust(&clip, gen as i32 * 1000);
        let pen: Vec<f64> = (0..pop).map(|k| s[k] - 2.0 * x[k].iter().zip(&clip[k]).map(|(a, b)| (a - b) * (a - b)).sum::<f64>()).collect(); let o = order(&pen); let old = m.clone();
        for i in 0..n {
            let y: f64 = (0..mu).map(|j| w[j] * (x[o[j]][i] - old[i]) / sigma).sum(); m[i] += sigma * y;
            ps[i] = (1.0 - cs) * ps[i] + (cs * (2.0 - cs) * me).sqrt() * y / c[i].sqrt(); pc[i] = (1.0 - cc) * pc[i] + (cc * (2.0 - cc) * me).sqrt() * y;
            c[i] = (1.0 - c1 - cm) * c[i] + c1 * pc[i] * pc[i] + cm * (0..mu).map(|j| w[j] * ((x[o[j]][i] - old[i]) / sigma).powi(2)).sum::<f64>();
        }
        let nps = ps.iter().map(|p| p * p).sum::<f64>().sqrt(); sigma = (sigma * ((cs / ds) * (nps / chi - 1.0)).exp()).min(0.4);
        hall.push(clip[o[0]].clone()); if gen % 5 == 0 || gen == 1 { println!("gen {gen} best {:.2} median {:.2} sigma {sigma:.3} {:.0}s", s[o[0]], s[o[pop / 2]], t0.elapsed().as_secs_f64()); }
    }
    // final exam on fresh seeds: recent champions, the mean, and what we started from
    let mut cand = vec![start, m.iter().map(|v| v.clamp(0.0, 1.0)).collect()]; cand.extend(hall.iter().rev().take(14).cloned()); let mut tot = vec![0.0; cand.len()];
    for k in 0..4 { for (t, v) in tot.iter_mut().zip(robust(&cand, 900_000 + k * 10)) { *t += v / 4.0; } }
    let best = order(&tot)[0]; println!("before {:.2} after {:.2}", tot[0], tot[best]);
    if best > 0 && std::env::var("DRY").is_err() { // re-read: other skills may have trained meanwhile
        let g = dec(&cand[best]); let mut all = pairs(&std::fs::read_to_string(FILE).unwrap());
        for &i in &genes { let (name, v) = (GENES[i].0, g.values()[i]); match all.iter_mut().find(|p| p.0 == name) { Some(p) => p.1 = v, None => all.push((name.into(), v)) } }
        let body: Vec<String> = all.iter().map(|(n, v)| format!(" \"{n}\": {v}")).collect();
        std::fs::write(FILE, format!("// Written by core/src/bin/evolve.rs - do not edit by hand.\nexport const TRAINED = {{\n{}\n}};\n", body.join(",\n"))).unwrap();
    }
}
