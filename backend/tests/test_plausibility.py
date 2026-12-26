"""B7: the server recomputes scores and keeps made-up workouts out of personal bests."""
import uuid

import numpy as np
import pytest

from app.services.plausibility import verify
from ml import rules
from ml.simulate import simulate_rep


def _user(client):
    r = client.post("/api/auth/register", json={"name": "P", "email": f"pl{uuid.uuid4().hex[:8]}@example.com", "password": "secret123"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _reps(n, exercise="squat", gap=3.0, fault_rate=0.2, seed=0):
    rng, out = np.random.default_rng(seed), []
    for i in range(n):
        f, _, _ = simulate_rep(exercise, rng, fatigue=0.0, fault_rate=fault_rate, view="side")
        score, faults = rules.evaluate(exercise, f)
        out.append({"set": 1, "score": score, "faults": faults, "scored": True, "ecc_s": f["ecc_s"], "con_s": f["con_s"],
                    "rom": f["rom"], "t": gap * (i + 1), "features": f})
    return out


def _finish(client, h, reps, exercise="squat", duration=600):
    sid = client.post("/api/sessions", json={"exercise": exercise}, headers=h).json()["id"]
    r = client.post(f"/api/sessions/{sid}/finish", json={"reps": reps, "duration_s": duration}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("exercise", ["squat", "pushup", "curl", "press", "lunge"])
def test_honest_sessions_pass(exercise):
    reps, res = verify(exercise, _reps(30, exercise, seed=4), 600)
    assert res["ok"], res
    assert all(r["score"] == 100 - sum(rules.FAULT_PENALTY[f] for f in r["faults"]) for r in reps)


def test_reported_score_is_recomputed():
    reps = _reps(5, fault_rate=0.0)
    reps[0].update(faults=["heel_lift"], score=100)
    out, res = verify("squat", reps, 60)
    assert out[0]["score"] == 85 and res["reasons"] == ["score_mismatch"]


def test_hidden_faults_are_noticed():
    reps = _reps(3, fault_rate=0.0)
    reps[1]["features"] = {**reps[1]["features"], "torso_lean_max": 70}   # clearly leaning, not reported
    assert "faults_do_not_match_angles" in verify("squat", reps, 60)[1]["reasons"]


@pytest.mark.parametrize("change,reason", [
    ({"ecc_s": 0.05, "con_s": 0.05}, "odd_reps"),
    ({"rom": 2}, "odd_reps"),
    ({"faults": ["elbow_drift"], "score": 75}, "odd_reps"),
])
def test_impossible_reps_are_flagged(change, reason):
    reps = [{**r, **change} for r in _reps(4, fault_rate=0.0)]
    assert reason in verify("squat", reps, 60)[1]["reasons"]


def test_one_glitch_in_a_long_set_is_tolerated():
    reps = _reps(20, fault_rate=0.0)
    reps[7]["rom"] = 2
    out, res = verify("squat", reps, 600)
    assert res == {"ok": True, "reasons": [], "odd_reps": 1} and out[7]["odd"] == ["range_of_motion"]


def test_impossible_pace_and_reps_after_the_end():
    assert "too_many_reps_per_minute" in verify("squat", _reps(100, gap=0.5, fault_rate=0.0), 60)[1]["reasons"]
    assert "reps_after_the_end" in verify("squat", _reps(10, fault_rate=0.0), 5)[1]["reasons"]


def test_made_up_records_do_not_become_personal_bests(client):
    h = _user(client)
    _finish(client, h, _reps(8, fault_rate=0.0))
    fake = _finish(client, h, _reps(300, gap=0.1, fault_rate=0.0, seed=1))
    assert fake["plausibility"]["ok"] is False and fake["summary"]["total_reps"] == 300   # kept, but flagged
    best = client.get("/api/stats/overview", headers=h).json()["bests"][0]
    assert best["max_set_reps"] == 8 and best["max_session_reps"] == 8


def test_unscored_reps_do_not_count_towards_bests(client):
    h = _user(client)
    reps = _reps(10, fault_rate=0.0)
    for r in reps[6:]:
        r.update(scored=False, score=None, faults=[])
    assert _finish(client, h, reps)["summary"]["total_reps"] == 10
    assert client.get("/api/stats/overview", headers=h).json()["bests"][0]["max_set_reps"] == 6
