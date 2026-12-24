import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BONES, JOINTS, MASS, bone, boneMass, joint, mayOverlap } from '../body3d/body.js';
import { POSTURES, angles } from '../body3d/postures.js';
import { toXml } from '../body3d/export.mjs';
import * as K from '../body3d/kinematics.js';

const zero = JOINTS.map(() => 0);
const only = (name, deg) => { const q = zero.slice(); q[joint[name]] = deg * K.RAD; return q; };
const tip = (q, name) => { const l = K.shapes(K.place(q)).filter((s) => s.bone === bone[name]); return l[0].b; };
const posed = (p) => {
  const q = angles(p).map((d) => d * K.RAD), low = K.lowest(K.shapes(K.place(q, p)));
  const placed = K.place(q, { ...p, at: [0, 0, -low] });
  return { placed, list: K.shapes(placed) };
};

test('20 bones, 38 joint directions, human size and weight', () => {
  assert.equal(BONES.length, 20); assert.equal(JOINTS.length, 38);
  const l = K.shapes(K.place(zero)), top = Math.max(...l.map((s) => Math.max(s.a[2], s.b[2]) + s.r));
  assert.ok(Math.abs(top - K.lowest(l) - 1.80) < 0.02);
  assert.ok(MASS > 70 && MASS < 76, `${MASS} kg`);
  // share of body weight, against the usual textbook values
  const share = (...n) => n.reduce((a, x) => a + boneMass(BONES[bone[x]]), 0) / MASS;
  for (const [got, want] of [[share('head'), 0.081], [share('pelvis', 'waist', 'chest', 'bladeL', 'bladeR'), 0.497], [share('upperArmL'), 0.028], [share('forearmL'), 0.016], [share('handL'), 0.006], [share('thighL'), 0.10], [share('shinL'), 0.0465], [share('footL', 'toesL'), 0.0145]]) assert.ok(Math.abs(got - want) < 0.008, `${got} vs ${want}`);
});

test('left and right mirror each other', () => {
  for (const p of [{ both: { hipBend: 40, hipSide: 30, hipTurn: 20, knee: 50, ankleBend: 10, ankleRoll: 12, toes: 20, bladeForward: 20, bladeUp: 15, shoulderBend: 60, shoulderSide: 35, shoulderTurn: -25, elbow: 70, wristBend: -40, wristSide: 12 } }]) {
    const l = K.shapes(K.place(angles(p).map((d) => d * K.RAD)));
    for (const [i, b] of BONES.entries()) if (b.name.endsWith('L')) {
      const L = l.filter((s) => s.bone === i), R = l.filter((s) => s.bone === bone[b.name.slice(0, -1) + 'R']);
      L.forEach((s, k) => { for (const e of ['a', 'b']) { const m = [R[k][e][0], -R[k][e][1], R[k][e][2]]; assert.ok(Math.hypot(...K.sub(s[e], m)) < 1e-9, b.name); } });
    }
  }
});

