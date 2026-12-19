"""A8: limits on sign-up and on session writes."""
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


def test_register_is_limited_per_ip(client, monkeypatch):
    monkeypatch.setattr(auth, "register_limiter", ratelimit.WindowCounter(limit=5, window_s=3600))
    codes = [_register(client, _email("reg")).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5
    assert codes[5] == 429


def test_register_429_has_retry_after(client, monkeypatch):
    monkeypatch.setattr(auth, "register_limiter", ratelimit.WindowCounter(limit=0, window_s=3600))
    r = _register(client, _email("reg"))
    assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0


def test_session_writes_are_limited_per_user(client, monkeypatch):
    from app.routers import sessions as sr
    monkeypatch.setattr(sr, "write_limiter", ratelimit.WindowCounter(limit=3, window_s=3600))
    tok = _register(client, _email("w")).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    codes = [client.post("/api/sessions", json={"exercise": "squat"}, headers=h).status_code for _ in range(4)]
    assert codes == [201, 201, 201, 429]


