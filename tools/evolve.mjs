// Evolution strategy (separable CMA-ES) over the skill genome, on all cores.
//   node tools/evolve.mjs <balance|spar|punch|kick|rockUp|riseBack|riseFront> [generations] [population] [sigma]
// WORKERS=4 limits the cores, so several skills can train side by side.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GENES, NAMES, genome } from '../src/sim/genome.js';
import { TRIALS, GROUPS } from './trials.mjs';

const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

if (!isMainThread) {
  parentPort.on('message', ({ id, skill, over, seed }) => { let s; try { s = TRIALS[skill](genome(over), rng(seed)); } catch { s = -50; } parentPort.postMessage({ id, s }); });
} else {
  const [skill = 'balance', gens = 40, pop = 32, sig = 0.18] = process.argv.slice(2).map((x, i) => (i ? Number(x) : x));
  const names = NAMES.filter((n) => GROUPS[skill].test(n)), N = names.length, g0 = genome();
  const enc = (n, v) => (v - GENES[n][1]) / (GENES[n][2] - GENES[n][1]), dec = (x) => Object.fromEntries(names.map((n, i) => [n, +(GENES[n][1] + Math.max(0, Math.min(1, x[i])) * (GENES[n][2] - GENES[n][1])).toFixed(4)]));
  const workers = Array.from({ length: Number(process.env.WORKERS) || Math.max(2, availableParallelism() - 2) }, () => new Worker(fileURLToPath(import.meta.url)));
  const evalAll = (jobs) => new Promise((done) => { const out = Array(jobs.length); let next = 0, left = jobs.length; for (const w of workers) { const feed = () => { if (next < jobs.length) { const id = next++; w.postMessage({ id, ...jobs[id] }); } }; w.removeAllListeners('message'); w.on('message', ({ id, s }) => { out[id] = s; if (--left === 0) done(out); else feed(); }); feed(); } });
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const REP = 2, robust = async (xs, seed) => { const jobs = xs.flatMap((x) => Array.from({ length: REP }, (_, k) => ({ skill, over: dec(x), seed: seed + k }))); const s = await evalAll(jobs); return xs.map((_, i) => { const a = s.slice(i * REP, i * REP + REP); return a.reduce((p, q) => p + q, 0) / REP * 0.7 + Math.min(...a) * 0.3; }); };
  let m = names.map((n) => enc(n, g0[n])), sigma = sig, C = names.map(() => 1), ps = names.map(() => 0), pc = names.map(() => 0);
  const mu = pop >> 1, w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sw = w.reduce((a, b) => a + b); w.forEach((_, i) => (w[i] /= sw));
  const me = 1 / w.reduce((a, b) => a + b * b, 0), cs = (me + 2) / (N + me + 5), ds = 1 + cs, cc = 4 / (N + 4), c1 = 2 / ((N + 1.3) ** 2 + me) * (N + 2) / 3, cm = Math.min(1 - c1, 2 * (me - 2 + 1 / me) / ((N + 2) ** 2 + me) * (N + 2) / 3), chi = Math.sqrt(N) * (1 - 1 / (4 * N));
  const start = [...m], hall = [start]; const t0 = Date.now(); console.log(skill, N, 'genes', workers.length, 'workers');
  for (let G = 1; G <= gens; G++) {
    const Z = Array.from({ length: pop }, () => names.map(gauss)), X = Z.map((z) => z.map((v, i) => m[i] + sigma * Math.sqrt(C[i]) * v)), clip = X.map((x) => x.map((v) => Math.max(0, Math.min(1, v))));
    const s = await robust(clip, G * 1000), pen = s.map((v, k) => v - 2 * X[k].reduce((a, x, i) => a + (x - clip[k][i]) ** 2, 0)), o = pen.map((_, i) => i).sort((a, b) => pen[b] - pen[a]);
    const y = names.map((_, i) => o.slice(0, mu).reduce((a, k, j) => a + w[j] * (X[k][i] - m[i]) / sigma, 0));
    m = m.map((v, i) => v + sigma * y[i]);
    ps = ps.map((p, i) => (1 - cs) * p + Math.sqrt(cs * (2 - cs) * me) * y[i] / Math.sqrt(C[i])); const nps = Math.hypot(...ps);
    pc = pc.map((p, i) => (1 - cc) * p + Math.sqrt(cc * (2 - cc) * me) * y[i]);
    C = C.map((c, i) => (1 - c1 - cm) * c + c1 * pc[i] ** 2 + cm * o.slice(0, mu).reduce((a, k, j) => a + w[j] * ((X[k][i] - m[i] + sigma * y[i]) / sigma) ** 2, 0));
    sigma = Math.min(0.4, sigma * Math.exp((cs / ds) * (nps / chi - 1)));
    hall.push(clip[o[0]]); if (G % 5 === 0 || G === 1) console.log(`gen ${G} best ${s[o[0]].toFixed(2)} median ${s[o[pop >> 1]].toFixed(2)} sigma ${sigma.toFixed(3)} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  // final exam on fresh seeds: recent champions, the mean, and what we started from
  const cand = [start, m.map((v) => Math.max(0, Math.min(1, v))), ...hall.slice(-14)]; let tot = cand.map(() => 0);
  for (let k = 0; k < 4; k++) (await robust(cand, 9e5 + k * 10)).forEach((v, i) => (tot[i] += v / 4));
  const best = tot.indexOf(Math.max(...tot)); console.log('before', tot[0].toFixed(2), 'after', tot[best].toFixed(2));
  if (best > 0) { const file = new URL('../src/sim/trained.js', import.meta.url), TRAINED = JSON.parse(readFileSync(file, 'utf8').match(/\{[^]*\}/)[0]);   // re-read: other skills may have trained meanwhile
    const all = { ...TRAINED, ...dec(cand[best]) }; writeFileSync(file, '// Written by tools/evolve.mjs - do not edit by hand.\nexport const TRAINED = ' + JSON.stringify(all, null, 1) + ';\n'); }
  workers.forEach((x) => x.terminate());
}
