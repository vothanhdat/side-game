"""Small test A: one elbow, no network. The upper arm is held still, only the elbow moves.
It gets an order (an angle), and we compare Nexus with the exact answer from the equation of motion.
Run: .venv/bin/python one.py      The result goes to clips/elbow.js for the page."""
import json, tempfile
from pathlib import Path
import numpy as np
import nexus3d as nx
from sim import HERE, STEP, JOINTS, BONES
from aim import Aim, Nerves

J = next(j for j in JOINTS if j['name'] == 'elbowL')
UP, DOWN, FAST = *map(float, J['torque']), float(J['speed'])
KP, KV, DAMP, ARM, G = max(UP, DOWN) / .5, max(UP, DOWN) / 7.5, .5, .01, 9.81
LIMIT = np.radians(J['lim'])
bone = {b['name']: b for b in BONES}
HAND, PALM = np.array(bone['handL']['at'], float), np.array([0, 0, -.0625])     # the weight sits in the palm

WEIGHTS, TARGETS = [0, 5, 10, 35], [30, 60, 90, 120]
REST, BACK, END = .3, 2.3, 4.                       # wait, go there, go back
CASES = [dict(kg=w, to=t) for w in WEIGHTS for t in TARGETS] + [dict(kg=0, to=160), dict(kg=0, to=None)]   # past the limit; limp from 90
CHANGE = [0, 5, 10, 20, 0]                          # the weight in the hand, a new one every second, while the elbow holds 90
# the base (the upper arm) moves while the elbow holds 90 with 5 kg: forward (m), up (m), turn (degrees) at time s
wave = lambda s, hz: np.sin(2 * np.pi * hz * s) * min(1, s / .5)
MOVES = [('up', lambda s: (0, .1 * wave(s, 1.5), 0)), ('forward', lambda s: (.1 * wave(s, 1.5), 0, 0)), ('swing', lambda s: (0, 0, 40 * wave(s, .8))),
         ('all', lambda s: (.08 * wave(s, 1.1), .08 * wave(s, 1.7), 30 * wave(s, .7))), ('over', lambda s: (0, 0, 90 * (1 - np.cos(np.pi * min(1, s / 2)))))]
MOVE_KG, MOVE_TO, START = 5, 90, .8
PASSES = 4         # how often Nexus goes over all joints per small step. Its default lets coupled joints give about 1 degree; 4 brings it to 0.1
RAIL_KP, RAIL_KV = np.array([1e5, 1e5, 3e4]), np.array([2500., 2500., 1000.])     # strong rails and hinge that carry the base

def xml(kg, rails=False):
    cap = lambda s: f'<geom type="capsule" fromto="{" ".join(map(str, [*s["a"], *s["b"]]))}" size="{s["r"]}" mass="{s["m"]}"/>'
    load = f'<geom type="sphere" size="0.02" pos="{" ".join(map(str, PALM))}" mass="{max(kg, .001)}"/>'       # every copy needs the same number of shapes, so an empty hand holds 1 gram
    base = '<joint name="x" type="slide" axis="1 0 0"/><joint name="z" type="slide" axis="0 0 1"/><joint name="turn" type="hinge" axis="0 -1 0"/>' if rails else ''
    return f'''<mujoco><compiler angle="degree" autolimits="true" inertiafromgeom="true"/>
<worldbody><body name="upperArmL" pos="0 0 1.4">{base}{"".join(map(cap, bone["upperArmL"]["shapes"]))}
<body name="forearmL" pos="0 0 -0.3"><joint name="elbowL" type="hinge" axis="0 -1 0" range="{J["lim"][0]} {J["lim"][1]}" damping="{DAMP}" armature="{ARM}"/>
{"".join(map(cap, bone["forearmL"]["shapes"]))}<body name="handL" pos="{" ".join(map(str, HAND))}">{"".join(map(cap, bone["handL"]["shapes"]))}{load}</body></body></body></worldbody>
<actuator><position joint="elbowL" kp="{KP}" kv="{KV}" forcerange="{-DOWN} {UP}"/></actuator></mujoco>'''

