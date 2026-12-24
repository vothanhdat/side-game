// Skills: balance, footwork, guard, strikes, falling and getting up.
// Everything here only sets goals for Nerves; the muscles decide what actually happens.
import { B, X, HEEL, TOE, SOLE_R, FIST } from './anatomy.js';
import { NM, NB, G } from './body.js';
import { Nerves } from './nerves.js';
import { genome } from './genome.js';
import { footwork, networkOn } from './walk.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const FOOT = { L: B.footL, R: B.footR }, SHANK = { L: B.shankL, R: B.shankR }, THIGH = { L: B.thighL, R: B.thighR };
const UARM = { L: B.uarmL, R: B.uarmR }, FARM = { L: B.farmL, R: B.farmR };
const OTHER = { L: 'R', R: 'L' }, SIDES = ['L', 'R'], SGN = { L: 1, R: -1 };
const ANKLE_H = 0.07, STANCE = 0.60, UNLOAD = 0.05, REACH = { L: 0.82, R: 0.90 };   // from the shoulder at rest to the middle of the target; the turn brings the rear shoulder further
const BLADE = { L: X.bladeL, R: X.bladeR };
const GUARD = { L: [0.75, 2.0], R: [0.45, 2.3] }, COVER = { L: [1.15, 2.3], R: [0.95, 2.4] };   // [shoulder, elbow]
const ORIGIN = [0, 0], KNEE = [0.05, -0.43], BALL = [0.10, -0.05];

export class Brain {
  constructor(body, g) {
    this.b = body; this.n = new Nerves(body); this.g = g || genome(); this.learned = networkOn();      // learned: the footwork network decides the steps
    this.intent = { move: 0, crouch: 0, guard: false };
    this.drive = 1;                     // 0 = unconscious
    this.mode = 'stand'; this.t = 0; this.modeT = 0; this.crouch = 0; this.stepT = 1; this.lastStep = 'R';
    this.clear();
  }
  clear() { this.feet = { L: { swing: null }, R: { swing: null } }; this.punch = { L: null, R: null }; this.kick = null; this.prep = null; this.stage = null; this.heelUp = { L: 0, R: 0 }; }
  setMode(m) { if (m !== this.mode) { this.mode = m; this.modeT = 0; this.clear(); } }

  strike(type, aim = 'head') {
    if (this.mode !== 'stand' || this.t - (this.stumbleT ?? -9) < 0.25) return false;
    if (type === 'jab' || type === 'cross') {
      const s = type === 'jab' ? 'L' : 'R'; if (this.punch[s] || this.kick) return false;
      this.punch[s] = { t: 0, phase: 'load', aim, type };
      // out of reach: step in with the punch, so the falling body weight goes into it
      const tg = this.eye?.[aim], sh = this.b.point(UARM[s], ORIGIN); this.lunge = tg && tg[0] - sh[0] > REACH[s] && tg[0] - sh[0] < REACH[s] + 0.58 ? 0.15 : 0; this.punch[s].far = this.lunge > 0;
      return true;
    }
    if (this.kick || this.feet.L.swing || this.feet.R.swing) return false;
    this.kick = { type, side: 'R', t: 0, phase: 'shift', aim }; this.prep = null; return true;
  }

  sole(s) { const h = this.b.point(FOOT[s], HEEL), t = this.b.point(FOOT[s], TOE); return { heel: h[0], toe: t[0], low: Math.min(h[1], t[1]) - SOLE_R, mid: lerp(h[0], t[0], 0.42) }; }

  update(dt, eye) {
    this.t += dt; this.modeT += dt; this.stepT += dt; this.eye = eye;
    const b = this.b, turn = Math.round(b.q[2] / (2 * Math.PI)) * 2 * Math.PI;
    if (turn) { for (let i = 0; i < NB; i++) b.q[2 + i] -= turn; }          // after a full flip
    const c = this.c = b.com();
    this.crouch += clamp(this.intent.crouch - this.crouch, -dt * 6, dt * 6);
    if (this.drive <= 0.02) this.setMode('out'); else if (this.mode === 'out') this.setMode('down');
    if (this.mode === 'stand' && (Math.abs(b.q[2 + B.chest]) > 1.45 || b.q[1] < 0.30 || c.y < 0.42)) this.setMode('down');
    if (this.mode === 'stand' && this.modeT > 1.5) this.tries = 0;
    if (this.mode === 'out') { b.exc.fill(0); return; }
    if (this.mode !== this.last) { this.n.z.fill(0.05); this.last = this.mode; }
    if (this.mode === 'stand') this.stand(dt); else if (this.mode === 'down') this.fall(); else this.rise(dt);
    for (let m = 0; m < NM; m++) b.exc[m] = Math.max(this.n.excitation(m), 0.02) * this.drive;
  }

