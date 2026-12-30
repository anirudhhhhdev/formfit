"""The public demo account: simulated training history with dates relative to *now*, re-seeded
automatically (shared by the API and `python -m scripts.seed`).

Why: seeding once with fixed dates made the live demo look empty a few weeks later (the Progress
charts only show recent weeks), and the public password meant anyone could vandalise it.

* `seed_demo()` writes ~7 weeks of sessions ending today: about 4 training days a week, form that
  slowly improves, fatigue that rises within sets (so some sessions get a fatigue flag), plus the
  usual faults. Reps come from the rep simulator (ml/simulate.py) and are stored with `demo: true`,
  which the UI shows as "demo data". New sessions are inserted BEFORE the old ones are deleted,
  so the demo never looks empty while it resets.
* `maybe_reseed()` is called when the demo user signs in. If the data is older than
  `DEMO_MAX_AGE`, it re-seeds in the background; the login is not delayed.
"""
from __future__ import annotations

import asyncio
import logging
import random
from datetime import UTC, datetime, timedelta

import numpy as np
from ml import rules
from ml.simulate import simulate_rep
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from ..security import hash_password
from .form_model import get_model
from .sessions import build_finished

log = logging.getLogger("formfit.demo")

EMAIL, PASSWORD, NAME = "demo@formfit.app", "demo1234", "Demo Athlete"
DEMO_MAX_AGE = timedelta(hours=12)
WEEKS = 7
PLAN = ["squat", "pushup", "curl", "squat", "press", "pushup", "lunge", "squat", "curl"]

_lock = asyncio.Lock()
pending: asyncio.Task | None = None   # the running background re-seed (tests await it)


def make_session(exercise: str, started: datetime, progress: float, rng: np.random.Generator) -> dict:
    """One simulated session. progress 0 -> 1 over the history: more reps, fewer faults."""
    n_sets = int(rng.integers(2, 5))
    base_reps = {"squat": 10, "pushup": 12, "curl": 10, "press": 8, "lunge": 8}[exercise]
    fault_rate = 0.22 - 0.14 * progress
    view = "side" if rng.random() < 0.8 else "oblique"
    tired = rng.random() < 0.25          # some days the lifter fades badly in later sets
    reps, t = [], 20.0
    for s in range(1, n_sets + 1):
        n = max(4, int(base_reps + rng.integers(-2, 4) + 3 * progress - s))
        for i in range(n):
            ramp = 1.4 if tired else 0.9
            fatigue = min(1.0, (i / n) ** 2 * ramp + 0.08 * (s - 1))
            feats, _, _ = simulate_rep(exercise, rng, fatigue=fatigue, fault_rate=fault_rate, view=view)
            score, faults = rules.evaluate(exercise, feats)
            reps.append({
                "set": s, "score": score, "faults": faults, "ecc_s": round(feats["ecc_s"], 2),
                "confidence": round(float(rng.uniform(0.7, 0.95)), 2), "scored": True, "abstain_reason": None,
                "con_s": round(feats["con_s"], 2), "rom": round(feats["rom"], 1), "t": round(t, 1),
                "features": feats,
            })
            t += feats["ecc_s"] + feats["con_s"] + 0.6
        t += float(rng.uniform(60, 120))  # rest between sets
    built = build_finished(reps, get_model().predict(exercise, [r["features"] for r in reps]))
    return {
        "exercise": exercise, "source": "live" if rng.random() < 0.85 else "upload", "status": "done",
        "demo": True,
        "started_at": started, "finished_at": started + timedelta(seconds=t), "duration_s": round(t, 1),
        **built,
    }


