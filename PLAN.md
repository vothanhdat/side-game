# Plan: a fresh 3D start (draft, 2026-12-23)

Built so far: the full 3D body (step 1), in `body3d/`, and a first physics test in Nexus. No training yet. We agree on each next step first.

**Decided**

- Real 3D, because roundhouse and spinning kicks are a must.
- A fresh start. The 2D game stays as it is, for comparison.
- Movement first, as stable as possible. Fighting after.
- Small micro-steps, learned in order and then joined. Any posture, not only standing.

## What we take from 2D

| Keep | Start again |
|---|---|
| How a muscle works (force, length, speed, tiredness) | Physics of the body |
| Injury rules (bruises, breaks, breath, consciousness) | Skeleton, joints and where muscles attach |
| Micro-steps, posture map, backup plans | Balance and nerve code (weight now moves in two directions) |
| Lessons about scoring and testing | Drawing |
| Opponent logic, sound, match rules | The trained network |

What the first tries taught us:

1. The network takes any shortcut the score allows. It learned to stand still, because staying upright paid well.
2. Training everything at once hides problems. Speed went up, emergency steps did not go down, and 4 game tests broke.
3. Our training method saw only one total score per attempt, so it learned slowly.

Numbers to beat (2D, hand-written rules): about 5 emergency steps per minute without pushes, about 0.4 falls per minute with pushes, 0.35 m/s forward.

## Decision 1: which physics? Nexus

**Decided: skip MuJoCo, test Nexus first.** The user wants physics and training on the GPU. MuJoCo's fast GPU version needs an NVIDIA card. Its other GPU version runs through JAX, which does not support the Mac GPU. On this Mac MuJoCo would use only the CPU.

What we know about Nexus (from its documents and code, not run yet):

| | |
|---|---|
| GPU | Runs directly on the Mac GPU (Metal) |
| Many bodies at once | Yes, made for it |
| Joint motors, limits, friction, touch sensors | Yes |
| Muscles | None found. This fits joint torque with muscle rules |
| Browser | Yes with WebGPU, but not Safari |
| Risk | Young: "still missing many features" |

