# How FormFit works

A plain-language tour of the whole project, followed by interview questions with short, honest answers.

## The idea in one minute

You put your phone down, pick an exercise and start moving. FormFit finds your joints in the camera picture, measures the angles between
them, counts repetitions and tells you when your form breaks down. The picture never leaves your device. Only numbers such as "rep 4: knee
angle 82°, 1.3 s down, score 80" are sent to the server, which keeps your history.

## What runs where

| In your browser | On the server |
|---|---|
| Camera, body points (MediaPipe) | Accounts and sign-in |
| Angles, rep counter, 30 form rules, spoken cues | Second opinion from the form model |
| Exercise check (small neural network) | Checks whether reported numbers are plausible |
| Temporary copy of the running workout | History, progress charts, personal bests |

**Why the browser does the hard part:** no video upload means better privacy, no waiting, and no expensive server with a graphics card. That is
why the whole thing fits on free plans.

## What happens to one request

```mermaid
sequenceDiagram
  participant B as Browser
  participant V as Vercel
  participant A as FastAPI on Render
  participant M as MongoDB Atlas
  B->>V: PUT/POST/GET /api/...
  V->>A: forwards it (rewrite rule in vercel.json)
  A->>A: checks the sign-in token, rate limit, and the data
  A->>M: reads or writes
  M-->>A: result
  A-->>B: JSON answer, through Vercel
```

The browser only ever talks to one address (Vercel), so it needs no cross-origin permission. The files of the website come from Vercel
directly. Main files: `frontend/vercel.json`, `backend/app/main.py`, `backend/app/routers/`.

**A workout, step by step:** reps are written to the browser's own database (IndexedDB) the moment they happen, then uploaded in small
batches. Each rep has a fixed number, so sending one twice replaces it instead of doubling it. Closing the tab or losing the connection loses
nothing (`lib/workout-store.ts`, `lib/workout-sync.ts`).

## Every vision and machine-learning step

| Step | What it does and why | File (`frontend/src/` unless noted) |
|---|---|---|
| 1. Body points | **MediaPipe PoseLandmarker lite, trained by Google, not by me.** Gives 33 points per picture, each with a visibility value. "Lite" because it runs live on ordinary devices | `lib/pose-runtime.ts` |
| 2. Aspect correction | MediaPipe gives x and y from 0 to 1. On a wide picture one step in x is longer than one in y, so angles would come out wrong without rescaling x | `pose/engine.ts` |
| 3. Landmark guard | Repairs swapped left and right, ignores joints that jump faster than a body can move, bridges gaps up to 0.6 s | `pose/guard.ts` |
| 4. Joint angles | The angle at a joint comes from three points, for example hip, knee and ankle. Angles don't depend on body size or distance from the camera | `pose/angles.ts` |
| 5. One Euro filter | Smooths shaky angles. It smooths a lot when you are still and little when you move fast, so it doesn't lag behind | `pose/angles.ts` |
| 6. Rep counter | A state machine: top → down → bottom → top. Two separate thresholds stop shaking around one line from counting twice. It learns your own range from your last 5 reps, so shallow reps are found too | `pose/fsm.ts` |
| 7. Tracking confidence | Visibility × steadiness, per picture and per rep. Below 0.5 a rep is counted but **not scored**: no answer is better than a made-up one | `pose/confidence.ts` |
| 7b. Plank timer | A plank has no reps, so the time in position is measured instead | `pose/hold.ts` |
| 8. Exercise check | A small temporal convolutional network (TCN), trained by me on synthetic movement, looks at the last 2 seconds. If it is at least 80% sure you are doing something else, the rep is set aside, and "Count anyway" brings it back | `pose/exercise.ts`, trained in `backend/cv/classify.py` |
| 9. Form rules | 30 rules such as "torso leans more than 45° in a squat". Each costs points; the score is 100 minus the penalties | `pose/rules.ts` |
| 10. Form model | One scikit-learn model per exercise gives a second opinion. Trained **only on simulated reps**. It refuses to answer when a rep looks unlike its training data or it is unsure | `backend/app/services/form_model.py`, `backend/ml/` |
| 11. Fatigue | Finds the rep from which you get slower and move less (change-point test). **Experimental**: only tested on simulated sets | `backend/app/services/analytics.py` |

## How it was tested, and what the numbers mean

- **MAE (mean absolute error):** how many reps the count is off per clip, on average. 1.5 means one or two reps wrong.
- **PCK@0.2:** the share of body points that land close enough to where a person marked them; "close enough" is 20% of the length of the torso.
- **ROC-AUC:** pick one clean and one faulty rep at random: how often does the clean one get the higher score? 0.5 is guessing, 1.0 is perfect.
- **ECE (expected calibration error):** when the model says 80%, is it right about 80% of the time? 0.02 means it is off by about 2 points.
- **Precision / recall:** of the reps it counted, how many were real / of the real reps, how many did it count?

