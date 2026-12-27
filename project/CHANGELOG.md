# Changelog

## Unreleased (`cleanup-2026-12`)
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
