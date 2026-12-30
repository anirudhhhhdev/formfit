# Project audit

Audited 2026-12-30 at commit 860be8b by reading the code and running every test suite
(backend 121 passed, frontend 106 passed, end to end 11 passed).

A status is only given to something that was run. "Real" means tested on videos of people,
"synthetic" means tested on simulated data.

## Status at the start of this stage

| Component | Actual Status | Issues | Required Work |
|---|---|---|---|
| Frontend | COMPLETED | No page for routines, no assistant | Add both |
| Backend | PARTIALLY COMPLETED | No routines; browsers on another domain can't send `PUT` (CORS list lacks it), so saving rep labels fails there | Add routines, fix CORS |
| Camera | COMPLETED | none found: permission, missing camera, pause and stop are handled | Keep |
| Pose Detection | COMPLETED | MediaPipe Pose Landmarker lite, PCK@0.2 0.76 on a small COCO sample; runs on the page's main thread | Measure how long it blocks the page |
| Landmark Tracking | COMPLETED | Two people in the picture: only one is followed, it can switch | Test and document |
| Joint Angles | COMPLETED | Elbow, hip line, knee, torso. Ankle angle is not measured (heel lift is) | Add the ankle angle, write down the assumptions |
| Exercise Recognition | EXPERIMENTAL | The user chooses the exercise; a small network, trained on synthetic data, only checks it. It rejects 27 real reps in 24 clips (24 of them kneeling curls) | Never apply it to exercises it wasn't trained on |
| Rep Counting | COMPLETED | 5 exercises. Real clips, counter alone: mean error 0.39 reps on 18 test clips. No clip of a shoulder press | Add exercises that have real test clips |
| Form Correction | EXPERIMENTAL | Rules work on simulated faults; never compared with a coach's opinion on real people | Say so in the app (done), add lunge balance, softer wording |
| Performance Scoring | PARTIALLY COMPLETED | 100 minus penalties: the app names the fault but not the measured value or the limit | Explain each score, add movement consistency |
| Workout History | COMPLETED | none found | Keep |
| Database | COMPLETED | MongoDB; indexes exist, saves are safe to repeat | New `routines` collection |
| Testing | COMPLETED | Speeds, low light, two people and camera refusal are not covered end to end | Add them |
| Deployment | BROKEN | Render: Atlas rejects the password in `MONGO_URI`. Vercel: still shows the September version because its GitHub connection broke when the repository moved | Owner only, see `project/BLOCKERS.md` |

Also missing compared with the brief: more exercises, workout plans with sets, targets, rest and weekdays,
monthly activity, total time, personalised suggestions, a fitness assistant.

## Findings worth knowing

1. **Real test videos exist for four more exercises.** PushUpBench has clips of glute bridges, crunches, sit-ups and
   planks. It has none of calf raises or standing triceps extensions, so those two are **not** added: nothing could
   show that they work.
2. **The form classifier only knows five exercises.** It was trained on simulated reps of those five. New exercises
   get rule scores only, and the app must say "no model" instead of showing a made-up number.
3. **The weakest part is still proof on real people for the form score.** The labelling tool and guide exist
   (`docs/RECORDING_PROTOCOL.md`); the recordings have to come from the owner.

## Roadmap

| Step | Work | Done when |
|---|---|---|
| 1 | Glute bridge, crunch, sit-up, plank | counted on real clips, result saved in `experiments/results/` |
| 2 | Explained scores, consistency, lunge balance, ankle angle | every fault shows measured value and limit, tests pass |
| 3 | Routines: exercises, sets, targets, rest, weekdays; guided workout | a routine can be made and followed in the end-to-end test |
| 4 | Dashboard: time, months, records, suggestions | all numbers come from saved workouts, tests pass |
| 5 | Assistant that runs without a paid service | question set measured, medical questions answered with "see a professional" |
| 6 | Speed | blocking time measured before and after |
| 7 | Test matrix, documents, pull request | all suites green |

The state after this stage is in [FORMFIT_PROGRESS.md](FORMFIT_PROGRESS.md) and [TESTING_REPORT.md](TESTING_REPORT.md).
