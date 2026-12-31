"""Suggestions and monthly numbers come from saved workouts only."""
import uuid
from datetime import UTC, datetime, timedelta

from app.services.suggestions import suggest

NOW = datetime(2026, 6, 15, 12, tzinfo=UTC)


def _s(exercise, days_ago, score=80, faults=(), n=10, ok=True, **summary):
    reps = [{"faults": list(faults), "score": score} for _ in range(n)]
    return {"exercise": exercise, "started_at": NOW - timedelta(days=days_ago), "plausibility": {"ok": ok}, "reps": reps,
            "summary": {"avg_score": score, "best_set_reps": n, **summary}}


def _kinds(sessions):
    return [x["kind"] for x in suggest(sorted(sessions, key=lambda s: s["started_at"], reverse=True), NOW)]


def test_new_user_gets_a_start():
    assert _kinds([]) == ["start"]
    assert _kinds([_s("squat", 1, ok=False)]) == ["start"]   # impossible workouts are not used


def test_common_fault_is_named_with_its_numbers():
    x = suggest([_s("squat", 1, 75, ["heel_lift"]), _s("squat", 3)], NOW)[0]
    assert (x["kind"], x["exercise"], x["fault"]) == ("form", "squat", "heel_lift")
    assert "10 of 20 scored reps" in x["why"]


def test_progress_and_easier():
    up = [x for x in suggest([_s("curl", d, 90) for d in (1, 3, 6)], NOW) if x["kind"] == "progress"][0]
    assert "11 to 12 reps" in up["title"] and "90, 90, 90" in up["why"]
    assert "ease" in _kinds([_s("curl", d, 55) for d in (1, 3, 6)])
    assert "progress" not in _kinds([_s("curl", d, s) for d, s in ((1, 90), (3, 90), (6, 70))])
    plank = [x for x in suggest([_s("plank", d, 100, n=0, best_hold_s=40.2) for d in (1, 3, 6)], NOW) if x["kind"] == "progress"][0]
    assert "hold 45 seconds" in plank["title"]


def test_missing_group_rest_day_and_long_break():
    assert "balance" in _kinds([_s("squat", 1), _s("pushup", 3)])            # no core
    assert "balance" not in _kinds([_s("squat", 1), _s("pushup", 3), _s("plank", 4)])
    assert _kinds([_s("squat", d) for d in range(6)])[0] == "rest"
    assert "rest" not in _kinds([_s("squat", d) for d in (0, 1, 3, 4, 5)])
    assert _kinds([_s("squat", 12)])[0] == "return"


def test_monthly_and_suggestions_endpoints(client):
    # its own account: with workouts from other tests an empty list of suggestions could be the right answer
    r = client.post("/api/auth/register", json={"name": "S", "email": f"s{uuid.uuid4().hex[:8]}@example.com", "password": "secret123"})
    auth_headers = {"Authorization": f"Bearer {r.json()['token']}"}
    s = client.post("/api/sessions", json={"exercise": "squat"}, headers=auth_headers).json()
    rep = {"set": 1, "score": 100, "faults": [], "ecc_s": 1, "con_s": 1, "rom": 90, "t": 3}
    client.post(f"/api/sessions/{s['id']}/finish", json={"reps": [rep, {**rep, "t": 6}], "duration_s": 90}, headers=auth_headers)
    m = client.get("/api/stats/monthly?months=6&tz=Asia/Kolkata", headers=auth_headers).json()["months"]
    assert len(m) == 6 and [x["month"] for x in m] == sorted(x["month"] for x in m)
    assert m[-1]["sessions"] >= 1 and m[-1]["reps"] >= 2 and m[-1]["active_days"] >= 1 and m[0]["sessions"] == 0
    assert client.get("/api/stats/overview", headers=auth_headers).json()["totals"]["minutes"] >= 1.5
    assert client.get("/api/stats/suggestions", headers=auth_headers).json()["items"][0]["kind"] == "balance"
    assert client.get("/api/stats/monthly?tz=Mars/Base", headers=auth_headers).status_code in (400, 422)
