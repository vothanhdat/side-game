// The 3D body: 20 bones, 38 joint directions. One description for the viewer, the tests and the physics engine.
//
// SI units. x = forward, y = to the left, z = up. All angles are 0 when standing straight with the arms hanging.
// The body's own frame starts at the pelvis, halfway between the hip joints.

const side = (s) => (s === 'L' ? 1 : -1);
// A shape is a capsule: from a to b, radius r, mass m (kg). Mass is spread evenly, which gives the bone its inertia.
const cap = (a, b, r, m) => ({ a, b, r, m });

const HIP = 0.085, SHOULDER = 0.205;      // half widths
const h = Math.SQRT1_2;                   // resting hands are turned 45 degrees: palms face half in, half back

const leg = (s) => {
  const y = side(s);
  return [
    { name: 'thigh' + s, parent: 'pelvis', at: [0, y * HIP, 0], shapes: [cap([0, 0, -0.03], [0, 0, -0.37], 0.072, 7.5)] },
    { name: 'shin' + s, parent: 'thigh' + s, at: [0, 0, -0.43], shapes: [cap([0, 0, -0.01], [0, 0, -0.385], 0.050, 3.4)] },
    // two rails per foot, so the foot can also push on its inner or outer edge
    { name: 'foot' + s, parent: 'shin' + s, at: [0, 0, -0.43], shapes: [
      cap([-0.05, y * 0.018, -0.042], [0.105, y * 0.030, -0.042], 0.028, 0.45),
      cap([-0.05, y * -0.018, -0.042], [0.105, y * -0.022, -0.042], 0.028, 0.45)] },
    { name: 'toes' + s, parent: 'foot' + s, at: [0.115, 0, -0.050], shapes: [
      cap([0.012, y * 0.028, 0], [0.040, y * 0.026, 0], 0.020, 0.07),
      cap([0.012, y * -0.022, 0], [0.050, y * -0.020, 0], 0.020, 0.08)] },
  ];
};
const arm = (s) => {
  const y = side(s), across = [h, -y * h];        // from little finger to thumb
  const rail = (k) => cap([across[0] * k, across[1] * k, -0.03], [across[0] * k, across[1] * k, -0.095], 0.022, 0.225);
  return [
    // shoulder blade and collarbone together: they start at the breastbone and carry the arm
    { name: 'blade' + s, parent: 'chest', at: [0, y * 0.02, 0.27], shapes: [cap([0, y * 0.075, 0], [0, y * 0.15, 0], 0.052, 1)] },
    { name: 'upperArm' + s, parent: 'blade' + s, at: [0, y * (SHOULDER - 0.02), 0], shapes: [cap([0, 0, 0], [0, 0, -0.27], 0.047, 2.1)] },
    { name: 'forearm' + s, parent: 'upperArm' + s, at: [0, 0, -0.30], shapes: [cap([0, 0, -0.01], [0, 0, -0.23], 0.037, 1.2)] },
    { name: 'hand' + s, parent: 'forearm' + s, at: [0, 0, -0.26], shapes: [rail(0.022), rail(-0.022)] },
  ];
};

export const BONES = [
  { name: 'pelvis', parent: null, at: [0, 0, 0], shapes: [cap([0, 0.055, 0.02], [0, -0.055, 0.02], 0.10, 10.5)] },
  // the back bends in two places, low (waist) and in the middle (chest on waist), and the neck is a third
  { name: 'waist', parent: 'pelvis', at: [0, 0, 0.10], shapes: [cap([0, 0.045, 0.06], [0, -0.045, 0.06], 0.095, 9.5)] },
  { name: 'chest', parent: 'waist', at: [0, 0, 0.15], shapes: [
    cap([0, 0.045, 0.03], [0, -0.045, 0.03], 0.10, 5), cap([0, 0.045, 0.15], [0, -0.045, 0.15], 0.105, 8), cap([0, 0.02, 0.265], [0, -0.02, 0.265], 0.05, 1)] },
  { name: 'head', parent: 'chest', at: [0, 0, 0.34], shapes: [cap([0, 0, -0.01], [0.01, 0, 0.08], 0.055, 1.1), cap([0.015, 0, 0.15], [0.015, 0, 0.19], 0.095, 4.5)] },
  ...arm('L'), ...arm('R'), ...leg('L'), ...leg('R'),
];
export const bone = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
BONES.forEach((b) => { b.p = b.parent == null ? -1 : bone[b.parent]; });

