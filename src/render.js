// Ink-on-paper anatomical drawing of the simulation. Reads the physics, never changes it.
import { B, X, BONES, MUSCLES, FLESH } from './sim/anatomy.js';

const INK = '#1d1917', PAPER = '#e8dcc3', BONE = '#f6eed9';
export const TEAM = [
  { name: 'Shu', rest: [206, 128, 102], fire: [200, 34, 12], cloth: '#b3261a' },
  { name: 'Ao', rest: [118, 148, 176], fire: [14, 74, 158], cloth: '#1d4b84' },
];
const mix = (a, b, t) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(',')})`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// [origin bone, x, y, insertion bone, x, y, belly thickness, outward bow]  (sided names get L/R)
const DRAW = {
  iliopsoas: ['pelvis', 0.045, 0.10, 'thigh', 0.03, -0.12, 0.040, 0.02], gluteus: ['pelvis', -0.085, 0.09, 'thigh', -0.02, -0.15, 0.080, -0.035],
  hamstring: ['pelvis', -0.045, -0.02, 'shank', -0.028, -0.05, 0.055, -0.03], rectus: ['pelvis', 0.055, 0.05, 'shank', 0.040, -0.03, 0.042, 0.035],
  vastus: ['thigh', 0.030, -0.10, 'shank', 0.034, -0.02, 0.055, 0.018], gastroc: ['thigh', -0.028, -0.38, 'foot', -0.050, -0.015, 0.055, -0.028],
  soleus: ['shank', -0.018, -0.12, 'foot', -0.046, -0.02, 0.036, -0.012], tibialis: ['shank', 0.026, -0.05, 'foot', 0.060, -0.022, 0.026, 0.012],
  pectoral: ['chest', 0.085, 0.25, 'uarm', 0.018, -0.13, 0.075, 0.02], latissimus: ['chest', -0.075, 0.12, 'uarm', -0.015, -0.10, 0.060, -0.02],
  biceps: ['uarm', 0.020, -0.03, 'farm', 0.016, -0.045, 0.046, 0.016], brachialis: ['uarm', 0.014, -0.16, 'farm', 0.012, -0.03, 0.028, 0.01], triceps: ['uarm', -0.018, -0.03, 'farm', -0.022, 0.012, 0.046, -0.018],
  abdominals: ['chest', 0.090, 0.12, 'pelvis', 0.080, 0.02, 0.050, 0.012], erector: ['chest', -0.080, 0.30, 'pelvis', -0.070, 0.05, 0.045, -0.012],
  // these ride on the turning hips and chest: the last two entries say how far each end sits out to the side (m)
  serratus: ['chest', 0.070, 0.17, 'chest', -0.030, 0.30, 0.040, -0.010, 0.06, 'blade'], rhomboid: ['chest', -0.045, 0.40, 'chest', -0.060, 0.29, 0.030, -0.008, 0, 'blade'],
  oblique: ['chest', 0.045, 0.10, 'pelvis', 0.035, 0.09, 0.050, 0.010, 0.10, -0.10], hipRotator: ['pelvis', -0.055, 0.06, 'thigh', -0.012, -0.035, 0.035, -0.010, 0.04, 0],
  neckFlexor: ['chest', 0.035, 0.40, 'head', 0.030, 0.07, 0.030, 0.008], neckExtensor: ['chest', -0.050, 0.38, 'head', -0.050, 0.13, 0.040, -0.012],
};
const MU = MUSCLES.map((m) => { const base = DRAW[m.name] ? m.name : m.name.slice(0, -1), side = base === m.name ? '' : m.name.slice(-1), d = DRAW[base], id = (n) => B[n] ?? B[n + side]; return { side, a: id(d[0]), ar: [d[1], d[2]], b: id(d[3]), br: [d[4], d[5]], w: d[6], bow: d[7], oa: d[8] || 0, ob: d[9] || 0 }; });
// how far a part sitting `out` metres to one side has come forward because hips or chest are turned
const ride = (b, bone, side, out) => (!out ? 0 : out === 'blade' ? ride(b, bone, side, 0.18) + b.q[X['blade' + side]] : (side === 'R' ? -1 : 1) * out * Math.sin(b.q[bone === B.pelvis ? X.hipTurn : X.chestTurn]));

export class Renderer {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.cam = { x: 0, z: 1 }; this.fx = []; this.shake = 0; this.rib = [null, null]; this.skin = true; this.resize(); addEventListener('resize', () => this.resize()); }
  resize() {
    const r = Math.min(2, devicePixelRatio || 1); this.w = this.cv.clientWidth || innerWidth; this.h = this.cv.clientHeight || innerHeight; this.cv.width = this.w * r; this.cv.height = this.h * r; this.r = r; this.paint();
  }
  // static backdrop
  paint() {
    const c = this.back = document.createElement('canvas'); c.width = this.cv.width; c.height = this.cv.height; const g = c.getContext('2d'), W = c.width, H = c.height; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#ded0b2'); bg.addColorStop(0.55, PAPER); bg.addColorStop(1, '#d9caa9'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(178,58,34,.20)'; g.beginPath(); g.arc(W * 0.5, H * 0.40, H * 0.23, 0, 7); g.fill();
    for (const [y, a, amp, f] of [[0.56, 0.07, 0.13, 3.1], [0.64, 0.10, 0.09, 5.3]]) { g.fillStyle = `rgba(29,25,23,${a})`; g.beginPath(); g.moveTo(0, H); const o = rnd() * 9; for (let i = 0; i <= 90; i++) { const x = i / 90; g.lineTo(x * W, H * (y - amp * Math.abs(Math.sin(x * f + o) * Math.sin(x * f * 2.3 + o * 2)) - 0.006 * rnd())); } g.lineTo(W, H); g.fill(); }
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(80,55,30,${0.03 + 0.05 * rnd()})`; g.fillRect(rnd() * W, rnd() * H, 1 + 2 * rnd(), 1 + rnd()); }
  }
  hit(e) {
    const v = clamp(e.force / 6000, 0, 1); this.shake = Math.max(this.shake, v * 0.05);
    const n = 4 + Math.round(16 * v); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, sp = (0.6 + 4 * Math.random()) * (0.4 + v); this.fx.push({ k: 'ink', x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 1, r: 0.006 + 0.022 * Math.random() * (0.5 + v), t: 0, T: 0.35 + 0.4 * Math.random(), c: INK }); }
    this.fx.push({ k: 'ring', x: e.x, y: e.y, t: 0, T: 0.22, r: 0.10 + 0.35 * v });
    if (e.force > 900 && e.on >= 0) this.fx.push({ k: 'text', x: e.x, y: e.y + 0.18, t: 0, T: 1.0, s: (e.force / 1000).toFixed(1) + ' kN', z: 0.09 + 0.10 * v });
  }
  crackAt(x, y) { this.fx.push({ k: 'text', x, y: y + 0.3, t: 0, T: 1.6, s: 'fracture', z: 0.17, c: '#a11d10' }); }
  dust(x, F) { for (let i = 0; i < 5; i++) this.fx.push({ k: 'ink', x, y: 0.02, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 0.9, r: 0.012 + 0.02 * Math.random(), t: 0, T: 0.5, c: 'rgba(110,85,55,.45)' }); }

  draw(world, dt, side = 0) {        // side: shift the action right by this share of the screen
    const g = this.g, { f } = world, c = this.cam;
    let lo = Infinity, hi = -Infinity;             // frame whole bodies, so nobody lying down is cut off
    for (const F of f) for (const k of FLESH) for (const e of [k.a, k.b]) { const x = F.s * F.body.point(k.body, e)[0]; lo = Math.min(lo, x); hi = Math.max(hi, x); }
    const wantZ = clamp(this.w / (hi - lo + 0.7), this.h / 4.1, this.h / 2.75), half = this.w / 2 / wantZ, wantX = clamp((lo + hi) / 2, Math.min(0, -world.half - 0.5 + half), Math.max(0, world.half + 0.5 - half));
    const k = 1 - Math.exp(-dt * 4); if (c.z < 5) { c.z = wantZ; c.x = wantX; } c.z += (wantZ - c.z) * k; c.x += (wantX - c.x) * k; this.shake *= Math.exp(-dt * 9);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.back, 0, 0, this.cv.width, this.cv.height);
    const z = c.z * this.r, floor = this.h * 0.80 * this.r; g.setTransform(z, 0, 0, -z, this.cv.width * (0.5 + side) - c.x * z + (Math.random() - 0.5) * this.shake * z, floor + (Math.random() - 0.5) * this.shake * z);
    this.z = z; g.lineCap = g.lineJoin = 'round';
    this.stage(world); for (const p of world.props) this.prop(p);
    for (const x of f) { g.fillStyle = 'rgba(29,25,23,.16)'; g.beginPath(); g.ellipse(x.s * x.body.q[0], -0.035, 0.48, 0.035, 0, 0, 7); g.fill(); }
    const first = f[0].brain.kick || f[0].brain.punch.L || f[0].brain.punch.R ? 1 : 0;
    this.fighter(f[first], first, dt); this.fighter(f[1 - first], 1 - first, dt);
    this.effects(dt);
  }
  stage(w) {
    const g = this.g, H = w.half; g.fillStyle = '#b99a6b'; g.fillRect(-14, -3, 28, 3); g.fillStyle = 'rgba(29,25,23,.10)'; g.fillRect(-14, -3, 28, 2.88);
    g.strokeStyle = 'rgba(29,25,23,.75)'; g.lineWidth = 0.014; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke();
    g.strokeStyle = 'rgba(29,25,23,.28)'; g.lineWidth = 0.008; g.beginPath(); for (let i = -13; i <= 13; i++) { g.moveTo(i * 0.8, -0.12); g.lineTo(i * 0.8 * 1.5, -3); } g.moveTo(-14, -0.12); g.lineTo(14, -0.12); g.stroke();
    for (const s of [-1, 1]) { g.fillStyle = '#5b2a1c'; g.fillRect(s * (H + 0.11) - 0.11, 0, 0.22, 4.4); g.strokeStyle = INK; g.lineWidth = 0.012; g.strokeRect(s * (H + 0.11) - 0.11, -0.01, 0.22, 4.4); g.fillStyle = 'rgba(29,25,23,.10)'; g.fillRect(s > 0 ? H + 0.22 : -14, 0, 14 - H - 0.22, 5); }
    g.fillStyle = '#5b2a1c'; g.fillRect(-H - 0.5, 3.3, 2 * H + 1, 0.16); g.strokeRect(-H - 0.5, 3.3, 2 * H + 1, 0.16);
  }
  prop(p) {
    const g = this.g; if (p.pin) { g.strokeStyle = INK; g.lineWidth = 0.01; g.beginPath(); g.moveTo(p.pin.x, p.pin.y); g.lineTo(p.x, p.y + 0.16); g.stroke(); }
    g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.strokeStyle = INK; g.lineWidth = 0.012;
    if (p.kind === 'crate') { const h = p.caps[0].l[2] + 0.02; g.fillStyle = '#b58a52'; g.fillRect(-h, -h, 2 * h, 2 * h); g.strokeRect(-h, -h, 2 * h, 2 * h); g.lineWidth = 0.007; g.strokeRect(-h + 0.045, -h + 0.045, 2 * h - 0.09, 2 * h - 0.09); g.beginPath(); g.moveTo(-h + 0.045, -h + 0.045); g.lineTo(h - 0.045, h - 0.045); g.moveTo(-h / 3, -h + 0.045); g.lineTo(-h / 3, h - 0.045); g.moveTo(h / 3, -h + 0.045); g.lineTo(h / 3, h - 0.045); g.stroke(); }
    else if (p.kind === 'plank') { const l = p.caps[0].l[2]; g.fillStyle = '#b58a52'; g.fillRect(-l, -0.022, 2 * l, 0.044); g.lineWidth = 0.008; g.strokeRect(-l, -0.022, 2 * l, 0.044); }
    else { g.fillStyle = '#e9b26a'; g.beginPath(); g.ellipse(0, 0, 0.11, 0.17, 0, 0, 7); g.fill(); g.stroke(); g.lineWidth = 0.005; for (const y of [-0.09, -0.03, 0.03, 0.09]) { const r = 0.11 * Math.sqrt(1 - (y / 0.17) ** 2); g.beginPath(); g.moveTo(-r, y); g.lineTo(r, y); g.stroke(); } g.fillStyle = INK; g.fillRect(-0.05, 0.15, 0.1, 0.03); g.fillRect(-0.05, -0.18, 0.1, 0.03); }
    g.restore();
  }

  fighter(F, ti, dt) {
    const g = this.g, b = F.body, T = TEAM[ti]; g.save(); g.scale(F.s, 1);
    const far = (n) => n === 'R', layers = [['R', 'leg'], ['R', 'arm'], ['', ''], ['L', 'leg'], ['L', 'arm']];
    for (const [side, kind] of layers) {
      const caps = FLESH.filter((f) => f.side === side && (side === '' || f.limb.startsWith(kind)));
      if (this.skin && side) {                            // shoulders and hips that stick out when the trunk is turned
        const arm = kind === 'arm', bone = arm ? B.chest : B.pelvis, y = arm ? 0.36 : 0.02, p = b.point(bone, [0, y]), q = b.point(bone, [arm ? ride(b, bone, side, 'blade') : ride(b, bone, side, 0.09), y]);
        for (const [w, c] of [[0.018, INK], [0, far(side) ? '#cdb893' : '#e3cfab']]) { g.strokeStyle = c; g.lineWidth = (arm ? 0.12 : 0.17) + w; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0] + 1e-4, q[1]); g.stroke(); }
      }
      if (this.skin) {
        for (const pass of [0, 1]) for (const f of caps) {
          const p = b.point(f.body, f.a), q = b.point(f.body, f.b); g.strokeStyle = pass ? (far(side) ? '#cdb893' : '#e3cfab') : INK; g.lineWidth = 2 * f.r + (pass ? 0 : 0.018);
          g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0] + 1e-4, q[1]); g.stroke();
        }
        for (const f of caps) { const pain = clamp(F.pain[f.body] / 3500, 0, 0.75); if (pain > 0.08) { const p = b.point(f.body, f.a), q = b.point(f.body, f.b); g.strokeStyle = `rgba(178,30,14,${pain})`; g.lineWidth = 2 * f.r; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0] + 1e-4, q[1]); g.stroke(); } }
      }
      for (let i = 0; i < BONES.length; i++) { const n = BONES[i].name, sd = /[LR]$/.test(n) ? n.slice(-1) : ''; if (sd === side && (side === '' || (kind === 'arm') === /arm/.test(n))) this.bone(b, i, F.broken[i]); }
      if (side) this.girdle(b, side, kind, far(side));
      MU.forEach((m, i) => { if (m.side === side && (side === '' || (kind === 'arm') === /arm/.test(BONES[m.b].name))) this.muscle(b, m, b.act[i], F.bruise[i], T, far(side)); });
      if (side === '') this.head(F, T);
    }
    g.restore(); this.ribbon(F, ti, T, dt);
  }
  muscle(b, m, act, bruise, T, far) {
    const g = this.g, p = b.point(m.a, [m.ar[0] + ride(b, m.a, m.side, m.oa), m.ar[1]]), q = b.point(m.b, [m.br[0] + ride(b, m.b, m.side, m.ob), m.br[1]]), dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 0.01, nx = -dy / L, ny = dx / L;
    // `bow` pushes the belly to the body's front (+) or back (-) side; volume is roughly kept
    const c = b.R[2 * m.a], s = b.R[2 * m.a + 1], sg = Math.sign(nx * c + ny * s) * Math.sign(m.bow), bow = Math.abs(m.bow) * sg, w = m.w * (0.95 + 0.5 * act) * clamp(0.27 / L, 0.8, 1.4) * 0.5;
    const at = (t, o) => [p[0] + dx * t + nx * o, p[1] + dy * t + ny * o];
    const a1 = at(0.28, bow + w * 1.25), a2 = at(0.66, bow + w * 1.25), b1 = at(0.66, bow - w * 1.25), b2 = at(0.28, bow - w * 1.25);
    let col = T.rest.map((x, i) => x + (T.fire[i] - x) * clamp(act * 1.15, 0, 1)); col = col.map((x, i) => (x + ([58, 30, 62][i] - x) * bruise * 0.9) * (far ? 0.82 : 1));
    g.fillStyle = `rgb(${col.map(Math.round).join(',')})`; g.beginPath(); g.moveTo(p[0], p[1]); g.bezierCurveTo(...a1, ...a2, q[0], q[1]); g.bezierCurveTo(...b1, ...b2, p[0], p[1]); g.fill(); g.strokeStyle = 'rgba(29,25,23,.55)'; g.lineWidth = 0.0035; g.stroke();
    g.strokeStyle = `rgba(255,240,220,${0.16 + 0.3 * act})`; g.lineWidth = 0.003; const h1 = at(0.3, bow), h2 = at(0.68, bow); g.beginPath(); g.moveTo(p[0], p[1]); g.bezierCurveTo(...h1, ...h2, q[0], q[1]); g.stroke();
  }
  bone(b, i, broken) {
    const g = this.g, n = BONES[i].name.replace(/[LR]$/, ''); g.save(); g.translate(b.P[2 * i], b.P[2 * i + 1]); g.rotate(b.q[2 + i]); g.fillStyle = BONE; g.strokeStyle = INK;
    const shaft = (x0, y0, x1, y1, w, k) => { g.strokeStyle = INK; for (const [e, col] of [[0.009, INK], [0, BONE]]) { g.strokeStyle = g.fillStyle = col; g.lineWidth = w + e; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.beginPath(); g.arc(x0, y0, k + e / 2, 0, 7); g.arc(x1, y1, k + e / 2, 0, 7); g.fill(); } };
    if (n === 'thigh') shaft(0, -0.01, 0, -0.415, 0.024, 0.024);
    else if (n === 'shank') { shaft(-0.018, -0.05, -0.016, -0.40, 0.009, 0.008); shaft(0.004, -0.025, 0, -0.415, 0.021, 0.021); g.strokeStyle = INK; g.lineWidth = 0.005; g.beginPath(); g.ellipse(0.040, 0.012, 0.014, 0.020, 0, 0, 7); g.fillStyle = BONE; g.fill(); g.stroke(); }
    else if (n === 'uarm') shaft(0, -0.01, 0, -0.285, 0.018, 0.018);
    else if (n === 'farm') { shaft(-0.008, -0.01, -0.007, -0.255, 0.010, 0.009); shaft(0.008, -0.02, 0.009, -0.255, 0.010, 0.009); g.lineWidth = 0.007; g.fillStyle = BONE; g.strokeStyle = INK; g.beginPath(); g.roundRect(-0.035, -0.385, 0.075, 0.10, 0.03); g.fill(); g.stroke(); g.lineWidth = 0.004; g.beginPath(); for (const y of [-0.312, -0.334, -0.356]) { g.moveTo(0.002, y); g.lineTo(0.036, y); } g.stroke(); }
    else if (n === 'foot') { g.lineWidth = 0.006; g.beginPath(); g.moveTo(-0.062, -0.022); g.quadraticCurveTo(-0.07, -0.062, -0.04, -0.062); g.lineTo(0.17, -0.060); g.quadraticCurveTo(0.195, -0.052, 0.17, -0.038); g.quadraticCurveTo(0.07, -0.020, 0.025, 0.008); g.quadraticCurveTo(-0.02, 0.012, -0.062, -0.022); g.fill(); g.stroke(); g.lineWidth = 0.003; g.beginPath(); g.moveTo(0.13, -0.058); g.lineTo(0.125, -0.034); g.moveTo(0.07, -0.058); g.lineTo(0.06, -0.022); g.stroke(); }
    else if (n === 'pelvis') { g.lineWidth = 0.007; g.beginPath(); g.moveTo(-0.075, 0.13); g.quadraticCurveTo(-0.10, 0.05, -0.045, -0.01); g.quadraticCurveTo(-0.03, -0.05, 0.015, -0.045); g.quadraticCurveTo(0.055, -0.02, 0.05, 0.02); g.quadraticCurveTo(0.085, 0.09, 0.055, 0.12); g.quadraticCurveTo(0, 0.09, -0.075, 0.13); g.fill(); g.stroke(); this.spine(-0.035, 0.09, -0.03, 0.15, 2); }
    else if (n === 'chest') { this.spine(-0.035, 0.0, -0.03, 0.46, 13); g.lineWidth = 0.009; g.strokeStyle = INK; for (const [w, col] of [[0.017, INK], [0.010, BONE]]) { g.lineWidth = w; g.strokeStyle = col; for (let k = 0; k < 7; k++) { const y = 0.36 - k * 0.036, r = 0.075 + 0.028 * Math.sin((k + 1) / 7 * 2.6); g.beginPath(); g.moveTo(-0.045, y); g.bezierCurveTo(-0.115, y - 0.02, -0.02, y - 0.075, r, y - 0.035); g.stroke(); } } g.fillStyle = BONE; g.strokeStyle = INK; g.lineWidth = 0.006; g.beginPath(); g.moveTo(0.082, 0.335); g.lineTo(0.105, 0.16); g.lineTo(0.088, 0.15); g.lineTo(0.066, 0.33); g.closePath(); g.fill(); g.stroke(); }
    if (broken) { const y = n === 'chest' ? 0.24 : n === 'head' ? 0.18 : n === 'pelvis' ? 0.05 : n === 'foot' ? -0.04 : -0.2; g.strokeStyle = '#b3170a'; g.lineWidth = 0.012; g.beginPath(); g.moveTo(-0.045, y + 0.02); g.lineTo(-0.012, y - 0.014); g.lineTo(0.012, y + 0.016); g.lineTo(0.045, y - 0.02); g.stroke(); }
    g.restore();
  }
  // hip wing, shoulder blade and collarbone of one side, wherever the turn of the trunk has taken them
  girdle(b, side, kind, far) {
    const g = this.g, i = kind === 'arm' ? B.chest : B.pelvis; g.save(); g.translate(b.P[2 * i], b.P[2 * i + 1]); g.rotate(b.q[2 + i]); g.fillStyle = far ? '#ddd0b4' : BONE; g.strokeStyle = INK; g.lineWidth = 0.006; g.beginPath();
    if (kind === 'arm') { const x = ride(b, i, side, 'blade') + 0.01; g.moveTo(x + 0.004, 0.385); g.lineTo(x - 0.075, 0.405); g.quadraticCurveTo(x - 0.088, 0.33, x - 0.062, 0.235); g.quadraticCurveTo(x - 0.03, 0.30, x + 0.004, 0.36); g.closePath(); g.fill(); g.stroke();
      for (const [w, c] of [[0.020, INK], [0.011, g.fillStyle]]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(0.070, 0.345); g.quadraticCurveTo((x + 0.07) / 2, 0.42, x, 0.40); g.stroke(); } }
    else { const x = ride(b, i, side, 0.09); g.moveTo(x - 0.012, -0.028); g.quadraticCurveTo(x - 0.085, 0.03, x - 0.072, 0.115); g.quadraticCurveTo(x - 0.01, 0.155, x + 0.058, 0.108); g.quadraticCurveTo(x + 0.055, 0.05, x + 0.026, 0.022); g.quadraticCurveTo(x + 0.03, -0.03, x - 0.012, -0.028); g.fill(); g.stroke(); g.beginPath(); g.arc(x, 0, 0.022, 0, 7); g.stroke(); }
    g.restore();
  }
  spine(x0, y0, x1, y1, n) { const g = this.g; g.fillStyle = BONE; g.strokeStyle = INK; g.lineWidth = 0.004; for (let k = 0; k <= n; k++) { const t = k / n, x = x0 + (x1 - x0) * t + 0.012 * Math.sin(t * 6.28), y = y0 + (y1 - y0) * t; g.beginPath(); g.roundRect(x - 0.017, y - 0.012, 0.034, 0.024, 0.006); g.fill(); g.stroke(); } }
  head(F, T) {
    const g = this.g, b = F.body, i = B.head; g.save(); g.translate(b.P[2 * i], b.P[2 * i + 1]); g.rotate(b.q[2 + i]); this.spine(-0.022, 0.0, -0.016, 0.07, 3);
    g.fillStyle = BONE; g.strokeStyle = INK; g.lineWidth = 0.008; g.beginPath(); g.moveTo(0.075, 0.115); g.quadraticCurveTo(0.098, 0.15, 0.090, 0.19); g.quadraticCurveTo(0.085, 0.272, 0.005, 0.272); g.quadraticCurveTo(-0.082, 0.268, -0.080, 0.185); g.quadraticCurveTo(-0.076, 0.125, -0.030, 0.105); g.lineTo(0.0, 0.10); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-0.018, 0.115); g.lineTo(0.004, 0.066); g.quadraticCurveTo(0.055, 0.044, 0.080, 0.062); g.lineTo(0.082, 0.092); g.lineTo(0.02, 0.10); g.closePath(); g.fill(); g.stroke();
    g.lineWidth = 0.004; g.beginPath(); g.moveTo(0.03, 0.100); g.lineTo(0.084, 0.100); for (const x of [0.045, 0.058, 0.071]) { g.moveTo(x, 0.112); g.lineTo(x, 0.084); } g.stroke();
    g.fillStyle = INK; g.beginPath(); g.ellipse(0.058, 0.170, 0.019, 0.022, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(0.088, 0.142); g.lineTo(0.074, 0.125); g.lineTo(0.090, 0.122); g.fill();
    if (!F.out) { g.fillStyle = mix([90, 80, 70], T.fire, F.aware); g.beginPath(); g.arc(0.062, 0.170, 0.008, 0, 7); g.fill(); }
    g.strokeStyle = T.cloth; g.lineWidth = 0.028; g.beginPath(); g.moveTo(0.088, 0.212); g.quadraticCurveTo(0, 0.235, -0.080, 0.200); g.stroke(); g.restore();
  }
  // headband tails: a little rope simulation driven by the real head motion
  ribbon(F, ti, T, dt) {
    const g = this.g, h = F.body.point(B.head, [-0.082, 0.200]), x = F.s * h[0], y = h[1], N = 7, L = 0.055; let R = this.rib[ti];
    if (!R || Math.hypot(R[0].x - x, R[0].y - y) > 1) R = this.rib[ti] = Array.from({ length: N }, (_, i) => ({ x: x - F.s * L * i, y, px: x - F.s * L * i, py: y }));
    const n = 4, d = Math.min(dt, 0.033) / n; for (let k = 0; k < n; k++) { for (const p of R) { const vx = (p.x - p.px) * 0.985, vy = (p.y - p.py) * 0.985; p.px = p.x; p.py = p.y; p.x += vx; p.y += vy - 5 * d * d; } R[0].x = x; R[0].y = y; for (let it = 0; it < 4; it++) for (let i = 1; i < N; i++) { const a = R[i - 1], b = R[i], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1e-6, e = (l - L) / l; if (i === 1) { b.x -= dx * e; b.y -= dy * e; } else { a.x += dx * e / 2; a.y += dy * e / 2; b.x -= dx * e / 2; b.y -= dy * e / 2; } if (b.y < 0.01) b.y = 0.01; } }
    for (const [w, c] of [[0.032, INK], [0.021, T.cloth]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(R[0].x, R[0].y); for (let i = 1; i < N - 1; i++) g.quadraticCurveTo(R[i].x, R[i].y, (R[i].x + R[i + 1].x) / 2, (R[i].y + R[i + 1].y) / 2); g.stroke(); }
  }
  effects(dt) {
    const g = this.g; this.fx = this.fx.filter((p) => (p.t += dt) < p.T);
    for (const p of this.fx) { const a = 1 - p.t / p.T;
      if (p.k === 'ink') { p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y = Math.max(0.005, p.y + p.vy * dt); g.globalAlpha = a; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r * (0.5 + a / 2), 0, 7); g.fill(); }
      else if (p.k === 'ring') { g.globalAlpha = a * 0.8; g.strokeStyle = INK; g.lineWidth = 0.03 * a; g.beginPath(); g.arc(p.x, p.y, p.r * (1 - a * a * 0.8), 0, 7); g.stroke(); }
      else { g.save(); g.translate(p.x, p.y + 0.35 * (1 - a)); g.scale(0.01, -0.01); g.globalAlpha = Math.min(1, a * 2); const z = p.z * 100; g.font = `italic 700 ${z}px "Iowan Old Style", Palatino, Georgia, serif`; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = z * 0.22; g.strokeStyle = PAPER; g.strokeText(p.s, 0, 0); g.fillStyle = p.c || INK; g.fillText(p.s, 0, 0); g.restore(); }
      g.globalAlpha = 1; }
  }
}
