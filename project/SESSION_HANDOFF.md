# Session handoff

Updated: 2026-12-30. **The current state is in `FORMFIT_PROGRESS.md`**; the table below is the state before that stage.

| Field | Value |
|---|---|
| Project | FormFit |
| Phase | 7 of 7: release |
| Last completed | A4, A15-A18, B3 (tool and guide), B10, accessibility test, 503 for database outages |
| Current task | waiting for the owner, see BLOCKERS.md |
| Branch | `main` holds everything (018deaa, pull request 2 merged). Small fixes continue on `cleanup-2026-12`; ask before merging |
| Last build | `npm run build` passes; Docker image built and run (117 MB of 512 MB used) |
| Last tests | backend 121, frontend 106, e2e 11: all passing, also on GitHub; ruff, oxlint and npm audit clean |
| Current errors | none in the code; the live API can't sign in to its database, see BLOCKERS.md |

## Set up a fresh container
```bash
cd /home/user/formfit && git checkout claude/elegant-planck-9042u3 && git pull
(cd backend && uv venv --python 3.11 .venv && uv pip sync --python .venv/bin/python requirements-dev.txt)
(cd frontend && npm ci)
# MongoDB: fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.4.tgz, then
mongod --dbpath /opt/mongo/db --bind_ip 127.0.0.1 --port 27017 --fork --logpath /opt/mongo/mongod.log
```
Playwright's own browser can't be downloaded in the cloud sandbox: use `CHROMIUM_PATH=/opt/pw-browsers/chromium`.
MediaPipe for Python needs `apt-get install libegl1 libgles2`.

## Next exact action
See the first open item in NEXT_ACTIONS.md.
