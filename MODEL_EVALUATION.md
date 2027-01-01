# Model evaluation

What was measured, on which data, and what does not work well. Every number comes from a saved run in `experiments/results/`.
**Real** = videos of people (some clips show rendered figures, marked below). **Synthetic** = simulated movement.

## Summary

| Part | Data | Result | Run |
|---|---|---|---|
| Body points (Google's model) | real, 493 COCO photos | 76% of points within 20% of the torso length | `20261126-coco_pck` |
| Rep counter, first 11 clips | real | average error 4.27 → **1.55** reps per clip | `20261226-204806-…` → `20261226-205341-real_clips_repcount` |
| Same clips, as the app ships (with the exercise check) | real | 6.45 → **3.91** | `20261226-205405-…` → `20261226-205341-cv_real_clips_counting` |
| As the app ships, 18 test clips | real | 0.50 → 0.56 → **0.50** | same runs, then `20270101-110355-cv_real_clips_counting` |
| Floor exercises, 8 test clips, 125 reps | real, 1 clip rendered | average error **2.0**; 4 of 8 exact, 6 of 8 within 1 | `20261230-140231-floor_exercises` |
| Plank timer | real, 2 clips | 31.5 s for 31.4 s, 32.9 s for 32.9 s | same run |
| Form model, clean or faulty | **synthetic** | ROC-AUC 0.95–1.00, rules 0.87–0.97 | `20260916-144949-form_classifier_synthetic` |
| Assistant, 63 questions it had never seen | written by the author of the answers | 23 right, 14 asked back, 10 wrong answers, the rest unanswered or wrongly sent to a doctor | `20261230-141734-assistant` |
| Page speed with the worker | headless Chromium, 4 cores, no graphics chip | 24–26 → **60** redraws a second; 24–26 and 26–27 pictures analysed a second | `20261230-142424-browser_worker` |

## Difficult conditions

Four real clips (squat, push-up, crunch, bridge; 33 reps) whose pictures were changed **by computer**. The people are real, the difficulty is
simulated. Run: `20261230-142957-stress`

| Condition | Counted (true: 33) | Average error per clip | Pictures good enough to use |
|---|---|---|---|
| Unchanged | 33 | 0.0 | 100% |
| Half speed | 35 | 0.5 | 99% |
| 1.5 times as fast | 30 | 0.75 | 100% |
| Twice as fast | 29 | 1.0 | 100% |
| Dark (25% light) | 32 | 0.25 | 99% |
| Very dark (8% light) | 13 | 5.5 | 30% |
| Lower body cut off | 0 | 8.25 | 3% |
| Smaller second person | 33 | 0.0 | 99% |
| Second person, same size | 33 | 0.0 | 97% |

- **Lower body hidden:** nothing is counted and nothing is judged. That is intended: the app asks you to step back instead of guessing.
- **Very dark:** counting fails. The app warns when the picture is dark. Brightening the picture was tried earlier and made the points worse.
- **Twice as fast:** most reps lost are crunches (5 of 8 counted), the smallest and quickest movement.
- **Second person:** the tracker stayed with the right person in these clips. Someone walking in front of you was not tested.

## Lateral raise, triceps pushdown and shoulder press

34 short real clips (69 reps) from the public dataset `Gym-Exercise-Video-Analysis`. The reps were counted by eye **before** any counter saw
them. Thresholds were chosen on the dev clips; the test clips show other people and were run once (`20270101-110011-gym_exercises`).

| Exercise | Clips used for tuning | Test clips |
|---|---|---|
| Lateral raise | 14 of 15 reps, 1 person | **10 of 10** reps, 2 people, every clip exact |
| Triceps pushdown | 16 of 16 reps, 4 people | **8 counted, 9 real**, 6 people, 3 of 6 clips exact, the rest off by one |
| Shoulder press (rules unchanged) | none | **5 of 19** reps, 2 people |

**What the press result showed.** The elbow was tracked well, but 4 of the 5 clips are filmed from the waist up, and the counter refused every
picture without hips. Hips are only needed to judge leaning back. Presses and curls are now counted without them and marked "not scored".
After the fix the counter finds 20 for 19 real reps, 4 of 5 clips exact (`20270101-110355-gym_exercises`). These clips led to the fix, so this is no longer an unseen test.
With the wrong-exercise check on, as in the app, it is 17 of 19: the check rejects all 3 reps of one seated person ("Count anyway" restores them).

On the 24 older clips one more curl is counted, and nothing got worse: average error on the 18 test clips as the app ships 0.56 → **0.50**
(`20270101-110355-cv_real_clips_counting`).

**False reps.** These two exercises have no wrong-exercise check. While watching 20 minutes of other exercises they counted 1.3 (lateral raise) and
4.2 (pushdown) wrong reps per minute. Most come from a few clips: a pushdown and a curl move the same joint.

**Not measured:** whether the form scores of these exercises are right. Nobody has labelled the form in these clips.

**Calf raise:** no usable clip was found, so it was not added.

## Floor exercises

| Clip (test set) | True | Counted |
|---|---|---|
| bridge_lift, bridge_wall, bridge_50 (rendered) | 11, 10, 50 | 10, 10, 50 |
| crunch_wall, crunch_weight, crunch_straight_leg | 16, 12, 8 | 15, 10, 8 |
| crunch_lifted (the head never goes back to the floor) | 12 | **0** |
| situp_straight_leg | 6 | 6 |

Reps wrongly counted per minute while someone does another movement, before → after the posture rules: bridge 1.78 → 0.75, crunch 2.18 → 0.58,
sit-up 0 → 0, plank 0.17 → 0.17.

## The assistant, honestly

Version one answered 46 of 80 questions, version two 24 of 62, version three 23 of 63, each on a **new** set. After looking at a set the
misses were fixed, so today's numbers on old sets (for example 78 of 80) are too good and are not used. It recognised only 8 of 18 medical
questions in the last unseen set. The missed wordings were added, but other wordings will be missed too. For that reason:

- the page offers topics to tap; typing is the second choice,
- **every** answer shows "stop if something hurts, and ask a doctor…", so a missed medical question still gets that advice,
- no text names a diagnosis or a treatment.

## What does not work well

1. **Form scores were never compared with a coach on real people.** This is the biggest gap. How to close it: [docs/RECORDING_PROTOCOL.md](docs/RECORDING_PROTOCOL.md).
2. The form model learned only from simulated reps, and only for five exercises. For the others the app shows no model score.
3. The exercise check rejects unusual but correct reps, such as 24 kneeling curls. "Count anyway" restores them.
4. The shoulder press is tested on 5 real clips of 2 people, all on a machine. None shows free weights.
5. Alternating curls count one arm. Crunches without putting the head down are not counted.
6. All clip sets are small. Expect different numbers on your own videos.
7. Speed was measured on one computer without a graphics chip. No phone was measured.

More tables and the failure analysis: [docs/COMPUTER_VISION.md](docs/COMPUTER_VISION.md).
