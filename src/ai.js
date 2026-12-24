// Opponent. It uses exactly the same buttons as the player: move, duck, guard, strike.
export class AI {
  constructor(skill = 0.5) { this.skill = skill; this.wait = 0.6; this.mood = 'close'; this.moodT = 0; this.guardT = 0; this.seen = 0; }
  update(dt, world, i) {
    const me = world.f[i], foe = world.f[1 - i], br = me.brain, it = br.intent, eye = br.eye; if (!eye || br.mode !== 'stand') { it.guard = false; it.crouch = 0; it.move = 0; return; }
    const gap = eye.gap, k = this.skill; this.wait -= dt; this.moodT -= dt; this.guardT -= dt;
    // notice an incoming strike after a human-like delay
    const fb = foe.brain, incoming = gap < 1.35 && ((fb.punch.L && fb.punch.L.phase !== 'back') || (fb.punch.R && fb.punch.R.phase !== 'back') || (fb.kick && fb.kick.phase !== 'back'));
    this.seen = incoming ? this.seen + dt : 0;
    if (this.seen > 0.20 - 0.12 * k && this.guardT < -0.2) { if (Math.random() < 0.25 + 0.6 * k) this.guardT = 0.35; else this.guardT = -0.05; this.duck = Math.random() < 0.2; }
    if (this.moodT <= 0) {
      const tired = me.breath < 0.35 || me.aware < 0.45, r = Math.random();
      this.mood = foe.brain.mode !== 'stand' ? 'wait' : tired && r < 0.6 ? 'away' : r < 0.7 ? 'close' : r < 0.85 ? 'kick' : 'away';
      this.moodT = 0.6 + Math.random() * 1.2;
    }
    const want = { close: 0.88, kick: 1.12, away: 1.7, wait: 1.6 }[this.mood], d = gap - want;
    it.move = Math.abs(d) < 0.07 ? 0 : Math.max(-1, Math.min(1, d * 6));
    const wall = world.half - Math.abs(me.body.q[0]); if (wall < 0.7 && it.move < 0) it.move = 0;
    it.guard = this.guardT > 0; it.crouch = it.guard && this.duck ? 0.8 : 0;
    if (this.wait > 0 || it.guard || foe.brain.mode !== 'stand' || me.breath < 0.12) return;
    const r = Math.random(); let hit = false;
    if (gap < 0.6) hit = r < 0.6 ? br.strike('knee', 'belly') : br.strike('cross', 'belly');
    else if (gap < 1.04) hit = r < 0.4 ? br.strike('jab', 'head') : r < 0.72 ? br.strike('cross', Math.random() < 0.7 ? 'head' : 'belly') : r < 0.86 ? br.strike('jab', 'belly') : br.strike('kick', 'belly');
    else if (gap < 1.3) hit = br.strike('kick', r < 0.55 ? 'belly' : r < 0.8 ? 'leg' : 'head');
    if (hit) this.wait = (Math.random() < 0.35 + 0.3 * k ? 0.12 : 0.9 - 0.5 * k) + Math.random() * 0.35;
  }
}
