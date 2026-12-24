// Watch the balance of the game in numbers:  node tools/bouts.mjs [bouts] [skillA] [skillB]
import { World, DT } from '../src/sim/world.js';
import { AI } from '../src/ai.js';
const [n = 6, a = 0.5, b = 0.5] = process.argv.slice(2).map(Number), sum = {}, best = {}; let falls = 0, ups = 0, selfFalls = 0, time = 0; const ends = {}, wins = [0, 0];
for (let k = 0; k < n; k++) {
  const w = new World({ gap: 2 }), ai = [new AI(a), new AI(b)], was = [1, 1], hitT = [-9, -9]; const F = [0, 1].map(() => [0, 0]);
  while (!w.over && w.t < 60) { ai.forEach((x, i) => x.update(1 / 60, w, i)); for (let i = 0; i < 20; i++) w.step(); w.referee(1 / 60);
    for (const e of w.events.splice(0)) { if (e.type === 'break') sum.fractures = (sum.fractures || 0) + 1; if (e.type === 'smash') sum.crates = (sum.crates || 0) + 1; if (e.type !== 'hit' || e.on < 0) continue; const key = `${e.with}>${e.part}`; sum[key] = (sum[key] || 0) + 1; best[key] = Math.max(best[key] || 0, Math.round(e.force)); hitT[e.on] = w.t; }
    w.f.forEach((f, i) => { const s = f.brain.mode === 'stand'; if (was[i] && !s) { falls++; if (w.t - hitT[i] > 1) selfFalls++; } if (!was[i] && s) ups++; was[i] = s; }); }
  const how = w.over ? w.over.how : 'time'; ends[how] = (ends[how] || 0) + 1; if (w.over?.loser >= 0) wins[1 - w.over.loser]++; time += w.t;
  console.log(`bout ${k + 1}: ${how} at ${w.t.toFixed(0)}s`, w.f.map((f) => `aware ${f.aware.toFixed(2)} breath ${f.breath.toFixed(2)} bruise ${(f.bruise.reduce((x, y) => x + y) / 30).toFixed(2)} broken ${f.broken.reduce((x, y) => x + y)}`).join(' | '));
}
console.log({ ends, wins, 'mean length': +(time / n).toFixed(1), falls, ups, selfFalls }); console.log(Object.entries(sum).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} x${v}${best[k] ? ' max ' + best[k] + 'N' : ''}`).join('\n'));
