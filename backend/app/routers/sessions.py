from datetime import UTC, datetime, timedelta

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from ..clientip import client_ip
from ..config import get_settings
from ..db import get_db
from ..ratelimit import WindowCounter, enforce
from ..schemas import LABEL_FAULTS, Exercise, LabelsIn, RepBatch, SessionCreate, SessionFinish
from ..security import current_user
from ..services.form_model import get_model
from ..services.plausibility import verify
from ..services.sessions import build_finished

router = APIRouter(prefix="/api/sessions", tags=["sessions"])
_s = get_settings()
write_limiter = WindowCounter(_s.session_writes_per_hour, 3600, _s.ratelimit_max_keys)
write_ip_limiter = WindowCounter(_s.session_writes_per_ip_hour, 3600, _s.ratelimit_max_keys)
demo_limiter = WindowCounter(_s.demo_sessions_per_hour, 3600, 10)
rep_limiter = WindowCounter(_s.rep_batches_per_hour, 3600, _s.ratelimit_max_keys)


def limit_writes(request: Request, user: dict) -> None:
    enforce(write_limiter, f"user:{user['_id']}", "workout saves")
    enforce(write_ip_limiter, f"ip:{client_ip(request)}", "workout saves from this network")


def _oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise HTTPException(404, "Session not found")