  // --- goals ------------------------------------------------------------------------------
  poseJoint(i, target, kp, w, kd = 2 * Math.sqrt(kp)) { this.n.joint(i, clamp(kp * (target - this.b.joint(i)) - kd * this.b.jointVel(i), -900, 900), w); }
  poseAngle(i, target, kp, w, kd = 2 * Math.sqrt(kp)) { this.n.angle(i, clamp(kp * (target - this.b.q[2 + i]) - kd * this.b.v[2 + i], -900, 900), w); }
  poseSlot(i, j, target, kp, w, kd = 2 * Math.sqrt(kp)) { this.n.slot(i, j, clamp(kp * (target - this.b.rel(i, j)) - kd * this.b.relVel(i, j), -900, 900), w); }
  // turn of hips and chest about the long axis of the trunk, and how far the shoulder blades reach (m)
  turn(hips, chest, kp, w, L = 0.01, R = 0.01, wb = w) { this.poseSlot(X.hipTurn, -1, hips, kp, w); this.poseSlot(X.chestTurn, -1, chest, kp, w); this.poseSlot(BLADE.L, -1, L, kp, wb * 40); this.poseSlot(BLADE.R, -1, R, kp, wb * 40); }
  twist(up) {
    const { g } = this, L = this.punch.L, R = this.punch.R; const k = clamp((this.S.L.mid - this.S.R.mid) / STANCE, -1, 1);      // the hips follow whichever leg is in front
    let hips = g.bTurnH * k, chest = g.bTurnC * (1 + k) / 2, kp = g.bTurnK, w = g.bTurnW, bl = 0.01, br = 0.01;
    if (R?.phase === 'load') { hips += 0.5 * g.pWind; chest += g.pWind; br = -0.02; w = g.pTurnW * 0.5; kp = 200; }
    else if (L?.phase === 'load') { hips -= 0.3 * g.pWind; chest -= 0.7 * g.pWind; bl = -0.02; w = g.pTurnW * 0.5; kp = 200; }
    if (R?.phase === 'drive') { hips = -g.pHipR; chest = -g.pTurnR; br = 0.08; kp = g.pTurnK; w = g.pTurnW; }
    else if (L?.phase === 'drive') { hips = g.pHipL; chest = g.pTurnL; bl = 0.08; kp = g.pTurnK; w = g.pTurnW; }
    else if (up) { hips = -g.kTurn; chest = g.kTurnC; kp = 200; w = g.kTurnW; }          // the kicking hip comes through
    this.turn(hips, chest, kp, w, bl, br);
  }
  plant(s, low, w, heelUp = 0) {  // keep a stance foot still on the floor, or bring it there
    if (heelUp && low < 0.012) { const p = this.b.point(FOOT[s], TOE); this.n.point(FOOT[s], TOE, -25 * p[2], -25 * p[3], w); return; }
    const p = this.b.point(FOOT[s], ORIGIN), air = low > 0.012;
    this.n.point(FOOT[s], ORIGIN, -25 * p[2], air ? clamp(200 * (ANKLE_H - p[1]) - 25 * p[3], -60, 60) : -25 * p[3], w);
    this.n.angle(FOOT[s], -200 * this.b.q[2 + FOOT[s]] - 25 * this.b.v[2 + FOOT[s]], w * (this.feet[OTHER[s]].swing ? 0.5 : 0.15));
  }
  footPoints(s) {                             // parts of the foot that can push now; a rising heel hands its load over to the ball
    const age = this.heelUp?.[s] || 0;
    const only = this.feet[OTHER[s]].swing && !age;      // the only foot on the floor: plan with a flat sole, which presses a lifted heel (or toe) back down
    return [HEEL, TOE].filter((r) => this.b.point(FOOT[s], r)[1] < SOLE_R + (only ? 0.06 : 0.004) && (r === TOE || age < UNLOAD))
      .map((r) => ({ body: FOOT[s], r, rad: SOLE_R, cap: r === HEEL && age ? 0.6 * (1 - age / UNLOAD) : undefined }));
  }

