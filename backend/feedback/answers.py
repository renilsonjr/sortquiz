"""Two questions a player is asked on Home, and what the owner reads back.

**The recommendation score.** "How likely are you to recommend Sort Quiz to
a new employee", 0 to 10, with an optional comment. Asked once, after the
account has played a little, so the answer is about the app and not about
its first screen.

**Readiness.** "How ready do you feel to sort", 1 to 5. Asked of a new
account in its first days, and once more some weeks later. Only an account
that is actually new is asked the first time: an answer from somebody who
has been sorting for months is not a "before". The second question is only
asked of somebody who answered the first.

Each question is asked at most once. Saying no thanks is stored as a row
with no score, which is what stops the question from coming back.

The owner reads totals and the comments. A comment is shown with its score
and date and never with a name: the question is worth more answered
honestly.

Nothing here reaches Quiz Cup points, prizes, badges or any board.
"""
from datetime import timedelta

from backend.db import migrate

# Rounds an account has behind it before the recommendation question: a
# finished Quiz Cup quiz, or a level of Handler or Loader with a saved score.
PLAYS_BEFORE_ASKING = 2
# An account this young is new enough for its answer to be a "before".
NEW_ACCOUNT_DAYS = 7
# How long after the first readiness answer the second is asked.
LATER_AFTER_DAYS = 21
COMMENT_MAX = 500
# How many comments one answer to the owner carries, newest first.
COMMENTS_SHOWN = 100

STAGES = ("first", "later")


class AnswerRefused(Exception):
    """The answer is not one this question accepts, or it is not being asked."""


def _plays(conn, account_id) -> int:
    row = migrate.fetch_one(
        conn,
        "SELECT (SELECT count(*) FROM attempts WHERE account_id = %s AND state = 'finalized')"
        " + (SELECT count(*) FROM handler_best_scores WHERE account_id = %s)"
        " + (SELECT count(*) FROM loader_best_scores WHERE account_id = %s) AS plays",
        (account_id, account_id, account_id),
    )
    return int(row["plays"])


def _ready_stage_due(conn, account_id, now):
    """Which readiness question this account is owed now, or ``None``."""
    rows = migrate.fetch_all(
        conn,
        "SELECT stage, score, created_at FROM readiness_answers WHERE account_id = %s",
        (account_id,),
    )
    by_stage = {row["stage"]: row for row in rows}
    first = by_stage.get("first")
    if first is None:
        account = migrate.fetch_one(
            conn, "SELECT created_at FROM accounts WHERE id = %s", (account_id,)
        )
        if account is not None and now - account["created_at"] <= timedelta(days=NEW_ACCOUNT_DAYS):
            return "first"
        return None
    if first["score"] is None or "later" in by_stage:
        return None
    if now - first["created_at"] >= timedelta(days=LATER_AFTER_DAYS):
        return "later"
    return None


def due(conn, account_id, now, *, is_owner: bool = False):
    """The one question to show this account now: ``ready_first``,
    ``ready_later``, ``recommend``, or ``None``. One at a time, readiness
    first, because its first answer only means something early. The owner is
    never asked about their own app."""
    if is_owner:
        return None
    stage = _ready_stage_due(conn, account_id, now)
    if stage is not None:
        return f"ready_{stage}"
    answered = migrate.fetch_one(
        conn, "SELECT 1 AS yes FROM app_feedback WHERE account_id = %s", (account_id,)
    )
    if answered is None and _plays(conn, account_id) >= PLAYS_BEFORE_ASKING:
        return "recommend"
    return None


def record_recommend(conn, account_id, now, *, score, comment: str = "") -> None:
    """Keep the answer. ``score`` is 0 to 10, or ``None`` for no thanks. The
    first answer stands: a second one, from another tab, changes nothing."""
    if score is not None and not 0 <= score <= 10:
        raise AnswerRefused("The score goes from 0 to 10.")
    comment = " ".join((comment or "").split()) if score is not None else ""
    if len(comment) > COMMENT_MAX:
        raise AnswerRefused(f"The comment can have up to {COMMENT_MAX} characters.")
    migrate.execute(
        conn,
        "INSERT INTO app_feedback (account_id, score, comment, created_at)"
        " VALUES (%s, %s, %s, %s) ON CONFLICT (account_id) DO NOTHING",
        (account_id, score, comment, now),
    )


