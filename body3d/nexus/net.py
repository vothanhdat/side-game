"""Small test B: a small network learns the elbow of test A. It gives one order (an angle) to the plain spring, 60 times per second.
Practice happens in our exact math (hundreds of arms at once, numpy only); the exam is in Nexus, on the same orders as aim.py.
  net.py check            seconds: does the practice arm match Nexus, are the learning formulas right, how fast is it?
  net.py train [minutes] [strict]  practise; saves saved/elbow-net.npz; run again to go on. Start with strict 0.03, then 1 when it can move. Stops at 20% battery
  net.py exam             the network against aim.py and the plain spring, in Nexus"""
import os, re, subprocess, sys, time
for lib in ('OPENBLAS', 'OMP'): os.environ.setdefault(lib + '_NUM_THREADS', '1')          # one core is twice as fast as all 14 here; must come before numpy
from pathlib import Path
import numpy as np
import one
from one import KP, KV, UP, DOWN, FAST, LIMIT, G, STEP, DAMP, ARM, body
from aim import RANGE, Nerves

SAVE = Path(__file__).parent / 'saved' / 'elbow-net.npz'
A = body(); LOW, HIGH = LIMIT; MID, HALF = (LOW + HIGH) / 2, (HIGH - LOW) / 2
NOW, MEMORY, REACH = 11, 9, .5                            # signals per moment, moments remembered (150 ms: longer than the longest delay), radians per 1.0 of the network
SEEN = NOW * MEMORY + 1; TRUTH = 7                        # inputs; and what only the teacher sees while practising
place = lambda q: (q - MID) / HALF                        # joint position: -1 at one limit, +1 at the other

def signals(q, w, acc, pull, tilt, spin, turning, ax, az, order):
    """One moment, as in our list: joint position, speed, acceleration, tension, last command; and at the base (later: the head) tilt, turning speed, turning acceleration, acceleration with gravity."""
    c, s = np.cos(tilt), np.sin(tilt); up = az + G
    return np.stack([place(q), w / 10, acc / 100, pull / UP, place(order), s, c, spin / 5, turning / 30, (c * ax + s * up) / G, (c * up - s * ax) / G], -1).astype(np.float32)

class Net:
    """Two layers of 64. Small and plain on purpose."""
    def __init__(self, rng, n, out, last):
        self.p = []
        for a, b, g in ((n, 64, 1.), (64, 64, 1.), (64, out, last)): m = rng.normal(size=(a, b)); self.p += [(m / np.linalg.norm(m, axis=0) * g).astype(np.float32), np.zeros(b, np.float32)]
    def __call__(self, x):
        W1, b1, W2, b2, W3, b3 = self.p; h1 = np.tanh(x @ W1 + b1); h2 = np.tanh(h1 @ W2 + b2); self.h = x, h1, h2; return h2 @ W3 + b3
    def back(self, d):
        """How every number in the network should change, given how the output should change."""
        x, h1, h2 = self.h; W1, _, W2, _, W3, _ = self.p; d2 = d @ W3.T * (1 - h2 ** 2); d1 = d2 @ W2.T * (1 - h1 ** 2)
        return [x.T @ d1, d1.sum(0), h1.T @ d2, d2.sum(0), h2.T @ d, d.sum(0)]

class Adam:
    def __init__(self, p): self.m, self.v, self.t = [np.zeros_like(x) for x in p], [np.zeros_like(x) for x in p], 0
    def step(self, p, g, lr, most=.5):
        size = np.sqrt(sum(float((x ** 2).sum()) for x in g)); f = min(1, most / (size + 1e-8)); self.t += 1
        for i, x in enumerate(g):
            x = x * f; self.m[i] += .1 * (x - self.m[i]); self.v[i] += .001 * (x * x - self.v[i])
            p[i] -= (lr * self.m[i] / (1 - .9 ** self.t) / (np.sqrt(self.v[i] / (1 - .999 ** self.t)) + 1e-8)).astype(np.float32)

