"""After an official season, the next Pre-Season opens by itself.

Owner decision 2026-12-03: the finished season stays as it ended, Ranked
goes on without counting for anything, and every balance starts again at 0
-- but only once the three hats are settled.
"""
import unittest
from datetime import datetime, timedelta, timezone

from backend.db import migrate, settings
from backend.ranked import due_work, launch, rollover, seasons, standings
from backend.ranked_bank.catalog import load_reviewed_bank
from backend.tests.test_ranked_clock import FakeClock

BANK = load_reviewed_bank()
T0 = datetime(2027, 1, 1, tzinfo=timezone.utc)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class RolloverTests(unittest.TestCase):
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
        self.clock = FakeClock(T0 + timedelta(hours=1))
        migrate.execute(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at, closed_at, frozen_at)"
            " VALUES ('pre_season', 'Pre-Season', %s, %s, %s)",
            (T0 - timedelta(days=90), T0 - timedelta(days=60), T0 - timedelta(days=60)),
        )
        # an official season that is over and frozen, hats not settled yet
        self.season = migrate.fetch_one(
            self.conn,
            "INSERT INTO seasons (phase, label, opened_at, closes_at, closed_at, frozen_at)"
            " VALUES ('official', 'Season 1', %s, %s, %s, %s) RETURNING id",
            (T0 - timedelta(days=60), T0, T0, T0),
        )["id"]
        self.conn.commit()
        self._n = 0

    # --- helpers ---

    def _player(self, points, *, approved=True, season=None):
        """An account with a balance and one completed Ranked in a season."""
        self._n += 1
        tag = f"R{self._n:05d}"
        account = migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (username, username_lower, tag) VALUES (%s, %s, %s) RETURNING id",
            (f"roll{self._n}", f"roll{self._n}", tag),
        )["id"]
        migrate.execute(
            self.conn, "INSERT INTO balances (account_id, current_points) VALUES (%s, %s)",
            (account, points),
        )
        if approved:
            migrate.execute(
                self.conn,
                "INSERT INTO participant_links (account_id, roster_reference) VALUES (%s, %s)",
                (account, f"r-{tag}"),
            )
        self._completed(account, season or self.season)
        return account

    def _completed(self, account, season):
        assignment = migrate.fetch_one(
            self.conn,
            "INSERT INTO assignments (account_id, mode, season_id) VALUES (%s, 'normal', %s) RETURNING id",
            (account, season),
        )["id"]
        migrate.execute(
            self.conn,
            "INSERT INTO attempts (account_id, assignment_id, mode, season_id, state,"
            " final_outcome, settled_at) VALUES (%s, %s, 'normal', %s, 'finalized', 'completed', %s)",
            (account, assignment, season, T0),
        )
        self.conn.commit()

    def _settle_hats(self):
        migrate.execute(
            self.conn, "UPDATE seasons SET prizes_final_at = %s WHERE id = %s",
            (T0 + timedelta(minutes=5), self.season),
        )
        self.conn.commit()

    def _open(self):
        return rollover.open_next_pre_season(self.conn, clock=self.clock)

    def _one(self, sql, params=()):
        row = migrate.fetch_one(self.conn, sql, params)
        self.conn.commit()
        return row

    def _points(self, account):
        return self._one(
            "SELECT current_points FROM balances WHERE account_id = %s", (account,)
        )["current_points"]

    def _season_count(self):
        return self._one("SELECT COUNT(*) AS n FROM seasons")["n"]

    # --- when it opens ---

    def test_nothing_opens_while_the_hats_are_not_settled(self):
        player = self._player(900)
        self.assertIsNone(self._open())
        self.assertEqual(self._season_count(), 2)
        self.assertEqual(self._points(player), 900)
        # and Ranked stays closed meanwhile
        self.assertIsNone(seasons.admitting_season(self.conn, self.clock.now()))

    def test_nothing_opens_from_a_pre_season(self):
        migrate.execute(self.conn, "DELETE FROM seasons WHERE id = %s", (self.season,))
        self.conn.commit()
        self.assertIsNone(self._open())
        self.assertEqual(self._season_count(), 1)

    def test_nothing_opens_with_no_season_at_all(self):
        migrate.execute(self.conn, "DELETE FROM seasons")
        self.conn.commit()
        self.assertIsNone(self._open())

    def test_settled_hats_open_pre_season_2(self):
        self._settle_hats()
        opened = self._open()
        row = self._one(
            "SELECT phase, label, opened_at, closes_at, closed_at, frozen_at"
            " FROM seasons WHERE id = %s", (opened,),
        )
        self.assertEqual(row["phase"], "pre_season")
        self.assertEqual(row["label"], "Pre-Season 2")
        self.assertEqual(row["opened_at"], self.clock.now())
        self.assertIsNone(row["closes_at"])
        self.assertIsNone(row["closed_at"])
        self.assertIsNone(row["frozen_at"])
        # Ranked is open again, in the new season
        self.assertEqual(seasons.admitting_season(self.conn, self.clock.now()), opened)

    def test_every_balance_goes_back_to_zero(self):
        approved = self._player(900)
        visitor = self._player(-40, approved=False)
        self._settle_hats()
        self._open()
        self.assertEqual(self._points(approved), 0)
        self.assertEqual(self._points(visitor), 0)

    def test_opening_twice_opens_one_and_resets_once(self):
        player = self._player(900)
        self._settle_hats()
        opened = self._open()
        # points earned in Pre-Season 2 must survive the next request
        migrate.execute(
            self.conn, "UPDATE balances SET current_points = 150 WHERE account_id = %s",
            (player,),
        )
        self.conn.commit()
        self.assertIsNone(self._open())
        self.assertEqual(self._season_count(), 3)
        self.assertEqual(self._points(player), 150)
        self.assertEqual(seasons.admitting_season(self.conn, self.clock.now()), opened)

    def test_the_finished_season_keeps_what_it_decided(self):
        winner = self._player(900)
        migrate.execute(
            self.conn, "INSERT INTO season_prizes (season_id, account_id) VALUES (%s, %s)",
            (self.season, winner),
        )
        self._settle_hats()
        self._open()
        season = self._one(
            "SELECT frozen_at, prizes_final_at FROM seasons WHERE id = %s", (self.season,)
        )
        self.assertIsNotNone(season["frozen_at"])
        self.assertIsNotNone(season["prizes_final_at"])
        self.assertEqual(
            self._one("SELECT COUNT(*) AS n FROM season_prizes WHERE season_id = %s",
                      (self.season,))["n"], 1,
        )
        self.assertEqual(
            self._one("SELECT COUNT(*) AS n FROM attempts WHERE season_id = %s",
                      (self.season,))["n"], 1,
        )

    # --- the finished season's board ---

    def test_the_final_board_is_copied_before_the_reset(self):
        a = self._player(900)
        b = self._player(700)
        c = self._player(700)
        self._player(5000, approved=False)   # never on the official board
        self.assertEqual(standings.final_standings(self.conn, self.season), [])
        self._settle_hats()
        self._open()
        board = standings.final_standings(self.conn, self.season)
        self.assertEqual(
            [(row.account_id, row.place, row.points, row.tied) for row in board],
            [(a, 1, 900, False), (b, 2, 700, True), (c, 2, 700, True)],
        )
        self.assertEqual(board[0].badge, "Iron")

    def test_a_deleted_account_leaves_the_final_board(self):
        a = self._player(900)
        b = self._player(700)
        self._settle_hats()
        self._open()
        migrate.execute(self.conn, "UPDATE accounts SET deleted_at = %s WHERE id = %s", (T0, a))
        self.conn.commit()
        board = standings.final_standings(self.conn, self.season)
        self.assertEqual([(row.account_id, row.place) for row in board], [(b, 2)])

    # --- what the app shows afterwards ---

    def test_the_leaderboard_becomes_the_new_pre_season_board(self):
        old = self._player(900)
        self.assertEqual(standings.current_board(self.conn).phase, "official")
        self._settle_hats()
        opened = self._open()
        board = standings.current_board(self.conn)
        self.assertEqual((board.phase, board.season_id, board.rows), ("pre_season", opened, []))
        # one completed Ranked in Pre-Season 2 puts a player on it, approved or not
        visitor = self._player(30, approved=False, season=opened)
        self._completed(old, opened)
        board = standings.current_board(self.conn)
        self.assertEqual(
            [(row.account_id, row.points) for row in board.rows], [(visitor, 30), (old, 0)]
        )

    def test_the_official_launch_fact_is_still_season_1(self):
        self._settle_hats()
        self._open()
        fact = seasons.official_launch(self.conn)
        self.assertEqual((fact.season_id, fact.label), (self.season, "Season 1"))

    # --- from a real season end, through the request sweep ---

    def test_the_sweep_settles_the_hats_and_opens_it_in_one_pass(self):
        a = self._player(900)
        b = self._player(800)
        self.assertIsNone(seasons.admitting_season(self.conn, self.clock.now()))
        due_work.run(self.conn, clock=self.clock, bank=BANK)
        newest = seasons.current_season_status(self.conn, self.clock.now())
        self.assertEqual((newest.phase, newest.label, newest.status),
                         ("pre_season", "Pre-Season 2", "open"))
        winners = {
            row["account_id"] for row in migrate.fetch_all(
                self.conn, "SELECT account_id FROM season_prizes WHERE season_id = %s",
                (self.season,),
            )
        }
        self.conn.commit()
        self.assertEqual(winners, {a, b})
        self.assertEqual(self._points(a), 0)
        self.assertEqual(
            [row.points for row in standings.final_standings(self.conn, self.season)],
            [900, 800],
        )

    def test_a_tie_for_a_hat_keeps_ranked_closed(self):
        self._player(900)
        self._player(800)
        tied = self._player(700)
        self._player(700)
        due_work.run(self.conn, clock=self.clock, bank=BANK)
        self.assertEqual(self._season_count(), 2)
        self.assertEqual(self._points(tied), 700)
        self.assertIsNone(seasons.admitting_season(self.conn, self.clock.now()))

    # --- a later official season ---

    def test_season_2_is_launched_from_pre_season_2(self):
        player = self._player(900)
        self._settle_hats()
        pre2 = self._open()
        migrate.execute(
            self.conn, "UPDATE balances SET current_points = 150 WHERE account_id = %s",
            (player,),
        )
        self.conn.commit()
        self.clock.advance(7 * 24 * 3600)
        end = self.clock.now() + timedelta(days=30)
        season2 = launch.launch_official_season(
            self.conn, label="Season 2", clock=self.clock, closes_at=end
        )
        self.assertEqual(self._points(player), 0)
        self.assertIsNotNone(
            self._one("SELECT frozen_at FROM seasons WHERE id = %s", (pre2,))["frozen_at"]
        )
        self.assertEqual(seasons.official_launch(self.conn).season_id, season2)
        self.assertEqual(seasons.admitting_season(self.conn, self.clock.now()), season2)
        board = standings.current_board(self.conn)
        self.assertEqual((board.phase, board.season_label), ("official", "Season 2"))
        # Season 1's board and hats are untouched by the second launch
        self.assertEqual(
            [row.points for row in standings.final_standings(self.conn, self.season)], [900]
        )
        # and nothing opens on top of a running season
        self.assertIsNone(self._open())

    def test_a_season_name_cannot_be_used_twice(self):
        self._settle_hats()
        self._open()
        with self.assertRaises(launch.InvalidLaunchError):
            launch.launch_official_season(
                self.conn, label="Season 1", clock=self.clock,
                closes_at=self.clock.now() + timedelta(days=30),
            )
        # and the refused launch stopped nothing: Ranked is still open
        self.assertIsNotNone(seasons.admitting_season(self.conn, self.clock.now()))

    def test_no_launch_while_the_hats_are_being_settled(self):
        with self.assertRaises(launch.AlreadyLaunchedError):
            launch.launch_official_season(
                self.conn, label="Season 2", clock=self.clock,
                closes_at=self.clock.now() + timedelta(days=30),
            )
        self.assertEqual(self._season_count(), 2)


if __name__ == "__main__":
    unittest.main()
