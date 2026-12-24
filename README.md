# Bone & Sinew

A martial arts fighting game where everything comes from physics. There are no animations and no hit points.

    npm start        # then open http://localhost:5180
    npm test         # laws of physics + motor skills
    npm run bouts    # AI against AI, with statistics

No dependencies. Needs Node 20 or newer.

## How a punch happens

1. You press **K**. The brain (`src/sim/brain.js`) sets a goal: *rear fist, fast, towards the head*.
2. The nerves (`src/sim/nerves.js`) work out which of the 38 muscles to fire, and how hard, 240 times a second. They also keep the body balanced at the same time.
3. The muscles (`src/sim/anatomy.js`, `body.js`) pull on the bones. They respond with a delay, get weaker the faster they shorten, tire, and bruise. Nothing else moves the body: no hidden forces hold a fighter up.
4. The skeleton (13 bones, 12 hinge joints, plus hip turn, chest turn and two sliding shoulder blades, all with real limits) moves, 1200 steps a second.
5. Fist meets skull (`src/sim/world.js`). The contact force depends on speed, on the mass behind the fist, and on how stiff the flesh is. The same force pushes back on the hand.
6. Damage follows from that force:
   - head acceleration lowers awareness; at zero the muscles get no signal and the body drops
   - body blows take breath, and breath feeds the muscles
   - force bruises the muscles it lands on, so a kicked leg really is weaker
   - enough force breaks the bone, on either fighter

The floor is a mat: firm under the feet, soft under the body and softest under the head.

## Depth in a side view

Bodies move in one plane, but each trunk also turns about its own long axis:

- **Hip turn and chest turn.** Seen from the side, a turn carries one hip or shoulder forward and the other one back. Each turn has its own inertia, limits and muscles (hip rotators, obliques).
- **Shoulder blades.** Each one slides on the ribs, forward by the serratus and back by the rhomboids.

These are entries in the same equations of motion as the bones, not a drawing effect. A cross therefore starts side-on and brings the rear shoulder through, and the push of the punch acts back on chest, hips and legs. `test/physics.test.mjs` checks the equations.

## Standing on one foot, and walking

Walking is built on balance over one foot:

1. Put all the weight over one foot.
2. Lift the other foot and swing it past, while the standing foot keeps the balance by pressing on its heel or ball.
3. Let the weight move on only when the swinging foot is about to land.
4. Change over and repeat.

Close to the opponent the steps are small and the lead foot stays in front. Falling into a step is kept for two cases: saving a lost balance, and lunging in with a punch. A save always uses the foot far from the weight, because the near one is carrying it.

## Falling and getting up

- Losing balance in the middle of a kick makes the fighter drop the kick and step.
- Falling backward: tuck the chin. Then rock forward to sitting, draw the heels in, throw the weight over the feet and stand.
- Falling forward: catch the floor with the hands. Then a forward roll over the shoulders leads into the same stand-up.
- Both can fail, for example when the fighter is dazed or tired. They try again until the ten-count.

A round is won by knockout, by the ten-count, or on damage when time runs out.

## Training

Training runs on the Rust version of the core in `core/` (no outside packages; needs `cargo`). For now the browser still runs the JavaScript version in `src/sim`, so a change to the physics or the skills has to be made in both. These commands help keep them equal:

    node core/gen-data.mjs             # after changing anatomy.js or the gene list: rewrites core/src/data.rs
    cargo build --release --manifest-path core/Cargo.toml
    node core/trace.mjs stopgo 5 1     # same scene in both versions: when do they part? (also: limp, stand, walk, foot, strikes, down, fight)
    npm run train -- exam punch 4      # scores of the present genome, without training
    core/target/release/speed          # simulated seconds per second on one core

The motor skills have 160 tunable numbers (`src/sim/genome.js`). Evolution finds good values by trying thousands of variations in the real simulation:

    npm run train -- balance          # or: spar, punch, kick, rockUp, riseBack, riseFront
    npm run train -- kick 40 40 0.15  # generations, population, step size