def serialize(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = str(doc.pop("_id"))
    doc.pop("user_id", None)
    doc.pop("pending", None)
    return doc


def _encode_cursor(doc: dict) -> str:
    return f"{int(doc['started_at'].timestamp() * 1000)}.{doc['_id']}"


def _decode_cursor(cursor: str) -> tuple[datetime, ObjectId]:
    try:
        ms, oid = cursor.split(".", 1)
        return datetime.fromtimestamp(int(ms) / 1000, tz=UTC), ObjectId(oid)
    except Exception:
        raise HTTPException(400, "Invalid cursor")


@router.post("", status_code=201)
async def create_session(body: SessionCreate, request: Request, response: Response,
                         user: dict = Depends(current_user)):
    if body.client_id:
        existing = await get_db().sessions.find_one({"user_id": user["_id"], "client_id": body.client_id})
        if existing:  # a retry of a create that already worked
            response.status_code = 200
            return serialize(existing)
    limit_writes(request, user)
    if user.get("is_demo"):  # everyone shares this account: cap what one visitor can add
        enforce(demo_limiter, "demo", "new sessions on the shared demo account")
    now = datetime.now(UTC)
    db = get_db()
    # sessions left open (tab closed mid-workout) are closed off instead of piling up
    await db.sessions.update_many(
        {"user_id": user["_id"], "status": "active",
         "started_at": {"$lt": now - timedelta(hours=get_settings().stale_session_hours)}},
        {"$set": {"status": "abandoned", "updated_at": now}},
    )
    doc = {
        "user_id": user["_id"],
        "exercise": body.exercise,
        "source": body.source,
        "status": "active",
        "started_at": now,
        "updated_at": now,
    }
    if body.client_id:
        doc["client_id"] = body.client_id
    if body.plan:   # copied into the session, so the history stays right if the routine changes
        doc["plan"] = body.plan.model_dump()
    try:
        res = await db.sessions.insert_one(doc)
    except DuplicateKeyError:  # two retries raced: return the one that won
        response.status_code = 200
        return serialize(await db.sessions.find_one({"user_id": user["_id"], "client_id": body.client_id}))
    doc["_id"] = res.inserted_id
    return serialize(doc)


@router.post("/{session_id}/reps")
async def add_reps(session_id: str, body: RepBatch, user: dict = Depends(current_user)):
    """Save reps while the workout is running, so closing the tab loses nothing. Each rep is stored
    under its index, so sending the same rep again (a retry) overwrites it instead of duplicating it."""
    enforce(rep_limiter, f"user:{user['_id']}", "rep uploads")
    own = {"_id": _oid(session_id), "user_id": user["_id"]}
    sets = {f"pending.{r.index}": r.model_dump(exclude={"index"}) for r in body.reps}
    sets["updated_at"] = datetime.now(UTC)
    doc = await get_db().sessions.find_one_and_update(
        {**own, "status": {"$in": ["active", "abandoned"]}},
        {"$set": sets}, projection={"pending": 1}, return_document=ReturnDocument.AFTER,
    )
    if not doc:
        exists = await get_db().sessions.count_documents(own)
        raise HTTPException(409 if exists else 404, "Session already finished" if exists else "Session not found")
    return {"stored": len(doc.get("pending") or {})}


@router.post("/{session_id}/finish")
async def finish_session(session_id: str, body: SessionFinish, request: Request, user: dict = Depends(current_user)):
    limit_writes(request, user)
    db = get_db()
    sess = await db.sessions.find_one({"_id": _oid(session_id), "user_id": user["_id"]})
    if not sess:
        raise HTTPException(404, "Session not found")
    if sess["status"] == "done":
        return serialize(sess)   # finishing twice (a retry) returns the finished session
    if body.reps:   # older clients send every rep here; that list is complete
        reps = [r.model_dump() for r in body.reps]
    else:           # newer clients sent the reps during the workout
        pending = sess.get("pending") or {}
        reps = [pending[k] for k in sorted(pending, key=int)]
    reps, plausibility = verify(sess["exercise"], reps, body.duration_s)
    model_out = await run_in_threadpool(
        get_model().predict, sess["exercise"], [r["features"] for r in reps], [r["scored"] for r in reps])
    built = build_finished(reps, model_out)
    now = datetime.now(UTC)
    update = {**built, "plausibility": plausibility, "status": "done", "finished_at": now, "updated_at": now,
              "duration_s": round(body.duration_s, 1)}
    doc = await db.sessions.find_one_and_update(
        {"_id": sess["_id"], "user_id": user["_id"], "status": {"$in": ["active", "abandoned"]}},
        {"$set": update, "$unset": {"pending": ""}}, return_document=ReturnDocument.AFTER,
    )
    if not doc:  # a concurrent finish won the race: return its result
        doc = await db.sessions.find_one({"_id": sess["_id"], "user_id": user["_id"]})
    return serialize(doc)


@router.put("/{session_id}/labels")
async def label_reps(session_id: str, body: LabelsIn, request: Request, user: dict = Depends(current_user)):
    """The user's own verdict on their reps, used to test the rules and the model on real people
    (scripts/export_labels.py). Only with consent; an empty list removes the labels again."""
    if user.get("is_demo"):
        raise HTTPException(403, "The demo account is shared, so its reps can't be labelled")
    limit_writes(request, user)
    db = get_db()
    own = {"_id": _oid(session_id), "user_id": user["_id"]}
    sess = await db.sessions.find_one({**own, "status": "done"}, {"exercise": 1, "reps.i": 1})
    if not sess:
        raise HTTPException(404, "Session not found")
    if not body.labels:
        await db.sessions.update_one(own, {"$unset": {"labels": ""}})
        return {"labels": None}
    if not body.consent:
        raise HTTPException(422, "Labels can only be saved with your consent")
    known = {r["i"] for r in sess.get("reps", [])}
    for x in body.labels:
        if x.i not in known:
            raise HTTPException(422, f"This session has no rep {x.i}")
        if not set(x.faults) <= LABEL_FAULTS[sess["exercise"]]:
            raise HTTPException(422, "That fault doesn't belong to this exercise")
    labels = {
        "reps": {str(x.i): sorted(set(x.faults)) for x in body.labels},
        "view": body.view, "person": body.person, "consent_at": datetime.now(UTC),
    }
    await db.sessions.update_one(own, {"$set": {"labels": labels}})
    return {"labels": labels}


@router.get("")
async def list_sessions(
    user: dict = Depends(current_user),
    limit: int = Query(20, ge=1, le=100),
    cursor: str | None = None,
    exercise: Exercise | None = None,
):
    q: dict = {"user_id": user["_id"], "status": "done"}
    if exercise:
        q["exercise"] = exercise
    if cursor:
        ts, oid = _decode_cursor(cursor)
        q["$or"] = [{"started_at": {"$lt": ts}}, {"started_at": ts, "_id": {"$lt": oid}}]
    projection = {"reps": 0, "fatigue.index": 0, "labels": 0}
    docs = await get_db().sessions.find(q, projection).sort([("started_at", -1), ("_id", -1)]).limit(limit + 1).to_list(limit + 1)
    more = len(docs) > limit
    docs = docs[:limit]
    return {
        "items": [serialize(d) for d in docs],
        "next_cursor": _encode_cursor(docs[-1]) if more else None,
    }


@router.get("/{session_id}")
async def get_session(session_id: str, user: dict = Depends(current_user)):
    doc = await get_db().sessions.find_one({"_id": _oid(session_id), "user_id": user["_id"]})
    if not doc:
        raise HTTPException(404, "Session not found")
    return serialize(doc)


@router.delete("/{session_id}", status_code=204)
async def delete_session(session_id: str, user: dict = Depends(current_user)):
    res = await get_db().sessions.delete_one({"_id": _oid(session_id), "user_id": user["_id"]})
    if not res.deleted_count:
        raise HTTPException(404, "Session not found")
    return Response(status_code=204)