class World:
    """n arms at once, in our exact math. Every arm has its own weight, base movement, delay and noise, and is told none of them.
    level 0: nothing late, no noise. level 1: every arm somewhere from 0 to 100 ms and 0 to 2%."""
    KEEP = 64; STRICT = .03                                # points lost per decision for being 1.7 degrees past the position (0.3 is free, never more than twice this)
    def __init__(self, n, rng, level=0., moving=0.):
        self.n, self.rng, self.level, self.moving = n, rng, level, moving; z = lambda *s: np.zeros((n, *s)); self.i = np.arange(n)
        self.q, self.w, self.kg, self.goal, self.side, self.clock, self.since, self.left, self.life, self.noise, self.turn0 = (z() for _ in range(11)); self.late = np.zeros(n, int)
        self.size, self.hz, self.phase = z(3), z(3), z(3); self.past = np.zeros((self.KEEP, 10, n)); self.sent = np.zeros((self.KEEP, n)); self.t = 0; self.mem = np.zeros((n, MEMORY, NOW), np.float32); self.fresh(np.ones(n, bool))
    def base(self):
        """Tilt, turning speed and acceleration of the upper arm, and the push at the shoulder."""
        k = 2 * np.pi * self.hz; a = k * self.clock[:, None] + self.phase; s, c = np.sin(a), np.cos(a); x = self.size
        return self.turn0 + x[:, 2] * s[:, 2], x[:, 2] * k[:, 2] * c[:, 2], -x[:, 2] * k[:, 2] ** 2 * s[:, 2], -x[:, 0] * k[:, 0] ** 2 * s[:, 0], -x[:, 1] * k[:, 1] ** 2 * s[:, 1]
    def fresh(self, who):
        r, m = self.rng, int(who.sum())
        if not m: return
        self.kg[who] = np.where(r.random(m) < .1, r.uniform(12, 35, m), r.uniform(0, 12, m)) * (r.random(m) > .15); self.q[who] = r.uniform(LOW, HIGH, m); self.w[who] = 0; self.clock[who] = 0; self.life[who] = r.uniform(3, 6, m)
        go = r.random(m) < self.moving; self.size[who] = r.uniform(0, 1, (m, 3)) * [.1, .1, np.radians(40)] * go[:, None]; self.hz[who] = r.uniform(.4, 1.6, (m, 3)); self.phase[who] = r.uniform(0, 2 * np.pi, (m, 3)); self.turn0[who] = np.where(r.random(m) < .5, r.uniform(-np.pi, np.pi, m), 0) * go
        self.late[who] = np.round(r.uniform(0, 24 * self.level, m)); self.noise[who] = r.uniform(0, .02 * self.level, m); self.order_new(who); tilt, spin, turning, ax, az = self.base()
        for k, v in enumerate((self.q, self.w, tilt, spin, turning, ax, az)): self.past[:, k, who] = v[who]
        self.past[:, 7:, who] = 0; self.sent[:, who] = self.q[who]; self.mem[who] = self.sense()[who][:, None]
    def order_new(self, who): m = int(who.sum()); self.goal[who] = self.rng.uniform(LOW, HIGH, m); self.since[who] = 0; self.left[who] = self.rng.uniform(.3, 1.6, m); self.side[who] = np.sign(self.goal[who] - self.q[who])
    def sense(self):
        k = self.late // 2; at = lambda c, back=0: self.past[(self.t - k - back) % self.KEEP, c, self.i]; mean = lambda c: sum(at(c, b) for b in range(4)) / 4; e = self.noise; r = lambda x: e * RANGE[x] * self.rng.uniform(-1, 1, self.n)
        speed, spin = at(1), at(3); acc, turning = (speed - at(1, 4)) / (4 * STEP), (spin - at(3, 4)) / (4 * STEP)
        return signals(at(0) + r('angle'), speed + r('speed'), acc + r('acc'), mean(7) + r('pull'), at(2) + r('tilt'), spin + r('spin'), turning + r('turning'), mean(5) + r('push'), mean(6) + r('push'), self.sent[self.t % self.KEEP])
    def seen(self): return np.concatenate([self.mem.reshape(self.n, -1), place(self.goal)[:, None].astype(np.float32)], 1)
    def truth(self): return np.stack([place(self.q), self.w / 10, self.kg / 10, self.late / 24, self.noise * 50, self.goal - self.q, self.since], -1).astype(np.float32)
    def act(self, a):
        """One decision: four physics steps. Gives the points."""
        order = np.clip(self.goal + REACH * a, LOW - 1.5, HIGH + 1.5); before = self.sent[self.t % self.KEEP].copy(); out = self.late - self.late // 2; kg = self.kg; I, M = A['i'] + A['m'] * A['r'] ** 2 + kg * A['far'] ** 2, A['m'] * A['r'] + kg * A['far']; used = 0; L = A['long']; fine = 6; dt = STEP / fine
        for _ in range(4):
            self.t += 1; self.sent[self.t % self.KEEP] = order; o = self.sent[(self.t - out) % self.KEEP, self.i]; tilt, spin, turning, sx, sz = self.base(); c, s = np.cos(tilt), np.sin(tilt)
            ax, az = sx + L * (c * turning - s * spin ** 2), sz + L * (s * turning + c * spin ** 2) + G; q, w = self.q, self.w; want = KP * (o - q) - KV * w; most = np.where(want > 0, UP, DOWN) * np.clip(1 - np.sign(want) * w / FAST, 0, 1.4); total = 0
            for f in range(fine):
                pull = np.clip(KP * (o - q) - KV * w, -most, most); total = total + pull; b = q + tilt + spin * dt * f; w = w + dt * (pull - DAMP * w - I * turning - M * (np.cos(b) * ax + np.sin(b) * az)) / (I + ARM); q = q + dt * w; stop = (q < LOW) | (q > HIGH); q = np.clip(q, LOW, HIGH); w = np.where(stop, 0, w)
            self.q, self.w = q, w; self.clock += STEP; tilt, spin, turning, sx, sz = self.base()
            for k, v in enumerate((q, w, tilt, spin, turning, sx, sz, total / fine)): self.past[self.t % self.KEEP, k] = v
            used = used + (total / fine / UP) ** 2 / 4
        self.since += 4 * STEP; e = abs(q - self.goal); over = np.clip(self.side * (q - self.goal), 0, .5) * (self.side != 0)
        points = .5 * np.exp(-(e / .2) ** 2) + .5 * np.exp(-(e / .03) ** 2) - .3 * np.minimum(e, 1.5) - self.STRICT * np.clip((over - .005) / .03, 0, 2) - .02 * used - .02 * np.minimum((order - before) ** 2, 4)
        self.error = e; self.mem = np.concatenate([self.mem[:, 1:], self.sense()[:, None]], 1); return points
    def next(self):
        """New orders for those whose time is up; a new arm after a few seconds. Gives who was replaced."""
        done = self.clock > self.life; new = (self.since > self.left) & ~done; self.order_new(new) if new.any() else None; self.fresh(done); return done

