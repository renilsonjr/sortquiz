"""Challengers in the top 3 have to keep playing (#640, owner decisions
2026-12-18 and 2026-12-29).

From Season 2 on, a Challenger in places 1 to 3 who goes three days in a row
without completing a Quiz Cup quiz loses 150 points when the third day
ends, at midnight Eastern. The app warns them during that third day. One
completed quiz starts the count again, and so does a loss.

A day counts for the players who are both when it ends. Somebody who moves
up to 3rd place, or becomes a Challenger, starts at zero however long they
have been away, so nobody is charged without a warning. Every other badge
loses nothing, in any place.

There is no background timer (see ``due_work``). Days are counted by the
first request after midnight, before that request can move any points, so
the board read here is the board as the day left it. ``top3_days`` says
which day was counted last, and its row lock is what makes two requests at
midnight count it once.
"""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from backend.db import migrate
from backend.ranked import ranks, standings

EASTERN = ZoneInfo("America/New_York")
FIRST_SEASON = 2     # Season 1 was played without this rule
PLACES = 3
DAYS = 3
LOSS = 150
SHOWN_FOR = timedelta(days=3)   # how long the leaderboard names a loss


def _midnight(day: date) -> datetime:
    """The moment *day* starts in Eastern time."""
    return datetime.combine(day, time(), tzinfo=EASTERN)


def _running_season(conn):
    """The newest season if the rule applies to it and its points can still
    move, else ``None``; with the last day counted in it.

    One statement on purpose: it runs in front of every signed-in request,
    and an answer in a quiz waits for it. ``earlier`` is worked out the way
    ``seasons.season_number`` does it.
    """
    season = migrate.fetch_one(
        conn,
        "SELECT s.id, s.phase, s.closes_at, s.closed_at, s.frozen_at, d.counted_through,"
        " (SELECT count(*) FROM seasons o WHERE o.phase = 'official'"
        "   AND o.id <> s.id AND o.opened_at < s.opened_at) AS earlier"
        " FROM seasons s LEFT JOIN top3_days d ON d.season_id = s.id"
        " ORDER BY s.opened_at DESC LIMIT 1",
    )
    if season is None or season["frozen_at"] is not None:
        return None
    return season if season["earlier"] + 1 >= FIRST_SEASON else None


def _ends_inside(season, day: date) -> bool:
    """Whether *day* ends while the season is still being played."""
    return all(
        end is None or _midnight(day + timedelta(days=1)) < end
        for end in (season["closes_at"], season["closed_at"])
    )


def _top(conn, season) -> list[standings.Standing]:
    board = (
        standings.standings if season["phase"] == "official"
        else standings.pre_season_standings
    )
    return [
        row for row in board(conn, season["id"])
        if row.place <= PLACES and row.badge == ranks.TOP_BADGE
    ]


def _played(conn, season_id, account_id, start: datetime, end: datetime) -> bool:
    return migrate.fetch_one(
        conn,
        "SELECT 1 AS played FROM attempts WHERE account_id = %s AND season_id = %s"
        " AND state = 'finalized' AND final_outcome = %s AND mode = ANY(%s)"
        " AND settled_at >= %s AND settled_at < %s LIMIT 1",
        (account_id, season_id, standings.QUALIFYING_OUTCOME,
         list(standings.QUALIFYING_MODES), start, end),
    ) is not None


def count_days(conn, *, clock) -> int:
    """Count every day that ended since the last call; return the losses.

    The first call in a season only marks where counting starts: the days
    before it are never charged, because today's board says nothing about
    who was in the top 3 back then.
    """
    season = _running_season(conn)
    if season is None:
        conn.commit()
        return 0
    yesterday = clock.now().astimezone(EASTERN).date() - timedelta(days=1)
    counted = season["counted_through"]
    if counted is None:
        migrate.execute(
            conn,
            "INSERT INTO top3_days (season_id, counted_through) VALUES (%s, %s)"
            " ON CONFLICT (season_id) DO NOTHING",
            (season["id"], yesterday),
        )
    if counted is None or counted >= yesterday:
        conn.commit()
        return 0
    # There is work: take the lock, and read the mark again under it.
    day = migrate.fetch_one(
        conn,
        "SELECT counted_through FROM top3_days WHERE season_id = %s FOR UPDATE",
        (season["id"],),
    )["counted_through"]
    losses = 0
    while day < yesterday:
        day += timedelta(days=1)
        if not _ends_inside(season, day):
            break
        losses += _end_day(conn, season, day)
    migrate.execute(
        conn,
        "UPDATE top3_days SET counted_through = GREATEST(counted_through, %s)"
        " WHERE season_id = %s",
        (yesterday, season["id"]),
    )
    conn.commit()
    return losses


