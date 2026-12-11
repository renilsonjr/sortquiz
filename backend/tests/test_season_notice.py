"""The public season notice, and what it is allowed to do (audit M-1).

Anyone can call this endpoint: it is what a guest's home page reads to
know whether the official season has started. It shared `get_db` with
the authenticated routes, and `get_db` runs the whole sweep chain --
closing due seasons, closing tie-break rounds, finalizing prizes,
purging retention -- taking database locks each time.

So anonymous traffic drove the locks the players' own quizzes need. A
flood of an endpoint that needs no account could stall the ranked path.
The notice reads; it must not sweep.
"""
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.tests.browser import BROWSER


class Swept(Exception):
    """Raised by a stubbed sweep, so a sweep cannot pass unnoticed."""


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class SeasonNoticeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
            migrate.reset_scratch_to_head(cls.admin, settings.SCRATCH_DB_NAME)
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None

    def setUp(self):
        self.client = TestClient(create_app(), headers=BROWSER)

    def _refuse_every_sweep(self):
        """Make every sweep the chain runs explode if it is reached."""
        def boom(*args, **kwargs):
            raise Swept("a public request ran a sweep")

        for target in (
            "backend.ranked.season_close.finish_due_seasons",
            "backend.ranked.tiebreaks.close_due_rounds",
            "backend.ranked.tiebreaks.finalize_prizes",
            "backend.ranked.rollover.open_next_pre_season",
            "backend.support.retention.purge_due_cases",
            "backend.auth.deletion.purge_deleted_accounts",
        ):
            patch = mock.patch(target, side_effect=boom)
            patch.start()
            self.addCleanup(patch.stop)

    def test_the_notice_answers_without_running_a_single_sweep(self):
        self._refuse_every_sweep()

        response = self.client.get("/api/ranked/season/notice")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()),
            {"started", "label", "started_at", "closes_at",
             "announced_start", "announced_end", "number", "prize"},
        )

    def test_before_a_launch_it_says_so_with_only_the_announced_dates(self):
        self._refuse_every_sweep()

        body = self.client.get("/api/ranked/season/notice").json()

        self.assertFalse(body["started"])
        self.assertIsNone(body["label"])
        self.assertIsNone(body["started_at"])
        self.assertIsNone(body["closes_at"])
        # the owner's announcement (#452): Dec 1, 2026 00:00 Eastern = 05:00 UTC
        self.assertEqual(body["announced_start"], "2026-12-01T05:00:00+00:00")
        self.assertEqual(body["announced_end"], "2027-01-01T04:59:00+00:00")
        self.assertEqual((body["number"], body["prize"]), (1, "hat"))

    def _season_1_then_pre_season_2(self):
        conn = migrate.connect(self.conninfo)
        self.addCleanup(conn.close)
        ids = [
            migrate.fetch_one(
                conn,
                "INSERT INTO seasons (phase, label, opened_at, closes_at, closed_at,"
                " frozen_at, prizes_final_at) VALUES (%s, %s, %s, %s, %s, %s, %s)"
                " RETURNING id",
                row,
            )["id"]
            for row in (
                ("official", "Notice Season", "2026-12-01T05:00:00+00:00",
                 "2027-01-01T04:59:00+00:00", "2027-01-01T04:59:00+00:00",
                 "2027-01-01T05:04:00+00:00", "2027-01-01T05:04:00+00:00"),
                ("pre_season", "Notice Pre-Season 2", "2027-01-01T05:04:00+00:00",
                 None, None, None, None),
            )
        ]
        conn.commit()

        def remove():
            migrate.execute(conn, "DELETE FROM seasons WHERE id = ANY(%s)", (ids,))
            conn.commit()

        self.addCleanup(remove)
        self._refuse_every_sweep()

    def test_in_pre_season_2_it_announces_season_2(self):
        # owner, 2026-12-10 (#621): January 14, 2027 00:00 Eastern to
        # February 28, 23:59 Eastern; the prize is provisional
        self._season_1_then_pre_season_2()

        body = self.client.get("/api/ranked/season/notice").json()

        self.assertFalse(body["started"])
        self.assertEqual(
            (body["number"], body["announced_start"], body["announced_end"], body["prize"]),
            (2, "2027-01-14T05:00:00+00:00", "2027-03-01T04:59:00+00:00", "sweatshirt"),
        )

    def test_with_no_next_season_announced_it_still_gives_the_season_end(self):
        # the newest season is then a Pre-Season with no end at all; the
        # notice is about the official season and keeps that season's end
        self._season_1_then_pre_season_2()

        with mock.patch.dict("backend.ranked.launch.SCHEDULE", clear=True):
            body = self.client.get("/api/ranked/season/notice").json()

        self.assertTrue(body["started"])
        self.assertEqual(body["label"], "Notice Season")
        self.assertEqual(body["closes_at"], "2027-01-01T04:59:00+00:00")

    def test_it_still_needs_no_account(self):
        self._refuse_every_sweep()
        self.assertNotIn("sort_tester_session", self.client.cookies)

        self.assertEqual(
            self.client.get("/api/ranked/season/notice").status_code, 200
        )

    def test_an_authenticated_ranked_route_does_still_sweep(self):
        # the sweeps are how a season closes at all -- no background timer
        # runs them -- so taking them off the public path must not take
        # them off the path that has an account behind it. Sign in first:
        # an anonymous call is refused before the connection is opened.
        login_id = self.client.post(
            "/api/auth/register", json={"username": "notice_user"}
        ).json()["login_id"]
        self.client.post("/api/auth/login", json={"username": "notice_user", "login_id": login_id})
        self._refuse_every_sweep()

        with self.assertRaises(Swept):
            self.client.get("/api/ranked/season")


if __name__ == "__main__":
    unittest.main()
