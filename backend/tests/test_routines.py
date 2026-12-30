"""Workout plans: make, change, follow, delete; and the rule that each user sees only their own."""
import uuid

import pytest

LEGS = {"name": " Leg   day ", "days": [4, 0, 0], "items": [
    {"exercise": "squat", "sets": 3, "target": 10, "rest_s": 60}, {"exercise": "plank", "sets": 2, "target": 45, "rest_s": 30}]}


@pytest.fixture()
def me(client):
    r = client.post("/api/auth/register", json={"name": "R", "email": f"r{uuid.uuid4().hex[:8]}@example.com", "password": "secret123"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_create_change_delete(client, me):
    r = client.post("/api/routines", json=LEGS, headers=me)
    assert r.status_code == 201 and r.json()["name"] == "Leg day" and r.json()["days"] == [0, 4]
    rid = r.json()["id"]
    changed = {**LEGS, "name": "Legs", "items": LEGS["items"][:1]}
    assert len(client.put(f"/api/routines/{rid}", json=changed, headers=me).json()["items"]) == 1
    assert [x["name"] for x in client.get("/api/routines", headers=me).json()["items"]] == ["Legs"]
    assert client.delete(f"/api/routines/{rid}", headers=me).status_code == 204
    assert client.get("/api/routines", headers=me).json()["items"] == []
    assert client.delete(f"/api/routines/{rid}", headers=me).status_code == 404


@pytest.mark.parametrize("bad", [
    {"name": "  "}, {"items": []}, {"days": [7]}, {"items": [{"exercise": "deadlift", "sets": 3, "target": 5}]},
    {"items": [{"exercise": "squat", "sets": 0, "target": 5}]}, {"items": [{"exercise": "squat", "sets": 3, "target": 150}]},
    {"items": LEGS["items"] * 7},
])
def test_rejects_nonsense(client, me, bad):
    assert client.post("/api/routines", json={**LEGS, **bad}, headers=me).status_code == 422


def test_other_people_cannot_see_or_change_it(client, me, auth_headers):
    rid = client.post("/api/routines", json=LEGS, headers=me).json()["id"]
    assert rid not in [x["id"] for x in client.get("/api/routines", headers=auth_headers).json()["items"]]
    assert client.put(f"/api/routines/{rid}", json=LEGS, headers=auth_headers).status_code == 404
    assert client.delete(f"/api/routines/{rid}", headers=auth_headers).status_code == 404
    assert client.get("/api/routines").status_code == 401
    assert client.put("/api/routines/nonsense", json=LEGS, headers=me).status_code == 404


def test_limit_of_twenty(client, me):
    for _ in range(20):
        assert client.post("/api/routines", json=LEGS, headers=me).status_code == 201
    assert client.post("/api/routines", json=LEGS, headers=me).status_code == 409


def test_following_a_routine_is_remembered(client, me):
    rid = client.post("/api/routines", json=LEGS, headers=me).json()["id"]
    for item in (0, 1):
        plan = {"routine_id": rid, "run_id": "run-one-1", "item": item, "sets": 3, "target": 10}
        s = client.post("/api/sessions", json={"exercise": "squat", "plan": plan}, headers=me).json()
        assert s["plan"] == plan
        last = client.get("/api/routines", headers=me).json()["items"][0]["last_run"]   # only finished workouts count
        assert (last or {}).get("items_done", 0) == item
        client.post(f"/api/sessions/{s['id']}/finish", json={"duration_s": 60}, headers=me)
    last = client.get("/api/routines", headers=me).json()["items"][0]["last_run"]
    assert (last["items_done"], last["runs"]) == (2, 1)
    # the history survives the routine
    client.delete(f"/api/routines/{rid}", headers=me)
    assert client.get("/api/sessions", headers=me).json()["items"][0]["plan"]["routine_id"] == rid


def test_export_and_account_deletion_include_routines(client, me):
    client.post("/api/routines", json=LEGS, headers=me)
    out = client.get("/api/auth/export", headers=me).json()
    assert out["routines"][0]["name"] == "Leg day" and "user_id" not in out["routines"][0]
    import pymongo
    from app.config import get_settings
    db = pymongo.MongoClient(get_settings().mongo_uri)[get_settings().mongo_db]
    uid = db.users.find_one({"email": out["user"]["email"]})["_id"]
    assert db.routines.count_documents({"user_id": uid}) == 1
    assert client.request("DELETE", "/api/auth/me", json={"password": "secret123"}, headers=me).status_code == 204
    assert db.routines.count_documents({"user_id": uid}) == 0


def test_demo_routines_are_read_only(client):
    import time

    from app.services import demo
    h = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'email': demo.EMAIL, 'password': demo.PASSWORD}).json()['token']}"}
    for _ in range(50):   # the first demo login fills the account in the background
        items = client.get("/api/routines", headers=h).json()["items"]
        if items:
            break
        time.sleep(0.1)
    assert len(items) == 2
    assert client.post("/api/routines", json=LEGS, headers=h).status_code == 403
    assert client.delete(f"/api/routines/{items[0]['id']}", headers=h).status_code == 403
