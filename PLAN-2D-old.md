# Movement plan (draft, 2026-12-23)

Nothing here is built yet. Movement comes first, as stable as possible. Fighting comes after.

## What we have

- Physics, muscles and nerve code in JavaScript (the game) and Rust (training only). They match.
- A small network that chooses footsteps. The game uses the version that copies the hand-written rules (22 of 22 tests pass).
- Training speed, measured: about 800 seconds of one fighter's movement per real second, using 12 threads.

Where the walk stands today (hand-written rules, random orders):

| | No pushes | Pushes of 15-70 Ns |
|---|---|---|
| Falls per minute | 0.02 | 0.35-0.42 |
| Emergency steps per minute | 5-5.6 | 5.6-5.7 |
| Speed forward / back | 0.35 / 0.31 m/s | 0.29 / 0.28 m/s |
| Drift when told to stand still | 0.18 m/s | 0.29 m/s |

## What we learned from the first tries

1. The network takes any shortcut the score allows. It learned to stand still, because staying upright paid well.
2. Training everything at once hides problems. Speed went up, emergency steps did not go down, and 4 game tests broke.
3. The current training method only sees one total score per attempt, so it learns slowly.

## Decision 0: 2D or 3D? (choose first)

| | 2D from the side, with our depth tricks (now) | Real 3D |
|---|---|---|
| Crawl, creep, sit, push-ups, roll forward and backward | yes | yes |
| Roll sideways, lie on one side, sidestep, turn around | no | yes |
| Jump, hop, front kick, push kick, knee, flying knee, flips | yes, in principle | yes |
| Roundhouse, side, hook and spinning kicks, leg sweeps | no, only an imitation | yes |
| Falling sideways | cannot happen | must be learned too, so balance is harder |
| Physics, muscles, nerve code | ready | mostly new: more joints and more muscles |
| Drawing | ready | new |
| Trained skills | | 2D skills do not carry over directly; the micro-steps and the posture map do |
| Nexus | little reason to use it now | worth testing before we write our own 3D physics |

**Suggested: it depends on the kicks.** If roundhouse and spinning kicks are a must, choose 3D, and choose it before the long training. If front kicks, knees and jumps are enough, stay in 2D. Before fully choosing 3D, do one small test: a 3D body with our muscles that can stand and take a push.

## Decision 1: what should the network control?

| | A. Footsteps only (now) | B. Goals for the whole body | C. Every muscle directly |
|---|---|---|---|
| Network says | which foot, where, when | where feet, hands, hips and weight should go, and what to lean on | 38 muscle signals |
| Nerve code | does the rest | turns goals into muscle signals | removed |
| Can learn hands, crawling, jumping | no | yes, in principle | yes, in principle |
| Difficulty | low | medium | high |
| Fits a GPU | no | poorly | yes |

**Suggested: B.** It keeps the muscles and nerves that already work, and it can start by copying today's movement. C stays possible later.

## Decision 2: how should it learn?

**Suggested: change the training method first (reinforcement learning, PPO).** It learns from every decision instead of one total per attempt. A rough guess is 100 million decisions for a skill like this. At 60 decisions per second and the measured speed, that is about 35 minutes of simulation, plus the learning itself. The guess must be checked on the first small skill.

## Decision 3: CPU or GPU (Nexus)?

**Suggested: stay on the CPU for now.** With B, the nerve code runs on the CPU, and the estimate above is already practical. Nexus has no muscles that we could find, is still changing quickly, and its physics differs from the game's.

Look at Nexus again if one skill needs more than a night of training, or if we choose C. The test would be: one simple body, the same movement, speed compared with our Rust version.

## Steps

Each step has a gate. We do not go on until it is passed, and every earlier gate is tested again at each later step.

| Step | What | Gate (to agree) |
|---|---|---|
| 0. Find the cause | Why are there 5 emergency steps per minute without pushes: step choice, balance code, or the alarm being too sensitive? No training. | We can show the cause |
| 1. Live training page | Watch practice, charts, stop, pause, go back, change orders, pushes and scoring | You can stop it and change it without help |
| 2. Whole-body network, copying only | New network copies today's movement | Same numbers as today, 22 tests pass |
| 3. Low postures | Lie, sit, hands and knees, push-up position, squat: hold each one | 10 seconds in each, also with small pushes |
| 4. Roads between postures | Sit up, get up, sink down, roll forward and backward, push-ups | Gets up at least 9 times out of 10, from the back and the front |
| 5. Stand and one foot | Both feet, left, right, changing | No falls in 10 minutes, drift under 0.05 m/s, 10 seconds on each foot |
| 6. Walk, stop, reverse | Both directions, using the walking micro-steps below | At least 0.35 m/s, no falls, under 0.5 emergency steps per minute without pushes |
| 7. Pushes and backup plans | Step, several steps, crouch, hands down, safe fall, get up again | Under 0.1 falls per minute with pushes; the head does not take the first hit in a fall |
| 8. Creep and crawl | Forward, back, stop | Follows orders without lying down |
| 9. Uneven ground | Slopes, then stairs, then obstacles, in any posture that fits | Works on ground it has not seen |
| 10. Hop and jump | Hop on one foot, small jump | One gate for each |
| 11. Fighting | | Not planned yet |

