import { World, DT } from './sim/world.js';
import { BONES } from './sim/anatomy.js';
import { genome } from './sim/genome.js';
import { Renderer, TEAM } from './render.js';
import { AI } from './ai.js';
import { audio, sfx, wake } from './audio.js';

const $ = (id) => document.getElementById(id), view = new Renderer($('stage')), keys = new Set();
const BONE_NAME = { pelvis: 'pelvis', chest: 'ribs', head: 'skull', uarm: 'upper arm', farm: 'forearm', thigh: 'thigh bone', shank: 'shin', foot: 'foot' };
let world, ais, phase = 'menu', timer = 0, wins = [0, 0], round = 1, human = false, level = 0.5, paused = false, slow = false, hitStop = 0, acc = 0, clock = 60, last = performance.now(), carry = null;

// --- HUD ----------------------------------------------------------------------------------
const PART = { head: 'M29 4a9 9 0 1 1-.1 0', chest: 'M20 25h18l-2 21H22z', pelvis: 'M22 48h14l2 10H20z', uarmL: 'M40 26l6 18', farmL: 'M46 46l3 17', uarmR: 'M18 26l-6 18', farmR: 'M12 46l-3 17', thighL: 'M33 60l3 18', shankL: 'M36 80l1 16', footL: 'M37 99h8', thighR: 'M25 60l-3 18', shankR: 'M22 80l-1 16', footR: 'M21 99h-8' };
const solid = new Set(['head', 'chest', 'pelvis']);
function buildHud() {
  [0, 1].forEach((i) => { $('p' + i).style.setProperty('--c', TEAM[i].cloth); $('p' + i).innerHTML = `<svg class="doll" viewBox="0 0 58 104" aria-hidden="true">${Object.entries(PART).filter(([n]) => !solid.has(n)).map(([, d]) => `<path d="${d}" stroke="#1d1917" stroke-width="8.5" stroke-linecap="round" fill="none"/>`).join('')}${Object.entries(PART).map(([n, d]) => `<path data-n="${n}" d="${d}" stroke="${solid.has(n) ? '#1d1917' : '#f6eed9'}" stroke-linecap="round" stroke-width="${solid.has(n) ? 1.5 : 5.5}" fill="${solid.has(n) ? '#f6eed9' : 'none'}"/>`).join('')}</svg><div><div class="who"><span>${human && i === 0 ? 'You' : TEAM[i].name}</span><span class="pips"></span></div><div class="bar"><i></i></div><span class="lab">Awareness</span><div class="bar thin"><i></i></div><span class="lab">Breath</span><div class="state"></div></div>`; });
}
function hud() {
  world.f.forEach((f, i) => {
    const el = $('p' + i), bars = el.querySelectorAll('.bar i'); bars[0].style.width = f.aware * 100 + '%'; bars[1].style.width = f.breath * 100 + '%'; el.querySelector('.pips').textContent = '●'.repeat(wins[i]) + '○'.repeat(2 - wins[i]);
    el.querySelectorAll('[data-n]').forEach((p) => { const b = BONES.findIndex((x) => x.name === p.dataset.n), hurt = 1 - f.bone[b], heat = Math.min(1, f.pain[b] / 2500), c = f.broken[b] ? '#8f1408' : `rgb(${246 - 40 * hurt},${Math.round(238 - 190 * Math.max(hurt, heat))},${Math.round(217 - 185 * Math.max(hurt, heat))})`; p.setAttribute(solid.has(p.dataset.n) ? 'fill' : 'stroke', c); });
    const br = BONES.filter((_, k) => f.broken[k]).map((b) => BONE_NAME[b.name.replace(/[LR]$/, '')]); el.querySelector('.state').textContent = f.out ? 'Unconscious' : br.length ? 'Broken: ' + [...new Set(br)].join(', ') : f.breath < 0.25 ? 'Out of breath' : f.aware < 0.45 ? 'Dazed' : '';
  });
  $('round').textContent = 'Round ' + round; $('clock').textContent = Math.ceil(clock);
}
const call = (big, small = '') => { $('call').innerHTML = ''; if (big) { $('call').textContent = big; if (small) { const s = document.createElement('small'); s.textContent = small; $('call').append(s); } } };

