# Recording and labelling real reps

FormFit's form scores have never been checked on real people. This guide produces the data for that check. Two or three
sessions with friends are enough for a first honest answer.

## How much is needed

| | Minimum per exercise | Better |
|---|---|---|
| People | 3 | 8 or more, different heights and builds |
| Clean reps | 20 | 50 or more |
| Faulty reps | 20 | 50 or more, spread over the faults below |

Below the minimum, `experiments/evaluate_labelled.py` refuses to print a result, because it would mean nothing.
People count more than reps: 100 reps of one person teach less than 10 reps of ten people.

## Before you film

- Everyone filmed must agree that the numbers of their reps may be used. Only film adults, and don't film other people in a gym.
- Warm up. Use **no weight or a very light one** for the faulty reps. Never fake a fault under load, and stop at once if anything hurts.
- Leave out faults that feel unsafe to you, above all a rounded or arched back.

## Camera

- Phone on a tripod or shelf at hip height, held sideways, 2 to 3 m away. Whole body in the picture for the whole set.
- Light in front of you, not a window behind you. Clothes that show knees and elbows.
- Film each set twice: from the **side** and at **45°**. For caving knees, also film from the front.

## What to record

One set per row and person: 8 to 10 reps, stand still for 2 seconds before and after.

| Exercise | Clean set | Faulty sets, one fault at a time |
|---|---|---|
| Squat | full depth, chest up | too shallow · chest dropping forward · knees caving in · heels lifting · dropping down fast |
| Push-up | straight body, chest near the floor | hips sagging · hips too high · half depth · not locking out |
| Bicep curl | elbows at your side | elbows drifting forward · swinging the body · not going all the way down · not curling all the way up |
| Shoulder press | arms straight at the top | stopping short of the top · leaning back slightly (no weight) |
| Lunge | back knee close to the floor | too shallow · leaning forward · front knee caving in |
| Glute bridge | straight line from shoulders to knees | hips not high enough |
| Crunch | shoulder blades off the floor, head back down each time | shoulders barely lifted · coming up too far |
| Sit-up | all the way up and down | stopping half way up · not lowering fully |
| Lateral raise (from the front) | elbows at shoulder height | stopping low · far above the shoulders · swinging the body |
| Triceps pushdown | upper arms still, arms straight at the bottom | arms not straight · elbows moving away · swinging the body |

**Short on time?** Start with squat, push-up and curl: three friends, one clean and two faulty sets of 8 to 10 reps each, is about 15 minutes per person.

## Label it in the app

1. Sign in with your own account (the demo account can't be labelled).
2. Open **Upload**, pick the exercise, choose the video, press **Analyse**, then **Save session**. The video stays on your device.
3. On the session page open **Help improve FormFit**. For each rep choose *Clean*, the fault, or *Not sure*.
4. Set where the camera was and **who was filmed**. Give each person their own number and keep it the same every time.
5. Tick the consent box and save. You can remove your answers on the same page later.

Label what you **did**, not what FormFit said. Best is a second person who labels without seeing the scores.

## Turn it into a result

```bash
cd backend && python -m scripts.export_labels      # writes data/labelled_reps/ (not committed)
cd .. && python -m experiments.evaluate_labelled   # rules against model, saved in experiments/results/
```

The export contains no names, emails or account ids. The evaluation always tests on people who were not in the training data.

## How to read the result

`per_fault` is the most useful part: *recall* is how many of the faults you labelled the app found, *precision* is how many of the app's corrections you
agree with.

- **If the rules have the higher ROC-AUC, or the intervals overlap:** keep the rules as the main score and the model marked experimental.
- **If the model is clearly better:** it has earned a bigger place in the app.
- Either way the labels are your own judgement, not a coach's. Say so wherever you show the number.
