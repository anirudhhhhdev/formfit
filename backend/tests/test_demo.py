"""A1/A2: the demo account has recent data, re-seeds itself, and limits what visitors can do."""
import time
from datetime import UTC, datetime, timedelta

import pymongo
import pytest
from app import ratelimit
from app.config import get_settings
from app.services import demo


@pytest.fixture(scope="module")
def db():
    return pymongo.MongoClient(get_settings().mongo_uri, tz_aware=True)[get_settings().mongo_db]


def _login_demo(client):
    r = client.post("/api/auth/login", json={"email": demo.EMAIL, "password": demo.PASSWORD})
    assert r.status_code == 200, r.text
    return r


def _wait_seeded_after(db, t0, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        u = db.users.find_one({"email": demo.EMAIL})
        if u and u.get("demo_seeded_at") and u["demo_seeded_at"] > t0:
            return u
        time.sleep(0.2)
    raise AssertionError("demo was not re-seeded")


def test_history_is_relative_to_now_and_covers_every_screen():
    now = datetime(2027, 3, 3, 12, 0, tzinfo=UTC)
    docs = demo.build_history(now)
    starts = sorted(d["started_at"] for d in docs)
    assert starts[-1] <= now and now - starts[-1] < timedelta(hours=6)          # trained today
    assert now - starts[0] <= timedelta(weeks=demo.WEEKS)
    weeks = {(now - s).days // 7 for s in starts}
    assert weeks == set(range(demo.WEEKS))                                         # every week has data
    assert sum(d["fatigue"]["detected"] for d in docs) >= 2                        # fatigue flags
    assert sum(d["summary"]["top_faults"] != [] for d in docs) >= len(docs) // 2   # faults
    assert all(d["demo"] for d in docs)


def test_first_demo_login_seeds_in_the_background(client, db):
    db.users.delete_many({"email": demo.EMAIL})
    t0 = datetime.now(UTC) - timedelta(seconds=1)
    # first login: the user doesn't exist yet, so create it the way the seed script would
    from app.db import get_db
    client.portal.call(demo.ensure_demo_user, get_db())
    r = _login_demo(client)
    assert r.json()["user"]["is_demo"] is True
    u = _wait_seeded_after(db, t0)
    newest = db.sessions.find_one({"user_id": u["_id"]}, sort=[("started_at", -1)])
    assert datetime.now(UTC) - newest["started_at"] < timedelta(hours=6)


def test_demo_works_on_a_brand_new_database(client, db):
    """A new Atlas cluster has no demo account yet: the first "Try the demo" creates and fills it."""
    old = db.users.find_one_and_delete({"email": demo.EMAIL})
    if old:
        db.sessions.delete_many({"user_id": old["_id"]})
    r = client.post("/api/auth/login", json={"email": demo.EMAIL, "password": "not-the-demo-password"})
    assert r.status_code == 401 and not db.users.find_one({"email": demo.EMAIL})
    headers = {"Authorization": f"Bearer {_login_demo(client).json()['token']}"}
    assert client.get("/api/stats/overview?weeks=8", headers=headers).json()["totals"]["sessions"] > 10   # filled, not empty


def test_stale_demo_is_reseeded_on_login(client, db):
    _login_demo(client)
    _wait_seeded_after(db, datetime(2000, 1, 1, tzinfo=UTC))
    old = datetime.now(UTC) - timedelta(days=3)
    uid = db.users.find_one({"email": demo.EMAIL})["_id"]
    db.users.update_one({"_id": uid}, {"$set": {"demo_seeded_at": old, "name": "vandal"}})
    db.sessions.insert_one({"user_id": uid, "status": "done", "exercise": "squat", "started_at": old, "vandal": True})
    t0 = datetime.now(UTC) - timedelta(seconds=1)
    _login_demo(client)
    u = _wait_seeded_after(db, t0)
    assert u["name"] == demo.NAME
    assert db.sessions.count_documents({"user_id": uid, "vandal": True}) == 0
    assert db.sessions.count_documents({"user_id": uid}) > 10


def test_demo_account_from_before_the_demo_mark_is_repaired(client, db):
    """The live demo account was made in September 2026, before `is_demo` existed: it never refreshed and
    any visitor could delete it."""
    _login_demo(client)
    _wait_seeded_after(db, datetime(2000, 1, 1, tzinfo=UTC))
    db.users.update_one({"email": demo.EMAIL}, {"$unset": {"is_demo": "", "demo_seeded_at": ""}})
    t0 = datetime.now(UTC) - timedelta(seconds=1)
    body = _login_demo(client).json()
    assert body["user"]["is_demo"] is True
    _wait_seeded_after(db, t0)
    r = client.request("DELETE", "/api/auth/me", json={"password": demo.PASSWORD}, headers={"Authorization": f"Bearer {body['token']}"})
    assert r.status_code == 403


def test_fresh_demo_is_not_reseeded(client, db):
    _login_demo(client)
    seeded = _wait_seeded_after(db, datetime(2000, 1, 1, tzinfo=UTC))["demo_seeded_at"]
    _login_demo(client)
    time.sleep(0.5)
    assert db.users.find_one({"email": demo.EMAIL})["demo_seeded_at"] == seeded


def test_demo_session_writes_are_capped(client, monkeypatch):
    from app.routers import sessions as sr
    monkeypatch.setattr(sr, "demo_limiter", ratelimit.WindowCounter(limit=2, window_s=3600))
    tok = _login_demo(client).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    codes = [client.post("/api/sessions", json={"exercise": "squat"}, headers=h).status_code for _ in range(3)]
    assert codes == [201, 201, 429]