// --- match flow ---------------------------------------------------------------------------
function newRound() {
  const g = genome(); world = new World({ genomes: [g, g], gap: 2.0 }); view.rib = [null, null]; clock = 60; acc = 0;
  if (carry) world.f.forEach((f, i) => { f.concussion = carry[i].c * 0.5; f.bruise.set(carry[i].b.map((x) => x * 0.5)); f.aware = 1 - 0.55 * f.concussion; });
  ais = [human ? null : new AI(level), new AI(level)]; phase = 'ready'; timer = 1.5; call('Round ' + round); sfx.drum(); hud();
}
function start(h) { human = h; level = Number(document.querySelector('input[name=lv]:checked').value); wins = [0, 0]; round = 1; carry = null; paused = false; $('menu').hidden = true; $('hud').hidden = false; $('hint').hidden = !h; buildHud(); newRound(); document.activeElement?.blur(); }
function endRound(loser, why) {
  phase = 'over'; timer = 4; carry = world.f.map((f) => ({ c: f.concussion, b: Array.from(f.bruise) })); sfx.gong();
  if (loser < 0) call('Draw', why); else { const w = 1 - loser; wins[w]++; call(human ? (w === 0 ? 'You win the round' : 'You lose the round') : TEAM[w].name + ' wins', why); }
  round++; hud();
}
function toMenu() { phase = 'menu'; $('menu').hidden = false; $('hud').hidden = true; $('hint').hidden = true; call(''); demo(); }
function demo() { human = false; world = new World({ genomes: [genome(), genome()], gap: 1.6 }); view.rib = [null, null]; ais = [new AI(0.4), new AI(0.4)]; }

// --- input --------------------------------------------------------------------------------
const queue = [];
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; wake(); const k = e.code; if (phase !== 'menu' && ['Space', 'ArrowUp', 'ArrowDown'].includes(k)) e.preventDefault(); if (e.repeat) return; keys.add(k);
  if (k === 'KeyX') view.skin = !view.skin; if (k === 'KeyT') slow = !slow; if (k === 'KeyM') audio.muted = !audio.muted;
  if (phase === 'menu') return;
  if (k === 'Escape') { paused = false; return toMenu(); } if (k === 'KeyP') { paused = !paused; call(paused ? 'Paused' : '', paused ? 'P to go on, Esc for the menu' : ''); }
  const strike = { KeyJ: 'jab', KeyK: 'cross', KeyL: 'kick', KeyI: 'knee' }[k]; if (strike && human && phase === 'fight') queue.push({ strike, t: 0.22 });
});
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear()); addEventListener('pointerdown', wake);
$('play').onclick = () => start(true); $('watch').onclick = () => start(false);
function player(dt) {
  const br = world.f[0].brain, it = br.intent, d = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0), low = d('KeyS', 'ArrowDown'), high = d('KeyW', 'ArrowUp');
  it.move = d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft'); it.guard = keys.has('Space'); it.crouch = low && !br.kick ? 1 : 0;
  if (queue.length) { const q = queue[0], leg = q.strike === 'kick' || q.strike === 'knee', aim = q.strike === 'knee' ? 'belly' : leg ? (high ? 'head' : low ? 'leg' : 'belly') : low ? 'belly' : 'head'; q.t -= dt; if (br.strike(q.strike, aim) || q.t < 0) queue.shift(); }
}

