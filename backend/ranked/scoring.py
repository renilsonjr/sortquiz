"""Ranked points maths (issue #9).

Turns the answers of one ended attempt into its result: raw score, applied
adjustment, and points and badge before and after. Pure arithmetic: no
database, no clock. Writing the result exactly once is the settlement step.

Rules are the owner's (decision record, Decisions 1-5): one capped balance,
the Quit penalty applied before the cap, the cap applied once to the final
result, and promotion replacing ordinary gains with cap + 1 on a perfect quiz.
"""
from dataclasses import dataclass

from backend.ranked import ranks

# difficulty -> (points when correct, points when wrong or timed out)
POINTS = {"easy": (10, -15), "medium": (20, -10), "hard": (30, -5)}
QUIT_PENALTY = -10

# DOK, safety and sort methods questions, by the attempt's mode: a bonus only
# ever adds (#619), and in a promotion a right answer adds nothing and the one
# miss costs ten (#620). `DOK` stands where a difficulty would.
DOK = "dok"
DOK_POINTS = {ranks.NORMAL: (20, 0), ranks.PROMOTION: (0, -10)}

# How far a balance may travel in either direction (audit M-3). The columns
# holding it are integer since migration 0040, which is far past anything
# the game can reach -- but a Challenger is deliberately uncapped, so
# without a rule a dedicated player simply keeps climbing, and the figure
# that stops them is a decision about the game rather than about storage.
#
# Owner decision 2026-11-16: clamp rather than let it run. So this is a real
# rule of the game -- a Challenger at the ceiling stops gaining, the way a
# capped badge does. The result screen already names that case: the overflow
# shows as "did not fit in Challenger", because a clamp and a badge cap
# produce the same shape.
#
# Owner decision 2026-11-25: 30000 was too low a stopping point, so the
# ceiling is 100000. At +300 for a perfect quiz that is about 334 of them.
# The columns were smallint (top 32767) and had to be widened first, which
# is what 0040 does; the two must stay in step, and
# backend/tests/test_db_balance_ledger_schema.py holds them to it.
#
# Owner decision 2026-12-09: 100000 was still too low, so the ceiling is
# 800000 -- about 2667 perfect quizzes. The columns are already integer, so
# 0058 only moves the CHECK rules; it still has to run before this code.
#
# Negative totals are a legitimate state: wrong answers deduct, and
# ranks.badge_for reads a negative total as Iron.
POINTS_CEILING = 800000
POINTS_FLOOR = -800000


def _within_bounds(points: int) -> int:
    return max(min(points, POINTS_CEILING), POINTS_FLOOR)

_PARTIAL_OUTCOMES = ("completed", "quit", "disconnect", "season_close")
_VOID_OUTCOMES = ("outage_void", "launch_reset")


@dataclass(frozen=True)
class Settlement:
    raw_score: int      # ordinary value of the answers, kept for history
    adjustment: int     # what was actually applied to the balance
    points_before: int
    points_after: int
    badge_before: str
    badge_after: str


def answer_points(difficulty: str, result: str | None, mode: str = ranks.NORMAL) -> int:
    """Ordinary points for one question. Unanswered (``None``) scores 0.

    ``mode`` matters only to a DOK question; every other is worth the same
    wherever it is asked.
    """
    try:
        correct, missed = DOK_POINTS[mode] if difficulty == DOK else POINTS[difficulty]
    except KeyError:
        raise ValueError(f"unknown difficulty: {difficulty!r}") from None
    if result is None:
        return 0
    if result == "correct":
        return correct
    if result in ("wrong", "timeout"):
        return missed
    raise ValueError(f"unknown answer result: {result!r}")


def raw_score(answers, mode: str = ranks.NORMAL) -> int:
    """Sum of ordinary points over ``(difficulty, result)`` pairs."""
    return sum(answer_points(difficulty, result, mode) for difficulty, result in answers)


def settle(points_before: int, mode: str, final_outcome: str, answers) -> Settlement:
    """Compute the result of one ended attempt."""
    if mode not in (ranks.NORMAL, ranks.PROMOTION):
        raise ValueError(f"unknown attempt mode: {mode!r}")
    if final_outcome not in _PARTIAL_OUTCOMES + _VOID_OUTCOMES:
        raise ValueError(f"unknown final outcome: {final_outcome!r}")
    answers = list(answers)
    raw = raw_score(answers, mode)
    badge_before = ranks.badge_for(points_before)
    cap = ranks.cap_for(badge_before)

    if final_outcome in _VOID_OUTCOMES:
        # a void changes nothing, so it does not even correct a total that is
        # already out of range: that would be a silent edit of a balance
        points_after = points_before
    elif mode == ranks.PROMOTION:
        points_after = _within_bounds(
            _promotion_result(points_before, cap, final_outcome, answers)
        )
    else:
        penalty = QUIT_PENALTY if final_outcome == "quit" else 0
        points_after = points_before + raw + penalty
        if cap is not None:
            # one cap on the whole result; overflow is discarded, never banked
            points_after = min(points_after, cap)
        points_after = _within_bounds(points_after)

    return Settlement(
        raw_score=raw,
        adjustment=points_after - points_before,
        points_before=points_before,
        points_after=points_after,
        badge_before=badge_before,
        badge_after=ranks.badge_for(points_after),
    )


def _promotion_result(points_before, cap, final_outcome, answers) -> int:
    perfect = (
        final_outcome == "completed"
        and bool(answers)
        and all(result == "correct" for _, result in answers)
    )
    if perfect and cap is not None:
        return cap + 1  # replaces the ordinary +300
    # correct answers add nothing; mistakes deduct their ordinary amount
    deductions = sum(
        min(answer_points(difficulty, result, ranks.PROMOTION), 0) for difficulty, result in answers
    )
    penalty = QUIT_PENALTY if final_outcome == "quit" else 0
    return points_before + deductions + penalty
