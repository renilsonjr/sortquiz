"""Results of the tests a supervisor gives (#566)."""
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class TestResultTests(unittest.TestCase):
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

    def _supervisor(self, owner, username="sam_super"):
        client, account_id = self._player(username, supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account_id}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        return client

    RESULT = {
        "tested_name": "J. Santos",
        "test_key": "level-basic",
        "test_label": "Basic",
        "correct": 9,
        "total": 10,
        "total_ms": 61500,
    }

    def _record(self, client, **changes):
        return client.post("/api/supervisor/results", json={**self.RESULT, **changes})

    # -- recording -----------------------------------------------------

    def test_a_supervisor_records_and_reads_their_own(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        res = self._record(sam)
        self.assertEqual(res.status_code, 201, res.text)
        saved = res.json()
        self.assertEqual(saved["tested_name"], "J. Santos")
        self.assertEqual(saved["kind"], "practice")
        self._record(sam, tested_name="A. Brooks", correct=4)
        body = sam.get("/api/supervisor/results").json()
        self.assertEqual(body["kept_days"], 90)
        self.assertEqual(
            sorted(r["tested_name"] for r in body["results"]), ["A. Brooks", "J. Santos"]
        )
        # nothing about who recorded it on the supervisor's own list
        self.assertNotIn("supervisor", body["results"][0])

    def test_a_flash_test_is_kept_as_one(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        res = self._record(
            sam, kind="flash", test_key="flash-five", test_label="Flash 1 · Twilight",
            correct=4, total=5, total_ms=38000,
        )
        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(res.json()["kind"], "flash")
        found = sam.get("/api/supervisor/results").json()["results"][0]
        self.assertEqual((found["kind"], found["test_label"]), ("flash", "Flash 1 · Twilight"))

    def test_one_supervisor_never_sees_anothers(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        saved = self._record(sam).json()
        self.assertEqual(kim.get("/api/supervisor/results").json()["results"], [])
        # and cannot remove it: answered like a result that does not exist
        self.assertEqual(kim.delete(f"/api/supervisor/results/{saved['id']}").status_code, 404)
        self.assertEqual(len(sam.get("/api/supervisor/results").json()["results"]), 1)

    def test_only_a_supervisor_gives_tests(self):
        owner, _ = self._owner()
        player, _ = self._player("just_a_player")
        asked, _ = self._player("only_asked", supervisor=True)
        for client in (player, asked):
            self.assertEqual(self._record(client).status_code, 403)
            self.assertEqual(client.get("/api/supervisor/results").status_code, 403)
        # the owner gives tests too (owner decision, 2026-12-04)
        self.assertEqual(self._record(owner).status_code, 201)
        self.assertEqual(len(owner.get("/api/supervisor/results").json()["results"]), 1)
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(self._record(anonymous).status_code, 401)

    def test_the_name_is_tidied_and_has_limits(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self.assertEqual(self._record(sam, tested_name="  J.   Santos ").json()["tested_name"], "J. Santos")
        self.assertEqual(self._record(sam, tested_name="   ").status_code, 422)
        self.assertEqual(self._record(sam, tested_name="x" * 41).status_code, 422)
        self.assertEqual(self._record(sam, tested_name="nul\x00").status_code, 422)
        self.assertEqual(self._record(sam, tested_name="x" * 40).status_code, 201)

    def test_a_score_that_cannot_be_is_refused(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        for changes in (
            {"correct": 11},
            {"correct": -1},
            {"total": 0},
            {"total": 101},
            {"total_ms": -1},
            {"total_ms": 3 * 60 * 60 * 1000},
            {"kind": "ranked"},
            {"test_key": ""},
            {"test_label": "x" * 81},
        ):
            self.assertEqual(self._record(sam, **changes).status_code, 422, changes)
        self.assertEqual(sam.get("/api/supervisor/results").json()["results"], [])

    def test_recording_touches_no_points(self):
        owner, _ = self._owner()
        sam, sam_id = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{sam_id}/approve")
        before = migrate.fetch_all(self.conn, "SELECT * FROM balances ORDER BY account_id")
        self.conn.rollback()
        self.assertEqual(self._record(sam).status_code, 201)
        after = migrate.fetch_all(self.conn, "SELECT * FROM balances ORDER BY account_id")
        self.assertEqual(before, after)

    def test_a_day_has_a_ceiling(self):
        from backend.auth import test_results

        owner, _ = self._owner()
        sam = self._supervisor(owner)
        with mock.patch.object(test_results, "DAILY_MAX", 2):
            self.assertEqual(self._record(sam).status_code, 201)
            self.assertEqual(self._record(sam).status_code, 201)
            self.assertEqual(self._record(sam).status_code, 422)

    # -- removing ------------------------------------------------------

    def test_a_supervisor_removes_one_of_their_own(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        saved = self._record(sam).json()
        self.assertEqual(sam.delete(f"/api/supervisor/results/{saved['id']}").status_code, 204)
        self.assertEqual(sam.get("/api/supervisor/results").json()["results"], [])
        self.assertEqual(sam.delete(f"/api/supervisor/results/{saved['id']}").status_code, 404)
        self.assertEqual(sam.delete("/api/supervisor/results/not-a-uuid").status_code, 404)

    def test_deleting_the_supervisors_account_removes_their_results(self):
        owner, _ = self._owner()
        sam, sam_id = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{sam_id}/approve")
        self._record(sam)
        migrate.execute(self.conn, "DELETE FROM accounts WHERE id = %s", (sam_id,))
        self.conn.commit()
        left = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM supervisor_test_results")
        self.assertEqual(left["n"], 0)

    def test_results_go_ninety_days_after_the_test(self):
        from backend import retention

        owner, _ = self._owner()
        sam = self._supervisor(owner)
        old = self._record(sam, tested_name="old one").json()
        self._record(sam, tested_name="recent one")
        migrate.execute(
            self.conn,
            "UPDATE supervisor_test_results SET created_at = now() - interval '91 days'"
            " WHERE id = %s",
            (old["id"],),
        )
        self.conn.commit()

        class Now:
            def now(self):
                return datetime.now(timezone.utc)

        retention.sweep(self.conn, clock=Now())
        names = [r["tested_name"] for r in sam.get("/api/supervisor/results").json()["results"]]
        self.assertEqual(names, ["recent one"])

    # -- the owner -----------------------------------------------------

    def test_the_owner_sees_every_supervisors_results(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        self._record(sam)
        self._record(kim, tested_name="T. Nguyen")
        body = owner.get("/api/ranked/owner/test-results").json()
        self.assertEqual(
            sorted((r["supervisor"], r["tested_name"]) for r in body["results"]),
            [("kim_super", "T. Nguyen"), ("sam_super", "J. Santos")],
        )
        self.assertEqual(body["kept_days"], 90)
        self.assertEqual(sam.get("/api/ranked/owner/test-results").status_code, 403)


if __name__ == "__main__":
    unittest.main()
