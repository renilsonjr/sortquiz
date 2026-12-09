"""Property tests for Ranked scoring, badges and leaderboard places.

The example tests (test_ranked_scoring.py, test_ranked_ranks.py,
test_ranked_standings.py) pin the owner's worked examples. These state the
rules that must hold for *every* input and check them against many random
ones, so a change that keeps the examples green but breaks a rule elsewhere
still fails.

Several properties guard bugs that were fixed before:

* #168 / #471 (audit M-3): a settled balance overflowed its column and the
  account could never finish another attempt. Now every settled total stays
  inside [POINTS_FLOOR, POINTS_CEILING], and a long run of play never errors.
* The cap rule (decision record, Decisions 1-5): overflow above a badge cap
  is discarded, never banked, and only a perfect promotion passes a cap.

No new dependency: the generator is the standard library's ``random`` with
fixed seeds, so a failure is reproducible. Each failure message names the
seed and the case. Set SORTQUIZ_PROPERTY_RUNS to run more cases locally.
"""
import os
import random
import re
import unittest
from pathlib import Path

from backend.ranked import ranks, scoring
from backend.ranked.standings import place_rows

RUNS = int(os.environ.get("SORTQUIZ_PROPERTY_RUNS", "2000"))
SEED = 20261205
REPO = Path(__file__).resolve().parents[2]

DIFFICULTIES = tuple(scoring.POINTS)
RESULTS = ("correct", "wrong", "timeout", None)
PARTIAL = ("completed", "quit", "disconnect", "season_close")
VOID = ("outage_void", "launch_reset")
OUTCOMES = PARTIAL + VOID
BADGE_ORDER = [badge for badge, _ in ranks.CAPS] + [ranks.TOP_BADGE]
CAP_VALUES = [cap for _, cap in ranks.CAPS]


def badge_index(badge):
    return BADGE_ORDER.index(badge)


def interesting_points(rng):
    """A balance inside the bounds, biased towards caps and edges."""
    pick = rng.random()
    if pick < 0.35:
        return rng.choice(CAP_VALUES) + rng.choice((-1, 0, 1))
    if pick < 0.45:
        edge = rng.choice((scoring.POINTS_CEILING, scoring.POINTS_FLOOR))
        return edge - rng.randint(0, 400) if edge > 0 else edge + rng.randint(0, 400)
    if pick < 0.55:
        return rng.randint(-300, 300)
    return rng.randint(scoring.POINTS_FLOOR, scoring.POINTS_CEILING)


def random_answers(rng, *, max_len=15):
    return [
        (rng.choice(DIFFICULTIES), rng.choice(RESULTS))
        for _ in range(rng.randint(0, max_len))
    ]


def perfect_quiz(rng):
    return [(rng.choice(DIFFICULTIES), "correct") for _ in range(rng.randint(1, 15))]


def cases(make, runs=RUNS, seed=SEED):
    """Yield (case_number, case) with one seeded generator per test."""
    rng = random.Random(seed)
    for number in range(runs):
        yield number, make(rng)


def settle_case(rng):
    mode = rng.choice((ranks.NORMAL, ranks.PROMOTION))
    answers = perfect_quiz(rng) if rng.random() < 0.15 else random_answers(rng)
    return interesting_points(rng), mode, rng.choice(OUTCOMES), answers


def clamp(points):
    return max(min(points, scoring.POINTS_CEILING), scoring.POINTS_FLOOR)


class BadgeProperties(unittest.TestCase):
    def test_badge_never_falls_as_points_rise(self):
        for n, p in cases(lambda r: r.randint(-5000, 10000)):
            self.assertLessEqual(
                badge_index(ranks.badge_for(p)), badge_index(ranks.badge_for(p + 1)),
                f"seed={SEED} case={n} points={p}",
            )

    def test_a_cap_belongs_to_its_badge_and_one_more_is_the_next(self):
        for i, (badge, cap) in enumerate(ranks.CAPS):
            self.assertEqual(ranks.badge_for(cap), badge)
            self.assertEqual(ranks.badge_for(cap + 1), BADGE_ORDER[i + 1])

    def test_a_badge_cap_holds_every_total_in_that_badge(self):
        for n, p in cases(lambda r: r.randint(-5000, 10000)):
            cap = ranks.cap_for(ranks.badge_for(p))
            if cap is not None:
                self.assertLessEqual(p, cap, f"seed={SEED} case={n} points={p}")

    def test_promotion_is_the_entry_exactly_at_a_cap(self):
        for n, p in cases(lambda r: r.randint(-2000, 6000)):
            expected = ranks.PROMOTION if p in CAP_VALUES else ranks.NORMAL
            self.assertEqual(ranks.entry_mode(p), expected, f"seed={SEED} case={n} points={p}")