  // --- standing ---------------------------------------------------------------------------
  stand(dt) {
    const { b, n, c, feet, g } = this, w0 = Math.sqrt(G / Math.max(c.y, 0.5));
    const xi = this.xi = c.x + c.vx / w0;               // where my weight is going ("capture point")
    const S = this.S = { L: this.sole('L'), R: this.sole('R') }, mid = (S.L.mid + S.R.mid) / 2;
    this.footwork(S, xi, w0, mid);
    const K = this.kick, up = K && K.phase !== 'shift', stance = SIDES.filter((s) => !feet[s].swing && !(up && K.side === s));
    let ground = stance.filter((s) => S[s].low < 0.02);
    const sw = SIDES.find((s) => feet[s].swing), heelUp = this.heelUp ??= { L: 0, R: 0 };
    // A leg that trails behind rolls onto the ball of the foot: the ankle cannot bend far enough
    // to keep the heel down, and a stretched ankle pushes off.
    for (const s of SIDES) { const a = b.point(FOOT[s], ORIGIN), lean = -b.q[2 + SHANK[s]], reach = Math.hypot(b.q[0] - a[0], b.q[1] - a[1]); heelUp[s] = b.q[0] - a[0] > 0.05 && xi > S[s].toe + (heelUp[s] ? 0 : 0.06) && (lean > (heelUp[s] ? 0.40 : 0.52) || (c.vx > 0.1 && reach > (heelUp[s] ? 0.79 : 0.825)) || (s === 'R' && this.crouch > 0.3)) ? heelUp[s] + dt : 0; }
    const touch = ground.flatMap((s) => this.footPoints(s)), off = sw && feet[sw].swing.age < UNLOAD;
    // a foot gives up its load over a few hundredths of a second, then lifts
    if (off) for (const c of this.footPoints(sw)) touch.push({ ...c, cap: 0.6 * (1 - feet[sw].swing.age / UNLOAD) });
    n.begin(touch, (p) => (sw && !off && p.body === FOOT[sw]) || (up && p.body === FOOT[K.side]) || SIDES.some((s) => heelUp[s] && p.body === FOOT[s] && p.r[0] < 0));
    if (!ground.length) ground = stance.length ? stance : SIDES;
    const lo = Math.min(...ground.map((s) => (heelUp[s] ? S[s].toe - 0.03 : S[s].heel))) + 0.015, hi = Math.max(...ground.map((s) => S[s].toe)) - 0.025;

    // centre of mass: steered by choosing where to press on the floor
    const P = this.punch.L?.phase === 'drive' ? this.punch.L : this.punch.R?.phase === 'drive' ? this.punch.R : null;
    let ref = this.xiRef ?? mid + g.bRef; if (P && stance.length === 2) ref += g.pPush;
    const going = SIDES.some((s) => this.punch[s]?.far && this.punch[s].phase !== 'back');   // closing in: the rear leg drives the weight onto the front foot
    if (going && stance.length === 2) ref = Math.max(ref, S.L.mid + g.pDrive);
    // During a step the body falls freely over the standing foot; the swinging foot is re-aimed at
    // where the weight will arrive, so balance and travel come from the same prediction.
    const ctl = sw && feet[sw].swing.ctl;
    const p = ctl && this.learned && !feet[sw].swing.keep ? clamp(xi + g.bIcp * (xi - S[OTHER[sw]].mid - this.decide(S, xi, w0, this.intent.move, 0)[3]), lo, hi) : ctl ? this.oneFoot(sw, xi, S, lo, hi) : sw ? this.replan(sw, xi, w0, S) : clamp(xi + g.bIcp * (xi - ref), lo, hi);
    let hip = 9;                                       // never stand taller than the legs will reach a moment from now
    for (const s of ground) { const a = b.point(FOOT[s], ORIGIN), dx = b.q[0] + 0.1 * c.vx - a[0]; hip = Math.min(hip, (heelUp[s] ? 0.13 : a[1]) + (this.prep?.ctl && this.prep.s === s ? 0.06 : 0) + Math.sqrt(Math.max(0.1, 0.825 ** 2 - dx * dx))); }
    this.tall = this.modeT < 0.02 || !this.tall ? c.y : this.tall + clamp(Math.min(g.bHeight, hip + c.y - b.q[1]) - this.tall, -1.2 * dt, (ctl ? g.sRise : 0.8) * dt);
    const height = lerp(this.tall, 0.74, this.crouch);
    n.com(w0 * w0 * (c.x - p), clamp(g.bKy * (height - c.y) - 2 * Math.sqrt(g.bKy) * c.vy, -9, 25), up ? g.kCom : ctl ? g.bComX * g.sCom : g.bComX, g.bComY);
    for (const s of stance) this.plant(s, S[s].low, g.bPlant, heelUp[s]);

    const knee = K?.type === 'knee', tw = ctl ? lerp(1, g.sHip, clamp((Math.abs(xi - S[OTHER[sw]].mid) - 0.03) / 0.06, 0, 1)) : up ? g.kTw : P || going ? g.pTrunkW : 1;
    const lean = g.bLean - 0.5 * this.crouch + (up ? (knee ? g.nLean : g.kLean) : 0) + (this.punch.R?.phase === 'load' ? 0.1 : 0) - (P ? g.pLean * (P.type === 'jab' ? 0.6 : 1) : going ? g.pLean : 0);
    this.poseAngle(B.pelvis, lean * 0.45 + (up ? g.kPel : 0), g.bTrunkK * 0.85, g.bPelvisW * tw);
    this.poseAngle(B.chest, lean, g.bTrunkK, g.bTrunkW * tw);
    this.poseAngle(B.head, lean * 0.3 - (this.intent.guard ? 0.2 : 0.05), 260, 0.25);
    for (const s of stance) {                           // soft knees: a locked leg cannot be steered
      const straight = clamp((b.joint(SHANK[s]) + 0.32) / 0.2, 0, 1) * (heelUp[s] ? 0.3 : 1);
      this.poseJoint(SHANK[s], -0.4, 30 + 170 * straight, 0.004 + g.bKnee * straight);
    }
    this.twist(up);
    for (const s of SIDES) this.arm(s, dt);
    for (const s of SIDES) if (feet[s].swing) this.swingFoot(s, dt, S);
    if (K) this.kickLeg(dt, S, xi, w0);
    n.solve(P || up ? g.bEffort * 0.4 : g.bEffort);
  }

  arm(s, dt) {
    const pose = this.intent.guard ? COVER[s] : GUARD[s], P = this.punch[s], { b, n, g } = this;
    if (!P) { const kp = this.intent.guard ? 420 : 170, w = this.intent.guard ? 0.25 : 0.08; this.poseJoint(UARM[s], pose[0], kp, w); this.poseJoint(FARM[s], pose[1], kp, w); return; }
    P.t += dt;
    if (P.phase === 'load') {
      this.poseJoint(UARM[s], s === 'L' ? g.pBackL : g.pBackR, 600, 0.15); this.poseJoint(FARM[s], g.pBend, 400, 0.1);
      const sh = b.point(UARM[s], ORIGIN), tg = this.eye[P.aim] || this.eye.head, near = tg[0] + 0.08 * tg[2] - sh[0] - 0.08 * sh[2] < REACH[s];
      if (P.t > (s === 'L' ? g.pLoadL : g.pLoadR) && (near || !P.far || P.t > 0.5)) { P.phase = 'drive'; P.t = 0; } return;
    }
    if (P.phase === 'drive') {                  // everything into fist speed towards the target
      const f = b.point(FARM[s], FIST), sh = b.point(UARM[s], ORIGIN), tg = this.eye[P.aim] || this.eye.head;
      let dx = tg[0] + 0.12 - f[0], dy = tg[1] + g.pAim * Math.max(0, tg[0] - f[0]) - f[1]; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      n.point(FARM[s], FIST, g.pK * (g.pV * dx - f[2]), g.pK * (g.pV * dy - f[3]), g.pW);
      if (Math.hypot(f[0] - sh[0], f[1] - sh[1]) > 0.625 || P.t > 0.28 || P.hit) { P.phase = 'back'; P.t = 0; } return;
    }
    this.poseJoint(UARM[s], pose[0], 260, 0.12); this.poseJoint(FARM[s], pose[1], 260, 0.12);
    if (P.t > 0.18) this.punch[s] = null;
  }