def capsule(s):
    """Weight, middle, and turning inertia about its own middle (across its length)."""
    a, b, r, m = np.array(s['a'], float), np.array(s['b'], float), s['r'], s['m']; h = np.linalg.norm(b - a)
    vc, vs = np.pi * r * r * h, 4 / 3 * np.pi * r ** 3; mc, ms = m * vc / (vc + vs), m * vs / (vc + vs)
    return m, (a + b) / 2, mc * (r * r / 4 + h * h / 12) + ms * (.4 * r * r + h * h / 4 + 3 / 8 * h * r)

def lump(parts):
    """Several parts as one: weight, distance of the middle below the joint, inertia about the middle."""
    m = sum(p[0] for p in parts); c = sum(p[0] * p[1] for p in parts) / m
    return m, -c[2], sum(p[2] + p[0] * ((p[1] - c)[0] ** 2 + (p[1] - c)[2] ** 2) for p in parts)

UPPER = lump([capsule(s) for s in bone['upperArmL']['shapes']]); LONG = -float(bone['forearmL']['at'][2])
def lower(kg):
    kg = max(kg, .001); hand = [(m, HAND + c, i) for m, c, i in map(capsule, bone['handL']['shapes'])]
    return lump([capsule(s) for s in bone['forearmL']['shapes']] + hand + [(kg, HAND + PALM, .4 * kg * .02 ** 2)])

def order(t, to): return to if REST <= t < BACK else 0.
def strength(goal, q, w):
    """The most the joint may pull now: differs per direction, fades with speed (same rule as sim.py)."""
    want = KP * (goal - q) - KV * w; s = np.sign(want); full = UP if want > 0 else DOWN
    return full * np.clip(1 - s * w / FAST, 0, 1.4), min(abs(want), full) / full

def pulls(goal, q, w, most): return float(np.clip(KP * (goal - q) - KV * w, -most, most))

def exact(kg, goals, q=0., limp=False, fine=100):
    """The equation of motion of one joint, in very small time steps."""
    m, r, i = lower(kg); I = i + m * r * r + ARM; w, out, dt = 0., [], STEP / fine
    for goal in goals:
        most = 0 if limp else strength(goal, q, w)[0]
        for _ in range(fine):
            w += dt * (np.clip(KP * (goal - q) - KV * w, -most, most) - m * r * G * np.sin(q) - DAMP * w) / I; q += dt * w
            if not LIMIT[0] <= q <= LIMIT[1]: q = np.clip(q, *LIMIT); w = 0.
        out.append(q)
    return np.array(out)

def exact_moving(rails, goal, fine=80):
    """Same, for the whole chain: rails (forward, up), hinge, elbow. `rails`: [move, time, 3], all moves at once."""
    (m1, r1, i1), (m2, r2, i2) = UPPER, lower(MOVE_KG); n, dt = len(rails), STEP / fine
    q, w = np.zeros((n, 4)), np.zeros((n, 4)); q[:, 3] = goal; out = []; one, no = np.ones(n), np.zeros(n)
    turn1, turn2 = np.array([0, 0, 1., 0]), np.array([0, 0, 1., 1])
    spin = i1 * np.outer(turn1, turn1) + i2 * np.outer(turn2, turn2) + np.diag([0, 0, 0, ARM])
    for t in range(rails.shape[1]):
        most = np.array([strength(goal, q[e, 3], w[e, 3])[0] for e in range(n)])
        for _ in range(fine):
            a, b = q[:, 2], q[:, 2] + q[:, 3]; wa, wb = w[:, 2], w[:, 2] + w[:, 3]; sa, ca, sb, cb = np.sin(a), np.cos(a), np.sin(b), np.cos(b)
            J1 = np.array([[one, no, r1 * ca, no], [no, one, r1 * sa, no]]).transpose(2, 0, 1)
            J2 = np.array([[one, no, LONG * ca + r2 * cb, r2 * cb], [no, one, LONG * sa + r2 * sb, r2 * sb]]).transpose(2, 0, 1)
            a1 = np.stack([-r1 * wa ** 2 * sa, r1 * wa ** 2 * ca + G], 1); a2 = np.stack([-LONG * wa ** 2 * sa - r2 * wb ** 2 * sb, LONG * wa ** 2 * ca + r2 * wb ** 2 * cb + G], 1)
            pull = np.empty((n, 4)); pull[:, :3] = RAIL_KP * (rails[:, t] - q[:, :3]) - RAIL_KV * w[:, :3]
            pull[:, 3] = np.clip(KP * (goal - q[:, 3]) - KV * w[:, 3], -most, most) - DAMP * w[:, 3]
            pull -= m1 * np.einsum('nki,nk->ni', J1, a1) + m2 * np.einsum('nki,nk->ni', J2, a2)
            M = m1 * J1.transpose(0, 2, 1) @ J1 + m2 * J2.transpose(0, 2, 1) @ J2 + spin
            w += dt * np.linalg.solve(M, pull[..., None])[..., 0]; q += dt * w
        out.append(q.copy())
    return np.array(out).transpose(1, 0, 2)

