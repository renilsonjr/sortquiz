"""The owner's group report (#610): what it counts, and what it keeps back.

Two promises are tested hardest. It is about the group: no name, tag or
account id is anywhere in it, and a figure that would describe one or two
people is withheld. And it counts what chart progress counts: settled,
score-bearing Quiz Cup attempts, with the owner's own left out.
"""
import json
import unittest
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.ranked import chart_progress, group_report
from backend.ranked_bank.catalog import load_reviewed_bank
from backend.tests.browser import BROWSER

# A Wednesday noon in New York. Its week began on Monday 2026-12-07.
NOW = datetime(2026, 12, 9, 17, 0, tzinfo=timezone.utc)
THIS_WEEK = "2026-12-07"


class WeekTests(unittest.TestCase):
    def test_a_week_starts_on_monday_where_the_building_is(self):
        self.assertEqual(group_report.week_start(NOW).isoformat(), THIS_WEEK)
        # 03:00 UTC on Monday is still Sunday night in New York.
        sunday_night = datetime(2026, 12, 7, 3, 0, tzinfo=timezone.utc)
        self.assertEqual(group_report.week_start(sunday_night).isoformat(), "2026-11-30")
        monday_morning = datetime(2026, 12, 7, 6, 0, tzinfo=timezone.utc)
        self.assertEqual(group_report.week_start(monday_morning).isoformat(), THIS_WEEK)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class GroupReportTests(unittest.TestCase):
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

    def _account(self, *, owner=False):
        self._n += 1
        name = f"player{self._n}"
        return migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (username, username_lower, tag, is_owner)"
            " VALUES (%s, %s, %s, %s) RETURNING id",
            (name, name, f"T{self._n:05d}", owner),
        )["id"]

    def _version(self, bank_key):
        return migrate.fetch_one(
            self.conn,
            "INSERT INTO question_versions (bank_key, difficulty, content_sha256)"
            " VALUES (%s, 'easy', %s) RETURNING id",
            (bank_key, next(self._digest_counter)),
        )["id"]

    def _quiz(self, account_id, answers, *, when=NOW, mode="normal", outcome="completed", settled=True):
        """One attempt started at `when`; `answers` is a list of (bank_key, answer-or-None)."""
        assignment_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO assignments (account_id, mode, season_id) VALUES (%s, %s, %s) RETURNING id",
            (account_id, mode, self.season),
        )["id"]
        if settled:
            attempt_id = migrate.fetch_one(
                self.conn,
                "INSERT INTO attempts (account_id, assignment_id, mode, season_id,"
                " state, final_outcome, settled_at, started_at)"
                " VALUES (%s, %s, %s, %s, 'finalized', %s, %s, %s) RETURNING id",
                (account_id, assignment_id, mode, self.season, outcome, when, when),
            )["id"]
        else:
            attempt_id = migrate.fetch_one(
                self.conn,
                "INSERT INTO attempts (account_id, assignment_id, mode, season_id, state, started_at)"
                " VALUES (%s, %s, %s, %s, 'active', %s) RETURNING id",
                (account_id, assignment_id, mode, self.season, when),
            )["id"]
        for seq, (bank_key, answer) in enumerate(answers, start=1):
            migrate.execute(
                self.conn,
                "INSERT INTO attempt_answers (attempt_id, seq, question_version_id,"
                " first_sent_at, deadline_at, outcome, answer, accepted_at)"
                " VALUES (%s, %s, %s, %s, %s, 'unsent', %s, %s)",
                (attempt_id, seq, self._version(bank_key), when, when + timedelta(seconds=10),
                 answer, None if answer is None else when + timedelta(seconds=5)),
            )
        return attempt_id

    def _report(self):
        return group_report.report(self.conn, self.bank, now=NOW)

    def _week(self, report, start=THIS_WEEK):
        return next(week for week in report["weeks"] if week["week_start"] == start)

    def _question(self, index=0):
        return self.rows[index]["questions"][0]

    # --- the empty group ---

    def test_with_nobody_playing_it_is_eight_empty_weeks(self):
        self._account()
        report = self._report()
        self.assertEqual(len(report["weeks"]), 8)
        self.assertEqual(report["weeks"][-1]["week_start"], THIS_WEEK)
        self.assertEqual(report["weeks"][0]["week_start"], "2026-10-19")
        self.assertEqual({(w["players"], w["quizzes"], w["accuracy"]) for w in report["weeks"]}, {(0, 0, None)})
        self.assertEqual((report["accounts"], report["players"], report["quizzes"]), (1, 0, 0))
        self.assertIsNone(report["accuracy"])
        self.assertEqual(report["missed_rows"], [])

    # --- participation and accuracy ---

    def test_a_week_counts_its_players_its_quizzes_and_its_accuracy(self):
        a, b, c = self._account(), self._account(), self._account()
        q = self._question()
        self._quiz(a, [(q, "correct"), (q, "correct")])
        self._quiz(a, [(q, "wrong"), (q, "timeout")])
        self._quiz(b, [(q, "correct"), (q, "correct")])
        self._quiz(c, [(q, "correct"), (q, "wrong")])
        week = self._week(self._report())
        self.assertEqual((week["players"], week["quizzes"]), (3, 4))
        self.assertEqual(week["accuracy"], round(5 * 100 / 8))

    def test_each_quiz_lands_in_the_week_it_was_played(self):
        players = [self._account() for _ in range(3)]
        q = self._question()
        for player in players:
            self._quiz(player, [(q, "correct")], when=NOW - timedelta(weeks=2))
        self._quiz(players[0], [(q, "wrong")])
        report = self._report()
        self.assertEqual(self._week(report, "2026-11-23")["accuracy"], 100)
        self.assertEqual(self._week(report)["players"], 1)
        self.assertEqual((report["players"], report["quizzes"]), (3, 4))
        self.assertEqual(report["accuracy"], 75)

    def test_a_quiz_older_than_eight_weeks_is_outside_the_report(self):
        players = [self._account() for _ in range(3)]
        for player in players:
            self._quiz(player, [(self._question(), "wrong")] * 10, when=NOW - timedelta(weeks=8))
        report = self._report()
        self.assertEqual((report["players"], report["quizzes"]), (0, 0))
        self.assertEqual(report["missed_rows"], [])

    def test_a_question_sent_and_never_answered_is_not_an_answer(self):
        players = [self._account() for _ in range(3)]
        for player in players:
            self._quiz(player, [(self._question(), "correct"), (self._question(), None)], outcome="quit")
        self.assertEqual(self._week(self._report())["accuracy"], 100)

    # --- what does not count ---

    def test_the_owners_own_games_are_left_out(self):
        owner = self._account(owner=True)
        self._quiz(owner, [(self._question(), "wrong")] * 12)
        report = self._report()
        self.assertEqual((report["accounts"], report["players"], report["quizzes"]), (0, 0, 0))
        self.assertEqual(report["missed_rows"], [])

    def test_voids_tiebreaks_and_unsettled_attempts_do_not_count(self):
        players = [self._account() for _ in range(5)]
        answers = [(self._question(), "wrong")] * 4
        self._quiz(players[0], answers, outcome="launch_reset")
        self._quiz(players[1], answers, outcome="outage_void")
        self._quiz(players[2], answers, mode="tiebreak")
        self._quiz(players[3], answers, settled=False)
        self._quiz(players[4], answers, mode="promotion")
        report = self._report()
        self.assertEqual((report["players"], report["quizzes"]), (1, 1))

    # --- nothing about one person ---

    def test_a_week_with_two_players_shows_participation_and_hides_accuracy(self):
        a, b = self._account(), self._account()
        self._quiz(a, [(self._question(), "correct")])
        self._quiz(b, [(self._question(), "wrong")])
        report = self._report()
        week = self._week(report)
        self.assertEqual((week["players"], week["quizzes"]), (2, 2))
        self.assertIsNone(week["accuracy"])
        self.assertIsNone(report["accuracy"])

    def test_a_row_only_two_people_answered_is_never_listed(self):
        a, b = self._account(), self._account()
        self._quiz(a, [(self._question(), "wrong")] * 10)
        self._quiz(b, [(self._question(), "wrong")] * 10)
        self.assertEqual(self._report()["missed_rows"], [])

    def test_the_report_carries_no_name_tag_or_account_id(self):
        players = [self._account() for _ in range(3)]
        for player in players:
            self._quiz(player, [(self._question(), "wrong")] * 4)
        report = self._report()
        text = json.dumps(report, default=str)
        for player in players:
            self.assertNotIn(str(player), text)
        for number in range(1, self._n + 1):
            self.assertNotIn(f"player{number}", text)
            self.assertNotIn(f"T{number:05d}", text)
        self.assertEqual(
            set(report),
            {"generated_at", "weeks_covered", "min_players", "min_row_answers", "accounts",
             "players", "quizzes", "accuracy", "weeks", "missed_rows"},
        )
        self.assertEqual(set(report["weeks"][0]), {"week_start", "players", "quizzes", "accuracy"})
        self.assertEqual(
            set(report["missed_rows"][0]), {"state", "code", "belts", "seen", "missed", "miss_rate"},
        )

    # --- where the group misses ---

    def test_a_row_needs_ten_answers_before_it_is_listed(self):
        players = [self._account() for _ in range(3)]
        for player in players:
            self._quiz(player, [(self._question(), "wrong")] * 3)
        self.assertEqual(self._report()["missed_rows"], [])
        self._quiz(players[0], [(self._question(), "correct")])
        (row,) = self._report()["missed_rows"]
        self.assertEqual((row["state"], row["code"]), (self.rows[0]["state"], self.rows[0]["code"]))
        self.assertEqual((row["seen"], row["missed"], row["miss_rate"]), (10, 9, 90))
        self.assertEqual(row["belts"], self.rows[0]["belts"])

    def test_a_row_nobody_misses_is_not_listed(self):
        players = [self._account() for _ in range(3)]
        for player in players:
            self._quiz(player, [(self._question(), "correct")] * 4)
        self.assertEqual(self._report()["missed_rows"], [])

    def test_the_worst_rows_come_first_and_only_ten_of_them(self):
        players = [self._account() for _ in range(3)]
        for index in range(12):
            wrong = index + 1 if index < 11 else 11
            question = self._question(index)
            answers = [(question, "wrong")] * wrong + [(question, "correct")] * (12 - wrong)
            for player, part in zip(players, (answers[0:4], answers[4:8], answers[8:12])):
                self._quiz(player, part)
        missed = self._report()["missed_rows"]
        self.assertEqual(len(missed), group_report.TOP_ROWS)
        rates = [row["miss_rate"] for row in missed]
        self.assertEqual(rates, sorted(rates, reverse=True))
        self.assertEqual(rates[0], round(11 * 100 / 12))
        # The two mildest rows (1 and 2 misses of 12) are the ones left out.
        self.assertGreater(rates[-1], round(2 * 100 / 12))

    def test_answers_on_different_services_count_for_the_same_row(self):
        row = next(row for row in self.rows if len(row["questions"]) >= 3)
        players = [self._account() for _ in range(3)]
        for player, question in zip(players, row["questions"][:3]):
            self._quiz(player, [(question, "wrong")] * 4)
        (mine,) = self._report()["missed_rows"]
        self.assertEqual((mine["state"], mine["code"], mine["seen"]), (row["state"], row["code"], 12))


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class GroupReportRouterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None

    def setUp(self):
        migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.client = TestClient(create_app(), headers=BROWSER)

    def _sign_in(self, username, *, owner=False):
        reg = self.client.post("/api/auth/register", json={"username": username})
        self.assertEqual(reg.status_code, 200, reg.text)
        if owner:
            migrate.execute(
                self.conn, "UPDATE accounts SET is_owner = true WHERE username_lower = %s", (username.lower(),),
            )
            self.conn.commit()
        login = self.client.post("/api/auth/login", json={"username": username, "login_id": reg.json()["login_id"]})
        self.assertEqual(login.status_code, 200, login.text)

    def test_it_needs_a_session(self):
        self.assertEqual(self.client.get("/api/ranked/owner/group-report").status_code, 401)

    def test_a_player_is_refused(self):
        self._sign_in("Player")
        self.assertEqual(self.client.get("/api/ranked/owner/group-report").status_code, 403)

    def test_the_owner_reads_the_agreed_shape(self):
        self._sign_in("Boss", owner=True)
        response = self.client.get("/api/ranked/owner/group-report")
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(len(body["weeks"]), group_report.WEEKS)
        self.assertEqual((body["accounts"], body["players"], body["accuracy"]), (0, 0, None))
        self.assertEqual(body["min_players"], group_report.MIN_PLAYERS)
        self.assertTrue(body["generated_at"].endswith("+00:00"))
        self.assertNotIn("Boss", response.text)


if __name__ == "__main__":
    unittest.main()
