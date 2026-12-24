"""How fast many bodies run at once. Usage: .venv/bin/python speed.py <bodies> <substeps> <light|full> [control]
Bodies fall from slightly different poses, so most of them are lying on the floor with many contacts: a hard case.
`control` also reads every body and sends new joint targets 60 times per second, as training would."""
import sys, time
import numpy as np
from sim import *

n, sub, light, control = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3] == 'light', 'control' in sys.argv
rng = np.random.default_rng(1); t = time.time()
w = World(n, sub, light)
for e in range(n): w.place(e, np.zeros(38), rng.uniform(-.2, .2), rng.uniform(-.2, .2)); w.limp(e)
if control:
    k = list(range(6, w.n))
    for r in w.robots: r.set_pd_gains(w.dof.tolist(), (w.kp * .2).tolist(), (w.kv * .2).tolist(), w.up.tolist())
read = lambda: w.state.read_multibody_links(w.view)
w.step(); read(); setup = time.time() - t
for _ in range(240 if n < 3000 else 120): w.step()          # let them reach the floor
read(); t = time.time(); steps = 0; ctl = 0
while time.time() - t < 6 or steps % 4:
    if control and steps % 4 == 0:
        c = time.time(); read(); goal = [0.] * len(k)
        for r in w.robots: w.state.set_robot_targets(w.view, r, goal, k)
        ctl += time.time() - c
    w.step(); steps += 1
    if steps % 4 == 0: read()                                # wait for the GPU, so the clock is honest
d = time.time() - t; ok = np.isfinite(read()[1]).all()
print(f'{n:5d} bodies, {sub} substeps, {"light" if light else "full "}{" +control" if control else ""}: {d / steps * 1000:6.1f} ms per step = {n * steps * STEP / d:5.0f}x real time, {n * steps / 4 / d:7.0f} decisions/s'
      + (f', control takes {ctl / d * 100:.0f}% of it' if control else '') + f' (setup {setup:.0f} s, {"fine" if ok else "BROKEN"})', flush=True)
