"""The chat inside Sort Social: one room, supervisors and the owner (#667)."""
import unittest
import uuid
from unittest import mock

from fastapi.testclient import TestClient

from backend.auth import social_chat
from backend.db import migrate, pool, settings
from backend.main import create_app
from backend.ranked.clock import system_clock

CHAT = "/api/supervisor/social/messages"
BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class SocialChatTests(unittest.TestCase):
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

    def _supervisor(self, owner, username="sam_super"):
        client, account_id = self._player(username, supervisor=True)
        res = owner.post(f"/api/ranked/owner/supervisors/{account_id}/approve")
        self.assertEqual(res.status_code, 200, res.text)
        client.account_id = account_id
        return client

    def _send(self, client, body="Good night everybody", key=None):
        return client.post(CHAT, json={"body": body, "key": key or str(uuid.uuid4())})

    def _say(self, client, body="Good night everybody"):
        res = self._send(client, body)
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def _page(self, client, **params):
        res = client.get(CHAT, params=params)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _bodies(self, client, **params):
        return [m["body"] for m in self._page(client, **params)["messages"]]

    def _unread(self, client):
        res = client.get(f"{CHAT}/unread")
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["chat"]

    def _run(self, sql, *args):
        migrate.execute(self.conn, sql, args or None)
        self.conn.commit()

    # -- who is in the room --------------------------------------------

    def test_every_route_refuses_whoever_is_not_a_member(self):
        owner, _ = self._owner()
        said = self._say(owner)
        player, _ = self._player("just_a_player")
        asked, _ = self._player("only_asked", supervisor=True)
        guest = TestClient(self.app, headers=BROWSER)
        for client, code in ((player, 403), (asked, 403), (guest, 401)):
            answers = (
                client.get(CHAT),
                self._send(client),
                client.get(f"{CHAT}/unread"),
                client.post(f"{CHAT}/read", json={"up_to": said["id"]}),
                client.delete(f"{CHAT}/{said['id']}"),
            )
            self.assertEqual([res.status_code for res in answers], [code] * 5)
        self.assertEqual(self._bodies(owner), ["Good night everybody"])

    def test_a_removed_supervisor_loses_the_room_and_their_words_leave_it(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        self._say(sam, "from sam")
        self._say(kim, "from kim")
        self._run("UPDATE accounts SET supervisor_status = NULL WHERE id = %s", sam.account_id)
        self.assertEqual(sam.get(CHAT).status_code, 403)
        self.assertEqual(self._bodies(kim), ["from kim"])
        self.assertEqual(self._unread(kim), 0)

    # -- writing ---------------------------------------------------------

    def test_a_message_reaches_every_member_in_order_and_as_typed(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._say(sam, "  <b>first</b>  ")
        self._say(owner, "second")
        self.assertEqual(self._bodies(owner), ["<b>first</b>", "second"])
        mine, theirs = self._page(sam)["messages"]
        self.assertEqual((mine["mine"], mine["can_remove"], theirs["mine"], theirs["can_remove"]),
                         (True, True, False, False))
        self.assertTrue(theirs["author_is_owner"])
        # the key belongs to the phone that drew it, and nobody else sees it
        self.assertIsNotNone(mine["key"])
        self.assertIsNone(theirs["key"])

    def test_empty_long_and_broken_messages_are_refused(self):
        owner, _ = self._owner()
        for body in ("", "   \n ", "x" * 301, "a\x00b"):
            self.assertEqual(self._send(owner, body).status_code, 422, body[:5])
        self.assertEqual(self._send(owner, "x" * 300).status_code, 201)
        self.assertEqual(self._send(owner, "hi", key="not-a-key").status_code, 422)

    def test_sending_the_same_message_again_does_not_write_it_twice(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        key = str(uuid.uuid4())
        first, again = self._send(sam, "once", key), self._send(sam, "once", key)
        self.assertEqual(first.json()["id"], again.json()["id"])
        # somebody else drawing the same key is their own message
        self.assertNotEqual(self._send(owner, "mine", key).json()["id"], first.json()["id"])
        self.assertEqual(self._bodies(sam), ["once", "mine"])

    def test_the_limits_hold_by_minute_and_by_day_and_let_a_retry_through(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        key = str(uuid.uuid4())
        with mock.patch.object(social_chat, "PER_MINUTE", 2):
            self._say(sam)
            self.assertEqual(self._send(sam, "two", key).status_code, 201)
            self.assertEqual(self._send(sam).status_code, 422)
            self.assertEqual(self._send(sam, "two", key).status_code, 201)
            self.assertEqual(self._send(owner).status_code, 201)
        self._run("UPDATE social_messages SET created_at = created_at - interval '1 hour'")
        with mock.patch.object(social_chat, "PER_DAY", 2):
            self.assertEqual(self._send(sam).status_code, 422)

    # -- reading -----------------------------------------------------------

    def test_older_messages_come_a_page_at_a_time(self):
        owner, _ = self._owner()
        with mock.patch.object(social_chat, "PAGE", 2):
            for n in range(5):
                self._say(owner, str(n))
            newest = self._page(owner)
            self.assertEqual([m["body"] for m in newest["messages"]], ["3", "4"])
            self.assertTrue(newest["more"])
            older = self._page(owner, before=newest["messages"][0]["id"])
            self.assertEqual([m["body"] for m in older["messages"]], ["1", "2"])
            last = self._page(owner, before=older["messages"][0]["id"])
            self.assertEqual(([m["body"] for m in last["messages"]], last["more"]), (["0"], False))
        for bad in (0, 2**63, "x"):
            self.assertEqual(owner.get(CHAT, params={"before": bad}).status_code, 422)

    def test_unread_counts_the_others_until_read_and_never_goes_back(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._say(sam)
        one, two = self._say(owner), self._say(owner)
        self.assertEqual(self._unread(sam), 2)
        for up_to, left in ((one["id"], 1), (two["id"], 0), (one["id"], 0)):
            res = sam.post(f"{CHAT}/read", json={"up_to": up_to})
            self.assertEqual(res.status_code, 204, res.text)
            self.assertEqual(self._unread(sam), left)
        self.assertEqual(self._page(sam)["read"], two["id"])
        # a mark far ahead does not mute what is still to come
        sam.post(f"{CHAT}/read", json={"up_to": 2**62})
        self._say(owner)
        self.assertEqual(self._unread(sam), 1)

    def test_the_owner_sees_the_count_beside_the_other_red_numbers(self):
        owner, _ = self._owner()
        self._say(self._supervisor(owner))
        news = owner.get("/api/ranked/owner/news").json()
        self.assertEqual((news["chat"], news["social"]), (1, 0))

    # -- removing ------------------------------------------------------------

    def test_the_author_removes_their_own_and_nobody_elses(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        said = self._say(sam)
        self.assertEqual(kim.delete(f"{CHAT}/{said['id']}").status_code, 403)
        self.assertEqual(sam.delete(f"{CHAT}/{said['id']}").status_code, 204)
        self.assertEqual(sam.delete(f"{CHAT}/{said['id']}").status_code, 404)
        self.assertEqual(self._bodies(kim), [])

    def test_the_owner_removes_anybodys_with_a_fresh_quiz_code(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        said, mine = self._say(sam), self._say(owner)
        self._run("UPDATE sessions SET reauthenticated_at = NULL")
        self.assertEqual(owner.delete(f"{CHAT}/{mine['id']}").status_code, 204)
        self.assertEqual(owner.delete(f"{CHAT}/{said['id']}").status_code, 428)
        owner.post("/api/auth/reauthenticate", json={"login_id": owner.login_id})
        self.assertEqual(owner.delete(f"{CHAT}/{said['id']}").status_code, 204)

    # -- how long it stays -----------------------------------------------------

    def test_a_message_goes_after_thirty_days_and_with_its_author(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        for days in (31, 29):
            said = self._say(sam, f"{days} days")
            self._run("UPDATE social_messages SET created_at = now() - make_interval(days => %s)"
                      " WHERE id = %s", days, said["id"])
        social_chat.purge_old(self.conn, clock=system_clock())
        self.conn.commit()
        self.assertEqual(self._bodies(owner), ["29 days"])
        sam.post(f"{CHAT}/read", json={"up_to": 1})
        self._run("DELETE FROM accounts WHERE id = %s", sam.account_id)
        for table in ("social_messages", "social_chat_reads"):
            left = migrate.fetch_one(self.conn, f"SELECT count(*) AS n FROM {table}")
            self.assertEqual(left["n"], 0, table)

    def test_the_sweep_deletes_old_messages(self):
        from backend import retention

        with mock.patch.object(social_chat, "purge_old") as purge:
            retention.sweep(self.conn, clock=system_clock())
        purge.assert_called_once()


if __name__ == "__main__":
    unittest.main()
