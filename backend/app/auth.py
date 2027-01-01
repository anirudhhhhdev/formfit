import csv
import hashlib
import io
import json
import secrets
from datetime import UTC, datetime, timedelta

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, EmailStr, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from . import mailer
from .clientip import client_ip
from .config import get_settings
from .db import get_db
from .ratelimit import LoginGuard, WindowCounter, enforce
from .security import (
    BCRYPT_MAX_BYTES,
    create_token,
    current_user,
    hash_password,
    verify_password,
)
from .services import demo

router = APIRouter(prefix="/api/auth", tags=["auth"])
_s = get_settings()
login_guard = LoginGuard(_s.login_max_failures, _s.login_window_seconds, _s.login_email_free_failures,
                         _s.login_email_max_delay_seconds, _s.ratelimit_max_keys)
register_limiter = WindowCounter(_s.register_limit_per_hour, 3600, _s.ratelimit_max_keys)
reset_email_limiter = WindowCounter(_s.reset_emails_per_hour, 3600, _s.ratelimit_max_keys)
reset_ip_limiter = WindowCounter(_s.reset_requests_per_ip_hour, 3600, _s.ratelimit_max_keys)


PASSWORD_MIN_CHARS = 8


def check_new_password(v: str) -> str:
    """At least 8 characters and at most 72 bytes in UTF-8 (bcrypt's limit; an emoji is 4 bytes)."""
    if len(v) < PASSWORD_MIN_CHARS:
        raise ValueError(f"Password must be at least {PASSWORD_MIN_CHARS} characters")
    if len(v.encode("utf-8")) > BCRYPT_MAX_BYTES:
        raise ValueError(f"Password must be at most {BCRYPT_MAX_BYTES} bytes "
                         "(72 plain letters or digits; emoji and accented letters count as 2-4)")
    return v


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def _password_rules(cls, v: str) -> str:
        return check_new_password(v)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=1024)


def public_user(u: dict) -> dict:
    return {"id": str(u["_id"]), "name": u["name"], "email": u["email"], "is_demo": bool(u.get("is_demo"))}


@router.post("/register", status_code=201)
async def register(body: RegisterIn, request: Request):
    enforce(register_limiter, client_ip(request), "new accounts from this network")
    doc = {
        "name": body.name.strip(),
        "email": body.email.lower(),
        "password_hash": hash_password(body.password),
        "token_version": 0,
        "created_at": datetime.now(UTC),
        "updated_at": datetime.now(UTC),
    }
    try:
        res = await get_db().users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "An account with this email already exists")
    doc["_id"] = res.inserted_id
    return {"token": create_token(str(res.inserted_id), 0), "user": public_user(doc)}


@router.post("/login")
async def login(body: LoginIn, request: Request):
    email, ip = body.email.lower(), client_ip(request)
    wait = login_guard.wait(email, ip)
    if wait:
        msg = f"Too many failed sign-in attempts. Try again in {wait} s." if wait < 60 else \
            f"Too many failed sign-in attempts. Try again in {wait // 60 + 1} min."
        raise HTTPException(429, msg, headers={"Retry-After": str(wait)})
    u = await get_db().users.find_one({"email": email})
    if not u and (email, body.password) == (demo.EMAIL, demo.PASSWORD):
        u = await demo.create_demo(get_db())   # first visit on a new database
    if u and email == demo.EMAIL and not u.get("is_demo"):
        u = await demo.ensure_demo_user(get_db())   # made before demo accounts were marked: mark it now
    if not u or not verify_password(body.password, u["password_hash"]):
        login_guard.failed(email, ip)
        raise HTTPException(401, "Incorrect email or password")
    login_guard.succeeded(email, ip)
    demo.maybe_reseed(get_db(), u)   # the demo account refreshes itself when its data is old
    return {"token": create_token(str(u["_id"]), u.get("token_version", 0)), "user": public_user(u)}


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    return public_user(user)


# ------------------------------------------------------------------------------------------------
# account management (A10)

class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _password_rules(cls, v: str) -> str:
        return check_new_password(v)


class DeleteAccountIn(BaseModel):
    password: str = Field(max_length=1024)


def _not_demo(user: dict) -> None:
    if user.get("is_demo"):
        raise HTTPException(403, "The shared demo account can't be changed. It resets automatically; "
                                 "create your own account to manage it.")


async def _bump_token_version(user: dict, extra: dict | None = None) -> int:
    """Invalidate every token issued so far. Returns the new version."""
    doc = await get_db().users.find_one_and_update(
        {"_id": user["_id"]},
        {"$inc": {"token_version": 1}, "$set": {"updated_at": datetime.now(UTC), **(extra or {})}},
        return_document=ReturnDocument.AFTER)
    return doc["token_version"]


@router.post("/change-password")
async def change_password(body: ChangePasswordIn, user: dict = Depends(current_user)):
    _not_demo(user)
    if not verify_password(body.current_password, user["password_hash"]):
        raise HTTPException(400, "Your current password is not correct")
    tv = await _bump_token_version(user, {"password_hash": hash_password(body.new_password)})
    # other devices are signed out; this one gets a fresh token so it stays signed in
    return {"token": create_token(str(user["_id"]), tv)}


