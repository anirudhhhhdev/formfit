"""In-memory rate limiting with bounded memory (single process).

Every store is a `cachetools.TTLCache`: entries expire after the window, and the cache holds at most
`maxsize` keys, so memory stays bounded however many emails or IPs an attacker tries. (Under a flood
of distinct keys the oldest entries are evicted early. That only ever lets an attacker *forget* old
counters, it never blocks a real user.)

State is per process and is lost on restart. Render's free plan runs one process, so that is enough
here. Several workers or servers would need a shared store (Redis, or a MongoDB collection with a
TTL index).
"""
from __future__ import annotations

import math
import time
from collections.abc import Callable
from threading import Lock

from cachetools import TTLCache

Clock = Callable[[], float]


class WindowCounter:
    """At most `limit` events per key per fixed window of `window_s` seconds."""

    def __init__(self, limit: int, window_s: int, maxsize: int = 10_000, clock: Clock = time.monotonic):
        self.limit, self.window, self.clock = limit, window_s, clock
        self._c: TTLCache = TTLCache(maxsize=maxsize, ttl=window_s, timer=clock)
        self._lock = Lock()

    def retry_after(self, key: str) -> int:
        """Seconds until `key` may act again (0 = allowed now)."""
        with self._lock:
            entry = self._c.get(key)
            if entry is None or entry[1] < self.limit:
                return 0 if self.limit > 0 else self.window
            return max(1, math.ceil(entry[0] + self.window - self.clock()))

    def hit(self, key: str) -> int:
        """Record one event. Returns 0 if it was allowed, otherwise the seconds to wait (not recorded)."""
        wait = self.retry_after(key)
        if wait:
            return wait
        with self._lock:
            entry = self._c.get(key)
            if entry is None:
                self._c[key] = [self.clock(), 1]
            else:
                entry[1] += 1   # mutate in place so the window keeps its original expiry
        return 0

    def __len__(self) -> int:
        return len(self._c)

    def __contains__(self, key: str) -> bool:
        return key in self._c


class LoginGuard:
    """Failed-login throttling that cannot be used to lock the real owner out.

    * Per (email, IP): after `pair_max` failures in `window_s`, that IP is blocked for that email
      until the window passes. This stops one attacker hammering one account.
    * Per email (across all IPs): after `free_failures`, each further attempt must wait a delay that
      doubles per failure, capped at `max_delay_s`. Rotating IPs no longer gives unlimited guesses,
      and the owner, coming from another IP, waits at most `max_delay_s` instead of being locked out.
    A successful login clears both.
    """

    def __init__(self, pair_max: int, window_s: int, free_failures: int = 10, max_delay_s: int = 30,
                 maxsize: int = 10_000, clock: Clock = time.monotonic):
        self.pair_max, self.window, self.free, self.max_delay = pair_max, window_s, free_failures, max_delay_s
        self.clock = clock
        self._pairs: TTLCache = TTLCache(maxsize=maxsize, ttl=window_s, timer=clock)
        self._emails: TTLCache = TTLCache(maxsize=maxsize, ttl=window_s, timer=clock)
        self._lock = Lock()

    def _delay(self, failures: int) -> float:
        if failures < self.free:
            return 0.0
        return float(min(2 ** (failures - self.free), self.max_delay))

    def wait(self, email: str, ip: str) -> int:
        """Seconds before this (email, IP) may try again (0 = allowed)."""
        now = self.clock()
        with self._lock:
            waits = [0.0]
            hits = [t for t in self._pairs.get((email, ip), []) if now - t <= self.window]
            if len(hits) >= self.pair_max:
                waits.append(hits[0] + self.window - now)
            e = self._emails.get(email)
            if e:
                count, last = e
                waits.append(last + self._delay(count) - now)
            return max(0, math.ceil(max(waits)))

    def failed(self, email: str, ip: str) -> None:
        now = self.clock()
        with self._lock:
            hits = [t for t in self._pairs.get((email, ip), []) if now - t <= self.window]
            self._pairs[(email, ip)] = hits[-self.pair_max:] + [now]
            count = self._emails.get(email, (0, now))[0]
            self._emails[email] = (count + 1, now)

    def succeeded(self, email: str, ip: str) -> None:
        with self._lock:
            self._pairs.pop((email, ip), None)
            self._emails.pop(email, None)

    def size(self) -> int:
        return len(self._pairs) + len(self._emails)


def enforce(limiter: WindowCounter, key: str, what: str) -> None:
    """Count one event; raise 429 with Retry-After when the limit is reached."""
    from fastapi import HTTPException

    wait = limiter.hit(key)
    if wait:
        mins = max(1, round(wait / 60))
        raise HTTPException(429, f"Too many {what}. Please try again in about {mins} min.",
                            headers={"Retry-After": str(wait)})
