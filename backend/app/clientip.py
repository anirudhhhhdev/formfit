"""Which IP address a request comes from, without trusting client-controlled headers.

X-Forwarded-For is a comma-separated list. Every proxy APPENDS the address it received the request
from, so the entries are, left to right: whatever the client sent (anything at all), then one entry
per proxy. Only entries added by proxies we trust are real.

`TRUSTED_PROXY_HOPS` is the number of trusted proxies in front of the app:
  0  (default, local development) ignore the header; use the TCP peer address.
  1  on Render: Render's proxy appends the address that connected to it, so the RIGHTMOST entry
     is the real caller. Everything to its left can be forged and is ignored.

Uvicorn's own `--proxy-headers --forwarded-allow-ips='*'` used the LEFTMOST entry, which the client
chooses. Rotating it reset every per-IP limit (verified in tests/test_security.py).

Note: when the browser goes through the Vercel rewrite, the address Render sees is Vercel's, so on
the live site several users can share one "IP". The per-email login delay (app/ratelimit.py) does
not depend on the IP, so this never makes password guessing easier. See docs/HOW_IT_WORKS.md.
"""
from __future__ import annotations

import ipaddress

from starlette.requests import Request

from .config import get_settings


def client_ip(request: Request) -> str:
    peer = request.client.host if request.client else "-"
    hops = get_settings().trusted_proxy_hops
    if hops <= 0:
        return peer
    parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    if len(parts) < hops:
        return peer
    candidate = parts[-hops]
    try:
        ipaddress.ip_address(candidate)
    except ValueError:
        return peer
    return candidate
