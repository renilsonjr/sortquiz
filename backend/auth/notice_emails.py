"""Who gets a notice by email, and what became of each one.

Nothing here sends: backend/notice_sender.py takes one delivery at a time
from ``claim`` and gives the answer back to ``finish``. Counts are for the
owner; no address is ever returned except to the sender.

Never twice to the same person: the delivery is marked before the call, and
its id goes along as the service's idempotency key, which the service honours
for a day. After that a delivery nobody got an answer for is a failure: a
missing email is better than a repeated one.
"""
from datetime import timedelta

from backend.auth.email_subscriptions import NOTICE_KINDS
from backend.db import migrate

MAX_TRIES = 3
DAY = timedelta(hours=24)
# a delivery is not retried once its key is about to be forgotten
KEY_LASTS = timedelta(hours=23)
# after a try, and until it is answered, the whole queue waits this long
REST = timedelta(minutes=15)
# news this old is not news: it does not leave after a long stop
STALE = timedelta(days=3)
KEEP = timedelta(days=30)
# the service will answer these the same way every time
PERMANENT = ("HTTP 400", "HTTP 409", "HTTP 422")
NO_ROOM = "HTTP 429"

# asked for this kind, may read this audience, and is in the rehearsal if
# there is one. The placeholders: kind, audience, tags, tags. The kind is a
# value like the others, never part of the query's own words.
_WANTS = (
    " s.address IS NOT NULL AND a.deleted_at IS NULL"
    " AND CASE %s WHEN 'work_schedule' THEN s.work_schedule"
    " WHEN 'sort_changes' THEN s.sort_changes WHEN 'training' THEN s.training"
    " WHEN 'news' THEN s.news ELSE false END"
    " AND (%s = 'everyone' OR a.supervisor_status = 'approved')"
    " AND (%s::text[] IS NULL OR a.tag = ANY(%s::text[]))"
)


def _wants(kind: str, audience: str, tags) -> tuple:
    """The values for ``_WANTS``."""
    if kind not in NOTICE_KINDS:
        raise ValueError("unknown kind")
    named = None if tags is None else sorted(tags)
    return (kind, audience, named, named)


def _count(conn, query: str, values=()) -> int:
    return migrate.fetch_one(conn, f"SELECT count(*) AS n FROM {query}", values)["n"]


def used_by_challenges(conn, now) -> int:
    """Emails about a duel challenge (backend/versus/invite_emails.py)."""
    return _count(conn, "versus_invites WHERE emailed_at > %s", (now - DAY,))


def used(conn, now) -> int:
    """What left in the last 24 hours, of the one limit they all share."""
    notices = _count(conn, "email_deliveries WHERE first_tried_at > %s", (now - DAY,))
    return notices + used_by_challenges(conn, now)


def forecast(conn, *, kind: str, audience: str, tags, limit: int, now) -> dict:
    """How many people, and how many of them today."""
    values = _wants(kind, audience, tags)
    people = migrate.fetch_one(
        conn,
        "SELECT count(DISTINCT lower(s.address)) AS n FROM email_subscriptions s"
        " JOIN accounts a ON a.id = s.account_id WHERE" + _WANTS,
        values,
    )["n"]
    ahead = _count(conn, "email_deliveries WHERE state = 'waiting' AND first_tried_at IS NULL")
    today = min(people, max(0, limit - used(conn, now) - ahead))
    return {"people": people, "today": today, "later": people - today}


def already_posted(conn, ticket) -> dict | None:
    """The send made with this ticket, if there is one. Holds the ticket until
    the transaction ends, so two presses cannot both find none."""
    migrate.fetch_one(
        conn, "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0)) AS held", (str(ticket),)
    )
    return migrate.fetch_one(conn, "SELECT notice_id FROM email_sends WHERE id = %s", (ticket,))


def queue(conn, ticket, notice: dict, *, kind: str, tags, now) -> None:
    """One row per person; two accounts with one address are one person."""
    values = _wants(kind, notice["audience"], tags)
    migrate.execute(
        conn,
        "INSERT INTO email_sends (id, notice_id, kind, audience, title, body, created_at)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (ticket, notice["id"], kind, notice["audience"], notice["title"], notice["body"], now),
    )
    migrate.execute(
        conn,
        "INSERT INTO email_deliveries (send_id, account_id)"
        " SELECT %s, who.account_id FROM (SELECT DISTINCT ON (lower(s.address)) s.account_id"
        " FROM email_subscriptions s JOIN accounts a ON a.id = s.account_id WHERE" + _WANTS
        + " ORDER BY lower(s.address), s.confirmed_at) who",
        (ticket, *values),
    )


