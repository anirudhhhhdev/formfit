"""A10: change password, log out everywhere (token_version), account deletion, data export."""
import csv
import io
import uuid

from app.services import demo


def _new(client, pw="secret123"):
    email = f"acct{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"name": "Acct", "email": email, "password": pw})
    assert r.status_code == 201
    return email, {"Authorization": f"Bearer {r.json()['token']}"}


def _rep(t=3.0):
    return {"set": 1, "score": 90, "faults": [], "ecc_s": 1.2, "con_s": 0.9, "rom": 100, "t": t,
            "features": {"min_angle": 60, "max_angle": 175, "rom": 115, "ecc_s": 1.2, "con_s": 0.9}}


def test_change_password_revokes_old_tokens(client):
    email, h = _new(client)
    r = client.post("/api/auth/change-password", json={"current_password": "wrong-one", "new_password": "newsecret1"}, headers=h)
    assert r.status_code == 400
    r = client.post("/api/auth/change-password", json={"current_password": "secret123", "new_password": "newsecret1"}, headers=h)
    assert r.status_code == 200
    new_h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/auth/me", headers=h).status_code == 401          # old token revoked
    assert client.get("/api/auth/me", headers=new_h).status_code == 200      # this device stays in
    assert client.post("/api/auth/login", json={"email": email, "password": "secret123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "newsecret1"}).status_code == 200


def test_change_password_applies_the_same_rules(client):
    _, h = _new(client)
    r = client.post("/api/auth/change-password", json={"current_password": "secret123", "new_password": "x" * 73}, headers=h)
    assert r.status_code == 422


def test_logout_everywhere(client):
    email, h1 = _new(client)
    h2 = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'email': email, 'password': 'secret123'}).json()['token']}"}
    assert client.post("/api/auth/logout-all", headers=h1).status_code == 204
    assert client.get("/api/auth/me", headers=h1).status_code == 401
    assert client.get("/api/auth/me", headers=h2).status_code == 401


def test_delete_account_removes_user_and_sessions(client):
    email, h = _new(client)
    sid = client.post("/api/sessions", json={"exercise": "squat"}, headers=h).json()["id"]
    client.post(f"/api/sessions/{sid}/finish", json={"reps": [_rep()], "duration_s": 5}, headers=h)
    assert client.request("DELETE", "/api/auth/me", json={"password": "nope"}, headers=h).status_code == 400
    assert client.request("DELETE", "/api/auth/me", json={"password": "secret123"}, headers=h).status_code == 204
    assert client.get("/api/auth/me", headers=h).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "secret123"}).status_code == 401
    import pymongo
    from app.config import get_settings
    db = pymongo.MongoClient(get_settings().mongo_uri)[get_settings().mongo_db]
    assert db.users.count_documents({"email": email}) == 0
    from bson import ObjectId
    assert db.sessions.count_documents({"_id": ObjectId(sid)}) == 0


def test_export_json_and_csv(client):
    _, h = _new(client)
    sid = client.post("/api/sessions", json={"exercise": "curl"}, headers=h).json()["id"]
    client.post(f"/api/sessions/{sid}/finish", json={"reps": [_rep(3), _rep(6)], "duration_s": 9}, headers=h)
    j = client.get("/api/auth/export", headers=h)
    assert j.status_code == 200 and "attachment" in j.headers["content-disposition"]
    data = j.json()
    assert data["user"]["name"] == "Acct" and "password_hash" not in str(data)
    assert data["sessions"][0]["exercise"] == "curl" and len(data["sessions"][0]["reps"]) == 2
    c = client.get("/api/auth/export?format=csv", headers=h)
    assert c.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(c.text)))
    assert len(rows) == 2 and rows[0]["exercise"] == "curl" and rows[0]["rep"] == "1"


def test_demo_account_cannot_be_taken_over(client):
    from app.db import get_db
    client.portal.call(demo.ensure_demo_user, get_db())
    tok = client.post("/api/auth/login", json={"email": demo.EMAIL, "password": demo.PASSWORD}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    body = {"current_password": demo.PASSWORD, "new_password": "hijacked123"}
    assert client.post("/api/auth/change-password", json=body, headers=h).status_code == 403
    assert client.post("/api/auth/logout-all", headers=h).status_code == 403
    assert client.request("DELETE", "/api/auth/me", json={"password": demo.PASSWORD}, headers=h).status_code == 403