  // --- footwork ---------------------------------------------------------------------------
  footwork(S, xi, w0, mid) {
    const { feet, intent, g } = this, sw = feet.L.swing ? 'L' : feet.R.swing ? 'R' : null, K = this.kick;
    this.xiRef = null;
    if (K) {                                              // losing balance in the middle of a kick: forget it and step
      const st = S[OTHER[K.side]], lost = K.phase !== 'shift' && (xi < st.heel - 0.06 ? -1 : xi > st.toe + 0.3 ? 1 : 0);
      if (lost) { this.kick = null; this.startStep(K.side, xi, w0, S, lost); return; }
    }
    if (K) { this.xiRef = S[OTHER[K.side]].mid + (K.phase === 'shift' ? g.kRef : g.kRef2); return; }
    if (sw) {                                             // one foot can no longer hold the weight: only now is it a fall, and the step becomes a save
      const w = feet[sw].swing, st = S[OTHER[sw]], free = w.ctl && !w.keep && w.t > g.sFree * w.T ? 0.2 : 0;
      if (w.ctl && w.up && (xi > st.toe + 0.05 + (w.dir > 0 ? free : 0) || xi < st.heel - 0.05 - (w.dir < 0 ? free : 0))) { const dir = xi > st.mid ? 1 : -1; if (!free || dir !== w.dir) { w.x0 = this.b.point(FOOT[sw], ORIGIN)[0]; w.h0 = S[sw].low; w.keep = w.ctl = false; w.t = 0; w.T = g.cT; w.catching = dir; w.w = g.cW; this.stumbleT = this.t; this.stumble = dir; } }
      else if (w.keep && intent.lift !== sw) { w.keep = false; w.t = 0; w.T = 0.3; w.x0 = this.b.point(FOOT[sw], ORIGIN)[0]; w.h0 = S[sw].low; w.to = st.mid - 0.04 + SGN[sw] * (intent.lift ? 0.3 : STANCE); w.dir = SGN[sw]; }
      return;
    }
    const lo = Math.min(S.L.heel, S.R.heel), hi = Math.max(S.L.toe, S.R.toe);
    const roll = intent.move > 0.1 && this.crouch < 0.5 ? g.sRoll * intent.move : 0;      // walking on purpose: the weight may roll on past the front foot
    // weight above the edge foot is a safe place to be; it is a fall when it is moving out, or already outside
    if (xi > hi + roll - (this.c.vx > 0.2 ? g.cEdge : -0.02) || xi < lo + (this.c.vx < -0.2 ? g.cEdge : -0.02)) {        // toppling: step under the weight, now
      const dir = xi > mid ? 1 : -1, front = SGN.L * (S.L.mid - S.R.mid) * dir > 0 ? 'L' : 'R';
      let far = OTHER[front]; if (this.learned) { const y = this.decide(S, xi, w0, 0, dir); far = y[0] > y[1] ? 'L' : 'R'; }
      this.startStep(far, xi, w0, S, dir); this.prep = null; return;      // always the foot far from the weight: the near one is carrying it
    }
    const lunge = (this.lunge = Math.max(0, (this.lunge || 0) - 1 / 240)) > 0, spread = S.L.mid - S.R.mid, shaky = this.t - (this.stumbleT ?? -9) < 0.45,      // find your feet before obeying orders against the stumble
      mv = this.crouch > 0.5 || this.modeT < 0.25 || (shaky && intent.move * this.stumble <= 0) || (intent.move < 0 && this.eye.back < 0.55) ? 0 : lunge ? 1 : intent.move;
    if (this.learned && !lunge && this.crouch < 0.5 && !intent.lift && (!this.prep || (this.prep.ctl && !this.prep.keep))) {
      const y = this.decide(S, xi, w0, mv, 0), s = y[0] > y[1] ? 'L' : 'R'; this.xiRef = mid + y[3]; this.prep = null;
      if (y[s === 'L' ? 0 : 1] > 0) {
        const to = clamp(y[4], -0.85, 0.85), dir = S[OTHER[s]].mid + to - 0.04 > this.b.point(FOOT[s], ORIGIN)[0] ? 1 : -1;
        this.prep = { ctl: true, s, to, keep: false, dir, t0: this.t, T: clamp(y[5], 0.15, 0.7), h: clamp(y[6], 0.03, 0.25) }; if (y[2] > 0) this.lift(s, to, false, dir, this.prep.T, this.prep.h);
      }
      return;
    }
    if (this.prep) {                                      // shift weight, then lift
      if (this.prep.ctl) {                                // put all the weight on one foot, then lift the other
        const { s, to, keep, dir, t0 } = this.prep, st = S[OTHER[s]], e = xi - st.mid - (keep ? 0 : dir * (dir > 0 ? g.sCarry : g.sCarryB)); this.xiRef = xi - e;
        if (Math.abs(e) < g.sHold || (dir * e > 0 && (dir > 0 ? xi - st.mid < 0.13 : st.mid - xi < 0.055)))       // the heel gives less room than the toes
          this.lift(s, to, keep, dir, this.prep.T, this.prep.h); else if (this.t - t0 > 1.2) this.prep = null;
        return;
      }
      const { s, t0 } = this.prep, st = OTHER[s], leading = SGN[s] * mv > 0 && spread > 0.05;       // feet crossed: get the weight over the front foot first
      this.xiRef = S[st].mid + Math.sign(mv) * g.sPrep;
      const off = leading || !mv ? Math.abs(xi - S[st].mid) : Math.sign(mv) * (S[st].mid - xi);   // weight not yet over the other foot
      if (off < (leading ? g.sLead : mv < 0 ? g.sTrailB : g.sTrail)) { this.startStep(s, xi, w0, S, 0, mv); this.lunge = 0; this.prep = null; } else if (this.t - t0 > 0.9) this.prep = null;
      return;
    }
    if (this.stepT < 0.03) return;
    if (intent.lift) { this.prep = { ctl: true, s: intent.lift, keep: true, dir: 0, t0: this.t }; return; }
    if (!lunge && this.crouch < 0.5) {                    // walk: stand on one foot, bring the other one past it, change over
      const far = mv > 0 ? this.eye.gap > g.sNear : this.eye.back > 1.0, on = (s, to, dir) => { this.prep = { ctl: true, s, to, keep: false, dir, t0: this.t }; };
      if (Math.abs(mv) > 0.1) {
        const dir = Math.sign(mv), behind = spread * dir > 0 ? 'R' : 'L';       // the foot that is behind in the direction of travel
        if (far) on(behind, dir * (dir > 0 ? g.sStrF : g.sStrB), dir);
        else if (spread * dir < 0 && dir > 0) on('L', STANCE, dir);
        else if (Math.abs(spread) > 0.45) on(behind, -dir * 0.28, dir); else on(OTHER[behind], dir * STANCE, dir);     // close to the opponent: small steps, lead foot stays in front
        return;
      }
      if (Math.abs(spread - STANCE) > 0.16 && Math.abs(this.c.vx) < 0.5) { const s = spread < 0.1 ? 'L' : OTHER[this.lastStep]; on(s, SGN[s] * STANCE, SGN[s]); return; }
    }
    if (Math.abs(mv) > 0.1) { const wide = spread > STANCE + 0.02; this.prep = { s: !lunge && (mv > 0) === wide ? 'R' : 'L', t0: this.t }; }
    else if (Math.abs(spread - STANCE) > 0.16 && Math.abs(this.c.vx) < 0.5) this.prep = { s: OTHER[this.lastStep], t0: this.t };
  }
  // lift foot s and put it down `to` metres from the standing foot, or keep it in the air
  lift(s, to, keep, dir, T, h) {
    const { g } = this, a = this.b.point(FOOT[s], ORIGIN), st = this.S[OTHER[s]], x = keep ? clamp(a[0], st.mid - 0.25, st.mid + 0.25) : st.mid + to - 0.04;
    this.feet[s].swing = { ctl: true, keep, dir, t: 0, age: 0, T: keep ? 0.35 : T || Math.max(g.sTime, Math.abs(x - a[0]) / g.sFast), x0: a[0], y0: a[1], to: x, w: g.sW * g.sWalkW, mv: dir, h0: 0, lift: h || g.sLift }; this.lastStep = s; this.prep = null;
  }
  // balance on one foot: press on the heel or the ball so that the weight stays above it
  oneFoot(s, xi, S, lo, hi) {
    const { g } = this, w = this.feet[s].swing, st = S[OTHER[s]];
    if (!w.keep && w.t > g.sFree * w.T) return clamp(st.mid - w.dir * g.sOver, lo, hi);          // the other foot is arriving: let the weight travel
    const ref = st.mid + (w.keep ? 0 : w.dir * (w.dir > 0 ? g.sCarry : g.sCarryB)); return clamp(xi + g.bIcp * (xi - ref), lo, hi);
  }
  startStep(s, xi, w0, S, catching, mv = this.intent.move) {
    const { g } = this, T = catching ? g.cT : g.sT, a = this.b.point(FOOT[s], ORIGIN);
    const w = this.feet[s].swing = { t: 0, age: 0, T, x0: a[0], y0: a[1], to: a[0], w: catching ? g.cW : g.sW, catching, mv, lift: g.sLift }; this.lastStep = s;
    if (catching) { this.stumbleT = this.t; this.stumble = catching; }
    this.replan(s, xi, w0, S);
  }
  replan(s, xi, w0, S) {
    const { g } = this, w = this.feet[s].swing, { catching, mv } = w, st = S[OTHER[s]], p = this.heelUp[OTHER[s]] ? st.toe - 0.03 : st.mid - (catching ? 0 : mv * (mv < 0 ? g.sPressB : g.sPress)), sgn = SGN[s]; let to;
    const end = p + clamp((xi - p) * Math.exp(w0 * Math.max(0, w.T - w.t + (w.up ? 0 : 0.03) + Math.max(0, UNLOAD - w.age))), -0.75, 0.75);
    if (catching) to = end + catching * (sgn === catching ? g.cOut : g.cOut * 0.5);
    else if (sgn * mv > 0) to = clamp(end + sgn * STANCE * (mv < 0 ? g.sGainB : g.sGain), p - 0.74, p + 0.74);
    else to = p + sgn * STANCE;
    if (!catching && sgn * (to - p) < 0.2) to = p + sgn * 0.2;
    if (catching && w.t < 0.75 * w.T && this.learned) to = st.mid + this.decide(S, xi, w0, mv, catching)[4];
    if (w.t < 0.75 * w.T) w.to = clamp(to, p - 0.85, p + 0.85) - 0.04;
    return p;
  }
  // --- learned footwork: the same questions, answered by the network ------------------------
  // where the weight will be when the foot comes down, measured from the standing foot
  arrival(S, xi, w0, fall) {
    const { feet } = this, sw = SIDES.find((s) => feet[s].swing), w = sw && feet[sw].swing, st = sw ? OTHER[sw] : (S.L.mid - S.R.mid) * fall > 0 ? 'L' : 'R';
    const rest = Math.max(0, w ? w.T - w.t + (w.up ? 0 : 0.03) + Math.max(0, UNLOAD - w.age) : this.g.cT + 0.03 + UNLOAD), p = this.heelUp[st] ? S[st].toe - 0.03 : S[st].mid;
    return p + clamp((xi - p) * Math.exp(w0 * rest), -0.75, 0.75) - S[st].mid;
  }
  // what the network sees: where the feet and the weight are, how they move, and what is asked. `fall`: direction of a fall, or 0
  decide(S, xi, w0, mv, fall) {
    const { b, c, eye, feet } = this, sw = SIDES.find((s) => feet[s].swing), w = sw && feet[sw].swing;
    return footwork([(S.L.mid - xi) / 0.5, (S.R.mid - xi) / 0.5, c.vx, (c.y - 0.9) / 0.2, c.vy, Math.min(2, S.L.low / 0.1), Math.min(2, S.R.low / 0.1), mv,
      clamp(eye.gap - 1.5, -1.5, 1.5), clamp(eye.back - 1, -1, 1.5), this.crouch, this.lastStep === 'L' ? 1 : -1, Math.min(1, this.stepT / 0.3),
      sw === 'L' ? 1 : 0, sw === 'R' ? 1 : 0, w ? w.t / w.T : 0, w?.up ? 1 : 0, w ? (w.to - xi) / 0.5 : 0, w?.dir || 0, fall,
      w || fall ? this.arrival(S, xi, w0, fall) / 0.5 : 0, b.q[2 + B.chest], clamp(b.v[2 + B.chest] / 5, -2, 2), this.heelUp.L ? 1 : 0, this.heelUp.R ? 1 : 0,
      this.punch.L || this.punch.R ? 1 : 0, sw ? b.V[2 * FOOT[sw]] / 3 : 0]);
  }
  swingFoot(s, dt, S) {
    const w = this.feet[s].swing, p = this.b.point(FOOT[s], ORIGIN), { g } = this; w.age += dt;
    if (w.age < UNLOAD) { this.plant(s, S[s].low, this.g.bPlant * 0.3, this.heelUp[s]); return; }
    w.t += dt;
    if (S[s].low > 0.012) w.up = true; else if (!w.up) w.t = Math.min(w.t, 0.35 * w.T);   // the plan waits for real lift-off
    const u = Math.min(1, w.t / w.T), late = Math.max(0, w.t - w.T), k = u * u * (3 - 2 * u), dk = 6 * u * (1 - u) / w.T;
    // height is that of the lowest point of the foot, so pointed toes do not drag
    // walking: up first, then forward, so that the foot clears the floor before it travels
    const e = w.ctl && !w.keep ? g.sEarly : 0, m = clamp((u - e) / (1 - e), 0, 1), X = lerp(w.x0, w.to, m * m * (3 - 2 * m)), VX = (w.to - w.x0) * 6 * m * (1 - m) / (w.T * (1 - e)), kd = 2 * Math.sqrt(g.sK);
    const h0 = w.h0 || 0, H = w.keep ? 0.16 * k : h0 * (1 - k) + w.lift * 4 * u * (1 - u) - late * 0.6, VH = w.keep ? 0.16 * dk : w.up && u < 1 ? w.lift * 4 * (1 - 2 * u) / w.T - h0 * dk : 0;
    this.n.point(FOOT[s], ORIGIN, w.up ? g.sK * (X - p[0]) + kd * (VX - p[2]) : 0, 1.5 * g.sK * (H - S[s].low) + kd * (VH - p[3]), w.w);
    this.poseAngle(FOOT[s], 0, 400, 0.3);
    const there = !w.ctl || Math.abs(p[0] - w.to) < 0.12;         // brushing the floor half way is not a landing
    if (!w.keep && ((u > 0.6 && w.up && there && S[s].low < 0.006) || late > 0.15 || (!w.ctl && w.age > 0.65))) { this.feet[s].swing = null; this.stepT = 0; }
  }

