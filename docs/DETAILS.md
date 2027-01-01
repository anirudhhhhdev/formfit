# FormFit in detail

Reference material behind the [README](../README.md): the full pipeline, features, API, settings and experiments.
For a plain-language explanation start with [HOW_IT_WORKS.md](HOW_IT_WORKS.md).

## AI/ML Pipeline

| # | Stage | Where | What exactly happens |
|---|---|---|---|
| 1 | Frame | `pages/Train.tsx`, `pages/Upload.tsx` | Live mode analyses every animation frame the detector keeps up with. Upload mode seeks the video at **15 analysed frames per second** and uses a fresh landmarker per file, with timestamps equal to video time, so the count does not depend on what ran before. |
| 2 | Pose estimation | `lib/pose-runtime.ts` | **MediaPipe PoseLandmarker, lite model** (`pose_landmarker_lite.task`, 5.8 MB), pretrained by Google and **not trained or fine-tuned here**. VIDEO running mode, `numPoses: 1`, detection and presence confidence 0.5. It returns 33 normalised landmarks, each with a `visibility` score. The GPU delegate is tried first, with CPU as the fallback. The WASM runtime is served locally. |
| 3 | Aspect correction | `pose/engine.ts` | MediaPipe normalises x by width and y by height, so x is multiplied by width/height before any angle is measured. Without this, 16:9 video distorts every angle. |
| 4 | Geometric features | `pose/rules.ts: frameMetrics`, `pose/angles.ts` | Primary joint angle (knee for squat and lunge, elbow for push-up, curl and press). Torso lean from vertical. Shoulder–hip–ankle line and signed hip offset (sag vs pike). Knee/ankle width ratio (valgus). Upper-arm–torso angle (elbow drift). Hip-below-knee depth in thigh lengths. Heel lift. Camera view from shoulder width / torso length (side < 0.35 < oblique < 0.45 < frontal); checks that a view cannot measure are switched off. The more visible body side is used, with 10-frame hysteresis. |
| 5 | Temporal smoothing | `pose/angles.ts: OneEuro` | **One Euro filter** (Casiez et al. 2012) per signal: `minCutoff = 1.2 Hz`, `beta = 0.015`, `dCutoff = 1.0 Hz`. It is an adaptive low-pass filter: smooth when the signal is still, low lag when it moves. |
| 6 | Rep segmentation | `pose/fsm.ts` | State machine `idle → top → down → bottom → top` on the smoothed primary angle, with a hysteresis gap, a minimum rep time and a stall timeout. It **adapts to the person**: the top threshold follows the median of their last 5 reps, and a dip that stops above the full-depth angle counts as a *shallow* rep (marked with a fault) when it is large enough. The press uses `180 − elbow angle` so every exercise starts "high". |
| 7 | Tracking confidence | `pose/confidence.ts` | **Per frame:** `visibility score × jitter score`. The visibility score maps landmark visibility 0.3→0 and 0.8→1, averaging the minimum and the mean over the required joints. The jitter score comes from the second difference of the raw angle (EMA, α = 0.15): noise ≤ 2° → 1, ≥ 10° → 0. **Per rep:** `mean frame confidence × (0.2 + 0.8 × share of frames with a usable pose) × frame-rate factor` (5 fps → 0, 10 fps → 1). |
| 8 | Per-rep features | `pose/engine.ts: aggregateRep` | min/max angle, ROM, eccentric/concentric time, max torso lean, torso sway, min hip line, min valgus ratio, max elbow drift, depth, heel rise. |
| 9 | Rule score | `pose/rules.ts: evaluateRep` | 30 rules (one list of checks per exercise) with fixed penalties: `score = 100 − Σ penalties`. The same rules drive the live cues and the red joints. |
| 3b | Landmark guard | `pose/guard.ts` | Online repair before any geometry: undo left/right identity swaps, reject joints moving faster than 8 torso lengths/s (incorrect pose), hold joints hidden ≤ 0.6 s at their last trusted position with lowered visibility. |
| 10 | Confidence-aware feedback | `pose/engine.ts`, `components/Stage.tsx` | Frame confidence < **0.4**: no live cues, no red joints, and the HUD says "Can't see your *knees* clearly". Rep confidence < **0.5** (or < 8 analysed frames/s): the rep is **counted but not scored** (`score: null`, `scored: false`, `abstain_reason`). |
| 10b | Exercise recognition + false-rep gate | `pose/exercise.ts` | A temporal CNN on the last 2 s of normalised landmarks (15 fps) labels the movement (5 exercises or `other`). When the counter closes a rep and the TCN is ≥ 0.8 sure it was a different movement, the rep is set aside, not counted. A "Count anyway" button restores set-aside reps and turns the gate off for the session. |
| 11 | Model score (server) | `app/services/form_model.py` | One classifier per exercise gives `P(clean)`. If any feature is outside the training range (0.5–99.5% quantiles ± 10%), the status is `out_of_distribution` and no score is given. If `max(P, 1 − P)` is below the confidence that reached 95% accuracy on validation, the status is `uncertain`. Reps the browser did not score get `not_scored`. |
| 12 | Analytics (server) | `app/services/analytics.py` | Fatigue change-point per session. Weekly volume, daily scores, recurring faults and personal bests via `$facet` aggregation. |
| 13 | API → UI | `routers/`, `pages/` | Rule score, model score + status, rep confidence and abstain reason are shown per rep. The About page shows the model card and the measured evaluation numbers. |

