"""Choosing a profile icon (issue #272).

The account stores a key, never the emoji and never anything the player
typed, so the server can only ever hand back one of a fixed set. An account
that never chose has none, and the screens fall back to what they show today.
"""
import unittest

from fastapi.testclient import TestClient

from backend.auth import avatars
from backend.db import migrate, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
ROUTE = "/api/auth/avatar"


class AvatarListTests(unittest.TestCase):
    def test_the_keys_are_a_fixed_set_with_no_repeats(self):
        # The count is not the point; it grows when the owner approves more
        # (fifteen on 2026-11-22, eight more on 2026-11-25). What must hold
        # is that it is a fixed list with nothing repeated in it.
        self.assertEqual(len(set(avatars.KEYS)), len(avatars.KEYS))
        self.assertGreaterEqual(len(avatars.KEYS), 15)

    def test_a_key_is_plain_and_short(self):
        for key in avatars.KEYS:
            self.assertRegex(key, r"^[a-z][a-z_]{1,14}$", key)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class AvatarRouteTests(unittest.TestCase):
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
        self.app = create_app()
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)

    def _player(self, username="icon_picker", legacy=None):
        client = TestClient(self.app, headers=BROWSER)
        body = client.post("/api/auth/register", json={"username": username}).json()
        client.post("/api/auth/login", json={"username": username, "login_id": body["login_id"]})
        if legacy is not None:
            migrate.execute(
                self.conn,
                "UPDATE accounts SET avatar = %s, legacy_avatar = %s WHERE id = %s",
                (legacy, legacy, body["account_id"]),
            )
            self.conn.commit()
        return client, body["account_id"]

    def _stored(self, account_id):
        return migrate.fetch_one(
            self.conn, "SELECT avatar FROM accounts WHERE id = %s", (account_id,)
        )["avatar"]

    def test_a_new_account_has_chosen_nothing(self):
        client, account_id = self._player()
        self.assertIsNone(self._stored(account_id))
        self.assertIsNone(client.get("/api/auth/me").json()["avatar"])

    def test_the_season_1_icon_can_be_taken_off_and_put_back(self):
        fox = avatars.KEYS[0]
        client, account_id = self._player(legacy=fox)
        self.assertEqual(client.put(ROUTE, json={"avatar": None}).status_code, 204)
        self.assertIsNone(self._stored(account_id))
        answer = client.put(ROUTE, json={"avatar": fox})
        self.assertEqual(answer.status_code, 204, answer.text)
        self.assertEqual(self._stored(account_id), fox)
        self.assertEqual(client.get("/api/auth/me").json()["avatar"], fox)

    def test_nobody_can_take_an_icon_they_did_not_have(self):
        client, account_id = self._player(legacy=avatars.KEYS[0])
        newcomer, newcomer_id = self._player("new_player")
        for who in (client, newcomer):
            answer = who.put(ROUTE, json={"avatar": avatars.KEYS[1]})
            self.assertEqual(answer.status_code, 422, answer.text)
        self.assertEqual(self._stored(account_id), avatars.KEYS[0])
        self.assertIsNone(self._stored(newcomer_id))

    def test_a_key_that_is_not_on_the_list_is_refused(self):
        client, account_id = self._player()
        for refused in ("dragon", "FOX", "🦊", "'; DROP TABLE accounts; --", "x" * 40):
            answer = client.put(ROUTE, json={"avatar": refused})
            self.assertEqual(answer.status_code, 422, f"{refused!r}: {answer.text}")
        self.assertIsNone(self._stored(account_id))

    def test_a_stranger_cannot_set_one(self):
        anon = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anon.put(ROUTE, json={"avatar": avatars.KEYS[0]}).status_code, 401)


if __name__ == "__main__":
    unittest.main()