// Joints. A joint sits at the start of its bone. Directions of one joint are applied in the order written here.
//   lim      smallest and largest angle (degrees)
//   torque   strongest turning force (Nm) towards + and towards -. Typical for a strong adult; estimates to be tuned.
//   speed    angle speed (rad/s) at which a muscle has no force left
//   plus/minus   what each direction means, in plain words
const both = (list) => ['L', 'R'].flatMap((s) => list(s, side(s)));
const J = (name, b, axis, lim, torque, speed, plus, minus) => ({ name, bone: b, axis, lim, torque, speed, plus, minus });
export const JOINTS = [
  // the lower back bends but hardly twists; most of the twist is in the upper back
  J('waistBend', 'waist', [0, 1, 0], [-20, 45], [230, 340], 14, 'forward', 'back'),
  J('waistSide', 'waist', [1, 0, 0], [-18, 18], [180, 180], 14, 'to the right', 'to the left'),
  J('backBend', 'chest', [0, 1, 0], [-15, 30], [200, 280], 14, 'forward', 'back'),
  J('backSide', 'chest', [1, 0, 0], [-22, 22], [160, 160], 14, 'to the right', 'to the left'),
  J('backTurn', 'chest', [0, 0, 1], [-40, 40], [130, 130], 16, 'to the left', 'to the right'),
  J('neckBend', 'head', [0, 1, 0], [-50, 45], [35, 55], 20, 'forward', 'back'),
  J('neckSide', 'head', [1, 0, 0], [-35, 35], [35, 35], 20, 'to the right', 'to the left'),
  J('neckTurn', 'head', [0, 0, 1], [-70, 70], [20, 20], 20, 'to the left', 'to the right'),
  ...both((s, y) => [
    J('bladeForward' + s, 'blade' + s, [0, 0, -y], [-20, 30], [150, 150], 12, 'forward', 'back'),
    J('bladeUp' + s, 'blade' + s, [y, 0, 0], [-8, 35], [170, 130], 12, 'up', 'down'),
    J('shoulderBend' + s, 'upperArm' + s, [0, -1, 0], [-50, 170], [110, 120], 38, 'forward and up', 'back'),
    J('shoulderSide' + s, 'upperArm' + s, [y, 0, 0], [-45, 90], [90, 110], 38, 'out', 'across the body'),
    J('shoulderTurn' + s, 'upperArm' + s, [0, 0, y], [-80, 80], [50, 70], 38, 'out', 'in'),
    J('elbow' + s, 'forearm' + s, [0, -1, 0], [0, 145], [85, 70], 45, 'bend', 'straighten'),
    J('wristBend' + s, 'hand' + s, [-y * h, h, 0], [-85, 75], [18, 12], 30, 'towards the palm', 'towards the back of the hand'),
    J('wristSide' + s, 'hand' + s, [-y * h, -h, 0], [-30, 20], [14, 14], 30, 'towards the thumb', 'towards the little finger'),
  ]),
  ...both((s, y) => [
    J('hipBend' + s, 'thigh' + s, [0, -1, 0], [-25, 125], [190, 300], 28, 'forward and up', 'back'),
    J('hipSide' + s, 'thigh' + s, [y, 0, 0], [-25, 70], [150, 150], 24, 'out', 'in'),
    J('hipTurn' + s, 'thigh' + s, [0, 0, y], [-40, 55], [70, 70], 24, 'toes out', 'toes in'),
    J('knee' + s, 'shin' + s, [0, 1, 0], [0, 150], [140, 280], 34, 'bend', 'straighten'),
    J('ankleBend' + s, 'foot' + s, [0, -1, 0], [-50, 32], [50, 180], 18, 'toes up', 'toes down'),
    J('ankleRoll' + s, 'foot' + s, [-y, 0, 0], [-18, 32], [35, 35], 18, 'sole in', 'sole out'),
    J('toes' + s, 'toes' + s, [0, -1, 0], [-30, 65], [8, 25], 20, 'up', 'down'),
  ]),
];
JOINTS.forEach((j, i) => { j.i = i; j.b = bone[j.bone]; });
export const joint = Object.fromEntries(JOINTS.map((j) => [j.name, j.i]));
export const boneMass = (b) => b.shapes.reduce((sum, s) => sum + s.m, 0);
export const MASS = BONES.reduce((sum, b) => sum + boneMass(b), 0);
// Pairs that are allowed to overlap: neighbours, the shoulder blades against the neck and each other, and the soft
// belly against the thighs in a deep bend (the hip limit stops the thigh)
export const TOUCH_OK = [...BONES.filter((b) => b.p >= 0).map((b) => [b.parent, b.name]), ['bladeL', 'head'], ['bladeR', 'head'], ['bladeL', 'bladeR'], ['waist', 'thighL'], ['waist', 'thighR']];
export const mayOverlap = (a, b) => a === b || TOUCH_OK.some(([x, y]) => (bone[x] === a && bone[y] === b) || (bone[x] === b && bone[y] === a));
