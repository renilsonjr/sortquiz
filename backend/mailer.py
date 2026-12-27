"""Hand one email to the email service (Resend). Who and why is the caller's.

Never raises, and never logs: the service's answer can repeat the address and
an exception can carry the key, so the caller gets only a short reason.
"""
import json
import urllib.error
import urllib.request

API_URL = "https://api.resend.com/emails"
_TIMEOUT_SECONDS = 10


def send(key: str, sender: str, to: str, subject: str, text: str, *, html: str | None = None,
         headers: dict[str, str] | None = None, once: str | None = None) -> str | None:
    """None when the service accepted the email, else why not. With *once*,
    the same email handed over again within a day is not sent again."""
    email = {"from": sender, "to": [to], "subject": subject, "text": text}
    if html:
        email["html"] = html
    if headers:
        email["headers"] = headers
    try:
        request = urllib.request.Request(
            API_URL,
            data=json.dumps(email).encode(),
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
                "User-Agent": "sort-quiz",
                **({"Idempotency-Key": once} if once else {}),
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=_TIMEOUT_SECONDS):
            return None
    except urllib.error.HTTPError as error:
        error.close()
        return f"HTTP {error.code}"
    except Exception as error:  # noqa: BLE001 - no detail: it could carry the key
        return type(error).__name__