def _end_day(conn, season, day: date) -> int:
    """Close one day: new counts for the top 3 Challengers, and the losses that are due."""
    start, end = _midnight(day), _midnight(day + timedelta(days=1))
    before = {
        row["account_id"]: row["idle_days"]
        for row in migrate.fetch_all(
            conn, "SELECT account_id, idle_days FROM top3_idle WHERE season_id = %s",
            (season["id"],),
        )
    }
    # whoever left the top 3, or Challenger, loses their count with the old rows
    migrate.execute(conn, "DELETE FROM top3_idle WHERE season_id = %s", (season["id"],))
    losses = 0
    for row in sorted(_top(conn, season), key=lambda row: str(row.account_id)):
        if _played(conn, season["id"], row.account_id, start, end):
            continue
        idle = before.get(row.account_id, 0) + 1
        if idle >= DAYS:
            losses += _take(conn, season["id"], row.account_id, end)
            continue
        migrate.execute(
            conn,
            "INSERT INTO top3_idle (season_id, account_id, idle_days) VALUES (%s, %s, %s)",
            (season["id"], row.account_id, idle),
        )
    return losses


def _take(conn, season_id, account_id, at: datetime) -> int:
    points = migrate.fetch_one(
        conn,
        "SELECT current_points FROM balances WHERE account_id = %s FOR UPDATE",
        (account_id,),
    )["current_points"]
    after = max(points - LOSS, 0)
    if after >= points:
        return 0
    # The day mark already keeps a midnight from being counted twice. If it
    # were ever wrong, the player is not charged again, and the request that
    # found it goes on: this runs in front of every route.
    recorded = migrate.fetch_one(
        conn,
        "INSERT INTO top3_losses (season_id, account_id, lost_at, points_before, points_after)"
        " VALUES (%s, %s, %s, %s, %s)"
        " ON CONFLICT (season_id, account_id, lost_at) DO NOTHING RETURNING id",
        (season_id, account_id, at, points, after),
    )
    if recorded is None:
        return 0
    migrate.execute(
        conn,
        "UPDATE balances SET current_points = %s, updated_at = %s WHERE account_id = %s",
        (after, at, account_id),
    )
    return 1


@dataclass(frozen=True)
class IdleWarning:
    """This account is on its last day: it loses *points* at *deadline*."""

    deadline: datetime
    points: int


def warning(conn, account_id, *, clock) -> IdleWarning | None:
    """The third-day warning for this account, or ``None``."""
    season = _running_season(conn)
    if season is None:
        return None
    row = migrate.fetch_one(
        conn, "SELECT idle_days FROM top3_idle WHERE season_id = %s AND account_id = %s",
        (season["id"], account_id),
    )
    if row is None or row["idle_days"] < DAYS - 1:
        return None
    today = clock.now().astimezone(EASTERN).date()
    deadline = _midnight(today + timedelta(days=1))
    if not _ends_inside(season, today):
        return None
    mine = next((r for r in _top(conn, season) if r.account_id == account_id), None)
    if mine is None or _played(conn, season["id"], account_id, _midnight(today), deadline):
        return None
    return IdleWarning(deadline=deadline, points=min(LOSS, mine.points))


def unseen_loss(conn, account_id) -> dict | None:
    """The newest loss this account has not closed yet, in the season being
    played. A finished season's losses are old news."""
    return migrate.fetch_one(
        conn,
        "SELECT lost_at, points_before, points_after FROM top3_losses"
        " WHERE account_id = %s AND seen_at IS NULL"
        " AND season_id = (SELECT id FROM seasons ORDER BY opened_at DESC LIMIT 1)"
        " ORDER BY lost_at DESC LIMIT 1",
        (account_id,),
    )


def mark_seen(conn, account_id, *, clock) -> None:
    migrate.execute(
        conn,
        "UPDATE top3_losses SET seen_at = %s WHERE account_id = %s AND seen_at IS NULL",
        (clock.now(), account_id),
    )


def account_losses(conn, account_id) -> list[dict]:
    """Every loss this account has had, newest first. Private to it."""
    return migrate.fetch_all(
        conn,
        "SELECT s.phase, l.lost_at, l.points_before, l.points_after FROM top3_losses l"
        " JOIN seasons s ON s.id = l.season_id"
        " WHERE l.account_id = %s ORDER BY l.lost_at DESC LIMIT 500",
        (account_id,),
    )


def recent_losses(conn, season_id, *, clock) -> list[dict]:
    """The losses the leaderboard tells everybody about: the last three days."""
    return migrate.fetch_all(
        conn,
        "SELECT a.id, a.username, l.lost_at, l.points_before - l.points_after AS points"
        " FROM top3_losses l JOIN accounts a ON a.id = l.account_id"
        " WHERE l.season_id = %s AND l.lost_at > %s AND a.deleted_at IS NULL"
        " ORDER BY l.lost_at DESC, a.username",
        (season_id, clock.now() - SHOWN_FOR),
    )


def applies(conn) -> bool:
    """Whether the season being played has this rule."""
    return _running_season(conn) is not None