def record_ready(conn, account_id, now, *, stage: str, score) -> None:
    """Keep a readiness answer, 1 to 5 or ``None`` for a skip. Only the stage
    that is due is accepted, so the "later" answer cannot be sent on day one
    and a "first" cannot be sent by an old account."""
    if stage not in STAGES:
        raise AnswerRefused("Unknown question.")
    if score is not None and not 1 <= score <= 5:
        raise AnswerRefused("The score goes from 1 to 5.")
    if _ready_stage_due(conn, account_id, now) != stage:
        raise AnswerRefused("That question is not being asked now.")
    migrate.execute(
        conn,
        "INSERT INTO readiness_answers (account_id, stage, score, created_at)"
        " VALUES (%s, %s, %s, %s) ON CONFLICT (account_id, stage) DO NOTHING",
        (account_id, stage, score, now),
    )


def summary(conn) -> dict:
    """What the owner reads. Deleted accounts have no rows left to count."""
    totals = migrate.fetch_one(
        conn,
        "SELECT count(score) AS answers,"
        " count(*) FILTER (WHERE score IS NULL) AS skipped,"
        " count(*) FILTER (WHERE score >= 9) AS promoters,"
        " count(*) FILTER (WHERE score BETWEEN 7 AND 8) AS passives,"
        " count(*) FILTER (WHERE score <= 6) AS detractors,"
        " avg(score) AS average"
        " FROM app_feedback",
    )
    answers = int(totals["answers"])
    promoters = int(totals["promoters"])
    detractors = int(totals["detractors"])
    comments = migrate.fetch_all(
        conn,
        "SELECT score, comment, created_at FROM app_feedback"
        " WHERE score IS NOT NULL AND comment <> ''"
        " ORDER BY created_at DESC, account_id LIMIT %s",
        (COMMENTS_SHOWN,),
    )
    pairs = migrate.fetch_one(
        conn,
        "SELECT count(*) AS pairs, avg(f.score) AS first_average, avg(l.score) AS later_average"
        " FROM readiness_answers f JOIN readiness_answers l"
        "   ON l.account_id = f.account_id AND l.stage = 'later'"
        " WHERE f.stage = 'first' AND f.score IS NOT NULL AND l.score IS NOT NULL",
    )
    firsts = migrate.fetch_one(
        conn,
        "SELECT count(score) AS answers, avg(score) AS average"
        " FROM readiness_answers WHERE stage = 'first'",
    )

    def rounded(value):
        return None if value is None else round(float(value), 1)

    return {
        "recommend": {
            "answers": answers,
            "skipped": int(totals["skipped"]),
            "promoters": promoters,
            "passives": int(totals["passives"]),
            "detractors": detractors,
            "average": rounded(totals["average"]),
            # the usual score: share of 9-10 minus share of 0-6, as a whole number
            "nps": round(100 * (promoters - detractors) / answers) if answers else None,
        },
        "comments": comments,
        "readiness": {
            "first_answers": int(firsts["answers"]),
            "first_average_all": rounded(firsts["average"]),
            "pairs": int(pairs["pairs"]),
            "first_average": rounded(pairs["first_average"]),
            "later_average": rounded(pairs["later_average"]),
            "later_after_days": LATER_AFTER_DAYS,
        },
    }


def forget_account(conn, account_id) -> None:
    """Remove everything this account answered. Part of deleting an account."""
    migrate.execute(conn, "DELETE FROM app_feedback WHERE account_id = %s", (account_id,))
    migrate.execute(conn, "DELETE FROM readiness_answers WHERE account_id = %s", (account_id,))
