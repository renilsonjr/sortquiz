"""The Season 1 winners' animated profile (owner, 2026-12-28).

Only the three who won the first official season have one: ``season_prizes``
of that season, once its prizes are final. A later season's winners are not
included.

What a winner chooses is a *look*: ``scene-color-title-motion-crown``, every
part from the lists below, so nothing a player typed is stored or drawn. The
drawing is the screen's job (``src/championLook.js`` and
``src/championScenes.js``); ``tests/champion-look.test.mjs`` holds the two
lists to the same words.
"""
from backend.db import migrate

SCENES = ("form", "moon", "neon", "ink", "dragon")
COLORS = ("0", "1", "2")
TITLES = ("champion", "legend", "master")
MOTIONS = ("full", "calm", "still")
CROWNS = ("plain", "crown")
PARTS = (SCENES, COLORS, TITLES, MOTIONS, CROWNS)

# What a winner who has not chosen yet is shown with.
DEFAULT_LOOK = "form-0-champion-full-plain"

# The look of account ``a``, or NULL when it did not win the first season.
# For a query that reads ``accounts a``.
LOOK_SQL = f"""CASE WHEN EXISTS (
        SELECT 1 FROM season_prizes sp
        JOIN seasons won ON won.id = sp.season_id
        WHERE sp.account_id = a.id
          AND won.prizes_final_at IS NOT NULL
          AND won.id = (SELECT id FROM seasons WHERE phase = 'official'
                        ORDER BY opened_at LIMIT 1)
    ) THEN COALESCE(a.champion_look, '{DEFAULT_LOOK}') END"""


def is_look(value) -> bool:
    if not isinstance(value, str):
        return False
    parts = value.split("-")
    return len(parts) == len(PARTS) and all(
        part in allowed for part, allowed in zip(parts, PARTS)
    )


def look_of(conn, account_id) -> str | None:
    row = migrate.fetch_one(
        conn, f"SELECT {LOOK_SQL} AS look FROM accounts a WHERE a.id = %s", (account_id,)
    )
    return None if row is None else row["look"]


def choose(conn, account_id, look: str) -> bool:
    """Store the choice. False when this account is not a champion."""
    if look_of(conn, account_id) is None:
        return False
    migrate.execute(
        conn,
        "UPDATE accounts SET champion_look = %s WHERE id = %s AND deleted_at IS NULL",
        (look, account_id),
    )
    return True