def counts(conn) -> dict[str, dict]:
    """For each notice sent by email: how many the service accepted, how many
    failed and how many have not left."""
    rows = migrate.fetch_all(
        conn,
        "SELECT s.notice_id, count(d.id) FILTER (WHERE d.state = 'sent') AS sent,"
        " count(d.id) FILTER (WHERE d.state = 'failed') AS failed,"
        " count(d.id) FILTER (WHERE d.state = 'waiting') AS waiting"
        " FROM email_sends s LEFT JOIN email_deliveries d ON d.send_id = s.id"
        " WHERE s.notice_id IS NOT NULL GROUP BY s.notice_id",
    )
    return {str(row.pop("notice_id")): dict(row) for row in rows}


def cancel(conn, notice_id) -> None:
    """What has not left stays. One already on its way still counts as sent."""
    migrate.execute(
        conn,
        "UPDATE email_deliveries SET state = 'dropped' WHERE state = 'waiting'"
        " AND send_id IN (SELECT id FROM email_sends WHERE notice_id = %s)",
        (notice_id,),
    )


def claim(conn, *, tags, limit: int, now) -> dict | None:
    """The next email to send, marked as tried, or None. Commit before sending."""
    migrate.execute(
        conn,
        "UPDATE email_deliveries SET state = 'failed' WHERE state = 'waiting'"
        " AND (first_tried_at < %s OR (tries >= %s AND next_try_at <= %s))",
        (now - KEY_LASTS, MAX_TRIES, now),
    )
    migrate.execute(
        conn,
        "UPDATE email_deliveries d SET state = 'dropped' FROM email_sends s"
        " WHERE s.id = d.send_id AND d.state = 'waiting' AND s.created_at < %s",
        (now - STALE,),
    )
    # one try without an answer yet, or one that failed: nobody else goes now.
    # It also keeps a second server process from sending the same email.
    if _count(conn, "email_deliveries WHERE state = 'waiting' AND next_try_at > %s", (now,)):
        return None
    full = used(conn, now) >= limit
    while True:
        row = migrate.fetch_one(
            conn,
            "SELECT d.id, d.send_id, d.account_id, s.kind, s.audience, s.title, s.body"
            " FROM email_deliveries d JOIN email_sends s ON s.id = d.send_id"
            " WHERE d.state = 'waiting'" + (" AND d.first_tried_at IS NOT NULL" if full else "")
            + " ORDER BY d.first_tried_at NULLS LAST, s.created_at, d.id"
            " LIMIT 1 FOR UPDATE OF d SKIP LOCKED",
        )
        if row is None:
            return None
        values = _wants(row["kind"], row["audience"], tags)
        # asked again now: somebody may have turned the emails off, or stopped
        # being a supervisor, or taken an address this notice already went to
        person = migrate.fetch_one(
            conn,
            "SELECT s.address, s.stop_token FROM email_subscriptions s"
            " JOIN accounts a ON a.id = s.account_id WHERE" + _WANTS
            + " AND s.account_id = %s AND NOT EXISTS (SELECT 1 FROM email_deliveries other"
            " JOIN email_subscriptions o ON o.account_id = other.account_id"
            " WHERE other.send_id = %s AND other.state = 'sent'"
            " AND lower(o.address) = lower(s.address))",
            (*values, row["account_id"], row["send_id"]),
        )
        if person is None:
            migrate.execute(
                conn, "UPDATE email_deliveries SET state = 'dropped' WHERE id = %s", (row["id"],)
            )
            continue
        tried = migrate.fetch_one(
            conn,
            "UPDATE email_deliveries SET tries = tries + 1, next_try_at = %s,"
            " first_tried_at = COALESCE(first_tried_at, %s) WHERE id = %s RETURNING tries",
            (now + REST, now, row["id"]),
        )
        return {**row, **person, "tries": tried["tries"]}


def finish(conn, delivery: dict, reason: str | None) -> bool:
    """Write down the answer. True when the next one may go right away."""
    if reason is None:
        # true even if it was cancelled in the meantime: it did leave
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET state = 'sent', next_try_at = NULL WHERE id = %s",
            (delivery["id"],),
        )
        return True
    if reason == NO_ROOM:
        # refused before anything was sent, so this was not a try
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET tries = tries - 1,"
            " first_tried_at = CASE WHEN tries = 1 THEN NULL ELSE first_tried_at END"
            " WHERE id = %s AND state = 'waiting'",
            (delivery["id"],),
        )
        return False
    permanent = reason in PERMANENT
    if permanent or delivery["tries"] >= MAX_TRIES:
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET state = 'failed' WHERE id = %s AND state = 'waiting'",
            (delivery["id"],),
        )
    return permanent


def forget_account(conn, account_id) -> None:
    migrate.execute(conn, "DELETE FROM email_deliveries WHERE account_id = %s", (account_id,))


def purge_old(conn, *, clock) -> None:
    migrate.execute(conn, "DELETE FROM email_sends WHERE created_at < %s", (clock.now() - KEEP,))
