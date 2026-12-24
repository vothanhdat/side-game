// Runs the same scripted scenes in JavaScript and in Rust and reports when they part:  node core/trace.mjs <scene> <seconds> [seed] [net|rules]
import { execFileSync } from 'node:child_process';
import { World, DT } from '../src/sim/world.js'; import { AI } from '../src/ai.js'; import { genome } from '../src/sim/genome.js'; import { B } from '../src/sim/anatomy.js';
import { useNetwork } from '../src/sim/walk.js';
const [scene, secs, seed = '1', who = 'net'] = process.argv.slice(2); if (who === 'rules') useNetwork(false); const g = genome(); let s = Number(seed);
Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const w = new World(scene === 'fight' ? { genomes: [g, g], gap: 2 } : scene === 'strikes' ? { genomes: [g, g], gap: 0.9, props: false } : { genomes: [g, g], gap: 7.6, half: 40, props: false }), ai = [new AI(0.5), new AI(0.5)], js = []; let events = 0;
for (let n = 0; n < Math.round(secs / DT); n++) { const t = n * DT, [a, b] = w.f;
  if (scene === 'limp') { a.aware = b.aware = 0; } else if (scene === 'walk') { a.brain.intent.move = t > 0.3 ? 1 : 0; b.brain.intent.move = t > 0.3 ? -1 : 0; } else if (scene === 'stopgo') { a.brain.intent.move = b.brain.intent.move = [0, 1, -1, 0, -1, 1][Math.floor(t / 0.9) % 6]; } else if (scene === 'foot') { a.brain.intent.lift = t > 0.4 ? 'L' : null; b.brain.intent.lift = t > 0.4 ? 'R' : null; }
  else if (scene === 'down') { if (n >= 120 && n < 180) w.f.forEach((f, i) => { for (const [k, y, q] of [[B.pelvis, 0.07, 0.25], [B.chest, 0.2, 0.61], [B.head, 0.16, 0.14]]) { const p = f.body.point(k, [0, y]); f.body.applyForceAt(k, p[0], p[1], (i ? 250 : -250) * q / 0.05, 0); } }); }
  else if (scene === 'strikes') { if (n % 900 === 600) a.brain.strike(['jab', 'cross', 'kick', 'knee'][Math.floor(n / 900) % 4], Math.floor(n / 900) % 2 ? 'belly' : 'head'); }
  else if (n % 20 === 0) ai.forEach((x, i) => x.update(1 / 60, w, i));
  w.step(); events += w.events.length; w.events.length = 0;
  if ((n + 1) % 60 === 0) { const row = []; for (const f of w.f) row.push(...f.body.q, ...f.body.act, f.aware, f.breath, ['stand', 'down', 'rise', 'out'].indexOf(f.brain.mode)); js.push([...row, events]); } }
const rs = execFileSync(new URL('./target/release/trace', import.meta.url).pathname, [scene, secs, seed, who], { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n').map((l) => l.trim().split(' ').map(Number));
const at = {}, show = []; js.forEach((row, i) => { let d = 0, k = 0; row.forEach((x, j) => { const e = Math.abs(x - rs[i][j]); if (!(e <= d)) { d = e; k = j; } }); const t = ((i + 1) * 0.05).toFixed(2); for (const lim of [1e-9, 1e-6, 1e-3, 1e-1]) if (d > lim && !at[lim]) at[lim] = `${t}s(#${k})`; if (i === 0 || i === 1 || i === 9) show.push(`${t}s ${d.toExponential(1)}`); });
console.log(scene.padEnd(8), seed, 'difference:', show.join(', '), '| first above', Object.entries(at).map(([l, t]) => `${l}: ${t}`).join('  ') || 'nothing', `| hits ${js.at(-1).at(-1)} / ${rs.at(-1).at(-1)}`);
