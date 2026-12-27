"""Notices by email for the people who use the app: the switch and the words.

Off unless ``SORT_TESTER_EMAIL_NOTICES`` says who may ask for them:
``everyone``, or the tags of a few accounts, separated by commas, for a
rehearsal. It also needs the key, a sender on a verified domain (the
service's own sender reaches only the owner) and the app's public address,
which the link to stop is made of.
"""
import os
import re
from dataclasses import dataclass, field

from backend import email_page
from backend.owner_email import FROM_ENV_VAR, KEY_ENV_VAR

WHO_ENV_VAR = "SORT_TESTER_EMAIL_NOTICES"
EVERYONE = "everyone"
# how many notices may leave in any 24 hours. The service's free plan has 100
# a day; the rest is for codes and for the owner's own notices.
LIMIT_ENV_VAR = "SORT_TESTER_EMAIL_DAILY_LIMIT"
DEFAULT_LIMIT = 80

CODE_SUBJECT = "Your Sort Quiz code"
CODE_TEXT = """\
Your code is {code}. It works for 10 minutes.
Type it in Sort Quiz: Settings, Email notices.
If you did not ask for it, ignore this email.

Tu código es {code}. Vale 10 minutos.
Escríbelo en Sort Quiz: Ajustes, Avisos por email.
Si no lo pediste, ignora este email.
"""


def code_page(settings: "Settings", code: str) -> str:
    """The same words as ``CODE_TEXT``, in the app's looks."""
    return email_page.page(
        settings.app_url,
        email_page.title("Your code")
        + email_page.code_box(code)
        + email_page.paragraph("It works for 10 minutes. Type it in Sort Quiz: Settings, Email notices.")
        + email_page.paragraph("Vale 10 minutos. Escríbelo en Sort Quiz: Ajustes, Avisos por email.",
                               lang="es"),
        first_words=f"Your code is {code}. Tu código es {code}.",
        under=email_page.small("If you did not ask for it, ignore this email.", lang="en")
        + email_page.small("Si no lo pediste, ignora este email.", lang="es"),
    )


@dataclass(frozen=True)
class Settings:
    key: str = field(repr=False)
    sender: str
    app_url: str
    # None is everyone
    tags: frozenset[str] | None
    daily_limit: int = DEFAULT_LIMIT

    def allows(self, account: dict) -> bool:
        return self.tags is None or account["tag"] in self.tags


def settings_from_environment() -> Settings | None:
    who, key, sender, app_url = (
        os.environ.get(name, "").strip()
        for name in (WHO_ENV_VAR, KEY_ENV_VAR, FROM_ENV_VAR, "SORT_TESTER_APP_ORIGIN")
    )
    if not (who and key and sender and app_url):
        return None
    tags = None if who.lower() == EVERYONE else frozenset(
        tag.strip().lstrip("#").upper() for tag in who.split(",") if tag.strip()
    )
    typed = os.environ.get(LIMIT_ENV_VAR, "").strip()
    # a typing mistake keeps the safe number
    limit = int(typed) if re.fullmatch(r"[0-9]{1,6}", typed) else DEFAULT_LIMIT
    return Settings(key, sender, app_url, tags, limit)


def stop_url(settings: Settings, token: str) -> str:
    return f"{settings.app_url.rstrip('/')}/stop-emails/{token}"
