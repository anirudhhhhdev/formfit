# Blockers that need the owner

| # | Blocker | Blocks | Smallest step to clear it |
|---|---|---|---|
| 1 | No labelled recordings of real people | B3: accuracy of form scores | Record using `docs/RECORDING_PROTOCOL.md` |
| 2 | No email provider key | password reset by email (A10) | Optional: a key from an email provider |

Cleared on 2027-01-01: the API could not sign in to Atlas. It now has its own database user, `formfit-api`, with `readWrite` on `formfit` only.
Also on 2027-01-01: the Vercel project was connected to `anirudhhhhdev/formfit`.
