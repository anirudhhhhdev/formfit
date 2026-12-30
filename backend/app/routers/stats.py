from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
from ml.features import FAULT_LABEL

from ..db import get_db
from ..security import current_user
from ..services.analytics import trend_per_week
from ..services.form_model import get_model
from ..services.suggestions import suggest

router = APIRouter(prefix="/api", tags=["stats"])


def _tz(tz: str) -> str:
    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(400, "Unknown time zone")
    return tz


def _if_plausible(value) -> dict:
    return {"$cond": [{"$eq": ["$plausibility.ok", False]}, None, value]}


@router.get("/stats/overview")
async def overview(
    user: dict = Depends(current_user),
    weeks: int = Query(8, ge=1, le=52),
    tz: str = Query("UTC", max_length=64),
):
    tz = _tz(tz)
    since = datetime.now(UTC) - timedelta(weeks=weeks)
    match = {"$match": {"user_id": user["_id"], "status": "done", "started_at": {"$gte": since}}}
    pipeline = [
        match,
        {"$facet": {
            "weekly": [
                {"$group": {
                    "_id": {"$dateTrunc": {"date": "$started_at", "unit": "week", "startOfWeek": "monday", "timezone": tz}},
                    "reps": {"$sum": "$summary.total_reps"},
                    "sessions": {"$sum": 1},
                    "minutes": {"$sum": {"$divide": [{"$ifNull": ["$duration_s", 0]}, 60]}},
                }},
                {"$sort": {"_id": 1}},
            ],
            "daily": [
                {"$group": {
                    "_id": {"day": {"$dateTrunc": {"date": "$started_at", "unit": "day", "timezone": tz}},
                            "exercise": "$exercise"},
                    "avg_score": {"$avg": "$summary.avg_score"},
                    "avg_model_score": {"$avg": "$summary.avg_model_score"},
                    "reps": {"$sum": "$summary.total_reps"},
                }},
                {"$sort": {"_id.day": 1}},
            ],
            "faults": [
                {"$unwind": "$reps"},
                {"$unwind": "$reps.faults"},
                {"$group": {"_id": {"code": "$reps.faults", "exercise": "$exercise"}, "count": {"$sum": 1}}},
                {"$sort": {"count": -1}},
                {"$limit": 12},
            ],
            "bests": [
                {"$group": {
                    "_id": "$exercise",
                    "sessions": {"$sum": 1},
                    "total_reps": {"$sum": "$summary.total_reps"},
                    "max_hold_s": {"$max": _if_plausible("$summary.verified_hold_s")},
                    # bests ignore flagged sessions; sessions saved before B7 have neither field
                    "max_session_reps": {"$max": _if_plausible({"$ifNull": ["$summary.verified_reps", "$summary.total_reps"]})},
                    "max_set_reps": {"$max": _if_plausible({"$ifNull": ["$summary.verified_set_reps", "$summary.best_set_reps"]})},
                    "best_avg_score": {"$max": _if_plausible(
                        {"$cond": [{"$gte": ["$summary.total_reps", 5]}, "$summary.avg_score", None]})},
                    "last": {"$max": "$started_at"},
                }},
                {"$sort": {"total_reps": -1}},
            ],
            "totals": [
                {"$group": {
                    "_id": None,
                    "sessions": {"$sum": 1},
                    "reps": {"$sum": "$summary.total_reps"},
                    "minutes": {"$sum": {"$divide": [{"$ifNull": ["$duration_s", 0]}, 60]}},
                    "clean_reps": {"$sum": "$summary.clean_reps"},
                    "avg_score": {"$avg": "$summary.avg_score"},
                    "fatigue_sessions": {"$sum": {"$cond": ["$fatigue.detected", 1, 0]}},
                    "demo_sessions": {"$sum": {"$cond": [{"$eq": ["$demo", True]}, 1, 0]}},
                }},
            ],
        }},
    ]
    res = (await get_db().sessions.aggregate(pipeline).to_list(1))[0]

    # Least-squares trend of daily average rule score per exercise (tiny arrays -> numpy is fine)
    per_ex: dict[str, tuple[list, list]] = {}
    for d in res["daily"]:
        if d["avg_score"] is None:
            continue
        xs, ys = per_ex.setdefault(d["_id"]["exercise"], ([], []))
        xs.append(d["_id"]["day"].timestamp() / 86400)
        ys.append(d["avg_score"])
    trends = {ex: trend_per_week(xs, ys) for ex, (xs, ys) in per_ex.items()}

    totals = res["totals"][0] if res["totals"] else {"sessions": 0, "reps": 0, "minutes": 0, "clean_reps": 0, "avg_score": None, "fatigue_sessions": 0, "demo_sessions": 0}
    totals.pop("_id", None)
    totals["minutes"] = round(totals["minutes"], 1)
    return {
        "weeks": weeks,
        "totals": totals,
        "weekly": [{"week": w["_id"], "reps": w["reps"], "sessions": w["sessions"], "minutes": round(w["minutes"], 1)} for w in res["weekly"]],
        "daily": [{"day": d["_id"]["day"], "exercise": d["_id"]["exercise"], "avg_score": round(d["avg_score"] or 0, 1),
                   "avg_model_score": round(d["avg_model_score"], 1) if d["avg_model_score"] is not None else None,
                   "reps": d["reps"]} for d in res["daily"]],
        "faults": [{"code": f["_id"]["code"], "exercise": f["_id"]["exercise"], "label": FAULT_LABEL.get(f["_id"]["code"], f["_id"]["code"]),
                    "count": f["count"]} for f in res["faults"]],
        "bests": [{"exercise": b["_id"], **{k: v for k, v in b.items() if k != "_id"},
                   "trend_per_week": trends.get(b["_id"])} for b in res["bests"]],
    }


