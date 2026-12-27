"""Versus invitations: challenge a player from inside the app (#674).

An invitation is a Versus room kept for one player. The room does the work
it always did -- its five minutes, its two seats, its start -- and this
module decides who may be asked, who sees it, and what taking it does.

Three rules shape it:

- **Who stopped you is never said.** An invitation to somebody who turned
  them off, or stopped this player, is made like any other and is simply
  not shown. It runs out, exactly like one nobody answered.
- **Two players who challenge each other meet in one room.** Asking
  somebody whose own invitation is waiting for you takes theirs.
- **Players are named by username.** No account id leaves the server.
"""
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from backend.db import migrate
from backend.versus import leaderboard, rooms

# A rematch is asked for on the result screen, where the other player is
# looking: a minute, not five.
REMATCH_TTL = timedelta(minutes=1)

PER_HOUR = 10
# Invitations to one player in one day that did not get a yes.
PER_PERSON = 3
# The day turns at midnight where the building is.
EASTERN = ZoneInfo("America/New_York")

RETENTION_DAYS = 7

RECENT_SHOWN = 5
TOP_SHOWN = 5

# An invitation that can still be taken: unanswered, and its room waiting.
OPEN = "i.answer IS NULL AND r.state = 'waiting' AND r.expires_at > %(now)s"

# One this player lets in: *mine* is who was asked, *a* is who asks.
WELCOME = (
    "mine.duel_invites AND a.deleted_at IS NULL"
    " AND NOT EXISTS (SELECT 1 FROM versus_invite_stops s"
    " WHERE s.account_id = i.to_account_id AND s.stopped_account_id = i.from_account_id)"
)

class NoSuchPlayer(Exception):
    """No other player has that username."""


class InviteRefused(Exception):
    """Too many, to this player or altogether."""


class InviteGone(Exception):
    """It ran out, was answered, or was never this player's."""


def _lock(conn, *account_ids) -> None:
    """One at a time for each of these players, always taken in the same
    order: what makes two crossed challenges, two quick taps and the limits
    come out right."""
    for key in sorted(str(account_id) for account_id in account_ids):
        migrate.fetch_one(
            conn, "SELECT pg_advisory_xact_lock(hashtextextended(%s, 674)) AS held", (key,)
        )


def _player(conn, username: str, me) -> dict:
    row = migrate.fetch_one(
        conn,
        "SELECT id, username, tag, avatar FROM accounts"
        " WHERE username_lower = %s AND deleted_at IS NULL",
        (username.strip().lower(),),
    )
    if row is None or row["id"] == me:
        raise NoSuchPlayer("No player with that exact username.")
    return row


def day_start(now) -> datetime:
    return datetime.combine(now.astimezone(EASTERN).date(), time.min, tzinfo=EASTERN)


def _resting(conn, me, others, *, now) -> set:
    """Which of *others* this player has asked enough for today: three
    since the last yes."""
    if not others:
        return set()
    rows = migrate.fetch_all(
        conn,
        """
        SELECT i.to_account_id AS id
          FROM versus_invites i
         WHERE i.from_account_id = %(me)s AND i.to_account_id = ANY(%(others)s)
           AND i.created_at >= %(day)s AND i.answer IS DISTINCT FROM 'accepted'
           AND i.created_at > COALESCE((
                SELECT MAX(y.created_at) FROM versus_invites y
                 WHERE y.from_account_id = i.from_account_id
                   AND y.to_account_id = i.to_account_id AND y.answer = 'accepted'
               ), '-infinity')
         GROUP BY i.to_account_id
        HAVING COUNT(*) >= %(limit)s
        """,
        {"me": me, "others": list(others), "day": day_start(now), "limit": PER_PERSON},
    )
    return {row["id"] for row in rows}


def _shown(row, resting, **more) -> dict:
    return {
        "username": row["username"], "tag": row["tag"], "avatar": row["avatar"],
        "resting": row["id"] in resting, **more,
    }


def find(conn, me, username: str, *, now) -> dict:
    player = _player(conn, username, me)
    return _shown(player, _resting(conn, me, [player["id"]], now=now))


