# Technical documentation

What happens between the camera picture and the score, and what each rule assumes about the human body.
New to the project? Start with [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md). API, settings and every pipeline constant are in
[docs/DETAILS.md](docs/DETAILS.md).

## 1. Pose detection

- **Model:** MediaPipe Pose Landmarker *lite*, trained by Google. It returns 33 points (nose to foot index), each with a visibility from 0 to 1.
- **Where:** a web worker. The page sends one picture and waits for the answer; pictures that arrive meanwhile are skipped, so nothing queues up.
  If the worker can't start, only the page can use the graphics chip, or the worker fails three times in a row, the page does the work itself.
- **Slow devices:** below 12 analysed pictures a second the picture is made smaller (480, then 256 pixels wide). Below 8, reps are counted but not scored.
- **Model reuse:** the model is loaded once and kept in the browser's cache.

## 2. From points to angles

1. `guard.ts` repairs swapped left and right sides, ignores points that jump faster than a body can move, and bridges gaps up to 0.6 s.
2. x is multiplied by width/height; otherwise every angle in a wide picture would be wrong.
3. An angle at a joint is `arccos` of the two directions leaving it. Points that are missing or in the same place give no angle and never an error.
4. A One Euro filter smooths the angle: strongly when you are still, weakly when you move.
5. The body side that is easier to see is used, and only changes after 10 pictures.

## 3. Biomechanical assumptions

The camera sees a flat picture. All angles are therefore **angles in the picture**, which match the body only when the movement happens
across the camera's view. That is why most exercises ask for a side view. The limits below are common coaching rules, chosen by hand
and checked on simulated movement. They have **not** been compared with a coach or with real people's faults.

| Exercise | Angle that is followed | Checks (limit) | Assumes |
|---|---|---|---|
| Squat | knee (hip–knee–ankle) | hips at most 15% of the thigh length above the knees; torso lean ≤ 45°; heel lift ≤ 20% of the foot; way down ≥ 0.5 s; standing knee ≥ 160°; knee distance ≥ 0.8 × foot distance | side view; the knee check needs a view from the front. Long thighs need more lean than short ones |
| Push-up | elbow | bottom ≤ 95°; top ≥ 155°; shoulder–hip–ankle line ≥ 160°, sagging or raised | side view, head to feet visible |
| Bicep curl | elbow | top ≤ 70°; bottom ≥ 150°; upper arm ≤ 28° from the body; torso swing ≤ 11° | one arm is followed, the one that is easier to see |
| Shoulder press | elbow | overhead ≥ 158°; lean back ≤ 13° | front view; leaning towards the camera can't be seen |
| Lunge | the knee that bends more | bottom ≤ 108°; torso lean ≤ 22°; front shin ≤ 45° from vertical (side view); knee distance ≥ 0.8 × foot distance (front view); torso wobble ≤ 12° | wobble is the torso's extra back-and-forth, beyond one move down and up |
| Glute bridge | hip (shoulder–hip–knee) | top ≥ 160°; way down ≥ 0.4 s | side view, knees bent |
| Crunch | lift of the head seen from the hip | lift ≥ 14°; upper body ≤ 45° above the floor | judged from your own resting position, because the camera is never level |
| Sit-up | upper body above the floor | top ≥ 65°; bottom ≤ 20°; way down ≥ 0.6 s | side view |
| Plank | shoulder–hip–ankle line | line ≥ 160° for at least 80% of the hold | side view; time only runs in the plank position |

A rule that the camera angle can't measure is skipped, not guessed. Heel lift stands in for the ankle angle, which the lite model measures poorly
because the foot points are small. These rules describe technique. They say nothing about injury risk.

## 4. Counting

`fsm.ts` is a state machine: top → down → bottom → top. Two separate limits per direction stop a shaking value from counting twice.
The top limit follows the median of your last five reps. A movement that turns back too early is a shallow rep (counted, with a fault) or, if
smaller, a partial (not counted, "go lower"). Each rep stores its time down, time up and range. **Consistency** is how much range and tempo
vary within a session (`explain.ts`).

`hold.ts` is the plank's timer: it starts after 1 s in position, survives gaps of 1.5 s and ignores holds under 3 s.

## 5. Which exercise is it?

You choose the exercise. For the five standing exercises a small temporal network looks at the last 2 seconds and sets a rep aside if it is at least
80% sure that you did something else; "Count anyway" brings it back. The four floor exercises use posture rules instead, for example "lying
down with bent knees".

## 6. Score and feedback

`score = 100 − points for each broken rule`. Every rule belongs to a part: range, alignment, control or completion. The app shows, for
each rule, the measured value, the limit and the points, so the score can be checked by hand. The server calculates the score again from
the reported faults and does not trust the number it is sent (`backend/app/services/plausibility.py`).

| On the screen | When |
|---|---|
| Correct | last rep without a fault |
| Name of the fault, or "Check your form" | a rule is broken; the joints turn red |
| Not a full rep | the movement was too small to count |
| Can't judge your form right now | the needed body points are missing or shaky: **no** correction is given, and such a rep gets no score |

Cues are short ("Chest up") because they are spoken while you move; the full sentence with numbers is on the workout's page.

## 7. Suggestions and assistant

- **Suggestions** (`backend/app/services/suggestions.py`): fixed rules over the last two weeks, such as rest after five days in a row, the most common
  fault, or a missing muscle group. Each one names its numbers.
- **Assistant** (`frontend/src/assistant/`): first checks for medical words and answers those with "ask a professional", then questions about your own
  data, then finds the best written answer with BM25, a classic text search. If it is unsure it asks back. Every answer carries a safety line.
  Nothing is sent to a server.

## 8. Security and privacy

- The camera starts only after a tap and the browser's permission. **Stop camera**, ending the workout or leaving the page switches it off at once (tested).
- No picture leaves the device. A browser test records every request of a workout and checks that only small number messages go to our own API.
- Passwords: bcrypt. Tokens are signed and can be revoked. Every query filters by the owner. Sign-in, sign-up and writes are rate limited.
- Secrets exist only as environment variables. Errors shown to users contain no internals.

## 9. Known limits

See [MODEL_EVALUATION.md](MODEL_EVALUATION.md#what-does-not-work-well).
