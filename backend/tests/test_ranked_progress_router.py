"""Chart progress over HTTP.

The data rules are in test_chart_progress.py. What matters here is what the
endpoint lets out: it needs a session, it answers in the agreed shape, it
carries only the caller's own answers, and reading it changes nothing.
"""
import unittest

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.ranked import chart_progress
from backend.ranked_bank.catalog import load_reviewed_bank
from backend.tests.browser import BROWSER


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class ProgressRouterTests(unittest.TestCase):
    _digest_counter = iter(f"{index:064x}" for index in range(1, 100000))

    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        cls.rows = chart_progress.chart_rows(load_reviewed_bank())

    def setUp(self):
        migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.client = TestClient(create_app(), headers=BROWSER)

    def _sign_in(self, client, username):
        reg = client.post("/api/auth/register", json={"username": username})
        self.assertEqual(reg.status_code, 200, reg.text)
        login = client.post("/api/auth/login", json={"username": username, "login_id": reg.json()["login_id"]})
        self.assertEqual(login.status_code, 200, login.text)
        return migrate.fetch_one(
            self.conn, "SELECT id FROM accounts WHERE username_lower = %s", (username.lower(),),
        )["id"]

    def _three_correct(self, account_id, bank_key):
        season = migrate.fetch_one(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at) VALUES ('pre_season', 'p', now())"
            " ON CONFLICT DO NOTHING RETURNING id",
        )
        season_id = season["id"] if season else migrate.fetch_one(self.conn, "SELECT id FROM seasons LIMIT 1")["id"]
        assignment_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO assignments (account_id, mode, season_id) VALUES (%s, 'normal', %s) RETURNING id",
            (account_id, season_id),
        )["id"]
        attempt_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO attempts (account_id, assignment_id, mode, season_id, state, final_outcome, settled_at)"
            " VALUES (%s, %s, 'normal', %s, 'finalized', 'completed', now()) RETURNING id",
            (account_id, assignment_id, season_id),
        )["id"]
        for seq in (1, 2, 3):
            version = migrate.fetch_one(
                self.conn,
                "INSERT INTO question_versions (bank_key, difficulty, content_sha256)"
                " VALUES (%s, 'easy', %s) RETURNING id",
                (bank_key, next(self._digest_counter)),
            )["id"]
            migrate.execute(
                self.conn,
                "INSERT INTO attempt_answers (attempt_id, seq, question_version_id, first_sent_at,"
                " deadline_at, outcome, answer, accepted_at)"
                " VALUES (%s, %s, %s, '2026-01-01T00:00:00Z', '2026-01-01T00:00:10Z', 'unsent',"
                " 'correct', '2026-01-01T00:00:05Z')",
                (attempt_id, seq, version),
            )
        self.conn.commit()

    def test_requires_a_session(self):
        response = self.client.get("/api/ranked/progress")
        self.assertEqual(response.status_code, 401, response.text)

    def test_a_new_player_gets_the_whole_chart_with_nothing_mastered(self):
        self._sign_in(self.client, "fresh")
        response = self.client.get("/api/ranked/progress")
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(set(body), {"mastered", "total", "percent", "answers", "min_answers", "digits", "rows"})
        self.assertEqual((body["mastered"], body["percent"], body["answers"]), (0, 0, 0))
        self.assertEqual(body["total"], len(self.rows))
        self.assertEqual(len(body["rows"]), len(self.rows))
        self.assertEqual(set(body["rows"][0]), {"state", "code", "belts", "seen", "correct", "status"})
        self.assertEqual(len(body["digits"]), 10)

    def test_the_answer_never_carries_question_ids(self):
        # A question id is the bank's key for a question; the page has no
        # use for it and it must not leave the server here.
        self._sign_in(self.client, "quiet")
        self.assertNotIn("rq-", self.client.get("/api/ranked/progress").text)

    def test_carries_only_the_callers_own_answers(self):
        row = self.rows[0]
        other = self._sign_in(TestClient(create_app(), headers=BROWSER), "other")
        self._three_correct(other, row["questions"][0])
        self._sign_in(self.client, "mine")
        body = self.client.get("/api/ranked/progress").json()
        self.assertEqual((body["mastered"], body["answers"]), (0, 0))

    def test_three_correct_answers_master_a_row(self):
        row = self.rows[0]
        account = self._sign_in(self.client, "sorter")
        self._three_correct(account, row["questions"][0])
        body = self.client.get("/api/ranked/progress").json()
        self.assertEqual((body["mastered"], body["answers"]), (1, 3))
        first = body["rows"][0]
        self.assertEqual((first["state"], first["code"], first["status"]), (row["state"], row["code"], "strong"))

    def test_reading_progress_starts_no_attempt_and_moves_no_points(self):
        account = self._sign_in(self.client, "reader")
        before = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM attempts WHERE account_id = %s", (account,))["n"]
        for _ in range(3):
            self.client.get("/api/ranked/progress")
        after = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM attempts WHERE account_id = %s", (account,))["n"]
        self.assertEqual((before, after), (0, 0))
        self.assertIsNone(migrate.fetch_one(self.conn, "SELECT 1 AS x FROM balances WHERE account_id = %s AND current_points <> 0", (account,)))


if __name__ == "__main__":
    unittest.main()
