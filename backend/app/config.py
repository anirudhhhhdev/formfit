import logging
import secrets
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

log = logging.getLogger("formfit.config")

PLACEHOLDER_SECRETS = {"", "change-me-in-production", "replace-with-a-long-random-string", "secret", "changeme"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "FormFit"
    env: str = "development"            # development | production
    log_level: str = "INFO"
    mongo_uri: str = "mongodb://127.0.0.1:27017"
    mongo_db: str = "formfit"
    jwt_secret: str = ""
    jwt_expire_minutes: int = 60 * 24 * 7
    model_path: str = "ml/artifacts/form_model.joblib"
    max_reps_per_session: int = 500
    max_body_bytes: int = 1_000_000
    login_max_failures: int = 10        # per email + client IP ...
    login_window_seconds: int = 900     # ... within this window
    login_email_free_failures: int = 10       # per email (any IP): failures before the delay starts
    login_email_max_delay_seconds: int = 30   # the per-email delay doubles per failure up to this
    ratelimit_max_keys: int = 10_000          # bound on keys held by each in-memory limiter
    # how many proxies in front of the app append to X-Forwarded-For (0 = trust none; Render = 1).
    # See app/clientip.py: only the entries those proxies added are used, never the leftmost.
    trusted_proxy_hops: int = 0
    register_limit_per_hour: int = 5          # new accounts per client IP per hour
    session_writes_per_hour: int = 60         # POST /api/sessions and .../finish, per user per hour
    session_writes_per_ip_hour: int = 300     # the same, per client IP per hour
    demo_sessions_per_hour: int = 20          # new sessions on the shared public demo account
    rep_batches_per_hour: int = 1500          # POST /api/sessions/{id}/reps, per user per hour
    # password reset by email (app/mailer.py); switched off while one of the first three is empty
    brevo_api_key: str = ""
    mail_from: str = ""
    app_url: str = ""
    reset_minutes: int = 30                   # how long a reset link works
    reset_emails_per_hour: int = 3            # per email address
    reset_requests_per_ip_hour: int = 20      # asking for a link or using one, per client IP
    stale_session_hours: int = 6        # active sessions older than this are marked abandoned
    cors_origins: str = "http://localhost:5175,http://127.0.0.1:5175"


def _check_secret(s: Settings) -> Settings:
    weak = s.jwt_secret in PLACEHOLDER_SECRETS or len(s.jwt_secret) < 32
    if not weak:
        return s
    if s.env.lower() != "development":
        raise RuntimeError(
            "JWT_SECRET is missing or a placeholder. Generate one with "
            "`python -c \"import secrets; print(secrets.token_urlsafe(48))\"` and set it in backend/.env")
    log.warning("JWT_SECRET is missing/weak; using an ephemeral random secret (ENV=development). "
                "Tokens will stop working when the server restarts.")
    s.jwt_secret = secrets.token_urlsafe(48)
    return s


@lru_cache
def get_settings() -> Settings:
    return _check_secret(Settings())
