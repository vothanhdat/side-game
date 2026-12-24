// Looks through the recordings for things real bodies cannot do: joints coming apart, parts under the floor or inside
// each other, sudden jumps in speed. Run: node body3d/nexus/inspect.mjs
import { readdir } from 'node:fs/promises';
import { BONES, mayOverlap } from '../body.js';
import * as K from '../kinematics.js';

const mat = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
for (const file of (await readdir(new URL('clips/', import.meta.url))).filter((f) => f.endsWith('.js') && f !== 'index.js')) {
  const clip = (await import('./clips/' + file)).default;
  let apart = 0, under = 0, inside = 0, pair = '', near = 9, jump = 0, when = '', last = null;
  clip.bones.forEach((f, n) => {
    const bones = BONES.map((_, i) => ({ p: f.slice(i * 7, i * 7 + 3), R: mat(f.slice(i * 7 + 3, i * 7 + 7)) })), list = K.shapes({ bones });
    BONES.forEach((b, i) => { if (b.p >= 0) apart = Math.max(apart, Math.hypot(...K.sub(bones[i].p, K.add(bones[b.p].p, K.turn(bones[b.p].R, b.at))))); });
    under = Math.max(under, -K.lowest(list));
    list.forEach((s, i) => { for (const t of list.slice(i + 1)) if (!mayOverlap(s.bone, t.bone)) { const g = -K.gapBetween(s, t); if (g > inside) { inside = g; pair = `${BONES[s.bone].name}/${BONES[t.bone].name}`; } } });
    if (clip.ball) for (const s of list) near = Math.min(near, K.gapBetween(s, { a: clip.ball[n], b: K.add(clip.ball[n], [0, 0, 1e-6]), r: 0.12 }));
    if (last) bones.forEach((b, i) => { const v = Math.hypot(...K.sub(b.p, last[i].p)) * clip.fps; if (v > jump) { jump = v; when = `${BONES[i].name} at ${(n / clip.fps).toFixed(2)} s`; } });
    last = bones;
  });
  const mm = (x) => (x * 1000).toFixed(1).padStart(5) + ' mm';
  console.log(file.padEnd(15), 'joints apart', mm(apart), '| under floor', mm(under), '| overlap', mm(inside), pair.padEnd(18), `| fastest ${jump.toFixed(1)} m/s, ${when}`, clip.ball ? `| ball gap ${mm(near)}` : '');
}
