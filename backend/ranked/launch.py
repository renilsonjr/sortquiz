"""Official season launch, exactly once per season (issue #23).

The owner's manual launch (decision record, Decision 12): every unfinished
Pre-Season attempt is voided without applying its result, Pre-Season records
are kept, every balance is reset to 0 and the official season opens.

The official season's existence is the launch marker. Everything before the
final transaction is idempotent, and the reset happens only in the transaction
that inserts the official season, so an interrupted launch is completed by
running it again and there is never a reset without an official season.

A later season is launched the same way, from the Pre-Season that opens by
itself once the season before it is finished (``rollover``). It needs its
own name and its own end date: the default end is the first season's.
"""
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.db import migrate
from backend.ranked import engine, settlement

_EASTERN = ZoneInfo("America/New_York")

# Each official season's announced start and default end, by its number.
# These are announcements the app shows players: a season still opens only
# when the owner runs the launch, and its end can be moved afterwards.
#
# Season 1 (owner, 2026-11-24, #452, #258): December 1, 2026, 12:00 a.m.
# Eastern, to December 31, 11:59 p.m., later moved to December 25.
# Season 2 (owner, 2026-12-10, #621): January 14, 2027, 12:00 a.m. Eastern,
# to February 28, 2027, 11:59 p.m. An end is stored as 23:59:00.
SCHEDULE = {
    1: (datetime(2026, 12, 1, tzinfo=_EASTERN), datetime(2026, 12, 31, 23, 59, tzinfo=_EASTERN)),
    2: (datetime(2027, 1, 14, tzinfo=_EASTERN), datetime(2027, 2, 28, 23, 59, tzinfo=_EASTERN)),
}
ANNOUNCED_OFFICIAL_START, DEFAULT_OFFICIAL_END = SCHEDULE[1]

# What the top three of each official season win. Season 1: three UPS hats.
# Season 2: not decided yet, so the app says a mystery prize (owner, 2026-12-24).
# A season with no entry wins what the last one listed did.
PRIZES = {1: "hat", 2: "mystery"}


def announced(number: int) -> tuple[datetime | None, datetime | None]:
    """The announced start and end of official season *number*, if any."""
    return SCHEDULE.get(number, (None, None))


def prize_for(number: int) -> str:
    return PRIZES.get(number) or PRIZES[max(PRIZES)]


class LaunchError(Exception):
    """Base class for launch errors."""


class InvalidLaunchError(LaunchError):
    """The launch request itself is not acceptable (label or end time)."""


class AlreadyLaunchedError(LaunchError):
    """The current season is already an official one: each launch happens
    once, and the next waits for the Pre-Season after it."""


class NoPreSeasonError(LaunchError):
    """There is no Pre-Season to launch from."""


def launch_official_season(conn, *, label, clock, closes_at=None):
    """Launch the official season; return its id. See the module docstring.

    Without ``closes_at`` the season ends on the date announced for it, so
    Season 2 does not inherit Season 1's end.
    """
    now = clock.now()
    if closes_at is None:
        closes_at = announced(_next_number(conn))[1]
        if closes_at is None:
            raise InvalidLaunchError("this season has no announced end: give one")
    label = (label or "").strip()
    if not label:
        raise InvalidLaunchError("the official season needs a name")
    if closes_at <= now:
        raise InvalidLaunchError("the official season must end in the future")

    # Locking the season rows serialises launches and waits for any attempt
    # start in progress, which holds a share lock on its season.
    pre_season_id = _lock_and_pick_pre_season(conn)
    # A name already used is refused here, before the Pre-Season is closed
    # and its attempts voided. Left to the INSERT at the end, a launch
    # typed with the last season's name stopped Ranked and then failed.
    if migrate.fetch_one(conn, "SELECT 1 AS used FROM seasons WHERE label = %s", (label,)):
        conn.rollback()
        raise InvalidLaunchError("that season name is already used")
    migrate.execute(
        conn,
        "UPDATE seasons SET closed_at = COALESCE(closed_at, %s) WHERE id = %s",
        (now, pre_season_id),
    )
    conn.commit()  # from here no Pre-Season attempt can start

    engine.void_attempts_for_launch(conn, pre_season_id)
    settlement.settle_pending(conn, clock=clock)

    _lock_and_pick_pre_season(conn)  # re-check under lock: still not launched
    unsettled = migrate.fetch_one(
        conn,
        "SELECT COUNT(*) AS n FROM attempts WHERE season_id = %s"
        " AND state <> 'finalized'",
        (pre_season_id,),
    )["n"]
    if unsettled:
        conn.rollback()
        raise LaunchError("Pre-Season attempts are still unsettled; run launch again")
    migrate.execute(
        conn, "UPDATE balances SET current_points = 0, updated_at = %s", (now,)
    )
    migrate.execute(
        conn, "UPDATE seasons SET frozen_at = %s WHERE id = %s", (now, pre_season_id)
    )
    try:
        official = migrate.fetch_one(
            conn,
            "INSERT INTO seasons (phase, label, opened_at, closes_at)"
            " VALUES ('official', %s, %s, %s) RETURNING id",
            (label, now, closes_at),
        )
    except migrate.IntegrityError:
        conn.rollback()
        raise InvalidLaunchError("that season name is already used") from None
    conn.commit()
    return official["id"]


