"""A11: health details, tolerant startup, 503 for database outages vs 401 for bad tokens."""
import uuid

import pytest

from app import auth, ratelimit
from app.config import get_settings


def _email(prefix="s"):
    return f"{prefix}{uuid.uuid4().hex[:8]}@example.com"


def _register(client, email, password="secret123", ip=None):
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/api/auth/register", json={"name": "S", "email": email, "password": password}, headers=headers)


def _login(client, email, password, xff=None):
    headers = {"X-Forwarded-For": xff} if xff else {}
    return client.post("/api/auth/login", json={"email": email, "password": password}, headers=headers)


def test_public_health_hides_model_details(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "env", "production")
    body = client.get("/api/health").json()
    assert set(body) == {"status"}


def test_dev_health_keeps_details(client):
    body = client.get("/api/health").json()
    assert {"status", "db", "model"} <= set(body)


def test_database_outage_is_503_not_401(client, monkeypatch):
    tok = _register(client, _email()).json()["token"]
    import app.security as sec

    class DeadUsers:
        async def find_one(self, *_a, **_k):
            from pymongo.errors import ServerSelectionTimeoutError
            raise ServerSelectionTimeoutError("down")

    class DeadDb:
        users = DeadUsers()

    monkeypatch.setattr(sec, "get_db", lambda: DeadDb())
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 503


def test_bad_token_is_still_401(client):
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_app_starts_when_the_database_is_down(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main

    async def boom():
        raise ConnectionError("db down at boot")

    monkeypatch.setattr(main, "ensure_indexes", boom)
    with TestClient(main.app) as c:
        assert c.get("/api/health").status_code in (200, 503)
