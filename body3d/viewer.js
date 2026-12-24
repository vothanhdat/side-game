// Look at the 3D body and move its joints by hand. Drawn with plain WebGL, no libraries.
// What is drawn are the same capsules the physics will use.
import { BONES, JOINTS, MASS, joint } from './body.js';
import { POSTURES, angles } from './postures.js';
import * as K from './kinematics.js';
import { smallTests } from './small-tests.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), gl = canvas.getContext('webgl2', { alpha: false, antialias: true, stencil: true });
if (!gl) { $('balance').textContent = 'This browser cannot draw 3D (WebGL 2 is missing).'; throw new Error('no WebGL 2'); }

// --- state ---
let q = JOINTS.map(() => 0), root = { lean: 0, roll: 0 };       // degrees
let posture = 'stand', which = 'both', active = null, moving = null;
let clip = null;                 // a recording from the physics engine: { name, data, frame, playing, slow, last }
const cam = { turn: -0.75, up: 0.16, far: 3.6, at: [0, 0, 0.88] };

// --- drawing ---
const program = (vs, fs) => {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return new Proxy({ p }, { get: (o, k) => (k in o ? o[k] : (o[k] = gl.getUniformLocation(p, k))) });
};
// One capsule mesh, stretched per copy from a to b. `flat` = 1 drops it on the floor as a shadow.
const capsule = program(`
  layout(location=0) in vec4 v; layout(location=1) in vec4 A; layout(location=2) in vec4 B; layout(location=3) in vec4 tint;
  uniform mat4 view; uniform float flat_; uniform vec3 sun; out vec3 n; out vec3 w; out vec4 c;
  void main() {
    vec3 d = B.xyz - A.xyz; float l = length(d); d = l > 1e-5 ? d / l : vec3(0,0,1);
    vec3 s = normalize(cross(abs(d.z) < .9 ? vec3(0,0,1) : vec3(1,0,0), d)), t = cross(d, s);
    n = s * v.x + t * v.y + d * v.z; w = mix(A.xyz, B.xyz, v.w) + n * A.w;
    if (flat_ > .5) w = vec3(w.xy - sun.xy / sun.z * w.z, 0.001);
    c = tint; gl_Position = view * vec4(w, 1);
  }`, `
  in vec3 n; in vec3 w; in vec4 c; uniform float flat_; uniform vec3 sun, eye; out vec4 o;
  void main() {
    if (flat_ > .5) { o = vec4(.11,.09,.07,.20); return; }
    vec3 N = normalize(n), E = normalize(eye - w); float light = max(dot(N, sun), 0.), sky = .5 + .5 * N.z, edge = pow(1. - max(dot(N, E), 0.), 2.5);
    vec3 col = c.rgb * (.44 + .30 * sky + .42 * light); o = vec4(mix(col, vec3(.11,.09,.08), edge * .75), c.a);
  }`);
const floor = program(`
  const vec2 P[4] = vec2[4](vec2(-1,-1), vec2(1,-1), vec2(-1,1), vec2(1,1)); uniform mat4 view; out vec2 g;
  void main() { g = P[gl_VertexID] * 6.; gl_Position = view * vec4(g, 0, 1); }`, `
  in vec2 g; out vec4 o;
  void main() { vec2 q = g * 4., f = abs(fract(q - .5) - .5) / fwidth(q); float line = 1. - min(min(f.x, f.y), 1.); vec2 m = abs(g) / fwidth(g); float axis = 1. - min(min(m.x, m.y) * .6, 1.);
    float fade = 1. - smoothstep(1.2, 5., length(g)); o = vec4(.11,.09,.07, max(line * .16, axis * .30) * fade); }`);
const line = program(`layout(location=0) in vec3 v; uniform mat4 view; void main() { gl_Position = view * vec4(v, 1); }`, `uniform vec4 col; out vec4 o; void main() { o = col; }`);