@router.post("/logout-all", status_code=204)
async def logout_everywhere(user: dict = Depends(current_user)):
    _not_demo(user)
    await _bump_token_version(user)
    return Response(status_code=204)


@router.delete("/me", status_code=204)
async def delete_account(body: DeleteAccountIn, user: dict = Depends(current_user)):
    """Deletes the user and every session. Asks for the password so a stolen token alone can't do it."""
    _not_demo(user)
    if not verify_password(body.password, user["password_hash"]):
        raise HTTPException(400, "Your password is not correct")
    db = get_db()
    await db.sessions.delete_many({"user_id": user["_id"]})
    await db.routines.delete_many({"user_id": user["_id"]})
    await db.password_resets.delete_many({"user_id": user["_id"]})
    await db.users.delete_one({"_id": user["_id"]})
    return Response(status_code=204)


# ------------------------------------------------------------------------------------------------
# forgotten password

class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _password_rules(cls, v: str) -> str:
        return check_new_password(v)


def _token_hash(token: str) -> str:
    """Only this is stored, so someone who can read the database still can't use a link."""
    return hashlib.sha256(token.encode()).hexdigest()


async def _mail_reset_link(email: str) -> None:
    user = await get_db().users.find_one({"email": email})
    if not user or user.get("is_demo"):
        return
    token = secrets.token_urlsafe(32)
    minutes = get_settings().reset_minutes
    await get_db().password_resets.insert_one({
        "token_hash": _token_hash(token), "user_id": user["_id"],
        "expires_at": datetime.now(UTC) + timedelta(minutes=minutes)})
    await run_in_threadpool(mailer.send_reset, email, token, minutes)


@router.get("/options")
async def options():
    """What the sign-in page may offer."""
    return {"password_reset": mailer.ready()}


@router.post("/forgot-password", status_code=202)
async def forgot_password(body: ForgotPasswordIn, request: Request, later: BackgroundTasks):
    """Always gives the same answer, equally fast: otherwise anyone could find out who has an account here."""
    if not mailer.ready():
        raise HTTPException(503, "Password reset by email isn't set up on this server")
    enforce(reset_ip_limiter, client_ip(request), "password reset requests from this network")
    email = body.email.lower()
    if not reset_email_limiter.hit(email):   # over the limit: same answer, no further email
        later.add_task(_mail_reset_link, email)
    return {"detail": "If there is an account with this email, a link is on its way."}


@router.post("/reset-password", status_code=204)
async def reset_password(body: ResetPasswordIn, request: Request):
    enforce(reset_ip_limiter, client_ip(request), "password reset requests from this network")
    # finding and deleting in one step: a link works exactly once, even if it is sent twice at the same moment
    found = await get_db().password_resets.find_one_and_delete(
        {"token_hash": _token_hash(body.token), "expires_at": {"$gt": datetime.now(UTC)}})
    user = found and await get_db().users.find_one({"_id": found["user_id"]})
    if not user:
        raise HTTPException(400, "This link has expired or was already used. Please ask for a new one.")
    # raises the token version too, so every device that was signed in is signed out
    await _bump_token_version(user, {"password_hash": hash_password(body.new_password)})
    await get_db().password_resets.delete_many({"user_id": user["_id"]})
    login_guard.succeeded(user["email"], client_ip(request))   # no waiting because of earlier wrong passwords
    return Response(status_code=204)


EXPORT_REP_FIELDS = ["session_id", "exercise", "started_at", "set", "rep", "t", "score", "scored", "faults",
                     "ecc_s", "con_s", "rom", "confidence", "model_score", "model_status"]


@router.get("/export")
async def export_data(user: dict = Depends(current_user), format: str = Query("json", pattern="^(json|csv)$")):
    """Everything stored about the user: the profile (no password hash) and all sessions with their reps."""
    sessions = await get_db().sessions.find({"user_id": user["_id"]}).sort("started_at", 1).to_list(None)
    routines = await get_db().routines.find({"user_id": user["_id"]}, {"user_id": 0}).sort("created_at", 1).to_list(None)
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    if format == "csv":
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=EXPORT_REP_FIELDS, extrasaction="ignore")
        w.writeheader()
        for s in sessions:
            for r in s.get("reps", []):
                w.writerow({**r, "session_id": str(s["_id"]), "exercise": s["exercise"],
                            "started_at": s["started_at"].isoformat(), "rep": r.get("i"),
                            "faults": " ".join(r.get("faults", []))})
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="formfit-reps-{stamp}.csv"'})
    out = {
        "exported_at": datetime.now(UTC),
        "user": {k: user.get(k) for k in ("name", "email", "created_at")},
        "sessions": [{k: v for k, v in s.items() if k not in ("user_id",)} | {"_id": str(s["_id"])} for s in sessions],
        "routines": [r | {"_id": str(r["_id"])} for r in routines],
        "note": "FormFit stores per-rep numbers only; no video or images are ever uploaded.",
    }
    return Response(json.dumps(jsonable_encoder(out, custom_encoder={ObjectId: str})), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="formfit-export-{stamp}.json"'})
