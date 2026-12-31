# Deployment status

Older notes from 2026-12-27; the current state is at the end of `FORMFIT_PROGRESS.md`.

| Part | Where | State |
|---|---|---|
| Code | github.com/anirudhhhhdev/formfit (moved from `anirudhleetcode-max`, which redirects) | `main` = 018deaa (pull request 2 merged on 2026-12-27) |
| Frontend | Vercel project `formfit`, https://formfit-anirudh-ed2c.vercel.app, root `frontend/`, rewrites `/api/*` to Render | page loads, but it is the version of 2026-09-16 (d956ae5); later merges were never deployed |
| API | Render free web service `formfit-api` (`srv-dalfupuk1f9s738440d0`, Docker, root `backend/`, repository `anirudhhhhdev/formfit`, auto-deploy on `main`), https://formfit-api-te4h.onrender.com | **down**: the new version starts, but its health check stays red because Atlas says `bad auth`, so Render can't switch to it |
| Database | MongoDB Atlas M0 | reachable again, but refuses the user or password in `MONGO_URI` |

Render only switches to a new version when `/api/health` answers 200, so the database login must work before a deployment can succeed.

Environment variables on Render (names only): `ENV`, `JWT_SECRET`, `MONGO_URI`, `MONGO_DB`, `CORS_ORIGINS`.
Set by the Dockerfile: `TRUSTED_PROXY_HOPS=1`. Everything else has defaults in `backend/app/config.py`. Vercel needs none.
