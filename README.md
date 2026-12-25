# JARVIS: one step ahead of a cyber attack

**[Open the live app](https://manasi-jarvis-cyber.streamlit.app)**

![JARVIS warns that the sales team's computers are taken over, predicts the next move and offers a block](docs/attack.png)

Cyber attacks move step by step, and most tools react to what has already happened. JARVIS watches a company's network live, spots an attack forming, predicts the attacker's **next move**, and prepares a block. A person always makes the final call.

The problem is real: it is **SIH26153, "AI based Network Attack Forecasting from Network Traffic Data"**, published by India's National Technical Research Organisation for Smart India Hackathon 2026. This is an independent project, not a hackathon entry.

## What it does
| Power | In the app |
|---|---|
| **Sees** | Reads 15 kinds of traffic signal per computer every minute. Reads a drawn network diagram and builds a city from it. Hand control through the camera. |
| **Warns** | Raises the alarm when the pattern looks like an attack, and gives its reasons. |
| **Predicts** | Names the next move and the exact computer, and dreams dozens of futures to estimate the danger. |
| **Acts** | Tests blocks on a copy of the company, recommends one, waits for your yes, and can undo it. |
| **Talks** | Speaks, listens and answers questions. It needs no AI service to understand you. |

You can also **play the attacker**. JARVIS seals its guess before each of your moves.

## How it works
```
simulated company + attacker (TypeScript)  ->  thousands of stories  ->  world model (PyTorch)
                 |                                                             |
                 +---- the same simulator runs live in the browser <---- same weights, same maths
```
- **World model.** A graph network with memory. `watch()` updates a belief about every computer from traffic. `imagine()` steps that belief forward to a move that has not happened yet, which is how it looks several moves ahead.
- **Real attack order.** The order of attack steps comes from 33 real incidents in MITRE's Attack Flow library. 12 of them were never used in training.
- **Reasons.** It removes one clue at a time, replays the last minutes, and measures how far the suspicion drops.

## How good is it?
Tested on companies it never trained on, with attack step orders from 12 real incidents it never saw (659 attacks, 6,272 predictions):

| | JARVIS | Simple model (logistic regression) |
|---|---|---|
| Exact next move **and** exact computer, top three guesses | **56%** | 24% |
| Same, first guess only | **29%** | 10% |
| Which computer is next, top three | **82%** | 60% |
| Kind of move, top three | 78% | 74% |

It raised the alarm in every one of those attacks, typically 3 minutes after the first move, with a false alarm in 6% of quiet 48-minute stretches.

**Does following it save the data?** 96 attacks, each replayed four ways:

| Defender | Attacker reached the data | Blocks on the wrong computer | Working hours stopped per attack |
|---|---|---|---|
| Nobody | 71% | | 0 |
| Simple alarm that blocks the oddest computer | 36% | 15% | 35 |
| **Person approves JARVIS at once** | **0%** | 17% | 93 |
| Person approves 3 minutes late | 18% | 13% | 67 |

On 24 quiet days JARVIS blocked nothing; the simple alarm blocked something on 17% of them. JARVIS's safety costs more lost working time, partly because blocks in this test were never undone. In this test, and in the app, the attacker gives up after being thrown out three times. The balance between safety and lost work was tuned on separate attacks.

## What this does not prove
- All traffic is simulated. It has not been tested on a real network or on recorded real traffic such as CIC-IDS2018 or CTU-13.
- Guessing *where* the attacker goes is its strength. Guessing the *kind* of move is only a little better than a simple model.
- Real attackers may do things it has never seen.

## Run it
```
npm install && npm run dev          # the app
streamlit run app.py                # the same app on Streamlit (serves dist/)
npm test                            # app and simulator tests
node sim/make_data.ts data/train 6500 100000 && node sim/make_data.ts data/val 500 900000001
python brain/train.py 11 && python brain/export.py && python tests/parity.py && python brain/exam.py
```
## Credits
MITRE Attack Flow (Apache 2.0). MITRE ATT&CK® is a registered trademark of The MITRE Corporation. The code is TypeScript (app and simulator) and Python (training). Hand tracking: MediaPipe Hands (Apache 2.0). 3D: three.js (MIT). Aurelia Bank is invented. The attacks exist only inside the simulation and contain no working attack code.
