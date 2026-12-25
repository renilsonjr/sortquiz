"""A player's own photo as their icon: who may send, see and decide."""
import base64
import unittest

from alembic import command
from fastapi.testclient import TestClient

from backend.auth import profile_photos
from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
MINE = "/api/profile-photo"
OWNS = "/api/ranked/owner/profile-photos"


def part(marker, body):
    return bytes((0xFF, marker)) + (len(body) + 2).to_bytes(2, "big") + body


def jpeg(shade=15, size=(256, 256), extra=b""):
    """A real one-colour grey JPEG, small enough to write by hand."""
    width, height = size
    blocks = ((width + 7) // 8) * ((height + 7) // 8)
    # first block: "10" and four bits of brightness, then end of block; the
    # others are the same as the one before
    bits = "10" + f"{shade:04b}" + "0" + "00" * (blocks - 1)
    bits += "1" * (-len(bits) % 8)
    scan = bytes(int(bits[i:i + 8], 2) for i in range(0, len(bits), 8)).replace(b"\xff", b"\xff\x00")
    return (
        b"\xff\xd8" + extra
        + part(0xDB, b"\x00" + bytes([40] * 64))
        + part(0xC0, b"\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x01\x01\x11\x00")
        + part(0xC4, b"\x00" + bytes([1, 1] + [0] * 14) + b"\x00\x04")
        + part(0xC4, b"\x10" + bytes([1] + [0] * 15) + b"\x00")
        + part(0xDA, b"\x01\x01\x00\x00\x3f\x00") + scan + b"\xff\xd9"
    )


def photo(shade=15, **how):
    return base64.b64encode(jpeg(shade, **how)).decode()


class CleanImageTests(unittest.TestCase):
    def clean(self, raw):
        return profile_photos.clean_image(base64.b64encode(raw).decode())

    def test_only_the_picture_is_kept(self):
        hidden = part(0xE1, b"Exif\x00\x00SecretPlace") + part(0xFE, b"SecretNote")
        stored = self.clean(jpeg(extra=hidden) + b"<script>SecretTail</script>")
        self.assertNotIn(b"Secret", stored)
        self.assertEqual(stored, self.clean(jpeg()))
        # cleaning a clean one changes nothing, and the picture parts are whole
        self.assertEqual(self.clean(stored), stored)
        self.assertTrue(stored.endswith(jpeg()[2:]))

    def test_anything_that_is_not_such_a_photo_is_refused(self):
        whole = jpeg()
        bad = {
            "empty": b"", "svg": b"<svg onload=alert(1)>", "png": b"\x89PNG\r\n\x1a\n" + b"0" * 99,
            "gif": b"GIF89a" + b"0" * 99, "start only": b"\xff\xd8", "start and end": b"\xff\xd8\xff\xd9",
            "narrow": jpeg(size=(255, 256)), "huge": jpeg(size=(1024, 1024)),
            "two frames": whole.replace(b"\xff\xc4", whole[whole.index(b"\xff\xc0"):whole.index(b"\xff\xc4")] + b"\xff\xc4", 1),
            "unknown part": jpeg(extra=part(0xC9, b"00")), "junk between": b"\xff\xd8junk" + whole[2:],
            "too many bytes": whole + b"0" * 40_000,
        }
        for name, raw in bad.items():
            with self.subTest(name), self.assertRaises(profile_photos.PhotoError):
                self.clean(raw)
        with self.assertRaises(profile_photos.PhotoError):
            profile_photos.clean_image("%%%")

    def test_a_photo_cut_anywhere_is_refused_and_never_crashes(self):
        whole = jpeg()
        for end in range(len(whole)):
            with self.assertRaises(profile_photos.PhotoError):
                self.clean(whole[:end])


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class ProfilePhotoRouteTests(unittest.TestCase):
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
        self.owner = self._player("the_owner")
        self._sql("UPDATE accounts SET is_owner = true WHERE id = %s", self.owner.account_id)
        self._reauth()
        self.ana = self._player("ana_sorts")
        self.ben = self._player("ben_sorts")

    def _sql(self, statement, *params):
        migrate.execute(self.conn, statement, params)
        self.conn.commit()

    def _player(self, username):
        client = TestClient(self.app, headers=BROWSER)
        body = client.post("/api/auth/register", json={"username": username}).json()
        res = client.post(
            "/api/auth/login", json={"username": username, "login_id": body["login_id"]}
        )
        self.assertEqual(res.status_code, 200, res.text)
        client.login_id, client.account_id = body["login_id"], body["account_id"]
        return client

    def _reauth(self):
        res = self.owner.post(
            "/api/auth/reauthenticate", json={"login_id": self.owner.login_id}
        )
        self.assertEqual(res.status_code, 204, res.text)

    def _send(self, client, shade=15):
        res = client.post(MINE, json={"image": photo(shade)})
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def _decide(self, photo_id, action, client=None):
        return (client or self.owner).post(f"{OWNS}/{photo_id}/{action}")

    def _approved(self, client, shade=15):
        photo_id = self._send(client, shade)["waiting"]
        self.assertEqual(self._decide(photo_id, "approve").status_code, 204)
        return photo_id

    def _avatar(self, client):
        return client.get("/api/auth/me").json()["avatar"]

    def _sees(self, client, photo_id):
        return client.get(f"/api/profile-photos/{photo_id}").status_code

    def test_nobody_else_sees_a_photo_before_the_owner_approves_it(self):
        waiting = self._send(self.ana)["waiting"]
        self.assertIsNone(self._avatar(self.ana))
        self.assertEqual(
            [self._sees(who, waiting) for who in (self.ana, self.owner, self.ben)],
            [200, 200, 404],
        )
        self.assertEqual(self._decide(waiting, "approve").status_code, 204)
        self.assertEqual(self._avatar(self.ana), waiting)
        res = self.ben.get(f"/api/profile-photos/{waiting}")
        self.assertEqual((res.status_code, res.headers["content-type"]), (200, "image/jpeg"))
        self.assertEqual(res.headers["cache-control"], "private, max-age=86400")
        # a visitor with no account sees no photo, and a refusal is not kept
        guest = TestClient(self.app, headers=BROWSER).get(f"/api/profile-photos/{waiting}")
        self.assertEqual((guest.status_code, guest.headers["cache-control"]), (401, "no-store"))

    def test_only_the_owner_decides_and_with_the_code_re_entered(self):
        waiting = self._send(self.ana)["waiting"]
        for action in ("approve", "decline", "remove"):
            self.assertEqual(self._decide(waiting, action, self.ana).status_code, 403)
        self.assertEqual(self.ben.get(OWNS).status_code, 403)
        self._sql("UPDATE sessions SET reauthenticated_at = NULL")
        self.assertEqual(self._decide(waiting, "approve").status_code, 428)
        self.assertIsNone(self._avatar(self.ana))

    def test_a_declined_photo_is_gone_and_the_icon_stays(self):
        first = self._approved(self.ana)
        second = self._send(self.ana, 9)["waiting"]
        self.assertEqual(self._avatar(self.ana), first)
        self.assertEqual(self._decide(second, "decline").status_code, 204)
        self.assertEqual(self._avatar(self.ana), first)
        self.assertEqual(self._sees(self.owner, second), 404)
        self.assertTrue(self.ana.get(MINE).json()["declined"])
        self.assertEqual(self._decide(second, "approve").status_code, 422)

    def test_a_new_photo_takes_the_place_of_the_last(self):
        first = self._approved(self.ana)
        second = self._approved(self.ana, 9)
        self.assertEqual(self._avatar(self.ana), second)
        self.assertEqual(self._sees(self.ben, first), 404)

    def test_the_owner_can_remove_one_in_use(self):
        photo_id = self._approved(self.ana)
        self.assertEqual(self._decide(photo_id, "remove").status_code, 204)
        self.assertIsNone(self._avatar(self.ana))
        self.assertEqual(self._sees(self.ben, photo_id), 404)
        res = self.ana.put("/api/auth/avatar", json={"avatar": photo_id})
        self.assertEqual(res.status_code, 422)

    def test_the_player_changes_between_photo_and_season_1_icon(self):
        self._sql(
            "UPDATE accounts SET avatar = 'fox', legacy_avatar = 'fox' WHERE id = %s",
            self.ana.account_id,
        )
        photo_id = self._approved(self.ana)
        for key in ("fox", photo_id):
            res = self.ana.put("/api/auth/avatar", json={"avatar": key})
            self.assertEqual(res.status_code, 204, res.text)
            self.assertEqual(self._avatar(self.ana), key)
        self.assertEqual(
            self.ben.put("/api/auth/avatar", json={"avatar": photo_id}).status_code, 422
        )
        # deleting the photo while the fox is on leaves the fox on
        self.ana.put("/api/auth/avatar", json={"avatar": "fox"})
        self.assertIsNone(self.ana.delete(MINE).json()["photo"])
        self.assertEqual(self._avatar(self.ana), "fox")

    def test_three_a_day_and_one_waiting(self):
        first = self._send(self.ana)["waiting"]
        second = self._send(self.ana, 9)
        self.assertNotEqual(second["waiting"], first)
        self.assertEqual(self._sees(self.ana, first), 404)
        self.assertIsNone(self.ana.post(f"{MINE}/withdraw").json()["waiting"])
        self.assertEqual(self._send(self.ana)["left_today"], 0)
        res = self.ana.post(MINE, json={"image": photo()})
        self.assertEqual(res.status_code, 422)
        self.assertIn("3 photos a day", res.json()["detail"])
        self._sql("UPDATE profile_photos SET created_at = created_at - interval '25 hours'")
        self._send(self.ana)

    def test_the_owner_s_own_photo_needs_no_answer(self):
        body = self._send(self.owner)
        self.assertIsNone(body["waiting"])
        self.assertEqual(self._avatar(self.owner), body["photo"])

    def test_the_owner_s_list_has_the_waiting_first(self):
        self._approved(self.ana)
        self._send(self.ben)
        rows = self.owner.get(OWNS).json()["photos"]
        self.assertEqual(
            [(row["username"], row["status"]) for row in rows],
            [("ben_sorts", "waiting"), ("ana_sorts", "approved")],
        )

    def test_deleting_the_account_deletes_its_photos(self):
        photo_id = self._approved(self.ana)
        res = self.ana.post(
            "/api/auth/account/delete",
            json={"login_id": self.ana.login_id, "acknowledge": True},
        )
        self.assertEqual(res.status_code, 202, res.text)
        self.assertEqual(self._sees(self.ben, photo_id), 404)
        self.assertEqual(
            migrate.fetch_one(self.conn, "SELECT count(*) AS n FROM profile_photos")["n"], 0
        )

    def test_old_answers_are_purged_and_photos_in_use_are_not(self):
        kept = self._approved(self.ana)
        gone = self._send(self.ben)["waiting"]
        self._decide(gone, "decline")
        self._sql("UPDATE profile_photos SET created_at = created_at - interval '31 days'")
        from backend.ranked.clock import system_clock

        profile_photos.purge_old(self.conn, clock=system_clock())
        rows = migrate.fetch_all(self.conn, "SELECT id FROM profile_photos")
        self.assertEqual([row["id"] for row in rows], [kept])


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class SeasonOneIconMigrationTests(unittest.TestCase):
    def test_each_account_keeps_the_icon_it_was_using(self):
        try:
            admin, conninfo = settings.admin_url(), settings.test_database_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        pool.close_pool()
        migrate.reset_scratch_to_head(admin, settings.SCRATCH_DB_NAME)
        config = migrate._alembic_config(conninfo)
        command.downgrade(config, "0060")
        with migrate.connect(conninfo) as conn:
            for name, tag, icon in (("had_one", "AAA222", "owl"), ("had_none", "BBB333", None)):
                migrate.execute(
                    conn,
                    "INSERT INTO accounts (username, username_lower, tag, avatar)"
                    " VALUES (%s, %s, %s, %s)",
                    (name, name, tag, icon),
                )
            conn.commit()
        command.upgrade(config, "head")
        with migrate.connect(conninfo) as conn:
            rows = migrate.fetch_all(
                conn, "SELECT username, legacy_avatar FROM accounts ORDER BY username"
            )
        self.assertEqual(
            [(row["username"], row["legacy_avatar"]) for row in rows],
            [("had_none", None), ("had_one", "owl")],
        )


if __name__ == "__main__":
    unittest.main()
