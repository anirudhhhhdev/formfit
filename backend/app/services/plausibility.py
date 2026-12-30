"""Checks what the browser reports before it counts towards personal bests (B7).

Scores are computed in the browser, and anyone can call the API directly, so the server does not
take them on trust:

* The rule score is recomputed: 100 minus the penalties of the reported faults. The recomputed score
  is what gets stored; a different reported score marks the session.
* Faults must match the measured angles: if the features break a rule, that fault has to be reported.
* Each rep must be physically possible (duration, range of motion), and so must the pace.

Nothing is rejected. Tracking glitches happen to honest users too, so odd reps are marked, and
a session with several of them (or any score mismatch) is kept in the history but left out of
personal bests. This stops made-up records, not a determined cheater who fakes consistent data:
that would need the video, which never leaves the device.
"""
from __future__ import annotations

from ml import rules
from ml.features import FAULT_PENALTY, FEATURES

REP_SECONDS = (0.4, 25.0)      # lowering + lifting time of one rep
ROM_DEGREES = (12.0, 178.0)    # smallest partial rep the counter reports .. a fully folded joint
MAX_REPS_PER_MINUTE = 75       # in any 60 s window; fast push-ups and squats stay well below this
MAX_ODD_SHARE = 0.10           # up to this share of odd reps is treated as tracking noise

EXERCISE_FAULTS = rules.EXERCISE_FAULTS
# smallest range of motion: a crunch lifts the head by only 10-35 degrees, seen from the hip
MIN_ROM = {"crunch": 8.0}


def rule_score(faults: list[str]) -> int:
    return max(0, 100 - sum(FAULT_PENALTY[f] for f in faults))


def _missing_faults(exercise: str, rep: dict) -> set[str]:
    """Faults the measured features prove but the browser did not report."""
    if exercise not in rules.RULES:
        return set()  # held exercises have no rep rules
    feats = rep.get("features") or {}
    if not all(k in feats for k in FEATURES):
        return set()  # older clients send fewer features: nothing to compare
    reported = {"hip_sag" if f == "hip_pike" else f for f in rep["faults"]}
    return set(rules.evaluate(exercise, feats)[1]) - reported


def _odd(exercise: str, rep: dict) -> list[str]:
    out = []
    if not set(rep["faults"]) <= EXERCISE_FAULTS[exercise]:
        out.append("wrong_exercise_fault")
    if exercise in rules.HOLD_FAULTS or rep.get("hold_s"):
        if exercise not in rules.HOLD_FAULTS or not rep.get("hold_s"):
            out.append("hold_does_not_match_exercise")
        return out
    if not REP_SECONDS[0] <= rep["ecc_s"] + rep["con_s"] <= REP_SECONDS[1]:
        out.append("duration")
    if not MIN_ROM.get(exercise, ROM_DEGREES[0]) <= rep["rom"] <= ROM_DEGREES[1]:
        out.append("range_of_motion")
    return out


def _fastest_minute(times: list[float]) -> int:
    times, best, lo = sorted(times), 0, 0
    for hi, t in enumerate(times):
        while t - times[lo] >= 60:
            lo += 1
        best = max(best, hi - lo + 1)
    return best


def verify(exercise: str, reps: list[dict], duration_s: float) -> tuple[list[dict], dict]:
    """Returns the reps with server-side scores and marks, and {"ok", "reasons", "odd_reps"}."""
    out, reasons, odd_reps = [], set(), 0
    for rep in reps:
        rep = dict(rep)
        if rep["scored"]:
            expected = rule_score(rep["faults"])
            if rep["score"] != expected:
                reasons.add("score_mismatch")
            if _missing_faults(exercise, rep):
                reasons.add("faults_do_not_match_angles")
            rep["score"] = expected
        odd = _odd(exercise, rep)
        if odd:
            rep["odd"] = odd
            odd_reps += 1
        out.append(rep)
    if odd_reps > MAX_ODD_SHARE * len(reps):
        reasons.add("odd_reps")
    if _fastest_minute([r["t"] for r in reps]) > MAX_REPS_PER_MINUTE:
        reasons.add("too_many_reps_per_minute")
    if reps and max(r["t"] for r in reps) > duration_s + 5:
        reasons.add("reps_after_the_end")
    if sum(r.get("hold_s") or 0 for r in reps) > duration_s + 5:
        reasons.add("holds_longer_than_the_session")
    return out, {"ok": not reasons, "reasons": sorted(reasons), "odd_reps": odd_reps}
