"""Chart progress: how much of the chart a player knows (data rules).

The first class needs no database: it pins how answers are judged and how
the reviewed bank folds into chart rows. The second builds rows by hand and
reads them back, the way test_profile_stats.py does. What the endpoint lets
out is in test_ranked_progress_router.py.
"""
import unittest

from backend.db import migrate, settings
from backend.ranked import chart_progress
from backend.ranked_bank.catalog import load_reviewed_bank


class JudgingTests(unittest.TestCase):
    def test_fewer_than_three_answers_is_new_whatever_the_score(self):
        for seen, correct in [(0, 0), (1, 1), (2, 2), (2, 0)]:
            self.assertEqual(chart_progress.status_of(seen, correct), "new", (seen, correct))

    def test_three_answers_need_all_three_to_be_strong(self):
        self.assertEqual(chart_progress.status_of(3, 3), "strong")
        self.assertEqual(chart_progress.status_of(3, 2), "learning")
        self.assertEqual(chart_progress.status_of(3, 1), "weak")
        self.assertEqual(chart_progress.status_of(3, 0), "weak")

    def test_eighty_percent_is_strong_and_half_is_still_learning(self):
        self.assertEqual(chart_progress.status_of(5, 4), "strong")
        self.assertEqual(chart_progress.status_of(10, 7), "learning")
        self.assertEqual(chart_progress.status_of(4, 2), "learning")
        self.assertEqual(chart_progress.status_of(9, 4), "weak")

    def test_the_owner_chose_three_answers(self):
        self.assertEqual(chart_progress.MIN_ANSWERS, 3)


class ChartRowsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bank = load_reviewed_bank()
        cls.rows = chart_progress.chart_rows(cls.bank)

    def test_every_question_belongs_to_exactly_one_row(self):
        filed = [question for row in self.rows for question in row["questions"]]
        self.assertEqual(len(filed), len(self.bank.questions))
        self.assertEqual(set(filed), {q.canonical_id for q in self.bank.questions})

    def test_a_row_is_a_state_and_a_code_once(self):
        keys = [(row["state"], row["code"]) for row in self.rows]
        self.assertEqual(len(keys), len(set(keys)))
        # 281 questions fold into far fewer rows: each row is asked once
        # per service.
        self.assertLess(len(self.rows), len(self.bank.questions) // 2)

    def test_every_first_digit_has_rows(self):
        digits = {row["digit"] for row in self.rows if row["digit"] is not None}
        self.assertEqual(digits, set("0123456789"))

    def test_rows_that_are_not_a_zip_have_no_digit(self):
        by_code = {row["code"]: row for row in self.rows}
        for code in ("CANADA", "MEXICO", "ends 1S", "ends 2S", "ALL 1DA EAM", "OH 452"):
            self.assertIsNone(by_code[code]["digit"], code)

    def test_the_address_rule_is_its_own_row_not_an_ohio_zip(self):
        # Owner, 2026-12-10: Ground OH 452 with a Kentucky address goes to
        # BROWN. Filed under ("OH", "452") it would read as a fact about Ohio.
        address = [row for row in self.rows if row["state"] == "KY address"]
        self.assertEqual(len(address), 1)
        self.assertEqual(address[0]["code"], "OH 452")
        rule = {q.canonical_id for q in self.bank.questions
                if q.context.mode == "address:KY"}
        self.assertEqual(len(rule), 1)
        self.assertEqual(set(address[0]["questions"]), rule)
        self.assertEqual(address[0]["belts"], ["BROWN"])
        ohio = next(row for row in self.rows if (row["state"], row["code"]) == ("OH", "430–459"))
        self.assertFalse(rule & set(ohio["questions"]))
        self.assertNotIn("BROWN", ohio["belts"])

    def test_no_row_is_left_for_the_withdrawn_plus_one_rule(self):
        # 1+ is printed on Next Day Air Early, which the EAM row asks about.
        self.assertFalse([row for row in self.rows if row["code"] == "+1"])
        early = [row for row in self.rows if row["code"] == "ALL 1DA EAM"]
        self.assertEqual(len(early), 1)
        self.assertEqual(early[0]["belts"], ["PURPLE"])

    def test_a_row_lists_each_belt_once(self):
        for row in self.rows:
            self.assertTrue(row["belts"])
            self.assertEqual(len(row["belts"]), len(set(row["belts"])))


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class ProgressTests(unittest.TestCase):
    _digest_counter = iter(f"{index:064x}" for index in range(1, 100000))

    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
            migrate.reset_scratch_to_head(cls.admin, settings.SCRATCH_DB_NAME)
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        cls.bank = load_reviewed_bank()
        cls.rows = chart_progress.chart_rows(cls.bank)

    def setUp(self):
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.addCleanup(self.conn.rollback)
        self._n = 0
        self.season = migrate.fetch_one(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at) VALUES ('pre_season', 'p', now())"
            " RETURNING id",
        )["id"]

    # --- fixtures ---

    def _account(self):
        self._n += 1
        name = f"player{self._n}"
        return migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (username, username_lower, tag) VALUES (%s, %s, %s)"
            " RETURNING id",
            (name, name, f"T{self._n:05d}"),
        )["id"]

    def _version(self, bank_key):
        return migrate.fetch_one(
            self.conn,
            "INSERT INTO question_versions (bank_key, difficulty, content_sha256)"
            " VALUES (%s, 'easy', %s) RETURNING id",
            (bank_key, next(self._digest_counter)),
        )["id"]

    def _attempt(self, account_id, answers, *, mode="normal", outcome="completed", settled=True):
        """One attempt; `answers` is a list of (bank_key, answer-or-None)."""
        assignment_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO assignments (account_id, mode, season_id) VALUES (%s, %s, %s)"
            " RETURNING id",
            (account_id, mode, self.season),
        )["id"]
        if settled:
            attempt_id = migrate.fetch_one(
                self.conn,
                "INSERT INTO attempts (account_id, assignment_id, mode, season_id,"
                " state, final_outcome, settled_at)"
                " VALUES (%s, %s, %s, %s, 'finalized', %s, now()) RETURNING id",
                (account_id, assignment_id, mode, self.season, outcome),
            )["id"]
        else:
            attempt_id = migrate.fetch_one(
                self.conn,
                "INSERT INTO attempts (account_id, assignment_id, mode, season_id, state)"
                " VALUES (%s, %s, %s, %s, 'active') RETURNING id",
                (account_id, assignment_id, mode, self.season),
            )["id"]
        for seq, (bank_key, answer) in enumerate(answers, start=1):
            migrate.execute(
                self.conn,
                "INSERT INTO attempt_answers (attempt_id, seq, question_version_id,"
                " first_sent_at, deadline_at, outcome, answer, accepted_at)"
                " VALUES (%s, %s, %s, '2026-01-01T00:00:00Z', '2026-01-01T00:00:10Z',"
                " 'unsent', %s, %s)",
                (attempt_id, seq, self._version(bank_key), answer,
                 None if answer is None else "2026-01-01T00:00:05Z"),
            )
        return attempt_id

    def _row(self, result, row):
        return next(r for r in result["rows"] if (r["state"], r["code"]) == (row["state"], row["code"]))

    def _wide_row(self):
        """A chart row asked on at least three services."""
        return next(row for row in self.rows if len(row["questions"]) >= 3 and row["digit"])

    # --- tests ---

    def test_a_new_player_has_every_row_new_and_nothing_mastered(self):
        result = chart_progress.progress(self.conn, self._account(), self.bank)
        self.assertEqual(result["total"], len(self.rows))
        self.assertEqual((result["mastered"], result["percent"], result["answers"]), (0, 0, 0))
        self.assertEqual({row["status"] for row in result["rows"]}, {"new"})
        self.assertEqual([d["digit"] for d in result["digits"]], list("0123456789"))
        self.assertEqual({d["status"] for d in result["digits"]}, {"new"})
        self.assertEqual(result["min_answers"], 3)

    def test_answers_on_different_services_count_for_the_same_row(self):
        account = self._account()
        row = self._wide_row()
        a, b, c = row["questions"][:3]
        self._attempt(account, [(a, "correct"), (b, "correct"), (c, "correct")])
        result = chart_progress.progress(self.conn, account, self.bank)
        mine = self._row(result, row)
        self.assertEqual((mine["seen"], mine["correct"], mine["status"]), (3, 3, "strong"))
        self.assertEqual(mine["belts"], row["belts"])
        self.assertEqual(result["mastered"], 1)
        self.assertEqual(result["answers"], 3)
        self.assertEqual(result["percent"], round(100 / len(self.rows)))

    def test_answers_add_up_across_attempts(self):
        account = self._account()
        question = self._wide_row()["questions"][0]
        self._attempt(account, [(question, "correct")])
        self._attempt(account, [(question, "wrong")])
        self._attempt(account, [(question, "correct")], mode="promotion")
        mine = self._row(chart_progress.progress(self.conn, account, self.bank), self._wide_row())
        self.assertEqual((mine["seen"], mine["correct"], mine["status"]), (3, 2, "learning"))

    def test_a_timeout_is_a_wrong_answer_and_an_unanswered_question_is_none(self):
        account = self._account()
        question = self._wide_row()["questions"][0]
        self._attempt(account, [(question, "timeout"), (question, "timeout"),
                                (question, "correct"), (question, None)], outcome="quit")
        mine = self._row(chart_progress.progress(self.conn, account, self.bank), self._wide_row())
        self.assertEqual((mine["seen"], mine["correct"], mine["status"]), (3, 1, "weak"))

    def test_voids_tiebreaks_and_unsettled_attempts_do_not_count(self):
        account = self._account()
        question = self._wide_row()["questions"][0]
        three = [(question, "correct")] * 3
        self._attempt(account, three, outcome="launch_reset")
        self._attempt(account, three, outcome="outage_void")
        self._attempt(account, three, mode="tiebreak")
        self._attempt(account, three, settled=False)
        result = chart_progress.progress(self.conn, account, self.bank)
        self.assertEqual((result["answers"], result["mastered"]), (0, 0))

    def test_another_players_answers_are_never_counted(self):
        mine, theirs = self._account(), self._account()
        question = self._wide_row()["questions"][0]
        self._attempt(theirs, [(question, "correct")] * 3)
        result = chart_progress.progress(self.conn, mine, self.bank)
        self.assertEqual((result["answers"], result["mastered"]), (0, 0))

    def test_an_answer_to_a_question_the_bank_dropped_is_ignored(self):
        account = self._account()
        self._attempt(account, [("rq-gone-from-the-bank", "correct")] * 3)
        result = chart_progress.progress(self.conn, account, self.bank)
        self.assertEqual((result["answers"], result["mastered"]), (0, 0))

    def test_the_digit_strip_adds_up_its_rows(self):
        account = self._account()
        row = self._wide_row()
        other = next(r for r in self.rows if r["digit"] == row["digit"] and r is not row)
        self._attempt(account, [(row["questions"][0], "correct"), (row["questions"][0], "correct"),
                                (other["questions"][0], "wrong")])
        result = chart_progress.progress(self.conn, account, self.bank)
        digit = next(d for d in result["digits"] if d["digit"] == row["digit"])
        self.assertEqual((digit["seen"], digit["correct"], digit["status"]), (3, 2, "learning"))
        # Neither row alone has three answers yet.
        self.assertEqual(self._row(result, row)["status"], "new")
        self.assertEqual(self._row(result, other)["status"], "new")

    def test_a_row_with_no_zip_stays_out_of_the_digit_strip(self):
        account = self._account()
        address = next(r for r in self.rows if r["state"] == "KY address")
        self._attempt(account, [(address["questions"][0], "correct")] * 3)
        result = chart_progress.progress(self.conn, account, self.bank)
        self.assertEqual(self._row(result, address)["status"], "strong")
        self.assertEqual(sum(d["seen"] for d in result["digits"]), 0)
        self.assertEqual(result["answers"], 3)


if __name__ == "__main__":
    unittest.main()
