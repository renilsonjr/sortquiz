"""The owner's red numbers: what is waiting, and what is new since last time."""
import unittest

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app
from backend.ranked import chart_changes

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
NEWS = "/api/ranked/owner/news"


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class OwnerNewsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None

    def setUp(self):
        pool.close_pool()
        self.addCleanup(pool.close_pool)
        migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        self.app = create_app()
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.owner, self.owner_id = self._player("the_owner")
        self._run("UPDATE accounts SET is_owner = true WHERE id = %s", self.owner_id)

    def _run(self, sql, *params):
        migrate.execute(self.conn, sql, params)
        self.conn.commit()

    def _player(self, username):
        client = TestClient(self.app, headers=BROWSER)
        body = client.post("/api/auth/register", json={"username": username}).json()
        login = client.post(
            "/api/auth/login", json={"username": username, "login_id": body["login_id"]}
        )
        self.assertEqual(login.status_code, 200, login.text)
        return client, body["account_id"]

    def _news(self):
        res = self.owner.get(NEWS)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _seen(self, tool):
        res = self.owner.post(f"{NEWS}/{tool}/seen")
        self.assertEqual(res.status_code, 204, res.text)

    def test_nothing_waits_at_first_and_the_owner_is_not_news(self):
        self.assertEqual(self._news(), dict.fromkeys(
            ("photos", "changes", "supervisors", "messages", "cases", "ties",
             "accounts", "social", "feedback", "chat"), 0))

    def test_only_the_owner_reads_or_clears_them(self):
        player, _ = self._player("a_player")
        guest = TestClient(self.app, headers=BROWSER)
        for client, code in ((player, 403), (guest, 401)):
            self.assertEqual(client.get(NEWS).status_code, code)
            self.assertEqual(client.post(f"{NEWS}/accounts/seen").status_code, code)
        self.assertEqual(self._news()["accounts"], 1)

    def test_a_new_account_counts_until_the_list_is_opened(self):
        self._player("first_one")
        _, gone = self._player("second_one")
        self.assertEqual(self._news()["accounts"], 2)
        self._run("UPDATE accounts SET deleted_at = now() WHERE id = %s", gone)
        self.assertEqual(self._news()["accounts"], 1)
        self._seen("accounts")
        self.assertEqual(self._news()["accounts"], 0)
        self._player("third_one")
        self.assertEqual(self._news()["accounts"], 1)

    def test_sort_social_counts_what_others_wrote_and_never_a_private_post(self):
        _, sam = self._player("sam_super")
        post = "INSERT INTO social_posts (author_account_id, body, visibility) VALUES (%s, 'x', %s)"
        self._run(post, sam, "public")
        self._run(post, sam, "private")
        self._run(post, self.owner_id, "public")
        self.assertEqual(self._news()["social"], 1)
        reply = (
            "INSERT INTO social_replies (post_id, author_account_id, body)"
            " SELECT id, %s, 'y' FROM social_posts WHERE author_account_id = %s AND visibility = 'public'"
        )
        self._run(reply, sam, self.owner_id)
        self._run(reply, self.owner_id, sam)
        self.assertEqual(self._news()["social"], 2)
        self._seen("social")
        self.assertEqual(self._news()["social"], 0)

    def test_feedback_counts_answers_and_not_skips(self):
        for name, score in (("said_nine", 9), ("said_no", None)):
            _, account = self._player(name)
            self._run(
                "INSERT INTO app_feedback (account_id, score, created_at) VALUES (%s, %s, now())",
                account, score,
            )
        self.assertEqual(self._news()["feedback"], 1)
        self._seen("feedback")
        after = self._news()
        self.assertEqual((after["feedback"], after["accounts"]), (0, 2))

    def test_what_needs_an_answer_stays_until_it_is_answered(self):
        _, player = self._player("a_player")
        self._run("UPDATE accounts SET supervisor_status = 'requested' WHERE id = %s", player)
        self._run("INSERT INTO recovery_messages (body, created_at) VALUES ('help', now())")
        self._run(
            "INSERT INTO profile_photos (id, account_id, status, image)"
            " VALUES ('p00000000000000a', %s, 'waiting', '\\x00')", player)
        today = chart_changes.today(self.conn)
        for days in (0, -1):  # the second one ended yesterday
            self._run(
                "INSERT INTO chart_changes (status, services, state_label, code_label, belt,"
                " first_day, last_day, reason, requested_by) VALUES ('waiting', '{GND}', 'NJ',"
                " '078 9', 'RED', %s::date - 1, %s::date + %s, 'belt down', %s)",
                today, today, days, player)
        waiting = self._news()
        self.assertEqual(
            [waiting[tool] for tool in ("supervisors", "messages", "photos", "changes")],
            [1, 1, 1, 1])
        for tool in ("photos", "changes", "supervisors", "messages", "cases", "ties"):
            self.assertEqual(self.owner.post(f"{NEWS}/{tool}/seen").status_code, 422, tool)
        self._run("UPDATE recovery_messages SET resolved_at = now()")
        self._run("UPDATE profile_photos SET status = 'declined', image = NULL")
        self._run("UPDATE chart_changes SET status = 'declined', decided_at = now()")
        self._run("UPDATE accounts SET supervisor_status = 'approved' WHERE id = %s", player)
        after = self._news()
        self.assertEqual(
            [after[tool] for tool in ("supervisors", "messages", "photos", "changes")],
            [0, 0, 0, 0])


if __name__ == "__main__":
    unittest.main()
