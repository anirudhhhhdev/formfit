# Changelog

## Unreleased (`claude/elegant-planck-9042u3`)
- Glute bridge, crunch, sit-up and plank; lunge rules for balance and front knee
- Every form score is explained; correct / fault / not a full rep / can't judge on the live picture
- Routines with a guided workout; training time, monthly activity, records and suggestions
- Assistant that answers from written texts on the device
- Pose detection in a web worker; Stop camera button
- Password reset by email (off until a Brevo key is set)
- Lateral raise and triceps pushdown, tested on real clips
- Labelled reps are compared fault by fault, also for exercises without a classifier
- Fixed: shoulder presses and curls filmed from the waist up were not counted
- Fixed: rep labels could not be saved from another domain (CORS)
- Fixed: the old live demo account never refreshed and was not protected
- Fixed: Routines, History and Progress show a workout as soon as it is saved

## 2026-12-27 (`main`, 018deaa)
- Security: unspoofable client IP, fair login throttling, bounded limiters, sign-up and write limits, password length rules
- Accounts: change password, sign out everywhere, delete account, export, privacy page
- Demo: always recent, resets itself, protected
- Workouts: saved rep by rep on the device, resumable, work offline; cold starts explained
- Server recomputes scores and flags impossible sessions
- Fatigue detection labelled experimental
- Counting adapts to each user's range and counts shallow reps; automatic sets, pause, keyboard and voice; camera setup check
- Public landing page, guest upload on a sample clip, installable app that works offline
- Users can label their own reps; export and evaluation by person
- Demo works on an empty database; database outages answer 503 with a clear message
- Accessibility rules checked automatically
- Documentation rewritten: short README, HOW_IT_WORKS, DETAILS, RECORDING_PROTOCOL
- Locked dependencies, clean audits, wider CI

## 2026-11-26 (`main`, 3c2f1b7)
- Computer-vision evaluation, landmark guard, exercise recognition and false-rep gate
