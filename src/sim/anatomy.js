// The body: bones, joints, muscles and flesh. Everything is SI (m, kg, s, N, rad).
//
// Side view. Each fighter lives in its own frame where +x is "forward" and +y is up.
// All segment angles are 0 when standing straight; positive = counter-clockwise, so
//   hip / shoulder / elbow flexion and toes-up are positive,
//   knee flexion, and bending the trunk or neck forward, are negative.

export const B = {
  pelvis: 0, chest: 1, head: 2,
  uarmL: 3, farmL: 4, uarmR: 5, farmR: 6,
  thighL: 7, shankL: 8, footL: 9, thighR: 10, shankR: 11, footR: 12,
};
// "L" is the lead side (closer to the opponent), "R" the rear side.

const arm = (s, chest) => [
  { name: 'uarm' + s, parent: chest, at: [0.01, 0.38], com: [0, -0.135], m: 2.1, I: 0.016 },
  { name: 'farm' + s, parent: 'uarm' + s, at: [0, -0.30], com: [0, -0.19], m: 1.7, I: 0.024 },
];
const leg = (s) => [
  { name: 'thigh' + s, parent: 'pelvis', at: [0, 0], com: [0, -0.185], m: 8.0, I: 0.13 },
  { name: 'shank' + s, parent: 'thigh' + s, at: [0, -0.43], com: [0, -0.185], m: 3.4, I: 0.055 },
  { name: 'foot' + s, parent: 'shank' + s, at: [0, -0.43], com: [0.05, -0.035], m: 1.1, I: 0.006 },
];

export const BONES = [
  { name: 'pelvis', parent: null, at: [0, 0], com: [0, 0.07], m: 10, I: 0.09 },
  { name: 'chest', parent: 'pelvis', at: [0, 0.14], com: [0, 0.20], m: 24, I: 0.55 },
  { name: 'head', parent: 'chest', at: [0, 0.45], com: [0.015, 0.16], m: 5.5, I: 0.036 },
  ...arm('L', 'chest'), ...arm('R', 'chest'), ...leg('L'), ...leg('R'),
];
BONES.forEach((b) => { b.p = b.parent == null ? -1 : B[b.parent]; });

// Depth, folded into the side view. Turning the trunk about its own axis moves one hip or shoulder forward and
// the other one back; a shoulder blade slides on the ribs. These are real degrees of freedom with their own inertia,
// limits and muscles. They follow the bone angles in the state vector. Turn > 0: the lead side is in front.
export const EXTRA = [
  { name: 'hipTurn', bone: 0, I: 0.10, lim: [-1.1, 1.3], k: 4000, d: 1.2 },
  { name: 'chestTurn', bone: 1, I: 0.30, lim: [-0.75, 0.75], ref: 'hipTurn', k: 4000, d: 1.2 },
  { name: 'bladeL', bone: 1, I: 0.8, lim: [-0.03, 0.09], k: 6e4, d: 60 },
  { name: 'bladeR', bone: 1, I: 0.8, lim: [-0.03, 0.09], k: 6e4, d: 60 },
];
export const X = Object.fromEntries(EXTRA.map((e, i) => [e.name, 2 + BONES.length + i]));      // index in the state vector
// Which joints ride on them: `w` = half the hip or shoulder width; `zm` = limb mass that swings along in depth
export const SLIDE = BONES.map((b) => (/^thigh/.test(b.name) ? { turn: X.hipTurn, w: b.name.endsWith('L') ? 0.09 : -0.09, zm: 2.7 }
  : /^uarm/.test(b.name) ? { turn: X.chestTurn, w: b.name.endsWith('L') ? 0.18 : -0.18, blade: X['blade' + b.name.slice(-1)], zm: 3.8 } : null));

// Joint i connects bone i to its parent. Limits are anatomical (rad).
export const LIMITS = {
  chest: [-1.2, 0.35], head: [-0.7, 0.7],
  uarm: [-0.9, 2.9], farm: [0.03, 2.5],
  thigh: [-0.62, 2.5], shank: [-2.6, -0.03], foot: [-0.85, 0.65],
};
export const baseName = (n) => n.replace(/[LR]$/, '');