// --- main loop ----------------------------------------------------------------------------
let swish = [0, 0];
function events() {
  for (const e of world.events.splice(0)) {
    if (e.type === 'hit') { view.hit(e); if (e.on >= 0) { sfx.hit(e.force); if (e.force > 2600) hitStop = Math.min(0.35, e.force / 16000); } else sfx.thud(e.force * 0.6); }
    else if (e.type === 'break') { const f = world.f[e.who], p = f.body.point(e.bone, [0, -0.1]); view.crackAt(f.s * p[0], p[1]); sfx.crack(); hitStop = 0.4; } else if (e.type === 'smash') sfx.smash();
  }
  world.f.forEach((f, i) => { const P = f.brain.punch.L?.phase === 'drive' || f.brain.punch.R?.phase === 'drive' || f.brain.kick?.phase === 'drive'; if (P && !swish[i]) sfx.whoosh(9); swish[i] = P; let N = 0; for (const p of f.body.pts) if (p.flesh.part !== 'foot') N = Math.max(N, p.N); if (N > 1200 && !f.thud) { sfx.thud(N); view.dust(f.s * f.body.q[0], N); f.thud = 0.3; } f.thud = Math.max(0, (f.thud || 0) - 1 / 60); });
}
function advance(dt) {
  if (phase === 'ready') { for (const f of world.f) f.brain.intent.move = 0; } else world.f.forEach((f, i) => (ais[i] ? ais[i].update(dt, world, i) : player(dt)));
  if (phase === 'over') for (const f of world.f) Object.assign(f.brain.intent, { move: 0, guard: false, crouch: 0 });
  // real impacts are over in 10 ms, so heavy ones are shown slower - the physics itself is unchanged
  const rate = (slow ? 0.25 : 1) * (hitStop > 0 ? 0.22 : 1); hitStop -= dt; acc = Math.min(acc + dt * rate, 0.05); while (acc >= DT) { world.step(); acc -= DT; }
  events(); return dt * rate;
}
function frame(now) { requestAnimationFrame(frame); const dt = Math.min(0.04, (now - last) / 1000); last = now; tick(dt); }
function tick(dt) {
  if (paused) { view.draw(world, 0); return; }
  try { const sim = advance(dt); view.draw(world, sim, phase === 'menu' && innerWidth > 900 ? 0.27 : 0);
    if (phase === 'menu') { world.referee(sim); if (world.over || world.t > 45) demo(); return; }
    timer -= dt;
    if (phase === 'ready' && timer < 0) { phase = 'fight'; timer = 0.7; call('Fight'); sfx.gong(); }
    else if (phase === 'fight') {
      if (timer < 0 && timer > -1) { call(''); timer = -2; } clock = Math.max(0, clock - sim); world.referee(sim);
      const d = Math.max(...world.f.map((f) => f.down)); if (d > 1) { call(String(Math.min(10, Math.floor(d)))); timer = -2; } else if (timer <= -2 && $('call').textContent) call('');
      if (world.over) endRound(world.over.loser, world.over.how === 'KO' ? 'Knockout' : world.over.how === 'count' ? 'Could not beat the count' : 'Both stayed down');
      else if (clock <= 0) { const [a, b] = world.f.map((f) => f.health + 0.4 * f.aware - 0.12 * f.broken.reduce((x, y) => x + y, 0)); endRound(Math.abs(a - b) < 0.02 ? -1 : a > b ? 1 : 0, 'Time. The less damaged body wins'); }
    } else if (phase === 'over' && timer < 0) { if (Math.max(...wins) >= 2 || round > 5) { const w = wins[0] >= wins[1] ? 0 : 1; phase = 'end'; timer = 4.5; call(human ? (w === 0 ? 'Victory' : 'Defeat') : TEAM[w].name + ' takes the match'); sfx.drum(); } else newRound(); }
    else if (phase === 'end' && timer < 0) toMenu();
    if (phase !== 'menu') hud();
  } catch (err) { console.error(err); if (phase === 'menu') demo(); else newRound(); }
}
demo(); requestAnimationFrame(frame);
if (new URLSearchParams(location.search).has('debug')) window.game = { get world() { return world; }, get phase() { return phase; }, view, tick, set manual(v) { paused = v; }, run(T) { paused = false; for (let t = 0; t < T; t += 1 / 60) tick(1 / 60); paused = true; } };