def nexus(kgs, goals, start, limp=(), rails=None, substeps=4, passes=PASSES, aims=None, nerves=None):
    """One copy per weight in `kgs`. goals: [copy, time] in radians; start: elbow angle, at rest. Gives all joints, and the strength used."""
    view = nx.NexusViewer(320, 200, True); view.with_backend('metal'); view.init_backend(); view.set_up_axis(nx.Vec3.Z)
    state, arms, n = nx.NexusState(), [], len(kgs); names = (['x', 'z', 'turn'] if rails is not None else []) + ['elbowL']
    with tempfile.TemporaryDirectory() as d:
        for e, kg in enumerate(kgs):
            if e: state.add_environment()
            f = Path(d) / f'{e}.xml'; f.write_text(xml(kg, rails is not None)); arms.append(state.load_mjcf_robot(view, e, str(f), False))
    if passes: state.set_rbd_solver_params(internal_pgs_iterations=passes)
    state.set_rbd_timestep(STEP, substeps); state.finalize(view); state.set_rbd_gravity(view, nx.Vec3(0, 0, -G)); pipe = nx.NexusPipeline()
    k = [arms[0].joint_dofs(x)[0] for x in names]; el, r = k[-1], k[:-1]
    def read(e): return np.asarray(state.robot_state(view, arms[e])[0])[k].astype(float), np.asarray(state.robot_qvel(view, arms[e]))[k].astype(float)
    for e in range(n):
        p = [0.] * arms[e].n_dofs; p[el] = float(start[e]); state.set_robot_qpos(view, arms[e], p)
        if r: arms[e].set_pd_gains(r, RAIL_KP.tolist(), RAIL_KV.tolist(), [1e6] * 3)
        if e in limp: arms[e].set_pd_gains([el], [0.], [0.], [0.]); state.set_robot_targets(view, arms[e], [0.], [el])
    T = goals.shape[1]; Q, U, now = np.zeros((n, T, len(k))), np.zeros((n, T)), [read(e) for e in range(n)]
    used = [None] * n; nerves = nerves or [Nerves(STEP) for _ in aims or ()]
    for i in range(T):
        for e in range(n):
            if e in limp: continue
            goal, q, w = goals[e, i], now[e][0][-1], now[e][1][-1]
            if aims:
                base, basew = (now[e][0][:3], now[e][1][:3]) if r else (np.zeros(3), np.zeros(3))
                nerves[e].now(q, w, base, basew)
                if i % 4 == 0: aims[e].order(goal, nerves[e].read(), (KP, KV))
                goal = nerves[e].order(aims[e].step())
            most, U[e, i] = strength(goal, q, w); arms[e].set_pd_gains([el], [KP], [KV], [float(most)])
            state.set_robot_targets(view, arms[e], ([*map(float, rails[e, i])] if r else []) + [float(goal)], r + [el])
            used[e] = goal, most, pulls(goal, q, w, most)
        pipe.simulate(view, state); now = [read(e) for e in range(n)]
        for e in range(n if aims else 0): goal, most, p = used[e]; nerves[e].pull((p + pulls(goal, now[e][0][-1], now[e][1][-1], most)) / 2)      # the average over the step
        Q[:, i] = [x[0] for x in now]
    return Q, U