Results go to `src/sim/trained.js`, and the game picks them up. `core/src/trials.rs` holds the exam for each skill. Train `balance` first, because the other skills stand on it.

`balance` covers calm standing, standing on one foot and changing feet, shoves, long walks both ways, ducking and a sparring drill with random orders and knocks. `spar` is `balance` plus real fights between two AIs. Train `riseBack` before `riseFront`, because the forward roll ends in the back get-up.

### Footwork network

A small neural network (27 inputs, two layers of 32, 7 outputs) decides the steps: which foot to lift, when, where to put it down, how high and how fast, and where the weight should go. The nerves still work out the muscles. It first copied the hand-written step rules, then practised movement alone: go, stop, reverse and recover from shoves, without fighting.

    core/target/release/footwork check         # rules, teacher and network on the same unseen orders
    core/target/release/footwork clone 5       # start again: copy the rules
    core/target/release/footwork practise 20   # improve by trial and error for 20 minutes

The weights are in `src/sim/net.js`. `useNetwork(false)` in `src/sim/walk.js` goes back to the rules. Still hand-written: noticing that a fall has begun, the step taken with a long punch or after a kick, and steps while ducking.

The simulation runs without graphics, so a learned policy (reinforcement learning) can later replace `Brain`. It would read the body state and write `body.exc`, one value from 0 to 1 per muscle.

## Honest simplifications

- The fight is a side view: hips and chest turn, but every strike still travels in one plane, so there are no hooks, no spinning kicks and no sidesteps.
- The hip rotators turn the pelvis against the floor directly, in proportion to the weight on the feet. The twisting grip of each foot is not simulated. With no weight on the feet they do nothing.
- Depth between the fighters is handled by one rule: resting arms do not block. Arms block only while guarding or striking.
- Slow motion on heavy hits only slows the display. The physics is unchanged.

## The 3D body (new, in progress)

`body3d/` holds the start of the 3D version: 20 bones and 38 joint directions. Run `npm start` and open
`http://localhost:5180/body3d/index.html` to see it and move every joint by hand. Physics and the first small training are described below.
`body.js` describes the body, `postures.js` the example postures, and `node body3d/export.mjs` writes `body.xml` for the
physics engine. The plan is in `PLAN.md`.

Small test A (one elbow, no network) is on the page under "Small test A", or directly at `/body3d/index.html#elbow`. `body3d/nexus/one.py` runs 24 measured cases in
about 10 seconds, compares them with the exact equation of motion, and writes `clips/elbow.js`.

To move the arm live, start Nexus next to the game server: `npm run live` (`body3d/nexus/live.py`, port 5181, only reachable from this computer).
Without it the page shows only the exact math (`body3d/arm-math.js`).
"Brake in time" (`body3d/nexus/aim.py`) plans each move and feels the weight, so the elbow stops at the right angle. "Plain spring" is the old way, to compare.
Delay and noise can be switched on for what the arm feels, and you can choose if it expects them.
"Network" is small test B (`body3d/nexus/net.py`): `net.py check`, `net.py train 6 1` (minutes, strictness; goes on from the saved network, stops at 20% battery), `net.py exam`.

`body3d/nexus/` runs the body in the Nexus physics engine on the Mac GPU: `check.py` (drop, falls, standing, balls; it also
records them for the page), `inspect.mjs` (looks for impossible movement) and `speed.py`. Python and Nexus live in
`body3d/nexus/.venv`; delete that folder to remove them.

Not in git, because they are big and can be made again:

    python3.11 -m venv body3d/nexus/.venv
    body3d/nexus/.venv/bin/python -m pip install -r body3d/nexus/requirements.txt

- `body3d/nexus/source/`: the Nexus code (0.7.0), only needed to build our own GPU program: `git clone https://github.com/dimforge/nexus`, commit `c94e14bd1a8a20408a1fb159364b57a5347c0198`
- `body3d/nexus/tools/`: cargo-gpu, for the same
