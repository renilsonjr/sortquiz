"""After an official season: the next Pre-Season opens by itself.

Owner decision 2026-12-03. When an official season is over and its three
hats are settled, Ranked goes on "without counting for anything", the way
it did before the first season. So the app opens "Pre-Season 2":

* only once the prizes are final. While a tie-break is still being played
  Ranked stays closed, so nobody's points move under a hat being decided;
* every balance goes back to 0, like a launch does. History is kept;
* the finished season's board is copied first (``season_final_standings``),
  because points are per account and the reset would turn it into zeros.

All three happen in one transaction, so there is never a reset without the
new Pre-Season, nor a new Pre-Season on top of unsaved final points. The
new season row is also the marker: once it exists there is nothing to do,
which makes this safe to call on every request (see ``due_work``).

A later official season is launched from this Pre-Season by the owner,
exactly like the first one (``launch``).
"""
from backend.db import migrate
from backend.ranked import standings


def open_next_pre_season(conn, *, clock):
    """Open the Pre-Season that follows a finished official season.

    Returns the new season's id, or ``None`` when there is nothing to do:
    no season, the newest one is not an official season, or its prizes are
    not final yet. Commits either way.
    """
    # Look before locking: this runs on every request, and almost always
    # the answer is "nothing to do".
    if not _due(_newest(conn)):
        conn.commit()
        return None
    # There is work. Lock every season row, as a launch does, so two
    # requests cannot both open one and no attempt can start meanwhile.
    rows = migrate.fetch_all(
        conn,
        "SELECT id, phase, prizes_final_at FROM seasons"
        " ORDER BY opened_at FOR UPDATE",
    )
    finished = rows[-1] if rows else None
    if not _due(finished):
        conn.commit()
        return None
    now = clock.now()
    for row in standings.standings(conn, finished["id"]):
        migrate.execute(
            conn,
            "INSERT INTO season_final_standings (season_id, account_id, place, points)"
            " VALUES (%s, %s, %s, %s)",
            (finished["id"], row.account_id, row.place, row.points),
        )
    migrate.execute(
        conn, "UPDATE balances SET current_points = 0, updated_at = %s", (now,)
    )
    number = sum(1 for row in rows if row["phase"] == "official") + 1
    opened = migrate.fetch_one(
        conn,
        "INSERT INTO seasons (phase, label, opened_at)"
        " VALUES ('pre_season', %s, %s) RETURNING id",
        (f"Pre-Season {number}", now),
    )
    conn.commit()
    return opened["id"]


def _due(season) -> bool:
    return (
        season is not None
        and season["phase"] == "official"
        and season["prizes_final_at"] is not None
    )


def _newest(conn):
    return migrate.fetch_one(
        conn,
        "SELECT id, phase, prizes_final_at FROM seasons"
        " ORDER BY opened_at DESC LIMIT 1",
    )