const RINGS = 20, ROWS = 8, verts = [], idx = [];
for (let e = 0; e < 2; e++) for (let r = 0; r <= ROWS; r++) for (let k = 0; k <= RINGS; k++) {
  const up = (e ? 1 : -1) * (e ? r : ROWS - r) / ROWS * Math.PI / 2, a = k / RINGS * 2 * Math.PI;
  verts.push(Math.cos(up) * Math.cos(a), Math.cos(up) * Math.sin(a), Math.sin(up), e);
}
for (let r = 0; r < 2 * ROWS + 1; r++) for (let k = 0; k < RINGS; k++) { const i = r * (RINGS + 1) + k, j = i + RINGS + 1; idx.push(i, i + 1, j, i + 1, j + 1, j); }
const buffer = (type, data) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, data, gl.STATIC_DRAW); return b; };
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
buffer(gl.ARRAY_BUFFER, new Float32Array(verts)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
const copies = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, copies);
for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(1 + i, 1); }
buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx));
const lineVao = gl.createVertexArray(), lineBuf = gl.createBuffer(); gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
const none = gl.createVertexArray();

const mat4 = (A, B) => { const C = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
function camera() {
  const c = Math.cos(cam.up), dir = [Math.cos(cam.turn) * c, Math.sin(cam.turn) * c, Math.sin(cam.up)];
  const asp = canvas.width / canvas.height, far = cam.far * Math.max(1, 0.8 / asp), eye = K.add(cam.at, dir.map((x) => x * far));
  const s = unit(K.cross([0, 0, 1], dir)), u = K.cross(dir, s), f = 1 / Math.tan(0.35);
  const look = [s[0], u[0], dir[0], 0, s[1], u[1], dir[1], 0, s[2], u[2], dir[2], 0, -K.dot(s, eye), -K.dot(u, eye), -K.dot(dir, eye), 1];
  const n = 0.1, z = 40, proj = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0];
  return { eye, view: mat4(proj, look) };
}
const sun = unit([0.35, -0.45, 1]);
const MID = [0.80, 0.70, 0.55], LEFT = [0.45, 0.57, 0.72], RIGHT = [0.78, 0.47, 0.40], HOT = [0.98, 0.76, 0.20], BONE = [0.97, 0.94, 0.86], INK = [0.12, 0.10, 0.09];
const tintOf = (b) => (b.name.endsWith('L') ? LEFT : b.name.endsWith('R') ? RIGHT : MID);

function capsules(list, cast, u) {
  if (!list.length) return;
  gl.useProgram(capsule.p); gl.bindVertexArray(vao);
  gl.uniformMatrix4fv(capsule.view, false, u.view); gl.uniform3fv(capsule.eye, u.eye); gl.uniform3fv(capsule.sun, sun); gl.uniform1f(capsule.flat_, cast ? 1 : 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, copies); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list.flatMap((s) => [...s.a, s.r, ...s.b, 0, ...s.c])), gl.DYNAMIC_DRAW);
  gl.drawElementsInstanced(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0, list.length);
}
function lines(points, mode, col, u) {
  gl.useProgram(line.p); gl.bindVertexArray(lineVao); gl.uniformMatrix4fv(line.view, false, u.view); gl.uniform4fv(line.col, col);
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points.flat()), gl.DYNAMIC_DRAW); gl.drawArrays(mode, 0, points.length);
}

const byHand = () => {
  const rad = q.map((d) => d * K.RAD), low = K.lowest(K.shapes(K.place(rad, root)));
  return K.place(rad, { ...root, at: [0, 0, -low] });       // lowest point rests on the floor
};
const recorded = ({ data, frame }) => {
  const f = data.bones[Math.floor(frame)];
  return { axes: [], bones: BONES.map((_, i) => {
    const [px, py, pz, w, x, y, z] = f.slice(i * 7, i * 7 + 7);
    return { p: [px, py, pz], R: [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)] };
  }) };
};

// Small tests: the whole body is drawn, but only the left arm is real. The base may move, so the body moves along.
function armAt([x, z, turn], elbow) {
  const d = JOINTS.map(() => 0); d[joint.elbowL] = elbow; d[joint.shoulderBendL] = turn;
  const placed = K.place(d.map((v) => v * K.RAD), { lean: 0, roll: 0, at: [x, 0, 0.93 + z] }), hand = placed.bones[HAND];
  return { ...placed, elbow: placed.bones[FOREARM].p, palm: K.add(hand.p, K.turn(hand.R, [0, 0, -0.0625])) };
}
const [UPPER, FOREARM, HAND] = ['upperArmL', 'forearmL', 'handL'].map((n) => BONES.findIndex((b) => b.name === n));