**Results of the first test (2026-12-24, Nexus 0.3.0 for Python, on this Mac's GPU):**

| Test | Result |
|---|---|
| Free drop | 9.81 m/s2, joints do not drift |
| Limp falls (3) | natural, come to rest; joints at most 0.7 degrees past their limit, stay together within 0.2 mm, at most 9 mm into the floor |
| Standing on joint motors | holds the pose but tips slowly like a statue: head moved 22 cm in 8 s |
| 5 kg ball at 2, 4, 6, 8 m/s, front and side | falls in 7 of 8; only 2 m/s from the side stays up |
| Speed, bodies lying on the floor | 1 body: slower than real time. 1024 bodies: 33x real time with full accuracy, 113x and 148x with lighter settings (joint limits then slip up to 2 degrees) |

Problems found:

1. **Parts of one body pass through each other**, up to 13 cm. The Python package switches this off in its code; the engine itself supports it.
2. **Control is far too slow from Python**: commands go one body at a time, so 1024 bodies drop to 1x real time.
3. One strength per joint motor instead of one per direction. Solved on our side by setting the limit at every step.
4. No CPU version in this package, so GPU against CPU is not measured.

5. **Two fighters cannot touch each other in Nexus 0.7.0.** Its code skips contacts between two different jointed bodies ("TODO: handle contact between two multibodies"). Standing, walking, falling, pushes and hits by simple objects (a ball, a bag) work; fighter against fighter does not.

Because of point 5, a possible split to decide after the CPU test: Nexus for movement training, Rapier (same makers, CPU, same body file) for the game and for fighting. The risk is that skills learned in one behave differently in the other. If Rapier alone is fast enough, using only Rapier is simpler.

The sandbag and the wooden dummy (step 14) should not have this problem: a bag is one single part hanging from a joint, and a dummy is a fixed post with fixed arms, so neither is a second jointed body. This comes from reading the code and must be tested before step 14. So strikes can possibly be trained in Nexus too, and only step 15 needs something else.

Problems 1 and 2 need our own small Rust program on top of Nexus. Without control cost, 148x real time is about 8,900 decisions per second, so 100 million decisions would take about 3 hours.

If Nexus fails the test, the backup is Rapier (same makers, runs on the CPU) or our own physics. Not checked yet.

## Decision 2: what does the network control?

| | Goals for the whole body | Every muscle directly |
|---|---|---|
| Network says | where feet, hands, hips and weight go | one signal per muscle |
| Needs nerve code | yes, new and harder in 3D | no |
| Fits a GPU | poorly | yes |
| Movement at the start | sensible | random, needs a good guide |

**Suggested now: the network controls the joints directly.** With physics on the GPU, the whole-body nerve code would be the slow part. The network says which angle each joint should aim for, and the joint pushes towards it within its muscle rules. The price: movement starts out random, so soft springs, low postures and small steps matter more. Confirm this after step 0.

## What the network feels, and what it must guess

Agreed 2026-12-24. The rule: it feels what a person can feel in their own body, plus facing and distance, which people see. Everything else it must work out.

**Inputs: 219, plus a short memory of the last moments**

| Input | Given as | Count |
|---|---|---|
| Joint position | Place between the joint's limits: -1 at the minimum, +1 at the maximum | 38 |
| Joint speed | Share of that joint's top speed | 38 |
| Joint acceleration | Change of joint speed, average since the last decision | 38 |
| Muscle tension | Share of that joint's full strength | 38 |
| Last command | What it just told each joint, on the same scale as joint position | 38 |
| **Head** angle | Which way is down, seen from the head: leaning forward (looking down), back (looking up), sideways | 3 |
| Target left/right, **seen from the head** | One angle, given as 2 numbers (sine and cosine) so it does not jump from 360 to 0 | 2 |
| Target up/down, **seen from the head** | One angle | 1 |
| Distance to the target | Straight line from the head. Fine steps when near, rough when far, everything beyond about 5 m counts as "far" | 1 |
| **Head** turning speed | Nodding, tilting, turning | 3 |
| **Head** turning acceleration | Same 3 directions, average since the last decision | 3 |
| **Head** acceleration | Forward, sideways, up: 1 g standing still, about 0 g in the air; average since the last decision | 3 |
| Where the weight is | Compared to the hips | 3 |
| Orders | Direction, speed, front foot, how low, posture | 10 |

**The balance sense sits in the head**, like the inner ear. It works like a real motion sensor (accelerometer and gyroscope) fixed inside the head: all its directions are the head's own forward, left and up, so they turn with the head. How the hips and chest lean is worked out from the head and the joints of the neck and back. So:

- The neck starts held by soft springs, which makes this easy at first.
- Keeping the head steady earns a few points. People do this too, and it gives a cleaner signal.
- **The target is seen from the head**: from the head's place and turned with the head, like eyes. If the head moves, turns, nods or tilts sideways, both angles change. This also works lying down or upside down in a roll, where a direction along the floor would not. Never measured against north.
- What the target is: a far point to look at (steps 3 to 7), a point to walk to (step 8), later the bag or the opponent. Where to move is in the orders, so it can look at the target and walk backward.
- The height of the target is not given: it can be worked out from the up/down angle, the head angle and the distance. In movement training the target is at normal standing head height, so standing it learns to look level.
- Distance is also known by eyes. Steps 3 to 7: "far". Step 8: walk to the target and stop about 1 m in front of it, later the start of fight distance.
- A hit to the head will also disturb the balance sense, by physics alone. Useful later for fighting.
- Backup: if balance is poor, give the same measurements (without facing) from the hips too, and compare (step 6).

The averages matter because a landing can be shorter than the time between two decisions (physics runs 4 small steps per decision).

**Guessed, not given.** During training the guess is compared with the real value from the physics, so it learns to guess better:

| Guess | Worked out mostly from |
|---|---|
| Pressure on the 2 feet and 2 hands only | Muscle tension, and the jump when a foot lands. Raw touch force is expected to be noisy |
| Moving speed, and speed of the weight | Joints, acceleration, memory |
| Height above the floor | Joints, and the head angle |
| Height of the target (from step 14) | Up/down angle, head angle, distance |

Each foot has two numbers, main foot and toes, because they are separate bones. So 6 pressure numbers in all.

**The score is not a feeling.** The fall rules still measure hard hits on all 20 parts, like a referee. The fighter never gets these numbers.

**To test**

| Question | When |
|---|---|
| Train with and without joint acceleration: does it react faster or fall less? | Step 3 with small pushes, step 8 with foot landings |
| Is the pressure guess good enough? If not, add "touching: yes or no" for feet and hands | Step 3 (hands and knees, push-up), step 6 |
| Is the target height guess good enough? If not, give it as an input | Step 14 |
| Is the moving speed guess good enough? If not, give it as an input | Steps 8 and 12 |

**Added later:** ground shape (step 11), which part to hit (step 14), how the opponent moves (step 15), tiredness only if switched on.

## Decision 3: how real is the body?

Suggested start: about 20 bones and 60 to 90 muscles (2D has 13 and 38). Real shoulders, hips and a twisting spine, because spinning kicks need them. No fingers.

**Joints: only the ones we need.** Directions a joint can turn:

| Joint | Directions | Both sides |
|---|---|---|
| Hip | 3 | 6 |
| Knee | 1 | 2 |
| Ankle | 2 | 4 |
| Lower back | 2 (hardly twists) | 2 |
| Upper back | 3 | 3 |
| Neck | 3 | 3 |
| Shoulder blade | 2 | 4 |
| Shoulder | 3 | 6 |
| Elbow | 1 | 2 |
| Wrist | 2 | 4 |
| Toes (all together, one joint per foot) | 1 | 2 |
| **Total controlled** | | **38** (2D: 16) |

The whole body can also move and turn freely in space (6 more directions). No joint controls these directly; they only change by pushing on the floor.

Found while building the body, to check in step 0: Nexus's file loader splits a joint with 3 directions into extra in-between parts, does not support muscle motors, and lets parts of one body collide. Neighbours such as thigh and shin overlap on purpose, so those pairs must really be ignored.

Note for Nexus (read in its code, not run): one body can have up to **64** directions, counting the 6 free ones. Ours has 38 + 6 = 44, so it fits. Up to 32 it can use special faster code on Mac; above that it uses its normal GPU code. How much slower that is for us is not measured.

**The back matters for balance.** Measured on our body, standing, moving only one part to its limit: the back moves the weight 6.3 cm sideways, 11 cm forward and 6.1 cm back. One leg held 40 degrees out moves it 4 cm, one arm held straight out 1.5 cm. So the back must be free before we train standing, and "bend the back against the fall" is a backup plan to teach at step 9.

To make learning easier: all joints exist from the start, but neck, spine and arms are first held by soft springs in a good position. The springs get weaker as the skills get better. The back is freed first, during step 3. Wrists are freed at step 3 (hands and knees, push-up position). Toes start as a springy joint and are freed at steps 6 and 8 (one foot, walking). Left and right share what they learn (mirror).

**Real muscles or muscle-like torque?** In the end a muscle is a torque on a joint: force x distance from the joint. So there are two ways:

| | Real muscles | Joint torque with muscle rules |
|---|---|---|
| Signals for the network | one per muscle (60 to 90) | one per joint direction (about 30) |
| Keeps: strength limits, weaker when fast, delay, tiredness | yes | yes, as rules per joint |
| One muscle moving two joints, such as the back of the thigh | yes | no |
| Injury of one muscle | yes | only of a joint |
| Speed, and choice of engine | slower, fewer engines | faster, also suits Nexus |

Suggested: compare both in step 0. Start simple if the movement looks as good.

**Body rules as options.** Each one can be switched on or off, and has a strength from 0 to 100%:

| Option | At the start of training | Turn it up |
|---|---|---|
| Strength limit, weaker when fast | on | always on |
| Delay (**important**, see below) | off | little by little at the end of step 6. From step 8 on, every gate must also be passed with delay on |
| Sensor noise | off | a little, after delay works |
| Changing amounts, a new mix every try | off | after delay and noise work with fixed amounts |
| Tiredness | off | after pushes and backup plans work |
| Injury makes a joint weaker | off | with fighting |

**Delay.** Still an option that starts off, but the fighter is not finished without it. With delay it must act on where the body *will be*, not where it was. That is the "predict where the weight arrives" skill.

| Delay | First goal | In decisions (60 per second) |
|---|---|---|
| Body: joints, tension, head motion, and the way back to the muscles, all together | about 50 ms, later 100 ms | 3, later 6 |
| Eyes: target angles and distance | about 200 ms | 12 |

- The numbers are rough human values from memory, to be checked before we use them.
- **The short memory must be at least as long as the body delay**, and must include the last commands. Otherwise it cannot know what it already told the muscles. It gets this length from the start, so the network does not change when delay is switched on.
- The springs in the joints act without delay, like the stiffness of a tense muscle. They hold the body until the network reacts.
- Turned up one decision at a time. If a gate fails, go one back. More is not always better: a standing body needs only about 0.3 s for a small lean to grow almost 3 times, so 300 ms of body delay is too much for any network.
- The guesses are compared with the real value *now*, not the delayed one, so it learns to predict.

**Changing amounts.** With one fixed delay it could learn only that exact timing. So every try gets its own mix, and the network is not told which one; it has to feel it. One thing is added at a time, easiest first:

| Order | What changes | First range (to be tuned) |
|---|---|---|
| 1 | Body delay | from 0 up to the largest amount already passed |
| 2 | Sensor noise | from 0 up to about 2% of each input's range |
| 3 | Floor grip | 0.6 to 1.0 |
| 4 | Strength of all joints together | 85% to 115% |
| 5 | Weight of the body parts | 90% to 110% |

Ranges get wider only while the gates still pass. If it moves stiffly or carefully, the ranges are too wide.

**Test: does this really make balance stronger?** Two versions, equally long training: A without delay, noise and changes, B with them. Both get the same pushes, at the end of step 6 and again in step 9:

| Tested with | We expect |
|---|---|
| No delay, no noise | A about as good as B, or a little better |
| Delay and noise on | B falls clearly less |
| A floor grip, strength or weight neither has seen | B falls clearly less |

We compare falls, emergency steps and effort. If B is not better, we change the ranges before going on.

After each change, all earlier gates are tested again. Using less effort earns points from the start, so the network does not learn to waste strength while tiredness is off.

**Decision 4: camera.** Suggested: free 3D fighting, camera mostly from the side.

## Steps

Each step has a gate. We do not go on until it is passed, and earlier gates are tested again at every later step. How it should fall at each step is in the fall rules below.

| Step | What | Gate (to agree) |
|---|---|---|
| 0. Nexus test (**mostly done**) | The full body: free drop, limp falls, standing, balls thrown at it, many copies | Physics passed. Self-collision and fast control are missing in the ready-made Python package. Browser version not tested |
| 1. The body (**done before step 0**) | 20 bones, 38 joint directions, a page to see and move it, a file for Nexus (`body3d/body.xml`) | Passed on paper: human size and weight, 12 postures reach the floor, balance, and need less than the full strength of every joint. Strength numbers are estimates |
| 2. Live training page | Watch, charts, stop, pause, go back, change orders, pushes and scoring | You can stop it and change it without help |
| 2b. Small parts first (**test A done**) | One joint, one arm, one leg, the neck; the rest of the body is held still | See "Small parts first" |
| **On the floor** | | |
| 3. Hold low postures | Lie on the back, front, side; sit; hands and knees; push-up position | 10 seconds in each, also with small pushes |
| 4. Move on the floor | Roll, sit up, get to hands and knees, push-ups | At least 9 times out of 10, from every side |
| 5. Creep and crawl | Forward, back, turn | Follows orders without lying down |
| **On the feet** | | |
| 6. Stand | Stand quietly, squat, move the weight from foot to foot, one foot | No falls in 10 minutes, 10 seconds on each foot |
| 7. Down and up | Sink down, get up, fall safely | Gets up at least 9 times out of 10 from every side; the head does not take the first hit in a fall |
| 8. Walk | Forward, stop, back, sideways, turn around, walk to a target and stop 1 m in front of it | No falls, under 0.5 emergency steps per minute without pushes |
| 9. Pushes and backup plans | One step, several steps, crouch, hands down, safe fall, get up | Under 0.1 falls per minute with pushes; the head does not take the first hit in a fall |
| **Moving like a fighter** | | |
| 10. Easy footwork | Fighting stance (left or right foot in front), small shuffle step (feet never cross), side step, duck under | Follows orders and keeps the stance; no falls, also with small pushes |
| 11. Difficult ground | Stand, walk and turn on: slopes, uneven floor, stairs, obstacles, soft floor, shaking floor, tilting floor (see the ground rules) | Works on ground it has not seen |
| 12. Leave the ground | Small hop on two feet, jump and land, hop on one foot, run | One gate for each; lands without falling |
| 13. Quick footwork | Pivot on the front foot, switch feet, long quick step in and out, turn on one foot, jump over something | One gate for each; back in a steady stance afterwards |
| **Fighting** | | |
| 14. Sandbag, then wooden dummy (**user's idea, for later**) | Punches, front kick, side kick, roundhouse, spinning kick. Sandbag first (it swings and gives way), then the dummy (hard, with arms to hit and block) | Not planned in detail yet. Must stay balanced after each strike |
| 15. Fighter against fighter | Two bodies hitting, blocking, grabbing | Not planned in detail yet. Needs contact between two jointed bodies (see decision 1, point 5) |
| Extra, only the ones we choose | Cartwheel, sweep, flying kicks | Any time after step 13 |

**Why this order: simple and foundation first.** Four things make a move harder, and each group adds only a little of them:

1. **Fewer supports.** Lying, then four supports, then two feet, then one foot, then none (in the air).
2. **Higher weight.** A fall from low down is short and safe.
3. **More speed.** Hold still first, then slow, then quick.
4. **Surprises.** Flat and quiet first, then pushes, then unknown ground.

Inside each step, the list also goes from easy to hard. A move is only trained when the moves it is built from have passed:

| Move | Built from |
|---|---|
| Walk | Weight from foot to foot, one foot (step 6) |
| Shuffle, side step | Walk, stop (step 8), pushes (step 9) |
| Duck under | Squat (step 6), fighting stance (step 10) |
| Run | Walk (step 8), hop on one foot (step 12) |
| Pivot, turn on one foot | One foot (step 6), fighting stance (step 10) |
| Switch feet, long quick step | Shuffle (step 10), small hop (step 12) |
| Roundhouse kick | Pivot (step 13), one foot (step 6) |

**One network, simple orders.** Techniques are not separate programs. The network gets orders: direction, speed, which foot is in front, how low to stay. A shuffle is "forward, low, left foot in front". Pivots, hops and strikes will need a few more orders.

**Step 0 is the most important.** It is small, and it can change every decision above.

## Small parts first (step 2b)

If one elbow cannot reach its position, the full body has no chance. So each part is tested alone first, on the page.

| Test | What moves | Task |
|---|---|---|
| **A. done 2026-12-24** | One elbow, **no network** | Go to an angle and hold it: with weights, with the weight changing, with the base moving and turning |
| B | The same elbow, with a network | Learn the same, then do it better than A (see below) |
| C | One arm | Touch a target point with the hand |
| D | The same arm, harder | Moving target, weight, small pushes, delay |
| E | One leg | Put the foot on a point; press the floor softly or hard, and guess the pressure from muscle tension |
| F | Neck and head | Keep looking at the target while the chest moves |

B to F are training and need the user's OK. What an arm learns alone is a guide, not a finished part: in the full body, reaching also moves the weight.

**Result of A.** 24 runs in Nexus against the exact equation of motion (`body3d/nexus/one.py`, page `#elbow`):

| | Result |
|---|---|
| Biggest difference from the exact math | 0.7 degrees with a still base, 0.13 degrees with the base moving |
| Stops at the limit (145) when told to go to 160 | yes |
| Time to 90% of the way, empty hand | about 0.16 s |
| 35 kg | holds at 30 and 60, too heavy at 90 and 120, as the strength numbers say |

What A teaches us:

1. **The elbow always stops short under load**, because our joints are springs: about 1 degree empty, 6 with 5 kg, 11 with 10 kg (order 90). The network must learn to aim higher when it feels more tension. This is the first job of test B.
2. For that it must be allowed to give an order **past the joint limit**, or it can never press firmly near the limit.
3. **A moving base disturbs the joint**: with the shoulder moving 10 cm up and down, the elbow swings between 78 and 90 degrees. Feeling the acceleration should help here. Test B compares with and without it.
4. Without a network the joint swings a long time when it is too weak or heavily loaded, because at full strength nothing brakes it.
5. **Nexus must go over the joints 4 times per small step** (`internal_pgs_iterations=4`). With its default, joints that pull on each other give: a base told to stay still turned 1.0 degree instead of 0.08, and the error was 1.5 degrees instead of 0.13. No visible cost for one arm. Use 4 for the full body too, measure the cost there, and repeat the first standing and falling tests, which were made with the default.
6. When a limp arm hits its joint limit, Nexus bounces a little (about 4 degrees with 10 kg). Our math has no bounce.
7. Every copy in Nexus needs the same number of shapes, and a weight cannot be changed during a run from Python. Different floors and weights must be built in from the start, or be done in our own program.

**Test A is live.** `npm run live` starts Nexus on this Mac in real time (`body3d/nexus/live.py`, 1 of the 4 ms it has per step). The page sends orders and draws every frame: go to an angle, a chain of positions, weight, base movements, limp, slow motion. The exact math runs next to it. Nothing resets, except that a new weight stops the arm for a moment, because Nexus cannot change a weight during a run. This link is the start of the live training page (step 2).

**Go to the right position without swinging past it** (`body3d/nexus/aim.py`, no network). The plain spring made two mistakes: it braked too late, and the weight pulled it down. Now the arm plans a smooth move that brakes in time, feels the weight from muscle tension and joint acceleration, and aims a little higher to carry it. It is not told the weight, and it guesses the speed itself. That is stricter than our input list, which includes joint speed and turning speed; the network gets both.

| Random orders, 0 to 10 kg, from rest, base still | Plain spring | Brake in time |
|---|---|---|
| Worst swing past the order | 11.3 degrees | 0.5 degrees |
| Worst error at the end | 11.7 degrees | 0.1 degrees |

- 35 kg is too heavy above about 43 degrees. The arm goes there and holds still, where the plain spring kept swinging.
- If a new order comes while the arm already moves fast and is almost there, it still goes past, by 20 to 30 degrees at worst. That is momentum.

**With delay and noise.** Delay is there and back together, half on each way. Noise is a random error at every decision, up to that share of each sense's range (2% is 2.9 degrees for the elbow angle). The springs act without delay. The control averages the noise out, and works out where the arm *will be* from the orders it already sent.

| Delay, noise | Expects them | Worst past the order | Worst error at the end |
|---|---|---|---|
| none | yes | 0.2 degrees | 0.0 degrees |
| 50 ms, 1% | yes | 0.5 degrees | 0.2 degrees |
| 100 ms, 2% | yes | 1.9 degrees | 0.4 degrees |
| 100 ms, 2% | no | 22.7 degrees | 58 degrees, it keeps swinging |

(0, 5 and 10 kg to 30, 60, 90 and 120 degrees, three noises each.)

- **What we learn for the network:** looking ahead is what makes delay harmless. So the short memory with the last orders is a must, as planned.
- **Weak point: a base that moves fast.** With 100 ms delay, 10 kg and a base bouncing 10 cm at 1.5 times per second, the error while holding is up to 8 or 9 degrees. The push is felt too late. The plain spring gets 18 degrees. A network could learn the rhythm; this control does not.
- Here it is told how much delay and noise there is. Finding that out by itself is for the network (changing amounts).
- The noise is new at every decision. A slow error that stays, like a wrong feeling of the angle, is not tested.
- For test B this is the mark to beat: a network gets the same senses and must do at least as well, first without and then with delay and noise.

**Test B, the network** (`body3d/nexus/net.py`). Trained 2026-12-24: 22 minutes in three runs.

- **Orders:** the network gives one angle to the plain spring, 60 times per second. "Brake in time" is not inside it; it is only the mark to beat.
- **Feels:** joint position, speed, acceleration, tension, last command; at the base (later the head) tilt, turning speed, turning acceleration, acceleration; and where to go. With a memory of 9 moments (150 ms). 100 numbers in all. It is never told the weight, the delay or the noise.
- **Size:** two layers of 64.
- **Practice** runs in our exact math, 512 arms at once, about 24 minutes of practice per second on **one** core of the Mac's normal processor. (All 14 cores were half as fast and emptied the battery.) It matches Nexus within 1.2 degrees, delay included. The exam is in Nexus.
- **Order of difficulty:** weights first, then a moving base, then delay and noise little by little, up to 100 ms and 2%. The next one only starts when it keeps up.
- **Points lost for going past the position**: almost none at first, so it does not get slow or afraid to move; strict in the last run. For strikes they will be off.

Exam in Nexus, worst case (0, 5 and 10 kg; the first three columns start from rest, the last one holds 90 degrees while the upper arm moves):

| Delay, noise | Who | Past the order | Error at the end | Shaking | Off with a moving base |
|---|---|---|---|---|---|
| none | Network | 1.3 | 0.3 | 0.1 | 1.5 |
| | Brake in time | 0.2 | 0.0 | 0.0 | 1.3 |
| 50 ms, 1% | Network | 1.6 | 0.4 | 0.3 | **1.4** |
| | Brake in time | 0.5 | 0.2 | 0.2 | 5.4 |
| 100 ms, 2% | Network | 3.5 | 0.6 | 0.7 | **4.1** |
| | Brake in time | 1.9 | 0.4 | 0.2 | 8.0 |
| any | Plain spring | 7.0 | 11.3 | 0.4 | 13.7 |

- **The mark is only half beaten.** With a moving base and delay the network is about 2 to 4 times better. From rest it still goes further past. "Brake in time" is told the delay and noise; the network is not.
- With a moving base it is nearly as good without any rhythm (2.3 instead of 2.1 degrees on average), so it does not just learn the rhythm.
- **It does exactly what we pay for.** It kept going 2 to 5 degrees past until that really cost more than arriving a little later. More training did not help, better scoring did. For every later step: first check if the mistake pays.
- 35 kg, and orders in the middle of a move, are practised but not in this exam.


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

In 3D there are more places on the map: lying on one side, sideways rolls, and standing side-on. Weight must be balanced in two directions, not one.

## Micro-steps: how one walking step is taught

The 2D code is the experience, not the final answer. It gives the order of the parts, the first examples to copy, and the checks. Each part is learned alone, then joined to the one before it.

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

Backup micro-steps, tried in this order when a check fails: put the foot down, step under the weight with the foot far from it, take more steps, crouch, hands down, safe fall (see the fall rules).

How this speeds up learning:

- **Start in the middle.** Practise part 5 from a good one-foot stand, instead of waiting for the network to get there by luck.
- **Points for each part**, not only for the whole walk.
- **Stop an attempt soon after it fails**, so no time is spent on a lost one. (Backup steps are practised separately.)

How it stays flexible:

- **Join, then mix.** After learning a part alone, practise it from the real, imperfect end of the part before it.
- **The guide fades.** Early on, copying the guide earns points. Later only the result counts (steady, follows orders, low effort), so the network may find a better way.
- **One network, not eight.** Parts can overlap, as in a real walk, and old parts stay in practice so they are not forgotten.

## Fall rules: how to fail safely

When balance is lost, the body uses hands, forearms, hips and shoulders to make the fall softer. It always tries the cheapest way first:

1. **Save it.** Bend the body, move the arms, take one or more quick steps.
2. **Get low.** Bend the knees, so the fall is shorter.
3. **Land well.** Good parts first, one after another, or a roll. This spreads the hit over more time and more of the body.
4. **Recover.** Use the leftover speed of the roll to get up.

| Falling | Good landing |
|---|---|
| Forward | Hands with bent elbows, then forearms. If fast: roll over one shoulder |
| Backward | Sit down first, round back, chin to chest, then roll |
| Sideways | Forearm, side of the thigh, hip, then roll onto the back of the shoulder |

**The score.** We do not script the falls. The table above is what we expect to see, not an order. The score counts how hard each part hits the ground:

| Cost | Parts |
|---|---|
| Very high | Head, neck |
| Medium | Hands and wrists, elbows, knees, point of the shoulder, lower back |
| Low | Forearms, thighs, bottom, back of the shoulder |

- A soft touch costs nothing, so hands may always be used for support. Only hard hits cost.
- **Falling must always cost more than staying up**, and staying down costs too. If not, it will learn to fall on purpose.
- Hits only change the score. The body does not get weaker from them while the injury option is off.
- The same measurement can later become the damage in a fight.

**Practice, from easy to hard**

| Step | Falls |
|---|---|
| 4 | Rolls from sitting and from hands and knees |
| 7 | Slow falls from a squat, then from standing: back, front, side. Many tries start in the middle of a fall |
| 9 | After a push: choose between saving the balance and falling. While walking: roll and get up |
| 12, 13 | Falls from jumps and at speed |

**Checks:** the head never takes the first hit; the hardest hit is clearly lower than when a limp body falls the same way; it gets up again; falls do not become more frequent after this training.

**Must be tested first (step 0):** reading how hard each body part hits the ground, for many bodies at once. Nexus's built-in sensor reads only 4 parts per body (`MAX_CONTACT_SENSORS` in its source); we raise it to 20 for the score and check it: standing still, the total must equal the body weight, about 716 N. In a self-touch it counts only one of the two parts, to be fixed. Exact costs are chosen after we have measured limp falls.

## Ground rules: from a flat floor to a shaking one

Always the flat floor first. A new ground is used only after the same move works on the flat floor, and the flat floor stays in the mix so it is not forgotten.

| Level | Ground | First amount (to be tuned) | Starts in |
|---|---|---|---|
| 0 | Flat, still, **slightly soft, like a firm sports mat** | sinks about 5 mm when standing | every step |
| 0b | Flat, still, hard | sinks less than 1 mm | end of step 6; from step 8 on, every gate must pass on it too |
| 1 | Leaning floor, every direction | 3, then 5 degrees | step 6 standing, step 8 walking |
| 2 | Steeper slope, uneven floor, low obstacles, stairs | 15 degrees; bumps 3 cm; stairs 10, then 17 cm | step 11 |
| 3 | Soft floor, like a mat | sinks 1 to 3 cm | step 11 |
| 4 | Shaking floor, sideways and up/down | 1 cm, slow, then 3 cm, faster | step 11 |
| 5 | Tilting floor, like a boat or a balance board | 3, then 8 degrees, slow | step 11 |
| 6 | Mix, changing during one try | | end of step 11 |

- **Why slightly soft first:** hard contact makes the force jump. That is noisy, and each time the force drops for a moment the foot loses grip and can slip. A firm mat keeps the foot pressed evenly. But not too soft: on a thick mat the ankles lose their hold and balance gets harder, which is why that is level 3.
- Order of moves on each ground: stand, move the weight, walk, stop and turn. **Running on levels 1 to 4 comes after step 12**, because running needs hopping first. Fight footwork on them comes after step 13.
- Start slow and small. On a shaking floor, both how far and how fast it moves make it harder, so only one is raised at a time.
- The fighter is not told the ground. It feels it through the ankles, tension and head. Stairs and obstacles must be seen before the step, so ground shape in front of the feet becomes an input at step 11.
- Falls on these grounds follow the fall rules. Catching itself with the hands is allowed.
- Moving speed is measured against the floor under the feet, not against the world. Otherwise standing on a moving floor looks like walking.

**How soft contact is made.** Nexus has one softness setting for the whole world (read in its code). That is enough for the firm mat. Different softness for each body part (soft heels, toes and palms; medium thighs and bottom; hard head, elbows and knees) needs our own change in the engine: it already stores a softness for every single contact, but fills in the same value everywhere. Do this later, before hits are used as fight damage. Backup: small pads on springs, 6 more joint directions.

**Must be tested first (step 0):**

- Hard floor, firm mat and soft mat with the same standing and the same fall: how much does the touch force jump, how far does the foot slip, how deep does it sink? Choose the mat from this.
- A floor that moves, tilts and gives way in Nexus, a different one for every body.
- Hit scores are only compared on the same floor, because a softer floor gives lower hits.

## Rules for training

- Standing still, dragging the feet and falling on purpose must score badly. Test this before every run.
- Always show speed, falls, emergency steps and effort together.
- Judge on orders the network never practised.
- The game only gets a new version when all tests pass. Every version is kept.

## Biggest risks

- **3D balance is harder.** The body can fall in every direction. This is the main reason to go slowly.
- **Training will be slower than in 2D.** There are more joints and muscles. We do not know how much slower until step 0.
- **Different physics in training and game.** Then trained skills may fail in the game. Step 0 checks this.
- **Learned movement may look strange.** The live page is there so a person can catch it early.
- **A new skill can damage an old one.** That is why old gates are tested again.
- **Steps 10 to 15 are uncertain.** We cannot promise them before walking (step 8) works.