test('every direction turns the way its label says', () => {
  const moved = (j, deg, b, axis) => K.sub(tip(only(j, deg), b), tip(zero, b))[axis];
  assert.ok(moved('hipBendL', 40, 'shinL', 0) > 0.1);          // thigh forward
  assert.ok(moved('hipSideL', 30, 'shinL', 1) > 0.1); assert.ok(moved('hipSideR', 30, 'shinR', 1) < -0.1);   // out
  assert.ok(moved('hipTurnL', 40, 'footL', 1) > 0.03);         // toes out
  assert.ok(moved('kneeL', 60, 'shinL', 0) < -0.1);            // heel back
  assert.ok(moved('ankleBendL', 20, 'footL', 2) > 0.02); assert.ok(moved('toesL', 40, 'toesL', 2) > 0.01);   // up
  assert.ok(moved('shoulderBendL', 60, 'forearmL', 0) > 0.2); assert.ok(moved('shoulderSideL', 60, 'forearmL', 1) > 0.2);
  assert.ok(moved('elbowL', 60, 'forearmL', 0) > 0.1);
  assert.ok(moved('wristBendL', 50, 'handL', 1) < -0.02); assert.ok(moved('wristBendR', 50, 'handR', 1) > 0.02);   // palm side
  assert.ok(moved('wristSideL', 20, 'handL', 0) > 0.01);       // thumb side
  assert.ok(moved('waistBend', 30, 'head', 0) > 0.1); assert.ok(moved('backBend', 25, 'head', 0) > 0.1); assert.ok(moved('waistSide', 18, 'head', 1) < -0.1); assert.ok(moved('backSide', 20, 'head', 1) < -0.1); assert.ok(moved('neckSide', 30, 'head', 1) < -0.02);
  for (const [s, out] of [['L', 1], ['R', -1]]) { assert.ok(moved('bladeForward' + s, 25, 'upperArm' + s, 0) > 0.05); assert.ok(moved('bladeUp' + s, 25, 'upperArm' + s, 2) > 0.05); assert.ok(moved('shoulderSide' + s, 25, 'upperArm' + s, 1) * out > 0.05); }
  assert.ok(moved('neckBend', 30, 'head', 0) > 0.02);
  const sole = K.turn(K.place(only('ankleRollL', 20)).bones[bone.footL].R, [0, 0, -1]); assert.ok(sole[1] < -0.1);  // sole faces in
  const chest = K.turn(K.place(only('backTurn', 30)).bones[bone.chest].R, [1, 0, 0]); assert.ok(chest[1] > 0.1);   // faces left
});

for (const [name, p] of Object.entries(POSTURES)) test(`posture: ${name}`, () => {
  angles(p).forEach((d, i) => assert.ok(d >= JOINTS[i].lim[0] && d <= JOINTS[i].lim[1], `${JOINTS[i].name} ${d}`));
  const { list } = posed(p), on = K.touching(list, 0.012), names = new Set(on.map((t) => BONES[t.bone].name));
  for (const t of p.touch) assert.ok(names.has(t), `${t} does not touch the floor`);
  assert.ok(K.inside(K.centreOfMass(list), K.outline(on)) > 0.015, 'weight is not over the support');
  for (const [i, s] of list.entries()) for (const t of list.slice(i + 1)) if (!mayOverlap(s.bone, t.bone)) assert.ok(K.gapBetween(s, t) > 0, `${BONES[s.bone].name} is inside ${BONES[t.bone].name}`);
});

