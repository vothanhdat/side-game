"""The 3D body inside Nexus (GPU physics). Used by check.py and speed.py.

Needs the .venv next to this file: dimforge-nexus3d 0.3.0 and numpy.
"""
import json
import subprocess
from pathlib import Path

import nexus3d as nx
import numpy as np

HERE = Path(__file__).parent
STEP = 1 / 240          # one physics step (s)
HIP_HEIGHT = 0.93       # pelvis height when standing (m)

# joints and bones come from the one description in body.js
BODY = json.loads(subprocess.run(
    ['node', '-e', "Promise.all([import(process.argv[1]),import(process.argv[2])]).then(([b,p])=>console.log(JSON.stringify("
     "{joints:b.JOINTS,bones:b.BONES,postures:Object.fromEntries(Object.entries(p.POSTURES).map(([k,v])=>[k,{lean:v.lean||0,roll:v.roll||0,q:p.angles(v)}]))})))",
     str(HERE.parent / 'body.js'), str(HERE.parent / 'postures.js')], check=True, capture_output=True, text=True).stdout)
JOINTS, BONES = BODY['joints'], BODY['bones']


class World:
    """`envs` separate copies of the body, each with its own floor and, if asked, a ball."""

    def __init__(self, envs=1, substeps=4, light=False, ball=None, backend='metal'):
        self.view = nx.NexusViewer(320, 200, True)      # headless: no window
        self.view.with_backend(backend); self.view.init_backend(); self.view.set_up_axis(nx.Vec3.Z)
        self.state, self.robots, self.balls = nx.NexusState(), [], []
        for e in range(envs):
            if e: self.state.add_environment()
            self.robots.append(self.state.load_mjcf_robot(self.view, e, str(HERE.parent / 'body.xml'), False))
            self._add(e, nx.RigidBodyBuilder.fixed().translation(nx.Vec3(0, 0, -.5)), nx.ColliderBuilder.cuboid(20, 20, .5).friction(.9))
            if ball:
                r, mass = ball
                self.balls.append(self._add(e, nx.RigidBodyBuilder.dynamic().translation(nx.Vec3(-6, 6, r)), nx.ColliderBuilder.ball(r).density(mass / (4 / 3 * np.pi * r ** 3)).friction(.5)))
        self.state.set_rbd_timestep(STEP, substeps)
        if envs > 1: self.state.set_rbd_collisions_capacity(256)
        self.state.finalize(self.view)
        self.state.set_rbd_gravity(self.view, nx.Vec3(0, 0, -9.81))
        if light:       # rebuild the heavy parts once per step instead of every substep
            self.state.set_rbd_implicit_coriolis(self.view, False); self.state.set_rbd_substep_refresh(self.view, False)
        self.pipe = nx.NexusPipeline()
        r = self.robots[0]
        self.dof = np.array([r.joint_dofs(j['name'])[0] for j in JOINTS])
        self.link = np.array([r.link_index(b['name']) for b in BONES])
        self.n = r.n_dofs
        self.up, self.down = (np.array([j['torque'][k] for j in JOINTS], float) for k in (0, 1))
        self.fast = np.array([j['speed'] for j in JOINTS], float)
        self.kp = np.maximum(self.up, self.down) / .5
        self.kv = self.kp / 15

    def _add(self, e, body, collider):
        return self.state.insert_rigid_body_in(e, body.build(), collider.build(), nx.RbdCoupling.NONE)

    def place(self, e, q, lean=0., roll=0., z=HIP_HEIGHT):
        """Joint angles in radians. Small leans only: they are given to the engine as separate turns."""
        full = np.zeros(self.n); full[2], full[3], full[4] = z, roll, lean; full[self.dof] = q
        self.state.set_robot_qpos(self.view, self.robots[e], full.tolist())

    def limp(self, e):
        k = list(range(self.n)); o = [0.] * self.n
        self.robots[e].set_pd_gains(k, o, o, o); self.state.set_robot_targets(self.view, self.robots[e], o)

    def read(self, e):
        """Joint angles, and position + rotation (w x y z) + speed of every bone."""
        q, pos, quat, v, _ = (np.asarray(x) for x in self.state.robot_state(self.view, self.robots[e]))
        return q[self.dof], pos[self.link], quat[self.link], v[self.link]

    def push_towards(self, e, target, q, speed):
        """Joints pull towards `target`. Strength differs per direction and fades with speed, like muscle."""
        want = self.kp * (target - q) - self.kv * speed
        s = np.sign(want); strength = np.where(want > 0, self.up, self.down)
        limit = strength * np.clip(1 - s * speed / self.fast, 0, 1.4)      # braking is stronger than pushing
        r = self.robots[e]; d = self.dof.tolist()
        r.set_pd_gains(d, self.kp.tolist(), self.kv.tolist(), limit.tolist())
        self.state.set_robot_targets(self.view, r, target.tolist(), d)
        return np.abs(want) / np.maximum(strength, 1)

    def throw(self, e, at, v):
        self.state.set_body_pose(self.view, e, self.balls[e], [float(x) for x in at], [1., 0., 0., 0.])
        self.state.set_body_velocity(self.view, e, self.balls[e], [float(x) for x in v], [0., 0., 0.])

    def step(self): self.pipe.simulate(self.view, self.state)
