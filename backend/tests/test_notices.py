"""The notice board the owner writes for supervisors (#565)."""
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class NoticeBoardTests(unittest.TestCase):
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

    def _write(self, owner, title, body="", pinned=False, audience="supervisors"):
        res = owner.post(
            "/api/ranked/owner/notices",
            json={"title": title, "body": body, "pinned": pinned, "audience": audience},
        )
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    # -- reading -------------------------------------------------------

    def test_a_supervisor_reads_what_the_owner_wrote(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self.assertEqual(sam.get("/api/supervisor/notices").json(), {"notices": []})
        self._write(owner, "This week's hours", "Mon-Thu 5:00 PM\nFri 4:30 PM")
        # no deploy, no sign-in again: the next read has it
        found = sam.get("/api/supervisor/notices").json()["notices"]
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["title"], "This week's hours")
        self.assertEqual(found[0]["body"], "Mon-Thu 5:00 PM\nFri 4:30 PM")
        self.assertFalse(found[0]["pinned"])
        self.assertIsNone(found[0]["updated_at"])

    def test_pinned_first_then_newest_first(self):
        owner, _ = self._owner()
        first = self._write(owner, "first")
        self._write(owner, "pinned", pinned=True)
        self._write(owner, "last")
        migrate.execute(
            self.conn,
            "UPDATE supervisor_notices SET created_at = now() - interval '2 days' WHERE id = %s",
            (first["id"],),
        )
        migrate.execute(
            self.conn,
            "UPDATE supervisor_notices SET created_at = now() - interval '1 day'"
            " WHERE title = 'pinned'",
        )
        self.conn.commit()
        titles = [n["title"] for n in owner.get("/api/supervisor/notices").json()["notices"]]
        self.assertEqual(titles, ["pinned", "last", "first"])

    def test_a_player_reads_only_what_is_for_everyone(self):
        owner, _ = self._owner()
        self._write(owner, "for supervisors")
        self._write(owner, "for the building", "Parking lot B is closed.", audience="everyone")
        player, _ = self._player("just_a_player")
        found = player.get("/api/supervisor/notices")
        self.assertEqual(found.status_code, 200, found.text)
        self.assertEqual([n["title"] for n in found.json()["notices"]], ["for the building"])
        # asking to be a supervisor is not being one
        asked, _ = self._player("only_asked", supervisor=True)
        titles = [n["title"] for n in asked.get("/api/supervisor/notices").json()["notices"]]
        self.assertEqual(titles, ["for the building"])
        # a guest has no account and reads nothing
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.get("/api/supervisor/notices").status_code, 401)

    def test_a_player_with_nothing_to_read_gets_an_empty_board(self):
        owner, _ = self._owner()
        self._write(owner, "for supervisors")
        player, _ = self._player("just_a_player")
        self.assertEqual(player.get("/api/supervisor/notices").json(), {"notices": []})

    def test_staff_read_both_audiences(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._write(owner, "staff only")
        self._write(owner, "all hands", audience="everyone")
        for reader in (owner, sam):
            found = {n["title"]: n["audience"] for n in reader.get("/api/supervisor/notices").json()["notices"]}
            self.assertEqual(found, {"staff only": "supervisors", "all hands": "everyone"})

    def test_a_notice_is_for_supervisors_unless_the_owner_says_everyone(self):
        owner, _ = self._owner()
        # a page that does not send the field (an older tab) publishes to nobody new
        res = owner.post("/api/ranked/owner/notices", json={"title": "old page"})
        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(res.json()["audience"], "supervisors")
        player, _ = self._player("just_a_player")
        self.assertEqual(player.get("/api/supervisor/notices").json(), {"notices": []})

    def test_the_owner_can_open_a_notice_to_everyone_and_close_it_again(self):
        owner, _ = self._owner()
        notice = self._write(owner, "Hours", "Mon-Thu 5 PM")
        player, _ = self._player("just_a_player")
        opened = owner.put(
            f"/api/ranked/owner/notices/{notice['id']}",
            json={"title": "Hours", "body": "Mon-Thu 5 PM", "pinned": False, "audience": "everyone"},
        )
        self.assertEqual(opened.status_code, 200, opened.text)
        self.assertEqual(len(player.get("/api/supervisor/notices").json()["notices"]), 1)
        closed = owner.put(
            f"/api/ranked/owner/notices/{notice['id']}",
            json={"title": "Hours", "body": "Mon-Thu 5 PM", "pinned": False, "audience": "supervisors"},
        )
        self.assertEqual(closed.status_code, 200, closed.text)
        self.assertEqual(player.get("/api/supervisor/notices").json(), {"notices": []})

    def test_an_unknown_audience_is_refused(self):
        owner, _ = self._owner()
        res = owner.post("/api/ranked/owner/notices", json={"title": "x", "audience": "guests"})
        self.assertEqual(res.status_code, 422, res.text)

    def test_a_removed_supervisor_reads_as_a_player_again(self):
        owner, _ = self._owner()
        self._write(owner, "staff only")
        self._write(owner, "all hands", audience="everyone")
        sam, sam_id = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{sam_id}/approve")
        self.assertEqual(len(sam.get("/api/supervisor/notices").json()["notices"]), 2)
        self.assertEqual(owner.delete(f"/api/ranked/owner/supervisors/{sam_id}").status_code, 204)
        titles = [n["title"] for n in sam.get("/api/supervisor/notices").json()["notices"]]
        self.assertEqual(titles, ["all hands"])

    # -- writing -------------------------------------------------------

    def test_the_owner_edits_pins_and_removes(self):
        owner, _ = self._owner()
        notice = self._write(owner, "Safety", "Gloves on.")
        res = owner.put(
            f"/api/ranked/owner/notices/{notice['id']}",
            json={"title": "Safety first", "body": "Gloves and vests on.", "pinned": True},
        )
        self.assertEqual(res.status_code, 200, res.text)
        edited = res.json()
        self.assertEqual(edited["title"], "Safety first")
        self.assertTrue(edited["pinned"])
        self.assertIsNotNone(edited["updated_at"])
        self.assertEqual(edited["created_at"], notice["created_at"])
        self.assertEqual(owner.delete(f"/api/ranked/owner/notices/{notice['id']}").status_code, 204)
        self.assertEqual(owner.get("/api/supervisor/notices").json(), {"notices": []})
        # gone is gone
        self.assertEqual(owner.delete(f"/api/ranked/owner/notices/{notice['id']}").status_code, 404)
        res = owner.put(
            f"/api/ranked/owner/notices/{notice['id']}", json={"title": "x", "body": ""}
        )
        self.assertEqual(res.status_code, 404)

    def test_only_the_owner_writes(self):
        owner, _ = self._owner()
        notice = self._write(owner, "Safety")
        sam = self._supervisor(owner)
        sam.post("/api/auth/reauthenticate", json={"login_id": sam.login_id})
        self.assertEqual(
            sam.post("/api/ranked/owner/notices", json={"title": "mine"}).status_code, 403
        )
        self.assertEqual(
            sam.put(
                f"/api/ranked/owner/notices/{notice['id']}", json={"title": "mine"}
            ).status_code,
            403,
        )
        self.assertEqual(sam.delete(f"/api/ranked/owner/notices/{notice['id']}").status_code, 403)
        titles = [n["title"] for n in owner.get("/api/supervisor/notices").json()["notices"]]
        self.assertEqual(titles, ["Safety"])

    def test_the_owner_must_have_confirmed_the_quiz_code_recently(self):
        owner, _ = self._owner()
        migrate.execute(self.conn, "UPDATE sessions SET reauthenticated_at = NULL")
        self.conn.commit()
        res = owner.post("/api/ranked/owner/notices", json={"title": "Safety"})
        self.assertEqual(res.status_code, 428, res.text)

    def test_the_text_has_limits(self):
        owner, _ = self._owner()
        post = lambda **body: owner.post("/api/ranked/owner/notices", json=body).status_code
        self.assertEqual(post(title="   "), 422)
        self.assertEqual(post(title="x" * 81), 422)
        self.assertEqual(post(title="ok", body="x" * 1001), 422)
        self.assertEqual(post(title="x" * 80, body="x" * 1000), 201)
        self.assertEqual(post(title="nul\x00"), 422)

    def test_the_text_is_tidied_but_keeps_its_lines(self):
        owner, _ = self._owner()
        notice = self._write(owner, "  This   week  ", "\n\nMon 5 PM   \r\nFri 4 PM\n\n")
        self.assertEqual(notice["title"], "This week")
        self.assertEqual(notice["body"], "Mon 5 PM\nFri 4 PM")

    def test_markup_is_stored_as_typed(self):
        owner, _ = self._owner()
        notice = self._write(owner, "<b>bold</b>", "<script>alert(1)</script>")
        self.assertEqual(notice["title"], "<b>bold</b>")
        self.assertEqual(notice["body"], "<script>alert(1)</script>")

    def test_the_board_has_a_ceiling(self):
        from backend.auth import notices

        owner, _ = self._owner()
        with mock.patch.object(notices, "MAX_NOTICES", 2):
            self._write(owner, "one")
            self._write(owner, "two")
            res = owner.post("/api/ranked/owner/notices", json={"title": "three"})
        self.assertEqual(res.status_code, 422, res.text)
        self.assertIn("Remove an old one first", res.json()["detail"])

    def test_a_malformed_notice_id_is_not_found(self):
        owner, _ = self._owner()
        self.assertEqual(owner.delete("/api/ranked/owner/notices/not-a-uuid").status_code, 404)


if __name__ == "__main__":
    unittest.main()