def people(conn, me, *, now) -> dict:
    """Who to challenge: the players last dueled, and the top of the board
    without the ones already listed."""
    recent = migrate.fetch_all(
        conn,
        """
        SELECT a.id, a.username, a.tag, a.avatar, d.duels
          FROM (SELECT CASE WHEN host_account_id = %(me)s THEN guest_account_id
                            ELSE host_account_id END AS id,
                       COUNT(*) AS duels, MAX(started_at) AS last
                  FROM versus_matches
                 WHERE (host_account_id = %(me)s OR guest_account_id = %(me)s)
                   AND state = 'finished'
                 GROUP BY 1) d
          JOIN accounts a ON a.id = d.id
         WHERE a.deleted_at IS NULL
         ORDER BY d.last DESC
         LIMIT %(shown)s
        """,
        {"me": me, "shown": RECENT_SHOWN},
    )
    season = leaderboard.newest_season(conn)
    listed = {row["id"] for row in recent} | {me}
    board = leaderboard.board(conn, season["id"]) if season is not None else []
    top = [
        {"id": row.account_id, "username": row.username, "tag": row.tag,
         "avatar": row.avatar, "wins": row.wins}
        for row in board if row.wins > 0 and row.account_id not in listed
    ][:TOP_SHOWN]
    resting = _resting(conn, me, [row["id"] for row in (*recent, *top)], now=now)
    return {
        "recent": [_shown(row, resting, duels=row["duels"]) for row in recent],
        "top": [_shown(row, resting, wins=row["wins"]) for row in top],
    }


def send(conn, me, username: str, game: str, *, rematch: bool, now) -> dict:
    """Challenge a player, and answer the room. When that player's own
    challenge is already waiting for this one, theirs is taken instead."""
    player = _player(conn, username, me)
    _lock(conn, me, player["id"])
    crossed = migrate.fetch_one(
        conn,
        "SELECT i.id FROM versus_invites i JOIN versus_rooms r ON r.id = i.room_id"
        f" WHERE i.from_account_id = %(them)s AND i.to_account_id = %(me)s AND {OPEN}",
        {"them": player["id"], "me": me, "now": now},
    )
    if crossed is not None:
        return _take(conn, crossed["id"], me, now=now)
    if _resting(conn, me, [player["id"]], now=now):
        raise InviteRefused("Invited 3 times today. Try tomorrow.")
    asked = migrate.fetch_one(
        conn,
        "SELECT COUNT(*) AS n FROM versus_invites WHERE from_account_id = %s AND created_at > %s",
        (me, now - timedelta(hours=1)),
    )
    if asked["n"] >= PER_HOUR:
        raise InviteRefused("Too many invitations. Try again later.")
    # Opening a room closes any earlier one, and with it an earlier
    # invitation: one open at a time.
    room = rooms.create(
        conn, me, game, now=now, reserved=True, ttl=REMATCH_TTL if rematch else rooms.ROOM_TTL
    )
    migrate.execute(
        conn,
        "INSERT INTO versus_invites (room_id, from_account_id, to_account_id, rematch, game, created_at)"
        " VALUES (%s, %s, %s, %s, %s, %s)",
        (room["id"], me, player["id"], rematch, game, now),
    )
    return rooms.read(conn, room["id"], me, now=now)


def waiting(conn, me, *, now) -> list[dict]:
    """The invitations this player can take now, newest first. The poll
    behind Home and Versus: one read, and nothing is written."""
    rows = migrate.fetch_all(
        conn,
        f"""
        SELECT i.id, i.rematch, r.game, r.expires_at, a.username, a.tag, a.avatar
          FROM versus_invites i
          JOIN versus_rooms r ON r.id = i.room_id
          JOIN accounts a ON a.id = i.from_account_id
          JOIN accounts mine ON mine.id = i.to_account_id
         WHERE i.to_account_id = %(me)s AND {OPEN}
           AND {WELCOME}
         ORDER BY i.created_at DESC
         LIMIT 5
        """,
        {"me": me, "now": now},
    )
    return [
        {
            "id": str(row["id"]),
            "from": {"username": row["username"], "tag": row["tag"], "avatar": row["avatar"]},
            "game": row["game"],
            "rematch": row["rematch"],
            "seconds_left": max(0, int((row["expires_at"] - now).total_seconds())),
        }
        for row in rows
    ]


# One that is over, today, and got no answer. A rematch is not one: it was
# asked on a result, to somebody who was looking.
_MISSED = (
    "i.to_account_id = %(me)s AND i.answer IS NULL AND NOT i.closed AND NOT i.rematch"
    " AND i.game IS NOT NULL AND i.created_at >= %(day)s"
    " AND NOT EXISTS (SELECT 1 FROM versus_rooms r"
    " WHERE r.id = i.room_id AND r.state = 'waiting' AND r.expires_at > %(now)s)"
)


