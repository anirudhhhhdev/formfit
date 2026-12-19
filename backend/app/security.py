from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pymongo.errors import PyMongoError

from .config import get_settings
from .db import get_db

bearer = HTTPBearer(auto_error=False)


# bcrypt only uses the first 72 bytes of a password, and bcrypt >= 5 raises ValueError for longer
# input. The API rejects longer passwords at sign-up (schemas), and verification never raises.
BCRYPT_MAX_BYTES = 72


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")
    if len(raw) > BCRYPT_MAX_BYTES:
        raise ValueError(f"password is longer than {BCRYPT_MAX_BYTES} bytes")
    return bcrypt.hashpw(raw, bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode())
    except (ValueError, TypeError):
        return False   # over-long password or a malformed stored hash: simply not a match


def create_token(user_id: str, token_version: int = 0) -> str:
    """`tv` is the user's token_version at signing time. Raising the stored version (password change,
    "log out everywhere", deletion) makes every older token invalid at once."""
    s = get_settings()
    exp = datetime.now(timezone.utc) + timedelta(minutes=s.jwt_expire_minutes)
    return jwt.encode({"sub": user_id, "tv": token_version, "exp": exp}, s.jwt_secret, algorithm="HS256")


async def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    """401 only when the token itself is missing, invalid, expired or for a deleted user.
    A database outage is 503, so the browser keeps its token instead of logging the user out."""
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = jwt.decode(creds.credentials, get_settings().jwt_secret, algorithms=["HS256"])
        user_id = ObjectId(payload["sub"])
        token_version = int(payload.get("tv", 0))
    except Exception:  # noqa: BLE001 - any decoding problem means "not a valid token"
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    try:
        user = await get_db().users.find_one({"_id": user_id})
    except PyMongoError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The database is unavailable. Please try again shortly.",
                            headers={"Retry-After": "10"})
    if not user or user.get("token_version", 0) != token_version:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    return user