// How much of its strength each joint needs just to hold a posture still. The weight goes where it costs the least
// effort in total, the floor can only push up, and everything must balance.
function hold(p) {
  const { placed, list } = posed(p), g = 9.81, c = K.centreOfMass(list), W = MASS * g;
  const on = list.flatMap((s) => [s.a, s.b].filter((e) => e[2] - s.r < 0.012).map((e) => ({ bone: s.bone, at: e })));
  const under = (i, top) => { for (; i >= 0; i = BONES[i].p) if (i === top) return true; return false; };
  // torque a joint must give against a downward (or upward) force at a point
  const against = (j, at, force) => -K.dot(K.cross(K.sub(at, placed.bones[j.b].p), [0, 0, force]), placed.axes[j.i]);
  const own = JOINTS.map((j) => list.reduce((a, s) => a + (under(s.bone, j.b) ? against(j, [0, 1, 2].map((k) => (s.a[k] + s.b[k]) / 2), -s.m * g) : 0), 0));
  // rows: effort of each joint, then balance (weight, forward, sideways) with a heavy penalty. f = share of body weight per point
  const rows = JOINTS.map((j) => { const T = (j.torque[0] + j.torque[1]) / 2; return { c: own[j.i] / T, k: on.map((t) => (under(t.bone, j.b) ? against(j, t.at, W) / T : 0)) }; });
  for (const [k, w] of [[-1, 300], [0, 3000], [1, 3000]]) rows.push({ c: k < 0 ? -w : 0, k: on.map((t) => w * (k < 0 ? 1 : t.at[k] - c[k])) });
  const f = on.map(() => 1 / on.length), left = rows.map((r) => r.c + r.k.reduce((a, x, i) => a + x * f[i], 0));
  for (let it = 0; it < 20000; it++) for (let i = 0; i < f.length; i++) {
    let a = 0, b = 0; rows.forEach((r, n) => { a += r.k[i] * r.k[i]; b += r.k[i] * left[n]; });
    const d = Math.max(-f[i], -b / a); f[i] += d; rows.forEach((r, n) => { left[n] += r.k[i] * d; });
  }
  assert.ok(Math.abs(f.reduce((a, b) => a + b, 0) - 1) < 0.02, 'weight is not carried');
  for (const k of [0, 1]) assert.ok(Math.abs(on.reduce((a, t, i) => a + f[i] * (t.at[k] - c[k]), 0)) < 0.002, 'weight is not balanced');
  return JOINTS.map((j) => {
    const need = own[j.i] + on.reduce((a, t, i) => a + (under(t.bone, j.b) ? against(j, t.at, W * f[i]) : 0), 0);
    return { name: j.name, need, part: need > 0 ? need / j.torque[0] : -need / j.torque[1] };
  });
}
test('joints are strong enough to hold every posture', () => {
  for (const [name, p] of Object.entries(POSTURES)) {
    const worst = hold(p).sort((a, b) => b.part - a.part).slice(0, 3);
    if (process.env.SHOW) console.log(name, worst.map((w) => `${w.name} ${w.need.toFixed(0)} Nm = ${(w.part * 100).toFixed(0)}%`).join(', '));
    assert.ok(worst[0].part < 1, `${name}: ${worst[0].name} needs ${(worst[0].part * 100).toFixed(0)}% of its strength`);
  }
});

test('the file for the physics engine matches the body', async () => {
  const xml = await readFile(new URL('../body3d/body.xml', import.meta.url), 'utf8');
  assert.equal(xml, toXml(), 'run: node body3d/export.mjs');
  assert.equal((xml.match(/type="hinge"/g) || []).length, 38); assert.equal((xml.match(/<position /g) || []).length, 38); assert.equal((xml.match(/<body /g) || []).length, 20);
});

test('the back is a strong tool for balance: it moves the weight further sideways than an arm does', () => {
  const shift = (o) => { const q = zero.slice(); for (const [n, d] of Object.entries(o)) q[joint[n]] = d * K.RAD; return K.sub(K.centreOfMass(K.shapes(K.place(q))), K.centreOfMass(K.shapes(K.place(zero)))); };
  const back = shift({ waistSide: -18, backSide: -22 })[1], arm = shift({ shoulderSideL: 90 })[1];
  assert.ok(back > 0.05 && back > 3 * arm, `back ${back}, arm ${arm}`);
});

test('small test A: the recorded elbow follows the exact math, and still matches our body', async () => {
  const { default: d } = await import('../body3d/nexus/clips/elbow.js'), j = JOINTS[joint.elbowL];
  assert.deepEqual([d.limit, d.strength], [j.lim, j.torque], 'the elbow changed: run body3d/nexus/one.py again');
  assert.deepEqual([...new Set(d.cases.map((c) => c.kind))], ['reach', 'change', 'move']);
  for (const c of d.cases) {
    const what = `${c.kind} ${c.name || ''} ${c.kg ?? c.kgs} kg to ${c.to}`;
    c.nexus.forEach((v, i) => assert.ok(Math.abs(v - c.exact[i]) < 1, `${what}: ${v} instead of ${c.exact[i]}`));
    assert.ok(Math.max(...c.nexus) < j.lim[1] + 0.5 && Math.min(...c.nexus) > j.lim[0] - 0.5, `${what}: goes past the limit`);
  }
  // held still, muscle pull must equal the weight: what the elbow uses for 10 kg at 90 degrees, worked out from the body alone
  const c = d.cases.find((x) => x.kind === 'reach' && x.kg === 10 && x.to === 90), arm = 10 * 0.3225 + BONES[bone.forearmL].shapes[0].m * 0.12 + 0.45 * 0.3225;
  assert.ok(Math.abs(c.used[136] * j.torque[0] - 9.81 * arm * Math.sin(c.end * K.RAD)) < 0.5);
});

