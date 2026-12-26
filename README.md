# Countermove: see a cyber attack while there is still time to stop it

**[Open the live app](https://manasi-countermove.streamlit.app)** · Built by [Manasi Rawas](https://linkedin.com/in/manasi-rawas-analytics)

![Countermove warns that a computer in a real recorded attack is taken over, lists the likely next moves and offers a block](docs/attack.png)

Cyber attacks move step by step, and most tools report what has already happened. Countermove watches a company's network by itself, warns when an attack is forming, lists the attacker's most likely **next moves**, and prepares the block. A person always approves it.

The problem is real: **SIH26153, "AI based Network Attack Forecasting from Network Traffic Data"**, published by India's National Technical Research Organisation for Smart India Hackathon 2026. This is an independent project, not a hackathon entry.

## See it work
The app opens on real network traffic, recorded while security professionals re-enacted the APT29 hacker group. Nobody chooses the attack. It warns 12 minutes before data is stolen, and if you approve the block it shows what the attacker did next in the real recording that can no longer happen.

## Use it on a real network
| | |
|---|---|
| **In the browser** | Load Zeek logs, a packet capture (pcap, pcapng), a NetFlow or CICFlowMeter CSV, or Windows event logs. The city is built from the computers it finds. The files never leave the browser. |
| **On duty** | `node sim/watch.ts /opt/zeek/logs/current --webhook URL` follows live Zeek logs and sends a warning to Slack or any webhook. |
| **After a warning** | An incident report to download, and firewall rules for the blocks you approved. It never changes a network by itself. |

## How it works
```
network logs -> signals per computer per minute -> world model (PyTorch) -> next moves + futures -> a block to approve
                                                        ^
thousands of simulated companies and attackers ---------+   (training only)
```
- **World model.** A graph network with memory. `watch()` updates a belief about every computer from its traffic. `imagine()` steps that belief forward to a move that has not happened yet, so it can look several moves ahead and test a block on a copy of the company.
- **One written rule beside the model.** A computer that keeps a steady line open for 8 minutes to an outside address nobody looked up by name is a warning by itself. The model forgets patient attackers; the rule does not.
- **Real attack order.** Training attackers follow step orders from 21 real incidents in MITRE's Attack Flow library. 12 more were kept for testing.
- **Reasons.** It removes one clue at a time, replays the last minutes, and measures how far the suspicion drops.

## How good is it?
**On real recordings: 5 of 7 attacks caught, 3 of the 5 it had never seen.**

| Recording | Used while building | Warned | |
|---|---|---|---|
| APT29, recording 1 | yes | 12 minutes before the theft | Right computer and next step. Wrong about where it would spread. |
| APT29, recording 2 | yes | as it first spread | That spread was on its list one minute before. |
| APT29, second run of attack 1 | no | as it first spread | Right computers, wrong next target. |
| APT29, second run of attack 2 | no | 2 minutes before it first spread | Named the next computer and the password theft beforehand. Missed the last spread. |
| APT3, 3 May | no | in the first minutes | Named the login server about 39 minutes before the attacker reached it. Blamed two computers without good reason. |
| APT3, 14 May | no | **missed** | The log lacks the name lookups it needs to spot a hidden line. |
| APT3, automated | no | **missed** | Same reason. |

On the first blind run it also raised the alarm in the last two, but only because it mistook a log collector for an attacker. I fixed that, and count both as missed.

**In simulation**, on companies it never trained on, with step orders from 12 incidents it never saw (634 attacks, 4,471 predictions, network model only):

| | Countermove | Simple model (logistic regression) |
|---|---|---|
| Exact next move **and** exact computer, top three guesses | **54%** | 25% |
| Same, first guess only | **28%** | 12% |
| Which computer is next, top three | **81%** | 62% |
| Kind of move, top three | 77% | 71% |

It raised the alarm in over 99% of those attacks, typically 2 minutes after the first move, with a false alarm in 8% of quiet 48-minute stretches.

**Does following it save the data?** 96 simulated attacks, each replayed four ways:

| Defender | Attacker reached the data | Blocks on the wrong computer | Working hours stopped per attack |
|---|---|---|---|
| Nobody | 64% |  | 0 |
| Simple alarm that blocks the oddest computer | 42% | 15% | 23 |
| **Person approves Countermove at once** | **1%** | 21% | 69 |
| Person approves 3 minutes late | 15% | 14% | 53 |

On 24 quiet simulated days it blocked nothing; the simple alarm blocked something on 21% of them. The safety has a price: more working time is lost, partly because blocks in this test were never undone. The simulated attacker gives up after being thrown out three times.

## What this does not prove
- Seven recordings from training labs are not a busy company. There were no long recordings of ordinary office traffic to measure false alarms on, so expect more of them on a large real network.
- Its next-move list is useful, not certain. On real recordings it often knew *that* an attacker would spread and was wrong about *where*.
- It relies on DNS records to spot hidden lines. Without them it misses quiet attackers.

## Run it
```
npm install && npm run dev                                  # the app
node sim/replay.ts web/public/recordings/day1.log           # a recording, minute by minute, in the terminal
npm test                                                    # tests, including both real recordings
node sim/make_data.ts data/train 8000 100000 && node sim/make_data.ts data/val 500 900000001
python brain/train.py 11 && python brain/export.py && python tests/parity.py && python brain/exam.py
```
## Credits
Recordings: [OTRF Security-Datasets](https://github.com/OTRF/Security-Datasets) (MIT). MITRE Attack Flow (Apache 2.0). MITRE ATT&CK® is a registered trademark of The MITRE Corporation. Hand tracking: MediaPipe Hands (Apache 2.0). 3D: three.js (MIT). The simulated bank is invented, and the project contains no working attack code. Built with Claude as coding assistant.