function draw() {
  const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const placed = arm ? armAt(arm.base, arm.elbow) : clip ? recorded(clip) : byHand(), list = K.shapes(placed);
  const mid = K.centreOfMass(list), hull = K.outline(K.touching(list, 0.012)), over = K.inside(mid, hull) > 0;
  cam.at = [mid[0], mid[1], 0.45 + mid[2] * 0.45];
  if (arm) cam.at = [0.12, 0.2, 1.2];
  const u = camera(), support = $('weight').checked && !arm, hot = new Set(active ? names(active).map((n) => JOINTS[joint[n]].b) : []);

  gl.viewport(0, 0, W, H); gl.clearColor(0.91, 0.863, 0.765, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
  gl.useProgram(floor.p); gl.bindVertexArray(none); gl.uniformMatrix4fv(floor.view, false, u.view); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const flesh = list.map((s) => ({ ...s, c: [...(hot.has(s.bone) ? HOT : tintOf(BONES[s.bone])), 1] }));
  gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); capsules(flesh, true, u); gl.disable(gl.STENCIL_TEST);
  if (support && hull.length > 2) {
    const flat = hull.map((p) => [p[0], p[1], 0.002]), col = over ? [0.11, 0.29, 0.52] : [0.70, 0.15, 0.10];
    gl.disable(gl.DEPTH_TEST); lines(flat, gl.TRIANGLE_FAN, [...col, 0.28], u); lines(flat, gl.LINE_LOOP, [...col, 1], u); gl.enable(gl.DEPTH_TEST);
  }
  if (clip?.data.ball) { const at = clip.data.ball[Math.floor(clip.frame)]; flesh.push({ a: at, b: at, r: 0.12, c: [0.34, 0.31, 0.29, 1], bone: -1 }); }
  gl.depthMask(true);
  const xray = $('xray').checked || !!arm;
  if (arm) {
    const { kg } = arm, solid = flesh.filter((s) => s.bone >= UPPER && s.bone <= HAND);
    if (kg) solid.push({ a: placed.palm, b: placed.palm, r: Math.cbrt(3 * kg / (4 * Math.PI * 7800)), c: [0.34, 0.31, 0.29, 1], bone: -1 });       // drawn as an iron ball
    capsules(solid, false, u);
  } else capsules(xray ? skeleton(placed, hot) : flesh, false, u);
  if (xray) {     // see-through flesh: nearest surface only
    gl.colorMask(false, false, false, false); capsules(flesh, false, u); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL);
    capsules(flesh.map((s) => ({ ...s, c: [...s.c.slice(0, 3), 0.28] })), false, u); gl.depthFunc(gl.LESS);
  }
  gl.disable(gl.DEPTH_TEST);
  if (arm?.order != null) { const g = armAt(arm.base, arm.order); capsules([{ a: g.elbow, b: K.add(g.elbow, K.add(g.palm, g.elbow.map((x) => -x)).map((x) => x * 1.35)), r: 0.004, c: [...INK, 1] }], false, u); }     // where it was told to go
  if (support) {
    const col = over ? [0.11, 0.29, 0.52] : [0.70, 0.15, 0.10];
    lines([mid, [mid[0], mid[1], 0]], gl.LINES, [...col, 1], u); capsules([{ a: mid, b: mid, r: 0.022, c: [...col, 1] }, { a: [mid[0], mid[1], 0], b: [mid[0], mid[1], 0], r: 0.012, c: [...col, 1] }], false, u);
  }
  if (active && !clip) for (const n of names(active)) {     // the axis the chosen joint turns about
    const j = JOINTS[joint[n]], p = placed.bones[j.b].p, a = placed.axes[j.i];
    capsules([{ a: K.add(p, a.map((x) => x * -0.13)), b: K.add(p, a.map((x) => x * 0.13)), r: 0.006, c: [...INK, 1] }], false, u);
  }
  $('balance').textContent = arm ? arm.note : clip ? clip.data.note : over ? 'Balanced: the weight is over the parts that touch the floor.' : 'Would tip over: the weight is not over the parts that touch the floor.';
}
function skeleton(placed, hot) {
  const out = [], stick = (i, a, b, r) => out.push({ a, b, r, c: [...(hot.has(i) ? HOT : BONE), 1] });
  BONES.forEach((b, i) => {
    const { p, R } = placed.bones[i], at = (v) => K.add(p, K.turn(R, v));
    BONES.forEach((c) => { if (c.p === i) stick(i, p, at(c.at), 0.013); });
    if (!BONES.some((c) => c.p === i)) for (const s of b.shapes) stick(i, p, at(s.b), b.name === 'head' ? 0.03 : 0.008);
    if (i) out.push({ a: p, b: p, r: JOINTS.filter((j) => j.b === i).length > 1 ? 0.027 : 0.021, c: [...(hot.has(i) ? HOT : tintOf(b)), 1] });
  });
  return out;
}
let queued = false;
const show = () => { if (!queued) { queued = true; requestAnimationFrame((t) => { queued = false; step(t); play(t); draw(); }); } };

