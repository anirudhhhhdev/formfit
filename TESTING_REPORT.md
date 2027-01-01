# Testing report

Run on 2027-01-01 on branch `claude/elegant-planck-9042u3`. Only things that were run are listed as passed.

| Suite | What it checks | Result |
|---|---|---|
| Backend, pytest with a real MongoDB | API, accounts, workouts, routines, statistics, suggestions, models | 161 passed |
| Frontend, Vitest | engine, rules, counter, timer, pages, assistant, worker fallbacks | 179 passed |
| End to end, Playwright (real Chromium, fake camera playing a real squat clip) | whole journeys | 15 passed |
| Linters: ruff, oxlint, TypeScript | code quality | clean |

## Required scenarios

"Real" = real video, "changed" = real video made harder by computer, "simulated" = computer-made body points.

| Area | Scenario | How | Result |
|---|---|---|---|
| Pose | side and front view | real clips | works; front and rear views count worse |
| | partial body, missing points | changed: lower 45% hidden | 0 reps counted, 0 judged, as intended |
| | low light | changed: 25% and 8% light | 32 of 33, then **13 of 33**: near-darkness fails, the app warns |
| | several people | changed: mirrored second person beside the first | 33 of 33. People walking in front were **not** tested |
| Recognition | correct exercise | real and synthetic | see MODEL_EVALUATION.md |
| | similar or unknown movement | real clips with the wrong exercise selected | few false reps, see MODEL_EVALUATION.md |
| Counting | complete and partial reps | real and simulated | partial reps are reported, not counted |
| | incomplete movement | simulated | "Not a full rep" |
| | slow, 1.5 times, twice as fast | changed | 35, 30 and 29 of 33 |
| Form | correct and faulty movement | simulated; every rule has a test on both sides of its limit | passed |
| | against a coach's opinion on real people | - | **not tested, no recordings exist** |
| | tracking lost, unclear picture | simulated and changed | no corrections, no score |
| App | camera refused, no camera | end to end | clear message, can be tried again |
| | start, stop, leaving the page | end to end | the camera is off at once |
| | choosing exercises, following a routine | end to end | passed |
| | saving, reload in the middle, offline finish | end to end | nothing is lost |
| | dashboard and history | end to end and backend | passed |
| | forgotten password | backend, frontend and by hand in a browser with a made-up server answer | passed; sending through Brevo itself is **not tested** until there is a key |
| | phone width (375 px) on every page | end to end | no sideways scrolling |
| | video stays on the device | end to end: every request of a workout is recorded | only small number messages to our own API |
| | accessibility rules (axe-core) and keyboard | end to end | passed |

## Bugs found and fixed in this stage

| Bug | Found by |
|---|---|
| Shoulder presses and curls filmed from the waist up were not counted at all | first real press clips (2027-01-01) |
| A low lateral raise was always called rushed too: its lowering time is only measured for part of the way | unit test, before release |
| Browsers on another domain could not save rep labels (`PUT` missing in the CORS list) | reading the code, then a test |
| A floor exercise counted other movements as reps (up to 2.2 a minute) | real clips |
| The assistant took "number" for numbness and "collapse forward" for an emergency | unseen question set |
| The page redrew only 24–26 times a second while the model was working | measurement |
| The sign-up page still said "5 exercises, 17 form checks" | end-to-end failure output |
| The live demo account, older than the demo mark, never refreshed and could be deleted by visitors | checking the live API |
| A finished routine still said "Not done yet" when the server was slow | the end-to-end tests on the live site |

## On the live site (2027-01-01, commit b90a173)

9 end-to-end tests were run against https://formfit-anirudh-ed2c.vercel.app: 8 passed, 1 failed (the routine bug above). After the fix was deployed (1b403c3) that
test passed too.
The full journey failed on its first try, because three test runs signed up at the same moment and the free server needed more than the 5 seconds
the test allows; run alone it passed. Signing up took 1.8 s alone and up to 3.7 s at the same time as others (Render log).
The tests made 5 accounts, which were deleted afterwards.

Repeated after pull request 20 (f186adb): all 15 end-to-end tests passed against the live site. The 8 accounts they made were deleted.

## Not tested

- Real phones, and browsers other than Chromium.
- Form scores on real people.

## Run it yourself

```bash
cd backend && python -m pytest -q -n auto
cd frontend && npx tsc -b --noEmit && npx vitest run && npx oxlint && npm run build
bash e2e/run_e2e.sh
python -m experiments.run --config experiments/configs/stress.json
```
