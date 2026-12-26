# Blockers that need the owner

| # | Blocker | Blocks | Smallest step to clear it |
|---|---|---|---|
| 1 | The MongoDB Atlas cluster the live API points to no longer exists (DNS name not found, API down since at least 2026-11-24) | live login, history, demo | Create a free M0 cluster in Atlas and put its connection string in Render: service `formfit-api` → Environment → `MONGO_URI` |
| 2 | Claude's Vercel connection has no access to the team that owns the site | checking the frontend deployment | Open the approval link Claude gives in chat (links last 10 minutes) |
| 3 | No labelled recordings of real people | B3 accuracy on real form, parts of B4 | Record using `docs/RECORDING_PROTOCOL.md` |
| 4 | No email provider key | password reset by email (A10) | Optional: a key from an email provider |
