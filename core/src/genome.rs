// Every tunable number of the motor skills. Trained values are read from src/sim/trained.js.
use crate::data::{Genome, GENES, NG};

impl Genome {
    pub fn values(&self) -> &[f64; NG] { unsafe { &*(self as *const Genome as *const [f64; NG]) } }          // repr(C), all fields f64
    pub fn values_mut(&mut self) -> &mut [f64; NG] { unsafe { &mut *(self as *mut Genome as *mut [f64; NG]) } }
    pub fn defaults() -> Genome { let mut g: Genome = unsafe { std::mem::zeroed() }; for (i, x) in g.values_mut().iter_mut().enumerate() { *x = GENES[i].1; } g }
    pub fn index(name: &str) -> Option<usize> { GENES.iter().position(|g| g.0 == name) }
    pub fn set(&mut self, name: &str, x: f64) -> bool { match Genome::index(name) { Some(i) => { self.values_mut()[i] = x; true } None => false } }
    /// Overwrite with every `"name": number` pair found in a text.
    pub fn read(&mut self, text: &str) -> usize { pairs(text).iter().filter(|(n, x)| self.set(n, *x)).count() }
    pub fn trained(text: &str) -> Genome { let mut g = Genome::defaults(); g.read(text); g }
}
pub fn pairs(text: &str) -> Vec<(String, f64)> {
    let mut out = vec![]; let mut it = text.split('"'); it.next();
    while let (Some(name), Some(rest)) = (it.next(), it.next()) {
        let r = rest.trim_start_matches([' ', ':']); let end = r.find([',', '}', '\n']).unwrap_or(r.len());
        if let Ok(x) = r[..end].trim().parse() { out.push((name.to_string(), x)); }
    }
    out
}
