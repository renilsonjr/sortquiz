"""Temporary chart changes: a supervisor asks, the owner decides."""
import unittest
from datetime import datetime, timedelta, timezone
from random import Random

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app
from backend.ranked import chart_changes, engine, tiebreaks
from backend.ranked_bank import packages
from backend.ranked_bank.catalog import load_reviewed_bank

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
BANK = load_reviewed_bank()
ALL = ["GND", "NDA", "2DA", "3DS"]
ASKS = "/api/supervisor/chart-changes"
OWNS = "/api/ranked/owner/chart-changes"


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class ChartChangeTests(unittest.TestCase):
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
        migrate.execute(
            self.conn, "UPDATE accounts SET is_owner = true WHERE id = %s", (self.owner_id,)
        )
        self.conn.commit()
        res = self.owner.post(
            "/api/auth/reauthenticate", json={"login_id": self.owner.login_id}
        )
        self.assertEqual(res.status_code, 204, res.text)
        self.today = chart_changes.today(self.conn)
        self.conn.rollback()

    def _player(self, username, **extra):
        client = TestClient(self.app, headers=BROWSER)
        body = client.post(
            "/api/auth/register", json={"username": username, **extra}
        ).json()
        login = client.post(
            "/api/auth/login", json={"username": username, "login_id": body["login_id"]}
        )
        self.assertEqual(login.status_code, 200, login.text)
        client.login_id = body["login_id"]
        return client, body["account_id"]

    def _supervisor(self, username="sam_super"):
        client, account_id = self._player(username, supervisor=True)
        res = self.owner.post(f"/api/ranked/owner/supervisors/{account_id}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        client.account_id = account_id
        return client

    def _wanted(self, first=0, last=2, **other):
        return {
            "services": ALL, "state": "NJ", "code": "078 9", "belt": "RED",
            "first_day": (self.today + timedelta(days=first)).isoformat(),
            "last_day": (self.today + timedelta(days=last)).isoformat(),
            "reason": "GOLD belt is down", **other,
        }

    def _ask(self, client, **wanted):
        res = client.post(ASKS, json=self._wanted(**wanted))
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def _live(self):
        res = TestClient(self.app).get("/api/chart-changes")
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["changes"]

    def _refused(self, res, code, words=""):
        self.assertEqual(res.status_code, code, res.text)
        self.assertIn(words, res.text)

    def test_a_request_changes_nothing_until_the_owner_approves(self):
        sam = self._supervisor()
        asked = self._ask(sam, reason="  GOLD   belt is down ")
        self.assertEqual(asked["status"], "waiting")
        self.assertEqual(asked["reason"], "GOLD belt is down")
        self.assertEqual(self._live(), [])
        self.assertIs(chart_changes.drawable(self.conn, BANK), BANK)

        row = self.owner.get(ASKS).json()["changes"][0]
        self.assertEqual((row["requested_by"], row["mine"]), ("sam_super", False))
        res = self.owner.post(f"{OWNS}/{asked['id']}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        live = self._live()
        self.assertEqual(len(live), 1)
        # a guest reads the change and nothing about who asked or why
        self.assertEqual(
            set(live[0]), {"services", "state", "code", "belt", "last_day", "until"}
        )
        self.assertEqual((live[0]["code"], live[0]["belt"]), ("078 9", "RED"))
        self.assertEqual(sam.get(ASKS).json()["changes"][0]["status"], "approved")
        self._refused(self.owner.post(f"{OWNS}/{asked['id']}/approve"), 422, "already answered")

    def test_only_the_owner_decides_and_only_staff_read(self):
        sam, player = self._supervisor(), self._player("a_player")[0]
        asked = self._ask(sam)
        for client in (sam, player):
            for act in ("approve", "decline", "end"):
                self._refused(client.post(f"{OWNS}/{asked['id']}/{act}"), 403)
            self._refused(client.post(OWNS, json=self._wanted()), 403)
        self._refused(player.post(ASKS, json=self._wanted()), 403)
        self._refused(player.get(ASKS), 403)
        guest = TestClient(self.app, headers=BROWSER)
        self._refused(guest.get(ASKS), 401)
        self._refused(guest.post(ASKS, json=self._wanted()), 401)
        self.assertEqual(self._live(), [])

    def test_the_owner_needs_a_recent_quiz_code(self):
        asked = self._ask(self._supervisor())
        migrate.execute(self.conn, "UPDATE sessions SET reauthenticated_at = NULL")
        self.conn.commit()
        self._refused(self.owner.post(f"{OWNS}/{asked['id']}/approve"), 428)
        self._refused(self.owner.post(OWNS, json=self._wanted()), 428)

    def test_a_supervisor_reads_and_cancels_only_their_own(self):
        sam, dana = self._supervisor(), self._supervisor("dana_super")
        asked = self._ask(sam)
        self.assertEqual(dana.get(ASKS).json()["changes"], [])
        self._refused(dana.post(f"{ASKS}/{asked['id']}/cancel"), 404)
        res = sam.post(f"{ASKS}/{asked['id']}/cancel")
        self.assertEqual(res.json()["status"], "cancelled")
        self._refused(sam.post(f"{ASKS}/{asked['id']}/cancel"), 422)
        self._refused(self.owner.post(f"{OWNS}/{asked['id']}/approve"), 422)
        self._refused(sam.post(f"{ASKS}/not-an-id/cancel"), 404)
        self._ask(sam)  # the row is free again

    def test_a_declined_request_stays_on_the_list(self):
        sam = self._supervisor()
        asked = self._ask(sam)
        self.owner.post(f"{OWNS}/{asked['id']}/decline")
        self.assertEqual(sam.get(ASKS).json()["changes"][0]["status"], "declined")
        self.assertEqual(self._live(), [])

    def test_what_is_refused(self):
        sam = self._supervisor()
        for words, wanted in (
            ("at least one service", {"services": []}),
            ("not on the chart", {"code": "999 9"}),
            ("not on the chart", {"state": "TX", "code": "750–779"}),  # Ground only
            ("not on the chart", {"state": "Any state", "code": "ends 1S"}),
            ("not on the chart", {"state": "NJ", "code": "070–089"}),
            ("Choose the new belt", {"belt": "GREY"}),
            ("already goes to GOLD", {"belt": "GOLD"}),
            ("already passed", {"first": -1}),
            ("before the first day", {"first": 2, "last": 1}),
            ("up to 31 days", {"last": 31}),
            ("up to 60 days", {"first": 61, "last": 62}),
            ("Write the reason", {"reason": "   "}),
            ("up to 120", {"reason": "x" * 121}),
        ):
            with self.subTest(wanted=wanted):
                self._refused(sam.post(ASKS, json=self._wanted(**wanted)), 422, words)
        self._ask(sam, last=30)

    def test_two_changes_never_meet_on_one_row(self):
        sam, dana = self._supervisor(), self._supervisor("dana_super")
        self._ask(sam, services=["GND"], first=1, last=3)
        self._refused(
            dana.post(ASKS, json=self._wanted(services=["GND", "NDA"], first=3, last=5)),
            422, "already has a request",
        )
        self._ask(dana, services=["NDA"], first=1, last=3)
        self._ask(dana, services=["GND"], first=4, last=5)
        self._ask(dana, code="079 9")

    def test_the_owner_publishes_and_ends(self):
        res = self.owner.post(OWNS, json=self._wanted())
        self.assertEqual((res.status_code, res.json()["status"]), (201, "approved"), res.text)
        self.assertEqual(len(self._live()), 1)
        # the owner's own way is the owner's route, not a request to themself
        self._refused(self.owner.post(ASKS, json=self._wanted(code="079 9")), 403)
        ended = self.owner.post(f"{OWNS}/{res.json()['id']}/end")
        self.assertEqual(ended.json()["status"], "ended")
        self.assertEqual(self._live(), [])
        self._refused(self.owner.post(f"{OWNS}/{res.json()['id']}/end"), 422)

    def test_the_days_decide(self):
        res = self.owner.post(OWNS, json=self._wanted(first=1, last=2))
        self.assertEqual(res.json()["status"], "scheduled")
        noon = datetime.combine(self.today, datetime.min.time(), timezone.utc).replace(hour=17)
        on = [
            len(chart_changes.current(self.conn, noon + timedelta(days=days)))
            for days in range(4)
        ]
        self.assertEqual(on, [0, 1, 1, 0])
        # a day begins and ends at midnight in New Jersey, not in UTC
        until = chart_changes.current(self.conn, noon + timedelta(days=2))[0]["until"]
        for moment, count in ((until - timedelta(seconds=1), 1), (until, 0)):
            self.assertEqual(len(chart_changes.current(self.conn, moment)), count)
        self.assertIn(until.astimezone(timezone.utc).hour, (4, 5))

    def test_a_request_nobody_answered_expires(self):
        asked = self._ask(self._supervisor(), last=0)
        migrate.execute(
            self.conn,
            "UPDATE chart_changes SET first_day = first_day - 2, last_day = last_day - 2",
        )
        self.conn.commit()
        self.assertEqual(self.owner.get(ASKS).json()["changes"][0]["status"], "expired")
        self._refused(self.owner.post(f"{OWNS}/{asked['id']}/approve"), 422, "has passed")

    def test_an_open_change_is_never_pushed_off_the_list_by_the_history(self):
        live = self.owner.post(OWNS, json=self._wanted()).json()
        migrate.execute(
            self.conn,
            "INSERT INTO chart_changes (status, services, state_label, code_label, belt,"
            " first_day, last_day, reason) SELECT 'waiting', '{GND}', 'NJ', '079 9', 'RED',"
            " %s::date - 9, %s::date - 8, 'old' FROM generate_series(1, %s)",
            (self.today, self.today, chart_changes.LIST_MAX),
        )
        self.conn.commit()
        rows = self.owner.get(ASKS).json()["changes"]
        self.assertEqual(rows[0]["id"], live["id"])
        self.assertEqual({row["status"] for row in rows[1:]}, {"expired"})

    def test_the_quizzes_leave_the_row_out_while_it_is_on(self):
        self.owner.post(OWNS, json=self._wanted(services=["GND", "NDA"]))
        left = chart_changes.drawable(self.conn, BANK)
        gone = {q.canonical_id for q in BANK.questions} - {q.canonical_id for q in left.questions}
        self.assertEqual(
            {(q.context.service, q.source.code_label)
             for q in BANK.questions if q.canonical_id in gone},
            {("GND", "078 9"), ("NDA", "078 9")},
        )
        for number, quotas in ((1, (5, 5, 5)), (2, (3, 3, 3))):
            for _ in range(20):
                drawn = engine._draw_questions(BANK, number, quotas, left=left)
                self.assertFalse(gone & {q.canonical_id for q in drawn})
                self.assertEqual(len(drawn), sum(quotas))

    def test_a_tie_break_leaves_out_a_change_that_is_about_to_begin(self):
        self.owner.post(OWNS, json=self._wanted(
            state="NH", code="034 0", services=["2DA"], belt="BLUE", first=1, last=2,
        ))
        self.assertIs(chart_changes.drawable(self.conn, BANK), BANK)
        season = migrate.fetch_one(self.conn, "SELECT gen_random_uuid() AS id")["id"]
        codes = {
            (q.context.service, q.source.code_label)
            for q in tiebreaks.fresh_questions(self.conn, season, BANK)
        }
        self.assertNotIn(("2DA", "034 0"), codes)
        self.assertIn(("GND", "034 0"), codes)

    def test_a_box_decided_by_a_moved_zip_is_not_asked(self):
        self.owner.post(OWNS, json=self._wanted(
            state="GA", code="300–319", services=["GND"], belt="RED",
        ))
        left = chart_changes.drawable(self.conn, BANK)
        closed = chart_changes.closed_packages(BANK, left)
        self.assertEqual(
            [q.route.region_label for q in packages.NEAR_MISSES if q.canonical_id in closed],
            ["GA"],
        )
        rng = Random(7)
        drawn = {packages.draw(rng, closed=closed).canonical_id for _ in range(500)}
        self.assertFalse(drawn & closed)
        self.assertEqual(chart_changes.closed_packages(BANK, BANK), frozenset())

    def test_too_many_changes_are_refused_before_the_quizzes_run_dry(self):
        easy = sorted({
            (q.source.state_label, q.source.code_label) for q in BANK.questions
            if q.context.mode == "ordinary" and q.context.service == "GND"
            and q.correct_belt != "BLACK"
        })
        for index, (state, code) in enumerate(easy[:chart_changes.APPROVED_MAX + 1]):
            res = self.owner.post(OWNS, json=self._wanted(
                state=state, code=code, services=["GND"], belt="BLACK",
            ))
            if index < chart_changes.APPROVED_MAX:
                self.assertEqual(res.status_code, 201, res.text)
        self._refused(res, 422, "too many changes")

    def test_the_change_outlives_the_account_that_asked_without_its_name(self):
        sam = self._supervisor()
        asked = self._ask(sam)
        self.owner.post(f"{OWNS}/{asked['id']}/approve")
        migrate.execute(self.conn, "DELETE FROM accounts WHERE id = %s", (sam.account_id,))
        self.conn.commit()
        row = self.owner.get(ASKS).json()["changes"][0]
        self.assertEqual((row["requested_by"], row["status"]), (None, "approved"))
        self.assertEqual(len(self._live()), 1)


if __name__ == "__main__":
    unittest.main()
