"""A9: password length rules and no 500 on long passwords."""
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


def test_short_password_is_rejected(client):
    assert _register(client, _email(), "short12").status_code == 422     # 7 characters


@pytest.mark.parametrize("pw", ["a" * 73, "💪" * 19, "é" * 37])          # 73, 76 and 74 UTF-8 bytes
def test_password_over_72_bytes_is_a_clear_422(client, pw):
    r = _register(client, _email(), pw)
    assert r.status_code == 422, r.text
    assert "72" in r.text


@pytest.mark.parametrize("pw", ["a" * 73, "💪" * 19])
def test_login_with_over_long_password_is_401_not_500(client, pw):
    email = _email()
    _register(client, email)
    assert _login(client, email, pw).status_code == 401


def test_verify_password_never_raises():
    from app.security import hash_password, verify_password
    h = hash_password("secret123")
    assert verify_password("x" * 200, h) is False
    assert verify_password("secret123", "not-a-hash") is False


