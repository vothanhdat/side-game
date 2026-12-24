// Trains the footwork network (src/sim/net.js).
//   footwork check [seeds]            scores of the rules, the teacher and the network on the same exams
//   footwork practise [minutes]      improve by trial and error, movement only; saves whenever a check on unseen orders is better
//   footwork clone [rounds]           learn to copy the teacher: watch it, then act and be corrected
use bone_sinew::{ai::*, data::*, trials::*, walk::*};
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
const FILE: &str = "src/sim/net.js";
#[derive(Clone)]
enum W { Rules, Teacher, Net(Net) }
impl W { fn who(&self) -> Who { match self { W::Rules => Who::Rules, W::Teacher => Who::Teacher, W::Net(n) => Who::Net(Rc::new(n.clone())) } } }
fn workers() -> usize { std::env::var("WORKERS").ok().and_then(|x| x.parse().ok()).unwrap_or_else(|| std::thread::available_parallelism().map_or(4, |n| n.get()).saturating_sub(2).max(2)) }
fn par<T: Send>(n: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let next = AtomicUsize::new(0); let mut all: Vec<(usize, T)> = std::thread::scope(|s| { let hs: Vec<_> = (0..workers().min(n)).map(|_| s.spawn(|| { let mut o = vec![]; loop { let i = next.fetch_add(1, Relaxed); if i >= n { return o; } o.push((i, f(i))); } })).collect(); hs.into_iter().flat_map(|h| h.join().unwrap()).collect() });
    all.sort_by_key(|x| x.0); all.into_iter().map(|x| x.1).collect()
}
fn check(name: &str, w: &W, g: Genome, n: usize) {
    let run = |hard: f64| par(n, |i| { set_walker(w.who()); moves(g, 700_000 + i as i32, hard) });
    for (what, hard) in [("no shoves", 0.0), ("shoves", 1.0)] {
        let v = run(hard); let sum = |f: fn(&Moves) -> f64| v.iter().map(f).sum::<f64>(); let min = sum(|m| m.time) / 60.0; let k = n as f64; let m = sum(|m| m.score) / k; let se = (v.iter().map(|x| (x.score - m).powi(2)).sum::<f64>()).sqrt() / k;
        println!("{name:8} {what:9} score {m:6.2} ±{se:.2} | per minute: falls {:.2} ±{:.2}, emergency steps {:.1} | dragged feet {:.0}% | speed forward {:.2}, back {:.2}, standing {:.3} m/s | effort {:.2}", sum(|m| m.falls) / min, sum(|m| m.falls).sqrt() / min, sum(|m| m.saves) / min, 100.0 * sum(|m| m.drags) / sum(|m| m.steps).max(1.0),
            sum(|m| m.fwd[0]) / sum(|m| m.fwd[1]), sum(|m| m.bwd[0]) / sum(|m| m.bwd[1]), sum(|m| m.still[0]) / sum(|m| m.still[1]), sum(|m| m.effort) / sum(|m| m.time));
    }
}
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect(); let num = |i: usize, d: usize| args.get(i).map_or(d, |x| x.parse().unwrap_or(d)); let g = Genome::trained(&std::fs::read_to_string("src/sim/trained.js").expect("run this from the project folder"));
    let load = || std::fs::read_to_string(FILE).ok().and_then(|t| Net::read(&t));
    match args.first().map_or("check", |x| x.as_str()) {
        "check" => { let n = num(1, 240); check("rules", &W::Rules, g, n); check("teacher", &W::Teacher, g, n); if let Some(net) = load() { check("network", &W::Net(net), g, n); } }
        "clone" => {
            let mut r = Rng(1); let mut net = Net::random(&mut r); let mut data: Vec<Sample> = vec![]; let (mut m1, mut m2, mut k) = (vec![0.0; NW], vec![0.0; NW], 0); let t0 = std::time::Instant::now(); let rounds = num(1, 6);
            for round in 0..rounds {
                let w = if round == 0 { W::Teacher } else { W::Net(net.clone()) };
                for v in par(24, |i| { set_walker(w.who()); record(true); for k in 0..8 { moves(g, (round * 1000 + i * 8 + k) as i32 + 1, [0.0, 1.0, 1.5, 1.0][k % 4]); } let mut r = Rng(i as i32); record(false).into_iter().filter(|s| s.y[0].max(s.y[1]) > 0.0 || s.m[0] == 0.0 || r.next() < 0.15).collect::<Vec<_>>() }) { data.extend(v); }
                let steps = 8 * data.len().min(600_000) / 256; let mut err = 0.0; let last = round + 1 == rounds;
                for step in 0..steps {
                    let batch: Vec<usize> = (0..256).map(|_| (r.next() * data.len() as f64) as usize).collect(); let mut gr = vec![0.0; NW]; for &i in &batch { err += net.learn(&data[i], &mut gr); }
                    k += 1; let lr = 2e-3 * if last { 1.0 - step as f64 / steps as f64 } else { 1.0 };
                    for i in 0..NW { let q = gr[i] / 256.0; m1[i] = 0.9 * m1[i] + 0.1 * q; m2[i] = 0.999 * m2[i] + 0.001 * q * q; let (a, b) = (m1[i] / (1.0 - 0.9f64.powi(k)), m2[i] / (1.0 - 0.999f64.powi(k))); net.w[i] -= lr * a / (b.sqrt() + 1e-8); }
                }
                println!("round {round}: {} samples, error {:.4}, {:.0}s", data.len(), err / steps as f64 / 256.0, t0.elapsed().as_secs_f64()); check("network", &W::Net(net.clone()), g, 120);
            }
            std::fs::write(FILE, net.text()).unwrap();
        }
        "practise" => { // evolution strategy: try the network with small random changes, in mirrored pairs, and move towards what scored better
            let mut net = load().expect("run `footwork clone` first"); let (sigma, lr, pairs, reps) = (0.03, num(2, 10) as f64 / 1000.0, 60, 4); let level = |k: usize| [0.0, 1.0, 1.6, 1.0][k % 4];
            let mut r = Rng(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos() as i32); let (mut m1, mut m2) = (vec![0.0; NW], vec![0.0; NW]); let t0 = std::time::Instant::now(); let end = 60.0 * num(1, 10) as f64;
            let score = |n: &Net, from: i32, k: usize| { set_walker(Who::Net(Rc::new(n.clone()))); (0..k).map(|k| moves(g, from + k as i32, level(k)).score).sum::<f64>() / k as f64 };
            let exam = |n: &Net| { let v = par(300, |i| { set_walker(Who::Net(Rc::new(n.clone()))); moves(g, 500_000 + i as i32, level(i)) }); let sum = |f: fn(&Moves) -> f64| v.iter().map(f).sum::<f64>(); (sum(|m| m.score) / 300.0, sum(|m| m.falls), sum(|m| m.saves), sum(|m| m.fwd[0]) / sum(|m| m.fwd[1]), sum(|m| m.bwd[0]) / sum(|m| m.bwd[1])) };
            let mut best = exam(&net); println!("start {best:.2?}"); let mut gen = 0;
            while t0.elapsed().as_secs_f64() < end {
                gen += 1; let eps: Vec<Vec<f64>> = (0..pairs).map(|_| (0..NW).map(|_| (-2.0 * (1.0 - r.next()).ln()).sqrt() * (2.0 * std::f64::consts::PI * r.next()).cos()).collect()).collect(); let seed = (r.next() * 4e8) as i32 + 1_000_000;
                let s = par(pairs * 2, |k| { let e = &eps[k / 2]; let d = if k % 2 == 0 { sigma } else { -sigma }; score(&Net { w: net.w.iter().zip(e).map(|(w, e)| w + d * e).collect() }, seed + (k / 2 * reps) as i32, reps) });
                let mut o: Vec<usize> = (0..s.len()).collect(); o.sort_by(|&a, &b| s[a].total_cmp(&s[b])); let mut rank = vec![0.0; s.len()]; for (p, &k) in o.iter().enumerate() { rank[k] = p as f64 / (s.len() - 1) as f64 - 0.5; }
                for i in 0..NW {
                    let q: f64 = (0..pairs).map(|k| (rank[2 * k] - rank[2 * k + 1]) * eps[k][i]).sum::<f64>() / pairs as f64;
                    m1[i] = 0.9 * m1[i] + 0.1 * q; m2[i] = 0.99 * m2[i] + 0.01 * q * q; net.w[i] += lr * (m1[i] / (1.0 - 0.9f64.powi(gen))) / ((m2[i] / (1.0 - 0.99f64.powi(gen))).sqrt() + 1e-8);
                }
                if gen % 8 == 0 { let e = exam(&net); println!("{:.0}s generation {gen} average {:.2} | unseen: score, falls, emergency steps, speed forward and back {e:.2?}{}", t0.elapsed().as_secs_f64(), s.iter().sum::<f64>() / s.len() as f64, if e.0 > best.0 { " saved" } else { "" }); if e.0 > best.0 { best = e; std::fs::write(FILE, net.text()).unwrap(); } }
            }
        }
        x => panic!("no such command: {x}"),
    }
}
