"""Better control for one elbow, without a network: go to the right angle, do not swing past it, do not stop short.
1. Plan: a smooth way from here to there that uses only part of the strength and brakes in time.
2. Feel the weight: muscle tension and acceleration together tell how heavy the hand is. The weight is never told.
3. Aim higher: the order is moved past the goal by just enough to carry the weight and to follow the plan.
It uses joint angle, joint acceleration, muscle tension, and the tilt and acceleration of the base.
It guesses speed from how the angle changed. That is stricter than our plan: there the body also feels joint speed and turning speed, and the network (net.py) gets both.
4. Senses are late and noisy: it averages out the noise, and works out where the arm WILL be when its order arrives, from the orders it already sent.
It still only gives orders (angles) to the same spring with the same strength, as a network would."""
import math
import numpy as np

RANGE = dict(angle=np.radians(145), acc=200., tilt=np.radians(90), push=30., turning=50., pull=85., speed=30., spin=10.)       # what "2% noise" is 2% of (rad, rad/s2, m/s2, Nm)

class Nerves:
    """Between the arm and its control. Half of the delay is on the way in (senses), half on the way out (orders to the muscles).
    delay: in physics steps (1/240 s), there and back together. noise: 0.02 = every sense is wrong by a random amount of up to 2% of its range, new at every decision."""
    def __init__(self, dt, delay=0, noise=0., seed=0):
        self.dt, self.into, self.out, self.noise, self.rng, self.rng2 = dt, delay // 2, delay - delay // 2, noise, np.random.default_rng(seed), np.random.default_rng(seed + 10 ** 6); self.was, self.pulls, self.sent = [], [], []
    def now(self, q, w, base, basew): self.was.append((q, w, base[2], *basew)); del self.was[:-60]
    def pull(self, p): self.pulls.append(p); del self.pulls[:-60]
    def read(self, n=4):
        """What the control gets at a decision: averages over the n steps that ended `into` steps ago. Nothing before the first signal arrives."""
        k = self.into
        if len(self.was) < n + k + 1 or len(self.pulls) < n + k: return None
        a, b = self.was[-1 - k - n], self.was[-1 - k]; T = n * self.dt; pulls = self.pulls[-n - k:len(self.pulls) - k]
        f = dict(angle=b[0], acc=(b[1] - a[1]) / T, tilt=b[2], push=np.array([b[3] - a[3], b[4] - a[4]]) / T, turning=(b[5] - a[5]) / T, pull=float(np.mean(pulls)))
        speeds = dict(speed=b[1], spin=b[5]); speeds = {x: v + self.noise * RANGE[x] * self.rng2.uniform(-1, 1) for x, v in speeds.items()}      # felt too, but Aim does not use them
        return speeds | {x: v + self.noise * RANGE[x] * self.rng.uniform(-1, 1, np.shape(v)) for x, v in f.items()}
    def order(self, goal):
        """Puts an order on the way to the muscle, and gives the one that arrives now."""
        self.sent.append(goal); del self.sent[:-60]; return self.sent[max(0, len(self.sent) - 1 - self.out)]

class Track:
    """Best guess of an angle and its speed, from noisy angles and accelerations (a Kalman filter)."""
    def __init__(self, x, dt, bad_angle, bad_acc): self.x, self.v, self.dt = float(x), 0., dt; self.P = np.diag([1e-4 + bad_angle ** 2, .01]); self.R = bad_angle ** 2 + 1e-8; g = np.array([dt * dt / 2, dt]); self.Q = np.outer(g, g) * (bad_acc ** 2 + .25)
    def see(self, angle, acc):
        d = self.dt; F = np.array([[1, d], [0, 1]]); self.x += self.v * d + acc * d * d / 2; self.v += acc * d; self.P = F @ self.P @ F.T + self.Q
        k = self.P[:, 0] / (self.P[0, 0] + self.R); e = angle - self.x; self.x += k[0] * e; self.v += k[1] * e; self.P = self.P - np.outer(k, self.P[0])

