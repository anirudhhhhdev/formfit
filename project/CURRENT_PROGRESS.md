# Current progress

Details of each change are in the commit messages (`git log main..cleanup-2026-12`).

- **Phase 1, security:** done and tested; the rate-limit bypass was reproduced on the old code first.
- **Phase 2, accounts and demo:** done and tested.
- **Phase 3, no lost workouts:** done and tested, including browser tests that reload mid-set and finish offline.
- **Phase 4, workout experience and counting:** done and tested. Original 11 real clips: count error 4.27 to 1.55 reps per clip.
- **Phase 5, builds and CI:** done; backend, frontend and docker jobs pass on GitHub. The e2e job runs on `main` only and passed on 2026-12-27.
- **Phase 6, landing page, offline use, labelling, documentation:** done and tested.
- **Phase 7, release:** merged; going live waits for the owner, see BLOCKERS.md.