Three rules kept the results honest: clips used for tuning (*dev*) are separate from clips used for the final number (*test*); old results are
kept next to new ones, also where something got worse; and synthetic data is always called synthetic. All tables are in
[COMPUTER_VISION.md](COMPUTER_VISION.md); the raw files are in `experiments/results/`.

## Known weaknesses

1. **Form scores are not validated on real people.** There are no labelled real reps yet.
2. The real-video test is small: 24 clips (five show rendered figures), 15 of floor exercises and 34 short ones of lateral raise, pushdown and
   machine press. The pushdown was off by one rep in 3 of 6 test clips.
3. The exercise check rejects real reps of unusual variants, such as 24 kneeling curls. With it switched on, as in the app, the average error on the
   original clips is 3.91 reps instead of 1.55.
4. The counter that finds shallow reps also lets more wrong movements through: 0.81 instead of 0.30 per minute.
5. One camera sees no depth. Front and rear views count worse, and caving knees can't be seen from the side.
6. Alternating curls: only the arm that is easier to see is counted.
7. Rate limits are kept in memory. They reset when the server restarts and would not be shared between two servers.

## Forgotten password

1. You type your email. The server always answers the same, so nobody can find out who has an account.
2. If the account exists, the server makes a long random token, stores only its **hash**, and emails you a link (through Brevo, a mail service).
3. The link works once and for 30 minutes. The token stands behind the `#` of the address, a part browsers never send to a server.
4. Setting the new password signs out every device.

Without a Brevo key on the server the feature is off and the link isn't shown. Code: `backend/app/auth.py`, `backend/app/mailer.py`,
`frontend/src/pages/ForgotPassword.tsx` and `ResetPassword.tsx`.

## Rate limits and the shared address problem

Guessing passwords is slowed down in two ways (`backend/app/ratelimit.py`):

- **Per email and address:** 10 wrong passwords block that pair for 15 minutes.
- **Per email, from any address:** after 10 failures each further one makes everybody wait longer for this email, at most 30 seconds.

**The trade-off:** a hard block per email would let anyone lock you out by typing wrong passwords for your address. A short delay makes guessing
hopeless but only costs the real owner a few seconds.

**The address itself:** a request can claim any address in the `X-Forwarded-For` header, so only the last entry, written by Render's own proxy, is
trusted (`backend/app/clientip.py`). Requests through Vercel show **Vercel's** address there, so visitors can share one. That is why the
important limit works per email, and the per-address limits are generous.

## Interview questions

### The machine-learning part

**1. What part is your own ML, given MediaPipe does the pose estimation?**
Finding the body points is Google's pretrained model, and I didn't change it. Mine is everything after the points: the geometry, filtering,
rep counter and confidence logic; a temporal network that recognises the exercise; the form classifiers; the simulators that
create their training data; and the evaluation on real video.

**2. Why train a classifier when the rules already score 0.97?**
That number is push-ups on simulated data, where the rules are almost as good (ROC-AUC 0.968 against 0.998), and there the model adds little. It
helps more on squats (0.866 against 0.951), because it weighs several borderline values together. But both numbers are synthetic. So the
rules are the main score, the model is only a second opinion, and I built the labelling tool to find out which is better on real people.

**3. Why synthetic training data?**
I found no public dataset with per-rep joint angles and expert fault labels that I could use. A simulator gives exact labels for free. The
price is that it only contains what I thought of, so results on it show whether the method works, not how good it is on people.

**4. Did synthetic data ever mislead you?**
Yes. In my simulator, hands on the hips only happened in lunges. The network learned "hands on hips = lunge" and called every real front-view squat a
lunge. Real clips exposed it. Randomising the arm position fixed it.

**5. Why a TCN and not an LSTM or a transformer?**
A TCN is small (about 31,000 parameters), fast (0.9 ms per 2-second window in the browser) and easy to run without a library. I
compared it with a single-picture model and with window statistics, not with an LSTM or a transformer, so I can't claim it beats those.

**6. Is the temporal model always better?**
No. On synthetic views it hadn't seen it was better (macro F1 0.94 against 0.82), but on the real clips the single-picture model had more windows
right (0.83 against 0.78). I report both.

**7. What does the model do with a rep unlike anything it has seen?**
It gives no score. Every feature is compared with the range seen in training; outside of it the status is "outside training range".

**8. How did you choose thresholds without cheating?**
On validation data or on the *dev* clips. The *test* clips were only used for the final number.