class Aim:
    def __init__(self, arm, q, delay=0, noise=0., kg=0.):
        """arm: what the body knows about itself (weight, distance and inertia of the empty forearm + hand, and so on).
        delay, noise: how late (physics steps) and how noisy it expects its senses to be. With 0 it believes them completely, as if they were from now."""
        self.a, self.kg, self.goal, self.plan, self.delay = arm, kg, None, None, delay; self.q = float(q); self.v = self.acc = 0.; self.t = self.T = 0.
        self.planned, self.elbow, self.sent, self.sure = kg, np.zeros(3), [], 25.; self.off = {x: noise * r / math.sqrt(3) for x, r in RANGE.items()}; dt = 4 * arm['step']
        self.trust = 1 - delay * arm['step'] / .2                    # a push of the base that is felt late is worth less: half at 100 ms
        self.arm, self.base, self.calm = Track(q, dt, self.off['angle'], self.off['acc']), None, 1. if noise == 0 else .5

    # turning force needed for angle b (from straight down), its acceleration, and the acceleration of the elbow point (forward, up)
    def need(self, b, bb, ax, az, kg):
        a = self.a; g = np.cos(b) * ax + np.sin(b) * (az + a['g'])
        return (a['i'] + a['m'] * a['r'] ** 2 + kg * a['far'] ** 2) * bb + (a['m'] * a['r'] + kg * a['far']) * g

    def feel(self, f):
        """Compare the pull of the last moments with the movement it caused: what is left over is the weight in the hand."""
        a, L, off = self.a, self.a['long'], self.off; dt = self.arm.dt
        if self.base is None: self.base = Track(f['tilt'], dt, off['tilt'], off['turning'])
        q0, t0 = self.arm.x, self.base.x; self.arm.see(f['angle'], f['acc']); self.base.see(f['tilt'], f['turning'])
        v, vt, tt = self.arm.v - f['acc'] * dt / 2, self.base.v - f['turning'] * dt / 2, f['turning']; t = (t0 + self.base.x) / 2; b = (q0 + self.arm.x) / 2 + t      # the middle of the last moment
        ax = f['push'][0] + L * (np.cos(t) * tt - np.sin(t) * vt ** 2); az = f['push'][1] + L * (np.sin(t) * tt + np.cos(t) * vt ** 2); self.elbow = self.elbow + self.calm * (np.array([ax, az, tt]) - self.elbow)
        empty = self.need(b, f['acc'] + tt, ax, az, 0.); per_kg = self.need(b, f['acc'] + tt, ax, az, 1.) - empty; known = empty + a['damp'] * v + a['arm'] * f['acc']
        if min(self.arm.x - a['low'], a['high'] - self.arm.x) < .003 + off['angle']: return                                                       # a stop also pushes: learn nothing there
        blur = .04 + off['pull'] ** 2 + ((a['i'] + a['m'] * a['r'] ** 2 + self.kg * a['far'] ** 2) * off['acc']) ** 2 + ((a['m'] * a['r'] + self.kg * a['far']) * off['push']) ** 2
        self.sure += .01; miss = f['pull'] - known - per_kg * self.kg
        if miss ** 2 > 12 * (per_kg ** 2 * self.sure + blur): self.sure += 9.                         # far more than noise: the weight changed
        gain = self.sure * per_kg / (per_kg ** 2 * self.sure + blur); self.kg = float(np.clip(self.kg + gain * miss, 0, 80)); self.sure *= 1 - gain * per_kg

    def ahead(self):
        """Where the arm will be when the next order arrives: from the last thing felt, through every order that is already on its way."""
        a, q, v, kg = self.a, self.arm.x, self.arm.v, self.kg; kp, kv = self.spring; ax, az, tt = map(float, self.elbow * self.trust); d = self.delay; dt = a['step'] / 2
        if not d: return q, v, self.base.x if self.base else 0.
        turn, vt = self.base.x, self.base.v; sent = self.sent[-d:]; sent = [sent[0]] * (d - len(sent)) + sent if sent else [q] * d
        I = a['i'] + a['m'] * a['r'] ** 2 + kg * a['far'] ** 2; M = a['m'] * a['r'] + kg * a['far']
        for o in sent:
            for _ in range(2):
                b = q + turn; pull = kp * (o - q) - kv * v; most = (a['up'] if pull > 0 else a['down']) * min(1.4, max(0., 1 - (v if pull > 0 else -v) / a['fast'])); pull = max(-most, min(most, pull))
                v += dt * (pull - a['damp'] * v - I * tt - M * (math.cos(b) * ax + math.sin(b) * (az + a['g']))) / (I + a['arm']); q += dt * v; turn += dt * vt
                if q < a['low'] or q > a['high']: q, v = min(a['high'], max(a['low'], q)), 0.
        return q, v, turn

    def reachable(self, goal, turn):
        """The furthest angle on the way that the strength can still hold (a little is kept in reserve)."""
        a, way = self.a, np.linspace(self.q, goal, 60); hold = self.need(way + turn, 0, 0, 0, self.kg); up = goal > self.q
        bad = hold > .93 * a['up'] if up else hold < -.93 * a['down']
        return float(goal if not bad.any() else way[max(0, np.argmax(bad) - 1)])

    def route(self, goal, turn):
        """The quickest smooth way (fifth-order curve) that never passes the goal or turns back, needs at most 75% of the strength and half the top speed.
        If there is none, the one that breaks these rules least."""
        a = self.a; s = np.linspace(0, 1, 25); fade = lambda v: np.clip(1 - v / a['fast'], .05, 1); best = None; self.planned = self.kg; low, high = min(goal, self.q), max(goal, self.q)
        for T in np.geomspace(.2 if abs(self.v) < 1 else .08, 3, 36):
            A = np.array([[1, 1, 1], [3, 4, 5], [6, 12, 20.]]); c = np.linalg.solve(A, [goal - self.q - self.v * T - self.acc * T * T / 2, -self.v * T - self.acc * T * T, -self.acc * T * T])
            q = self.q + self.v * T * s + self.acc * T * T / 2 * s ** 2 + c[0] * s ** 3 + c[1] * s ** 4 + c[2] * s ** 5
            v = (self.v * T + self.acc * T * T * s + 3 * c[0] * s ** 2 + 4 * c[1] * s ** 3 + 5 * c[2] * s ** 4) / T; bb = (self.acc * T * T + 6 * c[0] * s + 12 * c[1] * s ** 2 + 20 * c[2] * s ** 3) / T ** 2
            f = self.need(q + turn, bb, 0, 0, self.kg); hold = self.need(q + turn, 0, 0, 0, self.kg); top = np.maximum(.75, np.minimum(.97, abs(hold) / np.where(hold > 0, a['up'], a['down']) + .06))
            hard = max((f / (top * a['up'] * fade(v))).max(), (-f / (top * a['down'] * fade(-v))).max(), abs(v).max() / max(.5 * a['fast'], abs(self.v))) - 1; past = max(0., q.max() - high - .002, low - q.min() - .002)
            bad = max(0., hard) + 20 * past
            if best is None or bad < best[0]: best = bad, c, T
            if bad == 0: break
        _, self.plan, self.T = best; self.t = 0.; self.from_ = self.q, self.v, self.acc

    def order(self, goal, f, spring):
        """Once per decision: feel, look ahead, and plan again if something changed."""
        self.spring = spring; goal = float(np.clip(goal, self.a['low'], self.a['high']))
        if f: self.feel(f)
        q, v, self.turn = self.ahead() if f else (self.q, self.v, self.base.x if self.base else 0.); self.vt = self.base.v if self.base else 0.
        lost = abs(q - self.q) > .08 + self.off['angle'] + .015 * abs(self.v)
        surprise = self.goal is not None and abs(self.kg - self.planned) > .3 + .1 * self.planned + (2 * math.sqrt(self.sure) if self.off['pull'] else 0)
        if lost or surprise: self.q, self.v, self.acc = q, v, 0.                                       # the plan was wrong: start again from where the arm will really be
        to = self.reachable(goal, self.turn)
        if self.goal is None or lost or surprise or abs(to - self.goal) > (.004 if to == goal else .03): self.goal = to; self.route(to, self.turn)

    def step(self):
        """Every physics step: the next point of the plan, and the order that brings the spring there."""
        a = self.a; kp, kv = self.spring; self.turn += self.vt * a['step']; turn = self.turn; self.t += a['step']; T, s = self.T, min(1., self.t / self.T); q0, v0, a0 = self.from_; c = self.plan
        self.q = q0 + v0 * T * s + a0 * T * T / 2 * s * s + c[0] * s ** 3 + c[1] * s ** 4 + c[2] * s ** 5
        self.v = (v0 * T + a0 * T * T * s + 3 * c[0] * s ** 2 + 4 * c[1] * s ** 3 + 5 * c[2] * s ** 4) / T; self.acc = (a0 * T * T + 6 * c[0] * s + 12 * c[1] * s ** 2 + 20 * c[2] * s ** 3) / T ** 2
        if self.t >= T: self.q, self.v, self.acc = self.goal, 0., 0.
        ax, az, tt = self.elbow * self.trust; f = self.need(self.q + turn, self.acc + tt, ax, az, self.kg) + a['damp'] * self.v + a['arm'] * self.acc
        self.sent.append(float(self.q + (f + kv * self.v) / kp)); del self.sent[:-60]; return self.sent[-1]
