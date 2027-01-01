"""Sends the password reset email through Brevo's web API.

Render's free plan blocks the normal mail ports (SMTP), so the email goes out as an HTTPS request. Needs three
settings: BREVO_API_KEY, MAIL_FROM (an address confirmed at Brevo) and APP_URL (the website's address).
Without them password reset is switched off and the sign-in page doesn't offer it.
"""
import json
import logging
import urllib.request

from .config import get_settings

log = logging.getLogger("formfit.mail")
BREVO_URL = "https://api.brevo.com/v3/smtp/email"


def ready() -> bool:
    s = get_settings()
    return bool(s.brevo_api_key and s.mail_from and s.app_url)


def reset_link(token: str) -> str:
    """The token stands behind a '#': browsers never send that part to a server, so it can't end up in any log.
    The address comes from our own settings, never from the request, which an attacker could forge."""
    return f"{get_settings().app_url.rstrip('/')}/reset-password#{token}"


def send_reset(to: str, token: str, minutes: int) -> bool:
    """Runs after the response was sent. Problems are logged without the address, the link or the key."""
    s = get_settings()
    body = {
        "sender": {"name": s.app_name, "email": s.mail_from},
        "to": [{"email": to}],
        "subject": "Choose a new FormFit password",
        "textContent": f"Someone asked for a new password for your FormFit account.\n\n"
                       f"Open this link within {minutes} minutes to choose one:\n{reset_link(token)}\n\n"
                       f"Wasn't it you? Then ignore this email. Your password stays the same.\n",
    }
    req = urllib.request.Request(BREVO_URL, json.dumps(body).encode(), method="POST", headers={
        "api-key": s.brevo_api_key, "Content-Type": "application/json", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15):
            return True
    except Exception as e:  # noqa: BLE001 - whatever went wrong, the server must keep running
        log.error("could not send the reset email (%s %s)", type(e).__name__, getattr(e, "code", ""))
        return False
