"""An email to a player who is challenged while the app is closed.

Off with every other email (backend/email_notices.py), and off for each
person until they tick it. Whoever challenged is never told whether one left.

- **Only while it can still be taken**, and only to somebody whose phone has
  not asked the server for anything in a while: with the app open the card on
  Home says the same thing sooner.
- **Never twice.** The invitation is marked before the call. There is no
  second try: by then the five minutes would be over.
- **Never a rematch**, and never from somebody the player stopped.
"""
import logging
from datetime import timedelta

from backend import email_notices, mailer, notice_sender
from backend.auth import notice_emails
from backend.db import migrate
from backend.routers import deps
from backend.versus import invites, rooms

logger = logging.getLogger(__name__)

# how often the thread looks, in seconds: a challenge lasts five minutes
EVERY_SECONDS = 20.0
# Home and Versus ask every fifteen seconds; three missed is a closed app
AWAY = timedelta(seconds=45)
PER_DAY = 3
PER_LOOK = 10

_GAMES = {"quiz": ("Quiz duel", "Duelo de quiz"), "handler": ("Handler duel", "Duelo de Handler")}


def share(limit: int) -> int:
    """How many of the day's emails challenges may use: 30 of the 80."""
    return limit * 3 // 8


def claim(conn, *, tags, limit: int, now) -> dict | None:
    """The next challenge to email, marked as sent, or None. Commit before
    sending."""
    # one at a time in every process, so the counts below hold
    migrate.fetch_one(conn, "SELECT pg_advisory_xact_lock(677) AS held")
    if (notice_emails.used_by_challenges(conn, now) >= share(limit)
            or notice_emails.used(conn, now) >= limit):
        return None
    return migrate.fetch_one(
        conn,
        f"""
        UPDATE versus_invites SET emailed_at = %(now)s
          FROM (
            SELECT i.id, s.address, s.stop_token, a.username
              FROM versus_invites i
              JOIN versus_rooms r ON r.id = i.room_id
              JOIN email_subscriptions s ON s.account_id = i.to_account_id
              JOIN accounts a ON a.id = i.from_account_id
              JOIN accounts mine ON mine.id = i.to_account_id
             WHERE i.created_at > %(since)s AND i.emailed_at IS NULL AND NOT i.rematch
               AND {invites.OPEN} AND {invites.WELCOME}
               AND s.address IS NOT NULL AND s.duels AND mine.deleted_at IS NULL
               AND (%(tags)s::text[] IS NULL OR mine.tag = ANY(%(tags)s::text[]))
               AND NOT EXISTS (SELECT 1 FROM sessions here
                                WHERE here.account_id = i.to_account_id
                                  AND here.revoked_at IS NULL AND here.last_seen_at > %(away)s)
               AND (SELECT COUNT(*) FROM versus_invites today
                     WHERE today.to_account_id = i.to_account_id
                       AND today.emailed_at >= %(day)s) < %(per_day)s
             ORDER BY i.created_at
             LIMIT 1
          ) next
         WHERE versus_invites.id = next.id
        RETURNING versus_invites.id, versus_invites.game, versus_invites.created_at,
                  next.address, next.stop_token, next.username
        """,
        {"now": now, "since": now - rooms.ROOM_TTL, "away": now - AWAY,
         "tags": None if tags is None else sorted(tags),
         "day": invites.day_start(now), "per_day": PER_DAY},
    )


def words(challenge: dict) -> tuple[str, str, str]:
    """(title, English, Spanish)."""
    name = challenge["username"]
    english, spanish = _GAMES[challenge["game"]]
    at = challenge["created_at"].astimezone(invites.EASTERN).strftime("%I:%M %p").lstrip("0")
    return (
        f"{name} challenged you",
        f"A {english}, at {at}. A challenge waits 5 minutes. If it is over when you open the"
        " app, you can challenge back.",
        f"{name} te desafió a un {spanish}, a las {at}. El desafío espera 5 minutos. Si ya"
        " terminó cuando abras la app, puedes devolver el desafío.",
    )


def look(settings: email_notices.Settings, *, connection=deps.db_connection) -> int:
    """Email who has a challenge waiting. The database connection is given
    back while each email is on its way. Returns how many were accepted."""
    accepted = 0
    for _ in range(PER_LOOK):
        with connection() as conn:
            one = claim(conn, tags=settings.tags, limit=settings.daily_limit, now=deps.CLOCK.now())
            conn.commit()
        if one is None:
            break
        title, english, spanish = words(one)
        text, html, headers = notice_sender.written(
            settings, "duels", title, english, one["stop_token"], spanish=spanish)
        reason = mailer.send(settings.key, settings.sender, one["address"], title, text,
                             html=html, headers=headers, once=f"duel/{one['id']}")
        if reason:
            # the reason only: neither the address nor the players
            logger.warning("duel email not sent: %s", reason)
            break
        accepted += 1
    return accepted