def missed(conn, me, *, now) -> dict | None:
    """The last challenge this player did not see in time, until the day
    ends. Any later word between the two puts it away: a yes, a not now, or
    this player's own challenge back."""
    row = migrate.fetch_one(
        conn,
        f"""
        SELECT i.id, i.game, i.created_at, a.username, a.tag, a.avatar
          FROM versus_invites i
          JOIN accounts a ON a.id = i.from_account_id
          JOIN accounts mine ON mine.id = i.to_account_id
         WHERE {_MISSED} AND {WELCOME}
           AND NOT EXISTS (
                SELECT 1 FROM versus_invites later
                 WHERE later.created_at > i.created_at
                   AND ((later.from_account_id = i.from_account_id
                         AND later.to_account_id = i.to_account_id
                         AND later.answer IS NOT NULL)
                        OR (later.from_account_id = i.to_account_id
                            AND later.to_account_id = i.from_account_id)))
         ORDER BY i.created_at DESC
         LIMIT 1
        """,
        {"me": me, "now": now, "day": day_start(now)},
    )
    if row is None:
        return None
    return {
        "id": str(row["id"]),
        "from": {"username": row["username"], "tag": row["tag"], "avatar": row["avatar"]},
        "game": row["game"],
        "at": row["created_at"].isoformat(),
    }


def close_missed(conn, me, invite_id) -> None:
    """Put a missed one away, and the older ones behind it."""
    migrate.execute(
        conn,
        "UPDATE versus_invites SET closed = true WHERE to_account_id = %(me)s AND NOT closed"
        " AND created_at <= (SELECT created_at FROM versus_invites"
        " WHERE id = %(invite)s AND to_account_id = %(me)s)",
        {"me": me, "invite": invite_id},
    )


def accept(conn, me, invite_id, *, now) -> dict:
    row = migrate.fetch_one(
        conn,
        "SELECT from_account_id FROM versus_invites WHERE id = %s AND to_account_id = %s",
        (invite_id, me),
    )
    if row is None:
        raise InviteGone("That invitation is over.")
    _lock(conn, me, row["from_account_id"])
    return _take(conn, invite_id, me, now=now)


def _take(conn, invite_id, me, *, now) -> dict:
    """Sit down in the room, in one statement: only one tap can."""
    seated = migrate.fetch_one(
        conn,
        f"""
        UPDATE versus_rooms AS r
           SET guest_account_id = %(me)s, state = 'full', expires_at = %(until)s
          FROM versus_invites i
         WHERE i.id = %(invite)s AND i.room_id = r.id AND i.to_account_id = %(me)s AND {OPEN}
        RETURNING r.id
        """,
        # Both players get the whole five minutes to start, however late the
        # yes came.
        {"me": me, "invite": invite_id, "now": now, "until": now + rooms.ROOM_TTL},
    )
    if seated is None:
        raise InviteGone("That invitation is over.")
    migrate.execute(
        conn, "UPDATE versus_invites SET answer = 'accepted' WHERE id = %s", (invite_id,)
    )
    # Whatever this player had open is given up: they are in this one now.
    migrate.execute(
        conn,
        "UPDATE versus_rooms SET state = 'closed'"
        " WHERE host_account_id = %s AND state <> 'closed'",
        (me,),
    )
    return rooms.read(conn, seated["id"], me, now=now)


def decline(conn, me, invite_id) -> None:
    """Not now. Quiet when it is already over."""
    declined = migrate.fetch_one(
        conn,
        "UPDATE versus_invites SET answer = 'declined'"
        " WHERE id = %s AND to_account_id = %s AND answer IS NULL RETURNING room_id",
        (invite_id, me),
    )
    if declined is not None and declined["room_id"] is not None:
        migrate.execute(
            conn,
            "UPDATE versus_rooms SET state = 'closed' WHERE id = %s AND state = 'waiting'",
            (declined["room_id"],),
        )


# -- what a player allows --------------------------------------------------


def preferences(conn, me) -> dict:
    allowed = migrate.fetch_one(conn, "SELECT duel_invites FROM accounts WHERE id = %s", (me,))
    stopped = migrate.fetch_all(
        conn,
        "SELECT a.username, a.tag, a.avatar FROM versus_invite_stops s"
        " JOIN accounts a ON a.id = s.stopped_account_id"
        " WHERE s.account_id = %s AND a.deleted_at IS NULL ORDER BY s.created_at DESC",
        (me,),
    )
    return {"on": allowed["duel_invites"], "stopped": [dict(row) for row in stopped]}


def allow_all(conn, me, on: bool) -> None:
    migrate.execute(conn, "UPDATE accounts SET duel_invites = %s WHERE id = %s", (on, me))


def stop(conn, me, username: str, *, now) -> None:
    player = _player(conn, username, me)
    migrate.execute(
        conn,
        "INSERT INTO versus_invite_stops (account_id, stopped_account_id, created_at)"
        " VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
        (me, player["id"], now),
    )


def allow(conn, me, username: str) -> None:
    player = _player(conn, username, me)
    migrate.execute(
        conn,
        "DELETE FROM versus_invite_stops WHERE account_id = %s AND stopped_account_id = %s",
        (me, player["id"]),
    )


def purge_old(conn, *, clock) -> None:
    """Delete invitations past the retention period. Committing is the caller's."""
    migrate.execute(
        conn,
        "DELETE FROM versus_invites WHERE created_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