// Slide from one posture to the next. This is only drawing, not movement by force.
function step(t) {
  if (!moving) return;
  moving.start ??= t; const k = Math.min(1, (t - moving.start) / moving.time), s = k * k * (3 - 2 * k), mix = (a, b) => a + (b - a) * s;
  q = moving.q0.map((a, i) => mix(a, moving.q1[i])); root = { lean: mix(moving.r0.lean, moving.r1.lean), roll: mix(moving.r0.roll, moving.r1.roll) };
  if (k < 1) show(); else moving = null;
  sync();
}
// --- recordings ---
const CLIPS = [['stand', 'Standing'], ['fallForward', 'Limp, forward'], ['fallBack', 'Limp, back'], ['fallSide', 'Limp, sideways'],
  ...['front', 'side'].flatMap((way) => [2, 4, 6, 8].map((v) => [way + v, `Ball ${way}, ${v} m/s`]))];
async function watch(name) {
  const data = (await import(`./nexus/clips/${name}.js`)).default; stopArm();
  clip = { name, data, frame: 0, playing: true, slow: clip?.slow || false, last: null }; posture = null; moving = null;
  $('time').max = data.bones.length - 1; $('player').hidden = false; press(); show();
}
function play(t) {
  if (!clip) return;
  const end = clip.data.bones.length - 1;
  if (clip.playing) {
    if (clip.last != null) clip.frame = Math.min(end, clip.frame + Math.min(0.1, (t - clip.last) / 1000) * clip.data.fps * (clip.slow ? 0.25 : 1));
    clip.last = t; if (clip.frame >= end) clip.playing = false; else show();
  }
  $('time').value = clip.frame; $('clock').textContent = `${(clip.frame / clip.data.fps).toFixed(1)} s`;
  $('play').textContent = clip.playing ? 'Pause' : clip.frame >= end ? 'Play again' : 'Play';
}
// The live elbow takes over the 3D view until something else is chosen.
let arm = null, home = null;     // what to draw: { base, elbow, order, kg, note }, and the camera from before
const small = smallTests($('small'), {
  start() { if (home) return; clip = null; $('player').hidden = true; posture = null; moving = null; home = { ...cam }; Object.assign(cam, { turn: 1.2, up: 0.1, far: 1.9 }); press(); },
  frame(a) { arm = a; show(); },
});
const stopArm = () => { if (!home) return; small.stop(); arm = null; Object.assign(cam, home); home = null; };
const stopClip = () => { stopArm(); clip = null; $('player').hidden = true; };
$('time').addEventListener('input', () => { clip.playing = false; clip.frame = +$('time').value; show(); });
$('play').addEventListener('click', () => { if (!clip.playing && clip.frame >= clip.data.bones.length - 1) clip.frame = 0; clip.playing = !clip.playing; clip.last = null; show(); });
$('slow').addEventListener('click', () => { clip.slow = !clip.slow; press(); });

function take(name) {
  stopClip(); posture = name; const p = POSTURES[name];
  moving = { q0: q, q1: angles(p), r0: root, r1: { lean: p.lean || 0, roll: p.roll || 0 }, time: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 450 };
  press(); show();
}

