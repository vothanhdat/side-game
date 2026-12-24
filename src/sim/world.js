// Two fighters, loose props, contact between everything, injuries, and the rules of a bout.
import { FLESH, BONES, MUSCLES, BONE_STRENGTH, B, X, baseName } from './anatomy.js';
import { Body, G, NM } from './body.js';
import { Brain } from './brain.js';

export const DT = 1 / 1200, CTRL = 5;           // physics at 1200 Hz, nerves at 240 Hz
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// closest points of two segments (2D); returns [s, t]
function closest(ax, ay, bx, by, cx, cy, dx, dy, out) {
  const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy, wx = ax - cx, wy = ay - cy;
  const a = ux * ux + uy * uy, e = vx * vx + vy * vy, f = vx * wx + vy * wy; let s = 0, t = 0;
  if (a < 1e-9 && e < 1e-9) { /* two points */ }
  else if (a < 1e-9) t = clamp(f / e, 0, 1);
  else {
    const c = ux * wx + uy * wy;
    if (e < 1e-9) s = clamp(-c / a, 0, 1);
    else {
      const b = ux * vx + uy * vy, den = a * e - b * b;
      s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0.5;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  out[0] = s; out[1] = t; return out;
}

export class Fighter {
  constructor(x, facing, genome) {
    this.body = new Body(x, facing); this.brain = new Brain(this.body, genome); this.s = facing;
    const b = this.body, set = (n, a) => { b.q[2 + B[n]] = a; };
    b.q[1] = 0.88; set('thighL', 0.55); set('shankL', 0.12); set('thighR', -0.10); set('shankR', -0.60); b.q[X.hipTurn] = 0.4; b.q[X.chestTurn] = 0.5;
    set('uarmL', 0.7); set('farmL', 2.6); set('uarmR', 0.4); set('farmR', 2.6); b.kinematics();
    this.fatigue = new Float64Array(NM);        // 0 fresh .. 1 exhausted
    this.bruise = new Float64Array(NM);         // 0 healthy .. 1 useless
    this.bone = new Float64Array(BONES.length).fill(1); // 1 intact .. 0 broken
    this.broken = new Uint8Array(BONES.length);
    this.aware = 1; this.concussion = 0; this.breath = 1; this.down = 0; this.out = false;
    this.pain = new Float64Array(BONES.length);  // recent force per bone, for drawing
    this.caps = FLESH.map((f) => ({ f, ax: 0, ay: 0, bx: 0, by: 0 }));
  }
  updateCaps() {                                // flesh in world coordinates
    const b = this.body, p = [0, 0, 0, 0];
    for (const c of this.caps) { b.point(c.f.body, c.f.a, p); c.ax = this.s * p[0]; c.ay = p[1]; b.point(c.f.body, c.f.b, p); c.bx = this.s * p[0]; c.by = p[1]; }
  }
  strikingLimb() {                              // limbs that currently sweep into the opponent's space
    const o = {}, br = this.brain;
    if (br.punch.L && br.punch.L.phase !== 'load') o.armL = 1; if (br.punch.R && br.punch.R.phase !== 'load') o.armR = 1;
    if (br.kick && br.kick.phase !== 'shift') o['leg' + br.kick.side] = 1;
    if (br.intent.guard) o.armL = o.armR = 1;
    return o;
  }
  // Tissue takes `F` newtons for dt seconds on flesh f.
  hurt(f, F, dt) {
    const i = f.body; this.pain[i] = Math.max(this.pain[i], F);
    if (F < 250) return;
    if (f.part === 'chest' || f.part === 'belly') this.breath = Math.max(0, this.breath - Math.max(0, F - 500) * dt * (f.part === 'belly' ? 0.005 : 0.003));
    const lim = BONE_STRENGTH[baseName(BONES[i].name)], x = F / lim;
    if (x > 0.45) { this.bone[i] = Math.max(0, this.bone[i] - dt * 28 * x ** 4); if (this.bone[i] === 0 && !this.broken[i]) { this.broken[i] = 1; this.onBreak?.(i); } }
    const d = Math.max(0, F - 500) * dt * (f.part === 'head' ? 0.001 : 0.0032);
    if (d > 0) for (let m = 0; m < NM; m++) if (MUSCLES[m].via.some((v) => v.b === i || v.p === i)) this.bruise[m] = Math.min(0.75, this.bruise[m] + d * (MUSCLES[m].via[0].b === i ? 1 : 0.4));
  }
  shake(dt) {                                   // brain injury follows how violently the skull is really accelerated
    const v = this.body.point(B.head, BONES[B.head].com), h = this.headV ??= [v[2], v[3], 0, 0], k = dt / 0.003;
    h[2] += ((v[2] - h[0]) / dt - h[2]) * k; h[3] += ((v[3] - h[1]) / dt - h[3]) * k; h[0] = v[2]; h[1] = v[3];
    const g = (this.headG = Math.hypot(h[2], h[3]) / G) - 7;
    if (g > 0) { const d = g ** 1.25 * dt * 0.6; this.aware = Math.max(0, this.aware - d); this.concussion = Math.min(1, this.concussion + d * 0.35); }
  }
  think(dt, eye) {
    const b = this.body;
    let work = 0;
    for (let m = 0; m < NM; m++) {
      const a = b.act[m]; work += a * a;
      this.fatigue[m] = clamp(this.fatigue[m] + dt * (0.07 * a * a * a - (0.05 + 0.10 * this.breath) * this.fatigue[m] * (1 - a)), 0, 1);
      let s = (1 - 0.45 * this.fatigue[m]) * (1 - this.bruise[m]);
      for (const v of MUSCLES[m].via) if (this.broken[v.b]) s *= 0.4;
      b.strength[m] = s * (0.75 + 0.25 * this.breath);
    }
    this.breath = clamp(this.breath + dt * (0.055 - 0.010 * work), 0, 1);
    const cap = 1 - 0.55 * this.concussion;
    this.aware = Math.min(cap, this.aware + dt * (this.out ? 0.07 : 0.035));
    if (this.aware < 0.10) this.out = true; else if (this.out && this.aware > Math.min(0.38, cap - 0.02)) this.out = false;
    this.brain.drive = this.out ? 0 : clamp(0.55 + this.aware * 0.6, 0, 1);
    for (let i = 0; i < BONES.length; i++) this.pain[i] *= Math.exp(-dt * 5);
    this.brain.update(dt, eye);
  }
  get health() { return clamp(1 - this.concussion * 0.6 - this.bruise.reduce((a, b) => a + b, 0) / NM * 1.2, 0, 1); }
}

// Loose rigid body made of capsules
export class Prop {
  constructor(kind, x, y, caps, m, I, tough = Infinity) { Object.assign(this, { kind, x, y, a: 0, vx: 0, vy: 0, w: 0, m, I, tough, fx: 0, fy: 0, t: 0, strain: 0, pin: null }); this.caps = caps.map((c) => ({ l: c, f: { r: c[4], k: 3e4, part: 'prop' }, ax: 0, ay: 0, bx: 0, by: 0 })); this.updateCaps(); }
  updateCaps() { const c = Math.cos(this.a), s = Math.sin(this.a); for (const k of this.caps) { const l = k.l; k.ax = this.x + c * l[0] - s * l[1]; k.ay = this.y + s * l[0] + c * l[1]; k.bx = this.x + c * l[2] - s * l[3]; k.by = this.y + s * l[2] + c * l[3]; } }
  force(px, py, fx, fy) { this.fx += fx; this.fy += fy; this.t += (px - this.x) * fy - (py - this.y) * fx; }
  vel(px, py) { return [this.vx - this.w * (py - this.y), this.vy + this.w * (px - this.x)]; }
}
export const crate = (x, y, h = 0.2) => new Prop('crate', x, y, [[-h, -h, h, -h, 0.02], [h, -h, h, h, 0.02], [h, h, -h, h, 0.02], [-h, h, -h, -h, 0.02]], 9, 9 * h * h * 0.9, 1900);
const plank = (x, y, a, l) => { const p = new Prop('plank', x, y, [[-l, 0, l, 0, 0.022]], 1.6, 1.6 * l * l / 3 + 0.002); p.a = a; return p; };
export const lantern = (x, top, len) => { const p = new Prop('lantern', x, top - len, [[0, -0.08, 0, 0.08, 0.10]], 1.5, 0.012); p.pin = { x, y: top, len }; return p; };

export class World {
  constructor({ genomes = [], gap = 1.5, props = true, half = 5.2 } = {}) {
    this.half = half; this.t = 0; this.tick = 0; this.events = []; this.contacts = new Map(); this.friction = 0.95;
    this.f = [new Fighter(-gap / 2, 1, genomes[0]), new Fighter(gap / 2, -1, genomes[1])];
    this.f.forEach((f, i) => { f.onBreak = (b) => this.events.push({ type: 'break', who: i, bone: b, t: this.t }); f.updateCaps(); });
    this.props = props ? [crate(-4.92, 0.22), crate(-4.46, 0.22), crate(-4.70, 0.66), crate(4.90, 0.22), crate(4.88, 0.66), crate(4.44, 0.22, 0.2), lantern(-3.1, 3.3, 1.32), lantern(3.1, 3.3, 1.32)] : [];
    this.tmp = [0, 0]; this.over = null;
  }
  // what fighter i sees of the other, in its own coordinates
  eye(i) {
    const me = this.f[i], o = this.f[1 - i], q = me.s * o.s, p = o.body, pt = (b, r) => { const v = p.point(b, r); return [v[0] * q, v[1], v[2] * q, v[3]]; };
    const lead = pt(B.thighL, [0, -0.3]), rear = pt(B.thighR, [0, -0.3]);
    // free floor behind me, up to the wall or whatever stands in the way
    const x = me.s * me.body.q[0]; let back = this.half + me.body.q[0];
    for (const pr of this.props) { const d = me.s * (x - pr.x) - 0.25; if (pr.y < 1.2 && d > -0.25) back = Math.min(back, d); }
    return { back, head: pt(B.head, [0.02, 0.15]), chest: pt(B.chest, [0, 0.2]), belly: pt(B.pelvis, [0, 0.12]), leg: lead[0] < rear[0] ? lead : rear, gap: q * p.q[0] - me.body.q[0] };
  }
  step() {
    const { f } = this;
    if (this.tick % CTRL === 0) { const e = [this.eye(0), this.eye(1)]; f[0].think(DT * CTRL, e[0]); f[1].think(DT * CTRL, e[1]); }
    this.collide();
    for (const x of f) { x.body.step(DT, x.s > 0 ? [-this.half, this.half] : [-this.half, this.half], this.friction); x.updateCaps(); }
    for (const x of f) for (const p of x.body.pts) if (p.N > 600 && p.flesh.part !== 'foot') x.hurt(p.flesh, p.N * (p.flesh.part === 'head' ? 0.6 : 0.45), DT);   // a mat spreads the load
    f[0].shake(DT); f[1].shake(DT);
    this.moveProps();
    if (!Number.isFinite(f[0].body.q[0] + f[1].body.q[0])) throw new Error('simulation blew up at t=' + this.t);
    this.tick++; this.t += DT;
  }
  collide() {
    const [a, b] = this.f;
    if (Math.abs(a.s * a.body.q[0] - b.s * b.body.q[0]) < 2.4) {
      const sa = a.strikingLimb(), sb = b.strikingLimb();
      const lying = a.brain.mode !== 'stand' || b.brain.mode !== 'stand';
      for (const ca of a.caps) for (const cb of b.caps) {
        // Side view: idle limbs pass beside each other in depth. A striking limb is in line with the
        // legs, but it gets past the arms unless they are guarding or striking too.
        if (ca.f.limb && cb.f.limb && !lying) { const x = sa[ca.f.limb], y = sb[cb.f.limb]; if (!x && !y) continue; if ((!x && ca.f.limb < 'l') || (!y && cb.f.limb < 'l')) continue; }
        this.touch(ca, cb, a, b);
      }
    }
    const P = this.props;
    for (let i = 0; i < P.length; i++) {
      for (const x of this.f) if (Math.abs(x.s * x.body.q[0] - P[i].x) < 1.8) for (const c of x.caps) for (const k of P[i].caps) this.touch(c, k, x, P[i]);
      for (let j = i + 1; j < P.length; j++) if ((P[i].x - P[j].x) ** 2 + (P[i].y - P[j].y) ** 2 < 0.7) for (const c of P[i].caps) for (const k of P[j].caps) this.touch(c, k, P[i], P[j]);
    }
    for (const [key, c] of this.contacts) if (c.tick !== this.tick) { this.contacts.delete(key); this.report(c); }
  }
  touch(ca, cb, A, C) {
    const R = ca.f.r + cb.f.r;
    if (Math.min(ca.ax, ca.bx) - R > Math.max(cb.ax, cb.bx) || Math.max(ca.ax, ca.bx) + R < Math.min(cb.ax, cb.bx) || Math.min(ca.ay, ca.by) - R > Math.max(cb.ay, cb.by) || Math.max(ca.ay, ca.by) + R < Math.min(cb.ay, cb.by)) return;
    const [s, t] = closest(ca.ax, ca.ay, ca.bx, ca.by, cb.ax, cb.ay, cb.bx, cb.by, this.tmp);
    const px = ca.ax + s * (ca.bx - ca.ax), py = ca.ay + s * (ca.by - ca.ay), qx = cb.ax + t * (cb.bx - cb.ax), qy = cb.ay + t * (cb.by - cb.ay);
    let nx = px - qx, ny = py - qy; const d = Math.hypot(nx, ny); if (d >= R) return;
    if (d < 1e-6) { nx = 0; ny = 1; } else { nx /= d; ny /= d; }
    const x = qx + nx * (cb.f.r - (R - d) / 2), y = qy + ny * (cb.f.r - (R - d) / 2);
    const va = this.velAt(A, ca, x, y), vb = this.velAt(C, cb, x, y), rvx = va[0] - vb[0], rvy = va[1] - vb[1], vn = rvx * nx + rvy * ny;
    const k = ca.f.k * cb.f.k / (ca.f.k + cb.f.k), pen = Math.min(R - d, 0.09);
    const N = clamp(k * pen * (1 - 0.22 * clamp(vn, -9, 4)), 0, 14000); if (N <= 0) return;   // Hunt-Crossley flesh
    const vt = -rvx * ny + rvy * nx, T = -clamp(vt * 60, -0.35 * N, 0.35 * N);
    const fx = N * nx - T * ny, fy = N * ny + T * nx;
    this.push(A, ca, x, y, fx, fy); this.push(C, cb, x, y, -fx, -fy);
    if (A.hurt) A.hurt(ca.f, N, DT); if (C.hurt) C.hurt(cb.f, N, DT);
    if (C.strain !== undefined && N > C.tough) C.strain += (N / C.tough) * DT * 200; if (A.strain !== undefined && N > A.tough) A.strain += (N / A.tough) * DT * 200;
    // remember the collision so it can be reported as one hit with its peak force
    const key = this.idOf(A) * 1e6 + this.idOf(C) * 1e3 + (ca.f.i ?? 50) * 30 + (cb.f.i ?? 50);
    let c = this.contacts.get(key);
    if (!c) this.contacts.set(key, c = { A, C, fa: ca.f, fc: cb.f, peak: 0, J: 0, speed: -vn, va: Math.hypot(...va), vc: Math.hypot(...vb), t0: this.t, x, y, told: false });
    c.tick = this.tick; c.J += N * DT; if (N > c.peak) { c.peak = N; c.x = x; c.y = y; c.nx = nx; c.ny = ny; } else if (!c.told && N < c.peak * 0.7) this.report(c);
  }
  idOf(o) { const i = this.f.indexOf(o); return i >= 0 ? i : 2 + this.props.indexOf(o); }
  report(c) {
    if (c.told || c.peak < 350) return; c.told = true;
    const ia = this.f.indexOf(c.A), ic = this.f.indexOf(c.C);
    // the faster part is the one that struck
    const e = { type: 'hit', t: this.t, x: c.x, y: c.y, nx: c.nx, ny: c.ny, force: c.peak, impulse: c.J, speed: c.speed };
    if (ia >= 0 && ic >= 0) { const aHits = c.va >= c.vc; Object.assign(e, { by: aHits ? ia : ic, on: aHits ? ic : ia, with: (aHits ? c.fa : c.fc).part, part: (aHits ? c.fc : c.fa).part, limb: (aHits ? c.fa : c.fc).limb }); const br = this.f[e.by].brain; for (const s of ['L', 'R']) if (e.limb === 'arm' + s && br.punch[s]) br.punch[s].hit = true; if (br.kick && e.limb === 'leg' + br.kick.side && c.peak > 600) br.kick.hit = true; }
    else Object.assign(e, { by: ia, on: -1, with: c.fa.part, part: 'prop' });
    // a foot pressing on somebody is one hit, not hundreds: the same pair speaks again only after a pause, or when it lands clearly harder
    const id = `${e.by}${e.limb || e.with}>${e.on}${e.part}`, told = this.lastHit ??= new Map(), old = told.get(id), again = old && this.t - old.t < 0.15 && e.force < 1.3 * old.force;
    told.set(id, { t: this.t, force: again ? old.force : e.force }); if (again) return;
    this.events.push(e);
  }
  velAt(o, c, x, y) {
    if (!o.body) return o.vel(x, y);
    const b = o.body, i = c.f.body, w = b.v[2 + i], lx = o.s * x - b.P[2 * i], ly = y - b.P[2 * i + 1];
    return [o.s * (b.V[2 * i] - w * ly), b.V[2 * i + 1] + w * lx];
  }
  push(o, c, x, y, fx, fy) { if (o.body) o.body.applyForceAt(c.f.body, o.s * x, y, o.s * fx, fy); else o.force(x, y, fx, fy); }
  moveProps() {
    const add = [];
    for (const p of this.props) {
      for (const c of p.caps) for (const [x, y] of [[c.ax, c.ay], [c.bx, c.by]]) {
        const n = c.f.r - y;
        if (n > 0) { const v = p.vel(x, 0), N = Math.max(0, 2.5e4 * n - 260 * v[1]); p.force(x, 0, clamp(-v[0] * 200, -0.5 * N, 0.5 * N), N); }
        const wl = Math.max(-this.half + c.f.r - x, x - this.half + c.f.r); if (wl > 0) p.force(x, y, (x < 0 ? 1 : -1) * 2.5e4 * wl - 200 * p.vel(x, y)[0], 0);
      }
      if (p.pin) { const dx = p.x - p.pin.x, dy = p.y + 0.18 - p.pin.y, l = Math.hypot(dx, dy) || 1; if (l > p.pin.len - 0.18) { const v = p.vel(p.x, p.y + 0.18), T = -(6e3 * (l - p.pin.len + 0.18) + 25 * (v[0] * dx + v[1] * dy) / l); p.force(p.x, p.y + 0.18, T * dx / l, T * dy / l); } p.fx -= 0.25 * p.vx; p.t -= 0.02 * p.w; }
      p.vx += DT * p.fx / p.m; p.vy += DT * (p.fy / p.m - G); p.w += DT * p.t / p.I;
      p.x += DT * p.vx; p.y += DT * p.vy; p.a += DT * p.w; p.fx = p.fy = p.t = 0; p.updateCaps();
      if (p.strain > 1 && p.kind === 'crate') { p.dead = true; for (const c of p.caps) { const q = plank((c.ax + c.bx) / 2, (c.ay + c.by) / 2, Math.atan2(c.by - c.ay, c.bx - c.ax), 0.17); const v = p.vel(q.x, q.y); q.vx = v[0]; q.vy = v[1]; q.w = p.w; add.push(q); } this.events.push({ type: 'smash', x: p.x, y: p.y, t: this.t }); }
    }
    if (add.length) { this.props = this.props.filter((p) => !p.dead).concat(add); }
  }
  // Ten-count rule, checked once per frame.
  referee(dt) {
    if (this.over) return;
    this.f.forEach((f, i) => {
      const up = f.brain.mode === 'stand'; f.down = up ? 0 : f.down + dt;
      if (f.down > 10) this.over = { loser: i, how: f.out ? 'KO' : 'count' };
    });
    if (this.f[0].down > 10 && this.f[1].down > 10) this.over = { loser: -1, how: 'double' };
  }
}
