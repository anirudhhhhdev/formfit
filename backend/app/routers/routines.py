"""Workout plans the user makes: exercises with sets, a target per set, rest, and weekdays."""
from datetime import UTC, datetime

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pymongo import ReturnDocument

from ..db import get_db
from ..schemas import RoutineIn
from ..security import current_user
from .sessions import limit_writes

router = APIRouter(prefix="/api/routines", tags=["routines"])
MAX_ROUTINES = 20


def _oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise HTTPException(404, "Routine not found")


def _no_demo(user: dict) -> None:
    if user.get("is_demo"):
        raise HTTPException(403, "The demo account is shared, so its routines can't be changed. Create a free account to make your own.")


def _out(doc: dict, last: dict | None = None) -> dict:
    return {"id": str(doc["_id"]), "name": doc["name"], "days": doc["days"], "items": doc["items"],
            "created_at": doc["created_at"], "last_run": last}


async def _last_runs(user_id: ObjectId) -> dict[str, dict]:
    """Newest run per routine: when, and how many of its exercises were saved. A run is one time through."""
    rows = await get_db().sessions.aggregate([
        {"$match": {"user_id": user_id, "status": "done", "plan.routine_id": {"$exists": True}}},
        {"$group": {"_id": {"routine": "$plan.routine_id", "run": "$plan.run_id"},
                    "at": {"$max": "$started_at"}, "items": {"$addToSet": "$plan.item"}}},
        {"$sort": {"at": -1}},
        {"$group": {"_id": "$_id.routine", "at": {"$first": "$at"}, "items": {"$first": "$items"}, "runs": {"$sum": 1}}},
    ]).to_list(None)
    return {r["_id"]: {"at": r["at"], "items_done": len(r["items"]), "runs": r["runs"]} for r in rows}


@router.get("")
async def list_routines(user: dict = Depends(current_user)):
    docs = await get_db().routines.find({"user_id": user["_id"]}).sort("created_at", 1).to_list(MAX_ROUTINES)
    last = await _last_runs(user["_id"])
    return {"items": [_out(d, last.get(str(d["_id"]))) for d in docs]}


@router.post("", status_code=201)
async def create_routine(body: RoutineIn, request: Request, user: dict = Depends(current_user)):
    _no_demo(user)
    limit_writes(request, user)
    db = get_db()
    if await db.routines.count_documents({"user_id": user["_id"]}) >= MAX_ROUTINES:
        raise HTTPException(409, f"You can keep up to {MAX_ROUTINES} routines. Delete one first.")
    now = datetime.now(UTC)
    doc = {"user_id": user["_id"], **body.model_dump(), "created_at": now, "updated_at": now}
    doc["_id"] = (await db.routines.insert_one(doc)).inserted_id
    return _out(doc)


@router.put("/{routine_id}")
async def update_routine(routine_id: str, body: RoutineIn, request: Request, user: dict = Depends(current_user)):
    _no_demo(user)
    limit_writes(request, user)
    doc = await get_db().routines.find_one_and_update(
        {"_id": _oid(routine_id), "user_id": user["_id"]},
        {"$set": {**body.model_dump(), "updated_at": datetime.now(UTC)}}, return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(404, "Routine not found")
    return _out(doc, (await _last_runs(user["_id"])).get(routine_id))


@router.delete("/{routine_id}", status_code=204)
async def delete_routine(routine_id: str, user: dict = Depends(current_user)):
    """Workouts done with the routine stay in the history."""
    _no_demo(user)
    if not (await get_db().routines.delete_one({"_id": _oid(routine_id), "user_id": user["_id"]})).deleted_count:
        raise HTTPException(404, "Routine not found")
    return Response(status_code=204)
