"""An email to the owner when something new waits in the app.

The same counts as the red numbers (backend/auth/owner_news.py), looked at
once a minute by one thread of the server. The email says how many and of
what: no name, no tag and nothing anybody wrote leaves the app.

Off unless both ``SORT_TESTER_RESEND_API_KEY`` and ``SORT_TESTER_OWNER_EMAIL``
are set, so development and tests send nothing. The address lives only there:
the repository is public and the database has no emails.

At most one email in fifteen minutes, which also keeps a busy day under the
100 a day of the email service's free plan. What the owner reads in the app
before the email goes out is not in it. A failure is logged and tried again
fifteen minutes later; it never reaches a player.
"""
import logging
import os
import re
import threading
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from psycopg.types.json import Jsonb

from backend import email_page, mailer
from backend.auth import owner_news
from backend.db import migrate
from backend.ranked import chart_changes
from backend.routers import deps

logger = logging.getLogger(__name__)

KEY_ENV_VAR = "SORT_TESTER_RESEND_API_KEY"
ADDRESS_ENV_VAR = "SORT_TESTER_OWNER_EMAIL"
FROM_ENV_VAR = "SORT_TESTER_EMAIL_FROM"
# The service's own sender. It delivers only to the address of the account
# that owns the key, which is all this needs; a verified domain replaces it.
DEFAULT_FROM = "Sort Quiz <onboarding@resend.dev>"

EVERY_SECONDS = 60.0
APART = timedelta(minutes=15)

# one and many, in the order the email lists them
WORDS = {
    "photos": ("profile photo to approve", "profile photos to approve"),
    "changes": ("temporary change to answer", "temporary changes to answer"),
    "supervisors": ("supervisor request", "supervisor requests"),
    "messages": ("recovery message", "recovery messages"),
    "cases": ("case to review", "cases to review"),
    "ties": ("prize tie to decide", "prize ties to decide"),
    "accounts": ("new account", "new accounts"),
    "social": ("new post or reply in Sort Social", "new posts or replies in Sort Social"),
    "feedback": ("new answer in Feedback", "new answers in Feedback"),
}


@dataclass(frozen=True)
class Settings:
    key: str = field(repr=False)
    address: str = field(repr=False)
    sender: str = DEFAULT_FROM
    app_url: str = ""


def settings_from_environment() -> Settings | None:
    """None when the notices are off. A value that cannot work turns them off
    with a warning: a typing mistake here must not stop the app."""
    key = os.environ.get(KEY_ENV_VAR, "").strip()
    address = os.environ.get(ADDRESS_ENV_VAR, "").strip()
    if not key and not address:
        return None
    if not re.fullmatch(r"[\x21-\x7e]+", key) or not re.fullmatch(r"[^@\s,<>]+@[^@\s,<>]+", address):
        logger.warning("owner email notices are off: %s or %s is missing or malformed",
                       KEY_ENV_VAR, ADDRESS_ENV_VAR)
        return None
    return Settings(
        key, address,
        os.environ.get(FROM_ENV_VAR, "").strip() or DEFAULT_FROM,
        os.environ.get("SORT_TESTER_APP_ORIGIN", "").strip(),
    )


@dataclass(frozen=True)
class Plan:
    fresh: dict[str, int]
    counts: dict[str, int]
    first: bool


def plan(conn, now: datetime) -> Plan | None:
    """What to send now, or None. Claims the turn, so a second server process
    looking at the same moment sends nothing. Commits."""
    row = migrate.fetch_one(
        conn, "SELECT known, attempted_at, sent_at FROM owner_email_state FOR UPDATE SKIP LOCKED"
    )
    owner = migrate.fetch_one(
        conn, "SELECT id FROM accounts WHERE is_owner AND deleted_at IS NULL"
    )
    if row is None or owner is None:
        conn.rollback()
        return None
    counts = owner_news.counts(conn, owner["id"], chart_changes.today(conn, now))
    # What was answered since is no longer known, so the next one is new. One
    # answered and one arrived within the same minute look like no change;
    # the red number in the app still shows it.
    known = {tool: min(row["known"].get(tool, 0), n) for tool, n in counts.items()}
    fresh = {tool: n - known[tool] for tool, n in counts.items() if n > known[tool]}
    first = row["sent_at"] is None
    rested = row["attempted_at"] is None or now - row["attempted_at"] >= APART
    ready = rested and (first or bool(fresh))
    if ready or known != row["known"]:
        migrate.execute(
            conn,
            "UPDATE owner_email_state SET known = %s, attempted_at = %s",
            (Jsonb(known), now if ready else row["attempted_at"]),
        )
    conn.commit()
    return Plan(fresh, counts, first) if ready else None


def confirm(conn, told: Plan, now: datetime) -> None:
    migrate.execute(
        conn, "UPDATE owner_email_state SET known = %s, sent_at = %s", (Jsonb(told.counts), now)
    )
    conn.commit()


def message(told: Plan, app_url: str) -> tuple[str, str, str]:
    """The subject, the text and the page."""
    found = [
        (told.fresh[tool], many if told.fresh[tool] > 1 else one)
        for tool, (one, many) in WORDS.items() if tool in told.fresh
    ]
    total = sum(told.fresh.values())
    subject = f"Sort Quiz: {total} new" if total else "Sort Quiz: email notices are on"
    hello = ("You get an email when something new waits for you, at most every 15 minutes."
             if told.first else "")
    parts = []
    if hello:
        parts.append(f"Email notices are on. {hello}")
    if found:
        parts.append("New in Sort Quiz:\n" + "\n".join(f"- {n} {words}" for n, words in found))
    parts.append(f"Open the app to see it: {app_url}" if app_url else "Open the app to see it.")
    page = email_page.page(
        app_url,
        email_page.label("Owner tools")
        + email_page.title(f"{total} new for you" if total else "Email notices are on")
        + (email_page.paragraph(hello) if hello else "")
        + (email_page.rows(found) if found else ""),
        first_words=", ".join(f"{n} {words}" for n, words in found) or hello,
    )
    return subject, "\n\n".join(parts) + "\n", page


def send(settings: Settings, subject: str, text: str, page: str) -> bool:
    """True when the service accepted the email. Never raises, and logs
    neither the key nor the address."""
    reason = mailer.send(settings.key, settings.sender, settings.address, subject, text,
                         html=page)
    if reason:
        logger.warning("owner email failed: %s", reason)
    return reason is None


def tick(settings: Settings, *, connection=deps.db_connection, sender=send) -> bool:
    """One look. The database connection is given back while the email is on
    its way. True when an email was accepted."""
    with connection() as conn:
        told = plan(conn, deps.CLOCK.now())
    if told is None or not sender(settings, *message(told, settings.app_url)):
        return False
    with connection() as conn:
        confirm(conn, told, deps.CLOCK.now())
    return True


class Notifier:
    """The thread. Started and stopped with the server."""

    def __init__(self, settings: Settings, *, every: float = EVERY_SECONDS, look=tick,
                 name: str = "owner email"):
        self._settings = settings
        self._every = every
        self._look = look
        self._name = name
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name=name.replace(" ", "-"), daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=2)

    def _run(self) -> None:
        failing = False
        while not self._stop.wait(self._every):
            try:
                self._look(self._settings)
                failing = False
            except Exception as error:  # noqa: BLE001 - the thread outlives any one failure
                # once, not every minute, while the same trouble lasts
                if not failing:
                    logger.warning("%s check failed: %s", self._name, type(error).__name__)
                failing = True
