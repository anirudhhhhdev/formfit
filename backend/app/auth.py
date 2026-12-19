from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator
from pymongo.errors import DuplicateKeyError

from .clientip import client_ip
from .config import get_settings
from .db import get_db
from .ratelimit import LoginGuard, WindowCounter, enforce
from .services import demo
from .security import BCRYPT_MAX_BYTES, create_token, current_user, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])
_s = get_settings()
login_guard = LoginGuard(_s.login_max_failures, _s.login_window_seconds, _s.login_email_free_failures,
                         _s.login_email_max_delay_seconds, _s.ratelimit_max_keys)
register_limiter = WindowCounter(_s.register_limit_per_hour, 3600, _s.ratelimit_max_keys)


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
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
    }
    try:
        res = await get_db().users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "An account with this email already exists")
    doc["_id"] = res.inserted_id
    return {"token": create_token(str(res.inserted_id)), "user": public_user(doc)}


@router.post("/login")
async def login(body: LoginIn, request: Request):
    email, ip = body.email.lower(), client_ip(request)
    wait = login_guard.wait(email, ip)
    if wait:
        msg = f"Too many failed sign-in attempts. Try again in {wait} s." if wait < 60 else \
            f"Too many failed sign-in attempts. Try again in {wait // 60 + 1} min."
        raise HTTPException(429, msg, headers={"Retry-After": str(wait)})
    u = await get_db().users.find_one({"email": email})
    if not u or not verify_password(body.password, u["password_hash"]):
        login_guard.failed(email, ip)
        raise HTTPException(401, "Incorrect email or password")
    login_guard.succeeded(email, ip)
    demo.maybe_reseed(get_db(), u)   # the demo account refreshes itself when its data is old
    return {"token": create_token(str(u["_id"])), "user": public_user(u)}


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    return public_user(user)
