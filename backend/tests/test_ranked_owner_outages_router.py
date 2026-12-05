"""Recording a confirmed server outage over HTTP (Decision 5).

The consequences are tested in test_ranked_flags.py and
test_ranked_tiebreak_outage.py. What matters here is who the endpoint
answers, that it asks for the Quiz Code again, which windows it refuses,
and that a refusal writes nothing.
"""
import unittest
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.tests.browser import BROWSER

URL = "/api/ranked/owner/outages"


def _iso(moment):
    return moment.isoformat()


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class OwnerOutagesRouterTests(unittest.TestCase):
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
        migrate.execute(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at, closes_at)"
            " VALUES ('official', 'Peak Season', now() - interval '30 days',"
            " now() + interval '7 days')",
        )
        self.conn.commit()
        self.owner = TestClient(create_app(), headers=BROWSER)
        self.owner_login = self._sign_in(self.owner, "the_owner")
        migrate.execute(
            self.conn,
            "UPDATE accounts SET is_owner = true WHERE username_lower = 'the_owner'",
        )
        self.conn.commit()
        self.player = TestClient(create_app(), headers=BROWSER)
        self._sign_in(self.player, "dock_owl")

    def _sign_in(self, client, username):
        reg = client.post("/api/auth/register", json={"username": username})
        self.assertEqual(reg.status_code, 200, reg.text)
        login = client.post(
            "/api/auth/login",
            json={"username": username, "login_id": reg.json()["login_id"]},
        )
        self.assertEqual(login.status_code, 200, login.text)
        return reg.json()["login_id"]

    def _reauth(self):
        self.assertEqual(
            self.owner.post(
                "/api/auth/reauthenticate", json={"login_id": self.owner_login}
            ).status_code,
            204,
        )

    def _record(self, start, end, client=None):
        return (client or self.owner).post(
            URL, json={"starts_at": _iso(start), "ends_at": _iso(end)}
        )

    def _outage_count(self):
        row = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM confirmed_outages")
        self.conn.commit()
        return row["n"]

    @staticmethod
    def _now():
        return datetime.now(timezone.utc)

    # --- who may call ---

    def test_a_player_is_refused(self):
        now = self._now()
        self.assertEqual(self._record(now - timedelta(minutes=5), now, self.player).status_code, 403)
        self.assertEqual(self.player.get(URL).status_code, 403)
        self.assertEqual(self._outage_count(), 0)

    def test_a_signed_out_visitor_is_refused(self):
        anon = TestClient(create_app(), headers=BROWSER)
        now = self._now()
        self.assertEqual(self._record(now - timedelta(minutes=5), now, anon).status_code, 401)
        self.assertEqual(anon.get(URL).status_code, 401)

    def test_a_player_is_refused_before_the_body_is_read(self):
        # a player learns nothing about which windows the owner may record
        refused = self.player.post(URL, json={})
        self.assertEqual(refused.status_code, 403)

    def test_the_owner_must_reenter_the_quiz_code(self):
        now = self._now()
        refused = self._record(now - timedelta(minutes=5), now)
        self.assertEqual(refused.status_code, 428, refused.text)
        self.assertEqual(self._outage_count(), 0)

    def test_a_cross_site_request_is_refused(self):
        self._reauth()
        now = self._now()
        refused = self.owner.post(
            URL,
            json={"starts_at": _iso(now - timedelta(minutes=5)), "ends_at": _iso(now)},
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(refused.status_code, 403)
        self.assertEqual(self._outage_count(), 0)

    # --- recording ---

    def test_the_owner_records_an_outage_and_a_running_quiz_is_voided(self):
        start = self.player.post("/api/ranked/attempts")
        self.assertEqual(start.status_code, 201, start.text)
        attempt_id = start.json()["attempt_id"]
        self._reauth()
        now = self._now()
        recorded = self._record(now - timedelta(minutes=10), now)
        self.assertEqual(recorded.status_code, 201, recorded.text)
        body = recorded.json()
        self.assertEqual(body["attempts_voided"], 1)
        self.assertEqual(body["rounds_restarted"], 0)
        self.assertEqual(body["flags_removed"], 0)
        self.assertEqual(self._outage_count(), 1)
        row = migrate.fetch_one(
            self.conn, "SELECT final_outcome FROM attempts WHERE id = %s", (attempt_id,)
        )
        self.conn.commit()
        self.assertEqual(row["final_outcome"], "outage_void")

    def test_an_outage_nobody_was_playing_in_voids_nothing(self):
        self._reauth()
        now = self._now()
        recorded = self._record(now - timedelta(hours=3), now - timedelta(hours=2))
        self.assertEqual(recorded.status_code, 201, recorded.text)
        self.assertEqual(recorded.json()["attempts_voided"], 0)

    def test_the_list_shows_what_was_recorded_and_the_limits(self):
        self._reauth()
        now = self._now()
        self._record(now - timedelta(minutes=30), now - timedelta(minutes=20))
        listed = self.owner.get(URL)
        self.assertEqual(listed.status_code, 200, listed.text)
        body = listed.json()
        self.assertEqual(body["max_window_minutes"], 120)
        self.assertEqual(body["max_lookback_days"], 7)
        self.assertEqual(len(body["outages"]), 1)

    # --- windows refused ---

    def _assert_refused(self, response, words):
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn(words, response.json()["detail"])
        self.assertEqual(self._outage_count(), 0)

    def test_an_outage_that_ends_before_it_starts_is_refused(self):
        self._reauth()
        now = self._now()
        self._assert_refused(
            self._record(now - timedelta(minutes=5), now - timedelta(minutes=10)),
            "cannot end before it starts",
        )

    def test_an_outage_that_ends_in_the_future_is_refused(self):
        self._reauth()
        now = self._now()
        self._assert_refused(
            self._record(now - timedelta(minutes=5), now + timedelta(minutes=5)),
            "cannot be in the future",
        )

    def test_a_window_longer_than_two_hours_is_refused(self):
        self._reauth()
        now = self._now()
        self._assert_refused(
            self._record(now - timedelta(hours=2, minutes=1), now),
            "at most 2 hours",
        )

    def test_exactly_two_hours_is_allowed(self):
        self._reauth()
        now = self._now()
        recorded = self._record(now - timedelta(hours=2), now)
        self.assertEqual(recorded.status_code, 201, recorded.text)

    def test_an_outage_older_than_seven_days_is_refused(self):
        self._reauth()
        now = self._now()
        self._assert_refused(
            self._record(now - timedelta(days=7, minutes=10), now - timedelta(days=7, minutes=5)),
            "within 7 days",
        )

    def test_a_window_overlapping_one_already_recorded_is_refused(self):
        self._reauth()
        now = self._now()
        first = self._record(now - timedelta(minutes=30), now - timedelta(minutes=20))
        self.assertEqual(first.status_code, 201, first.text)
        again = self._record(now - timedelta(minutes=25), now - timedelta(minutes=10))
        self.assertEqual(again.status_code, 422, again.text)
        self.assertIn("overlaps", again.json()["detail"])
        self.assertEqual(self._outage_count(), 1)

    def test_a_missing_time_is_refused(self):
        self._reauth()
        refused = self.owner.post(URL, json={"starts_at": _iso(self._now())})
        self._assert_refused(refused, "Enter when the outage started")

    def test_a_time_without_a_zone_is_refused(self):
        self._reauth()
        now = self._now().replace(tzinfo=None)
        refused = self._record(now - timedelta(minutes=5), now)
        self._assert_refused(refused, "time zone")

    def test_a_time_that_is_not_a_time_is_refused(self):
        self._reauth()
        refused = self.owner.post(URL, json={"starts_at": "yesterday", "ends_at": "today"})
        self.assertEqual(refused.status_code, 422)
        self.assertEqual(self._outage_count(), 0)


if __name__ == "__main__":
    unittest.main()
