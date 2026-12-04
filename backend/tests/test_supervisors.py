"""Supervisor accounts: a request at sign-up, and the owner's decision (#564)."""
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app
from backend.ranked import standings

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class SupervisorTests(unittest.TestCase):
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

    def _player(self, username, **extra):
        client = TestClient(self.app, headers=BROWSER)
        reg = client.post("/api/auth/register", json={"username": username, **extra})
        self.assertEqual(reg.status_code, 200, reg.text)
        body = reg.json()
        login = client.post(
            "/api/auth/login", json={"username": username, "login_id": body["login_id"]}
        )
        self.assertEqual(login.status_code, 200, login.text)
        client.login_id = body["login_id"]
        client.login_body = login.json()
        return client, body["account_id"]

    def _owner(self):
        client, account_id = self._player("the_owner")
        migrate.execute(
            self.conn, "UPDATE accounts SET is_owner = true WHERE id = %s", (account_id,)
        )
        self.conn.commit()
        res = client.post("/api/auth/reauthenticate", json={"login_id": client.login_id})
        self.assertEqual(res.status_code, 204, res.text)
        return client, account_id

    def _status(self, account_id):
        self.conn.rollback()
        return migrate.fetch_one(
            self.conn, "SELECT supervisor_status FROM accounts WHERE id = %s", (account_id,)
        )["supervisor_status"]

    # -- the request ---------------------------------------------------

    def test_signing_up_without_the_box_asks_for_nothing(self):
        client, account = self._player("maria_sorter")
        self.assertIsNone(self._status(account))
        me = client.get("/api/auth/me").json()
        self.assertFalse(me["supervisor"])
        self.assertFalse(me["supervisor_requested"])

    def test_ticking_the_box_records_a_request_and_nothing_more(self):
        client, account = self._player("sam_super", supervisor=True)
        self.assertEqual(self._status(account), "requested")
        me = client.get("/api/auth/me").json()
        self.assertFalse(me["supervisor"], "a request is not an approval")
        self.assertTrue(me["supervisor_requested"])
        self.assertFalse(client.login_body["supervisor"])

    # -- the owner's list ----------------------------------------------

    def test_an_existing_account_can_ask_from_settings(self):
        client, account_id = self._player("late_asker")
        res = client.post("/api/auth/supervisor-request")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json(), {"supervisor": False, "supervisor_requested": True})
        self.assertEqual(self._status(account_id), "requested")
        # asking twice is the same as asking once
        self.assertEqual(client.post("/api/auth/supervisor-request").status_code, 200)
        self.assertEqual(self._status(account_id), "requested")
        self.assertFalse(client.get("/api/auth/me").json()["supervisor"])

    def test_a_request_can_be_taken_back(self):
        client, account_id = self._player("changed_mind", supervisor=True)
        self.assertEqual(client.delete("/api/auth/supervisor-request").status_code, 204)
        self.assertIsNone(self._status(account_id))
        # nothing to take back is not an error
        self.assertEqual(client.delete("/api/auth/supervisor-request").status_code, 204)

    def test_a_declined_account_may_ask_again(self):
        owner, _ = self._owner()
        client, account_id = self._player("asks_twice", supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account_id}/decline")
        self.assertEqual(res.status_code, 204, res.text)
        self.assertEqual(client.post("/api/auth/supervisor-request").status_code, 200)
        self.assertEqual(self._status(account_id), "requested")

    def test_a_supervisor_cannot_undo_the_owners_approval(self):
        owner, _ = self._owner()
        client, account_id = self._player("stays_one", supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account_id}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(client.delete("/api/auth/supervisor-request").status_code, 409)
        self.assertEqual(self._status(account_id), "approved")
        # and asking again leaves the approval alone
        res = client.post("/api/auth/supervisor-request")
        self.assertEqual(res.json(), {"supervisor": True, "supervisor_requested": False})
        self.assertEqual(self._status(account_id), "approved")

    def test_the_owner_account_cannot_ask(self):
        owner, owner_id = self._owner()
        self.assertEqual(owner.post("/api/auth/supervisor-request").status_code, 409)
        self.assertIsNone(self._status(owner_id))

    def test_asking_needs_a_session(self):
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.post("/api/auth/supervisor-request").status_code, 401)
        self.assertEqual(anonymous.delete("/api/auth/supervisor-request").status_code, 401)

    def test_only_the_owner_sees_the_list(self):
        client, _ = self._player("sam_super", supervisor=True)
        self.assertEqual(client.get("/api/ranked/owner/supervisors").status_code, 403)
        fresh = TestClient(self.app, headers=BROWSER)
        self.assertEqual(fresh.get("/api/ranked/owner/supervisors").status_code, 401)

    def test_the_list_shows_who_asked_and_who_is_one(self):
        owner, _ = self._owner()
        _, asked = self._player("sam_super", supervisor=True)
        self._player("maria_sorter")
        body = owner.get("/api/ranked/owner/supervisors").json()
        self.assertEqual([row["username"] for row in body["requests"]], ["sam_super"])
        self.assertEqual(body["supervisors"], [])
        self.assertEqual(
            sorted(body["requests"][0]), ["account_id", "created_at", "tag", "username"]
        )
        self.assertEqual(body["requests"][0]["account_id"], asked)

    # -- approve, decline, remove --------------------------------------

    def test_approving_makes_a_supervisor(self):
        owner, _ = self._owner()
        client, account = self._player("sam_super", supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["username"], "sam_super")
        self.assertEqual(self._status(account), "approved")
        self.assertTrue(client.get("/api/auth/me").json()["supervisor"])
        body = owner.get("/api/ranked/owner/supervisors").json()
        self.assertEqual(body["requests"], [])
        self.assertEqual([row["username"] for row in body["supervisors"]], ["sam_super"])
        # and the next sign-in says so straight away
        again = TestClient(self.app, headers=BROWSER).post(
            "/api/auth/login", json={"username": "sam_super", "login_id": client.login_id}
        )
        self.assertTrue(again.json()["supervisor"])

    def test_an_account_that_never_asked_cannot_be_approved(self):
        owner, _ = self._owner()
        _, account = self._player("maria_sorter")
        res = owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        self.assertEqual(res.status_code, 422, res.text)
        self.assertIsNone(self._status(account))

    def test_declining_puts_the_account_back_to_a_regular_one(self):
        owner, _ = self._owner()
        client, account = self._player("sam_super", supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account}/decline")
        self.assertEqual(res.status_code, 204, res.text)
        self.assertIsNone(self._status(account))
        self.assertFalse(client.get("/api/auth/me").json()["supervisor_requested"])
        # there is nothing left to decline
        again = owner.post(f"/api/ranked/owner/supervisors/{account}/decline")
        self.assertEqual(again.status_code, 404)

    def test_removing_a_supervisor_keeps_the_account(self):
        owner, _ = self._owner()
        client, account = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        res = owner.delete(f"/api/ranked/owner/supervisors/{account}")
        self.assertEqual(res.status_code, 204, res.text)
        self.assertIsNone(self._status(account))
        me = client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200, "the account is still theirs")
        self.assertFalse(me.json()["supervisor"])

    def test_a_request_cannot_be_removed_as_if_it_were_a_supervisor(self):
        owner, _ = self._owner()
        _, account = self._player("sam_super", supervisor=True)
        res = owner.delete(f"/api/ranked/owner/supervisors/{account}")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(self._status(account), "requested")

    def test_a_player_cannot_decide(self):
        self._owner()
        intruder, _ = self._player("maria_sorter")
        _, account = self._player("sam_super", supervisor=True)
        for call in (
            lambda: intruder.post(f"/api/ranked/owner/supervisors/{account}/approve"),
            lambda: intruder.post(f"/api/ranked/owner/supervisors/{account}/decline"),
            lambda: intruder.delete(f"/api/ranked/owner/supervisors/{account}"),
        ):
            self.assertEqual(call().status_code, 403)
        self.assertEqual(self._status(account), "requested")

    def test_the_owner_must_have_confirmed_the_quiz_code_recently(self):
        owner, _ = self._player("the_owner")
        migrate.execute(self.conn, "UPDATE accounts SET is_owner = true WHERE username = 'the_owner'")
        self.conn.commit()
        _, account = self._player("sam_super", supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        self.assertEqual(res.status_code, 428, res.text)
        self.assertEqual(self._status(account), "requested")

    def test_a_malformed_account_id_is_not_found(self):
        owner, _ = self._owner()
        res = owner.post("/api/ranked/owner/supervisors/not-an-id/approve")
        self.assertEqual(res.status_code, 404)

    # -- outside the hats ----------------------------------------------

    def test_a_supervisor_cannot_be_approved_for_a_hat(self):
        owner, _ = self._owner()
        _, account = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        tag = migrate.fetch_one(self.conn, "SELECT tag FROM accounts WHERE id = %s", (account,))["tag"]
        self.conn.rollback()
        # the scratch database has no season; the rule under test comes after
        # that check, so the season is held open for this one call
        with mock.patch(
            "backend.auth.eligibility.seasons.approvals_open", return_value=True
        ):
            res = owner.post(
                "/api/ranked/owner/approvals",
                json={"tag": tag, "roster_reference": "roster-9"},
            )
        self.assertEqual(res.status_code, 422, res.text)
        self.assertIn("supervisor", res.json()["detail"])
        self.conn.rollback()
        linked = migrate.fetch_one(
            self.conn, "SELECT 1 AS ok FROM participant_links WHERE account_id = %s", (account,)
        )
        self.assertIsNone(linked)

    def test_an_account_approved_for_a_hat_cannot_become_a_supervisor(self):
        owner, _ = self._owner()
        _, account = self._player("sam_super", supervisor=True)
        migrate.execute(
            self.conn,
            "INSERT INTO participant_links (account_id, roster_reference) VALUES (%s, %s)",
            (account, "roster-1"),
        )
        self.conn.commit()
        res = owner.post(f"/api/ranked/owner/supervisors/{account}/approve")
        self.assertEqual(res.status_code, 422, res.text)
        self.assertIn("hat", res.json()["detail"])
        self.assertEqual(self._status(account), "requested")

    def test_the_official_board_leaves_a_supervisor_out_even_if_both_were_set(self):
        # the two approvals refuse to stack; this is the board holding the
        # rule on its own, as if they had raced
        self.assertIn("supervisor_status IS DISTINCT FROM 'approved'", standings._OFFICIAL_SQL)
        self.assertNotIn("supervisor_status", standings._PRE_SEASON_SQL)


if __name__ == "__main__":
    unittest.main()
