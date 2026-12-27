# Next actions (in order)

1. **A4** landing page at `/` (`frontend/src/pages/Landing.tsx`): pitch, GIF of live counting, one-click demo, sign up,
   4 steps, "video never leaves your device", guest Upload on the sample clip (nothing saved). Move Train to `/train`
   in `App.tsx` and `Shell.tsx`; update `e2e/*.py` (they open `/?delegate=cpu`).
2. **B10** progress bar for the 5.8 MB model and the WASM runtime (`lib/pose-runtime.ts`); check charts load only on
   Progress and session pages.
3. **A17** PWA (manifest, icons, service worker that never caches `/api`), social tags and image, 375 px and accessibility pass.
4. **B3** in-app labelling after a session, `backend/scripts/export_labels.py` with a split by person, `docs/RECORDING_PROTOCOL.md`.
5. **Docs**: update `docs/COMPUTER_VISION.md` with the B4 before/after numbers (runs `20261226-*`), `docs/HOW_IT_WORKS.md`
   (A18, 30+ questions), A15 and A16 steps in `docs/DEPLOYMENT.md`, README rewrite (about 80 lines on top).
6. Screenshots: `UPDATE_SCREENSHOTS=1 bash e2e/run_e2e.sh`, with a realistic demo name.
7. Merge to `main`, deploy, check in production (needs BLOCKERS.md 1 and 2), then the final report from the brief.
