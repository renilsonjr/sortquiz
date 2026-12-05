"""Property tests for the prize tie-breaks and the instability flag.

The pure rules behind who wins the three hats (``prize_tie``,
``decide_round``, ``resolve_prizes``) and behind the private connection
review flag (``qualifying_run``), checked against many random inputs.
See test_ranked_scoring_properties.py for how the cases are generated.

Bugs these guard:

* 5a9a973: a tie sent straight to the owner had nobody placed in it, so the
  prize pass read the players as undecided and opened a second group. The
  pure half of that rule: while anyone in reach of a hat is waiting
  (``pending``), the prize pass must wait too, and never asks for a group.
"""
import random
import unittest
from datetime import datetime, timedelta, timezone

from backend.ranked import instability, tiebreaks
from backend.ranked.standings import place_rows
from backend.tests.test_ranked_scoring_properties import RUNS, SEED, cases

HATS = tiebreaks.HATS
STATUS_RANK = {"no_hat": 0, "owner_selection": 1, "next_round": 1, "hat": 2}


def board(rng, size=None):
    size = rng.randint(0, 9) if size is None else size
    pool = [rng.randint(0, 3000) for _ in range(rng.randint(1, 4))]
    points = sorted((rng.choice(pool) for _ in range(size)), reverse=True)
    return place_rows(
        [{"id": f"p{i}", "username": f"u{i}", "tag": "0", "points": p} for i, p in enumerate(points)]
    )


def levels_of(rows, state="plain"):
    out = []
    for row in rows:
        if out and out[-1][0] == row.points:
            out[-1][1].append((row.account_id, state))
        else:
            out.append((row.points, [(row.account_id, state)]))
    return [level for _, level in out]


class PrizeTieProperties(unittest.TestCase):
    def test_a_quiz_runs_only_when_more_players_compete_than_there_are_hats(self):
        for n, rows in cases(board):
            tie = tiebreaks.prize_tie(rows)
            msg = f"seed={SEED} case={n} points={[r.points for r in rows]}"
            if len(rows) < HATS:
                self.assertIsNone(tie, msg)
                continue
            third = rows[HATS - 1].points
            contenders = [r for r in rows if r.points >= third]
            if len(contenders) <= HATS:
                self.assertIsNone(tie, msg)
                continue
            self.assertIsNotNone(tie, msg)
            above = sum(1 for r in rows if r.points > third)
            self.assertEqual(tie.tied_points, third, msg)
            self.assertEqual(above + tie.hats_available, HATS, msg)
            self.assertGreaterEqual(tie.hats_available, 1, msg)
            self.assertGreater(len(tie.account_ids), tie.hats_available, msg)
            self.assertEqual(set(tie.account_ids), {r.account_id for r in rows if r.points == third}, msg)


def round_case(rng):
    challenger = rng.random() < 0.5
    max_rounds = tiebreaks.CHALLENGER_MAX_ROUNDS if challenger else tiebreaks.LOWER_MAX_ROUNDS
    results = []
    for i in range(rng.randint(2, 7)):
        outcome = rng.choices(("completed", "incomplete", "no_show"), weights=(70, 15, 15))[0]
        score = rng.randint(0, 5) if outcome == "completed" else None
        results.append(tiebreaks.RoundResult(f"p{i}", outcome, score))
    hats = rng.randint(1, min(HATS, len(results) - 1))
    return results, hats, challenger, rng.randint(1, max_rounds)


