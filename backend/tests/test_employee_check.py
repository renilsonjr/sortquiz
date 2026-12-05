"""Employee check: a supervisor's list of who is here."""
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
class EmployeeCheckTests(unittest.TestCase):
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
        return client.post("/api/supervisor/employees", json={"name": name})

    def _list(self, client):
        return client.get("/api/supervisor/employees").json()["employees"]

    def test_a_supervisor_adds_and_reads_their_list_in_order(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        res = self._add(sam, "  A.   Brooks ")
        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(
            res.json() | {"id": ""},
            {"id": "", "name": "A. Brooks", "present": False, "time_in": "", "time_out": "", "note": "", "since": ""},
        )
        self._add(sam, "J. Rivera")
        body = sam.get("/api/supervisor/employees").json()
        self.assertEqual([row["name"] for row in body["employees"]], ["A. Brooks", "J. Rivera"])
        self.assertEqual(body["kept_days"], 90)
        self.assertEqual(body["limits"], {"name": 40, "note": 120})

    def test_a_row_is_changed_one_field_at_a_time(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        path = f"/api/supervisor/employees/{row['id']}"
        res = sam.put(path, json={"present": True, "time_in": "17:02"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual((res.json()["present"], res.json()["time_in"]), (True, "17:02"))
        res = sam.put(path, json={"note": "  Belt 4   today "})
        # the tick and the time were not sent, so they are still there
        self.assertEqual(
            (res.json()["note"], res.json()["present"], res.json()["time_in"]),
            ("Belt 4 today", True, "17:02"),
        )
        self.assertEqual(sam.put(path, json={"time_out": "21:30"}).json()["time_out"], "21:30")
        self.assertEqual(sam.put(path, json={"name": "Ana Brooks"}).json()["name"], "Ana Brooks")
        # a time is cleared with "" or null; the tick comes off with false
        self.assertEqual(sam.put(path, json={"time_out": ""}).json()["time_out"], "")
        self.assertEqual(sam.put(path, json={"time_in": None}).json()["time_in"], "")
        self.assertEqual(sam.put(path, json={"present": False}).json()["present"], False)
        self.assertEqual(self._list(sam)[0]["name"], "Ana Brooks")

    def test_bad_values_are_refused_and_change_nothing(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self.assertEqual(self._add(sam, "   ").status_code, 422)
        self.assertEqual(self._add(sam, "x" * 41).status_code, 422)
        row = self._add(sam).json()
        path = f"/api/supervisor/employees/{row['id']}"
        for bad in (
            {"time_in": "25:00"}, {"time_in": "5:02"}, {"time_out": "17:60"},
            {"time_in": "5 pm"}, {"note": "n" * 121}, {"name": "  "}, {"name": "x" * 41}, {},
            {"name": None},
        ):
            self.assertEqual(sam.put(path, json=bad).status_code, 422, bad)
        self.assertEqual(self._list(sam)[0] , row)
        self.assertEqual(sam.put("/api/supervisor/employees/not-an-id", json={"note": "x"}).status_code, 404)

    def test_a_row_is_removed(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        first = self._add(sam).json()
        self._add(sam, "J. Rivera")
        self.assertEqual(sam.delete(f"/api/supervisor/employees/{first['id']}").status_code, 204)
        self.assertEqual([row["name"] for row in self._list(sam)], ["J. Rivera"])
        self.assertEqual(sam.delete(f"/api/supervisor/employees/{first['id']}").status_code, 404)

    def test_a_start_date_is_kept_cleared_and_survives_a_new_day(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        self.assertEqual(row["since"], "")
        path = f"/api/supervisor/employees/{row['id']}"
        res = sam.put(path, json={"since": "2019-03-15"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["since"], "2019-03-15")
        # not a date, a year nobody started in, and a day that has not come
        for bad in ("15/03/2019", "2019-13-01", "1900-01-01", "2999-01-01", "soon"):
            self.assertEqual(sam.put(path, json={"since": bad}).status_code, 422, bad)
        self.assertEqual(self._list(sam)[0]["since"], "2019-03-15")
        # a new day clears the tick, never who the person is
        sam.put(path, json={"present": True})
        self.assertEqual(sam.post("/api/supervisor/employees/new-day").status_code, 200)
        self.assertEqual(self._list(sam)[0]["since"], "2019-03-15")
        for empty in ("", None):
            sam.put(path, json={"since": "2019-03-15"})
            self.assertEqual(sam.put(path, json={"since": empty}).json()["since"], "")

    def test_new_day_keeps_the_names_and_clears_the_rest(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        row = self._add(sam).json()
        self._add(sam, "J. Rivera")
        theirs = self._add(kim, "D. Lopez").json()
        kim.put(f"/api/supervisor/employees/{theirs['id']}", json={"present": True})
        sam.put(
            f"/api/supervisor/employees/{row['id']}",
            json={"present": True, "time_in": "17:00", "time_out": "21:30", "note": "Left early"},
        )
        res = sam.post("/api/supervisor/employees/new-day")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(
            [(r["name"], r["present"], r["time_in"], r["time_out"], r["note"]) for r in res.json()["employees"]],
            [("A. Brooks", False, "", "", ""), ("J. Rivera", False, "", "", "")],
        )
        # the other supervisor's day is their own
        self.assertTrue(self._list(kim)[0]["present"])

    # -- history -------------------------------------------------------

    def _history(self, client):
        return client.get("/api/supervisor/employees/history").json()

    def test_new_day_keeps_the_day_that_was_closed(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        first = self._add(sam).json()
        self._add(sam, "J. Rivera")
        sam.put(
            f"/api/supervisor/employees/{first['id']}",
            json={"present": True, "time_in": "17:00", "time_out": "21:30", "note": "Left early"},
        )
        self.assertEqual(self._history(sam), {"days": [], "kept_days": 30})
        sam.post("/api/supervisor/employees/new-day")
        days = self._history(sam)["days"]
        self.assertEqual(len(days), 1)
        self.assertEqual((days[0]["here"], days[0]["total"]), (1, 2))
        self.assertEqual(
            days[0]["people"],
            [
                {"name": "A. Brooks", "present": True, "time_in": "17:00", "time_out": "21:30", "note": "Left early"},
                {"name": "J. Rivera", "present": False, "time_in": "", "time_out": "", "note": ""},
            ],
        )
        # a list with nothing on it is not a day: no second entry
        sam.post("/api/supervisor/employees/new-day")
        self.assertEqual(len(self._history(sam)["days"]), 1)
        # renaming somebody today does not rewrite a day already closed
        sam.put(f"/api/supervisor/employees/{first['id']}", json={"name": "Ana B."})
        self.assertEqual(self._history(sam)["days"][0]["people"][0]["name"], "A. Brooks")
        self.assertEqual(sam.get("/api/supervisor/employees").json()["history_days"], 30)

    def test_a_day_is_removed_by_its_supervisor_only(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        row = self._add(sam).json()
        sam.put(f"/api/supervisor/employees/{row['id']}", json={"present": True})
        sam.post("/api/supervisor/employees/new-day")
        day = self._history(sam)["days"][0]
        path = f"/api/supervisor/employees/history/{day['id']}"
        self.assertEqual(self._history(kim)["days"], [])
        self.assertEqual(kim.delete(path).status_code, 404)
        # the owner keeps a list of their own, and never reads this one
        self.assertEqual(self._history(owner)["days"], [])
        self.assertEqual(owner.delete(path).status_code, 404)
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.get("/api/supervisor/employees/history").status_code, 401)
        self.assertEqual(sam.delete(path).status_code, 204)
        self.assertEqual(self._history(sam)["days"], [])
        self.assertEqual(sam.delete(path).status_code, 404)
        self.assertEqual(sam.delete("/api/supervisor/employees/history/nope").status_code, 404)

    def test_the_history_goes_after_thirty_days_and_with_the_account(self):
        from backend import retention
        from backend.auth import employee_check

        self.assertEqual(employee_check.HISTORY_DAYS, 30)
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = self._add(sam).json()
        for note in ("old day", "recent day"):
            sam.put(f"/api/supervisor/employees/{row['id']}", json={"note": note})
            sam.post("/api/supervisor/employees/new-day")
        migrate.execute(
            self.conn,
            "UPDATE supervisor_employee_days SET closed_at = now() - interval '31 days'"
            " WHERE people->0->>'note' = 'old day'",
        )
        self.conn.commit()

        class Now:
            def now(self):
                return datetime.now(timezone.utc)

        retention.sweep(self.conn, clock=Now())
        self.assertEqual(
            [day["people"][0]["note"] for day in self._history(sam)["days"]], ["recent day"]
        )
        account = migrate.fetch_one(self.conn, "SELECT id FROM accounts WHERE username = 'sam_super'")
        migrate.execute(self.conn, "DELETE FROM accounts WHERE id = %s", (account["id"],))
        self.conn.commit()
        left = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM supervisor_employee_days")
        self.assertEqual(left["n"], 0)

    def test_one_supervisor_never_sees_or_touches_anothers(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        row = self._add(sam).json()
        path = f"/api/supervisor/employees/{row['id']}"
        self.assertEqual(self._list(kim), [])
        self.assertEqual(kim.put(path, json={"note": "mine now"}).status_code, 404)
        self.assertEqual(kim.delete(path).status_code, 404)
        self.assertEqual(self._list(sam), [row])

    def test_the_owner_keeps_a_list_of_their_own(self):
        # owner decision 2026-12-04: the owner's Home carries the same tools
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._add(sam, "J. Rivera")
        self.assertEqual(self._list(owner), [])
        mine = self._add(owner, "A. Brooks")
        self.assertEqual(mine.status_code, 201, mine.text)
        self.assertEqual([row["name"] for row in self._list(owner)], ["A. Brooks"])
        self.assertEqual([row["name"] for row in self._list(sam)], ["J. Rivera"])
        self.assertEqual(owner.post("/api/supervisor/employees/new-day").status_code, 200)

    def test_only_a_supervisor_keeps_a_list(self):
        owner, _ = self._owner()
        player, _ = self._player("just_a_player")
        asked, _ = self._player("only_asked", supervisor=True)
        for client in (player, asked):
            self.assertEqual(self._add(client).status_code, 403)
            self.assertEqual(client.get("/api/supervisor/employees").status_code, 403)
            self.assertEqual(client.post("/api/supervisor/employees/new-day").status_code, 403)
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.get("/api/supervisor/employees").status_code, 401)

    def test_a_removed_supervisor_loses_the_list_and_gets_it_back(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._add(sam)
        row = migrate.fetch_one(self.conn, "SELECT id FROM accounts WHERE username = 'sam_super'")
        migrate.execute(
            self.conn, "UPDATE accounts SET supervisor_status = NULL WHERE id = %s", (row["id"],)
        )
        self.conn.commit()
        self.assertEqual(sam.get("/api/supervisor/employees").status_code, 403)
        migrate.execute(
            self.conn, "UPDATE accounts SET supervisor_status = 'approved' WHERE id = %s", (row["id"],)
        )
        self.conn.commit()
        self.assertEqual(len(self._list(sam)), 1)

    def test_the_list_is_capped(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        row = migrate.fetch_one(self.conn, "SELECT id FROM accounts WHERE username = 'sam_super'")
        migrate.execute(
            self.conn,
            "INSERT INTO supervisor_employee_checks (supervisor_account_id, employee_name)"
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
        left = migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM supervisor_employee_checks")
        self.assertEqual(left["n"], 0)

    def test_a_row_nobody_touched_for_ninety_days_is_swept(self):
        from backend import retention
        from backend.auth import employee_check

        self.assertEqual(employee_check.RETENTION_DAYS, 90)
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        old = self._add(sam, "Old Row").json()
        touched = self._add(sam, "Touched Row").json()
        self._add(sam, "New Row")
        migrate.execute(
            self.conn,
            "UPDATE supervisor_employee_checks SET updated_at = now() - interval '91 days'"
            " WHERE id IN (%s, %s)",
            (old["id"], touched["id"]),
        )
        self.conn.commit()
        # using a row is what keeps it
        sam.put(f"/api/supervisor/employees/{touched['id']}", json={"present": True})

        class Now:
            def now(self):
                return datetime.now(timezone.utc)

        retention.sweep(self.conn, clock=Now())
        self.assertEqual(sorted(r["name"] for r in self._list(sam)), ["New Row", "Touched Row"])


if __name__ == "__main__":
    unittest.main()
