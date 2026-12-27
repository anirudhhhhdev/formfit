# Blockers that need the owner

| # | Blocker | Blocks | Smallest step to clear it |
|---|---|---|---|
| 1 | The owner wants to be asked before anything is merged into `main` | everything live | Say "merge it" |
| 2 | Atlas answers again but rejects the login (`bad auth`, seen in the Render logs on 2026-12-27) | the live API | New database user, then new `MONGO_URI` in Render (`docs/DEPLOYMENT.md`, steps for Atlas and "The API says bad auth") |
| 3 | Vercel has not deployed since 2026-09-16, not even the November merge, so its Git connection is most likely broken | the live website | Vercel → formfit → Settings → Git → connect `anirudhhhhdev/formfit` |
| 4 | No labelled recordings of real people | B3: accuracy of form scores | Record using `docs/RECORDING_PROTOCOL.md` |
| 5 | No email provider key | password reset by email (A10) | Optional: a key from an email provider |