**Why low postures come first:** a fall from there is short and does little harm, more body parts help with balance, and the backup plans need these postures. The price is that better walking comes later. *To agree.*

Step 9 also needs new physics in both versions (the floor is flat today), new drawing, and a network that sees the ground ahead.

## Postures: one rule for all movement

A posture is described by three things: **which body parts carry the weight, where the weight sits between them, and how high the body is.** Standing is "two feet, high". Crawling is "two hands and two knees, low". The network gets the wanted posture as an order, like it gets "walk forward" today.

| Posture | Carried by | How it moves from there |
|---|---|---|
| Lying on the back or front | back, or chest and hips | roll forward or backward, push up, sit up |
| Creeping | forearms, belly, knees | pull and push along the floor |
| Sitting | bottom, sometimes hands | lean, slide, get up |
| Hands and knees | hands, knees | crawl |
| Push-up position | hands, toes | push-ups, walk on hands and feet |
| Kneeling, squatting | knees or feet | rise, sink |
| Standing | two feet | walk |
| One foot | one foot | hop, change feet |

The same five micro-steps work in every posture, for a hand, a knee or a foot:

1. Move the weight off the part you want to move.
2. Lift it.
3. Move it to a new place.
4. Put it down softly.
5. Let it take the load.

Walking is these five with two feet. Crawling is the same with four supports. So what is learned in one posture should help in the next, and we test whether it does.

**The posture map.** Postures are places and the moves between them are roads:

    lying <-> sitting <-> squatting <-> standing <-> one foot
      |                       |
      +<-> hands and knees <--+
      |          |
      +<-> push-up position

- *Getting up* is a route to standing. *A backup plan* is the shortest safe route down. Both use the same roads.
- Every road is practised both ways. The joins are where we expect most failures.
- Known weak spot today: after a hard knockdown the fighter got up only 2 times out of 6.

**Limits.** The game is seen from the side, so rolling forward and backward is possible, but rolling sideways or lying on one side is not. That would need real 3D (decision 0). The hip-turn muscles also only work fully with the feet on the floor today; hands and knees must count too.

## Micro-steps: how one walking step is taught

Today's code is the experience, not the final answer. It gives the order of the parts, the first examples to copy, and the checks. Each part is learned alone, then joined to the one before it.

| # | Micro-step | What our tries taught us | Check |
|---|---|---|---|
| 1 | Stand quietly | Pushing hard to stay still wastes effort | Weight stays between the feet, little effort |
| 2 | Move the weight over one foot | Lifting too early is what starts a fall | Weight within about 5 cm of the middle of that foot |
| 3 | Unload and lift the other foot | The foot must be light first; the heel gives less room than the toes | No jerk in the body, foot leaves the floor |
| 4 | Hold on one foot | The standing foot must stay flat | Can stop here safely at any moment |
| 5 | Swing: up first, then forward | Moving forward too early drags the foot | At least 5 cm clear of the floor |
| 6 | Let the weight travel | Only when the foot is nearly there (now: after 75% of the swing) | Weight moves the right way, no emergency step |
| 7 | Land and take the load | Touching down half way is not a landing | Within 12 cm of the goal, soft landing |
| 8 | Next foot, or stop | Changing orders at a bad moment causes trouble | Works when the order changes at any time |

Backup micro-steps, tried in this order when a check fails: put the foot down, step under the weight with the foot far from it, take more steps, crouch, hands down, safe fall.

How this speeds up learning:

- **Start in the middle.** Practise part 5 from a good one-foot stand, instead of waiting for the network to get there by luck.
- **Points for each part**, not only for the whole walk.
- **Stop an attempt soon after it fails**, so no time is spent on a lost one. (Backup steps are practised separately.)

How it stays flexible:

- **Join, then mix.** After learning a part alone, practise it from the real, imperfect end of the part before it.
- **The guide fades.** Early on, copying the guide earns points. Later only the result counts (steady, follows orders, low effort), so the network may find a better way.
- **One network, not eight.** Parts can overlap, as in a real walk, and old parts stay in practice so they are not forgotten.

## Rules for training

- Standing still, dragging the feet and falling on purpose must score badly. Test this before every run.
- Always show speed, falls, emergency steps and effort together.
- Judge on orders the network never practised.
- The game only gets a new version when all tests pass. Every version is kept.

## Biggest risks

- **Learned movement may look strange.** The live page is there so a person can catch it early.
- **A new skill can damage an old one.** That is why the old gates are tested again.
- **Two copies of the physics.** Every change must be made and compared in both.
- **Steps 9 and 10 are uncertain.** We cannot promise them before step 6 works.
- **More postures mean more training.** If it gets too slow, we cut postures before we lower a gate.
