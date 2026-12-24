// Small test A, live: one elbow, no network. Nexus runs it in real time (nexus/live.py) and sends every frame; the page only sends orders.
// Next to it runs the exact math (arm-math.js) with the same orders. If Nexus is not running, the arm follows the math and the page says so.
import data from './nexus/clips/elbow.js';
import exam from './nexus/clips/elbow-net.js';
import { ArmMath } from './arm-math.js';

const NEXUS = 'http://localhost:5181', FPS = 60, DEG = 180 / Math.PI, SPAN = 6 * FPS;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const svg = (tag, props = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids); return e; };
const BASES = [['up', 'Up and down'], ['forward', 'Forward and back'], ['turn', 'Turning'], ['over', 'Arm overhead']];

/** box: where to build. on.start() when the arm takes over the 3D view, on.frame(arm) for every new picture. Returns { start(), stop() }. */
export function smallTests(box, on) {
  const order = { goal: 90, kg: 5, base: [], limp: false, rate: 1, how: 'aim', delay: 0, noise: 0, ready: true };
  let live = false, link = null, timer = null, math = new ArmMath(), seen = [], hover = null, chain = [], run = null, wait = 1, loop = true, source = '';
  const send = (change) => { Object.assign(order, change); if (link) fetch(`${NEXUS}/`, { method: 'POST', body: JSON.stringify(change) }).catch(() => {}); if (!live) start(); press(); };

  // --- controls ---
  const all = [], chip = (row, text, is, click) => { const b = el('button', { type: 'button', textContent: text }); b.addEventListener('click', click); row.append(b); if (is) all.push([b, is]); return b; };
  const group = (name) => { const row = el('div', { className: 'chips' }); row.setAttribute('role', 'group'); row.setAttribute('aria-label', name); box.append(el('p', { className: 'row', textContent: name }), row); return row; };
  const label = el('output'), slide = el('input', { type: 'range', id: 'goto', min: 0, max: 160, step: 1, value: 90 });
  box.append(el('div', { className: 'joint' }, el('label', { htmlFor: 'goto', textContent: 'Go to' }), label, slide));
  const goTo = (v) => { slide.value = v; send({ goal: v }); };
  slide.addEventListener('input', () => { run = null; send({ goal: +slide.value }); });
  const quick = el('div', { className: 'chips' }); quick.setAttribute('role', 'group'); quick.setAttribute('aria-label', 'Go to'); box.append(quick);
  for (const t of [0, 30, 60, 90, 120, 145]) chip(quick, `${t}°`, () => live && !run && order.goal === t, () => { run = null; goTo(t); });

  const way = group('How it moves'); for (const [k, t] of [['net', 'Network'], ['aim', 'Brake in time'], ['spring', 'Plain spring']]) chip(way, t, () => order.how === k, () => send({ how: k }));
  const late = group('Delay, there and back'); for (const d of [0, 50, 100]) chip(late, d ? `${d} ms` : 'None', () => order.delay === d, () => send({ delay: d }));
  const noisy = group('Noise in what it feels'); for (const n of [0, 1, 2]) chip(noisy, n ? `${n}%` : 'None', () => order.noise === n, () => send({ noise: n }));
  const known = group('Does Brake in time expect delay and noise?'); chip(known, 'Yes, it looks ahead', () => order.ready, () => send({ ready: true })); chip(known, 'No', () => !order.ready, () => send({ ready: false }));
  const steps = el('p', { className: 'steps' }), tools = group('Chain: one position after the other'); tools.before(steps);
  const add = chip(tools, '', null, () => { chain.push(+slide.value); press(); });
  const go = chip(tools, 'Run', null, () => { if (run) run = null; else if (chain.length) { run = { at: 0, left: wait * FPS }; goTo(chain[0]); } press(); });
  const clear = chip(tools, 'Clear', null, () => { chain = []; run = null; press(); });
  const pause = el('select', { id: 'wait' }, ...[0.3, 0.5, 1, 2].map((s) => el('option', { value: s, textContent: `${s} s`, selected: s === wait }))), again = el('input', { type: 'checkbox', checked: loop });
  pause.addEventListener('change', () => { wait = +pause.value; }); again.addEventListener('change', () => { loop = again.checked; });
  tools.after(el('div', { className: 'checks' }, el('label', {}, 'Time for each ', pause), el('label', {}, again, 'Repeat')));

  const w = group('Weight in the hand'); for (const k of data.weights) chip(w, k ? `${k} kg` : 'Empty', () => order.kg === k, () => send({ kg: k }));
  const b = group('Move the base (the upper arm)'); for (const [k, t] of BASES) chip(b, t, () => order.base.includes(k), () => send({ base: order.base.includes(k) ? order.base.filter((x) => x !== k) : [...order.base, k] }));
  const more = group('More'); chip(more, 'Limp', () => order.limp, () => send({ limp: !order.limp })); chip(more, 'Slow motion', () => order.rate < 1, () => send({ rate: order.rate < 1 ? 1 : 0.25 }));
  const stopper = chip(more, 'Pause', null, () => (live ? halt() : start()));

  // --- chart: the last 6 seconds ---
  const W = 328, H = 178, L = 34, R = 6, T = 8, B = 24, X = (i) => L + (W - L - R) * i / (SPAN - 1), Y = (v) => T + (H - T - B) * (160 - v) / 160;
  const plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plot', role: 'img', 'aria-label': 'Elbow angle in the last 6 seconds' }), lines = {}, from = el('p', { className: 'note' }), read = el('p', { className: 'read' });
  for (let v = 0; v <= 160; v += 40) plot.append(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'grid' }), svg('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, `${v}°`));
  for (const s of [6, 4, 2, 0]) plot.append(svg('text', { x: X((6 - s) * (SPAN - 1) / 6), y: H - 6, 'text-anchor': s === 6 ? 'start' : s ? 'middle' : 'end' }, s ? `-${s} s` : 'now'));
  for (const k of ['math', 'goal', 'sim']) plot.append(lines[k] = svg('path', { class: k }));
  const hair = svg('line', { y1: T, y2: H - B, class: 'hair', visibility: 'hidden' }), dot = svg('circle', { r: 4.5, class: 'dot', visibility: 'hidden' }); plot.append(hair, dot);
  const key = (cls, text) => el('span', { className: 'key' }, svg('svg', { viewBox: '0 0 22 8', width: 22, height: 8, 'aria-hidden': true }, svg('line', { x1: 0, x2: 22, y1: 4, y2: 4, class: cls })), text), simKey = key('sim', 'Nexus');
  const chart = el('div', { hidden: true }, el('p', { className: 'row', textContent: 'Elbow angle, last 6 seconds' }), el('div', { className: 'keys' }, key('goal', 'Order'), key('math', 'Exact math'), simKey), plot, read, from); quick.after(chart);
  plot.addEventListener('pointermove', (e) => { const r = plot.getBoundingClientRect(); hover = Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (SPAN - 1)); paint(true); });
  plot.addEventListener('pointerleave', () => { hover = null; paint(true); });
  let count = 0;
  function paint(now) {
    if (!seen.length) return;
    const off = SPAN - seen.length, path = (k) => { let d = '', pen = false; seen.forEach((s, i) => { if (s[k] == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i + off).toFixed(1)} ${Y(s[k]).toFixed(1)}`; pen = true; }); return d; };
    for (const k of ['math', 'goal', 'sim']) lines[k].setAttribute('d', path(k));
    const i = Math.max(0, Math.min(seen.length - 1, (hover ?? SPAN - 1) - off)), s = seen[i], v = s.sim ?? s.math;
    for (const [n, o] of [[hair, { x1: X(i + off), x2: X(i + off), visibility: hover == null ? 'hidden' : 'visible' }], [dot, { cx: X(i + off), cy: Y(v), visibility: 'visible' }]]) for (const [a, x] of Object.entries(o)) n.setAttribute(a, x);
    if (!now && count++ % 6) return;          // numbers change 10 times a second, so they can be read
    const bit = (n, t) => el('span', {}, el('strong', { textContent: n }), ' ' + t);
    read.replaceChildren(bit(s.goal == null ? 'none' : `${Math.round(s.goal)}°`, 'order'), ...(s.sim == null ? [] : [bit(`${s.sim.toFixed(1)}°`, 'Nexus')]), bit(`${s.math.toFixed(1)}°`, 'math'), bit(`${Math.round(s.used * 100)}%`, 'strength'));
  }

  // --- running ---
  function show(q, f, sim) {
    seen.push({ goal: f.limp ? null : f.goal, sim, math: math.q[3] * DEG, used: f.used }); if (seen.length > SPAN) seen.shift();
    if (run && --run.left <= 0) { run.at++; if (run.at >= chain.length && loop) run.at = 0; if (run.at < chain.length) { run.left = wait * FPS; goTo(chain[run.at]); } else { run = null; press(); } }
    on.frame({ base: [q[0], q[1], q[2] * DEG], elbow: q[3] * DEG, order: f.limp ? null : f.goal, kg: f.kg, note: noteOf(f, q[3] * DEG) }); paint();
  }
  function noteOf(f, now) {
    const hand = f.kg ? `${f.kg} kg in the hand` : 'Empty hand';
    if (f.limp) return `${hand}. Limp: no strength at all. When it hits the straight-arm stop, Nexus bounces a little and the math does not.`;
    return `${hand}. Order ${Math.round(f.goal)}°, now ${now.toFixed(0)}°.${f.goal > 145 ? ' This elbow ends at 145°.' : f.felt != null && f.used > 0.85 && Math.abs(f.goal - now) > 3 ? ' Too heavy to go further.' : f.used >= 0.999 && Math.abs(f.goal - now) > 5 ? ' Using its full strength.' : ''}${f.felt != null ? ` It feels ${f.felt.toFixed(1)} kg.` : ''}`;
  }
  const fromNexus = (e) => {
    const f = JSON.parse(e.data); if (f.start || source !== 'nexus') math = new ArmMath(f.start || f.q); say('nexus');
    f.rails.forEach((r, i) => math.step(f.orders[i], r, f.kg, f.limp)); show(f.q, f, f.q[3] * DEG);
  };
  // without Nexus: the same movements of the base, and the math moves the arm
  const size = Object.fromEntries(BASES.map(([k]) => [k, 0])); let clock = 0, kgNow = order.kg, due = 0;
  function alone() {
    if (kgNow !== order.kg) { kgNow = order.kg; math.w.fill(0); }
    for (let n = 0; n < 4; n++) {
      clock += 1 / 240; const t = 2 * Math.PI * clock, s = {};
      for (const [k] of BASES) { const by = 1 / 240 / (k === 'over' ? 2 : 0.7); size[k] += Math.max(-by, Math.min(by, order.base.includes(k) - size[k])); s[k] = size[k] ** 2 * (3 - 2 * size[k]); }
      math.step(order.goal / DEG, [0.1 * Math.sin(1.1 * t) * s.forward, 0.1 * Math.sin(1.5 * t) * s.up, (40 * Math.sin(0.7 * t) * s.turn + 180 * s.over) / DEG], order.kg, order.limp);
    }
    show(math.q, { ...order, used: math.used }, null);
  }
  function tick(t) { if (source !== 'math' || !live) { timer = null; return; } timer = requestAnimationFrame(tick); due = Math.max(due, t - 100); while (due <= t) { due += 1000 / FPS / order.rate; alone(); } }
  function say(s) {
    if (source === s) return; source = s; seen = []; simKey.hidden = s !== 'nexus';
    from.textContent = s === 'nexus' ? 'Live from Nexus on this Mac.' : 'Nexus is not running, so you see only the exact math with the plain spring, without delay and noise. To start Nexus: npm run live';
    if (s === 'math' && !timer) { due = performance.now(); timer = requestAnimationFrame(tick); }
  }
  function start() {
    if (live) return; live = true; chart.hidden = false; on.start(); press();
    link = new EventSource(`${NEXUS}/live`); link.onmessage = fromNexus; link.onerror = () => say('math');      // keeps trying by itself
    link.onopen = () => fetch(`${NEXUS}/`, { method: 'POST', body: JSON.stringify(order) }).catch(() => {});
  }
  function halt() { live = false; link?.close(); link = null; source = ''; run = null; press(); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && live) { halt(); resume = true; } else if (!document.hidden && resume) { resume = false; start(); } }); let resume = false;

  // --- results of the recorded runs ---
  const row = (tag, list) => el('tr', {}, ...list.map((t, i) => el(i ? tag : 'th', { textContent: t }))), run1 = (kg, to) => data.cases.find((c) => c.kind === 'reach' && c.kg === kg && c.to === to);
  box.append(el('details', {}, el('summary', { textContent: 'Results of the 24 measured runs' }), el('p', { className: 'note', textContent: 'Plain spring: how far below the order the elbow stops.' }),
    el('table', {}, el('thead', {}, row('th', ['Weight', ...data.targets.map((t) => `${t}°`)])), el('tbody', {}, ...data.weights.map((k) => row('td', [k ? `${k} kg` : 'Empty', ...data.targets.map((t) => { const c = run1(k, t); return tooHeavy(c) ? 'too heavy' : `${(c.to - c.end).toFixed(1)}°`; })])))),
    el('p', { className: 'note', textContent: 'Brake in time: the most it goes past the order, on the first lift, before it knows the weight.' }),
    el('table', {}, el('thead', {}, row('th', ['Weight', ...data.targets.map((t) => `${t}°`)])), el('tbody', {}, ...data.weights.map((k) => row('td', [k ? `${k} kg` : 'Empty', ...data.targets.map((t) => { const c = data.aim.find((a) => a.kg === k && a.to === t); return Math.abs(c.end - t) > 1 ? 'too heavy' : `${c.past.toFixed(1)}°`; })])))),
    el('p', { className: 'note', textContent: 'With delay and noise (0 to 10 kg, worst case).' }),
    el('table', {}, el('thead', {}, row('th', ['Delay, noise', 'Expects it', 'Past it', 'Error at the end'])), el('tbody', {}, ...data.late.map((r) => row('td', [r.delay ? `${r.delay} ms, ${r.noise}%` : 'None', r.delay ? (r.ready ? 'yes' : 'no') : '-', `${r.past.toFixed(1)}°`, `${r.end.toFixed(1)}°`])))),
    el('p', { className: 'note', textContent: 'The network against the others: the most each goes past the order (0 to 10 kg).' }),
    el('table', {}, el('thead', {}, row('th', ['Delay, noise', 'Network', 'Brake in time', 'Spring'])), el('tbody', {}, ...[0, 50, 100].map((d) => { const r = exam.filter((x) => x.delay === d); return row('td', [d ? `${d} ms, ${r[0].noise}%` : 'None', ...r.map((x) => `${x.past.toFixed(1)}°`)]); }))),
    el('p', { className: 'note', textContent: `Biggest difference between Nexus and the exact math: ${Math.max(...data.cases.map((c) => c.gap)).toFixed(1)}°.` })));

  function press() {
    all.forEach(([x, is]) => x.setAttribute('aria-pressed', !!is())); label.textContent = `${Math.round(order.goal)}°`; add.textContent = `Add ${slide.value}°`; go.textContent = run ? 'Stop' : 'Run'; go.disabled = !chain.length; clear.disabled = !chain.length; stopper.textContent = live ? 'Pause' : 'Play';
    steps.replaceChildren(...(chain.length ? chain.flatMap((v, i) => [...(i ? [' → '] : []), el(run?.at === i ? 'strong' : 'span', { textContent: `${v}°` })]) : ['Empty. Move the slider, then add positions.']));
  }
  press();
  return { start, stop() { halt(); seen = []; chart.hidden = true; } };
}
/** At full strength just before it is told to go back, and still not there. */
export const tooHeavy = (c) => c.used[136] >= 0.999;
