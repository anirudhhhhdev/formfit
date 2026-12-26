# Deployment status

Checked: 2026-11-26

| Part | Where | State |
|---|---|---|
| Code | github.com/anirudhhhhdev/formfit (moved from `anirudhleetcode-max`, which redirects) | `main` = 3c2f1b7; work on `cleanup-2026-12` |
| Frontend | Vercel, https://formfit-anirudh-ed2c.vercel.app, team `team_u0bnf1G6IYPnoAq0vdtusIe7`, root `frontend/`, rewrites `/api/*` to Render | not verified, no access |
| API | Render free web service `formfit-api` (`srv-dalfupuk1f9s738440d0`, Oregon, Docker, root `backend/`), https://formfit-api-te4h.onrender.com | **down**: database host not found; last deploy `update_failed` |
| Database | MongoDB Atlas M0 | cluster missing |

Pushes to `main` deploy both automatically. Health check: `/api/health`.

Environment variables on Render (names only): `ENV`, `JWT_SECRET`, `MONGO_URI`, `MONGO_DB`, `CORS_ORIGINS`.
Set by the Dockerfile: `TRUSTED_PROXY_HOPS=1`. Everything else has defaults in `backend/app/config.py`. Vercel needs none.
