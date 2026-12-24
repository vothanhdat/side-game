"""Physics checks: free drop, limp falls, standing on motors, and balls thrown at the body.
Run one: .venv/bin/python check.py drop|fall|stand|push. Recordings go to clips/ for the page."""
import sys, time
import json
import numpy as np
from sim import *

def save(name, label, note, frames):
    (HERE / 'clips').mkdir(exist_ok=True)
    (HERE / 'clips' / f'{name}.js').write_text('export default ' + json.dumps({'label': label, 'note': note, 'fps': 60, **frames}, separators=(',', ':')) + ';\n')
class Tape:
    def __init__(self): self.bones, self.ball = [], []
    def add(self, pos, quat, ball=None):
        self.bones.append(np.concatenate([pos, quat], 1).round(3).ravel().tolist())
        if ball is not None: self.ball.append(np.asarray(ball).round(3).tolist())
    def out(self): return {'bones': self.bones, **({'ball': self.ball} if self.ball else {})}

def drop():
    w = World(); w.place(0, np.zeros(38), z=2.); w.limp(0); z = []
    for _ in range(90): w.step(); q, pos, _, _ = w.read(0); z.append(pos[0, 2])
    g = 2 * np.polyfit(np.arange(90) * STEP, z, 2)[0]
    print(f'drop: gravity {g:.3f} m/s2, joints moved {np.degrees(abs(q).max()):.3f} deg')

FALLS = [('fallForward', 'Fall forward', .10, 0), ('fallBack', 'Fall back', -.10, 0), ('fallSide', 'Fall sideways', .03, .12)]
def fall(seconds=3):
    w = World(len(FALLS)); lo, hi = (np.radians([j['lim'][k] for j in JOINTS]) for k in (0, 1)); info = []
    for e, (_, _, lean, roll) in enumerate(FALLS): w.place(e, np.zeros(38), lean, roll); w.limp(e); info.append(dict(tape=Tape(), over=0, fast=0, hit=None))
    for i in range(int(seconds / STEP)):
        w.step()
        if i % 4 == 3:
            for e, m in enumerate(info):
                q, pos, quat, v = w.read(e); speed = np.linalg.norm(v, axis=1).max(); m['tape'].add(pos, quat)
                m['over'] = max(m['over'], (q - hi).max(), (lo - q).max()); m['fast'] = max(m['fast'], speed); m['end'] = speed
                if m['hit'] is None and pos[HEAD, 2] < .25: m['hit'] = i * STEP
    for (name, label, _, _), m in zip(FALLS, info):
        save(name, label, 'No strength at all: it just falls.', m['tape'].out())
        print(f"{name}: head down after {m['hit'] and round(m['hit'], 2)} s, fastest bone {m['fast']:.1f} m/s, joints past their limit by {np.degrees(m['over']):.1f} deg, speed at the end {m['end']:.2f} m/s")

def stand(seconds=8):
    """How long do the joints alone keep it standing, and does it drift?"""
    w = World(); goal = np.zeros(38); w.place(0, goal); last = goal; tape = Tape()
    for i in range(int(seconds / STEP)):
        q, pos, quat, _ = w.read(0); used = w.push_towards(0, goal, q, (q - last) / STEP); last = q; w.step()
        if i % 4 == 3: tape.add(pos, quat)
        if i % 480 == 479: print(f'standing {(i + 1) * STEP:.0f} s: head {pos[HEAD, 2]:.3f} m, moved {np.hypot(*pos[HEAD, :2]) * 100:.1f} cm, hardest joint {used.max() * 100:.0f}%', flush=True)
    save('stand', 'Standing', 'Joints hold the pose, nothing pushes.', tape.out())

HEAD = [b['name'] for b in BONES].index('head')
BALL = (.12, 5.)        # radius (m) and weight (kg)
WAYS = {'front': (-1., 0.), 'side': (0., 1.)}
def push(speeds=(2, 4, 6, 8), seconds=3.5):
    """One body per throw, all at the same time. The joints only hold the standing pose: nothing here knows about balance."""
    runs = [(way, v) for way in WAYS for v in speeds]
    w = World(len(runs), ball=BALL); goal = np.zeros(38); n = len(runs)
    last, tapes, down, peak = [goal] * n, [Tape() for _ in runs], [None] * n, [0] * n
    for e in range(n): w.place(e, goal)
    slot = [w.state.body_gpu_index(e, w.balls[e]) for e in range(n)]
    for i in range(int(seconds / STEP)):
        t = i * STEP; seen = [w.read(e) for e in range(n)]
        for e, (way, v) in enumerate(runs):
            q, pos, quat, _ = seen[e]; used = w.push_towards(e, goal, q, (q - last[e]) / STEP); last[e] = q
            if i == 120:
                d, away = np.array(WAYS[way]), 1.0 if way == 'front' else 1.1; fly = (away - .25) / v
                w.throw(e, [pos[2, 0] - d[0] * away, pos[2, 1] - d[1] * away, 1.25], [*(d * v), 9.81 * fly / 2])
            if i > 120: peak[e] = max(peak[e], used.max())
            if down[e] is None and pos[HEAD, 2] < 1.: down[e] = t - .5
        w.step()
        if i % 4 == 3:
            balls = np.asarray(w.state.read_body_poses(w.view)[0])
            for e in range(n): _, pos, quat, _ = w.read(e); tapes[e].add(pos, quat, balls[slot[e]])
    for e, (way, v) in enumerate(runs):
        end = f'falls after {down[e]:.1f} s' if down[e] else 'stays up'
        save(f'{way}{v}', f'Ball from the {way}, {v} m/s', f'5 kg ball. The joints only hold the pose, there is no balance yet: it {end}.', tapes[e].out())
        print(f'{way} {v} m/s: {end}, head at {seen[e][1][HEAD, 2]:.2f} m', flush=True)

if __name__ == '__main__':
    t = time.time(); what = sys.argv[1]
    if what == 'drop': drop()
    if what == 'fall': fall()
    if what == 'push': push()
    if what == 'stand': stand()
    print(f'({time.time() - t:.0f} s)')