def body():
    """What the arm knows about itself for aim.py: the empty forearm and hand, never the weight."""
    m, r, i = lower(0); return dict(m=m, r=r, i=i, far=-float((HAND + PALM)[2]), long=LONG, g=G, step=STEP, damp=DAMP, arm=ARM, low=LIMIT[0], high=LIMIT[1], up=UP, down=DOWN, fast=FAST)

frames = lambda a, d=2: np.asarray(a)[3::4].round(d).tolist()
def gap(q, x): return np.degrees(abs(q - x)).max()

def reach():
    ts = np.arange(int(END / STEP)) * STEP; goals = np.radians([[order(t, c['to'] or 0) for t in ts] for c in CASES]); limp = [e for e, c in enumerate(CASES) if c['to'] is None]
    Q, U = nexus([c['kg'] for c in CASES], goals, [np.pi / 2 if e in limp else 0. for e in range(len(CASES))], limp); hold, out = int(BACK / STEP) - 1, []
    print('REACH   weight order | Nexus holds  exact | biggest gap | time to 90% | strength')
    for e, c in enumerate(CASES):
        x, q, to = exact(c['kg'], goals[e], np.pi / 2 if e in limp else 0., e in limp), Q[e, :, 0], c['to']; dq, dx = np.degrees(q), np.degrees(x)
        near = dq[:hold] > .9 * (to or 999); go = f'{np.argmax(near) * STEP - REST:.2f} s' if near.any() else 'never'
        print(f"{c['kg']:10} kg {to or 'limp':>4} | {dq[hold]:7.2f} {dx[hold]:7.2f} | {gap(q, x):5.2f} | {go} | {U[e, hold] * 100:3.0f}%")
        out.append(dict(kind='reach', **c, nexus=frames(dq), exact=frames(dx), used=frames(U[e], 3), order=None if to is None else frames(np.degrees(goals[e]), 1), gap=round(gap(q, x), 2), end=round(dq[hold], 1)))
    return out

