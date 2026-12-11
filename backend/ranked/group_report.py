"""How the whole group is doing in Quiz Cup, for the owner to show (#610).

Sums only. Nothing here returns a name, a tag or an account id: the owner
was never granted a player's record (see ranked_owner.py), and a report
about the group does not need one. Account ids are read to count distinct
players and never leave this module.

Quiz Cup is the only source. It is the one game whose answers the server
keeps with a date; Practice lives on each person's device. The owner's own
account is left out, so the owner's games do not pass for the group's.

Read-only. Counted from attempts each time, like chart progress, so it can
never disagree with what the engine recorded.
"""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from backend.db import migrate
from backend.ranked import chart_progress

# The report covers this many weeks, the running one included.
WEEKS = 8

# A week, or a chart row, says how well people answered only when at least
# this many of them did. With fewer, the figure describes a person, not a
# group (owner decision 2026-12-10: group numbers only).
MIN_PLAYERS = 3

# A chart row is listed as a miss only after this many answers; before
# that, one unlucky question would name it a problem of the group.
MIN_ROW_ANSWERS = 10

# How many of the most-missed rows are listed.
TOP_ROWS = 10

# Weeks run Monday to Sunday where the building is.
ZONE = ZoneInfo("America/New_York")

# Settled, score-bearing attempts of every account but the owner's -- the
# filter chart progress and the Profile use, so the three never disagree
# about what counts as a quiz.
_COUNTED = """
    FROM attempts a
    JOIN accounts ac ON ac.id = a.account_id AND NOT ac.is_owner
    WHERE a.state = 'finalized'
      AND a.mode IN ('normal', 'promotion')
      AND a.final_outcome IN ('completed', 'quit', 'disconnect', 'season_close')
      AND a.started_at >= %s
"""

_QUIZZES_SQL = f"SELECT a.id, a.account_id, a.started_at {_COUNTED}"

# A question sent but never answered has NULL in `answer` and is not an
# answer at all; a timeout is an answer, and a wrong one. The bonus and the
# promotion questions are not about the chart this report is about.
_ANSWERS_SQL = f"""
    SELECT a.id AS attempt_id, a.account_id, qv.bank_key,
           COUNT(*) AS seen,
           COUNT(*) FILTER (WHERE aa.answer = 'correct') AS correct
    FROM attempt_answers aa
    JOIN question_versions qv ON qv.id = aa.question_version_id
    JOIN (SELECT a.id, a.account_id {_COUNTED}) a ON a.id = aa.attempt_id
    WHERE aa.answer IS NOT NULL
      AND qv.bank_key NOT LIKE 'dok-%%'
    GROUP BY a.id, a.account_id, qv.bank_key
"""


def week_start(moment: datetime):
    """The Monday, as a date where the building is, of the week `moment` is in."""
    local = moment.astimezone(ZONE).date()
    return local - timedelta(days=local.weekday())


def _percent(part: int, whole: int) -> int:
    return round(part * 100 / whole)


def report(conn, bank, *, now: datetime) -> dict:
    """The last WEEKS weeks of the group's Quiz Cup, and where it misses."""
    this_week = week_start(now)
    starts = [this_week - timedelta(weeks=back) for back in range(WEEKS - 1, -1, -1)]
    since = datetime.combine(starts[0], datetime.min.time(), tzinfo=ZONE)

    weeks = {start: {"players": set(), "quizzes": 0, "seen": 0, "correct": 0} for start in starts}
    week_of = {}
    everyone = set()
    for row in migrate.fetch_all(conn, _QUIZZES_SQL, (since,)):
        start = week_start(row["started_at"])
        if start not in weeks:
            continue
        week_of[row["id"]] = start
        weeks[start]["players"].add(row["account_id"])
        weeks[start]["quizzes"] += 1
        everyone.add(row["account_id"])

    tallies: dict[str, dict] = {}
    seen_all = correct_all = 0
    for row in migrate.fetch_all(conn, _ANSWERS_SQL, (since,)):
        start = week_of.get(row["attempt_id"])
        if start is None:
            continue
        seen, correct = int(row["seen"]), int(row["correct"])
        weeks[start]["seen"] += seen
        weeks[start]["correct"] += correct
        seen_all += seen
        correct_all += correct
        tally = tallies.setdefault(row["bank_key"], {"seen": 0, "correct": 0, "players": set()})
        tally["seen"] += seen
        tally["correct"] += correct
        tally["players"].add(row["account_id"])

    missed = []
    for row in chart_progress.chart_rows(bank):
        seen = correct = 0
        players = set()
        for question_id in row["questions"]:
            tally = tallies.get(question_id)
            if tally is None:
                continue
            seen += tally["seen"]
            correct += tally["correct"]
            players |= tally["players"]
        if seen < MIN_ROW_ANSWERS or len(players) < MIN_PLAYERS or seen == correct:
            continue
        missed.append({
            "state": row["state"],
            "code": row["code"],
            "belts": row["belts"],
            "seen": seen,
            "missed": seen - correct,
            "miss_rate": _percent(seen - correct, seen),
        })
    # The worst first; between two equal rates, the one answered more often
    # is the surer finding. Bank order settles the rest, so the list is the
    # same on every read.
    missed.sort(key=lambda row: (-row["miss_rate"], -row["seen"]))

    def shown(count_players: int, seen: int) -> bool:
        return count_players >= MIN_PLAYERS and seen > 0

    accounts = migrate.fetch_one(conn, "SELECT COUNT(*) AS n FROM accounts WHERE NOT is_owner")["n"]
    return {
        "generated_at": now,
        "weeks_covered": WEEKS,
        "min_players": MIN_PLAYERS,
        "min_row_answers": MIN_ROW_ANSWERS,
        "accounts": int(accounts),
        "players": len(everyone),
        "quizzes": sum(week["quizzes"] for week in weeks.values()),
        "accuracy": _percent(correct_all, seen_all) if shown(len(everyone), seen_all) else None,
        "weeks": [
            {
                "week_start": start.isoformat(),
                "players": len(week["players"]),
                "quizzes": week["quizzes"],
                "accuracy": _percent(week["correct"], week["seen"])
                if shown(len(week["players"]), week["seen"]) else None,
            }
            for start, week in weeks.items()
        ],
        "missed_rows": missed[:TOP_ROWS],
    }