// Muscles. A muscle only pulls. `via` lists every joint its tendon crosses with a signed
// moment arm (m): positive rotates that joint in the positive direction. Two-joint muscles
// (hamstrings, biceps, gastrocnemius...) really do couple two joints.
//   F: max isometric force (N)   w: fastest unloaded joint speed (rad/s)
const legM = (s) => [
  { name: 'iliopsoas' + s, F: 3400, w: 28, via: { ['thigh' + s]: 0.055 } },
  { name: 'gluteus' + s, F: 4200, w: 26, via: { ['thigh' + s]: -0.065 } },
  { name: 'hamstring' + s, F: 2800, w: 28, via: { ['thigh' + s]: -0.055, ['shank' + s]: -0.040 } },
  { name: 'rectus' + s, F: 1900, w: 34, via: { ['thigh' + s]: 0.045, ['shank' + s]: 0.045 } },
  { name: 'vastus' + s, F: 6200, w: 36, via: { ['shank' + s]: 0.045 } },
  { name: 'gastroc' + s, F: 2100, w: 22, via: { ['shank' + s]: -0.020, ['foot' + s]: -0.050 } },
  { name: 'soleus' + s, F: 4000, w: 18, via: { ['foot' + s]: -0.050 } },
  { name: 'tibialis' + s, F: 1700, w: 18, via: { ['foot' + s]: 0.042 } },
];
const armM = (s) => [
  { name: 'pectoral' + s, F: 4000, w: 44, via: { ['uarm' + s]: 0.042 } },
  { name: 'latissimus' + s, F: 3000, w: 34, via: { ['uarm' + s]: -0.045 } },
  { name: 'biceps' + s, F: 1500, w: 40, via: { ['uarm' + s]: 0.015, ['farm' + s]: 0.040 } },
  { name: 'brachialis' + s, F: 1300, w: 40, via: { ['farm' + s]: 0.032 } },
  { name: 'triceps' + s, F: 4400, w: 56, via: { ['uarm' + s]: -0.010, ['farm' + s]: -0.028 } },
  { name: 'serratus' + s, F: 1500, w: 1.6, via: { ['blade' + s]: 1 }, len: 0.16 },        // slides the shoulder blade forward
  { name: 'rhomboid' + s, F: 1200, w: 1.4, via: { ['blade' + s]: -1 }, len: 0.16 },
];
export const MUSCLES = [
  { name: 'abdominals', F: 3600, w: 14, via: { chest: -0.085 } },
  { name: 'erector', F: 6500, w: 14, via: { chest: 0.060 } },
  { name: 'neckFlexor', F: 1100, w: 20, via: { head: -0.040 } },
  { name: 'neckExtensor', F: 1500, w: 20, via: { head: 0.045 } },
  ...armM('L'), ...armM('R'), ...legM('L'), ...legM('R'),
  // twisting the chest on the hips, and the hips on the planted feet
  { name: 'obliqueL', F: 2800, w: 16, via: { chestTurn: 0.065 } },
  { name: 'obliqueR', F: 2800, w: 16, via: { chestTurn: -0.065 } },
  { name: 'hipRotatorL', F: 2600, w: 14, via: { hipTurn: 0.045 }, grounded: true },
  { name: 'hipRotatorR', F: 2600, w: 14, via: { hipTurn: -0.045 }, grounded: true },
];
// Joint angle at which each muscle is at its best length.
const BEST = { chest: -0.15, head: 0, uarm: 0.8, farm: 1.4, thigh: 0.6, shank: -1.0, foot: 0 };
MUSCLES.forEach((m) => {
  // b, p: bones it works on; i, j: the two entries of the state vector it pulls together (j = -1: none)
  m.via = Object.entries(m.via).map(([n, r]) => { const e = EXTRA.find((x) => x.name === n); return e ? { b: e.bone, p: e.bone, i: X[n], j: e.ref ? X[e.ref] : -1, r, best: 0 } : { b: B[n], p: BONES[B[n]].p, i: 2 + B[n], j: 2 + BONES[B[n]].p, r, best: BEST[baseName(n)] }; });
  const rMax = Math.max(...m.via.map((v) => Math.abs(v.r)));
  m.lopt = m.len || rMax * 2.6;       // fibre length: strong through most of the joint range
  m.vmax = rMax * m.w;
});

// Flesh: capsules fixed to bones. k = contact stiffness (N/m), `bone` = force that breaks it (N).
const cap = (body, a, b, r, k, part) => ({ body: B[body], a, b, r, k, part });
const limbs = (s) => [
  cap('uarm' + s, [0, 0], [0, -0.28], 0.048, 6e4, 'arm'),
  cap('farm' + s, [0, -0.02], [0, -0.26], 0.038, 9e4, 'arm'),
  cap('farm' + s, [0.005, -0.33], [0.005, -0.33], 0.052, 1.1e5, 'fist'),
  cap('thigh' + s, [0, -0.03], [0, -0.38], 0.078, 5e4, 'leg'),
  cap('shank' + s, [0, 0], [0, -0.38], 0.052, 1.1e5, 'leg'),
  cap('foot' + s, [-0.05, -0.04], [0.17, -0.04], 0.030, 9e4, 'foot'),
];
export const FLESH = [
  cap('head', [0.015, 0.13], [0.02, 0.19], 0.098, 1.2e5, 'head'),
  cap('chest', [0, 0.08], [0, 0.32], 0.125, 6e4, 'chest'),
  cap('pelvis', [0, 0.02], [0, 0.10], 0.115, 5e4, 'belly'),
  ...limbs('L'), ...limbs('R'),
];
FLESH.forEach((f, i) => {
  f.i = i;
  const n = BONES[f.body].name;
  f.side = /[LR]$/.test(n) ? n.slice(-1) : '';
  f.limb = /arm/.test(n) ? 'arm' + f.side : f.side ? 'leg' + f.side : '';
});
export const BONE_STRENGTH = {
  pelvis: 9000, chest: 5200, head: 7500, uarm: 5200, farm: 4300, thigh: 9000, shank: 6200, foot: 5200,
};
// Contact points on the ground.
export const HEEL = [-0.05, -0.04], TOE = [0.17, -0.04], SOLE_R = 0.030;
export const FIST = [0.005, -0.33];
