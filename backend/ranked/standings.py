"""Who is in the official competition, and in what order (issue #12, slice 1).

This module answers one question — "what does the leaderboard show?" — and
nothing else. It starts no attempt, awards no prize and writes nothing; the
screen and its endpoint are built on top of it.

The eligibility rules are the owner's settled Q5, not choices made here:

* Only sorters in Primary Sort on the Twilight shift at Saddle Brook may win
  the hats. That approval is a row in ``participant_links``, established by
  the owner before the season closes; this module never decides who is
  approved, it only reads the decision.
* An approved player must also have **one valid completed Ranked quiz
  credited to the official season**. A negative score still counts: the rule
  is about finishing a quiz, not about doing well at one. Pre-Season,
  void, unfinished and tie-break attempts do not qualify, so the only
  attempts that count are ordinary or promotion ones, finalized, with the
  outcome ``completed``, in the official season.
* Everyone else may play and see their own points and badge; they simply
  have no competition position. Being left out of the standings is not a
  penalty and changes nobody's points.

Order is current points, highest first (settled Q6: the old
first-reached-score fallback was superseded by tie-break quizzes, so there
is no timestamp here and none may be added). Players on the same points
share a place and the next place skips, as the approved mockup shows. That
shared number is the honest statement: this module does not know which of
two tied players is ahead, and must not invent it. Deciding a tie that
affects a prize is a tie-break quiz, which is #24's work, not a sort order.
"""

from dataclasses import dataclass
from uuid import UUID

from backend.auth import champions
from backend.db import migrate
from backend.ranked import ranks, seasons

# The attempt outcomes that satisfy the one-completed-quiz minimum. Only
# 'completed' is a completed quiz: 'season_close' is an attempt the close
# ended for the player, 'quit' and 'disconnect' speak for themselves, and
# 'launch_reset' and 'outage_void' are attempts that never counted at all.
QUALIFYING_OUTCOME = "completed"

# Tie-break attempts never satisfy the minimum on their own (settled Q5), so
# only the two kinds of season quiz are counted.
QUALIFYING_MODES = ("normal", "promotion")


@dataclass(frozen=True)
class Standing:
    """One row of the board. Nothing private is carried here on purpose."""

    place: int
    account_id: UUID
    username: str
    tag: str
    points: int
    badge: str
    tied: bool
    # the key of the icon this player chose, or None (#272). A key, never
    # the emoji and never anything a player typed.
    avatar: str | None = None
    # a Season 1 winner's chosen look (champions.py); None for everyone else
    champion: str | None = None


def eligible_accounts(conn, season_id) -> list[UUID]:
    """The accounts the official competition includes, unordered.

    Approved by the owner, not deleted, and with at least one valid
    completed quiz in this season.
    """
    rows = migrate.fetch_all(
        conn,
        """
        SELECT a.id
        FROM accounts a
        JOIN participant_links pl ON pl.account_id = a.id
        WHERE a.deleted_at IS NULL
          -- supervisors play outside the hats (#564)
          AND a.supervisor_status IS DISTINCT FROM 'approved'
          AND EXISTS (
            SELECT 1 FROM attempts at
            WHERE at.account_id = a.id
              AND at.season_id = %s
              AND at.state = 'finalized'
              AND at.final_outcome = %s
              AND at.mode = ANY(%s)
          )
        """,
        (season_id, QUALIFYING_OUTCOME, list(QUALIFYING_MODES)),
    )
    return [row["id"] for row in rows]


# One listing, two boards. The official board joins the owner's approval
# (``participant_links``); the Pre-Season board does not, because no prize
# depends on it. Everything else -- not deleted, one completed Ranked quiz
# in that season, the order -- is the same on purpose.
_BOARD_SQL = """
    SELECT a.id, a.username, a.tag, a.avatar, COALESCE(b.current_points, 0) AS points,
        {champion} AS champion
    FROM accounts a
    {approval_join}
    LEFT JOIN balances b ON b.account_id = a.id
    WHERE a.deleted_at IS NULL
      {approval_where}
      AND EXISTS (
        SELECT 1 FROM attempts at
        WHERE at.account_id = a.id
          AND at.season_id = %s
          AND at.state = 'finalized'
          AND at.final_outcome = %s
          AND at.mode = ANY(%s)
      )
    -- username only steadies the listing when points are equal; it is
    -- not a ranking, and the two rows carry the same place number.
    ORDER BY points DESC, a.username ASC
"""
_OFFICIAL_SQL = _BOARD_SQL.format(
    champion=champions.LOOK_SQL,
    approval_join="JOIN participant_links pl ON pl.account_id = a.id",
    # supervisors play outside the hats (#564); both approvals refuse to
    # stack, and this keeps the board right even if they ever race
    approval_where="AND a.supervisor_status IS DISTINCT FROM 'approved'",
)
_PRE_SEASON_SQL = _BOARD_SQL.format(
    champion=champions.LOOK_SQL, approval_join="", approval_where=""
)


