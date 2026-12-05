"""Model-based property tests for the Ranked attempt engine and settlement.

test_ranked_engine.py walks the owner's scenarios one at a time. This drives
the real engine, on the real database schema, through random sequences of
what a phone and the server can do to one attempt -- waits of every length,
heartbeats, reading the question, answering right, wrong, late or with no
belt, Next, Quit, the stale-attempt sweep and settlement -- and after every
step checks the rules that must hold whatever the order:

* an ending is final: once ``terminal_pending`` an attempt never runs again,
  and its outcome never changes;
* the quiz runs forward only: questions are sent in order, at most one is
  open, and a question is sent only after the one before it is resolved;
* an answer is locked: once given it never changes, and nothing moves a
  deadline (always ``first_sent_at`` + the mode's seconds);
* a right or wrong answer was accepted on time; a timeout was late or ended
  by a disconnect;
* the connection clock (Decision 5): a call that arrives after 18 s of
  silence (3 s to notice the loss + 15 s of grace) finds the attempt over,
  and an attempt never ends as a disconnect without such a silence;
* ``completed`` means the quiz was played out -- all fifteen, or for a
  promotion, up to its first miss (#268) -- and ``quit`` only follows a Quit;
* settlement applies the scoring rules to the stored answers exactly once
  (#9): settling again, or sweeping again, never moves the balance.

The random choices are seeded; a failure names the seed, the case and the
steps that led to it. SORTQUIZ_PROPERTY_RUNS scales the number of cases.
"""
import os
import random
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

from backend.db import migrate, settings
from backend.ranked import engine, modes, ranks, scoring, settlement
from backend.tests.ranked_helpers import make_unconstrained_bank
from backend.tests.test_ranked_clock import FakeClock

