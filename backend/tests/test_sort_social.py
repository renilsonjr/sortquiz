"""Sort Social: posts, replies and likes between supervisors (#568)."""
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
class SortSocialTests(unittest.TestCase):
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

    def _post(self, client, body="What should the app test next?", visibility="public"):
        res = client.post(
            "/api/supervisor/social/posts", json={"body": body, "visibility": visibility}
        )
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def _feed(self, client, before=None):
        res = client.get(
            "/api/supervisor/social/posts", params={"before": before} if before else None
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _bodies(self, client):
        return [p["body"] for p in self._feed(client)["posts"]]

    # -- who is in the room --------------------------------------------

    def test_only_supervisors_and_the_owner_come_in(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        self._post(sam)
        player, _ = self._player("just_a_player")
        asked, _ = self._player("only_asked", supervisor=True)
        for outsider in (player, asked):
            self.assertEqual(outsider.get("/api/supervisor/social/posts").status_code, 403)
            res = outsider.post("/api/supervisor/social/posts", json={"body": "hi"})
            self.assertEqual(res.status_code, 403)
        anonymous = TestClient(self.app, headers=BROWSER)
        self.assertEqual(anonymous.get("/api/supervisor/social/posts").status_code, 401)
        # the owner reads and writes without being a supervisor
        self.assertEqual(self._bodies(owner), ["What should the app test next?"])
        mine = self._post(owner, "From the owner")
        self.assertTrue(mine["author_is_owner"])

    # -- public and private --------------------------------------------

    def test_a_public_post_reaches_every_member(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        made = self._post(sam, "Flash test for 1S and 2S?")
        self.assertEqual((made["author"], made["mine"], made["can_remove"]), ("sam_super", True, True))
        seen = self._feed(kim)["posts"][0]
        self.assertEqual(seen["body"], "Flash test for 1S and 2S?")
        self.assertEqual((seen["mine"], seen["can_remove"]), (False, False))
        self.assertTrue(self._feed(owner)["posts"][0]["can_remove"])

    def test_a_private_post_is_for_its_author_alone_not_even_the_owner(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        secret = self._post(sam, "note to self", visibility="private")
        self.assertEqual(self._bodies(sam), ["note to self"])
        self.assertEqual(self._bodies(kim), [])
        self.assertEqual(self._bodies(owner), [])
        # nobody else can reach it by its id either, and the answer is the
        # same as for a post that never existed
        for other in (kim, owner):
            base = f"/api/supervisor/social/posts/{secret['id']}"
            self.assertEqual(other.get(f"{base}/replies").status_code, 404)
            self.assertEqual(other.post(f"{base}/replies", json={"body": "hi"}).status_code, 404)
            self.assertEqual(other.put(f"{base}/like").status_code, 404)
            self.assertEqual(other.delete(base).status_code, 404)
        self.assertEqual(self._bodies(sam), ["note to self"])
        # it is stored all the same: the privacy page says so
        stored = migrate.fetch_one(self.conn, "SELECT visibility FROM social_posts")
        self.assertEqual(stored["visibility"], "private")

    def test_a_private_post_has_no_replies_or_likes(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        secret = self._post(sam, "note to self", visibility="private")
        base = f"/api/supervisor/social/posts/{secret['id']}"
        self.assertEqual(sam.post(f"{base}/replies", json={"body": "hi"}).status_code, 422)
        self.assertEqual(sam.put(f"{base}/like").status_code, 422)
        self.assertEqual(sam.get(f"{base}/replies").json(), {"replies": []})

    def test_visibility_is_one_of_two(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        res = sam.post("/api/supervisor/social/posts", json={"body": "x", "visibility": "owner"})
        self.assertEqual(res.status_code, 422)

    # -- the feed ------------------------------------------------------

    def test_the_feed_is_newest_first_and_loads_more(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        for n in range(25):
            migrate.execute(
                self.conn,
                "INSERT INTO social_posts (author_account_id, body, visibility, created_at)"
                " SELECT id, %s, 'public', now() - (%s * interval '1 minute')"
                " FROM accounts WHERE username = 'sam_super'",
                (f"post {n:02d}", n),
            )
        self.conn.commit()
        first = self._feed(sam)
        self.assertEqual(len(first["posts"]), 20)
        self.assertEqual(first["posts"][0]["body"], "post 00")
        self.assertIsNotNone(first["next"])
        second = self._feed(sam, before=first["next"])
        self.assertEqual([p["body"] for p in second["posts"]], [f"post {n}" for n in range(20, 25)])
        self.assertIsNone(second["next"])
        # nothing twice, nothing skipped
        ids = [p["id"] for p in first["posts"] + second["posts"]]
        self.assertEqual(len(set(ids)), 25)
        self.assertEqual(
            sam.get("/api/supervisor/social/posts", params={"before": "nonsense"}).status_code, 422
        )

    # -- replies and likes ---------------------------------------------

    def test_replies_are_read_oldest_first(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        made = self._post(sam)
        base = f"/api/supervisor/social/posts/{made['id']}/replies"
        self.assertEqual(kim.post(base, json={"body": "Good idea"}).status_code, 201)
        self.assertEqual(owner.post(base, json={"body": "On it"}).status_code, 201)
        found = sam.get(base).json()["replies"]
        self.assertEqual([(r["author"], r["body"]) for r in found], [("kim_super", "Good idea"), ("the_owner", "On it")])
        self.assertEqual(self._feed(sam)["posts"][0]["replies"], 2)

    def test_liking_twice_is_liking_once(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        made = self._post(sam)
        url = f"/api/supervisor/social/posts/{made['id']}/like"
        self.assertEqual(kim.put(url).json(), {"likes": 1, "liked": True})
        self.assertEqual(kim.put(url).json(), {"likes": 1, "liked": True})
        self.assertEqual(sam.put(url).json(), {"likes": 2, "liked": True})
        seen = self._feed(kim)["posts"][0]
        self.assertEqual((seen["likes"], seen["liked"]), (2, True))
        self.assertEqual(kim.delete(url).json(), {"likes": 1, "liked": False})
        self.assertEqual(kim.delete(url).json(), {"likes": 1, "liked": False})

    # -- removing ------------------------------------------------------

    def test_the_author_removes_their_own_and_everything_under_it(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        made = self._post(sam)
        base = f"/api/supervisor/social/posts/{made['id']}"
        kim.post(f"{base}/replies", json={"body": "Good idea"})
        kim.put(f"{base}/like")
        # another supervisor cannot
        self.assertEqual(kim.delete(base).status_code, 403)
        self.assertEqual(sam.delete(base).status_code, 204)
        self.assertEqual(self._bodies(kim), [])
        for table in ("social_replies", "social_likes"):
            left = migrate.fetch_one(self.conn, f"SELECT count(*) AS n FROM {table}")
            self.assertEqual(left["n"], 0, table)
        self.assertEqual(sam.delete(base).status_code, 404)

    def test_the_owner_removes_a_public_post_after_confirming_the_quiz_code(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        made = self._post(sam)
        base = f"/api/supervisor/social/posts/{made['id']}"
        migrate.execute(self.conn, "UPDATE sessions SET reauthenticated_at = NULL")
        self.conn.commit()
        self.assertEqual(owner.delete(base).status_code, 428)
        self.assertEqual(self._bodies(sam), ["What should the app test next?"])
        owner.post("/api/auth/reauthenticate", json={"login_id": owner.login_id})
        self.assertEqual(owner.delete(base).status_code, 204)
        self.assertEqual(self._bodies(sam), [])
        # the owner's own post needs no confirmation
        mine = self._post(owner, "mine")
        migrate.execute(self.conn, "UPDATE sessions SET reauthenticated_at = NULL")
        self.conn.commit()
        self.assertEqual(owner.delete(f"/api/supervisor/social/posts/{mine['id']}").status_code, 204)

    def test_replies_are_removed_by_their_author_or_the_owner(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        kim = self._supervisor(owner, "kim_super")
        made = self._post(sam)
        base = f"/api/supervisor/social/posts/{made['id']}/replies"
        first = kim.post(base, json={"body": "one"}).json()
        second = kim.post(base, json={"body": "two"}).json()
        self.assertTrue(first["can_remove"])
        # the post's author does not own what others said under it
        self.assertEqual(sam.delete(f"/api/supervisor/social/replies/{first['id']}").status_code, 403)
        self.assertEqual(kim.delete(f"/api/supervisor/social/replies/{first['id']}").status_code, 204)
        self.assertEqual(owner.delete(f"/api/supervisor/social/replies/{second['id']}").status_code, 204)
        self.assertEqual(sam.get(base).json(), {"replies": []})
        self.assertEqual(kim.delete(f"/api/supervisor/social/replies/{first['id']}").status_code, 404)
        self.assertEqual(kim.delete("/api/supervisor/social/replies/not-a-uuid").status_code, 404)

    def test_a_removed_supervisor_leaves_the_feed_and_returns_if_approved_again(self):
        owner, _ = self._owner()
        sam, sam_id = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{sam_id}/approve")
        kim = self._supervisor(owner, "kim_super")
        self._post(sam, "from sam")
        kims = self._post(kim, "from kim")
        sam.post(f"/api/supervisor/social/posts/{kims['id']}/replies", json={"body": "sam says"})
        self.assertEqual(owner.delete(f"/api/ranked/owner/supervisors/{sam_id}").status_code, 204)
        self.assertEqual(sam.get("/api/supervisor/social/posts").status_code, 403)
        self.assertEqual(self._bodies(kim), ["from kim"])
        self.assertEqual(self._feed(kim)["posts"][0]["replies"], 0)
        self.assertEqual(
            kim.get(f"/api/supervisor/social/posts/{kims['id']}/replies").json(), {"replies": []}
        )
        # nothing was deleted: approving again brings it back
        migrate.execute(
            self.conn, "UPDATE accounts SET supervisor_status = 'approved' WHERE id = %s", (sam_id,)
        )
        self.conn.commit()
        self.assertEqual(sorted(self._bodies(kim)), ["from kim", "from sam"])

    def test_deleting_an_account_deletes_what_it_wrote(self):
        owner, _ = self._owner()
        sam, sam_id = self._player("sam_super", supervisor=True)
        owner.post(f"/api/ranked/owner/supervisors/{sam_id}/approve")
        kim = self._supervisor(owner, "kim_super")
        self._post(sam, "public one")
        self._post(sam, "private one", visibility="private")
        kims = self._post(kim, "from kim")
        sam.post(f"/api/supervisor/social/posts/{kims['id']}/replies", json={"body": "sam says"})
        sam.put(f"/api/supervisor/social/posts/{kims['id']}/like")
        migrate.execute(self.conn, "DELETE FROM accounts WHERE id = %s", (sam_id,))
        self.conn.commit()
        left = migrate.fetch_all(self.conn, "SELECT body FROM social_posts")
        self.assertEqual([row["body"] for row in left], ["from kim"])
        for table in ("social_replies", "social_likes"):
            self.assertEqual(
                migrate.fetch_one(self.conn, f"SELECT count(*) AS n FROM {table}")["n"], 0, table
            )

    # -- the text ------------------------------------------------------

    def test_text_has_limits_and_keeps_its_lines(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        send = lambda body: sam.post("/api/supervisor/social/posts", json={"body": body})
        self.assertEqual(send("   \n ").status_code, 422)
        self.assertEqual(send("x" * 501).status_code, 422)
        self.assertEqual(send("nul\x00").status_code, 422)
        self.assertEqual(send("x" * 500).status_code, 201)
        tidy = send("  first line  \r\n\n\n\nsecond line\n\n").json()
        self.assertEqual(tidy["body"], "first line\n\nsecond line")
        markup = send("<script>alert(1)</script>").json()
        self.assertEqual(markup["body"], "<script>alert(1)</script>")
        post_id = markup["id"]
        reply = lambda body: sam.post(
            f"/api/supervisor/social/posts/{post_id}/replies", json={"body": body}
        )
        self.assertEqual(reply("x" * 301).status_code, 422)
        self.assertEqual(reply("x" * 300).status_code, 201)

    def test_a_day_has_a_ceiling(self):
        from backend.auth import social

        owner, _ = self._owner()
        sam = self._supervisor(owner)
        with mock.patch.object(social, "POSTS_PER_DAY", 2), mock.patch.object(
            social, "REPLIES_PER_DAY", 1
        ):
            made = self._post(sam, "one")
            self._post(sam, "two")
            res = sam.post("/api/supervisor/social/posts", json={"body": "three"})
            self.assertEqual(res.status_code, 422)
            base = f"/api/supervisor/social/posts/{made['id']}/replies"
            self.assertEqual(sam.post(base, json={"body": "a"}).status_code, 201)
            self.assertEqual(sam.post(base, json={"body": "b"}).status_code, 422)

    def test_posting_touches_no_points(self):
        owner, _ = self._owner()
        sam = self._supervisor(owner)
        before = migrate.fetch_all(self.conn, "SELECT * FROM balances ORDER BY account_id")
        self.conn.rollback()
        made = self._post(sam)
        sam.put(f"/api/supervisor/social/posts/{made['id']}/like")
        after = migrate.fetch_all(self.conn, "SELECT * FROM balances ORDER BY account_id")
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
