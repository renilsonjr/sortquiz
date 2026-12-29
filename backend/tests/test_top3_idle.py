"""Challengers in the top 3 lose 150 points after three days without a quiz (#640)."""
import unittest
from datetime import datetime, timedelta
from unittest import mock

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.ranked import due_work, top3
from backend.ranked_bank.catalog import load_reviewed_bank
from backend.tests.browser import BROWSER
from backend.tests.test_ranked_clock import FakeClock

BANK = load_reviewed_bank()


def at(day, hour=12, month=1):
    return datetime(2027, month, day, hour, tzinfo=top3.EASTERN)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class Top3IdleTests(unittest.TestCase):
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
        self.clock = FakeClock(at(14, 0))
        self._n = 0
        self._season("official", "Season 1", at(1, 0) - timedelta(days=30), at(1, 0), frozen=True)
        self.season = self._season("official", "Season 2", at(14, 0), at(28, 23, month=2))
        self._run()   # the first request of the season marks where counting starts

    # --- helpers ---

    def _season(self, phase, label, opened, closes=None, frozen=False):
        row = migrate.fetch_one(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at, closes_at, closed_at, frozen_at,"
            " prizes_final_at) VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (phase, label, opened, closes, *([closes if frozen else None] * 3)),
        )
        self.conn.commit()
        return row["id"]

    def _player(self, points, *, played, approved=True, account=None):
        self._n += 1
        if account is None:
            account = migrate.fetch_one(
                self.conn,
                "INSERT INTO accounts (username, username_lower, tag) VALUES (%s, %s, %s) RETURNING id",
                (f"top{self._n}", f"top{self._n}", f"T{self._n:05d}"),
            )["id"]
        migrate.execute(
            self.conn, "INSERT INTO balances (account_id, current_points) VALUES (%s, %s)",
            (account, points),
        )
        if approved:
            migrate.execute(
                self.conn,
                "INSERT INTO participant_links (account_id, roster_reference) VALUES (%s, %s)",
                (account, f"r-{self._n}"),
            )
        self._quiz(account, played)
        return account

    def _quiz(self, account, when, outcome="completed"):
        assignment = migrate.fetch_one(
            self.conn,
            "INSERT INTO assignments (account_id, mode, season_id) VALUES (%s, 'normal', %s) RETURNING id",
            (account, self.season),
        )["id"]
        migrate.execute(
            self.conn,
            "INSERT INTO attempts (account_id, assignment_id, mode, season_id, state,"
            " final_outcome, settled_at) VALUES (%s, %s, 'normal', %s, 'finalized', %s, %s)",
            (account, assignment, self.season, outcome, when),
        )
        self.conn.commit()

    def _run(self, when=None):
        if when is not None:
            self.clock._now = when
        return top3.count_days(self.conn, clock=self.clock)

    def _points(self, account):
        row = migrate.fetch_one(
            self.conn, "SELECT current_points FROM balances WHERE account_id = %s", (account,)
        )
        self.conn.commit()
        return row["current_points"]

    def _warned(self, account, when):
        self._run(when)
        found = top3.warning(self.conn, account, clock=self.clock)
        self.conn.commit()
        return found

    # --- the rule ---

    def test_warned_on_the_third_day_and_charged_when_it_ends(self):
        player = self._player(5000, played=at(14))      # idle: 15, 16, 17
        self.assertIsNone(self._warned(player, at(15)))
        self.assertIsNone(self._warned(player, at(16)))
        warning = self._warned(player, at(17))
        self.assertEqual((warning.deadline, warning.points), (at(18, 0), 150))
        self.assertEqual(self._run(at(17, 23)), 0)
        self.assertEqual(self._points(player), 5000)
        self.assertEqual(self._run(at(18, 0)), 1)
        self.assertEqual(self._points(player), 4850)
        # charged once, however many requests come
        self.assertEqual(self._run(at(18, 1)), 0)
        self.assertEqual(self._points(player), 4850)

    def test_the_same_midnight_is_never_charged_twice(self):
        player = self._player(5000, played=at(14))
        self._run(at(18, 0))
        migrate.execute(self.conn, "UPDATE top3_days SET counted_through = %s", (at(14).date(),))
        self.conn.commit()
        self.assertEqual(self._run(at(18, 1)), 0)
        self.assertEqual(self._points(player), 4850)

    def test_the_place_and_the_points_agree_after_midnight(self):
        """Home reads both at once: neither may answer from before the count."""
        source = open("backend/routers/ranked.py", encoding="utf-8").read()
        for route in ("def entry(", "def profile_stats("):
            signature = source[source.index(route):].split(":\n", 1)[0]
            self.assertIn("Depends(get_db)", signature)

    def test_an_ordinary_request_costs_one_statement(self):
        self._run(at(15))
        with mock.patch.object(migrate, "execute", wraps=migrate.execute) as sent:
            self._run(at(15, 13))
        self.assertEqual(sent.call_count, 1)

    def test_the_count_starts_again_after_a_loss(self):
        player = self._player(5000, played=at(14))
        self._run(at(18, 0))
        self.assertIsNone(self._warned(player, at(19)))
        self.assertIsNotNone(self._warned(player, at(20)))
        self._run(at(21, 0))
        self.assertEqual(self._points(player), 4700)

    def test_a_quiz_on_the_third_day_saves_the_points(self):
        player = self._player(5000, played=at(14))
        self.assertIsNotNone(self._warned(player, at(17)))
        self._quiz(player, at(17, 13))
        self.assertIsNone(self._warned(player, at(17, 14)))
        self._run(at(18, 0))
        self.assertEqual(self._points(player), 5000)
        self.assertIsNone(self._warned(player, at(19)))

    def test_a_quit_quiz_does_not_count_as_playing(self):
        player = self._player(5000, played=at(14))
        self._quiz(player, at(17, 13), outcome="quit")
        self._run(at(18, 0))
        self.assertEqual(self._points(player), 4850)

    def test_days_nobody_opened_the_app_are_counted_in_order(self):
        player = self._player(5000, played=at(14))
        self.assertEqual(self._run(at(21, 9)), 2)     # ends of the 17th and the 20th
        self.assertEqual(self._points(player), 4700)

    def test_fourth_place_loses_nothing_and_ties_share_the_rule(self):
        first, second, tied_a, tied_b, fifth = (
            self._player(p, played=at(14)) for p in (5300, 5200, 5100, 5100, 5000)
        )
        self._run(at(18, 0))
        self.assertEqual(
            [self._points(a) for a in (first, second, tied_a, tied_b, fifth)],
            [5150, 5050, 4950, 4950, 5000],
        )

    def test_moving_into_the_top_3_starts_from_zero(self):
        for points in (4900, 4800, 4700):
            self._player(points, played=at(14))
        fourth = self._player(4600, played=at(14))
        self._run(at(18, 0))                            # 4750, 4650, 4550: fourth is now third
        self.assertIsNone(self._warned(fourth, at(19)))
        self._run(at(20))
        self.assertEqual(self._points(fourth), 4600)
        self.assertIsNotNone(self._warned(fourth, at(20)))

    def test_only_a_challenger_loses_points(self):
        # 1st, 2nd and 3rd place, and none of them is a Challenger
        players = [self._player(p, played=at(14)) for p in (4000, 3500, 900)]
        for player in players:
            self.assertIsNone(self._warned(player, at(17)))
        self.assertEqual(self._run(at(25, 0)), 0)
        self.assertEqual([self._points(p) for p in players], [4000, 3500, 900])

    def test_becoming_a_challenger_starts_from_zero(self):
        player = self._player(4000, played=at(14))
        self._run(at(17))                                       # away on the 15th and 16th
        migrate.execute(
            self.conn, "UPDATE balances SET current_points = 4001 WHERE account_id = %s", (player,))
        self.conn.commit()
        self.assertIsNone(self._warned(player, at(17)))         # idle: 17, 18, 19
        self.assertIsNone(self._warned(player, at(18)))
        self.assertIsNotNone(self._warned(player, at(19)))
        self._run(at(20, 0))
        self.assertEqual(self._points(player), 3851)

    def test_a_loss_that_costs_the_badge_is_the_last_one(self):
        player = self._player(4100, played=at(14))
        self._run(at(18, 0))
        self.assertEqual(self._points(player), 3950)            # Gold now
        self.assertIsNone(self._warned(player, at(20)))
        self.assertEqual(self._run(at(28, 0)), 0)
        self.assertEqual(self._points(player), 3950)

    def test_a_player_who_is_not_on_the_board_is_left_alone(self):
        outsider = self._player(5000, played=at(14), approved=False)
        self._run(at(18, 0))
        self.assertEqual(self._points(outsider), 5000)

    def test_nothing_is_lost_once_the_season_ends(self):
        player = self._player(5000, played=at(25, month=2))     # idle: 26, 27, 28
        migrate.execute(
            self.conn, "UPDATE top3_days SET counted_through = %s", (at(25, month=2).date(),)
        )
        self.conn.commit()
        # the third day ends after the season does, so there is no threat
        self.assertIsNone(self._warned(player, at(28, month=2)))
        self.assertEqual(self._run(at(1, 0, month=3)), 0)
        self.assertEqual(self._points(player), 5000)

    def test_a_loss_due_before_the_end_is_in_the_frozen_points(self):
        player = self._player(5000, played=at(24, month=2))     # idle: 25, 26, 27
        migrate.execute(
            self.conn, "UPDATE top3_days SET counted_through = %s", (at(24, month=2).date(),)
        )
        self.conn.commit()
        # nobody opened the app until after the season closed
        due_work.run(self.conn, clock=FakeClock(at(2, month=3)), bank=BANK)
        # the season froze with the loss in it; the rollover then reset balances
        final = migrate.fetch_one(
            self.conn, "SELECT points FROM season_final_standings WHERE account_id = %s", (player,)
        )
        self.assertEqual(final["points"], 4850)

    def test_season_1_has_no_such_rule(self):
        migrate.execute(self.conn, "DELETE FROM seasons WHERE label = 'Season 1'")
        self.conn.commit()
        player = self._player(5000, played=at(14))
        self._run(at(25))
        self.assertEqual(self._points(player), 5000)
        self.assertFalse(top3.applies(self.conn))

    def test_turning_the_rule_on_mid_season_charges_nothing_for_the_past(self):
        player = self._player(5000, played=at(14))
        migrate.execute(self.conn, "DELETE FROM top3_days")
        self.conn.commit()
        self.assertEqual(self._run(at(25)), 0)
        self.assertEqual(self._points(player), 5000)

    def test_it_runs_in_pre_season_2_without_approval(self):
        migrate.execute(self.conn, "DELETE FROM seasons WHERE id = %s", (self.season,))
        self.conn.commit()
        self.season = self._season("pre_season", "Pre-Season 2", at(2, 10))
        self._run(at(2, 10))
        player = self._player(4500, played=at(2, 11), approved=False)
        self._run(at(6, 0))
        self.assertEqual(self._points(player), 4350)

    # --- what the app is told ---

    def test_the_player_is_told_and_can_close_it(self):
        client = TestClient(create_app(), headers=BROWSER)
        code = client.post("/api/auth/register", json={"username": "parked"}).json()["login_id"]
        client.post("/api/auth/login", json={"username": "parked", "login_id": code})
        account = migrate.fetch_one(
            self.conn, "SELECT id FROM accounts WHERE username_lower = 'parked'")["id"]
        self.conn.commit()
        now = datetime.now(top3.EASTERN)
        # the same story on today's calendar, which is what the server reads
        migrate.execute(
            self.conn, "UPDATE seasons SET opened_at = %s, closes_at = %s WHERE id = %s",
            (now - timedelta(days=10), now + timedelta(days=10), self.season))
        migrate.execute(
            self.conn, "UPDATE seasons SET opened_at = %s WHERE label = 'Season 1'",
            (now - timedelta(days=40),))
        migrate.execute(
            self.conn, "UPDATE top3_days SET counted_through = %s",
            ((now - timedelta(days=4)).date(),))
        self.conn.commit()
        self._player(5000, played=now - timedelta(days=4), account=account)

        told = client.get("/api/ranked/top3").json()
        self.assertIsNone(told["warning"])
        self.assertEqual((told["loss"]["points_before"], told["loss"]["points_after"]), (5000, 4850))
        self.assertEqual([row["phase"] for row in told["losses"]], ["official"])
        board = client.get("/api/ranked/leaderboard").json()
        self.assertEqual((board["top3"]["days"], board["top3"]["loss"]), (3, 150))
        self.assertEqual(
            [(r["username"], r["points"], r["you"]) for r in board["top3"]["losses"]],
            [("parked", 150, True)])
        self.assertEqual(client.post("/api/ranked/top3/seen").status_code, 204)
        told = client.get("/api/ranked/top3").json()
        self.assertIsNone(told["loss"])
        self.assertEqual(len(told["losses"]), 1)

    def test_a_guest_is_refused(self):
        client = TestClient(create_app(), headers=BROWSER)
        self.assertEqual(client.get("/api/ranked/top3").status_code, 401)
        self.assertEqual(client.post("/api/ranked/top3/seen").status_code, 401)


if __name__ == "__main__":
    unittest.main()
