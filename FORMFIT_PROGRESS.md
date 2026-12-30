# FormFit progress

Updated: 2026-12-30. Start here to continue the work; older notes are in [project/](project/SESSION_HANDOFF.md).

**Current stage:** all development steps of the roadmap in [PROJECT_AUDIT.md](PROJECT_AUDIT.md) are done. Waiting for the owner: review and
merge, then the two dashboard steps below.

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

Backend 147, frontend 156, end to end 15: all passed. Details: [TESTING_REPORT.md](TESTING_REPORT.md). Numbers: [MODEL_EVALUATION.md](MODEL_EVALUATION.md).

## Pending

| Task | Who |
|---|---|
| Review and merge the pull requests | owner |
| New database user in Atlas, new `MONGO_URI` in Render ([steps](docs/DEPLOYMENT.md)) | owner |
| Reconnect the Vercel project to `anirudhhhhdev/formfit`, root directory `frontend` | owner |
| Check the live site from sign-up to dashboard | Claude, once the two steps above are done |
| Record and label real reps, so the form scores can be validated ([guide](docs/RECORDING_PROTOCOL.md)) | owner |
| Find real clips of shoulder press, calf raise and triceps extension before supporting more | open |

## Known problems

Crunches without putting the head down are not counted; near-darkness breaks counting; the exercise check rejects unusual curls;
the assistant misses many unusual wordings. All are listed with numbers in MODEL_EVALUATION.md.

## Deployment status

Website: online, but the September version. API: down, the database refuses its password. Checked on 2026-12-30.
