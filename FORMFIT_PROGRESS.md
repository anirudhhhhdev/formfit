# FormFit progress

Updated: 2026-12-31. Start here to continue the work; older notes are in [project/](project/SESSION_HANDOFF.md).

**Current stage:** all development steps of the roadmap in [PROJECT_AUDIT.md](PROJECT_AUDIT.md) are done and merged into `main` (5eb334a). Making it
live is the open part, see "Pending".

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

Backend 148, frontend 156, end to end 15: all passed. Details: [TESTING_REPORT.md](TESTING_REPORT.md). Numbers: [MODEL_EVALUATION.md](MODEL_EVALUATION.md).

## Pending

| Task | Who |
|---|---|
| Merge the fix for the old demo account | owner says yes |
| Get Vercel to build the current `main` ([steps](docs/DEPLOYMENT.md)) | owner |
| Check the live website from sign-up to dashboard | Claude, once Vercel has built it |
| Record and label real reps, so the form scores can be validated ([guide](docs/RECORDING_PROTOCOL.md)) | owner |
| Find real clips of shoulder press, calf raise and triceps extension before supporting more | open |

## Known problems

Crunches without putting the head down are not counted; near-darkness breaks counting; the exercise check rejects unusual curls;
the assistant misses many unusual wordings. All are listed with numbers in MODEL_EVALUATION.md.

## Deployment status

Checked on 2026-12-31. **API: live** with 5eb334a, database connected; demo sign-in, sign-up, routines, starting a workout and deleting an account
worked. **Website: online, but still the September version**; it can already reach the new API.
Open on the live site: the demo account was made in September without the demo mark, so it shows no recent data and is not protected (fix is ready).
