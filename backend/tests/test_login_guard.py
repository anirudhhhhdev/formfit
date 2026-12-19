"""A6/A7: failed-login throttling that cannot lock the owner out and has bounded memory."""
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


def test_per_email_delay_grows_and_is_capped():
    clock = [1000.0]
    g = ratelimit.LoginGuard(pair_max=10, window_s=900, free_failures=3, max_delay_s=30, clock=lambda: clock[0])
    waits = []
    for _ in range(12):
        g.failed("a@x", "1.1.1.1")
        waits.append(g.wait("a@x", "9.9.9.9"))
    assert waits[:2] == [0, 0]
    assert waits[2] < waits[4] < waits[6]
    assert max(waits) <= 30
    clock[0] += 31
    assert g.wait("a@x", "9.9.9.9") == 0


def test_limiter_memory_is_bounded_and_expires():
    clock = [0.0]
    lim = ratelimit.WindowCounter(limit=3, window_s=60, maxsize=1000, clock=lambda: clock[0])
    for i in range(50_000):
        lim.hit(f"k{i}")
    assert len(lim) <= 1000
    lim.hit("x")
    clock[0] += 61
    assert lim.retry_after("x") == 0 and "x" not in lim


def test_login_guard_memory_is_bounded():
    g = ratelimit.LoginGuard(pair_max=10, window_s=900, maxsize=500)
    for i in range(20_000):
        g.failed(f"user{i}@x", f"10.0.{i % 250}.{i % 199}")
    assert g.size() <= 1000


