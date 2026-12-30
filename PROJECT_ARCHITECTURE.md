# Project architecture

How the parts of FormFit fit together. Details of each step are in [TECHNICAL_DOCUMENTATION.md](TECHNICAL_DOCUMENTATION.md).

```mermaid
flowchart LR
  subgraph Browser["Browser (React). The video never leaves this box"]
    Cam[Camera or video file] --> W[Web worker: MediaPipe finds 33 body points]
    W --> E[Engine: angles, rep counter or timer, form rules]
    N[Small network: is it the chosen exercise?] --> E
    E --> UI[Skeleton, counters, spoken cues]
    E --> IDB[(IndexedDB: running workout)]
    Ask[Assistant: checked texts + own numbers]
  end
  IDB -- "numbers per rep" --> V[Vercel: website, forwards /api]
  V --> API[FastAPI on Render]
  API --> DB[(MongoDB Atlas)]
  API --> M[scikit-learn form model]
```

## Parts

| Part | Files | Job |
|---|---|---|
| Pages | `frontend/src/pages/` | Train, Routines, Upload, History, Progress, Ask, About, Account |
| Pose detection | `frontend/src/lib/live-detector.ts`, `pose-worker.ts`, `pose-runtime.ts` | runs Google's MediaPipe model, in a worker if possible |
| Engine | `frontend/src/pose/` | everything between body points and "rep 4, score 80"; no React in it, so it can be tested alone |
| Saving | `frontend/src/lib/workout-store.ts`, `workout-sync.ts` | writes each rep to the device first, uploads it later |
| Routines | `frontend/src/lib/plan.ts`, `backend/app/routers/routines.py` | planned exercises, sets, targets, rest, weekdays |
| Assistant | `frontend/src/assistant/` | finds the right written answer, on the device |
| API | `backend/app/` | accounts, workouts, statistics, suggestions, plausibility check |
| Machine learning | `backend/ml/` (form model), `backend/cv/` (exercise network) | training code; only the finished models are used live |
| Experiments | `experiments/` | every measured number, with its settings and raw result |

## Database (MongoDB)

| Collection | One document is | Notes |
|---|---|---|
| `users` | an account: name, email, bcrypt password hash, token version | the token version makes "sign out everywhere" work |
| `sessions` | one exercise of one workout, with its reps, scores, sets and the routine target if there was one | always read with the owner's `user_id` |
| `routines` | a plan: name, weekdays, list of exercises | at most 20 per user |

Deleting an account deletes all three. Old workouts keep their own copy of the plan, so changing a routine never changes history.

## Decisions of this stage

| Decision | Why | Price |
|---|---|---|
| Pose detection moved to a web worker | the page redrew only 24–26 times a second while the model was working | one more file, and a fallback for browsers that can't do it |
| Form rules became one list per exercise (`checks`) | the score, the hints and the explanation can no longer disagree | none |
| A plank is timed, not counted | it has no repetitions | separate code path (`hold.ts`) |
| Only exercises with real test videos were added | "supported" has to mean tested | no calf raises, no triceps extensions |
| The exercise check is switched off for floor exercises | it was never trained on them and would reject every rep | choosing the wrong floor exercise is only caught by posture rules |
| The assistant searches written answers | a language model costs money or a large download, and can invent health advice | it misses many unusual wordings |

Earlier decisions: [project/DECISIONS.md](project/DECISIONS.md). Setting up the hosting: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