def build_history(now: datetime, seed: int = 42) -> list[dict]:
    """Sessions for the last WEEKS weeks, the newest earlier today (or yesterday just after midnight)."""
    rng = np.random.default_rng(seed)
    rnd = random.Random(seed)
    days = WEEKS * 7
    docs, k = [], 0
    for day in range(days - 1, -1, -1):
        last = day == 0
        if not last and rnd.random() > 0.6:   # ~4 training days a week; always one today
            continue
        for j in range(1 if (last or rnd.random() < 0.7) else 2):
            ex = PLAN[k % len(PLAN)]
            k += 1
            if last:
                started = now - timedelta(hours=2 + j, minutes=rnd.randint(0, 50))
            else:
                started = (now - timedelta(days=day)).replace(hour=rnd.choice([7, 8, 18, 19]),
                                                              minute=rnd.randint(0, 59), second=0, microsecond=0)
                started += timedelta(minutes=75 * j)
            docs.append(make_session(ex, started, (days - day) / days, rng))
    return docs


async def ensure_demo_user(db) -> dict:
    user = await db.users.find_one({"email": EMAIL})
    if user:
        if not user.get("is_demo"):
            await db.users.update_one({"_id": user["_id"]}, {"$set": {"is_demo": True}})
            user["is_demo"] = True
        return user
    now = datetime.now(UTC)
    doc = {"name": NAME, "email": EMAIL, "password_hash": hash_password(PASSWORD), "is_demo": True,
           "token_version": 0, "created_at": now, "updated_at": now}
    try:
        doc["_id"] = (await db.users.insert_one(doc)).inserted_id
    except DuplicateKeyError:   # two first visitors at once
        return await db.users.find_one({"email": EMAIL})
    return doc


async def create_demo(db) -> dict:
    """The very first demo visit on a new database: wait for the data instead of showing empty pages."""
    await seed_demo(db)
    return await db.users.find_one({"email": EMAIL})


DEMO_ROUTINES = [
    {"name": "Full body", "days": [0, 3], "items": [
        {"exercise": "squat", "sets": 3, "target": 10, "rest_s": 60}, {"exercise": "pushup", "sets": 3, "target": 8, "rest_s": 60},
        {"exercise": "plank", "sets": 2, "target": 30, "rest_s": 45}]},
    {"name": "Core and glutes", "days": [1, 5], "items": [
        {"exercise": "bridge", "sets": 3, "target": 12, "rest_s": 45}, {"exercise": "crunch", "sets": 3, "target": 12, "rest_s": 45}]},
]


async def seed_demo(db, now: datetime | None = None) -> dict:
    """Replace the demo history. Returns {"sessions", "reps"}."""
    async with _lock:
        now = now or datetime.now(UTC)
        user = await ensure_demo_user(db)
        docs = await run_in_threadpool(build_history, now)
        batch = now.isoformat()
        for d in docs:
            d["user_id"], d["seed_batch"] = user["_id"], batch
        await db.sessions.insert_many(docs)
        # remove everything else the demo user has: the previous batch and anything visitors added
        await db.sessions.delete_many({"user_id": user["_id"], "seed_batch": {"$ne": batch}})
        if not await db.routines.count_documents({"user_id": user["_id"]}):   # read-only for visitors
            await db.routines.insert_many([{**r, "user_id": user["_id"], "created_at": now, "updated_at": now} for r in DEMO_ROUTINES])
        # also undo a changed name (the password, name and email cannot be changed through the API)
        await db.users.update_one({"_id": user["_id"]}, {"$set": {"demo_seeded_at": now, "name": NAME}})
        reps = sum(d["summary"]["total_reps"] for d in docs)
        log.info("demo re-seeded: %d sessions / %d reps", len(docs), reps)
        return {"sessions": len(docs), "reps": reps}


def is_stale(user: dict, now: datetime | None = None) -> bool:
    seeded = user.get("demo_seeded_at")
    now = now or datetime.now(UTC)
    return seeded is None or now - seeded > DEMO_MAX_AGE


def maybe_reseed(db, user: dict) -> asyncio.Task | None:
    """Start a background re-seed if `user` is the demo user and its data is stale."""
    global pending
    if not user.get("is_demo") or not is_stale(user):
        return None
    if pending and not pending.done():
        return pending

    async def run():
        try:
            await seed_demo(db)
        except Exception:  # noqa: BLE001 - never break a login because of the demo
            log.exception("demo re-seed failed")

    pending = asyncio.create_task(run())
    return pending
