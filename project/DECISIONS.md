# Decisions

- **Client IP** comes from the rightmost `X-Forwarded-For` entry (added by Render). Through the Vercel rewrite that is Vercel's
  address, so limits that must not depend on the IP (login delay) are per email.
- **Rate limits live in memory** (bounded TTL caches). One free Render process, so no Redis. Lost on restart.
- **Device first**: a workout is written to IndexedDB, then synced. Every sync step is idempotent on the server.
- **Suspicious sessions are flagged, not rejected**, because tracking glitches happen to honest users.
- **The demo account can't be changed or deleted**, and re-seeds itself when its data is over 12 hours old.
- **No image enhancement in the dark**: measured to make landmarks worse; the app asks for more light instead.
- **Counting by movement size** (B4) finds shallow reps but also lets more wrong movements through (0.30 to 0.81 false reps a
  minute on real clips with the exercise gate on), accepted because missed reps were the bigger problem.
- **Password reset is left out** until there is an email provider.
- **Status files are in `project/`**, not the repository root, to keep the root tidy for visitors.
- **Four floor exercises added on 2026-12-30** because PushUpBench has real clips of them; more reasons in `PROJECT_ARCHITECTURE.md`.
- **No jumping jacks (B12)**: the only real jumping-jack clips found (PushUpBench) are two from one channel, and none of the other
  data has any. That can't show it works for other people, so it was not added.