def _next_number(conn) -> int:
    """The number the next official season will have."""
    return migrate.fetch_one(
        conn, "SELECT count(*) AS n FROM seasons WHERE phase = 'official'"
    )["n"] + 1


def upcoming(conn) -> dict:
    """The official season the players are waiting for, or playing.

    While the app is in a Pre-Season that is the next one; once a season is
    launched, it is that season, until the next Pre-Season opens.
    """
    newest = migrate.fetch_one(
        conn, "SELECT phase FROM seasons ORDER BY opened_at DESC LIMIT 1"
    )
    number = _next_number(conn)
    if newest is not None and newest["phase"] == "official":
        number -= 1
    start, end = announced(number)
    return {"number": number, "start": start, "end": end, "prize": prize_for(number)}


def _lock_and_pick_pre_season(conn):
    """Lock every season row and return the Pre-Season to launch from."""
    rows = migrate.fetch_all(
        conn,
        "SELECT id, phase, frozen_at FROM seasons ORDER BY opened_at FOR UPDATE",
    )
    # The newest season is the phase the app is in. An official season
    # there means this launch already happened, or the season it would
    # replace is not over yet (its hats are still being settled): the next
    # launch waits for the Pre-Season that opens after it (``rollover``).
    newest = rows[-1] if rows else None
    if newest is not None and newest["phase"] == "official":
        conn.rollback()
        raise AlreadyLaunchedError("the official season has already been launched")
    if newest is None or newest["frozen_at"] is not None:
        conn.rollback()
        raise NoPreSeasonError("there is no Pre-Season to launch from")
    return newest["id"]


# The time of day an official season ends, on the day the owner names.
OFFICIAL_END_TIME = (23, 59)
SEASON_ZONE = ZoneInfo("America/New_York")


class SeasonNotRunningError(LaunchError):
    """There is no official season still open whose end could be moved."""


def end_of_day(day):
    """11:59 p.m. Eastern on ``day`` (a date): when an official season ends."""
    hour, minute = OFFICIAL_END_TIME
    return datetime(day.year, day.month, day.day, hour, minute, 0, tzinfo=SEASON_ZONE)


def move_season_end(conn, *, closes_at, clock):
    """Move the scheduled end of the official season that is running.

    Only a season still admitting quizzes can be moved, and only to a moment
    still ahead: once it has ended, by the clock or by hand, its points are
    being settled and the date it ended on is part of the record. Nothing
    else is written. Admission, the finishing window, approvals, the freeze
    and the tie-breaks are all worked out from ``closes_at`` when asked, so
    they follow the new date by themselves. Returns the season's id.
    """
    now = clock.now()
    if closes_at <= now:
        raise InvalidLaunchError("the official season must end in the future")
    row = migrate.fetch_one(
        conn,
        "SELECT id, phase, closes_at, closed_at, frozen_at FROM seasons"
        " ORDER BY opened_at DESC LIMIT 1 FOR UPDATE",
    )
    running = (
        row is not None
        and row["phase"] == "official"
        and row["closed_at"] is None
        and row["frozen_at"] is None
        and row["closes_at"] is not None
        and row["closes_at"] > now
    )
    if not running:
        conn.rollback()
        raise SeasonNotRunningError("no official season is running")
    migrate.execute(
        conn, "UPDATE seasons SET closes_at = %s WHERE id = %s", (closes_at, row["id"])
    )
    conn.commit()
    return row["id"]
