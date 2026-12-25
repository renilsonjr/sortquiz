"""Anyone may choose a password in place of a drawn Quiz Code (#612).

The owner's alone at first (2026-12-10); every account's since 2026-12-25.
Nobody has to: the drawn code stays what a new account gets.
"""
import unittest

from fastapi.testclient import TestClient

from backend.auth.credentials import (
    WeakPassword,
    check_chosen_password,
    hash_login_id,
    normalize_login_id,
    verify_login_id,
)
from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
LOGIN = "/api/auth/login"
CHOOSE = "/api/auth/login-id/choose"
CHANGE = "/api/auth/login-id/change"
GOOD = "Blue Kettle on the 7th shelf"


class ChosenPasswordRuleTests(unittest.TestCase):
    def test_a_good_password_is_returned_as_typed_without_outer_spaces(self):
        self.assertEqual(check_chosen_password(f"  {GOOD} ", "renilson"), GOOD)

    def test_the_rules_each_refuse_with_a_sentence(self):
        cases = {
            "short one 1": "at least 12",
            "x" * 65: "at most 64",
            "ABCD-EFGH-JKMN-PRST": "shape of a Quiz Code",
            "my Renilson password": "username",
            "aaaaaaaaaaaaaaaaa": "different characters",
            "Password2027!": "too easy to guess",
            "qwerty-qwerty": "too easy to guess",
            "123456789012": "too easy to guess",
            "lkjhgfdsapoiuytrewq": "too easy to guess",
        }
        for typed, said in cases.items():
            with self.subTest(typed=typed), self.assertRaises(WeakPassword) as raised:
                check_chosen_password(typed, "renilson")
            self.assertIn(said, str(raised.exception))

    def test_a_chosen_password_keeps_its_case_and_its_spaces(self):
        self.assertEqual(normalize_login_id(GOOD), GOOD)
        stored = hash_login_id(GOOD)
        self.assertTrue(verify_login_id(GOOD, stored))
        self.assertFalse(verify_login_id(GOOD.lower(), stored))
        self.assertFalse(verify_login_id(GOOD.replace(" ", ""), stored))

    def test_reading_a_password_twice_changes_nothing(self):
        once = normalize_login_id(f" {GOOD} ")
        self.assertEqual(normalize_login_id(once), once)

    def test_drawn_codes_are_read_as_before(self):
        self.assertEqual(normalize_login_id("Banana-48"), "banana48")
        self.assertEqual(normalize_login_id("abcd efgh jkmn prst"), "ABCDEFGHJKMNPRST")

    def test_a_short_string_that_is_no_code_is_still_refused(self):
        for typed in ("", "hello", "not a code!"):
            with self.subTest(typed=typed), self.assertRaises(ValueError):
                normalize_login_id(typed)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class OwnerPasswordRouteTests(unittest.TestCase):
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
        try:
            migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        self.app = create_app()
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)

    def _client(self):
        return TestClient(self.app, headers=BROWSER)

    def _login(self, username, login_id, client=None):
        return (client or self._client()).post(
            LOGIN, json={"username": username, "login_id": login_id}
        )

    def _signed_in(self, username, *, owner=False, supervisor=False):
        body = self._client().post("/api/auth/register", json={"username": username}).json()
        if owner:
            migrate.execute(
                self.conn, "UPDATE accounts SET is_owner = true WHERE id = %s", (body["account_id"],)
            )
        if supervisor:
            migrate.execute(
                self.conn,
                "UPDATE accounts SET supervisor_status = 'approved' WHERE id = %s",
                (body["account_id"],),
            )
        self.conn.commit()
        client = self._client()
        self.assertEqual(self._login(username, body["login_id"], client).status_code, 200)
        return client, body["account_id"], body["login_id"]

    def _reauth(self, client, login_id):
        res = client.post("/api/auth/reauthenticate", json={"login_id": login_id})
        self.assertEqual(res.status_code, 204, res.text)

    def _choose(self, client, password=GOOD):
        return client.post(CHOOSE, json={"password": password})

    # --- who may ---

    def test_it_needs_a_session(self):
        self.assertEqual(self._choose(self._client()).status_code, 401)

    def test_a_player_and_a_supervisor_may(self):
        for name, supervisor in (("plain_player", False), ("super_player", True)):
            with self.subTest(name=name):
                client, _, code = self._signed_in(name, supervisor=supervisor)
                self.assertEqual(self._choose(client).status_code, 428)
                self._reauth(client, code)
                self.assertEqual(self._choose(client).status_code, 204)
                self.assertEqual(client.get("/api/auth/me").status_code, 200)
                self.assertEqual(self._login(name, code).status_code, 401)
                self.assertEqual(self._login(name, GOOD).status_code, 200)

    def test_a_player_who_does_not_choose_keeps_the_drawn_code(self):
        _, _, code = self._signed_in("plain_player")
        self.assertEqual(self._login("plain_player", code).status_code, 200)

    def test_the_owner_needs_the_current_code_re_entered(self):
        client, _, code = self._signed_in("gate_owner", owner=True)
        self.assertEqual(self._choose(client).status_code, 428)
        self.assertEqual(self._login("gate_owner", code).status_code, 200)

    # --- the rules ---

    def test_a_password_that_breaks_a_rule_changes_nothing(self):
        client, _, code = self._signed_in("rule_owner", owner=True)
        self._reauth(client, code)
        for weak in ("too short 1", "banana-48", "the rule_owner secret", "x" * 80):
            with self.subTest(weak=weak):
                res = self._choose(client, weak)
                self.assertEqual(res.status_code, 400, res.text)
                self.assertTrue(res.json()["detail"])
        self.assertEqual(self._login("rule_owner", code).status_code, 200)

    # --- what it does ---

    def test_the_password_signs_in_and_the_old_code_does_not(self):
        client, _, code = self._signed_in("pass_owner", owner=True)
        self._reauth(client, code)
        res = self._choose(client)
        self.assertEqual(res.status_code, 204, res.text)
        self.assertEqual(res.content, b"")
        self.assertEqual(self._login("pass_owner", GOOD).status_code, 200)
        self.assertEqual(self._login("pass_owner", f"  {GOOD} ").status_code, 200)
        self.assertEqual(self._login("pass_owner", code).status_code, 401)
        self.assertEqual(self._login("pass_owner", GOOD.upper()).status_code, 401)

    def test_this_device_stays_signed_in_and_the_others_end(self):
        client, account_id, code = self._signed_in("device_owner", owner=True)
        other = self._client()
        self.assertEqual(self._login("device_owner", code, other).status_code, 200)
        self._reauth(client, code)
        self.assertEqual(self._choose(client).status_code, 204)
        self.assertEqual(client.get("/api/auth/me").status_code, 200)
        self.assertEqual(other.get("/api/auth/me").status_code, 401)
        live = migrate.fetch_one(
            self.conn,
            "SELECT COUNT(*) AS n FROM sessions WHERE account_id = %s AND revoked_at IS NULL",
            (account_id,),
        )["n"]
        self.assertEqual(live, 1)

    def test_the_password_is_never_stored(self):
        client, account_id, code = self._signed_in("secret_owner", owner=True)
        self._reauth(client, code)
        self.assertEqual(self._choose(client).status_code, 204)
        rows = migrate.fetch_all(
            self.conn,
            "SELECT lookup_key, verifier FROM login_credentials WHERE account_id = %s",
            (account_id,),
        )
        self.assertEqual(sum(1 for _ in rows), 2)
        for row in rows:
            self.assertNotIn(GOOD, row["lookup_key"] + row["verifier"])

    def test_the_password_passes_the_re_entry_gate(self):
        client, _, code = self._signed_in("again_owner", owner=True)
        self._reauth(client, code)
        self.assertEqual(self._choose(client).status_code, 204)
        # the fresh session has not re-entered anything yet
        self.assertEqual(self._choose(client, "Another long one, 2 words").status_code, 428)
        wrong = client.post("/api/auth/reauthenticate", json={"login_id": code})
        self.assertNotEqual(wrong.status_code, 204)
        self._reauth(client, GOOD)
        self.assertEqual(self._choose(client, "Another long one, 2 words").status_code, 204)

    def test_changing_the_code_afterwards_goes_back_to_a_drawn_one(self):
        client, _, code = self._signed_in("back_owner", owner=True)
        self._reauth(client, code)
        self.assertEqual(self._choose(client).status_code, 204)
        self._reauth(client, GOOD)
        res = client.post(CHANGE)
        self.assertEqual(res.status_code, 200, res.text)
        drawn = res.json()["login_id"]
        self.assertEqual(self._login("back_owner", drawn).status_code, 200)
        self.assertEqual(self._login("back_owner", GOOD).status_code, 401)

    def test_a_long_wrong_guess_is_refused_like_any_other(self):
        _, _, code = self._signed_in("guess_player")
        short = self._login("guess_player", "wrong-00")
        long = self._login("guess_player", "a long wrong guess, 1")
        self.assertEqual((short.status_code, long.status_code), (401, 401))
        self.assertEqual(short.text, long.text)


if __name__ == "__main__":
    unittest.main()
