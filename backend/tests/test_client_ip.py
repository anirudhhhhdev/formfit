"""A5: the client IP must not come from client-controlled X-Forwarded-For entries."""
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


@pytest.mark.parametrize("hops", [0, 1])
def test_spoofed_forwarded_for_cannot_reset_the_login_counter(client, monkeypatch, hops):
    """hops=0: local development, forwarded headers are ignored. hops=1: behind Render, whose proxy
    appends the real client IP as the RIGHTMOST entry; everything to its left is client-controlled."""
    monkeypatch.setattr(get_settings(), "trusted_proxy_hops", hops)
    email = _email("spoof")
    _register(client, email)
    real = "203.0.113.7"  # the entry Render itself would add
    codes = [_login(client, email, "wrong", f"10.0.0.{i}, {real}").status_code for i in range(12)]
    assert codes[:10] == [401] * 10
    assert set(codes[10:]) == {429}, codes


def test_client_ip_takes_the_trusted_hop_not_the_leftmost(monkeypatch):
    from starlette.requests import Request
    from app.clientip import client_ip

    def req(xff):
        return Request({"type": "http", "headers": [(b"x-forwarded-for", xff.encode())], "client": ("10.9.9.9", 1)})

    s = get_settings()
    monkeypatch.setattr(s, "trusted_proxy_hops", 0)
    assert client_ip(req("1.1.1.1, 2.2.2.2")) == "10.9.9.9"
    monkeypatch.setattr(s, "trusted_proxy_hops", 1)
    assert client_ip(req("1.1.1.1, 2.2.2.2")) == "2.2.2.2"
    monkeypatch.setattr(s, "trusted_proxy_hops", 2)
    assert client_ip(req("1.1.1.1, 2.2.2.2")) == "1.1.1.1"
    assert client_ip(req("2.2.2.2")) == "10.9.9.9"   # fewer entries than trusted hops: use the peer
    assert client_ip(req("not-an-ip, 2.2.2.2")) == "10.9.9.9"


def test_attacker_cannot_lock_the_owner_out(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "trusted_proxy_hops", 1)
    email = _email("victim")
    _register(client, email)
    for _ in range(12):
        _login(client, email, "wrong", "198.51.100.66")          # attacker's IP
    r = _login(client, email, "secret123", "192.0.2.10")         # owner, another IP
    # at most a short per-email delay, never the 15-minute block
    if r.status_code == 429:
        assert int(r.headers["Retry-After"]) <= get_settings().login_email_max_delay_seconds
    else:
        assert r.status_code == 200
