# Session handoff

Updated: 2026-12-26

| Field | Value |
|---|---|
| Project | FormFit |
| Phase | 4 of 6: workout UX and rep counting (B2, B4, B5, B6, B8, B11) |
| Last completed | B9 (fatigue labelled experimental), B7, B1, A3 |
| Current task | B4: dev/test split of the real clips, calibration, shallow reps, missed first rep |
| Branch | `cleanup-2026-12` (from `main` 3c2f1b7), pushed after every fix |
| Last build | `npm run build` passes (run by e2e) |
| Last tests | backend 110, frontend 83, e2e 4: all passing |
| Current errors | none in the code; the live API is down, see BLOCKERS.md |

## Set up a fresh container
```bash
cd /home/user/formfit && git checkout cleanup-2026-12 && git pull
(cd backend && pip install -r requirements-dev.txt)
(cd frontend && npm ci)
# MongoDB: fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.4.tgz, then
mongod --dbpath /opt/mongo/db --bind_ip 127.0.0.1 --port 27017 --fork --logpath /opt/mongo/mongod.log
```
Playwright's own browser can't be downloaded in the cloud sandbox: use `CHROMIUM_PATH=/opt/pw-browsers/chromium`.
MediaPipe for Python needs `apt-get install libegl1 libgles2`.

## Next exact action
See the first open item in NEXT_ACTIONS.md.