  kickLeg(dt, S, xi, w0) {
    const K = this.kick, { b, n, g } = this, s = K.side, knee = K.type === 'knee', st = S[OTHER[s]]; K.t += dt;
    const p = b.point(FOOT[s], ORIGIN), tg = this.eye[K.aim] || this.eye.belly, th = b.q[2 + THIGH[s]];
    if (K.phase === 'shift') { if (K.t > 0.6) { this.kick = null; return; }      // never got the weight over the standing foot: no kick
      if (xi > st.mid + g.kGo) { K.phase = 'chamber'; K.t = 0; } return; }
    const high = knee ? 0 : K.aim === 'head' ? 0.4 : K.aim === 'leg' ? -0.7 : 0;
    if (K.phase === 'chamber') {
      this.poseAngle(THIGH[s], (knee ? g.nThigh : g.kThigh) + high, g.kChK, g.kChW); this.poseJoint(SHANK[s], knee ? -2.2 : g.kKnee, 400, g.kChW * 0.4);
      this.poseJoint(FOOT[s], knee ? -0.4 : 0.2, 300, 0.05);
      if (th > (knee ? g.nLift : g.kLift + high * 0.8) || K.t > 0.32) { K.phase = 'drive'; K.t = 0; } return;
    }
    if (K.phase === 'drive') {
      const part = knee ? THIGH[s] : FOOT[s], r = knee ? KNEE : BALL, f = b.point(part, r);
      let dx = tg[0] + 0.15 - f[0], dy = tg[1] + (knee ? g.nUp : g.kUp * Math.max(0, tg[0] - f[0])) - f[1];
      const d = Math.hypot(dx, dy) || 1, V = knee ? 10 : g.kV; dx /= d; dy /= d;
      n.point(part, r, g.kK * (V * dx - f[2]), g.kK * (V * dy - f[3]), knee ? g.nW : g.kW);
      this.poseJoint(knee ? SHANK[s] : FOOT[s], knee ? -2.2 : 0.1, 300, 0.05);
      const ext = Math.hypot(p[0] - b.q[0], p[1] - b.q[1]);
      if (K.hit || K.t > (knee ? 0.22 : 0.30) || (!knee && ext > 0.84)) { K.phase = 'back'; K.t = 0; } return;
    }
    this.poseAngle(THIGH[s], 0.9, 260, 0.6); this.poseJoint(SHANK[s], -1.4, 260, 0.3);
    if (K.t > g.kEnd) { this.kick = null; this.startStep(s, xi, w0, S, 0); }
  }

