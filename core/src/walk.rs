// Footwork network: a small neural network that decides which foot to lift, when, where to put it down,
// how high and how fast, and where the body weight should go meanwhile. The nerves do the rest.
use crate::ai::Rng;
use std::cell::RefCell;
use std::rc::Rc;

pub const IN: usize = 27;
pub const HID: usize = 32;
pub const OUT: usize = 7; // plan left, plan right, ready to lift, weight target, landing place, swing time, height
pub const NW: usize = (IN + 1) * HID + (HID + 1) * HID + (HID + 1) * OUT;
// real value = MID + SCALE * output
pub const MID: [f64; OUT] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.35, 0.10];
pub const SCALE: [f64; OUT] = [1.0, 1.0, 1.0, 0.3, 0.7, 0.2, 0.05];

#[derive(Clone)]
pub struct Net { pub w: Vec<f64> }
fn layer(w: &[f64], x: &[f64], y: &mut [f64]) { let n = x.len() + 1; for (i, y) in y.iter_mut().enumerate() { let r = &w[i * n..(i + 1) * n]; *y = r[n - 1] + crate::body::dot(&r[..n - 1], x); } }
const W1: usize = (IN + 1) * HID;
const W2: usize = W1 + (HID + 1) * HID;
impl Net {
    pub fn random(r: &mut Rng) -> Net {
        let mut w = vec![0.0; NW]; let k = |n: usize| (3.0 / n as f64).sqrt();
        for (i, x) in w.iter_mut().enumerate() { let s = if i < W1 { k(IN) } else if i < W2 { k(HID) } else { 0.1 * k(HID) }; *x = s * (2.0 * r.next() - 1.0); } Net { w }
    }
    pub fn run(&self, x: &[f64; IN]) -> [f64; OUT] {
        let (mut a, mut b, mut o) = ([0.0; HID], [0.0; HID], [0.0; OUT]);
        layer(&self.w[..W1], x, &mut a); a = a.map(f64::tanh); layer(&self.w[W1..W2], &a, &mut b); b = b.map(f64::tanh); layer(&self.w[W2..], &b, &mut o); o
    }
    /// Adds the gradient of the weighted squared error to g; returns the error.
    pub fn learn(&self, s: &Sample, g: &mut [f64]) -> f64 {
        let (mut a, mut b, mut o) = ([0.0; HID], [0.0; HID], [0.0; OUT]);
        layer(&self.w[..W1], &s.x, &mut a); a = a.map(f64::tanh); layer(&self.w[W1..W2], &a, &mut b); b = b.map(f64::tanh); layer(&self.w[W2..], &b, &mut o);
        let mut e = 0.0; let mut d = [0.0; OUT]; for i in 0..OUT { let q = o[i] - s.y[i]; d[i] = s.m[i] * q; e += s.m[i] * q * q; }
        let mut db = [0.0; HID]; let mut da = [0.0; HID];
        for i in 0..OUT { if d[i] == 0.0 { continue; } let at = W2 + i * (HID + 1); for j in 0..HID { g[at + j] += d[i] * b[j]; db[j] += d[i] * self.w[at + j]; } g[at + HID] += d[i]; }
        for i in 0..HID { let q = db[i] * (1.0 - b[i] * b[i]); let at = W1 + i * (HID + 1); for j in 0..HID { g[at + j] += q * a[j]; da[j] += q * self.w[at + j]; } g[at + HID] += q; }
        for i in 0..HID { let q = da[i] * (1.0 - a[i] * a[i]); let at = i * (IN + 1); for j in 0..IN { g[at + j] += q * s.x[j]; } g[at + IN] += q; }
        e
    }
    pub fn read(text: &str) -> Option<Net> { let (a, b) = (text.find('[')?, text.rfind(']')?); let w: Vec<f64> = text[a + 1..b].split(',').filter_map(|x| x.trim().parse().ok()).collect(); (w.len() == NW).then_some(Net { w }) }
    pub fn text(&self) -> String {
        let mut s = String::from("// Footwork network, written by core/src/bin/footwork.rs - do not edit by hand.\nexport const NET = [\n");
        for r in self.w.chunks(16) { s += &r.iter().map(|x| format!("{}", (x * 1e5).round() / 1e5)).collect::<Vec<_>>().join(","); s += ",\n"; } s + "];\n"
    }
}
/// What the network saw, what the teacher would have done, and which answers matter in this situation.
#[derive(Clone)]
pub struct Sample { pub x: [f64; IN], pub y: [f64; OUT], pub m: [f64; OUT] }

#[derive(Clone)]
pub enum Who { Rules, Teacher, Net(Rc<Net>) } // Rules: the original code. Teacher: the same rules without memory, in the network's terms.
thread_local! {
    static WHO: RefCell<Who> = const { RefCell::new(Who::Rules) };
    static LOG: RefCell<Option<Vec<Sample>>> = const { RefCell::new(None) };
}
/// Who decides the footwork of every fighter created from now on, in this thread.
pub fn set_walker(w: Who) { WHO.set(w); }
pub fn walker() -> Who { WHO.with_borrow(|w| w.clone()) }
pub fn record(on: bool) -> Vec<Sample> { LOG.replace(if on { Some(vec![]) } else { None }).unwrap_or_default() }
pub fn recording() -> bool { LOG.with_borrow(|l| l.is_some()) }
pub fn note(s: Sample) { LOG.with_borrow_mut(|l| if let Some(l) = l { l.push(s); }); }
