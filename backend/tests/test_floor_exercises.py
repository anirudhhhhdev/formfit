"""Exercises without a classifier (rules only): floor exercises, lateral raise, pushdown. And the plank (timed, not counted)."""
import pytest


def _finish(client, headers, exercise, reps, duration=120):
    s = client.post("/api/sessions", json={"exercise": exercise}, headers=headers).json()
    r = client.post(f"/api/sessions/{s['id']}/finish", json={"reps": reps, "duration_s": duration}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def _rep(t, rom, score=100, faults=()):
    return {"set": 1, "score": score, "faults": list(faults), "ecc_s": 1, "con_s": 1, "rom": rom, "t": t, "confidence": 0.9}


def _hold(t, hold_s, good_s, score=100, faults=(), set_no=1):
    return {"set": set_no, "score": score, "faults": list(faults), "ecc_s": 0, "con_s": 0, "rom": 0, "t": t,
            "confidence": 0.9, "hold_s": hold_s, "good_s": good_s}


@pytest.mark.parametrize("exercise,rom", [("bridge", 60), ("crunch", 11), ("situp", 80)])
def test_floor_reps_are_saved_without_a_model_score(client, auth_headers, exercise, rom):
    d = _finish(client, auth_headers, exercise, [_rep(3 * i + 3, rom) for i in range(5)])
    assert d["summary"]["total_reps"] == 5 and d["plausibility"]["ok"], d["plausibility"]
    assert d["summary"]["avg_model_score"] is None
    assert {r["model_status"] for r in d["reps"]} == {"unavailable"}


def test_plank_stores_seconds_instead_of_reps(client, auth_headers):
    d = _finish(client, auth_headers, "plank", [_hold(40, 35.5, 35.5), _hold(95, 20, 10, 70, ["hip_sag"], 2)])
    s = d["summary"]
    assert (s["total_reps"], s["best_set_reps"], s["clean_reps"]) == (0, 0, 0)
    assert (s["holds"], s["hold_s"], s["good_hold_s"], s["best_hold_s"], s["verified_hold_s"]) == (2, 55.5, 45.5, 35.5, 35.5)
    assert s["avg_score"] == 85 and d["plausibility"]["ok"] and not d["fatigue"]["detected"]


def test_impossible_holds_are_flagged(client, auth_headers):
    longer = _finish(client, auth_headers, "plank", [_hold(30, 300, 300)], duration=40)
    assert "holds_longer_than_the_session" in longer["plausibility"]["reasons"]
    no_time = _finish(client, auth_headers, "plank", [_rep(5, 60)])
    assert not no_time["plausibility"]["ok"]
    wrong = _finish(client, auth_headers, "squat", [_hold(30, 20, 20)])
    assert not wrong["plausibility"]["ok"]


def test_good_seconds_cannot_exceed_the_hold(client, auth_headers):
    s = client.post("/api/sessions", json={"exercise": "plank"}, headers=auth_headers).json()
    r = client.post(f"/api/sessions/{s['id']}/finish", json={"reps": [_hold(30, 10, 25)], "duration_s": 40}, headers=auth_headers)
    assert r.status_code == 422


@pytest.mark.parametrize("exercise,rom", [("lateral", 85), ("pushdown", 90)])
def test_arm_exercises_are_saved_without_a_model_score(client, auth_headers, exercise, rom):
    d = _finish(client, auth_headers, exercise, [_rep(3 * i + 3, rom) for i in range(5)])
    assert d["summary"]["total_reps"] == 5 and d["plausibility"]["ok"], d["plausibility"]
    assert d["summary"]["avg_model_score"] is None
    wrong = _finish(client, auth_headers, exercise, [_rep(3 * i + 3, rom, 70, ["hip_sag"]) for i in range(5)])
    assert not wrong["plausibility"]["ok"]
