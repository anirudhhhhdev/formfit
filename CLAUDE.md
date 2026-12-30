# FormFit: notes for Claude sessions

FormFit counts reps and checks exercise form in the browser (React + MediaPipe), with a FastAPI + MongoDB API.

**Start every session here:** read `FORMFIT_PROGRESS.md`, then `project/SESSION_HANDOFF.md` and `project/NEXT_ACTIONS.md`, compare them with
`git status`, `git log` and the live deployments, then carry on with the next unfinished task. Other state files in
`project/`: status, plan, progress, tasks, decisions, deployment, testing, blockers, changelog.

## Commands
- Backend tests: `cd backend && python -m pytest -q -n auto` (needs MongoDB on 127.0.0.1:27017)
- Frontend: `cd frontend && npx tsc -b --noEmit && npx vitest run && npx oxlint && npm run build`
- End to end: `MONGO_DB=formfit_e2e bash e2e/run_e2e.sh` (set `CHROMIUM_PATH` to use an installed Chromium;
  `UPDATE_SCREENSHOTS=1` rewrites `docs/screenshots/`)

## Rules from the owner
- Never invent or estimate a metric. README numbers come from saved runs in `experiments/results/`; show before and after;
  label synthetic data as synthetic.
- Pose estimation stays in the browser. Video never leaves the device.
- One commit per fix, tests for every bug fixed, never rewrite pushed history.
- Free tiers only: Render 512 MB RAM, Atlas M0 512 MB. No keep-alive pinger. Ask before anything that costs money,
  deletes production data or changes DNS.
- No secrets in code, commits, logs or these files (variable names only).
- The owner is new to coding and is interviewed on this project: keep code readable and explain changes simply.