### Form-quality classifier (synthetic)

- **Data: synthetic.** No public dataset has per-rep pose features with expert form labels. `ml/simulate.py` generates reps from a
  simplified biomechanical model (anthropometric segment ratios, ankle mobility, a sagittal balance model that forces more
  torso lean with long femurs, view-dependent landmark noise). A rep is labelled clean only if no fault holds on the **true**
  parameters, while the model sees the **noisy measured** ones.
- **Splits:** train (6,000), validation (2,000) and test (2,000) reps per exercise are three **independent simulator
  draws** with different seeds. Each split is hashed into the model card.
- **Models:** majority class, rules (Python mirror of the TS rules), logistic regression, random forest and gradient boosting,
  all on the same split. The model is selected by validation ROC-AUC. The decision threshold (max F1 of the faulty class) and the
  abstention confidence are also picked on validation. The test set is used once. Fitting is unweighted, so `P(clean)` stays
  calibrated (see ECE below).
- **Artifacts:** `ml/artifacts/form_model.joblib` (0.8 MB), `form_model.card.json` (model card), `metrics.json`.

### Fatigue detection (experimental)

Marked **experimental** in the app: it was only tested on simulated sets, where it misses most mild fatigue.

A per-rep fatigue index averages three relative changes against the median of the first 3 reps: slower concentric time,
smaller ROM and a lower score. A single least-squares mean-shift change point is fitted to that index. A set is flagged when the
shift is ≥ 0.12, the Welch t-statistic is ≥ 3.0 and the overall slope is positive (at least 6 reps). Details and
rates: [experiments/reports/fatigue_synthetic.md](../experiments/reports/fatigue_synthetic.md).

### Computer vision: classification, temporal model, robustness

Full write-up with every table: **[docs/COMPUTER_VISION.md](COMPUTER_VISION.md)**. It also covers the BlazePose architecture,
coordinate normalization, and image classification vs object detection vs pose estimation.

- **Synthetic 3-D ground truth** (`backend/cv/skeleton.py`): a kinematic generator renders the 5 exercises and 5 non-exercise
  movements at any camera angle, with a MediaPipe-like error model (noise, self-occlusion, occluders, dropouts, left/right swaps).
  It has exact labels for reps, faults and exercise. **Synthetic, not real people**; every result below says which kind it is.
- **Landmark accuracy against human labels (real):** on 493 single-person COCO images, lite reaches PCK@0.2 **0.76** (0.82 on
  detected people) and OKS 0.79; full 0.80 / 0.81; heavy 0.82 / 0.83.
- **Exercise classification, pose-based vs temporal** (`backend/cv/classify.py`): a per-frame model, window statistics and a
  31k-parameter temporal CNN. On synthetic data from unseen camera views the per-frame model drops to macro F1 **0.82** and the TCN holds
  **0.94**. On **real** clips the per-frame model is better (window accuracy 0.83 vs 0.78). The TCN runs in the browser
  (`pose/exercise.ts`, 0.9 ms per 2-s window).
- **False repetitions (real):** with the wrong exercise selected, the angle-based counter took **9.4 reps/min** from other movements
  on real video. The TCN gate cuts this to **0.15/min**. It also vetoed 26 real reps, 24 of them on a kneeling-curl variant, so vetoed reps
  are kept and a "Count anyway" button restores them.
