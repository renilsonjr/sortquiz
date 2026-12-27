"""The chat inside Sort Social: one room, supervisors and the owner (#667).

The members are the ones Sort Social already has, asked of the same rule, so
nobody can be in one and out of the other. What a member wrote is shown only
while they are a member, as with their posts.

* Text only, up to 300 characters. The page escapes it.
* The author removes their own message. The owner removes any.
* A message goes thirty days after it was written.

The phone asks for the newest page every few seconds. It asks for the whole
page and not only for what is new, so a message somebody removed leaves the
other phones too.
"""
from datetime import timedelta
from uuid import UUID

from backend.auth.social import MEMBER, SocialError, require_member, tidy
from backend.db import migrate

MESSAGE_MAX = 300
PER_MINUTE = 10
PER_DAY = 200
PAGE = 50
RETENTION_DAYS = 30

_COLUMNS = (
    "m.id, m.body, m.created_at, m.client_key, a.username AS author, a.avatar AS author_avatar,"
    " a.is_owner AS author_is_owner, (m.author_account_id = %(me)s) AS mine"
)
_FROM = " FROM social_messages m JOIN accounts a ON a.id = m.author_account_id"


def _with_powers(row: dict, owner: bool) -> dict:
    row["can_remove"] = bool(row["mine"] or owner)
    return row


def page(conn, account_id, *, before: int | None = None) -> dict:
    """The newest messages, or the ones just older than ``before``, oldest
    first. ``more`` says whether something older is left."""
    owner = require_member(conn, account_id)
    params = {"me": account_id, "limit": PAGE + 1, "before": before}
    older = "" if before is None else " AND m.id < %(before)s"
    rows = migrate.fetch_all(
        conn,
        f"SELECT {_COLUMNS}{_FROM} WHERE {MEMBER}{older} ORDER BY m.id DESC LIMIT %(limit)s",
        params,
    )
    shown = [_with_powers(row, owner) for row in reversed(rows[:PAGE])]
    return {"messages": shown, "more": len(rows) > PAGE}


def send(conn, account_id, *, body: str, client_key: UUID) -> dict:
    """Write a message. The same ``client_key`` from the same person is the
    same message: it is answered again, never written again."""
    owner = require_member(conn, account_id)
    body = tidy(body, MESSAGE_MAX, "message")
    # one at a time per person, so the limits below count what is really there
    migrate.fetch_one(conn, "SELECT id FROM accounts WHERE id = %s FOR UPDATE", (account_id,))
    sent = _by_key(conn, account_id, client_key)
    if sent is None:
        recent = migrate.fetch_one(
            conn,
            "SELECT count(*) AS day,"
            " count(*) FILTER (WHERE created_at > now() - interval '1 minute') AS minute"
            " FROM social_messages"
            " WHERE author_account_id = %s AND created_at > now() - interval '1 day'",
            (account_id,),
        )
        if recent["day"] >= PER_DAY:
            raise SocialError("That is a lot of messages for one day. Try again tomorrow.")
        if recent["minute"] >= PER_MINUTE:
            raise SocialError("That is a lot of messages at once. Wait a minute.")
        migrate.execute(
            conn,
            "INSERT INTO social_messages (author_account_id, client_key, body) VALUES (%s, %s, %s)",
            (account_id, client_key, body),
        )
        sent = _by_key(conn, account_id, client_key)
    return _with_powers(sent, owner)


def _by_key(conn, account_id, client_key: UUID) -> dict | None:
    return migrate.fetch_one(
        conn,
        f"SELECT {_COLUMNS}{_FROM} WHERE m.author_account_id = %(me)s AND m.client_key = %(key)s",
        {"me": account_id, "key": client_key},
    )


def is_someone_elses(conn, message_id: int, account_id) -> bool:
    row = migrate.fetch_one(
        conn, "SELECT author_account_id FROM social_messages WHERE id = %s", (message_id,)
    )
    return row is not None and row["author_account_id"] != account_id


def remove(conn, account_id, message_id: int) -> None:
    owner = require_member(conn, account_id)
    row = migrate.fetch_one(
        conn, "SELECT author_account_id FROM social_messages WHERE id = %s FOR UPDATE", (message_id,)
    )
    if row is None:
        raise SocialError("That message is no longer here.", missing=True)
    if row["author_account_id"] != account_id and not owner:
        raise SocialError("Only the author or the owner removes a message.", forbidden=True)
    migrate.execute(conn, "DELETE FROM social_messages WHERE id = %s", (message_id,))


def mark_read(conn, account_id, message_id: int) -> None:
    """This member has seen the room up to here. Never moves back, and never
    past the newest message, so nobody can mute what is still to come."""
    require_member(conn, account_id)
    migrate.execute(
        conn,
        "INSERT INTO social_chat_reads (account_id, last_read_id)"
        " SELECT %(me)s, LEAST(%(id)s, coalesce(max(id), 0)) FROM social_messages"
        " ON CONFLICT (account_id) DO UPDATE"
        " SET last_read_id = GREATEST(social_chat_reads.last_read_id, EXCLUDED.last_read_id)",
        {"me": account_id, "id": message_id},
    )


def last_read(conn, account_id) -> int:
    row = migrate.fetch_one(
        conn, "SELECT last_read_id FROM social_chat_reads WHERE account_id = %s", (account_id,)
    )
    return 0 if row is None else row["last_read_id"]


def unread(conn, account_id) -> int:
    """How many messages from the others this member has not seen."""
    require_member(conn, account_id)
    return migrate.fetch_one(
        conn,
        f"SELECT count(*) AS n{_FROM} WHERE {MEMBER} AND m.author_account_id <> %(me)s"
        " AND m.id > %(read)s",
        {"me": account_id, "read": last_read(conn, account_id)},
    )["n"]


def purge_old(conn, *, clock) -> int:
    """Delete messages past the retention period. Committing is the caller's."""
    result = migrate.execute(
        conn,
        "DELETE FROM social_messages WHERE created_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
    return getattr(result, "rowcount", 0)