  // --- on the floor -----------------------------------------------------------------------
  fall() {                                     // forward: catch the floor with the hands. backward: tuck the chin and roll
    const n = this.n, front = this.b.q[2 + B.chest] < -0.3; n.begin([]); this.turn(0, 0, 60, 0.05);
    if (front && this.modeT > 0.12 && this.c.vy > -0.6) {   // landed: stop pushing, lie flat with the hands beside the chest
      this.poseJoint(B.chest, 0.1, 60, 0.2); this.poseJoint(B.head, 0.4, 150, 0.3);
      for (const s of SIDES) { this.poseJoint(UARM[s], 0.1, 60, 0.05); this.poseJoint(FARM[s], 1.5, 60, 0.05); this.poseJoint(THIGH[s], 0, 80, 0.2); this.poseJoint(SHANK[s], -0.3, 80, 0.1); this.poseJoint(FOOT[s], 0, 60, 0.05); }
      n.solve(3);
    } else {
    this.poseJoint(B.chest, front ? 0 : -0.5, 120, 0.5); this.poseJoint(B.head, front ? 0.5 : -0.6, 300, 0.6);
    for (const s of SIDES) { this.poseJoint(UARM[s], front ? 1.7 : 0.9, front ? 300 : 90, 0.3); this.poseJoint(FARM[s], front ? 0.5 : 1.3, front ? 200 : 90, 0.3); this.poseJoint(THIGH[s], 0.7, 60, 0.1); this.poseJoint(SHANK[s], -1.1, 60, 0.1); this.poseJoint(FOOT[s], 0, 60, 0.05); }
    n.solve(3); }
    if (this.modeT > 0.5 && Math.hypot(this.c.vx, this.c.vy) < 0.35 && this.drive > 0.5) this.setMode('rise');
  }
  rise(dt) {
    const { b, n, c, g } = this, S = { L: this.sole('L'), R: this.sole('R') };
    if (!this.stage) { const lean = b.q[2 + B.chest]; this.stage = lean > -1.1 && lean < 0.5 ? 'press' : 'A';     // already sitting up: just tuck and go
      this.gathered = false; this.stageT = 0; this.k = lean <= -1.1 ? 'v' : 'u'; this.tries = (this.tries || 0) + 1; }
    this.stageT += dt;
    const k = this.k, vary = 1 + 0.25 * Math.sin((this.tries - 1) * 2.4), kp = g[k + 'Kp'] * vary;   // a failed attempt is never repeated exactly
    const gather = this.stage === 'press' && !this.gathered;
    const planted = SIDES.filter((s) => S[s].low < 0.02), pts = gather ? [] : planted.flatMap((s) => this.footPoints(s));
    for (const p of b.pts) if (p.N > 15 && p.flesh.part !== 'foot') pts.push(p);
    n.begin(pts); this.poseJoint(B.head, 0, 150, 0.2); this.turn(0, 0, 80, 0.2);
    if (k === 'v') {                                   // face down: a forward roll. push up and pike (A), go over the shoulders (B), stay a ball (C) until sitting
      const lean = Math.atan2(Math.sin(b.q[2 + B.chest]), Math.cos(b.q[2 + B.chest])), a = 'v' + this.stage;
      this.poseJoint(B.head, -0.65, 200, 0.4); this.poseJoint(B.chest, g[a + 'Trunk'], kp, 0.6);
      for (const s of SIDES) { this.poseJoint(UARM[s], g[a + 'Arm'], kp * 2, 0.4); this.poseJoint(FARM[s], g[a + 'Elbow'], kp * 2, 0.4); this.poseJoint(THIGH[s], g[a + 'Hip'], kp, 0.5); this.poseJoint(SHANK[s], g[a + 'Knee'], kp, 0.5); this.poseJoint(FOOT[s], g[a + 'Ankle'], kp, 0.2); }
      n.solve(0.4);
      if (this.stage === 'A' && lean < -g.vPike) { this.stage = 'B'; this.stageT = 0; }
      if (this.stage !== 'C' && lean > 0.3) { this.stage = 'C'; this.stageT = 0; }
      if (this.stage === 'C' && lean < g.uSit) { this.k = 'u'; this.stage = 'press'; this.stageT = 0; }
      else if (this.stageT > (this.stage === 'C' ? 0.9 : 1.6)) this.stage = null;
      return;
    }
    if (this.stage !== 'press') {
      const a = k + this.stage; this.poseJoint(B.chest, g[a + 'Trunk'], kp, 0.5);
      for (const s of SIDES) { this.poseJoint(UARM[s], g[a + 'Arm'], kp, 0.4); this.poseJoint(FARM[s], g[a + 'Elbow'], kp, 0.4); this.poseJoint(THIGH[s], g[a + 'Hip'], kp, 1); this.poseJoint(SHANK[s], g[a + 'Knee'], kp, 1); this.poseJoint(FOOT[s], g[a + 'Ankle'], kp, 0.2); }
      n.solve(0.4); if (this.stageT > g[a + 'T'] * vary) { this.stage = { A: 'B', B: 'C', C: 'press' }[this.stage]; this.stageT = 0; }
      if (k === 'u' && b.q[2 + B.chest] < g.uSit) { this.stage = 'press'; this.stageT = 0; } return;   // sitting up: no need to rock any more
    }
    // gather: sit still, trunk folded, and draw the heels in before throwing the weight forward
    if (gather) {
      const knee = Math.max(b.q[2 + SHANK.L] - b.q[2 + THIGH.L], b.q[2 + SHANK.R] - b.q[2 + THIGH.R]), lean = b.q[2 + B.chest];
      n.com(clamp(-8 * c.vx, -6, 6), clamp(-6 * c.vy, -6, 6), 0.3, 0.3);
      this.poseAngle(B.chest, g.uGLean, 120, g.uLeanW); this.poseAngle(B.pelvis, g.uPel, 100, g.uPelW);
      for (const s of SIDES) { this.poseAngle(THIGH[s], g.uGHip, g.uTuckK, g.uTuck); this.poseJoint(SHANK[s], -2.55, g.uTuckK, g.uTuck); this.poseAngle(FOOT[s], 0.15, 150, 0.2); this.poseAngle(UARM[s], g.uGArm, 120, 0.4); this.poseJoint(FARM[s], g.uGElbow, 120, 0.3); }
      n.solve(0.4);
      if (knee < g.uKnee && lean < 0.2) { this.gathered = true; this.stageT = 0; } else if (lean > 0.9 || this.stageT > 1.5) this.stage = null;
      return;
    }
    // press: tuck the feet in, fold and reach forward so the weight rolls over the feet, then push the floor away
    const mid = (S.L.mid + S.R.mid) / 2, behind = mid - (c.x + 0.15 * c.vx), over = 1 - clamp(behind / g[k + 'Over'], 0, 1), tuck = 1 - over, kx = g[k + 'Kx'];
    n.com(clamp(kx * (mid + 0.03 - c.x) - 1.4 * Math.sqrt(kx) * c.vx, -20, 20), clamp(60 * (lerp(0.36, 0.78, over) - c.y) - 12 * c.vy, -9, 20), g[k + 'Com'], g[k + 'Com'] * lerp(0.1, 0.8, over));
    this.poseAngle(B.chest, lerp(-0.5, g[k + 'Lean'], tuck), 150, lerp(0.6, g[k + 'LeanW'], tuck));
    if (k === 'u') this.poseAngle(B.pelvis, g.uPel, 100, g.uPelW * tuck);
    for (const s of SIDES) {
      const far = c.x - S[s].mid > 0.3;             // feet trail far behind the hands: draw them in instead of standing on them
      if (S[s].low < 0.03 && !far) this.plant(s, S[s].low, 4, over < 0.6 && g[k + 'Heel'] > 0.3 ? 1 : 0);
      if (S[s].low < 0.03 && !far) this.poseAngle(SHANK[s], -0.55, 120, g[k + 'Shin'] * tuck);
      const pull = far ? 3 : g[k + 'Tuck'] * tuck, pk = far ? 200 : g[k + 'TuckK']; this.poseJoint(THIGH[s], 2.42, pk, pull); this.poseJoint(SHANK[s], -2.52, pk, pull + 0.01);
      if (S[s].low >= 0.03) this.poseAngle(FOOT[s], 0, 200, 0.3);
      // sitting: hands on the floor behind the back push the weight over the feet; then the arms swing forward
      const prop = k === 'u' && over < g.uPropTo;
      this.poseAngle(UARM[s], prop ? g.uProp : g[k + 'Arm'] + b.q[2 + B.chest], prop ? 300 : kp, 0.5); this.poseJoint(FARM[s], prop ? g.uPropEl : g[k + 'Elbow'], kp, 0.3);
    }
    n.solve(0.4);
    // close enough: the balance skill takes over, with catch-steps if needed
    const xi = c.x + c.vx * 0.25, lo = Math.min(S.L.heel, S.R.heel), hi = Math.max(S.L.toe, S.R.toe);
    if (planted.length && c.y > 0.5 && b.q[1] > 0.36 && xi > lo - 0.22 && xi < hi + 0.22 && Math.abs(b.q[2 + B.chest]) < 1.27) { this.setMode('stand'); this.crouch = 0.9; }
    else if (this.stageT > (planted.length ? 3 : 1.5) || (this.stageT > 0.6 && b.q[2 + B.chest] > 1)) this.stage = null;   // rolled back: try again
  }
}
