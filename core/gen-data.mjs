// Writes src/data.rs from the JavaScript body description, so that no number is copied by hand.
import { writeFileSync } from 'node:fs';
import { BONES, EXTRA, X, SLIDE, MUSCLES, FLESH, BONE_STRENGTH, B, HEEL, TOE, SOLE_R, FIST, baseName } from '../src/sim/anatomy.js';
import { JOINTS, NB, NQ, NM } from '../src/sim/body.js';
import { GENES } from '../src/sim/genome.js';
const f = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; }, v = (a) => `[${a.map(f).join(', ')}]`, idx = (x) => (x < 0 ? 'NONE' : String(x));
const PART = { head: 'Head', chest: 'Chest', belly: 'Belly', arm: 'Arm', fist: 'Fist', leg: 'Leg', foot: 'Foot' }, LIMB = { '': 'NONE', armL: 0, armR: 1, legL: 2, legR: 3 };
const chain = BONES.map((_, i) => { const c = []; for (let j = i; j >= 0; j = BONES[j].p) c.unshift(j); return c; });
let o = `// Written by gen-data.mjs from src/sim/anatomy.js and genome.js. Do not edit by hand.
#![allow(non_snake_case, non_upper_case_globals)]
pub const NONE: usize = usize::MAX;
pub const NB: usize = ${NB};
pub const NQ: usize = ${NQ};
pub const NM: usize = ${NM};
pub const NF: usize = ${FLESH.length};
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Part { ${Object.values(PART).join(', ')}, Prop }
pub struct Slide { pub turn: usize, pub blade: usize, pub w: f64, pub zm: f64 }
pub struct Bone { pub name: &'static str, pub p: usize, pub at: [f64; 2], pub com: [f64; 2], pub m: f64, pub I: f64, pub strength: f64, pub slide: Option<Slide>, pub chain: &'static [usize], pub idx: &'static [usize] }
pub struct Joint { pub i: usize, pub j: usize, pub lim: [f64; 2], pub k: f64, pub d: f64, pub hit: f64, pub unit: f64 }
pub struct Via { pub b: usize, pub p: usize, pub i: usize, pub j: usize, pub r: f64, pub best: f64 }
pub struct Muscle { pub name: &'static str, pub F: f64, pub lopt: f64, pub vmax: f64, pub grounded: bool, pub via: &'static [Via] }
pub struct Flesh { pub body: usize, pub a: [f64; 2], pub b: [f64; 2], pub r: f64, pub k: f64, pub part: Part, pub limb: usize }
pub static BONES: [Bone; NB] = [
`;
BONES.forEach((b, i) => { const sl = SLIDE[i], s = new Set([0, 1, ...chain[i].map((j) => j + 2)]); for (const j of chain[i]) if (SLIDE[j]) { s.add(SLIDE[j].turn); if (SLIDE[j].blade) s.add(SLIDE[j].blade); }
  o += `    Bone { name: "${b.name}", p: ${idx(b.p)}, at: ${v(b.at)}, com: ${v(b.com)}, m: ${f(b.m)}, I: ${f(b.I)}, strength: ${f(BONE_STRENGTH[baseName(b.name)])}, slide: ${sl ? `Some(Slide { turn: ${sl.turn}, blade: ${sl.blade ?? 'NONE'}, w: ${f(sl.w)}, zm: ${f(sl.zm)} })` : 'None'}, chain: &[${chain[i]}], idx: &[${[...s]}] },\n`; });
o += `];\npub static EXTRA: [(usize, f64); ${EXTRA.length}] = [${EXTRA.map((e) => `(${X[e.name]}, ${f(e.I)})`).join(', ')}];\n`;
for (const [n, i] of Object.entries(X)) o += `pub const ${n.replace(/([A-Z])/g, '_$1').toUpperCase()}: usize = ${i};\n`;
for (const [n, i] of Object.entries(B)) o += `pub const ${n.replace(/([LR])$/, '_$1').toUpperCase()}: usize = ${i};\n`;
o += `pub static JOINTS: [Joint; ${JOINTS.length}] = [\n${JOINTS.map((j) => `    Joint { i: ${j.i}, j: ${idx(j.j)}, lim: ${v(j.lim)}, k: ${f(j.k)}, d: ${f(j.d)}, hit: ${f(j.hit)}, unit: ${f(j.unit)} },`).join('\n')}\n];\n`;
o += `pub static MUSCLES: [Muscle; NM] = [\n${MUSCLES.map((m) => `    Muscle { name: "${m.name}", F: ${f(m.F)}, lopt: ${f(m.lopt)}, vmax: ${f(m.vmax)}, grounded: ${!!m.grounded}, via: &[${m.via.map((a) => `Via { b: ${a.b}, p: ${a.p}, i: ${a.i}, j: ${idx(a.j)}, r: ${f(a.r)}, best: ${f(a.best)} }`).join(', ')}] },`).join('\n')}\n];\n`;
o += `pub static FLESH: [Flesh; NF] = [\n${FLESH.map((c) => `    Flesh { body: ${c.body}, a: ${v(c.a)}, b: ${v(c.b)}, r: ${f(c.r)}, k: ${f(c.k)}, part: Part::${PART[c.part]}, limb: ${LIMB[c.limb]} },`).join('\n')}\n];\n`;
o += `pub const HEEL: [f64; 2] = ${v(HEEL)};\npub const TOE: [f64; 2] = ${v(TOE)};\npub const SOLE_R: f64 = ${f(SOLE_R)};\npub const FIST: [f64; 2] = ${v(FIST)};\n`;
const names = Object.keys(GENES);
o += `pub const NG: usize = ${names.length};\n#[derive(Clone, Copy)]\n#[repr(C)]\npub struct Genome { ${names.map((n) => `pub ${n}: f64`).join(', ')} }\n// name, default, min, max\npub static GENES: [(&str, f64, f64, f64); NG] = [\n${names.map((n) => `    ("${n}", ${GENES[n].map(f).join(', ')}),`).join('\n')}\n];\n`;
writeFileSync(new URL('./src/data.rs', import.meta.url), o);
