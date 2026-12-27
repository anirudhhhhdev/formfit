# Session handoff

Updated: 2026-12-27

| Field | Value |
|---|---|
| Project | FormFit |
| Phase | 6 of 7: landing page, PWA, labelling, documentation |
| Last completed | A14 (CI), A13, A12, then B2, B4, B5, B6, B8, B11 |
| Current task | A4: public landing page at `/`, Train moves to `/train` |
| Branch | `cleanup-2026-12` (from `main` 3c2f1b7), pushed after every fix |
| Last build | `npm run build` passes; Docker image built and run (117 MB of 512 MB used) |
| Last tests | backend 110, frontend 105, e2e 5: all passing; ruff, oxlint and npm audit clean |
| Current errors | none in the code; the live API is down, see BLOCKERS.md |

## Set up a fresh container
```bash
cd /home/user/formfit && git checkout cleanup-2026-12 && git pull
(cd backend && uv venv --python 3.11 .venv && uv pip sync --python .venv/bin/python requirements-dev.txt)
(cd frontend && npm ci)
# MongoDB: fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.4.tgz, then
mongod --dbpath /opt/mongo/db --bind_ip 127.0.0.1 --port 27017 --fork --logpath /opt/mongo/mongod.log
```
Playwright's own browser can't be downloaded in the cloud sandbox: use `CHROMIUM_PATH=/opt/pw-browsers/chromium`.
MediaPipe for Python needs `apt-get install libegl1 libgles2`.

## Next exact action
See the first open item in NEXT_ACTIONS.md.