- **Sim-to-real lesson:** the first TCN learned "hands on hips = lunge" from the generator and called every real front-view squat a lunge.
  Randomising arm posture fixed it (86–100% of real squat windows now correct). Details in the doc, §7.
- **Occlusion and incorrect poses** (`pose/guard.ts`): left/right swap repair, rejection of joints moving faster than a limb can,
  and ≤ 0.6 s gap filling. Reps missed to occlusion drop by 25% (synthetic). On real frames, MediaPipe reports boxed-over
  joints with visibility 0.71 while they are wrong (PCK@0.1 0.15), so visibility alone cannot detect occlusion.
- **Low light** (real frames): lite keeps PCK@0.1 0.83 (vs heavy) at 12% light. Gain and gamma + CLAHE enhancement made it
  *worse*, so the app warns "Room is dark" instead of enhancing.
- **Camera angle:** side views count reps 2–3× more accurately than front and rear (MAE ≈ 1.0 vs 2.4–3.1, synthetic).
- **Latency:** MediaPipe lite 13 ms/frame (CPU), full 18 ms, heavy 57 ms. Everything after the pose model costs < 0.3 ms per frame.

## Features

- **Train (live):** pick an exercise, start the camera, and get your video (mirrored like a selfie) with a skeleton overlay. Joints turn red while a rule is broken.
  The HUD shows set reps, total reps, time, the last rep's score and tempo, and a **tracking-confidence meter**. Cues are
  throttled and can be spoken aloud (Web Speech API). Sets end by themselves after a rest; buttons, keys and optional voice commands also work.
- **Abstention:** "Step back so your whole body is visible" when joints are missing. "Can't see your knees clearly"
  when tracking is weak. "Rep counted, form not scored" when a rep's confidence is too low.
- **Upload:** analyses a recorded clip with the same pipeline (15 analysed fps) and saves it as a session.
  Try `samples/squat_demo.webm`.
- **Never loses a workout:** reps are stored on the device first and uploaded in the background; a reload or a dead connection resumes.
- **History and session detail:** cursor-paginated list with an exercise filter and a fatigue flag. The detail page shows a rep chart
  (rule score, model score, lift time, set boundaries, fatigue marker), average tracking confidence, unscored reps with
  reasons, model status per rep (ok / uncertain / outside training range), and a delete action with a confirmation dialog.
- **Progress:** weekly volume, daily score trend, recurring faults, personal bests and trends. Demo sessions are labelled.
- **About:** pipeline, data sent to the server, model card, baseline table, real-video results and limitations.
- **Demo account:** `demo@formfit.app` / `demo1234`, with about 7 weeks of **simulated demo data** that resets itself, generated by the simulator.
  It is labelled "demo data" in the UI.

## Tech Stack

- Frontend: React 19, Vite, TypeScript, react-router, recharts, lucide-react, plain CSS with self-hosted fonts (Barlow Condensed, IBM Plex Sans)
- Vision: `@mediapipe/tasks-vision` PoseLandmarker (WASM, lite model)
- Backend: FastAPI, Motor (MongoDB), pydantic v2, PyJWT, bcrypt
- ML: scikit-learn 1.8, NumPy, joblib
- Tests: pytest, vitest + @testing-library/react (jsdom), Playwright (Python, headless Chromium)
- Test-only tools: **ffmpeg** (turns the sample clip into a fake webcam for e2e), `mediapipe` + `opencv-python`
  (Python) for the real-clip evaluation

## Project Structure