class DecideRoundProperties(unittest.TestCase):
    def test_every_player_gets_exactly_one_known_status(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            self.assertEqual(set(d.statuses), {r.account_id for r in results}, f"case={n}")
            allowed = {"hat", "no_hat", "owner_selection", "next_round"} | ({"excluded"} if challenger else set())
            self.assertLessEqual(set(d.statuses.values()), allowed, f"case={n}")

    def test_never_more_hats_than_the_round_decides(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            given = sum(1 for s in d.statuses.values() if s == "hat")
            self.assertLessEqual(given + d.next_round_hats, hats, f"seed={SEED} case={n} {results} hats={hats}")

    def test_a_next_round_is_a_real_tie_inside_the_round_limit(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            again = [r for r in results if d.statuses[r.account_id] == "next_round"]
            msg = f"seed={SEED} case={n} {results} hats={hats} round={rnd}"
            self.assertEqual(bool(again), d.next_round_hats > 0, msg)
            if again:
                limit = tiebreaks.CHALLENGER_MAX_ROUNDS if challenger else tiebreaks.LOWER_MAX_ROUNDS
                self.assertLess(rnd, limit, msg)
                self.assertGreater(len(again), d.next_round_hats, msg)
                self.assertEqual(len({r.score for r in again}), 1, msg)

    def test_a_higher_score_never_does_worse_and_equal_scores_fare_alike(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            done = [r for r in results if r.outcome == "completed"]
            for a in done:
                for b in done:
                    sa, sb = STATUS_RANK[d.statuses[a.account_id]], STATUS_RANK[d.statuses[b.account_id]]
                    msg = f"seed={SEED} case={n} {a} -> {d.statuses[a.account_id]}, {b} -> {d.statuses[b.account_id]}"
                    if a.score > b.score:
                        self.assertGreaterEqual(sa, sb, msg)
                    if a.score == b.score:
                        self.assertEqual(d.statuses[a.account_id], d.statuses[b.account_id], msg)

    def test_finishing_outranks_not_finishing(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            others_win = any(
                d.statuses[r.account_id] == "hat" for r in results if r.outcome != "completed"
            )
            if others_win:
                self.assertTrue(
                    all(d.statuses[r.account_id] == "hat" for r in results if r.outcome == "completed"),
                    f"seed={SEED} case={n} {results} {d.statuses}",
                )

    def test_a_challenger_who_does_not_finish_is_excluded_and_only_they_are(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            for r in results:
                excluded = d.statuses[r.account_id] == "excluded"
                self.assertEqual(excluded, challenger and r.outcome != "completed", f"case={n} {r}")

    def test_the_owner_picks_among_finishers_only_after_the_last_round(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            limit = tiebreaks.CHALLENGER_MAX_ROUNDS if challenger else tiebreaks.LOWER_MAX_ROUNDS
            for r in results:
                if r.outcome == "completed" and d.statuses[r.account_id] == "owner_selection":
                    self.assertEqual(rnd, limit, f"seed={SEED} case={n}")

    def test_when_every_finisher_differs_and_fits_nobody_is_left_out(self):
        for n, (results, hats, challenger, rnd) in cases(round_case):
            done = [r for r in results if r.outcome == "completed"]
            if len(done) > hats or len({r.score for r in done}) != len(done):
                continue
            d = tiebreaks.decide_round(results, hats, challenger=challenger, round_number=rnd)
            for r in done:
                self.assertEqual(d.statuses[r.account_id], "hat", f"seed={SEED} case={n}")


STATES = ("plain", "winner", "loser", "excluded", "pending")


def levels_case(rng):
    levels, i = [], 0
    for _ in range(rng.randint(1, 6)):
        size = rng.randint(1, 4)
        if rng.random() < 0.6:
            states = ["plain"] * size
        else:
            states = [rng.choice(STATES[1:]) for _ in range(size)]
        levels.append([(f"p{i + k}", s) for k, s in enumerate(states)])
        i += size
    return levels


class ResolvePrizesProperties(unittest.TestCase):
    def test_winners_are_distinct_entitled_and_at_most_three(self):
        for n, levels in cases(levels_case):
            out = tiebreaks.resolve_prizes(levels)
            state = {a: s for level in levels for a, s in level}
            msg = f"seed={SEED} case={n} {levels} -> {out}"
            self.assertLessEqual(len(out.winners), HATS, msg)
            self.assertEqual(len(set(out.winners)), len(out.winners), msg)
            for a in out.winners:
                self.assertIn(state[a], ("winner", "plain"), msg)

    def test_a_requested_group_is_a_real_tie_of_undecided_players(self):
        for n, levels in cases(levels_case):
            out = tiebreaks.resolve_prizes(levels)
            if out.kind != "needs_group":
                continue
            state = {a: s for level in levels for a, s in level}
            msg = f"seed={SEED} case={n} {levels} -> {out}"
            self.assertGreaterEqual(out.tie_hats, 1, msg)
            self.assertGreater(len(out.tie_accounts), out.tie_hats, msg)
            self.assertTrue(all(state[a] == "plain" for a in out.tie_accounts), msg)
            level_of = {a: i for i, level in enumerate(levels) for a, _ in level}
            self.assertEqual(len({level_of[a] for a in out.tie_accounts}), 1, msg)

    def test_while_anyone_in_reach_is_waiting_nothing_is_decided(self):
        # 5a9a973: waiting players were read as undecided and a second group
        # was opened for them.
        for n, levels in cases(levels_case):
            out = tiebreaks.resolve_prizes(levels)
            hats, reached_pending = HATS, False
            for level in levels:
                if hats == 0:
                    break
                live = [s for _, s in level if s != "excluded"]
                if "pending" in live:
                    reached_pending = True
                    break
                if "winner" in live:
                    hats -= min(hats, live.count("winner"))
                elif "loser" not in live and live:
                    if live.count("plain") > hats:
                        break
                    hats -= live.count("plain")
            self.assertEqual(out.kind == "pending", reached_pending, f"seed={SEED} case={n} {levels} -> {out}")

    def test_with_no_groups_it_agrees_with_prize_tie(self):
        # Two functions answer "is a quiz needed?" for the same board; they
        # must give the same answer.
        for n, rows in cases(board):
            tie = tiebreaks.prize_tie(rows)
            out = tiebreaks.resolve_prizes(levels_of(rows))
            msg = f"seed={SEED} case={n} points={[r.points for r in rows]} -> {out}"
            if tie is None:
                self.assertEqual(out.kind, "final", msg)
                self.assertEqual(list(out.winners), [r.account_id for r in rows[:len(out.winners)]], msg)
                self.assertEqual(len(out.winners), min(HATS, len(rows)) if len(rows) <= HATS else
                                 sum(1 for r in rows if r.points >= rows[HATS - 1].points), msg)
            else:
                self.assertEqual(out.kind, "needs_group", msg)
                self.assertEqual(set(out.tie_accounts), set(tie.account_ids), msg)
                self.assertEqual(out.tie_hats, tie.hats_available, msg)

    def test_excluding_a_player_takes_no_hat_from_anyone_else(self):
        # The Q14 backfill hands a freed hat down; it never takes one back.
        for n, levels in cases(levels_case):
            before = tiebreaks.resolve_prizes(levels)
            if before.kind != "final" or not before.winners:
                continue
            gone = random.Random(n).choice(before.winners)
            after_levels = [[(a, "excluded" if a == gone else s) for a, s in level] for level in levels]
            after = tiebreaks.resolve_prizes(after_levels)
            if after.kind != "final":
                continue  # the freed hat may need a new group first
            self.assertLessEqual(
                set(before.winners) - {gone}, set(after.winners),
                f"seed={SEED} case={n} {levels} excluding {gone}: {before.winners} -> {after.winners}",
            )


T0 = datetime(2026, 12, 1, tzinfo=timezone.utc)


def events_case(rng):
    events, t = [], T0
    for _ in range(rng.randint(0, 14)):
        t += timedelta(milliseconds=rng.choice((0, 500, 2000, 4999, 5000, 5001, 9000)))
        events.append((rng.choices(("loss", "recovery", "expiry"), weights=(5, 4, 1))[0], t))
    rng.shuffle(events)
    return events


def interruptions_case(rng):
    """Clean loss/recovery pairs, spaced right at the 5-second line."""
    events, loss_at = [], T0
    for _ in range(rng.randint(3, 9)):
        events.append(("loss", loss_at))
        events.append(("recovery", loss_at + timedelta(milliseconds=rng.choice((0, 300, 1000)))))
        loss_at += timedelta(milliseconds=rng.choice((1000, 4000, 4999, 5000, 5001)))
    return events


def oracle_run(losses):
    """The first four consecutive distinct losses with every gap under 5 s."""
    gap = timedelta(seconds=instability.MAX_GAP_SECONDS)
    for end in range(instability.RUN_LENGTH - 1, len(losses)):
        window = losses[end - instability.RUN_LENGTH + 1:end + 1]
        if all(b - a < gap for a, b in zip(window, window[1:])):
            return instability.Run(window[0], window[-1])
    return None


class InstabilityProperties(unittest.TestCase):
    def test_losses_come_out_in_time_order_and_never_outnumber_loss_events(self):
        for n, events in cases(events_case):
            losses = instability.distinct_losses(events)
            self.assertEqual(losses, sorted(losses), f"case={n}")
            self.assertLessEqual(len(losses), sum(1 for k, _ in events if k == "loss"), f"case={n}")

    def test_a_repeated_loss_with_no_recovery_counts_once(self):
        for n, events in cases(events_case):
            repeated = events + [("loss", t) for k, t in events if k == "loss"]
            self.assertEqual(
                instability.distinct_losses(repeated), instability.distinct_losses(events),
                f"seed={SEED} case={n} {events}",
            )

    def test_the_flag_matches_a_brute_force_reading_of_the_rule(self):
        for n, events in cases(events_case):
            losses = instability.distinct_losses(events)
            self.assertEqual(instability.qualifying_run(events), oracle_run(losses), f"seed={SEED} case={n}")

    def test_the_flag_matches_the_rule_at_the_five_second_line(self):
        # A gap of exactly five seconds starts a new run (Decision 7).
        for n, events in cases(interruptions_case):
            losses = instability.distinct_losses(events)
            self.assertEqual(
                instability.qualifying_run(events), oracle_run(losses),
                f"seed={SEED} case={n} gaps={[b - a for a, b in zip(losses, losses[1:])]}",
            )

    def test_an_expiry_neither_adds_a_loss_nor_ends_one(self):
        for n, events in cases(events_case):
            rng = random.Random(n)
            extra = [("expiry", t) for _, t in rng.sample(events, k=min(3, len(events)))]
            self.assertEqual(
                instability.distinct_losses(events + extra),
                instability.distinct_losses([e for e in events if e[0] != "expiry"]),
                f"seed={SEED} case={n} {events}",
            )

    def test_the_flag_does_not_depend_on_the_hour_or_input_order(self):
        for n, events in cases(events_case):
            shift = timedelta(seconds=random.Random(n).randint(-10**6, 10**6))
            moved = [(k, t + shift) for k, t in reversed(events)]
            run, moved_run = instability.qualifying_run(events), instability.qualifying_run(moved)
            self.assertEqual(run is None, moved_run is None, f"case={n}")
            if run:
                self.assertEqual(moved_run.first_loss_at - shift, run.first_loss_at, f"case={n}")
                self.assertEqual(moved_run.last_loss_at - shift, run.last_loss_at, f"case={n}")

    def test_a_qualifying_run_spans_under_fifteen_seconds(self):
        span = timedelta(seconds=instability.MAX_GAP_SECONDS * (instability.RUN_LENGTH - 1))
        for n, events in cases(events_case):
            run = instability.qualifying_run(events)
            if run:
                self.assertLess(run.last_loss_at - run.first_loss_at, span, f"case={n}")


if __name__ == "__main__":
    unittest.main()