class AnswerPointProperties(unittest.TestCase):
    def test_correct_earns_and_a_miss_costs_at_every_difficulty(self):
        for difficulty in DIFFICULTIES:
            with self.subTest(difficulty=difficulty):
                self.assertGreater(scoring.answer_points(difficulty, "correct"), 0)
                self.assertLess(scoring.answer_points(difficulty, "wrong"), 0)
                self.assertEqual(
                    scoring.answer_points(difficulty, "timeout"),
                    scoring.answer_points(difficulty, "wrong"),
                )
                self.assertEqual(scoring.answer_points(difficulty, None), 0)

    def test_raw_score_ignores_order_and_adds_across_parts(self):
        for n, (a, b) in cases(lambda r: (random_answers(r), random_answers(r))):
            shuffled = a + b
            random.Random(n).shuffle(shuffled)
            msg = f"seed={SEED} case={n} a={a} b={b}"
            self.assertEqual(scoring.raw_score(a + b), scoring.raw_score(a) + scoring.raw_score(b), msg)
            self.assertEqual(scoring.raw_score(shuffled), scoring.raw_score(a + b), msg)


class SettlementProperties(unittest.TestCase):
    def test_the_record_is_internally_consistent(self):
        for n, (before, mode, outcome, answers) in cases(settle_case):
            s = scoring.settle(before, mode, outcome, answers)
            msg = f"seed={SEED} case={n} before={before} mode={mode} outcome={outcome} answers={answers}"
            self.assertEqual(s.points_before, before, msg)
            self.assertEqual(s.adjustment, s.points_after - s.points_before, msg)
            self.assertEqual(s.raw_score, scoring.raw_score(answers), msg)
            self.assertEqual(s.badge_before, ranks.badge_for(before), msg)
            self.assertEqual(s.badge_after, ranks.badge_for(s.points_after), msg)

    def test_a_settled_total_stays_inside_the_bounds(self):
        # #168 / #471: an out-of-range total stopped an account for good.
        for n, (before, mode, outcome, answers) in cases(settle_case):
            s = scoring.settle(before, mode, outcome, answers)
            self.assertGreaterEqual(
                s.points_after, scoring.POINTS_FLOOR,
                f"seed={SEED} case={n} before={before} mode={mode} outcome={outcome}",
            )
            self.assertLessEqual(
                s.points_after, scoring.POINTS_CEILING,
                f"seed={SEED} case={n} before={before} mode={mode} outcome={outcome}",
            )

    def test_a_void_changes_nothing_in_either_mode(self):
        for n, (before, mode, _, answers) in cases(settle_case):
            for outcome in VOID:
                s = scoring.settle(before, mode, outcome, answers)
                self.assertEqual(s.adjustment, 0, f"seed={SEED} case={n} outcome={outcome}")

    def test_answer_order_never_changes_the_result(self):
        for n, (before, mode, outcome, answers) in cases(settle_case):
            shuffled = list(answers)
            random.Random(n).shuffle(shuffled)
            self.assertEqual(
                scoring.settle(before, mode, outcome, answers),
                scoring.settle(before, mode, outcome, shuffled),
                f"seed={SEED} case={n}",
            )

    def test_a_better_answer_never_lowers_the_result(self):
        # Turning one miss or blank into a correct answer can only help, in
        # either mode and for every outcome.
        for n, (before, mode, outcome, answers) in cases(settle_case):
            misses = [i for i, (_, result) in enumerate(answers) if result != "correct"]
            if not misses:
                continue
            i = random.Random(n).choice(misses)
            improved = list(answers)
            improved[i] = (answers[i][0], "correct")
            self.assertGreaterEqual(
                scoring.settle(before, mode, outcome, improved).points_after,
                scoring.settle(before, mode, outcome, answers).points_after,
                f"seed={SEED} case={n} before={before} mode={mode} outcome={outcome} answers={answers} improved index {i}",
            )

    def test_quitting_never_beats_finishing_the_same_answers(self):
        for n, (before, mode, _, answers) in cases(settle_case):
            quit_after = scoring.settle(before, mode, "quit", answers).points_after
            for outcome in ("completed", "disconnect", "season_close"):
                self.assertLessEqual(
                    quit_after, scoring.settle(before, mode, outcome, answers).points_after,
                    f"seed={SEED} case={n} before={before} mode={mode} vs {outcome}",
                )