// --- controls ---
const GROUPS = [
  ['Lower back', ['waistBend', 'waistSide']], ['Upper back', ['backBend', 'backSide', 'backTurn']], ['Neck', ['neckBend', 'neckSide', 'neckTurn']],
  ['Shoulder blade', ['bladeForward', 'bladeUp']], ['Shoulder', ['shoulderBend', 'shoulderSide', 'shoulderTurn']], ['Elbow', ['elbow']], ['Wrist', ['wristBend', 'wristSide']],
  ['Hip', ['hipBend', 'hipSide', 'hipTurn']], ['Knee', ['knee']], ['Ankle', ['ankleBend', 'ankleRoll']], ['Toes', ['toes']],
];
const ROW = { Bend: 'Bend', Side: 'Sideways', Turn: 'Turn', Roll: 'Tilt', Forward: 'Forward and back', Up: 'Up and down' };
const names = (n) => (n in joint ? [n] : which === 'both' ? [n + 'L', n + 'R'] : [n + which]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const rows = {};
for (const [title, list] of GROUPS) {
  const box = el('fieldset', {}, el('legend', { textContent: title }));
  for (const n of list) {
    const j = JOINTS[joint[n in joint ? n : n + 'L']], label = ROW[n.replace(/^[a-z]+/, '')] || 'Bend', id = 'j-' + n;
    const input = el('input', { type: 'range', id, min: j.lim[0], max: j.lim[1], step: 1 }), out = el('output', { htmlFor: id });
    input.addEventListener('input', () => { stopClip(); moving = null; posture = null; for (const m of names(n)) q[joint[m]] = +input.value; active = n; sync(); press(); show(); });
    const row = el('div', { className: 'joint' }, el('label', { htmlFor: id, textContent: label }), out, input, el('div', { className: 'ends' }, el('span', { textContent: cap(j.minus) }), el('span', { textContent: cap(j.plus) })));
    row.addEventListener('pointerenter', () => { active = n; show(); }); row.addEventListener('pointerleave', () => { active = null; show(); });
    input.addEventListener('focus', () => { active = n; show(); }); input.addEventListener('blur', () => { active = null; show(); });
    rows[n] = { input, out, label: title + ', ' + label.toLowerCase() }; input.setAttribute('aria-label', rows[n].label); box.append(row);
  }
  $('joints').append(box);
}
function sync() {
  for (const [n, r] of Object.entries(rows)) {
    const v = names(n).map((m) => Math.round(q[joint[m]]) || 0); r.input.value = v[0];
    r.out.textContent = v.length > 1 && v[0] !== v[1] ? `left ${v[0]}°, right ${v[1]}°` : `${v[0]}°`;
  }
}
const buttons = [];
const button = (box, text, on, click) => { const b = el('button', { type: 'button', textContent: text }); b.addEventListener('click', click); $(box).append(b); if (on) buttons.push([b, on]); };
const press = () => buttons.forEach(([b, on]) => b.setAttribute('aria-pressed', on()));
for (const [k, p] of Object.entries(POSTURES)) button('postures', p.label, () => posture === k, () => take(k));
for (const [k, t] of CLIPS) button('clips', t, () => clip?.name === k, () => watch(k));
buttons.push([$('slow'), () => !!clip?.slow]);
for (const [k, t] of [['both', 'Both sides'], ['L', 'Left'], ['R', 'Right']]) button('sides', t, () => which === k, () => { which = k; sync(); press(); show(); });
for (const [t, a, up] of [['Front', 0, 0.08], ['Side', -Math.PI / 2, 0.08], ['Back', Math.PI, 0.08], ['Above', -0.6, 1.1], ['Corner', -0.75, 0.16]]) button('cameras', t, null, () => { cam.turn = a; cam.up = up; show(); });
$('xray').addEventListener('change', show); $('weight').addEventListener('change', show);
$('facts').textContent = `${BONES.length} bones, ${JOINTS.length} joint directions, ${Math.round(MASS)} kg, 1.80 m. You move the joints by hand here. Or watch it in the physics test.`;

const fingers = new Map(); let spread = 0;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); spread = 0; });
canvas.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId); if (!was) return; fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(spread / d); spread = d; return show(); }
  cam.turn -= (e.clientX - was[0]) * 0.008; cam.up = Math.max(-0.05, Math.min(1.5, cam.up + (e.clientY - was[1]) * 0.006)); show();
});
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => { fingers.delete(e.pointerId); spread = 0; });
const zoom = (k) => { cam.far = Math.max(1, Math.min(8, cam.far * k)); };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); show(); }, { passive: false });
new ResizeObserver(show).observe(canvas);
sync(); press(); show();
if (location.hash === '#elbow') small.start();
