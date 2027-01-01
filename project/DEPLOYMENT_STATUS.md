# Deployment status

Checked: 2027-01-01

| Part | Where | State |
|---|---|---|
| Code | github.com/anirudhhhhdev/formfit | `main` = 1b403c3 |
| Frontend | Vercel project `formfit`, https://formfit-anirudh-ed2c.vercel.app, root `frontend/`, rewrites `/api/*` to Render | **live**; connected to GitHub since 2027-01-01: a merge into `main` updates the website, other branches get a preview |
| API | Render free web service `formfit-api` (`srv-dalfupuk1f9s738440d0`, Docker, root `backend/`, auto-deploy on `main`), https://formfit-api-te4h.onrender.com | **live**, b90a173: Render only deploys when something in `backend/` changes |
| Database | MongoDB Atlas M0, cluster `aiml-production` (shared with other projects), database `formfit` | **connected**; user `formfit-api` can only read and write `formfit` |

Don't reuse the shared admin database user for the API: when its password changes, FormFit goes down (the likely cause of the outage on 2026-12-31).

**End-to-end tests against the live site:** set `E2E_BASE` to its address and run single tests from `e2e/`. Each `register()` makes a real
account (at most 5 an hour are allowed) with an address like `e2e_...@example.com`: delete those accounts afterwards.

Render only switches to a new version when `/api/health` answers 200, so the database login must work before a deployment can succeed.

Environment variables on Render (names only): `ENV`, `JWT_SECRET`, `MONGO_URI`, `MONGO_DB`, `CORS_ORIGINS`.
Set by the Dockerfile: `TRUSTED_PROXY_HOPS=1`. Everything else has defaults in `backend/app/config.py`. Vercel needs none.