test('small test A: the live math on the page gives the same answer as the recorded math', async () => {
  const { default: d } = await import('../body3d/nexus/clips/elbow.js'), { ArmMath } = await import('../body3d/arm-math.js');
  const wave = (s, hz) => Math.sin(2 * Math.PI * hz * s) * Math.min(1, s / 0.5);
  const moves = { up: (s) => [0, 0.1 * wave(s, 1.5), 0], swing: (s) => [0, 0, 40 * wave(s, 0.8) * K.RAD], all: (s) => [0.08 * wave(s, 1.1), 0.08 * wave(s, 1.7), 30 * wave(s, 0.7) * K.RAD] };
  for (const [name, at] of Object.entries(moves)) {
    const c = d.cases.find((x) => x.name === name), m = new ArmMath([0, 0, 0, Math.PI / 2]);
    for (let i = 0; i < 960; i++) { m.step(Math.PI / 2, at(Math.max(0, i / 240 - 0.8)), c.kg); if (i % 4 === 3) assert.ok(Math.abs(m.q[3] / K.RAD - c.exact[(i - 3) / 4]) < 0.1, `${name}, frame ${(i - 3) / 4}`); }
  }
  const heavy = new ArmMath([0, 0, 0, 1]); for (let i = 0; i < 480; i++) heavy.step(0, [0, 0, 0], 35);
  assert.ok(Math.abs(heavy.q[3]) < 1e-6, 'comes to rest at the straight-arm stop');
});

test('small test A: with planning the elbow stops at the right angle and does not swing past it', async () => {
  const { default: d } = await import('../body3d/nexus/clips/elbow.js'); assert.equal(d.aim.length, d.weights.length * d.targets.length);
  for (const c of d.aim) {
    const what = `${c.kg} kg to ${c.to}`; assert.ok(c.past < 2, `${what}: goes ${c.past} past it`);
    if (c.kg < 35 || c.to === 30) { assert.ok(Math.abs(c.end - c.to) < 0.2, `${what}: ends at ${c.end}`); assert.ok(c.time < 0.7, `${what}: takes ${c.time} s`); }
    else assert.ok(c.end > 40 && c.end < 45, `${what}: should stop where the strength ends, not ${c.end}`);
  }
});

test('small test A: it still stops at the right angle with 100 ms delay and 2% noise, but only if it expects them', async () => {
  const { default: d } = await import('../body3d/nexus/clips/elbow.js'), blind = d.late.find((r) => !r.ready);
  for (const r of d.late.filter((x) => x.ready)) assert.ok(r.past < 2 && r.end < 1 && r.shake < 0.5, JSON.stringify(r));
  assert.ok(blind.past > 5, 'without looking ahead it swings past: ' + JSON.stringify(blind));
});

test('small test B: the network ends at the right angle, and beats Brake in time when the base moves and senses are late', async () => {
  const { default: d } = await import('../body3d/nexus/clips/elbow-net.js'), get = (ms, who) => d.find((r) => r.delay === ms && r.who === who);
  for (const ms of [0, 50, 100]) { const n = get(ms, 'network'), s = get(ms, 'plain spring'); assert.ok(n.end < 1 && n.past < 4, JSON.stringify(n)); assert.ok(n.end < s.end && n.past < s.past && n.moving < s.moving); }
  for (const ms of [50, 100]) assert.ok(get(ms, 'network').moving < get(ms, 'brake in time').moving);
});