SEED = 20261205
RUNS = int(os.environ.get("SORTQUIZ_PROPERTY_RUNS", "2000"))
CASES = max(10, RUNS // 50)
STEPS = 45

CORRECT = "GOLD"   # every question in the unconstrained bank is GOLD
WRONG = "YELLOW"
# Decision 5's numbers, written out rather than read from the engine, so a
# change there is caught here: 3 s of silence is a loss, then 15 s of grace.
SILENCE_LIMIT = 3 + 15
ENDED = ("terminal_pending", "finalized")
STATE_ORDER = {"active": 0, "grace": 0, "terminal_pending": 1, "finalized": 2}
# waits chosen around every line the engine draws: the 3 s loss, the 10 s
# question deadline, the 18 s end of grace
WAITS = (0.2, 1, 2.9, 3, 3.1, 5, 9.9, 10, 10.1, 12, 17.9, 18, 18.1, 25)
OPS = ("wait", "wait", "heartbeat", "read", "answer", "answer", "answer",
       "next", "next", "quit", "sweep", "settle")
# a player who keeps up: reads, answers and taps Next, with short pauses, so
# whole quizzes (and the final question's own rules) are reached too
DILIGENT = ("read", "answer", "answer", "next", "next", "heartbeat", "wait")
DILIGENT_WAITS = (0.2, 1, 2, 2.9, 9.9, 10.1)
EXPECTED_REFUSALS = (
    engine.AttemptEndedError, engine.AnswerRejectedError, engine.NotAnsweredError,
    settlement.AttemptNotEndedError,
)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class EngineProperties(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None

    def setUp(self):
        try:
            migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.clock = FakeClock(datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc))
        self.bank = make_unconstrained_bank(tempfile.mkdtemp())
        migrate.execute(
            self.conn,
            "INSERT INTO seasons (phase, label) VALUES ('pre_season', 'property-season')",
        )
        self.conn.commit()

    # -- reading the database --------------------------------------------

    def _account(self, n, points):
        tag = f"P{n:05d}"
        row = migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (username, username_lower, tag)"
            " VALUES (%s, %s, %s) RETURNING id",
            (f"prop_{tag.lower()}", f"prop_{tag.lower()}", tag),
        )
        if points:
            migrate.execute(
                self.conn,
                "INSERT INTO balances (account_id, current_points) VALUES (%s, %s)",
                (row["id"], points),
            )
        self.conn.commit()
        return row["id"]

    def _snapshot(self, attempt_id, account_id):
        attempt = migrate.fetch_one(
            self.conn,
            "SELECT mode, state, final_outcome FROM attempts WHERE id = %s",
            (attempt_id,),
        )
        answers = migrate.fetch_all(
            self.conn,
            "SELECT seq, first_sent_at, deadline_at, answer, accepted_at, qv.difficulty"
            " FROM attempt_answers aa JOIN question_versions qv ON qv.id = aa.question_version_id"
            " WHERE aa.attempt_id = %s ORDER BY seq",
            (attempt_id,),
        )
        balance = migrate.fetch_one(
            self.conn, "SELECT current_points FROM balances WHERE account_id = %s", (account_id,)
        )
        settled = migrate.fetch_one(
            self.conn,
            "SELECT raw_score, adjustment FROM settlements WHERE attempt_id = %s",
            (attempt_id,),
        )
        self.conn.commit()
        return {
            "attempt": dict(attempt),
            "answers": [dict(r) for r in answers],
            "points": balance["current_points"] if balance else 0,
            "settlement": dict(settled) if settled else None,
        }

    # -- one random case ---------------------------------------------------

    def _run_case(self, case, rng):
        promotion = rng.random() < 0.35
        start_points = rng.choice([cap for _, cap in ranks.CAPS]) if promotion else rng.choice((0, 0, 240, 3990))
        mode = ranks.PROMOTION if promotion else ranks.NORMAL
        account_id = self._account(case, start_points)
        attempt_id = engine.start_attempt(
            self.conn, account_id, clock=self.clock, bank=self.bank, mode=mode
        )
        seconds = modes.settings_for(mode).question_seconds
        count = modes.settings_for(mode).question_count
        model = {"last_touch": self.clock.now(), "quit_called": False,
                 "silence_seen": False, "settled_points": None}
        diligent = rng.random() < 0.5
        ops, waits, steps = (DILIGENT, DILIGENT_WAITS, 160) if diligent else (OPS, WAITS, STEPS)
        trail = [f"start {mode} at {start_points}" + (" (diligent)" if diligent else "")]
        before = self._snapshot(attempt_id, account_id)
        self._check(before, None, model, seconds, count, start_points, trail, case)

        for _ in range(steps):
            op = rng.choice(ops)
            live = before["attempt"]["state"] not in ENDED
            silent = (self.clock.now() - model["last_touch"]).total_seconds()
            # settlement reads ended attempts only; every other call runs the
            # engine's connection clock first
            clocked = op not in ("wait", "settle")
            if live and silent >= SILENCE_LIMIT and clocked:
                model["silence_seen"] = True
            touched = False
            label = op
            try:
                if op == "wait":
                    dt = rng.choice(waits)
                    self.clock.advance(dt)
                    label = f"wait {dt}"
                elif op == "heartbeat":
                    engine.heartbeat(self.conn, attempt_id, clock=self.clock)
                    touched = True
                elif op == "read":
                    engine.current_question(self.conn, attempt_id, clock=self.clock, bank=self.bank)
                elif op == "answer":
                    open_row = next((a for a in before["answers"] if a["answer"] is None), None)
                    seq = open_row["seq"] if open_row and rng.random() < 0.85 else rng.randint(1, count)
                    choice = rng.choice((CORRECT,) * (12 if diligent else 2) + (WRONG, None))
                    label = f"answer {seq} {choice}"
                    touched = True  # a refused answer still counts as activity
                    engine.submit_answer(self.conn, attempt_id, seq, choice, clock=self.clock, bank=self.bank)
                elif op == "next":
                    touched = True
                    engine.advance(self.conn, attempt_id, clock=self.clock)
                elif op == "quit":
                    model["quit_called"] = model["quit_called"] or live
                    touched = True
                    engine.quit_attempt(self.conn, attempt_id, clock=self.clock)
                elif op == "sweep":
                    engine.expire_stale_attempts(self.conn, clock=self.clock, account_id=account_id)
                elif op == "settle":
                    if rng.random() < 0.5:
                        settlement.settle_pending(self.conn, clock=self.clock, account_id=account_id)
                    else:
                        settlement.settle_attempt(self.conn, attempt_id, clock=self.clock)
            except engine.AttemptEndedError:
                touched = False
            except EXPECTED_REFUSALS:
                pass
            trail.append(label)
            after = self._snapshot(attempt_id, account_id)
            if touched and after["attempt"]["state"] not in ENDED:
                model["last_touch"] = self.clock.now()
            if clocked and live and silent >= SILENCE_LIMIT:
                self.assertIn(
                    after["attempt"]["state"], ENDED,
                    self._why(case, trail, f"a call {silent:.1f}s into a silence found the attempt still running"),
                )
            self._check(after, before, model, seconds, count, start_points, trail, case)
            before = after

        # finish: whatever happened, the sweep and settlement end it cleanly
        self.clock.advance(SILENCE_LIMIT + 1)
        engine.expire_stale_attempts(self.conn, clock=self.clock, account_id=account_id)
        model["silence_seen"] = model["silence_seen"] or before["attempt"]["state"] not in ENDED
        settlement.settle_pending(self.conn, clock=self.clock, account_id=account_id)
        trail.append("final sweep + settle")
        after = self._snapshot(attempt_id, account_id)
        self.assertEqual(after["attempt"]["state"], "finalized", self._why(case, trail, "not finalized at the end"))
        self._check(after, before, model, seconds, count, start_points, trail, case)

    # -- the rules ---------------------------------------------------------

    def _why(self, case, trail, message):
        return f"seed={SEED} case={case}: {message}\n  steps: {' | '.join(trail[-14:])}"

    def _check(self, now, before, model, seconds, count, start_points, trail, case):
        why = lambda m: self._why(case, trail, m)  # noqa: E731
        att, answers = now["attempt"], now["answers"]

        # an ending is final
        if before:
            b = before["attempt"]
            self.assertGreaterEqual(STATE_ORDER[att["state"]], STATE_ORDER[b["state"]], why("state went backwards"))
            if b["final_outcome"] is not None:
                self.assertEqual(att["final_outcome"], b["final_outcome"], why("the outcome changed"))
        self.assertEqual(att["state"] in ENDED, att["final_outcome"] is not None, why("ended without an outcome"))

        # forward only, one open question, locked answers, fixed deadlines
        seqs = [a["seq"] for a in answers]
        self.assertEqual(seqs, list(range(1, len(seqs) + 1)), why(f"questions not in order: {seqs}"))
        self.assertGreaterEqual(len(seqs), 1, why("question 1 was not sent"))
        self.assertLessEqual(len(seqs), count, why("more questions than the mode has"))
        open_seqs = [a["seq"] for a in answers if a["answer"] is None]
        self.assertLessEqual(len(open_seqs), 1, why(f"several questions open: {open_seqs}"))
        if open_seqs:
            self.assertEqual(open_seqs[0], len(seqs), why("an earlier question is still open"))
        if before:
            self.assertGreaterEqual(len(seqs), len(before["answers"]), why("a sent question disappeared"))
            for old, new in zip(before["answers"], answers):
                self.assertEqual(new["deadline_at"], old["deadline_at"], why(f"deadline of {new['seq']} moved"))
                if old["answer"] is not None:
                    self.assertEqual((new["answer"], new["accepted_at"]), (old["answer"], old["accepted_at"]),
                                     why(f"answer {new['seq']} changed"))
        for a in answers:
            self.assertEqual(a["deadline_at"] - a["first_sent_at"], timedelta(seconds=seconds),
                             why(f"question {a['seq']} has the wrong time limit"))
            if a["answer"] in ("correct", "wrong"):
                self.assertLessEqual(a["accepted_at"], a["deadline_at"], why(f"{a['answer']} accepted late on {a['seq']}"))
            if a["answer"] == "timeout":
                self.assertTrue(a["accepted_at"] > a["deadline_at"] or att["final_outcome"] == "disconnect",
                                why(f"timeout on {a['seq']} before its deadline"))
        for prev, nxt in zip(answers, answers[1:]):
            self.assertLessEqual(prev["accepted_at"], nxt["first_sent_at"], why(f"{nxt['seq']} sent before {prev['seq']} was resolved"))

        # how it ended
        graded = [a["answer"] for a in answers]
        if att["mode"] == ranks.PROMOTION:
            misses = [i for i, g in enumerate(graded) if g not in (None, "correct")]
            if misses:
                self.assertEqual(misses[0], len(graded) - 1, why("a promotion went on after a miss"))
        if att["final_outcome"] == "completed":
            if att["mode"] == ranks.PROMOTION and graded and graded[-1] != "correct":
                self.assertTrue(all(g == "correct" for g in graded[:-1]), why("completed promotion with an early miss"))
            else:
                self.assertEqual(len(graded), count, why("completed before the last question"))
            self.assertNotIn(None, graded, why("completed with a question open"))
        if att["final_outcome"] == "quit":
            self.assertTrue(model["quit_called"], why("ended as quit without a Quit"))
        if att["final_outcome"] == "disconnect":
            self.assertTrue(model["silence_seen"], why("disconnect without 18 s of silence"))

        # settlement: the scoring rules, applied once
        if att["state"] == "finalized":
            s = now["settlement"]
            self.assertIsNotNone(s, why("finalized without a settlement row"))
            expected = scoring.settle(start_points, att["mode"], att["final_outcome"],
                                      [(a["difficulty"].lower(), a["answer"]) for a in answers])
            self.assertEqual(s["adjustment"], expected.adjustment, why("adjustment differs from the scoring rules"))
            self.assertEqual(now["points"], expected.points_after, why("balance differs from the scoring rules"))
            if model["settled_points"] is not None:
                self.assertEqual(now["points"], model["settled_points"], why("the balance moved after settlement"))
            model["settled_points"] = now["points"]
        else:
            self.assertIsNone(now["settlement"], why("settled before the attempt ended"))
            self.assertEqual(now["points"], start_points, why("points moved before settlement"))

    # -- the runs ----------------------------------------------------------

    def test_random_play_keeps_every_rule(self):
        rng = random.Random(SEED)
        for case in range(CASES):
            self._run_case(case, rng)

    def test_random_play_near_the_edges(self):
        # the same rules, with the waits that sit exactly on a line weighted up
        global WAITS
        saved = WAITS
        WAITS = (2.9, 3, 3.1, 9.9, 10, 10.1, 17.9, 18, 18.1)
        try:
            rng = random.Random(SEED + 1)
            for case in range(CASES):
                self._run_case(10_000 + case, rng)
        finally:
            WAITS = saved


if __name__ == "__main__":
    unittest.main()