class NormalModeProperties(unittest.TestCase):
    def normal_case(self, rng):
        return interesting_points(rng), rng.choice(PARTIAL), random_answers(rng)

    def test_overflow_above_a_cap_is_discarded_not_banked(self):
        for n, (before, outcome, answers) in cases(self.normal_case):
            s = scoring.settle(before, ranks.NORMAL, outcome, answers)
            cap = ranks.cap_for(s.badge_before)
            if cap is not None:
                self.assertLessEqual(s.points_after, cap, f"seed={SEED} case={n} before={before}")

    def test_a_normal_quiz_never_promotes(self):
        for n, (before, outcome, answers) in cases(self.normal_case):
            s = scoring.settle(before, ranks.NORMAL, outcome, answers)
            self.assertLessEqual(
                badge_index(s.badge_after), badge_index(s.badge_before),
                f"seed={SEED} case={n} before={before} answers={answers}",
            )

    def test_the_sign_of_the_change_follows_the_quiz(self):
        # A quiz worth points never takes any away, and one that costs points
        # never adds any; the cap and the bounds only ever shrink the change.
        for n, (before, outcome, answers) in cases(self.normal_case):
            s = scoring.settle(before, ranks.NORMAL, outcome, answers)
            worth = s.raw_score + (scoring.QUIT_PENALTY if outcome == "quit" else 0)
            msg = f"seed={SEED} case={n} before={before} worth={worth} adjustment={s.adjustment}"
            if worth >= 0:
                self.assertTrue(0 <= s.adjustment <= worth, msg)
            else:
                self.assertTrue(worth <= s.adjustment <= 0, msg)

    def test_with_no_cap_or_bound_in_reach_the_change_is_exactly_the_quiz(self):
        for n, (before, outcome, answers) in cases(self.normal_case):
            s = scoring.settle(before, ranks.NORMAL, outcome, answers)
            worth = s.raw_score + (scoring.QUIT_PENALTY if outcome == "quit" else 0)
            cap = ranks.cap_for(s.badge_before)
            target = before + worth
            if (cap is None or target <= cap) and clamp(target) == target:
                self.assertEqual(s.adjustment, worth, f"seed={SEED} case={n} before={before}")


class PromotionProperties(unittest.TestCase):
    def test_a_perfect_finished_promotion_sets_cap_plus_one(self):
        for n, (cap, answers) in cases(lambda r: (r.choice(CAP_VALUES), perfect_quiz(r))):
            s = scoring.settle(cap, ranks.PROMOTION, "completed", answers)
            self.assertEqual(s.points_after, cap + 1, f"seed={SEED} case={n} cap={cap}")
            self.assertEqual(badge_index(s.badge_after), badge_index(s.badge_before) + 1)

    def test_without_a_perfect_finish_a_promotion_never_gains(self):
        def case(rng):
            answers = perfect_quiz(rng) if rng.random() < 0.3 else random_answers(rng)
            return rng.choice(CAP_VALUES), rng.choice(PARTIAL), answers

        for n, (cap, outcome, answers) in cases(case):
            perfect = outcome == "completed" and answers and all(r == "correct" for _, r in answers)
            if perfect:
                continue
            s = scoring.settle(cap, ranks.PROMOTION, outcome, answers)
            self.assertLessEqual(
                s.adjustment, 0, f"seed={SEED} case={n} cap={cap} outcome={outcome} answers={answers}"
            )

    def test_a_promotion_only_costs_what_its_mistakes_cost(self):
        for n, (cap, outcome, answers) in cases(
            lambda r: (r.choice(CAP_VALUES), r.choice(PARTIAL), random_answers(r))
        ):
            s = scoring.settle(cap, ranks.PROMOTION, outcome, answers)
            if s.points_after == cap + 1:
                continue
            mistakes = sum(min(scoring.answer_points(d, r), 0) for d, r in answers)
            penalty = scoring.QUIT_PENALTY if outcome == "quit" else 0
            self.assertEqual(s.adjustment, mistakes + penalty, f"seed={SEED} case={n}")


