"""How much of the chart a player knows, from their own Ranked answers.

A chart row here is what a player reads off the wall: a state and its ZIP
range ("NY", "120-121"). The reviewed bank asks about each row once per
service, so several questions share a row; an answer to any of them counts
for the row.

Read-only and account-private: one account id in, never another. Nothing
here is stored. The tally is counted from attempt_answers each time, so it
can never disagree with the answers the engine recorded.
"""
from backend.db import migrate

# A row is judged only once the player has answered it this many times.
# Fewer than that and one lucky or unlucky question would label the row, so
# it stays "new" (owner decision, 2026-11-29: three answers).
MIN_ANSWERS = 3

# The share of correct answers that makes a judged row "strong", and so
# counted as mastered. With exactly three answers that means all three.
STRONG_SHARE = 0.8

# Below this share a judged row "needs work"; between the two it is
# "learning".
WEAK_SHARE = 0.5

# Settled, score-bearing attempts only -- the same filter the Profile's best
# Ranked score uses (see profile_stats): voids and tie-breaks never count.
# The grade is in `answer`; a question sent but never answered has NULL
# there and is not an answer at all. A timeout is an answer, and a wrong
# one: the player was asked and did not know in time.
_ANSWERS_SQL = """
    SELECT qv.bank_key,
           COUNT(*) AS seen,
           COUNT(*) FILTER (WHERE aa.answer = 'correct') AS correct
    FROM attempt_answers aa
    JOIN attempts a ON a.id = aa.attempt_id
    JOIN question_versions qv ON qv.id = aa.question_version_id
    WHERE a.account_id = %s
      AND a.state = 'finalized'
      AND a.mode IN ('normal', 'promotion')
      AND a.final_outcome IN ('completed', 'quit', 'disconnect', 'season_close')
      AND aa.answer IS NOT NULL
    GROUP BY qv.bank_key
"""


def status_of(seen: int, correct: int) -> str:
    """'new', 'strong', 'learning' or 'weak' for one tally."""
    if seen < MIN_ANSWERS:
        return "new"
    share = correct / seen
    if share >= STRONG_SHARE:
        return "strong"
    if share < WEAK_SHARE:
        return "weak"
    return "learning"


# A label whose ship-to address is in another state than its routing code,
# where the address decides (Ground OH 452 with a Kentucky address goes to
# BROWN). Filed under its own row: under ("OH", "452") it would read as a
# fact about Ohio, which it contradicts.
def address_row(question) -> tuple[str, str]:
    state = question.context.mode.split(":", 1)[1]
    return (f"{state} address", f"{question.source.state_label} {question.source.code_label}")


def _row_key(question) -> tuple[str, str]:
    if question.context.mode.startswith("address:"):
        return address_row(question)
    return (question.source.state_label, question.source.code_label)


def chart_rows(bank) -> list[dict]:
    """The bank's chart rows in bank order, each with its question ids.

    One row per (state, code) pair. `belts` are every belt the row can go
    to across services, in first-seen order; `digit` is the first digit of
    the ZIP range, or None for rows that are not a ZIP (Canada, Mexico, the
    suffix rules, an address rule).
    """
    rows: dict[tuple[str, str], dict] = {}
    for question in bank.questions:
        key = _row_key(question)
        row = rows.get(key)
        if row is None:
            first = key[1][:1]
            row = rows[key] = {
                "state": key[0],
                "code": key[1],
                "digit": first if first.isdigit() else None,
                "belts": [],
                "questions": [],
            }
        if question.correct_belt not in row["belts"]:
            row["belts"].append(question.correct_belt)
        row["questions"].append(question.canonical_id)
    return list(rows.values())


def progress(conn, account_id, bank) -> dict:
    """The account's chart progress: every row's tally, and the totals.

    Answers to a question the current bank no longer carries are ignored;
    there is no row to put them on.
    """
    tallies = {
        record["bank_key"]: (int(record["seen"]), int(record["correct"]))
        for record in migrate.fetch_all(conn, _ANSWERS_SQL, (account_id,))
    }
    rows = []
    digits: dict[str, list[int]] = {str(n): [0, 0] for n in range(10)}
    answers = mastered = 0
    for row in chart_rows(bank):
        seen = correct = 0
        for question_id in row["questions"]:
            q_seen, q_correct = tallies.get(question_id, (0, 0))
            seen += q_seen
            correct += q_correct
        status = status_of(seen, correct)
        answers += seen
        mastered += status == "strong"
        if row["digit"] is not None:
            digits[row["digit"]][0] += seen
            digits[row["digit"]][1] += correct
        rows.append({
            "state": row["state"],
            "code": row["code"],
            "belts": row["belts"],
            "seen": seen,
            "correct": correct,
            "status": status,
        })
    total = len(rows)
    return {
        "mastered": mastered,
        "total": total,
        "percent": round(mastered * 100 / total) if total else 0,
        "answers": answers,
        "min_answers": MIN_ANSWERS,
        "digits": [
            {"digit": digit, "seen": seen, "correct": correct, "status": status_of(seen, correct)}
            for digit, (seen, correct) in digits.items()
        ],
        "rows": rows,
    }
