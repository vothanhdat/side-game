"""Small test A, live: Nexus runs one arm in real time and the page can change the orders while it moves.
Run: npm run live     (or .venv/bin/python live.py)     It only works while somebody is watching.
Only this computer can reach it, and only pages from this computer may send orders."""
import errno, json, queue, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen
import numpy as np
from one import nx, xml, strength, KP, KV, G, STEP, WEIGHTS, RAIL_KP, RAIL_KV, PASSES, body, pulls
from aim import Aim, Nerves
import net

PORT, FPS, STEPS = 5181, 60, 4
BASES = ['up', 'forward', 'turn', 'over']
order = dict(goal=90., kg=5, base=[], limp=False, rate=1., how='aim', delay=0, noise=0, ready=True)          # how: aim (brake in time), net (the network) or spring; delay in ms, there and back; noise in %; ready: it expects both          # what the page asks for
watchers, lock = set(), threading.Lock()

class Arm:
    """One copy per weight. The chosen one is used; when the weight changes, the next copy takes over at the same angle, at rest."""
    def __init__(self):
        self.view = v = nx.NexusViewer(320, 200, True); v.with_backend('metal'); v.init_backend(); v.set_up_axis(nx.Vec3.Z)
        self.state, self.arms = nx.NexusState(), []
        with tempfile.TemporaryDirectory() as d:
            for e, kg in enumerate(WEIGHTS):
                if e: self.state.add_environment()
                f = Path(d) / f'{e}.xml'; f.write_text(xml(kg, True)); self.arms.append(self.state.load_mjcf_robot(v, e, str(f), False))
        self.state.set_rbd_solver_params(internal_pgs_iterations=PASSES); self.state.set_rbd_timestep(STEP, 4); self.state.finalize(v); self.state.set_rbd_gravity(v, nx.Vec3(0, 0, -G)); self.pipe = nx.NexusPipeline()
        self.k = [self.arms[0].joint_dofs(x)[0] for x in ('x', 'z', 'turn', 'elbowL')]; self.e, self.time, self.size = None, 0., dict.fromkeys(BASES, 0.)
        self.q, self.w = np.zeros(4), np.zeros(4); self.aim, self.way, self.kg = None, None, 0.; self.use(WEIGHTS.index(order['kg']))
    def use(self, e):
        p = [0.] * self.arms[e].n_dofs
        for k, v in zip(self.k, self.q): p[k] = float(v)
        self.state.set_robot_qpos(self.view, self.arms[e], p); self.e = e; self.read()
    def read(self):
        r = self.arms[self.e]; self.q = np.asarray(self.state.robot_state(self.view, r)[0])[self.k].astype(float); self.w = np.asarray(self.state.robot_qvel(self.view, r))[self.k].astype(float)
    def rails(self, on):
        """Where the base should be now. Every movement grows and fades smoothly, so switching never jerks."""
        self.time += STEP; t = 2 * np.pi * self.time
        for b in BASES: self.size[b] += np.clip((b in on) - self.size[b], -STEP / (2 if b == 'over' else .7), STEP / (2 if b == 'over' else .7))
        s = {b: v * v * (3 - 2 * v) for b, v in self.size.items()}
        return [.1 * np.sin(1.1 * t) * s['forward'], .1 * np.sin(1.5 * t) * s['up'], np.radians(40 * np.sin(.7 * t) * s['turn'] + 180 * s['over'])]
    def frame(self, o):
        reset = o['kg'] != WEIGHTS[self.e]
        if reset: self.use(WEIGHTS.index(o['kg']))
        first, rails, used, orders = self.q.tolist(), [], 0., []; smart = o['how'] != 'spring' and not o['limp']
        way = (smart and o['how'], o['delay'], o['noise'], o['ready'])
        if reset or way != self.way:                                                                # start fresh; after a new weight it still believes the old one: it is not told
            self.kg = self.aim.kg if isinstance(self.aim, Aim) else self.kg; self.way = way; self.nerves = Nerves(STEP, round(o['delay'] / 1000 / STEP), o['noise'] / 100)
            self.aim = net.Pupil(net.load(), self.q[3]) if smart and o['how'] == 'net' else Aim(body(), self.q[3], *((round(o['delay'] / 1000 / STEP), o['noise'] / 100) if o['ready'] else (0, 0.)), kg=self.kg) if smart else None
        for n in range(STEPS):
            goal = np.radians(o['goal'])
            if smart:
                self.nerves.now(self.q[3], self.w[3], self.q[:3], self.w[:3])
                if n == 0: self.aim.order(goal, self.nerves.read(STEPS), (KP, KV))
                goal = self.aim.step()
            goal = self.nerves.order(float(goal)); orders.append(goal); most, used = strength(goal, self.q[3], self.w[3]) if not o['limp'] else (0., 0.); before = pulls(goal, self.q[3], self.w[3], most); rails.append(self.rails(o['base'])); r = self.arms[self.e]
            r.set_pd_gains(self.k, [*map(float, RAIL_KP), KP], [*map(float, RAIL_KV), KV], [1e6] * 3 + [float(most)])
            self.state.set_robot_targets(self.view, r, [*map(float, rails[-1]), float(goal)], self.k); self.pipe.simulate(self.view, self.state); self.read()
            if smart: self.nerves.pull((before + pulls(goal, self.q[3], self.w[3], most)) / 2)
        return dict(q=self.q.round(5).tolist(), used=round(float(used), 3), goal=o['goal'], kg=o['kg'], limp=o['limp'], rails=np.round(rails, 6).tolist(), orders=np.round(orders, 6).tolist(), felt=round(self.aim.kg, 1) if isinstance(self.aim, Aim) else None, **({'start': first} if reset else {}))

