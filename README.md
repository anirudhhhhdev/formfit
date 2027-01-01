# FormFit

[![CI](https://github.com/anirudhhhhdev/formfit/actions/workflows/ci.yml/badge.svg)](https://github.com/anirudhhhhdev/formfit/actions/workflows/ci.yml)

**Counts your reps and checks your form through the camera. The video never leaves your device.**

![FormFit counting barbell squats with a skeleton drawn over the lifter](frontend/public/media/demo.gif)

**Live site:** https://formfit-anirudh-ed2c.vercel.app. Press **Try the demo** (no typing, simulated data) or analyse the sample
clip without an account. The server sleeps when unused, so the first request can take about a minute.

> Not medical advice. FormFit cannot assess injury risk or replace a coach.

## How it works

- **Find the body:** Google's pretrained MediaPipe model finds 33 body points in every picture, in your browser.
- **Measure:** my code turns the points into joint angles, repairs tracking mistakes and rates how far each picture can be trusted.
- **Count:** a state machine that adapts to your range of motion counts reps. A small neural network I trained checks that the
  movement is the exercise you picked.
- **Judge:** 37 rules find faults such as a shallow squat, and every score shows the measured value and the limit. When tracking is poor, the rep
  counts but gets **no score**.
- **Save:** only numbers per rep go to a FastAPI server and MongoDB, which show your history and progress.
- **Plan:** routines with sets, targets, rest and weekdays; suggestions from your own numbers; an assistant that answers from written texts,
  free and on your device.

**Eleven exercises:** squat, push-up, bicep curl, shoulder press, lunge, glute bridge, crunch, sit-up, plank (timed), lateral raise and triceps pushdown.

Full explanation with interview questions: **[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md)**

## How well it works

Rep counting on **real video** (24 public clips, 231 reps, five of them rendered avatars). This is a small sample.

| What was measured | Before | Now | Source |
|---|---|---|---|
| Counter alone, original 11 clips: average error per clip | 4.27 reps | **1.55 reps** | [before][a], [after][b] |
| Same clips **as the app ships**, with the wrong-exercise check | 6.45 reps | **3.91 reps** | [before][c], [after][d] |
| As the app ships, 18 test clips not used to tune the counter | 0.50 reps | 0.50 reps (0.56 in between) | [before][c], [after][l] |
| Floor exercises (bridge, crunch, sit-up), 8 test clips, 125 reps | not supported | 2.0 reps; 6 of 8 clips within 1 | [run][i] |
| Lateral raise, 4 test clips, 10 reps, 2 people | not supported | 10 counted, all clips exact | [run][m] |
| Triceps pushdown, 6 test clips, 9 reps, 6 people | not supported | 8 counted; 3 of 6 clips exact, the others off by one | [run][m] |
| Shoulder press, 5 machine clips, 19 reps, counter alone | 5 counted | 20 counted, 4 of 5 clips exact | [before][n], [after][m] |
| Wrong exercise selected: false reps per minute | 0.30 | 0.81 (worse) | [before][c], [after][l] |

Most of the error that is left comes from two clips: 24 kneeling curls the check doesn't recognise (one tap on "Count anyway"
restores them) and very shallow drop squats (28 of 40 found by the counter, before: 0).
The press clips showed why reps were missed (filmed from the waist up), so they were used for the fix and are no longer unseen.

| Other results | Value | Data |
|---|---|---|
| Body points close to the human label (PCK@0.2, MediaPipe lite) | 0.76 | real: [493 COCO photos][e] |
| Page redraws per second while the model works | 24–26 → 60 | headless Chromium: [run][j] |
| Assistant: unseen questions answered correctly | 23 of 63 | [run][k], questions by the same author |
| Rep counting, average error per set | 1.74 → 1.08 reps | **synthetic**: [before][f], [after][g] |
| Clean or faulty rep, ROC-AUC, trained model against rules | 0.95–1.00 against 0.87–0.97 | **synthetic**: [run][h] |

**Form scores have not been validated on real people.** The form model was trained only on simulated reps, so the app shows the rules as
the main score. You can label your own reps in the app to help change that ([recording guide](docs/RECORDING_PROTOCOL.md)).

[a]: experiments/results/20261226-204806-real_clips_repcount/metrics.json
[b]: experiments/results/20261226-205341-real_clips_repcount/metrics.json
[c]: experiments/results/20261226-205405-cv_real_clips_counting_before_b4/metrics.json
[d]: experiments/results/20261226-205341-cv_real_clips_counting/metrics.json
[e]: experiments/results/20261126-coco_pck
[f]: experiments/results/20261126-171003-cv_repcount/metrics.json
[g]: experiments/results/20261226-205207-cv_repcount/metrics.json
[i]: experiments/results/20261230-140231-floor_exercises/metrics.json
[j]: experiments/results/20261230-142424-browser_worker/metrics.json
[k]: experiments/results/20261230-141734-assistant/metrics.json
[l]: experiments/results/20270101-110355-cv_real_clips_counting/metrics.json
[m]: experiments/results/20270101-110355-gym_exercises/metrics.json
[n]: experiments/results/20270101-110011-gym_exercises/metrics.json
[h]: experiments/results/20260916-144949-form_classifier_synthetic/metrics.json

## Limitations

- One camera sees no depth: film from the side or at 45°. Front and rear views count worse.
- One person in the picture. With alternating curls only the arm that is easier to see is counted.
- The wrong-exercise check also rejects real reps of unusual variants: all 3 reps of one seated press clip. Lateral raise, pushdown and the floor
  exercises have no such check, so other movements can be counted while they are selected.
- Crunches without putting the head down are not counted.
- Near-darkness breaks the counting; moderate darkness hardly matters ([difficult conditions](MODEL_EVALUATION.md#difficult-conditions)).
- The assistant misses many unusual wordings, so it offers topics to tap and shows a safety line under every answer.
- Fatigue detection is experimental and only tested on simulated sets.
- Slow devices: below 8 analysed pictures a second, reps are counted but not scored.

## Built with

React 19, TypeScript, Vite, MediaPipe (WASM) · FastAPI, MongoDB, scikit-learn, NumPy, JAX (training only) ·
pytest, Vitest, Playwright, GitHub Actions, Docker · hosted on Vercel, Render and MongoDB Atlas (free plans)

## Run it on your computer

You need Python 3.11 or newer, Node 20 or newer, and MongoDB Community running on the default port. Windows PowerShell:

```powershell
git clone https://github.com/anirudhhhhdev/formfit.git
cd formfit\backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env
python -m scripts.seed
uvicorn app.main:app --reload --port 8003
```

In a second window:

```powershell
cd formfit\frontend
npm install
npm run dev
```

Open http://localhost:5175. On macOS or Linux use `source .venv/bin/activate` and `cp` instead of `copy`.

## Tests

```bash
cd backend && python -m pytest -q -n auto        # needs MongoDB
cd frontend && npm run lint && npm test && npm run build
bash e2e/run_e2e.sh                              # real browser with a fake camera (needs ffmpeg)
```

## Screenshots

| Session, rep by rep | Progress (demo account, simulated data) |
|---|---|
| ![session](docs/screenshots/02-session-detail.png) | ![progress](docs/screenshots/03-progress.png) |

## More documentation

| | |
|---|---|
| [FORMFIT_PROGRESS](FORMFIT_PROGRESS.md) | What is done, what is left |
| [PROJECT_ARCHITECTURE](PROJECT_ARCHITECTURE.md) | How the parts fit together |
| [TECHNICAL_DOCUMENTATION](TECHNICAL_DOCUMENTATION.md) | From the picture to the score, with the assumptions behind each rule |
| [MODEL_EVALUATION](MODEL_EVALUATION.md) | All results, and what does not work well |
| [TESTING_REPORT](TESTING_REPORT.md) | What was tested and what was not |
| [HOW_IT_WORKS](docs/HOW_IT_WORKS.md) | Plain-language tour of the whole system, with interview questions |
| [DETAILS](docs/DETAILS.md) | Every pipeline stage, API, settings, experiments, design decisions |
| [COMPUTER_VISION](docs/COMPUTER_VISION.md) | Methods, every measurement, failure analysis |
| [RECORDING_PROTOCOL](docs/RECORDING_PROTOCOL.md) | How to record and label real reps |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Setting up Atlas, Render and Vercel, and the security choices |

## License

MIT, see [LICENSE](LICENSE). The sample video and any downloaded evaluation clips keep their own licences (CC BY / CC BY-SA),
listed in `samples/ATTRIBUTION.md` and `data/real_clips/manifest.json`.
