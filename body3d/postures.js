// Postures: joint angles in degrees, solved so that the right parts touch the floor and the weight is over them.
// They show what the joints can reach. The body does not hold them by itself yet: that is what training is for.
import { JOINTS, joint } from './body.js';

const guard = { shoulderBend: 35, shoulderSide: 12, shoulderTurn: -30, elbow: 120 };
export const POSTURES = {
  stand: { label: 'Stand', touch: ['footL', 'footR', 'toesL', 'toesR'] },
  guard: { label: 'Guard', touch: ['footL', 'toesL', 'footR', 'toesR'], lean: 3.7, roll: 2.5,
    mid: { waistBend: 5, backBend: 3, neckBend: 4 }, both: guard, L: { hipBend: 26.5, knee: 28.5, ankleBend: 5.6, hipTurn: 8, ankleRoll: -0.5 }, R: { hipBend: -2.5, knee: 29.8, ankleBend: 21.6, hipTurn: 30, hipSide: 8, ankleRoll: 0.3, toes: 0.7 } },
  oneFoot: { label: 'One foot', touch: ['footL', 'toesL'], lean: 2.7, roll: -3.3,
    both: { shoulderSide: 22, elbow: 35 }, L: { hipSide: -2.4, knee: 8, hipBend: 6.8, ankleBend: 3.9, ankleRoll: -5 }, R: { hipBend: 75, knee: 85 } },
  save: { label: 'Catch balance', touch: ['footL', 'toesL'], lean: 6.6, roll: -12,
    mid: { waistSide: 9, backSide: 14.4, neckSide: 10 }, both: { elbow: 22 }, L: { knee: 14, hipBend: 11.7, ankleBend: 9.1, shoulderSide: 75, bladeUp: 18, hipSide: 1.9, ankleRoll: -9.5 }, R: { hipSide: 38, knee: 22, hipBend: 10, shoulderSide: 48 } },
  squat: { label: 'Squat', touch: ['footL', 'footR', 'toesL', 'toesR'], lean: 40.1,
    mid: { waistBend: 9, backBend: 6, neckBend: -25 }, both: { hipBend: 117.1, hipSide: 18, hipTurn: 7.1, knee: 108.7, ankleBend: 31, shoulderBend: 75, elbow: 15, ankleRoll: -2.9 } },
  sit: { label: 'Sit', touch: ['pelvis', 'footL', 'footR', 'handL', 'handR'], lean: -12,
    mid: { waistBend: 11, backBend: 7 }, both: { hipBend: 94.4, knee: 31.6, shoulderBend: 5.6, shoulderSide: 12, wristBend: -65, elbow: 2.4, ankleBend: -5 } },
  handsKnees: { label: 'Hands and knees', touch: ['shinL', 'shinR', 'handL', 'handR'], lean: 83.2,
    mid: { neckBend: -25 }, both: { hipBend: 90.6, knee: 102.6, shoulderBend: 100.7, shoulderTurn: -45, wristBend: -61.5, ankleBend: -44.4, toes: 0, elbow: 15.1 } },
  pushup: { label: 'Push-up, high', touch: ['toesL', 'toesR', 'handL', 'handR'], lean: 69.8,
    mid: { neckBend: -25 }, both: { shoulderBend: 76.4, shoulderTurn: -45, wristBend: -82.1, bladeForward: 15, ankleBend: 25.9, toes: 49.6, elbow: 1 } },
  pushupLow: { label: 'Push-up, low', touch: ['toesL', 'toesR', 'handL', 'handR'], lean: 83.5,
    mid: { neckBend: -25 }, both: { shoulderBend: 34.3, shoulderSide: 46.8, shoulderTurn: -20.4, elbow: 89.1, wristBend: -65.3, bladeForward: -10, ankleBend: 6.3, toes: 50.6, wristSide: -0.1 } },
  punch: { label: 'Punch', touch: ['footL', 'toesL', 'toesR'], lean: -0.3, roll: 5.9,
    mid: { backTurn: 34, backBend: 6, waistBend: 4, neckTurn: -34 }, L: { hipBend: 27.9, knee: 32.5, ankleBend: 3.8, hipTurn: 8, shoulderBend: 35, shoulderSide: 12, shoulderTurn: -30, elbow: 125, bladeForward: -5, ankleRoll: 1.9 }, R: { hipBend: -21.3, knee: 10.7, ankleBend: 21.5, hipTurn: 28, hipSide: 8, toes: 14.5, shoulderBend: 84, shoulderSide: 4, shoulderTurn: -45, elbow: 6, bladeForward: 28, bladeUp: 8, ankleRoll: 0.3 } },
  frontKick: { label: 'Front kick', touch: ['footR', 'toesR'], lean: -13.4, roll: 1.3,
    mid: { waistBend: 6.4, backBend: 5 }, both: guard, L: { hipBend: 98, knee: 6, ankleBend: -5, toes: 45 }, R: { hipBend: -7.8, knee: 12, ankleBend: 9, hipTurn: 25, hipSide: -3.7, ankleRoll: -6.5 } },
  roundhouse: { label: 'Roundhouse', touch: ['footR', 'toesR'], lean: 0.2, roll: 8.4,
    mid: { waistSide: 2.5, backSide: -1.4, backTurn: -20 }, both: guard, L: { hipBend: 55, hipSide: 62, hipTurn: -35, knee: 14, ankleBend: -45 }, R: { hipBend: 3.5, hipSide: 1.8, knee: 10, ankleBend: 12.3, hipTurn: 45, ankleRoll: -6.6 } },
};

// Joint angles (degrees) in the order of JOINTS
export function angles(p) {
  const q = JOINTS.map(() => 0);
  const set = (name, v) => { if (!(name in joint)) throw new Error('no such joint: ' + name); q[joint[name]] = v; };
  for (const [n, v] of Object.entries(p.mid || {})) set(n, v);
  for (const s of ['L', 'R']) for (const part of [p.both, p[s]]) for (const [n, v] of Object.entries(part || {})) set(n + s, v);
  return q;
}