def local(origin): return origin is None or urlparse(origin).hostname in ('localhost', '127.0.0.1')

class Page(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def head(self, code, kind):
        self.send_response(code); self.send_header('Content-Type', kind); self.send_header('Cache-Control', 'no-store')
        if self.headers.get('Origin'): self.send_header('Access-Control-Allow-Origin', self.headers['Origin'])
        self.end_headers()
    def allowed(self):
        ok = local(self.headers.get('Origin')) and self.headers.get('Host', '').split(':')[0] in ('localhost', '127.0.0.1')
        if not ok: self.send_error(403)
        return ok
    def do_GET(self):
        if not self.allowed(): return
        if self.path != '/live': self.head(200, 'text/plain; charset=utf-8'); self.wfile.write(b'The live arm is running. Open http://localhost:5180/body3d/index.html#elbow\n'); return
        self.head(200, 'text/event-stream'); mine = queue.Queue(120)
        with lock: watchers.add(mine)
        try:
            while True: self.wfile.write(b'data: ' + mine.get().encode() + b'\n\n'); self.wfile.flush()
        except OSError: pass
        finally:
            with lock: watchers.discard(mine)
    def do_POST(self):
        if not self.allowed(): return
        try:
            new = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0)), 2000))); clean = {}
            if 'goal' in new: clean['goal'] = min(160., max(0., float(new['goal'])))
            if new.get('kg') in WEIGHTS: clean['kg'] = new['kg']
            if 'base' in new: clean['base'] = [b for b in BASES if b in new['base']]
            if 'limp' in new: clean['limp'] = bool(new['limp'])
            if new.get('how') in ('aim', 'spring') or new.get('how') == 'net' and net.SAVE.exists(): clean['how'] = new['how']
            if 'ready' in new: clean['ready'] = bool(new['ready'])
            if new.get('delay') in (0, 50, 100): clean['delay'] = int(new['delay'])
            if new.get('noise') in (0, 1, 2): clean['noise'] = int(new['noise'])
            if new.get('rate') in (1, .25): clean['rate'] = float(new['rate'])
        except (ValueError, TypeError): self.send_error(400); return
        order.update(clean); self.head(200, 'text/plain'); self.wfile.write(b'ok')

if __name__ == '__main__':
    try: server = ThreadingHTTPServer(('127.0.0.1', PORT), Page); server.daemon_threads = True
    except OSError as e:
        if e.errno != errno.EADDRINUSE: raise
        try: running = b'live arm is running' in urlopen(f'http://127.0.0.1:{PORT}/', timeout=2).read()
        except OSError: running = False
        print('The live arm is already running. Open http://localhost:5180/body3d/index.html#elbow' if running else f'Another program is using port {PORT}, so the live arm cannot start.'); raise SystemExit(0 if running else 1)
    arm = Arm(); arm.frame(dict(order)); threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f'live arm ready on http://localhost:{PORT}', flush=True); due = time.perf_counter()
    try:
        while True:
            with lock: seen = list(watchers)
            if not seen: time.sleep(.05); due = time.perf_counter(); continue
            now = time.perf_counter(); due = max(due, now - .1) + 1 / FPS / order['rate']         # never try to catch up more than a tenth of a second
            text = json.dumps(arm.frame(dict(order)), separators=(',', ':'))
            for w in seen:
                try: w.put_nowait(text)
                except queue.Full: pass
            time.sleep(max(0, due - time.perf_counter()))
    except KeyboardInterrupt: pass