class SeasonOfPlayProperties(unittest.TestCase):
    """Whole seasons of play through the same gate the engine uses."""

    def test_a_long_season_stays_in_bounds_and_climbs_one_badge_at_a_time(self):
        # #168: a dedicated Challenger once overflowed the balance and could
        # never settle again. Play long enough to hit the ceiling.
        rng = random.Random(SEED)
        for season in range(20):
            points = 0
            skill = rng.uniform(0.5, 1.0)
            for quiz in range(600):
                mode = ranks.entry_mode(points)  # the engine's only allowed entry
                answers = [
                    (d, "correct" if rng.random() < skill else rng.choice(("wrong", "timeout")))
                    for d in DIFFICULTIES for _ in range(5)
                ]
                outcome = rng.choices(PARTIAL + VOID, weights=(85, 5, 4, 1, 3, 2))[0]
                s = scoring.settle(points, mode, outcome, answers)
                msg = f"seed={SEED} season={season} quiz={quiz} points={points} mode={mode}"
                self.assertLessEqual(badge_index(s.badge_after), badge_index(s.badge_before) + 1, msg)
                self.assertTrue(scoring.POINTS_FLOOR <= s.points_after <= scoring.POINTS_CEILING, msg)
                points = s.points_after

    def test_a_perfect_player_reaches_the_ceiling_and_stays_there(self):
        perfect = [(d, "correct") for d in DIFFICULTIES for _ in range(5)]
        points, seen = 0, []
        # enough perfect quizzes to arrive and then sit there for a while
        for _ in range(scoring.POINTS_CEILING // 250):
            s = scoring.settle(points, ranks.entry_mode(points), "completed", perfect)
            points = s.points_after
            seen.append(s.badge_after)
        self.assertEqual(points, scoring.POINTS_CEILING)
        # every badge was reached in order, none skipped
        self.assertEqual(list(dict.fromkeys(seen)), BADGE_ORDER[1:] if seen[0] != "Iron" else BADGE_ORDER)


class PlaceProperties(unittest.TestCase):
    def board_case(self, rng):
        pool = [rng.randint(-200, 5000) for _ in range(rng.randint(1, 6))]
        points = sorted((rng.choice(pool) for _ in range(rng.randint(0, 25))), reverse=True)
        return [
            {"id": f"id-{i}", "username": f"u{i:02d}", "tag": "0000", "points": p}
            for i, p in enumerate(points)
        ]

    def test_place_is_one_more_than_the_players_strictly_ahead(self):
        for n, rows in cases(self.board_case, runs=RUNS // 4):
            placed = place_rows(rows)
            self.assertEqual([r.account_id for r in placed], [r["id"] for r in rows])
            for row in placed:
                ahead = sum(1 for other in rows if other["points"] > row.points)
                self.assertEqual(row.place, ahead + 1, f"seed={SEED} case={n} points={[r['points'] for r in rows]}")

    def test_tied_means_someone_else_has_the_same_points(self):
        for n, rows in cases(self.board_case, runs=RUNS // 4):
            for row in place_rows(rows):
                others = sum(1 for other in rows if other["points"] == row.points) - 1
                self.assertEqual(row.tied, others > 0, f"seed={SEED} case={n}")
                self.assertEqual(row.badge, ranks.badge_for(row.points))


class FrontendAgreesWithTheServer(unittest.TestCase):
    """The browser repeats the caps and the point values in its own words."""

    def test_the_profile_caps_match_the_server_caps(self):
        source = (REPO / "src" / "app.js").read_text(encoding="utf-8")
        found = re.search(r"const BADGE_CAP = \{([^}]*)\}", source)
        self.assertIsNotNone(found, "BADGE_CAP not found in src/app.js")
        client = {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", found.group(1))}
        self.assertEqual(client, dict(ranks.CAPS))

    def test_the_rules_screen_states_the_server_points(self):
        source = (REPO / "src" / "rules.js").read_text(encoding="utf-8")
        for difficulty, (right, wrong) in scoring.POINTS.items():
            line = f"{difficulty.capitalize()}: +{right} right, {wrong} wrong."
            self.assertIn(line, source)
        self.assertIn(f"costs an extra {scoring.QUIT_PENALTY}.", source)


if __name__ == "__main__":
    unittest.main()
