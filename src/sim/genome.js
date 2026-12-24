// Every tunable number of the fighters' motor skills: [default, min, max].
// tools/evolve.mjs searches this space; the result is stored in trained.js.
import { TRAINED } from './trained.js';

export const GENES = {
  // balance
  bIcp: [1.6, 0.5, 5], bComX: [40, 4, 200], bComY: [15, 1, 80], bHeight: [1.0, 0.92, 1.04], bKy: [130, 40, 300],
  bTrunkK: [190, 60, 500], bTrunkW: [1.2, 0.1, 6], bPelvisW: [0.5, 0.05, 4], bLean: [-0.10, -0.3, 0.1], bEffort: [0.6, 0.1, 2], bRef: [0.02, -0.08, 0.1],
  bPlant: [6, 1, 30], bKnee: [0.1, 0.01, 1],
  // stepping
  sT: [0.20, 0.15, 0.32], sLift: [0.06, 0.045, 0.12], sW: [3, 1.5, 14], sK: [700, 250, 1600], sLead: [0.30, 0.05, 0.45], sRoll: [0, 0, 0.3], sTrail: [0.08, -0.2, 0.3], sGain: [0.4, 0.05, 1.0], sGainB: [0.5, 0.05, 1.2], sTrailB: [0.08, -0.05, 0.3], sPressB: [0, -0.09, 0.09],
  sPrep: [0.10, 0, 0.35], sPress: [0, -0.06, 0.09],
  cT: [0.17, 0.12, 0.28], cOut: [0.10, -0.1, 0.45], cIn: [0.23, 0, 0.5], cEdge: [0.03, -0.05, 0.12], cW: [4, 1, 15],
  // one foot: hold the weight over the standing foot, and hand it over only when the other foot is about to land.
  // sHold: how exactly the weight must sit there before lifting; sCarry: where on the foot; sFree: from which part of the swing it may move on
  sHold: [0.05, 0.02, 0.12], sCarry: [0.07, -0.03, 0.1], sCarryB: [0, -0.03, 0.06], sFree: [0.75, 0.5, 1], sTime: [0.32, 0.2, 0.5], sStrF: [0.45, 0.25, 0.7], sStrB: [0.4, 0.2, 0.7], sOver: [0.05, 0, 0.12], sCom: [3, 1, 8], sNear: [1.5, 1.2, 2.6], sFast: [3, 1.5, 4], sEarly: [0.2, 0, 0.35], sWalkW: [1, 0.5, 6], sHip: [0.4, 0.05, 1], sRise: [1.6, 0.8, 3],
  // punches
  pV: [13, 8, 22], pK: [80, 30, 160], pW: [0.15, 0.03, 1.5], pLoadL: [0.06, 0.02, 0.14], pLoadR: [0.12, 0.04, 0.2], pBackL: [0.1, -0.6, 0.6], pBackR: [-0.45, -0.85, 0.4],
  pBend: [2.1, 1.4, 2.45], pLean: [0.3, 0, 0.8], pPush: [0.10, 0, 0.3], pDrive: [0.05, -0.1, 0.25], pAim: [0, -0.35, 0.35], pTrunkW: [1, 0.2, 4],
  // kicks and knees
  kRef: [0.16, 0, 0.3], kGo: [0.01, -0.2, 0.15], kRef2: [0.06, -0.05, 0.2], kThigh: [1.45, 0.8, 2.1], kKnee: [-1.7, -2.4, -0.6], kLift: [1.0, 0.2, 1.7], kLean: [0.3, -0.2, 0.9], kPel: [0.2, -0.2, 0.9],
  bTurnH: [0.4, 0, 0.9], bTurnC: [0.5, 0, 1.1], bTurnK: [80, 20, 300], bTurnW: [0.4, 0.03, 3],          // side-on stance
  pWind: [0.2, 0, 0.5], pHipR: [0.4, -0.3, 0.9], pTurnR: [0.75, -0.2, 1.3], pHipL: [0.7, 0, 1.1], pTurnL: [1.05, 0.2, 1.5], pTurnK: [500, 100, 900], pTurnW: [0.6, 0.03, 5],
  kTurn: [0.5, -0.3, 1.0], kTurnC: [0.2, -0.6, 1.0], kTurnW: [0.4, 0.03, 3],
  kTw: [0.4, 0.03, 2], kCom: [4, 0.3, 20], kW: [0.5, 0.05, 4], kV: [14, 8, 22], kK: [60, 25, 140], kChW: [1.2, 0.1, 6], kChK: [420, 150, 900], kUp: [0, -0.4, 0.6], kEnd: [0.10, 0, 0.3],
  nThigh: [1.45, 0.8, 2.3], nLift: [0.7, 0.1, 1.6], nW: [0.5, 0.05, 4], nPush: [0.10, 0, 0.35], nUp: [0.1, -0.3, 0.5], nLean: [0.1, -0.3, 0.7],
  // getting up: three key poses, then press to the feet. u = from the back, v = from the front
  uAHip: [2.2, 0, 2.35], uAKnee: [-0.4, -2.55, -0.1], uATrunk: [-0.4, -1.15, 0.3], uAArm: [2.2, -0.85, 2.8], uAElbow: [0.2, 0.05, 2.3], uAAnkle: [0, -0.8, 0.6], uAT: [0.45, 0.08, 1.0],
  uBHip: [0.7, 0, 2.35], uBKnee: [-1.8, -2.55, -0.1], uBTrunk: [-0.8, -1.15, 0.3], uBArm: [0.3, -0.85, 2.8], uBElbow: [0.3, 0.05, 2.3], uBAnkle: [0, -0.8, 0.6], uBT: [0.22, 0.08, 1.0],
  uCHip: [2.3, 0, 2.35], uCKnee: [-2.5, -2.55, -0.1], uCTrunk: [-0.6, -1.15, 0.3], uCArm: [1.2, -0.85, 2.8], uCElbow: [0.1, 0.05, 2.3], uCAnkle: [0.5, -0.8, 0.6], uCT: [0.25, 0.08, 1.0],
  uKp: [160, 40, 600], uCom: [5, 0.5, 30], uKx: [40, 8, 200], uLean: [-1.1, -1.5, 0.5], uLeanW: [3, 0.02, 8], uArm: [2.1, -0.85, 2.8], uElbow: [0.3, 0.05, 2.3], uHeel: [0, 0, 1], uTuck: [1, 0.05, 6], uProp: [-0.7, -1.3, 0.2], uPropEl: [0.2, 0.05, 1.5], uShin: [0.6, 0, 4], uPropTo: [0, 0, 1], uGLean: [-0.3, -1.2, 0.5], uGHip: [2.6, 1.9, 3.1], uGArm: [1, -1.3, 2.6], uGElbow: [0.3, 0.05, 2.3], uKnee: [-2.2, -2.5, -1.5], uSit: [0, -0.6, 0.6], uPel: [0.6, -0.5, 1.3], uPelW: [1, 0, 6], uTuckK: [60, 15, 300], uOver: [0.25, 0.08, 0.5],
  vPike: [2.3, 1.7, 3.0], vAHip: [1.2, 0, 2.45], vAKnee: [-0.5, -2.55, -0.05], vATrunk: [-0.3, -1.15, 0.3], vAArm: [1.7, -0.85, 2.8], vAElbow: [0.5, 0.05, 2.3], vAAnkle: [0.3, -0.8, 0.6],
  vBHip: [2.3, 0, 2.45], vBKnee: [-2.4, -2.55, -0.05], vBTrunk: [-0.9, -1.15, 0.3], vBArm: [1.9, -0.85, 2.8], vBElbow: [1.6, 0.05, 2.3], vBAnkle: [0, -0.8, 0.6],
  vCHip: [2.1, 0, 2.45], vCKnee: [-2.3, -2.55, -0.1], vCTrunk: [-1.0, -1.15, 0.3], vCArm: [1.2, -0.85, 2.8], vCElbow: [0.6, 0.05, 2.3], vCAnkle: [0.3, -0.8, 0.6],
  vKp: [150, 40, 600],
};
export const NAMES = Object.keys(GENES);
export const defaults = () => Object.fromEntries(NAMES.map((n) => [n, GENES[n][0]]));
export const genome = (over = {}) => ({ ...defaults(), ...TRAINED, ...over });
