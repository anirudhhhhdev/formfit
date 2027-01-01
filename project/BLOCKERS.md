# Blockers that need the owner

| # | Blocker | Blocks | Smallest step to clear it |
|---|---|---|---|
| 1 | The Vercel project isn't connected to GitHub, so a merge doesn't update the website; until then it has to be deployed by hand | automatic website updates | Vercel → formfit → Settings → Git → connect `anirudhhhhdev/formfit` |
| 2 | No labelled recordings of real people | B3: accuracy of form scores | Record using `docs/RECORDING_PROTOCOL.md` |
| 3 | No email provider key | password reset by email (A10) | Optional: a key from an email provider |

Cleared on 2027-01-01: the API could not sign in to Atlas. It now has its own database user, `formfit-api`, with `readWrite` on `formfit` only.
