"""The Season 1 winners' profile: who may dress it, and who sees it."""
import unittest

from fastapi.testclient import TestClient

from backend.auth import champions
from backend.db import migrate, settings
from backend.main import create_app
from backend.tests.browser import BROWSER

ROUTE = "/api/auth/champion"
LOOK = "dragon-1-legend-calm-crown"


class LookTests(unittest.TestCase):
    def test_only_the_choices_on_the_list_are_a_look(self):
        self.assertTrue(champions.is_look(LOOK))
        self.assertTrue(champions.is_look(champions.DEFAULT_LOOK))
        for bad in ("", "dragon", "dragon-3-legend-calm-crown", "dragon-1-boss-calm-crown",
                    "dragon-1-legend-calm-crown-x", "<b>-1-legend-calm-crown", LOOK + "\n", None):
            self.assertFalse(champions.is_look(bad), bad)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class ChampionRouteTests(unittest.TestCase):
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
        self.app = create_app()
        self.codes = {}

    def _player(self, username):
        client = TestClient(self.app, headers=BROWSER)
        body = client.post("/api/auth/register", json={"username": username}).json()
        self.codes[username] = body["login_id"]
        login = client.post(
            "/api/auth/login", json={"username": username, "login_id": body["login_id"]}
        )
        return client, body["account_id"], login.json()

    def _season(self, label, days_ago, final=True):
        season_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at, closes_at, closed_at, frozen_at,"
            " prizes_final_at) VALUES ('official', %s, now() - %s * interval '1 day',"
            " now() - interval '1 hour', now() - interval '1 hour',"
            " now() - interval '55 minutes', CASE WHEN %s THEN now() END) RETURNING id",
            (label, days_ago, final),
        )["id"]
        self.conn.commit()
        return season_id

    def _wins(self, account_id, season_id):
        migrate.execute(
            self.conn, "INSERT INTO season_prizes (season_id, account_id) VALUES (%s, %s)",
            (season_id, account_id),
        )
        self.conn.commit()

    def test_a_winner_has_a_look_before_choosing_and_keeps_the_one_chosen(self):
        client, account_id, _ = self._player("belt_runner")
        self._wins(account_id, self._season("Season 1", 40))
        self.assertEqual(client.get("/api/auth/me").json()["champion"], champions.DEFAULT_LOOK)
        self.assertEqual(client.put(ROUTE, json={"look": LOOK}).status_code, 204)
        self.assertEqual(client.get("/api/auth/me").json()["champion"], LOOK)

    def test_signing_in_already_says_it(self):
        _, account_id, first = self._player("belt_runner")
        self.assertIsNone(first["champion"])
        self._wins(account_id, self._season("Season 1", 40))
        again = TestClient(self.app, headers=BROWSER).post(
            "/api/auth/login", json={"username": "belt_runner", "login_id": self.codes["belt_runner"]}
        ).json()
        self.assertEqual(again["champion"], champions.DEFAULT_LOOK)

    def test_nobody_else_may_choose_one(self):
        client, account_id, _ = self._player("dock_owl")
        self._season("Season 1", 40)
        self.assertIsNone(client.get("/api/auth/me").json()["champion"])
        self.assertEqual(client.put(ROUTE, json={"look": LOOK}).status_code, 403)
        stored = migrate.fetch_one(
            self.conn, "SELECT champion_look FROM accounts WHERE id = %s", (account_id,))
        self.assertIsNone(stored["champion_look"])

    def test_it_is_the_first_season_s_and_only_once_its_prizes_are_final(self):
        client, account_id, _ = self._player("tape_gull")
        self._season("Season 1", 80)
        self._wins(account_id, self._season("Season 2", 40))
        self.assertIsNone(client.get("/api/auth/me").json()["champion"])
        other, other_id, _ = self._player("belt_runner")
        migrate.execute(self.conn, "UPDATE seasons SET prizes_final_at = NULL WHERE label = 'Season 1'")
        season_1 = migrate.fetch_one(
            self.conn, "SELECT id FROM seasons WHERE label = 'Season 1'")["id"]
        self._wins(other_id, season_1)
        self.assertIsNone(other.get("/api/auth/me").json()["champion"])

    def test_a_look_that_is_not_on_the_list_is_refused(self):
        client, account_id, _ = self._player("belt_runner")
        self._wins(account_id, self._season("Season 1", 40))
        self.assertEqual(client.put(ROUTE, json={"look": "castle-1-legend-calm-crown"}).status_code, 422)
        self.assertEqual(client.put(ROUTE, json={}).status_code, 422)

    def test_it_needs_a_session(self):
        guest = TestClient(self.app, headers=BROWSER)
        self.assertEqual(guest.put(ROUTE, json={"look": LOOK}).status_code, 401)