class Pupil:
    """The network in Nexus or on the page: same use as Aim."""
    def __init__(self, net, q): self.net, self.mem, self.sent, self.q = net, None, float(q), float(q); self.kg = 0.
    def order(self, goal, f, spring=None):
        f = f or dict(angle=self.q, speed=0., acc=0., pull=0., tilt=0., spin=0., turning=0., push=np.zeros(2)); goal = float(np.clip(goal, LOW, HIGH))
        now = signals(*(np.float64(x) for x in (f['angle'], f['speed'], f['acc'], f['pull'], f['tilt'], f['spin'], f['turning'], f['push'][0], f['push'][1], self.sent)))
        self.mem = np.repeat(now[None], MEMORY, 0) if self.mem is None else np.concatenate([self.mem[1:], now[None]]); x = np.concatenate([self.mem.ravel(), [place(goal)]]).astype(np.float32)
        self.sent = float(np.clip(goal + REACH * (self.net(x[None])[0, 0] if self.net else 0.), LOW - 1.5, HIGH + 1.5))
    def step(self): return self.sent

class School:
    """PPO, the usual way to practise: try, see what gave more points than expected, do a little more of that."""
    def __init__(self, seed=0, n=512):
        self.rng = r = np.random.default_rng(seed); self.w = World(n, r); self.pi, self.v = Net(r, SEEN, 1, .01), Net(r, SEEN + TRUTH, 1, 1.); self.logstd = np.array([-1.], np.float32); self.oa, self.ov = Adam(self.pi.p + [self.logstd]), Adam(self.v.p); self.lr, self.rounds, self.settled = 3e-4, 0, []
    def round(self, T=32, epochs=4, batch=2048, gamma=.97, lam=.95):
        w, n, r = self.w, self.w.n, self.rng; X, H, P, R, V, D, B, E = [], [], [], [], [], [], [], []; std = np.exp(self.logstd[0])
        for _ in range(T):
            x, h = w.seen(), w.truth(); m = self.pi(x)[:, 0]; z = r.normal(size=n).astype(np.float32); a = m + std * z; R.append(w.act(a).astype(np.float32)); X.append(x); H.append(np.concatenate([x, h], 1)); P.append((a, -.5 * z * z - self.logstd[0])); V.append(self.v(H[-1])[:, 0])
            ok = (w.since > .6) & (w.kg < 12); E.append(w.error[ok]); last = np.concatenate([w.seen(), w.truth()], 1); end = self.v(last)[:, 0]; D.append(w.next()); B.append(end)      # B: worth of the moment before a new order or a new arm
        adv, g = np.zeros((T, n), np.float32), 0
        for t in reversed(range(T)): nxt = B[t] if t == T - 1 else np.where(D[t], B[t], V[t + 1]); g = R[t] + gamma * nxt - V[t] + gamma * lam * np.where(D[t], 0, g); adv[t] = g
        X, H, a0, l0, V, adv = np.concatenate(X), np.concatenate(H), np.concatenate([p[0] for p in P]), np.concatenate([p[1] for p in P]), np.concatenate(V), adv.ravel(); ret = adv + V; adv = (adv - adv.mean()) / (adv.std() + 1e-8); kls = []
        for _ in range(epochs):
            for i in np.array_split(r.permutation(len(X)), len(X) // batch):
                k = len(i); m = self.pi(X[i])[:, 0]; s2 = np.exp(2 * self.logstd[0]); d = a0[i] - m; ratio = np.exp(np.clip(-.5 * d * d / s2 - self.logstd[0] - l0[i], -10, 10)); use = np.where((ratio > 1.2) & (adv[i] > 0) | (ratio < .8) & (adv[i] < 0), 0, -adv[i] * ratio) / k
                ga = self.pi.back((use * d / s2)[:, None].astype(np.float32)); gs = np.array([(use * (d * d / s2 - 1)).sum() - .002], np.float32); self.oa.step(self.pi.p + [self.logstd], ga + [gs], self.lr); self.logstd[:] = np.clip(self.logstd, -4, 0)
                e = self.v(H[i])[:, 0] - ret[i]; self.ov.step(self.v.p, self.v.back((e / k)[:, None].astype(np.float32)), 1e-3); kls.append(float((l0[i] - (-.5 * d * d / s2 - self.logstd[0])).mean()))
        kl = np.mean(kls); self.lr = float(np.clip(self.lr * (1 / 1.3 if kl > .015 else 1.3 if kl < .005 else 1), 5e-5, 1e-3)); self.rounds += 1; E = np.concatenate(E); err = float(np.degrees(E.mean())) if len(E) else 90.; self.settled = (self.settled + [err])[-10:]
        return float(np.mean(R)), err
    def harder(self):
        """One thing at a time: first the base starts moving, then delay and noise grow. Only while it keeps up."""
        if len(self.settled) < 10 or np.mean(self.settled) > (2.5 if self.w.moving < .5 else 3.5): return
        if self.w.moving < .5: self.w.moving = min(.5, self.w.moving + .1)
        elif self.w.level < 1: self.w.level = min(1, self.w.level + .05)
        else: return
        self.settled = []
    def save(self, pi): SAVE.parent.mkdir(exist_ok=True); np.savez(SAVE, *pi, *self.v.p, logstd=self.logstd, stage=[self.w.moving, self.w.level, self.rounds, self.lr])

def load():
    d = np.load(SAVE); net = Net(np.random.default_rng(0), SEEN, 1, 1.); net.p = [d[f'arr_{i}'] for i in range(6)]; return net

def exam_runs(make, ms, pc):
    """The same 36 runs as test A with delay and noise."""
    C = [(kg, to, s) for kg in one.WEIGHTS[:3] for to in one.TARGETS for s in range(3)]; to = np.array([c[1] for c in C]); ts = np.arange(int(1.7 / STEP)) * STEP; d = round(ms / 1000 / STEP)
    Q, _ = one.nexus([c[0] for c in C], np.radians(to[:, None] * (ts >= one.REST - 1e-9)), [0.] * len(C), aims=[make(d, pc / 100) for _ in C], nerves=[Nerves(STEP, d, pc / 100, seed=i) for i in range(len(C))]); q = np.degrees(Q[..., 0]); last = q[:, -120:]
    return dict(past=float((q.max(1) - to).clip(0).max()), end=float(abs(last.mean(1) - to).max()), shake=float(last.std(1).max()))

def check():
    r = np.random.default_rng(1)
    # 1. learning formulas: compare with tiny real changes
    net = Net(r, 5, 1, 1.); net.p = [p.astype(np.float64) for p in net.p]; x, y = r.normal(size=(7, 5)), r.normal(size=(7, 1)); loss = lambda: .5 * float(((net(x) - y) ** 2).sum()); g = net.back(net(x) - y); worst = 0
    for p, k in zip(net.p, g):
        for _ in range(4): j = tuple(r.integers(0, s) for s in p.shape); p[j] += 1e-6; a = loss(); p[j] -= 2e-6; b = loss(); p[j] += 1e-6; worst = max(worst, abs((a - b) / 2e-6 - k[j]))
    print(f'learning formulas: biggest error {worst:.1e}', 'OK' if worst < 1e-6 else 'WRONG')
    # 2. the practice arm against Nexus: same weights, orders and base movement, no network; and what it feels
    n = 6; T = 480; W = World(n, r); W.fresh(np.ones(n, bool)); W.kg[:] = [0, 5, 10, 0, 5, 10]; W.q[:] = .2; W.goal[:] = .2; W.side[:] = 1; W.turn0[:] = 0; W.phase[:] = 0; W.hz[:] = [.8, 1.2, .6]; W.size[:] = 0; W.size[3:] = [.06, .08, .5]; W.late[:] = 12; W.noise[:] = 0; W.clock[:] = 0
    rails = np.zeros((n, T, 3)); t = (np.arange(T) + 1) * STEP
    for e in range(3, n): rails[e] = np.stack([W.size[e, i] * np.sin(2 * np.pi * W.hz[e, i] * t) for i in range(3)], 1)
    lag = np.arctan(2 * np.pi * W.hz * one.RAIL_KV / one.RAIL_KP); W.phase -= lag; W.size *= np.cos(lag)      # in Nexus the base follows its rails a little late
    for k, v in enumerate((W.q, W.w, *W.base())): W.past[:, k] = v
    W.past[:, 7:] = 0; W.sent[:] = .2
    class Watch(Pupil):
        def order(self, *a): super().order(*a); self.log = getattr(self, 'log', []) + [self.mem[-1]]
    pupils = [Watch(None, .2) for _ in range(n)]; Q, _ = one.nexus(W.kg.tolist(), np.where(np.arange(T) < 160, .2, 1.8) * np.ones((n, 1)), [.2] * n, rails=rails, aims=pupils, nerves=[Nerves(STEP, 12, 0.) for _ in range(n)]); mine, felt = [], [W.sense()]
    for i in range(T // 4): W.goal[:] = .2 if i < 40 else 1.8; W.act(np.zeros(n)); mine.append(W.q.copy()); felt.append(W.mem[:, -1])
    gap = np.degrees(abs(np.array(mine).T - Q[:, 3::4, -1])); F = np.array(felt)[:-1]; N = np.array([p.log for p in pupils]).transpose(1, 0, 2); late = slice(30, None); print('practice arm against Nexus, biggest gap (deg): base still', gap[:3, 30:].max().round(2), '| base moving', gap[3:, 30:].max().round(2))
    print('what it feels, middle and biggest difference per signal:', dict(zip('position speed acc tension last-order tilt-s tilt-c spin turning push-forward push-up'.split(), [(round(float(np.median(d)), 3), round(float(d.max()), 2)) for d in np.moveaxis(abs(F - N)[late], 2, 0)])))
    # 3. speed
    s = School(); t0 = time.time(); [s.round() for _ in range(4)]; d = (time.time() - t0) / 4; print(f'one round: {512 * 32} decisions in {d:.2f} s = {512 * 32 / d / 60 / 60:.1f} minutes of practice per second')

def battery():
    """Battery in %, or 100 when on power."""
    t = subprocess.run(['pmset', '-g', 'batt'], capture_output=True, text=True).stdout; m = re.search(r'(\d+)%', t); return 100 if 'AC Power' in t or not m else int(m[1])

def train(minutes=10., strict=.03, seed=0, least=20):
    World.STRICT = strict
    s = School(seed); t0 = time.time()
    if SAVE.exists():
        d = np.load(SAVE); s.pi.p, s.v.p = [d[f'arr_{i}'] for i in range(6)], [d[f'arr_{i}'] for i in range(6, 12)]; s.logstd = d['logstd']; s.w.moving, s.w.level, s.rounds, s.lr = float(d['stage'][0]), float(d['stage'][1]), int(d['stage'][2]), float(d['stage'][3]); s.w.fresh(np.ones(s.w.n, bool)); print('continues from round', s.rounds)
    print('battery', battery(), '%', flush=True); calm = [p.copy() for p in s.pi.p]; tally = []          # calm: the average of the last networks, steadier than any single one
    while time.time() - t0 < minutes * 60:
        pts, err = s.round(); s.harder(); tally = (tally + [(pts, err)])[-50:]
        for c, p in zip(calm, s.pi.p): c += .02 * (p - c)
        if s.rounds % 50 == 0: s.save(calm)
        if s.rounds % 25 == 0 and battery() <= least: print(f'battery at {least}%: stopped'); break
        if s.rounds % 50 == 0: print(f'{(time.time() - t0) / 60:5.1f} min | round {s.rounds} | points {np.mean([x[0] for x in tally]):.3f} | error once settled {np.mean([x[1] for x in tally]):.2f} deg | base moving {s.w.moving:.0%} | delay and noise {s.w.level:.0%} | tries around {np.exp(s.logstd[0]) * REACH * 57.3:.1f} deg', flush=True)
    return s

def bouncing(make, ms, pc):
    """Holding 90 degrees while the upper arm bounces, slides and swings: how far off, once settled (root mean square, worst arm)."""
    C = [(kg, m) for kg in one.WEIGHTS[:3] for m in (0, 1, 2)]; T = int(2.5 / STEP); t = np.arange(T) * STEP; d = round(ms / 1000 / STEP); rails = np.zeros((len(C), T, 3))
    for e, (_, m) in enumerate(C): rails[e, :, m] = [.1, .1, np.radians(40)][m] * np.sin(2 * np.pi * [1.1, 1.5, .7][m] * t) * np.minimum(1, t / .5)
    Q, _ = one.nexus([c[0] for c in C], np.full((len(C), T), np.pi / 2), [np.pi / 2] * len(C), rails=rails, aims=[make(d, pc / 100, np.pi / 2) for _ in C], nerves=[Nerves(STEP, d, pc / 100, seed=i) for i in range(len(C))])
    return float(np.sqrt(((np.degrees(Q[:, 240:, -1]) - 90) ** 2).mean(1)).max())

def exam():
    import json
    net, out = load(), []; print('                      past it | error at end | shaking | off with a moving base')
    for ms, pc, _ in one.LATE[:3]:
        for name, make in (('network', lambda d, z, q=0.: Pupil(net, q)), ('brake in time', lambda d, z, q=0.: one.Aim(A, q, d, z)), ('plain spring', lambda d, z, q=0.: Pupil(None, q))):
            r = exam_runs(make, ms, pc) | dict(moving=bouncing(make, ms, pc)); out.append(dict(delay=ms, noise=pc, who=name) | {k: round(v, 2) for k, v in r.items()}); print(f"{ms:3} ms {pc}% {name:14} {r['past']:7.2f} | {r['end']:12.2f} | {r['shake']:7.2f} | {r['moving']:6.2f}", flush=True)
    (one.HERE / 'clips' / 'elbow-net.js').write_text('export default ' + json.dumps(out, separators=(',', ':')) + ';\n')

if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else ''
    if what == 'check': check()
    elif what == 'train': train(*map(float, sys.argv[2:4]))
    elif what == 'exam': exam()
    else: print(__doc__)