@router.get("/stats/monthly")
async def monthly(user: dict = Depends(current_user), months: int = Query(12, ge=1, le=24), tz: str = Query("UTC", max_length=64)):
    """Every month from `months - 1` months ago until now, including the empty ones."""
    zone = ZoneInfo(_tz(tz))
    now = datetime.now(zone)
    first = now.year * 12 + now.month - months   # months counted from year 0
    keys = [((first + i) // 12, (first + i) % 12 + 1) for i in range(months)]
    since = datetime(*keys[0], 1, tzinfo=zone)
    rows = await get_db().sessions.aggregate([
        {"$match": {"user_id": user["_id"], "status": "done", "started_at": {"$gte": since}}},
        {"$group": {
            "_id": {"$dateToString": {"date": "$started_at", "format": "%Y-%m", "timezone": tz}},
            "sessions": {"$sum": 1}, "reps": {"$sum": "$summary.total_reps"},
            "minutes": {"$sum": {"$divide": [{"$ifNull": ["$duration_s", 0]}, 60]}},
            "avg_score": {"$avg": "$summary.avg_score"},
            "days": {"$addToSet": {"$dateToString": {"date": "$started_at", "format": "%d", "timezone": tz}}},
        }},
    ]).to_list(None)
    found = {r["_id"]: r for r in rows}
    out = []
    for y, m in keys:
        r = found.get(f"{y}-{m:02d}")
        out.append({"month": f"{y}-{m:02d}", "sessions": r["sessions"] if r else 0, "reps": r["reps"] if r else 0,
                    "minutes": round(r["minutes"], 1) if r else 0, "active_days": len(r["days"]) if r else 0,
                    "avg_score": round(r["avg_score"], 1) if r and r["avg_score"] is not None else None})
    return {"months": out}


@router.get("/stats/suggestions")
async def suggestions(user: dict = Depends(current_user)):
    now = datetime.now(UTC)
    docs = await get_db().sessions.find(
        {"user_id": user["_id"], "status": "done", "started_at": {"$gte": now - timedelta(days=60)}},
        {"exercise": 1, "started_at": 1, "summary": 1, "plausibility": 1, "reps.faults": 1, "reps.score": 1},
    ).sort("started_at", -1).to_list(200)
    return {"items": suggest(docs, now)}


@router.get("/model")
async def model_info(_: dict = Depends(current_user)):
    return get_model().info()