def standings(conn, season_id) -> list[Standing]:
    """The official board, best first, with shared places for equal points.

    A player with no balance row has not scored yet and stands at 0, which
    is what the rest of the app shows them too.
    """
    rows = migrate.fetch_all(
        conn, _OFFICIAL_SQL, (season_id, QUALIFYING_OUTCOME, list(QUALIFYING_MODES))
    )
    return place_rows(rows)


def pre_season_standings(conn, season_id) -> list[Standing]:
    """The Pre-Season board (#247, owner decision 2026-11-20).

    Every account, approved or not, with at least one completed Ranked quiz
    in the Pre-Season. It decides nothing: no prize, hat, tie-break or
    eligibility is ever worked out from it, and the prize logic must keep
    calling :func:`standings`. Points are the current balance, which the
    launch resets to 0, so this board ends when the official season starts.
    The same board serves every later Pre-Season (``rollover``).
    """
    rows = migrate.fetch_all(
        conn, _PRE_SEASON_SQL, (season_id, QUALIFYING_OUTCOME, list(QUALIFYING_MODES))
    )
    return place_rows(rows)


@dataclass(frozen=True)
class Board:
    """What the leaderboard shows right now, and for which phase."""

    phase: str                 # 'pre_season' or 'official'
    season_id: UUID
    season_label: str | None   # the official season's label; None in Pre-Season
    rows: list[Standing]


def current_board(conn) -> Board | None:
    """The board for the phase the app is in, or ``None`` with no season.

    The newest season decides. While it is an official season that is the
    only board, whatever state it is in (running, finishing, frozen, hats
    being settled). While it is a Pre-Season -- the first one, or the one
    that opens after a finished official season -- it is that Pre-Season's
    board. The leaderboard endpoint and the profile's "place" both read
    this, so they cannot disagree.
    """
    newest = seasons.newest_season(conn)
    if newest is None:
        return None
    if newest["phase"] == "official":
        return Board("official", newest["id"], newest["label"],
                     standings(conn, newest["id"]))
    return Board("pre_season", newest["id"], None,
                 pre_season_standings(conn, newest["id"]))


def final_standings(conn, season_id) -> list[Standing]:
    """A finished official season's board, as it stood when it ended.

    Read from the copy ``rollover`` makes just before it resets every
    balance; empty until then. Places and points are the stored ones, never
    recomputed from today's balances. Names, tags and icons are current,
    and a deleted account is not listed.
    """
    rows = migrate.fetch_all(
        conn,
        f"""
        SELECT f.place, f.points, a.id, a.username, a.tag, a.avatar,
            {champions.LOOK_SQL} AS champion
        FROM season_final_standings f
        JOIN accounts a ON a.id = f.account_id
        WHERE f.season_id = %s AND a.deleted_at IS NULL
        ORDER BY f.place ASC, a.username ASC
        """,
        (season_id,),
    )
    at_place: dict[int, int] = {}
    for row in rows:
        at_place[row["place"]] = at_place.get(row["place"], 0) + 1
    return [
        Standing(
            place=row["place"],
            account_id=row["id"],
            username=row["username"],
            tag=row["tag"],
            points=row["points"],
            badge=ranks.badge_for(row["points"]),
            tied=at_place[row["place"]] > 1,
            avatar=row["avatar"],
            champion=row["champion"],
        )
        for row in rows
    ]


def place_rows(rows) -> list[Standing]:
    """Number an ordered listing: equal points share a place, then it skips.

    Three players on 900, 900 and 800 are first, first and third. Nobody is
    second, because saying so would claim one of the two tied players is
    ahead of the other.
    """
    standings_out: list[Standing] = []
    points_at_place: dict[int, int] = {}
    place = 0
    previous_points = None
    for index, row in enumerate(rows, start=1):
        points = row["points"]
        if points != previous_points:
            place = index
            previous_points = points
        points_at_place[place] = points_at_place.get(place, 0) + 1
        standings_out.append(
            Standing(
                place=place,
                account_id=row["id"],
                username=row["username"],
                tag=row["tag"],
                points=points,
                badge=ranks.badge_for(points),
                tied=False,
                avatar=row.get("avatar"),
                champion=row.get("champion"),
            )
        )
    # A row is tied when it shares its place with another row.
    return [
        Standing(**{**row.__dict__, "tied": points_at_place[row.place] > 1})
        for row in standings_out
    ]


def place_of(standings_rows: list[Standing], account_id) -> int | None:
    """This account's place, or ``None`` when it is not in the standings."""
    for row in standings_rows:
        if row.account_id == account_id:
            return row.place
    return None
