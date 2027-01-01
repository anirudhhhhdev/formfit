# FormFit progress

Updated: 2027-01-01. Start here to continue the work; older notes are in [project/](project/SESSION_HANDOFF.md).

**Current stage:** the roadmap in [PROJECT_AUDIT.md](PROJECT_AUDIT.md) is done and live. Password reset, two more exercises and the press fix are on
`claude/elegant-planck-9042u3`, waiting for the owner's OK to merge.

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
| Password reset | emailed link, works once for 30 minutes; hidden until the Brevo key is set | `backend/app/mailer.py`, `auth.py`, `pages/ForgotPassword.tsx`, `ResetPassword.tsx` |
| Lateral raise, triceps pushdown | 10 of 10 and 8 of 9 reps on test clips of other people | `pose/rules.ts`, `experiments/real_clips/gym.py` |
| Shoulder press on real clips | 5 of 19 reps found, after the fix 20 for 19 | `pose/rules.ts`, `pose/engine.ts` |
| Difficult conditions | speed, darkness, hidden legs, second person measured | `experiments/real_clips/stress.py` |

## Tests

Backend 161, frontend 179, end to end 15: all passed. Details: [TESTING_REPORT.md](TESTING_REPORT.md). Numbers: [MODEL_EVALUATION.md](MODEL_EVALUATION.md).

## Pending

| Task | Who |
|---|---|
| Record and label real reps, so the form scores can be validated ([guide](docs/RECORDING_PROTOCOL.md)) | owner |
| Create a Brevo key and enter it in Render, to switch on password reset ([steps](docs/DEPLOYMENT.md)) | owner |

## Known problems

Crunches without putting the head down are not counted; near-darkness breaks counting; the exercise check rejects unusual curls;
one seated press clip is rejected too; the pushdown is off by one in 3 of 6 test clips; the assistant misses many unusual wordings. All are listed with numbers in MODEL_EVALUATION.md.

## Deployment status

Checked on 2027-01-01. **API: live** (b90a173; 1b403c3 changed nothing in the backend), with its own limited database user. **Website: live** (3954f76), updated by Vercel whenever `main` changes.
Browser tests against the live address: landing page to demo, sample clip, offline, phone and desktop layout, accessibility, sign-up, camera
workout, rep chart, upload, history, progress and assistant passed. One failed: a finished routine still said "Not done yet" until the page was
reloaded, because the server was still saving. Fixed, deployed, and the same test passes on the live site now.
