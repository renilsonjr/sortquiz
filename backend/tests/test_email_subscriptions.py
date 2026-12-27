"""Who asked for notices by email: the rules, on a real database."""
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from backend.auth import email_subscriptions as subs
from backend.db import migrate, settings

NOON = datetime(2026, 12, 27, 12, tzinfo=timezone.utc)


class AddressTests(unittest.TestCase):
    def test_spaces_around_it_are_dropped(self):
        self.assertEqual(subs.clean_address("  Ana@Example.com "), "Ana@Example.com")

    def test_what_cannot_be_one_address_is_refused(self):
        for typed in ("", "ana", "ana@home", "a@b.co, c@d.co", "a b@c.co", "<a@b.co>",
                      "a@b@c.co", "a@b.co\r\nBcc: c@d.co", "é@b.co", "a" * 250 + "@b.co"):
            with self.subTest(typed), self.assertRaises(subs.SubscriptionError):
                subs.clean_address(typed)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class SubscriptionTests(unittest.TestCase):
    def setUp(self):
        try:
            conninfo, admin = settings.test_database_url(), settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        migrate.reset_scratch_to_head(admin, settings.SCRATCH_DB_NAME)
        self.conn = migrate.connect(conninfo)
        self.addCleanup(self.conn.close)
        self.ana = self._account("ana", "AAAAAA")
        self.ben = self._account("ben", "BBBBBB")

    def _account(self, name, tag):
        return migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (id, username, username_lower, tag)"
            " VALUES (gen_random_uuid(), %s, %s, %s) RETURNING id",
            (name, name, tag),
        )["id"]

    def _row(self, account_id):
        return migrate.fetch_one(
            self.conn, "SELECT * FROM email_subscriptions WHERE account_id = %s", (account_id,))

    def _on(self, account_id, address="ana@example.com"):
        subs.confirm(self.conn, account_id,
                     subs.start(self.conn, account_id, address, now=NOON), now=NOON)

    @staticmethod
    def _wrong(code):
        return f"{(int(code) + 1) % 1_000_000:06d}"

    def test_an_address_counts_only_after_its_code_and_nothing_is_ticked(self):
        code = subs.start(self.conn, self.ana, "ana@example.com", now=NOON)
        self.assertRegex(code, r"\A[0-9]{6}\Z")
        self.assertNotIn(code, str(self._row(self.ana)))
        waiting = subs.mine(self.conn, self.ana, now=NOON)
        self.assertIsNone(waiting["address"])
        self.assertEqual(waiting["waiting"], {"address": "ana@example.com", "expired": False})
        subs.confirm(self.conn, self.ana, f" {code[:3]} {code[3:]} ", now=NOON)
        self.assertEqual(subs.mine(self.conn, self.ana, now=NOON), {
            "address": "ana@example.com", "waiting": None,
            "kinds": {kind: False for kind in subs.KINDS}})

    def test_a_code_lasts_ten_minutes(self):
        code = subs.start(self.conn, self.ana, "ana@example.com", now=NOON)
        late = NOON + timedelta(minutes=10)
        self.assertTrue(subs.mine(self.conn, self.ana, now=late)["waiting"]["expired"])
        with self.assertRaises(subs.SubscriptionError):
            subs.confirm(self.conn, self.ana, code, now=late)

    def test_after_five_wrong_tries_the_right_code_is_refused_too(self):
        code = subs.start(self.conn, self.ana, "ana@example.com", now=NOON)
        for _ in range(5):
            with self.assertRaises(subs.SubscriptionError):
                subs.confirm(self.conn, self.ana, self._wrong(code), now=NOON)
        with self.assertRaises(subs.SubscriptionError):
            subs.confirm(self.conn, self.ana, code, now=NOON)
        self.assertIsNone(self._row(self.ana)["address"])

    def test_a_code_works_only_for_the_account_that_asked(self):
        code = subs.start(self.conn, self.ana, "ana@example.com", now=NOON)
        with self.assertRaises(subs.SubscriptionError):
            subs.confirm(self.conn, self.ben, code, now=NOON)

    def test_two_accounts_may_use_the_same_address(self):
        self._on(self.ana)
        self._on(self.ben)
        self.assertEqual(self._row(self.ben)["address"], "ana@example.com")

    def test_the_old_address_stays_until_the_new_one_is_confirmed(self):
        self._on(self.ana)
        subs.choose(self.conn, self.ana, {**dict.fromkeys(subs.KINDS, False), "news": True})
        before = self._row(self.ana)
        code = subs.start(self.conn, self.ana, "new@example.com", now=NOON)
        self.assertEqual(self._row(self.ana)["address"], "ana@example.com")
        subs.confirm(self.conn, self.ana, code, now=NOON)
        after = self._row(self.ana)
        self.assertEqual((after["address"], after["news"]), ("new@example.com", True))
        self.assertNotEqual(after["stop_token"], before["stop_token"])

    def test_kinds_need_a_confirmed_address_and_all_four_answers(self):
        everything = dict.fromkeys(subs.KINDS, True)
        with self.assertRaises(subs.SubscriptionError):
            subs.choose(self.conn, self.ana, everything)
        self._on(self.ana)
        with self.assertRaises(ValueError):
            subs.choose(self.conn, self.ana, {"news": True})
        subs.choose(self.conn, self.ana, everything)
        self.assertEqual(subs.mine(self.conn, self.ana, now=NOON)["kinds"], everything)

    def test_the_link_stops_one_person_and_leaves_no_address(self):
        self._on(self.ana)
        self._on(self.ben, "ben@example.com")
        subs.stop(self.conn, "not-a-token")
        subs.stop(self.conn, self._row(self.ana)["stop_token"])
        self.assertIsNone(self._row(self.ana))
        self.assertIsNotNone(self._row(self.ben))

    def test_an_unconfirmed_address_is_forgotten_and_a_confirmed_one_stays(self):
        subs.start(self.conn, self.ana, "ana@example.com", now=NOON)
        self._on(self.ben, "ben@example.com")
        subs.start(self.conn, self.ben, "other@example.com", now=NOON)
        for minutes, left in ((69, True), (71, False)):
            clock = SimpleNamespace(now=lambda m=minutes: NOON + timedelta(minutes=m))
            subs.purge_unconfirmed(self.conn, clock=clock)
            self.assertEqual(self._row(self.ana) is not None, left)
        ben = self._row(self.ben)
        self.assertEqual((ben["address"], ben["waiting_address"], ben["code_hash"]),
                         ("ben@example.com", None, None))


if __name__ == "__main__":
    unittest.main()
