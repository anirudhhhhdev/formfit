"""Forgotten password: link by email, used once, only for a short time, and no hint who has an account."""
import json
import re
import urllib.error
import uuid
from datetime import UTC, datetime, timedelta

import pymongo
import pytest
from app import auth, mailer
from app.config import get_settings
from app.ratelimit import WindowCounter
from app.services import demo


@pytest.fixture
def outbox(monkeypatch):
    """Switches the feature on and collects the emails instead of sending them."""
    s = get_settings()
    monkeypatch.setattr(s, "brevo_api_key", "test-key")
    monkeypatch.setattr(s, "mail_from", "noreply@example.com")
    monkeypatch.setattr(s, "app_url", "https://formfit.example/")
    monkeypatch.setattr(auth, "reset_ip_limiter", WindowCounter(1000, 3600))
    sent = []

    class Answer:
        def __enter__(self): return self
        def __exit__(self, *_): return False

    def fake_urlopen(req, timeout):
        sent.append({"url": req.full_url, "headers": dict(req.header_items()), **json.loads(req.data)})
        return Answer()

    monkeypatch.setattr(mailer.urllib.request, "urlopen", fake_urlopen)
    return sent


def _db():
    return pymongo.MongoClient(get_settings().mongo_uri)[get_settings().mongo_db]


def _account(client):
    email = f"reset{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"name": "Reset", "email": email, "password": "secret123"})
    assert r.status_code == 201
    return email, {"Authorization": f"Bearer {r.json()['token']}"}


def _ask(client, email):
    return client.post("/api/auth/forgot-password", json={"email": email})


def _use(client, token, password="brandnew1"):
    return client.post("/api/auth/reset-password", json={"token": token, "new_password": password})


def _token(mail):
    return re.search(r"https://formfit\.example/reset-password#(\S+)", mail["textContent"]).group(1)


def _login(client, email, password):
    return client.post("/api/auth/login", json={"email": email, "password": password}).status_code


def test_off_without_settings(client):
    assert client.get("/api/auth/options").json() == {"password_reset": False}
    assert _ask(client, "someone@example.com").status_code == 503


def test_link_changes_the_password_once(client, outbox):
    email, old_session = _account(client)
    assert client.get("/api/auth/options").json() == {"password_reset": True}
    assert _ask(client, email.upper()).status_code == 202
    assert len(outbox) == 1 and outbox[0]["to"] == [{"email": email}]
    token = _token(outbox[0])
    assert token not in json.dumps(list(_db().password_resets.find()), default=str)   # only its hash is stored
    assert _use(client, token).status_code == 204
    assert _login(client, email, "secret123") == 401
    assert _login(client, email, "brandnew1") == 200
    assert client.get("/api/auth/me", headers=old_session).status_code == 401   # other devices are signed out
    assert _use(client, token, "another12").status_code == 400
    assert _login(client, email, "brandnew1") == 200


def test_using_one_link_cancels_the_others(client, outbox):
    email, _ = _account(client)
    _ask(client, email)
    _ask(client, email)
    first, second = map(_token, outbox)
    assert _use(client, second).status_code == 204
    assert _use(client, first).status_code == 400


def test_expired_and_invented_links_fail(client, outbox):
    email, _ = _account(client)
    _ask(client, email)
    _db().password_resets.update_many({}, {"$set": {"expires_at": datetime.now(UTC) - timedelta(seconds=1)}})
    assert _use(client, _token(outbox[0])).status_code == 400
    assert _use(client, "x" * 43).status_code == 400
    assert _login(client, email, "secret123") == 200


def test_a_refused_password_does_not_use_up_the_link(client, outbox):
    email, _ = _account(client)
    _ask(client, email)
    token = _token(outbox[0])
    assert _use(client, token, "short").status_code == 422
    assert _use(client, token).status_code == 204


def test_same_answer_for_unknown_and_demo_addresses(client, outbox):
    email, _ = _account(client)
    client.post("/api/auth/login", json={"email": demo.EMAIL, "password": demo.PASSWORD})
    answers = [_ask(client, e) for e in (email, "nobody@example.com", demo.EMAIL)]
    assert {(a.status_code, a.text) for a in answers} == {(202, answers[0].text)}
    assert len(outbox) == 1   # only the real account got one


def test_limits(client, outbox, monkeypatch):
    email, _ = _account(client)
    assert [_ask(client, email).status_code for _ in range(5)] == [202] * 5
    assert len(outbox) == 3   # nobody can flood a mailbox
    monkeypatch.setattr(auth, "reset_ip_limiter", WindowCounter(2, 3600))
    assert [_use(client, "x" * 43).status_code for _ in range(3)] == [400, 400, 429]


def test_waiting_time_ends_after_a_reset(client, outbox):
    email, _ = _account(client)
    while _login(client, email, "wrong-password") != 429:
        pass
    _ask(client, email)
    assert _use(client, _token(outbox[0])).status_code == 204
    assert _login(client, email, "brandnew1") == 200


def test_deleting_the_account_removes_its_links(client, outbox):
    email, h = _account(client)
    _ask(client, email)
    assert client.request("DELETE", "/api/auth/me", json={"password": "secret123"}, headers=h).status_code == 204
    assert _use(client, _token(outbox[0])).status_code == 400


def test_provider_problem_is_logged_without_secrets(client, outbox, monkeypatch, caplog):
    def refuse(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 401, "bad key", {}, None)
    monkeypatch.setattr(mailer.urllib.request, "urlopen", refuse)
    email, _ = _account(client)
    assert _ask(client, email).status_code == 202
    assert "could not send the reset email (HTTPError 401)" in caplog.text
    assert email not in caplog.text and "test-key" not in caplog.text