```
backend/
  app/            main.py · auth.py · config.py · clientip.py · ratelimit.py · security.py
    routers/      sessions.py · stats.py (/api/stats/overview, /api/model)
    services/     form_model.py · analytics.py (fatigue) · sessions.py · plausibility.py · demo.py
  ml/             simulate.py · features.py · rules.py · train.py · evaluate.py · eval_fatigue.py · runinfo.py
  cv/             skeleton.py (3-D synthetic sequences) · dataset.py · normalize.py · classify.py · engine_eval.py · export_tcn.py
    artifacts/    form_model.joblib · form_model.card.json · metrics.json · fatigue_eval.json · real_clips_eval.json
  scripts/        seed.py (demo user) · export_labels.py (labelled reps) · dump_landmarks.py
  tests/          API, ML, robustness (pytest, real MongoDB, throwaway DB)
frontend/
  src/pose/       angles.ts · fsm.ts · rules.ts · confidence.ts · cues.ts · guard.ts · exercise.ts · sets.ts · setup.ts · engine.ts (+ __tests__)
  src/lib/        workout-store.ts + workout-sync.ts (offline-safe saving) · pose-runtime.ts · download.ts · fps.ts · auth.tsx
  src/pages/      Landing · TryIt · Train · Upload · History · SessionDetail · Progress · About · Account · Privacy · Login
  src/components/ Stage (video + HUD) · Feedback (confidence meter, toasts, dialogs, skeletons) · charts · Shell
  scripts/        copy-wasm.mjs · fetch-model.mjs · eval-clips.ts (real-clip replay through src/pose)
  public/         sw.js (service worker) · manifest.webmanifest · models/ (pose model, exercise TCN) · media/
experiments/      run.py · configs/ · real_clips/ (fetch, extract, evaluate) · cv/ (classification, repcount, landmarks, coco_pck) · results/ · reports/
data/real_clips/  manifest.json · README.md (downloaded clips and landmarks are git-ignored)
e2e/              test_e2e.py · test_public.py · test_resume.py · bench_fps.py · run_e2e.sh
samples/          squat_demo.webm (CC BY 3.0) + ATTRIBUTION.md
docs/             HOW_IT_WORKS · DETAILS · COMPUTER_VISION · RECORDING_PROTOCOL · DEPLOYMENT · AUDIT · screenshots/
```

## Environment Variables

`backend/.env` (see `.env.example`):

| Name | Required | Default | Purpose |
|---|---|---|---|
| `ENV` | no | `development` | In `production`, a missing or placeholder `JWT_SECRET` stops startup. In development a random per-process secret is used, with a warning. |
| `JWT_SECRET` | yes (prod) | empty | HMAC key for tokens (at least 32 characters). Generate it with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. |
| `JWT_EXPIRE_MINUTES` | no | `10080` | Token lifetime |
| `MONGO_URI` | no | `mongodb://127.0.0.1:27017` | MongoDB connection |
| `MONGO_DB` | no | `formfit` | Database name |
| `CORS_ORIGINS` | no | `http://localhost:5175,http://127.0.0.1:5175` | Allowed browser origins (comma-separated) |
| `LOG_LEVEL` | no | `INFO` | Logging level (request lines contain method, path, status and time only) |
| `MODEL_PATH` | no | `ml/artifacts/form_model.joblib` | Classifier artifact |
| `MAX_BODY_BYTES` | no | `1000000` | Request body limit (413), also enforced for chunked bodies |
| `LOGIN_MAX_FAILURES` / `LOGIN_WINDOW_SECONDS` | no | `10` / `900` | Failed-login limit per email + IP (429) |
| `STALE_SESSION_HOURS` | no | `6` | Live sessions left open longer than this are marked abandoned |
| `TRUSTED_PROXY_HOPS` | no | `0` (`1` in the Docker image) | Proxies in front of the API whose `X-Forwarded-For` entry is trusted |
| `REGISTER_LIMIT_PER_HOUR` | no | `5` | New accounts per IP and hour |
| `SESSION_WRITES_PER_HOUR` / `SESSION_WRITES_PER_IP_HOUR` | no | `60` / `300` | Started and finished workouts per user / per IP |
| `DEMO_SESSIONS_PER_HOUR` | no | `20` | New sessions on the shared demo account |
| `REP_BATCHES_PER_HOUR` | no | `1500` | Rep uploads per user |
| `BREVO_API_KEY` / `MAIL_FROM` / `APP_URL` | no | empty | Password reset by email. Off, and hidden on the website, until all three are set |
| `RESET_MINUTES` / `RESET_EMAILS_PER_HOUR` / `RESET_REQUESTS_PER_IP_HOUR` | no | `30` / `3` / `20` | Lifetime of a reset link, and limits per email and per IP |

## API Documentation

