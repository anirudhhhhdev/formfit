"""B1: reps are saved to the server as they happen, idempotently, and finishing is idempotent."""
import uuid


def _user(client):
    r = client.post("/api/auth/register", json={"name": "Sync", "email": f"sync{uuid.uuid4().hex[:8]}@example.com", "password": "secret123"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _rep(i, t=None, score=90):
    return {"index": i, "set": 1, "score": score, "faults": [], "ecc_s": 1.2, "con_s": 0.9, "rom": 100,
            "t": t if t is not None else 3.0 * (i + 1),
            "features": {"min_angle": 60, "max_angle": 175, "rom": 115, "ecc_s": 1.2, "con_s": 0.9}}


def _start(client, h, exercise="squat"):
    return client.post("/api/sessions", json={"exercise": exercise}, headers=h).json()["id"]


def _without_index(i):
    return {k: v for k, v in _rep(i).items() if k != "index"}


def test_create_with_client_id_is_idempotent(client):
    h = _user(client)
    cid = uuid.uuid4().hex
    a = client.post("/api/sessions", json={"exercise": "squat", "client_id": cid}, headers=h)
    b = client.post("/api/sessions", json={"exercise": "squat", "client_id": cid}, headers=h)
    assert a.status_code == 201 and b.status_code == 200
    assert a.json()["id"] == b.json()["id"]


def test_reps_are_upserted_by_index(client):
    h = _user(client)
    sid = _start(client, h)
    r = client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(0), _rep(1)]}, headers=h)
    assert r.status_code == 200 and r.json()["stored"] == 2
    # a retry of the same batch plus one new rep: still no duplicates
    r = client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(1), _rep(2)]}, headers=h)
    assert r.json()["stored"] == 3
    # finish with no reps in the body: the server uses what it already has
    done = client.post(f"/api/sessions/{sid}/finish", json={"duration_s": 30}, headers=h)
    assert done.status_code == 200
    assert done.json()["summary"]["total_reps"] == 3
    assert "pending" not in done.json()


def test_finish_is_idempotent(client):
    h = _user(client)
    sid = _start(client, h)
    body = {"reps": [_without_index(0)], "duration_s": 5}
    first = client.post(f"/api/sessions/{sid}/finish", json=body, headers=h)
    again = client.post(f"/api/sessions/{sid}/finish", json=body, headers=h)
    assert first.status_code == 200 and again.status_code == 200
    assert again.json()["id"] == first.json()["id"] and again.json()["summary"]["total_reps"] == 1


def test_body_reps_win_over_stored_reps(client):
    """Old clients send every rep in /finish; that list is authoritative."""
    h = _user(client)
    sid = _start(client, h)
    client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(0)]}, headers=h)
    body = {"reps": [_without_index(i) for i in range(4)], "duration_s": 12}
    assert client.post(f"/api/sessions/{sid}/finish", json=body, headers=h).json()["summary"]["total_reps"] == 4


def test_reps_cannot_be_added_after_finish(client):
    h = _user(client)
    sid = _start(client, h)
    client.post(f"/api/sessions/{sid}/finish", json={"reps": [], "duration_s": 1}, headers=h)
    assert client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(0)]}, headers=h).status_code == 409


def test_abandoned_session_can_still_be_finished_from_saved_reps(client):
    """The tab was closed; the server marked the session abandoned; the browser comes back later."""
    import pymongo
    from bson import ObjectId

    from app.config import get_settings
    h = _user(client)
    sid = _start(client, h, "curl")
    client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(0), _rep(1)]}, headers=h)
    db = pymongo.MongoClient(get_settings().mongo_uri)[get_settings().mongo_db]
    db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"status": "abandoned"}})
    r = client.post(f"/api/sessions/{sid}/finish", json={"duration_s": 40}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "done" and r.json()["summary"]["total_reps"] == 2


def test_rep_index_and_batch_limits(client):
    h = _user(client)
    sid = _start(client, h)
    assert client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(500)]}, headers=h).status_code == 422
    assert client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(i) for i in range(51)]}, headers=h).status_code == 422


def test_other_users_cannot_write_reps(client):
    h1, h2 = _user(client), _user(client)
    sid = _start(client, h1)
    assert client.post(f"/api/sessions/{sid}/reps", json={"reps": [_rep(0)]}, headers=h2).status_code == 404
