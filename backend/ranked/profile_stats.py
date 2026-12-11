"""Account-private profile stats (issue #218).

Read-only reads for the Profile stats grid: the best score
in one settled Ranked attempt, and the account's current leaderboard place.
Pure data access -- no HTTP, no clock. One account id in, never another.
"""
from backend.db import migrate
from backend.ranked import standings as ranked_standings

# Settled, score-bearing attempts only: ordinary and promotion quizzes that
# reached a real outcome. `state = 'finalized'` is the schema's own
# "settled" state (it requires settled_at). Voids (launch_reset,
# outage_void) are finalized too but excluded by the outcome filter;
# tie-breaks (mode 'tiebreak', hidden until a round closes) never match.
#
# A question of the DOK bank is not one of the nine (#619), and a promotion
# made of them is not a score on the chart (#620): neither counts here.
#
# The grade is in `answer`. `outcome` is written as 'unsent' when the
# question is sent and the table never lets it change, so counting it found
# 0 correct for every attempt the engine recorded (seen 2026-11-21).
_BEST_RANKED_SQL = """
    SELECT c.correct, c.total
    FROM (
        SELECT aa.attempt_id,
               COALESCE((SELECT NULLIF(count(*), 0) FROM assignment_questions aq
                         JOIN question_versions v ON v.id = aq.question_version_id
                         WHERE aq.assignment_id = a.assignment_id
                           AND v.bank_key NOT LIKE 'dok-%%'), 15) AS total,
               COUNT(*) FILTER (WHERE aa.answer = 'correct') AS correct
        FROM attempt_answers aa
        JOIN attempts a ON a.id = aa.attempt_id
        JOIN question_versions qv ON qv.id = aa.question_version_id
        WHERE a.account_id = %s
          AND qv.bank_key NOT LIKE 'dok-%%'
          AND a.state = 'finalized'
          AND a.mode IN ('normal', 'promotion')
          AND a.final_outcome IN ('completed', 'quit', 'disconnect', 'season_close')
        GROUP BY aa.attempt_id, a.assignment_id
    ) c
    ORDER BY c.correct::numeric / c.total DESC, c.total DESC
    LIMIT 1
"""


def best_ranked(conn, account_id) -> dict | None:
    """The best settled Ranked attempt, as ``correct`` out of ``total``.

    None when the account has no settled Ranked attempt. A Season 1 quiz had
    fifteen questions and a later one has nine (#614), so each attempt brings
    its own length and the best is the highest share right: a perfect nine
    beats eleven of fifteen. Of two equal shares, the longer quiz wins.
    """
    row = migrate.fetch_one(conn, _BEST_RANKED_SQL, (account_id,))
    return None if row is None else {"correct": row["correct"], "total": row["total"]}


def leaderboard_place(conn, account_id) -> int | None:
    """The account's place on the current leaderboard, or None.

    The Pre-Season board before the official launch, the official standings
    after it (#247). None when the account is not on that board. Identical
    to ``/ranked/leaderboard``'s ``your_place``: computed over the full,
    uncapped board.
    """
    board = ranked_standings.current_board(conn)
    if board is None:
        return None
    return ranked_standings.place_of(board.rows, account_id)