**9. Your improvement made the test set slightly worse. Why keep it?**
Error on the tuning clips fell from 7.33 to 2.17 reps, while on the test clips it went from 0.33 to 0.39. That difference is one push-up clip that is now 3
too high, partly balanced by better squat and lunge counts. Missing 40 of 40 shallow squats was the bigger problem for users. With so few clips, neither number is precise.

**10. What would you do with more time?**
Collect labelled reps from at least eight people per exercise, compare rules and model with people kept apart, then retrain on real data.

### Vision

**11. What is the difference between classification, detection and pose estimation?**
Classification names what is in a picture. Detection draws a box around it. Pose estimation finds the position of each body point.

**12. How does MediaPipe find the pose?**
A detector finds the person once. Then a second network predicts the 33 points inside that region, and the next picture starts from the
previous position, so the detector only runs again when tracking is lost.

**13. Why angles instead of raw coordinates?**
Coordinates change with your height, position and distance. The knee angle in a squat doesn't.

**14. What is the aspect-ratio problem?**
Both coordinates run from 0 to 1, but the picture is wider than tall. Without correction every angle on a wide video is distorted. I found it when a rear view was read
as a side view.

**15. Why the One Euro filter and not a moving average?**
A moving average has one fixed strength: strong smoothing lags at the bottom of a fast rep, weak smoothing leaves jitter at rest. One Euro
adapts to the speed.

**16. How do you deal with hidden joints?**
Short gaps up to 0.6 s are bridged. Longer ones lower the confidence, and then the app says what it can't see and stops judging. MediaPipe's own
visibility value isn't enough: in my test it still reported 0.71 for joints that were covered and wrong.

**17. Why not improve dark pictures?**
I tried brightening and contrast enhancement. The points got *worse*. So the app asks for more light.

**18. Which camera position works best?**
The side. In the synthetic sweep the average error there is about 0.5 reps per set, against 1.9 from the front.

**19. Why does a rep need two thresholds?**
With one line, a shaking value crosses it several times and counts several reps. With a gap between "left the top" and "back at the top" it
has to travel a real distance.

**20. How does it adapt to me?**
It remembers the top position and range of your last 5 reps and uses the median. One odd rep can't throw it off.

### Backend and system

**21. Why FastAPI?**
It checks incoming data against typed models, writes its own API documentation and handles many waiting requests at once. The model is Python too.

**22. Why MongoDB?**
A session is one document with its reps inside, and it is always read as a whole. That fits a document database. For many relations between tables I
would choose PostgreSQL.

**23. How do you avoid duplicate workouts when the connection is bad?**
Every step can be repeated safely. The browser gives each workout an id, a unique index stops a second one, reps are stored under their number, and
finishing twice returns the finished session.

**24. Scores are computed in the browser. Can't users cheat?**
Yes, they can call the API directly. The server recomputes the score from the faults, compares faults with angles and checks that the pace is possible.
Odd sessions are kept but don't count as personal bests. Someone who invents consistent data can still cheat; only the video would show it.

**25. How are passwords stored?**
As bcrypt hashes, which are slow on purpose. bcrypt uses only 72 bytes, so longer passwords are refused instead of silently cut.

**26. How does "sign out everywhere" work with tokens?**
Each user has a version number that is also written into every token. Raising it makes all older tokens invalid.

**27. Why did the health check matter?**
The app used to stop completely when the database was unreachable. Now it starts, reports "degraded", answers 503 for data requests and keeps trying.

**28. What happens when the free server sleeps?**
The first request takes up to about a minute. The site wakes it when it loads, shows a banner and tries reading requests and sign-in again by itself.

**29. How would you scale it?**
The browser does the heavy work, so a server only handles small JSON. First step: move the rate limits to Redis, then run several copies.

**30. What does the service worker do?**
It keeps the app and the 17.5 MB of model files on the device, so the second visit starts fast and works offline. It never touches `/api`, so personal
data isn't cached.

**31. How do you test something that needs a camera?**
Chromium can play a video file as a fake camera. The test registers, starts the camera, counts real squats and checks the saved session.
The counter itself has unit tests with calculated angles.

**32. How do you know a deployment works?**
Automatic checks run on every pull request: linting, tests, build, a security audit of the packages, and the Docker image has to start. After a
deployment I open `/api/health` and go through one workout.

**33. What was the hardest bug?**
A login limit that could be bypassed. The server trusted the first address in a header that the visitor writes. A new fake address per attempt gave
unlimited guesses. I reproduced it in a test first, then switched to the entry added by the trusted proxy.

**34. What are you least happy with?**
That I can't say how good the form scores are on real people. The numbers I have are on simulated data, and the app says so.

**35. What data do you store about me, and can I remove it?**
Name, email, password hash and numbers per rep. No video or pictures. You can download everything or delete your account on the Account page.
