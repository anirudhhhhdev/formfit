"""Personal suggestions from the user's own saved workouts. Plain rules, no model: every suggestion
says which numbers led to it, so it can be checked. General training advice, not medical advice."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta

from ml.features import FAULT_LABEL

GROUPS = {
    "legs": ("squat", "lunge", "bridge"),
    "upper body": ("pushup", "press", "curl", "lateral", "pushdown"),
    "core": ("plank", "crunch", "situp"),
}
GROUP_OF = {ex: g for g, exs in GROUPS.items() for ex in exs}
NAME = {"squat": "squats", "pushup": "push-ups", "curl": "biceps curls", "press": "shoulder presses", "lunge": "lunges",
        "bridge": "glute bridges", "crunch": "crunches", "situp": "sit-ups", "plank": "planks",
        "lateral": "lateral raises", "pushdown": "triceps pushdowns"}
RECENT = timedelta(days=14)
MAX_SUGGESTIONS = 4
MIN_FAULTY_REPS = 5


def _s(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def suggest(sessions: list[dict], now: datetime) -> list[dict]:
    """`sessions`: finished sessions of the last weeks, newest first (exercise, started_at, summary, reps.faults).
    Returns at most MAX_SUGGESTIONS, most important first: {kind, title, why, exercise}."""
    usable = [s for s in sessions if (s.get("plausibility") or {}).get("ok", True)]
    if not usable:
        return [{"kind": "start", "title": "Start with one short workout", "exercise": "squat",
                 "why": "There are no saved workouts from the last weeks. Two sets of 8 squats are enough to begin."}]
    recent = [s for s in usable if now - s["started_at"] <= RECENT]
    out: list[dict] = []

    # 1. rest: trained on each of the last 5 days or more
    days = {(now - s["started_at"]).days for s in recent}
    run = next(i for i in range(len(days) + 1) if i not in days)
    if run >= 5:
        out.append({"kind": "rest", "title": "Take an easier day", "exercise": None,
                    "why": f"You trained on each of the last {run} days. Muscles adapt while you rest."})

    # 2. the fault that shows up most
    faults = Counter((s["exercise"], f) for s in recent for r in s.get("reps", []) for f in r["faults"])
    if faults and faults.most_common(1)[0][1] >= MIN_FAULTY_REPS:
        (ex, code), n = faults.most_common(1)[0]
        scored = sum(1 for s in recent if s["exercise"] == ex for r in s.get("reps", []) if r.get("score") is not None)
        out.append({"kind": "form", "title": f"Work on this in your {NAME[ex]}: {FAULT_LABEL[code].lower()}", "exercise": ex, "fault": code,
                    "why": f"It showed up in {n} of {_s(scored, 'scored rep')} in the last two weeks. Try fewer, slower reps."})

    # 3. ready for more, or better with less: the last three sessions of an exercise
    by_ex: dict[str, list[dict]] = defaultdict(list)
    for s in usable:
        if s["summary"].get("avg_score") is not None:
            by_ex[s["exercise"]].append(s["summary"])
    for ex, last in by_ex.items():
        if len(last) < 3 or not any(s["exercise"] == ex for s in recent):
            continue
        scores = [round(x["avg_score"]) for x in last[:3]]
        shown = ", ".join(map(str, reversed(scores)))
        if min(scores) >= 85:
            if ex == "plank":
                more = f"hold {round(last[0].get('best_hold_s') or 0) + 5} seconds"
            else:
                more = f"{last[0]['best_set_reps'] + 1} to {last[0]['best_set_reps'] + 2} reps per set"
            out.append({"kind": "progress", "title": f"Ready for a little more in {NAME[ex]}: try {more}", "exercise": ex,
                        "why": f"Your last three form scores were {shown}."})
        elif max(scores) < 65:
            out.append({"kind": "ease", "title": f"Make {NAME[ex]} easier for now", "exercise": ex,
                        "why": f"Your last three form scores were {shown}. Do fewer reps and stop the set when form slips."})

    # 4. a part of the body that was left out
    trained = {GROUP_OF[s["exercise"]] for s in recent}
    for group, exs in GROUPS.items():
        if recent and group not in trained:
            out.append({"kind": "balance", "title": f"Add something for your {group}, for example {NAME[exs[0]]}", "exercise": exs[0],
                        "why": f"None of your {_s(len(recent), 'workout')} in the last two weeks trained it."})

    # 5. nothing for a while
    idle = (now - usable[0]["started_at"]).days
    if idle >= 7:
        out.insert(0, {"kind": "return", "title": "Ease back in with a short workout", "exercise": usable[0]["exercise"],
                       "why": f"Your last workout was {idle} days ago. Start with about half of what you did then."})
    return out[:MAX_SUGGESTIONS]
