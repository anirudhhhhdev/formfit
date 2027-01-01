# FormFit progress

Updated: 2027-01-01. Start here to continue the work; older notes are in [project/](project/SESSION_HANDOFF.md).

**Current stage:** all development steps of the roadmap in [PROJECT_AUDIT.md](PROJECT_AUDIT.md) are done and merged into `main` (5eb334a). The live site was
checked from sign-up to dashboard on 2027-01-01.

## Done in this stage

| Step | Result | Main files |
|---|---|---|
| Audit | status of every part, from running it | `PROJECT_AUDIT.md` |
| Four floor exercises | glute bridge, crunch, sit-up, plank, tested on 15 real clips | `frontend/src/pose/{rules,engine,hold}.ts` |
| Explained scores | measured value, limit and points for each rule; consistency; correct / fix / incomplete / can't see you | `pose/explain.ts`, `components/ScoreDetails.tsx` |
| Lunge balance and knee | two new rules, no false alarms on the two real lunge clips | `pose/rules.ts` |
| Routines | exercises, sets, targets, rest, weekdays, guided workout | `pages/Routines.tsx`, `lib/plan.ts`, `routers/routines.py` |
| Dashboard | training time, months, longest plank, suggestions | `pages/Progress.tsx`, `services/suggestions.py`, `routers/stats.py` |
| Assistant | free, on the device, refers medical questions | `frontend/src/assistant/`, `pages/Assistant.tsx` |
| Speed | pose detection in a web worker | `lib/live-detector.ts`, `lib/pose-worker.ts` |
| Difficult conditions | speed, darkness, hidden legs, second person measured | `experiments/real_clips/stress.py` |

## Tests

Backend 148, frontend 159, end to end 15: all passed. Details: [TESTING_REPORT.md](TESTING_REPORT.md). Numbers: [MODEL_EVALUATION.md](MODEL_EVALUATION.md).

## Pending

| Task | Who |
|---|---|
| Merge the fix "show a workout as soon as it is saved", then deploy it | owner says yes |
| Connect the Vercel project to GitHub, so that a merge updates the website by itself | owner, see [BLOCKERS](project/BLOCKERS.md) |
| Record and label real reps, so the form scores can be validated ([guide](docs/RECORDING_PROTOCOL.md)) | owner |
| Find real clips of shoulder press, calf raise and triceps extension before supporting more | open |

## Known problems

Crunches without putting the head down are not counted; near-darkness breaks counting; the exercise check rejects unusual curls;
the assistant misses many unusual wordings. All are listed with numbers in MODEL_EVALUATION.md.

## Deployment status

Checked on 2027-01-01, both on b90a173. **API: live**, with its own limited database user. **Website: live**, built by hand through Vercel.
Browser tests against the live address: landing page to demo, sample clip, offline, phone and desktop layout, accessibility, sign-up, camera
workout, rep chart, upload, history, progress and assistant passed. One failed: a finished routine still said "Not done yet" until the page was
reloaded, because the server was still saving. Fixed in the code, not live yet.