Interactive docs: `http://localhost:8003/docs`. All endpoints except auth and health need `Authorization: Bearer <token>`.
Every session query filters by `user_id`. Errors are always `{"detail": ...}`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create an account → token |
| POST | `/api/auth/login` | Sign in → token (429 after repeated failures) |
| GET | `/api/auth/me` | Current user |
| GET | `/api/auth/options` | Whether password reset is switched on |
| POST | `/api/auth/forgot-password` | Email a reset link (same answer whether or not the account exists) |
| POST | `/api/auth/reset-password` | New password with the token from the link; signs out every device |
| POST | `/api/auth/change-password` | New password; signs out every other device |
| POST | `/api/auth/logout-all` | Sign out everywhere |
| GET | `/api/auth/export?format=json\|csv` | Download everything stored about you |
| DELETE | `/api/auth/me` | Delete the account and all sessions (needs the password) |
| GET | `/api/health` | `status: ok / degraded`, DB state (503 if unreachable), model loaded, version, error |
| POST | `/api/sessions` | Start a session `{exercise, source, client_id}`; the same `client_id` never creates two |
| POST | `/api/sessions/{id}/reps` | Save reps during the workout; sending one twice overwrites it |
| POST | `/api/sessions/{id}/finish` | `{reps[], duration_s}` → model scores + status, set summary, fatigue, plausibility check; finishing twice returns the same session |
| GET | `/api/sessions?limit=&cursor=&exercise=` | Finished sessions, newest first, cursor pagination (no rep arrays) |
| GET | `/api/sessions/{id}` | Full session with reps |
| PUT | `/api/sessions/{id}/labels` | The user's own verdict per rep, with consent; an empty list removes it |
| DELETE | `/api/sessions/{id}` | Delete a session |
| GET | `/api/stats/overview?weeks=&tz=` | Totals, weekly volume, daily scores, faults, bests, trends |
| GET | `/api/stats/monthly?months=&tz=` | Workouts, active days, reps and minutes per month |
| GET | `/api/stats/suggestions` | Up to four suggestions, each with the numbers behind it |
| GET / POST | `/api/routines` | The user's routines / a new one (at most 20) |
| PUT / DELETE | `/api/routines/{id}` | Change or remove one |
| GET | `/api/model` | Model card, metrics summary (synthetic), thresholds, real-clip evaluation summary |

Newer per-rep fields (all optional on input, so old clients keep working): `score` may be `null`, plus `confidence`,
`scored`, `abstain_reason`, `model_confidence`, `model_status`, `model_ood`.

## Training

```bash
cd backend
python -m ml.train                  # ~35 s on 2 CPUs; writes ml/artifacts/{form_model.joblib, form_model.card.json, metrics.json}
python -m ml.eval_fatigue           # fatigue detector on simulated sets -> ml/artifacts/fatigue_eval.json
```

## Evaluation

- **Classifier (synthetic):** `ml/evaluate.py` computes accuracy, balanced accuracy, per-class precision/recall/F1,
  a confusion matrix, ROC-AUC, PR-AUC (faulty class), Brier score, ECE with a 10-bin reliability table, selective accuracy
  and coverage at the abstention confidence, and recall per fault type. ROC-AUC is the selection metric because the classes are
  imbalanced (27% clean squats) and the threshold is tuned separately. ECE and Brier matter because the UI shows `P(clean)` as a percentage.
- **Real video (rep counting):** `data/real_clips/manifest.json` lists public clips with licence, sha256, view,
  hand-counted reps and the counting method. `experiments/real_clips` downloads them, extracts landmarks with the **same
  `pose_landmarker_lite.task`** (MediaPipe Python, 15 fps like Upload mode), and replays them through
  `frontend/src/pose/engine.ts` via `npx tsx frontend/scripts/eval-clips.ts`. The rep-counting code under test is the app's
  own TypeScript. Metrics: MAE of the per-clip count, exact-match rate, within-±1 rate, and the share of reps whose form was scored.
- **Fatigue (synthetic):** flag rate per injected pattern, with an evaluation seed different from the tuning seed.

## Experiments

```bash
python -m experiments.run --config experiments/configs/form_classifier_synthetic.json [--save-model]
python -m experiments.run --config experiments/configs/form_classifier_small_data.json
python -m experiments.run --config experiments/configs/fatigue_synthetic.json
python -m experiments.run --config experiments/configs/real_clips_repcount.json
python -m experiments.run --config experiments/configs/cv_classification.json   # needs the synthetic datasets, see docs/COMPUTER_VISION.md §11
python -m experiments.run --config experiments/configs/cv_repcount.json
python -m experiments.run --config experiments/configs/cv_landmarks.json
```

Each run writes `experiments/results/<timestamp>-<name>/` with a config snapshot, `env.json` (git commit, Python and
library versions), `metrics.json` and error files. See [experiments/README.md](../experiments/README.md) for the run table.

## Results from September 2026