def change():
    """The weight is swapped while the arm is still, so every second is a new run that starts from the last angle."""
    goal, n = np.pi / 2, int(1 / STEP); m, r, _ = lower(CHANGE[0]); q = goal - m * r * G / KP; x, Q, X, U = q, [], [], []
    for kg in CHANGE:
        a, u = nexus([kg], np.full((1, n), goal), [q]); Q += a[0, :, 0].tolist(); U += u[0].tolist(); q = Q[-1]; b = exact(kg, [goal] * n, x); X += b.tolist(); x = b[-1]
        print(f'CHANGE  {kg:2} kg: Nexus holds {np.degrees(q):.2f}, exact {np.degrees(x):.2f}, strength {u[0, -1] * 100:.0f}%, still moving {abs(Q[-1] - Q[-2]) / STEP:.4f} rad/s')
    print(f'CHANGE  biggest gap {gap(np.array(Q), np.array(X)):.2f}')
    return [dict(kind='change', to=90, kgs=CHANGE, nexus=frames(np.degrees(Q)), exact=frames(np.degrees(X)), used=frames(U, 3), order=[90] * (len(Q) // 4), gap=round(gap(np.array(Q), np.array(X)), 2))]

def move():
    ts, goal, n = np.arange(int(END / STEP)) * STEP, np.radians(MOVE_TO), len(MOVES)
    rails = np.array([[f(max(0, t - START)) for t in ts] for _, f in MOVES], float); rails[..., 2] = np.radians(rails[..., 2])
    Q, U = nexus([MOVE_KG] * n, np.full((n, len(ts)), goal), [goal] * n, rails=rails); X = exact_moving(rails, goal); out = []
    for e, (name, _) in enumerate(MOVES):
        q, late = np.degrees(Q[e, :, 3]), int(START / STEP)
        print(f'MOVE    {name:8} elbow between {q[late:].min():6.1f} and {q[late:].max():6.1f} (order {MOVE_TO}) | biggest gap to exact {gap(Q[e, :, 3], X[e, :, 3]):.2f} deg | base gap {abs(Q[e, :, :2] - X[e, :, :2]).max() * 1000:.1f} mm {gap(Q[e, :, 2], X[e, :, 2]):.2f} deg | strength up to {U[e].max() * 100:.0f}%')
        out.append(dict(kind='move', name=name, kg=MOVE_KG, to=MOVE_TO, nexus=frames(q), exact=frames(np.degrees(X[e, :, 3])), used=frames(U[e], 3), order=[MOVE_TO] * (len(q) // 4),
                        base=np.column_stack([Q[e, 3::4, :2].round(4), np.degrees(Q[e, 3::4, 2]).round(2)]).tolist(), gap=round(gap(Q[e, :, 3], X[e, :, 3]), 2), low=round(q[late:].min(), 1), high=round(q[late:].max(), 1)))
    return out

def smart():
    """The same orders with aim.py: does it stop at the right angle, without going past it?"""
    C = [c for c in CASES if 0 < (c['to'] or 0) < 150]; ts = np.arange(int(END / STEP)) * STEP; h = int(BACK / STEP); out = []
    Q, _ = nexus([c['kg'] for c in C], np.radians([[order(t, c['to']) for t in ts] for c in C]), [0.] * len(C), aims=[Aim(body(), 0.) for _ in C]); print('\nAIM     weight order | past it by | ends | within 1 deg after')
    for c, q in zip(C, np.degrees(Q[:, :h, 0])):
        far = np.nonzero(abs(q - c['to']) > 1)[0][-1] + 1; r = dict(kg=c['kg'], to=c['to'], past=round(float(max(0, q.max() - c['to'])), 2), end=round(float(q[-1]), 2), time=None if far >= h else round(float(far * STEP - REST), 2)); out.append(r)
        print(f"        {r['kg']:3} kg {r['to']:4} | {r['past']:10} | {r['end']:6} | {r['time']}")
    return out

LATE = [(0, 0, True), (50, 1, True), (100, 2, True), (100, 2, False)]      # delay there and back (ms), noise (%), does it expect them
def late():
    """The same orders with late and noisy senses, with and without expecting it. Three different noises each."""
    C = [(kg, to, s) for kg in WEIGHTS[:3] for to in TARGETS for s in range(3)]; to = np.array([c[1] for c in C]); ts = np.arange(int(1.7 / STEP)) * STEP; on = ts >= REST - 1e-9; out = []
    print('\nLATE    delay noise expects | worst past it | worst end error | worst shaking')
    for ms, pc, ready in LATE:
        d, z = round(ms / 1000 / STEP), pc / 100
        Q, _ = nexus([c[0] for c in C], np.radians(to[:, None] * on), [0.] * len(C), aims=[Aim(body(), 0., *((d, z) if ready else (0, 0.))) for _ in C], nerves=[Nerves(STEP, d, z, seed=i) for i in range(len(C))])
        q = np.degrees(Q[..., 0]); last = q[:, -120:]; r = dict(delay=ms, noise=pc, ready=ready, past=round(float((q.max(1) - to).clip(0).max()), 2), end=round(float(abs(last.mean(1) - to).max()), 2), shake=round(float(last.std(1).max()), 2)); out.append(r)
        print(f"        {ms:3} ms {pc}% {'yes' if ready else 'no':>7} | {r['past']:13} | {r['end']:15} | {r['shake']}")
    return out

if __name__ == '__main__':
    cases = reach() + change() + move(); aimed = smart(); lates = late()
    (HERE / 'clips' / 'elbow.js').write_text('export default ' + json.dumps(dict(fps=60, limit=J['lim'], strength=J['torque'], weights=WEIGHTS, targets=TARGETS, cases=cases, aim=aimed, late=lates), separators=(',', ':')) + ';\n')
