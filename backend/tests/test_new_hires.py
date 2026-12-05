"""New hires: a supervisor's list of people in their training pack."""
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class NewHiresTests(unittest.TestCase):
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

    def _add(self, client, name="A. Brooks"):
        return client.post("/api/supervisor/new-hires", json={"name": name})

    def _list(self, client):
        return client.get("/api/supervisor/new-hires").json()["hires"]

    def test_a_supervisor_adds_and_reads_their_list_in_order(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        res = self._add(sam, "  A.   Brooks ")
        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(
            res.json() | {"id": ""}, {"id": "", "name": "A. Brooks", "since": "", "day": 0}
        )
        self._add(sam, "J. Rivera")
        body = sam.get("/api/supervisor/new-hires").json()
        self.assertEqual([row["name"] for row in body["hires"]], ["A. Brooks", "J. Rivera"])
        self.assertEqual(body["kept_days"], 90)
        self.assertEqual(body["training_days"], 30)
        self.assertEqual(body["limits"], {"name": 40})

    def test_a_row_is_changed_one_field_at_a_time(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        path = f"/api/supervisor/new-hires/{row['id']}"
        res = sam.put(path, json={"day": 12})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["day"], 12)
        res = sam.put(path, json={"since": "2026-11-20"})
        # the day was not sent, so it is still there
        self.assertEqual((res.json()["since"], res.json()["day"]), ("2026-11-20", 12))
        self.assertEqual(sam.put(path, json={"name": "Ana Brooks"}).json()["name"], "Ana Brooks")
        self.assertEqual(sam.put(path, json={"day": 30}).json()["day"], 30)
        self.assertEqual(sam.put(path, json={"day": 0}).json()["day"], 0)
        # a start date is cleared with "" or null
        self.assertEqual(sam.put(path, json={"since": None}).json()["since"], "")
        sam.put(path, json={"since": "2026-11-20"})
        self.assertEqual(sam.put(path, json={"since": ""}).json()["since"], "")
        self.assertEqual(self._list(sam)[0]["name"], "Ana Brooks")

    def test_bad_values_are_refused_and_change_nothing(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self.assertEqual(self._add(sam, "   ").status_code, 422)
        self.assertEqual(self._add(sam, "x" * 41).status_code, 422)
        row = self._add(sam).json()
        path = f"/api/supervisor/new-hires/{row['id']}"
        for bad in (
            {"day": -1}, {"day": 31}, {"day": "many"}, {"day": 2.5}, {"day": None},
            {"since": "2999-01-01"}, {"since": "1900-01-01"}, {"since": "yesterday"},
            {"name": "  "}, {"name": "x" * 41}, {"name": None}, {},
        ):
            self.assertEqual(sam.put(path, json=bad).status_code, 422, bad)
        self.assertEqual(self._list(sam)[0], row)
        self.assertEqual(
            sam.put("/api/supervisor/new-hires/not-an-id", json={"day": 1}).status_code, 404
        )

    def test_a_row_is_removed(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        keep = self._add(sam, "J. Rivera").json()
        path = f"/api/supervisor/new-hires/{row['id']}"
        self.assertEqual(sam.delete(path).status_code, 204)
        self.assertEqual(sam.delete(path).status_code, 404)
        self.assertEqual(self._list(sam), [keep])

    def test_one_supervisor_never_sees_or_touches_anothers(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        row = self._add(sam).json()
        path = f"/api/supervisor/new-hires/{row['id']}"
        self.assertEqual(self._list(kim), [])
        self.assertEqual(kim.put(path, json={"day": 9}).status_code, 404)
        self.assertEqual(kim.delete(path).status_code, 404)
        self.assertEqual(self._list(sam), [row])
        # and the list is not the Time cards list
        self.assertEqual(sam.get("/api/supervisor/employees").json()["employees"], [])

    def test_the_owner_keeps_a_list_of_their_own(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._add(sam, "J. Rivera")
        self.assertEqual(self._list(owner), [])
        mine = self._add(owner, "A. Brooks")
        self.assertEqual(mine.status_code, 201, mine.text)
        self.assertEqual([row["name"] for row in self._list(owner)], ["A. Brooks"])
        self.assertEqual([row["name"] for row in self._list(sam)], ["J. Rivera"])

    def test_only_a_supervisor_keeps_a_list(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        player, _ = self._player("just_a_player")
        asked, _ = self._player("only_asked", supervisor=True)
        path = f"/api/supervisor/new-hires/{row['id']}"
        for client in (player, asked):
            self.assertEqual(self._add(client).status_code, 403)
            self.assertEqual(client.get("/api/supervisor/new-hires").status_code, 403)
            self.assertEqual(client.put(path, json={"day": 3}).status_code, 403)
            self.assertEqual(client.delete(path).status_code, 403)
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.get("/api/supervisor/new-hires").status_code, 401)

    def test_the_list_is_capped(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = migrate.fetch_one(self.conn, "SELECT id FROM accounts WHERE username = 'sam_super'")
        migrate.execute(
            self.conn,
            "INSERT INTO supervisor_new_hires (supervisor_account_id, hire_name)"
            " SELECT %s, 'P' || n FROM generate_series(1, 100) AS n",
            (row["id"],),
        )
        self.conn.commit()
        res = self._add(sam, "One more")
        self.assertEqual(res.status_code, 422)
        self.assertIn("100", res.json()["detail"])

    def test_deleting_the_account_deletes_the_list(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._add(sam)
        row = migrate.fetch_one(self.conn, "SELECT id FROM accounts WHERE username = 'sam_super'")
        migrate.execute(self.conn, "DELETE FROM accounts WHERE id = %s", (row["id"],))
        self.conn.commit()
        left = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM supervisor_new_hires")
        self.assertEqual(left["n"], 0)

    def test_a_row_nobody_touched_for_ninety_days_is_swept(self):
        from backend import retention
        from backend.auth import new_hires

        self.assertEqual(new_hires.RETENTION_DAYS, 90)
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        old = self._add(sam, "Old Row").json()
        touched = self._add(sam, "Touched Row").json()
        self._add(sam, "New Row")
        migrate.execute(
            self.conn,
            "UPDATE supervisor_new_hires SET updated_at = now() - interval '91 days'"
            " WHERE id IN (%s, %s)",
            (old["id"], touched["id"]),
        )
        self.conn.commit()
        # using a row is what keeps it
        sam.put(f"/api/supervisor/new-hires/{touched['id']}", json={"day": 4})

        class Now:
            def now(self):
                return datetime.now(timezone.utc)

        retention.sweep(self.conn, clock=Now())
        self.assertEqual(sorted(r["name"] for r in self._list(sam)), ["New Row", "Touched Row"])


if __name__ == "__main__":
    unittest.main()