These are the first measurements, kept for comparison. The rep counter changed in December 2026: the current numbers are in
[COMPUTER_VISION.md §8](COMPUTER_VISION.md) and the README.

### Synthetic (simulator) — `experiments/results/20260916-144949-form_classifier_synthetic`

Test set: 2,000 independently simulated reps per exercise. **Synthetic data only.**

| Exercise | Majority acc. | Rules acc. / ROC-AUC | Log. reg. ROC-AUC | Selected model | Model acc. / F1 faulty / ROC-AUC | ECE / Brier | Confident coverage (acc.) |
|---|---|---|---|---|---|---|---|
| Squat | 0.730 | 0.834 / 0.866 | 0.868 | gradient boosting | 0.900 / 0.929 / 0.951 | 0.028 / 0.077 | 75% (0.957) |
| Push-up | 0.494 | 0.967 / 0.968 | 0.965 | gradient boosting | 0.974 / 0.975 / 0.998 | 0.009 / 0.017 | 100% (0.974) |
| Bicep curl | 0.668 | 0.907 / 0.928 | 0.916 | gradient boosting | 0.932 / 0.948 / 0.978 | 0.017 / 0.049 | 94% (0.957) |
| Shoulder press | 0.566 | 0.914 / 0.901 | 0.945 | gradient boosting | 0.918 / 0.901 / 0.973 | 0.013 / 0.058 | 92% (0.950) |
| Lunge | 0.482 | 0.863 / 0.870 | 0.886 | random forest | 0.893 / 0.892 / 0.951 | 0.017 / 0.081 | 85% (0.937) |

"Confident coverage" is the share of test reps whose confidence reaches the level that gave 95% accuracy on validation.
With only 500 training reps, ROC-AUC drops by 0.001–0.034 (`...-form_classifier_small_data`).

Fatigue detector, **synthetic** 12-rep sets (`experiments/results/20260916-154342-fatigue_synthetic`, 300 sets per pattern × 3 exercises):
false alarms **4.0%**; detection 24% (mild progressive), 56% (strong progressive), 77% (sudden drop). The onset is located within 0.25–0.37 reps on average.

### Real video — `experiments/results/20260916-163224-real_clips_repcount`

**Rep counting only**, on 11 clips / 217 reps: the bundled Wikimedia clip plus 10 PushUpBench clips.
Six clips show filmed people and five show rendered 3D avatars. **This is a very small sample.**

| Subset | Clips | Count MAE (reps/clip) | Exact | Within ±1 | Counted / true |
|---|---|---|---|---|---|
| All | 11 | 4.00 | 64% | 82% | 175 / 217 |
| Filmed people | 6 | 6.83 | 67% | 83% | 66 / 105 |
| Rendered avatars | 5 | 0.60 | 60% | 80% | 109 / 112 |
| Hand-verified ground truth | 5 | 0.20 | 80% | 100% | 65 / 66 |

- 86% of counted real reps were confident enough to be form-scored.
- On real reps, the synthetic-trained model returned 83 `ok`, 57 `uncertain`, 24 `not_scored` and 11 `out_of_distribution`.
  Whether those scores are *right* is **not measured yet** (there are no fault labels).
- Browser (WASM) vs Python landmarks on the sample clip: mean difference 0.004 frame units, same 4-rep count
  (`20260916-162813-browser_parity`).
- **Re-run on 2026-11-26** (`20261126-165409-real_clips_repcount`, landmarks re-extracted with MediaPipe Python 1.2.3):
  MAE 4.27, exact 45%, within ±1 73% (172 / 217). The engine is unchanged; the newer MediaPipe build moved two clips by one rep each.
  With the landmark guard the counts are identical. With the default exercise gate see [docs/COMPUTER_VISION.md](COMPUTER_VISION.md) §8.
- Real-video form accuracy: **Dataset required before evaluation.** Real-set fatigue: **Dataset required before evaluation.**

The real results are much less clean than the synthetic ones: a shallow drop-squat clip got 0 of 40 reps counted.
The per-clip table is in [experiments/reports/real_clips_repcount.md](../experiments/reports/real_clips_repcount.md).

## Error Analysis

From `experiments/results/20260916-144949-form_classifier_synthetic/errors.csv` (15 most confident errors per side and per exercise):

- **Missed faults are mostly faults the camera view hides.** All 9 missed squat knee-valgus reps (and 12 of 14 lunge ones)
  have `valgus_min = 1.0`, the neutral value used for side-on video, where valgus cannot be measured. No model can fix
  that. The fix is setup guidance (film from the front to check knees).
- **Press back arch** accounts for 13 of 15 press misses (fault recall 0.78): a small lean angle on a standing lifter is
  close to measurement noise.
- **False alarms are borderline clean reps**, e.g. a 0.47 s descent against a 0.5 s rule, or 47° measured lean for a true lean
  under 45°. Labels come from true parameters and features from noisy ones, so part of this error is irreducible.
- **Real clips** (`experiments/results/20260916-163224-real_clips_repcount/errors.json`): a shallow "drop squat" never goes below
  the 115° knee threshold, so 0 of 40 reps were counted (28 of 40 since December 2026). The first rep of both lunge clips was missed (now one of them). Arm movement before a curl set was
  counted (+1, but those reps were not scored). The far ankle is hidden on side-on alternating lunges, so 25–32% of those reps were
  not scored. All kneeling box push-ups were outside the model's synthetic training range.

Full write-up: [experiments/reports/form_classifier_synthetic.md](../experiments/reports/form_classifier_synthetic.md).

## Design decisions

**Why this pose model.** MediaPipe PoseLandmarker runs in the browser in real time on a laptop CPU, gives 33 body
landmarks with a per-landmark visibility score, and is maintained by Google. The lite variant was chosen for speed. The
full and heavy variants are more accurate but slower. No pose model is trained here. Running in the browser means no
video upload, no GPU server and no per-frame network round-trip.

**Why this preprocessing.** Angles are only meaningful in pixel space, which is why the aspect correction exists. That bug was found on the real
clip, where a rear view was read as side-on and produced false heel-lift faults. The One Euro filter was chosen over a
moving average because a fixed low-pass either lags at the bottom of a fast rep or jitters at rest. The view classifier
exists because some faults are only visible from some angles.

**Why a state machine.** It works online (no look-ahead). Hysteresis prevents double counts from threshold chatter, and the states give natural hooks
for tempo, partial reps and stalls. Peak detection on a buffered signal would need a delay and a prominence threshold
per exercise anyway.

**Baselines.** Rules are the first baseline and remain the live feedback. On the simulator the learned model beats them on
ROC-AUC for every exercise, but on push-ups the rules are nearly as accurate. Logistic regression shows how much the
non-linear interactions are worth, and the majority class shows what "accuracy" means under imbalance.

**Features.** The model receives the same 7–10 per-rep numbers the rules use, restricted per exercise. Pixels and raw
landmarks are not used, so the model stays small, explainable (feature importances are in `metrics.json`) and
independent of the camera resolution.

**Inference.** The joblib bundle is loaded once in the FastAPI lifespan, and scoring runs in a thread pool when a session is
finished (one batched `predict_proba` per session). Pose inference is entirely client-side.

**Confidence.** There are two separate questions. *Can we trust the measurement?* That is tracking confidence from visibility,
jitter, dropouts and frame rate, computed in the browser, and it gates rule scoring and cues. *Can we trust the classifier?*
That is the out-of-distribution check against the training range plus a validation-chosen confidence level. The UI shows
both, and "not scored" is a normal outcome.

**Failure modes.** Loose clothing and occlusion lower visibility. Side-on video hides valgus, and a frontal view hides lean
and depth. Low frame rates (slow devices) break tempo, which is why the frame-rate factor exists. A second person in the frame
can take over tracking (`numPoses: 1`). Alternating curls count the more visible arm. The classifier has only seen
simulated people.

**Metrics that matter.** For counting: absolute count error per set. For form: recall of real faults at a false-alarm
rate users tolerate, and calibration, because the UI shows a percentage. For the product: the share of reps that get a
trustworthy score at all (coverage).

**Data required.** Labelled real reps with coach fault labels, across views, body types and lighting. The app stores
the per-rep feature vectors, and users can label their own reps after a session (see RECORDING_PROTOCOL.md). Rep-count ground truth needs only
counted clips, and the manifest format supports adding them.

**Scaling.** The server receives about 20 numbers per rep. Stats use one `$facet` aggregation on an index, lists use
cursor pagination, and the heavy work runs on the client. Horizontal scaling is stateless apart from the in-memory login
rate limiter, which would move to Redis.

**What a larger product would need.** A real labelled dataset and recalibration on it, rate limits shared between several
servers (Redis), and monitoring of the share of `out_of_distribution` / `not_scored` reps as a drift signal.

