"""Asking for emails, over HTTP. Nothing here reaches the email service."""
import os
import re
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import mock

from fastapi.testclient import TestClient

from backend import email_notices, retention
from backend.auth import email_subscriptions
from backend.db import migrate, pool, settings
from backend.main import create_app

BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
API = "/api/email-notices"
ON = {
    "SORT_TESTER_EMAIL_NOTICES": "everyone", "SORT_TESTER_RESEND_API_KEY": "re_x",
    "SORT_TESTER_EMAIL_FROM": "Sort Quiz <notices@mail.example.com>",
    "SORT_TESTER_APP_ORIGIN": "http://testserver",
}
ALL = dict.fromkeys(email_subscriptions.KINDS, True)


class SettingTests(unittest.TestCase):
    def _found(self, **changes):
        with mock.patch.dict(os.environ, {**ON, **changes}):
            return email_notices.settings_from_environment()

    def test_off_unless_everything_is_there(self):
        for name in ON:
            with self.subTest(name):
                self.assertIsNone(self._found(**{name: ""}))

    def test_everyone_or_only_the_tags_named(self):
        self.assertTrue(self._found().allows({"tag": "AAAAAA"}))
        few = self._found(SORT_TESTER_EMAIL_NOTICES="aaaaaa, #BBBBBB")
        self.assertEqual([few.allows({"tag": tag}) for tag in ("AAAAAA", "BBBBBB", "CCCCCC")],
                         [True, True, False])
        self.assertNotIn("re_x", repr(few))


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class RouteTests(unittest.TestCase):
    def setUp(self):
        try:
            conninfo, admin = settings.test_database_url(), settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        environment = mock.patch.dict(os.environ, ON)
        environment.start()
        self.addCleanup(environment.stop)
        pool.close_pool()
        self.addCleanup(pool.close_pool)
        migrate.reset_scratch_to_head(admin, settings.SCRATCH_DB_NAME)
        self.conn = migrate.connect(conninfo)
        self.addCleanup(self.conn.close)
        self.sent, self.failure = [], None
        sender = mock.patch("backend.routers.email_notices.mailer.send", self._deliver)
        sender.start()
        self.addCleanup(sender.stop)
        self.app = create_app()
        self.ana = self._player("ana_sorts")

    def _deliver(self, key, sender, to, subject, text, *, html):
        self.assertIn(re.search(r"\b[0-9]{6}\b", text).group(), html)
        self.sent.append((to, subject, text))
        return self.failure

    def _player(self, username):
        client = TestClient(self.app, headers=BROWSER)
        made = client.post("/api/auth/register", json={"username": username}).json()
        client.login_id, client.account_id = made["login_id"], made["account_id"]
        self.assertEqual(client.post("/api/auth/login", json={
            "username": username, "login_id": made["login_id"]}).status_code, 200)
        return client

    def _ask(self, client, address="ana@example.com"):
        return client.post(f"{API}/code", json={"address": address})

    def _code(self):
        return re.search(r"\b[0-9]{6}\b", self.sent[-1][2]).group()

    def _on(self, client, address="ana@example.com"):
        self.assertEqual(self._ask(client, address).status_code, 200)
        done = client.post(f"{API}/confirm", json={"code": self._code()})
        self.assertEqual(done.status_code, 200, done.text)
        return done.json()

    def _token(self, client):
        self.conn.rollback()
        row = migrate.fetch_one(
            self.conn, "SELECT stop_token FROM email_subscriptions WHERE account_id = %s",
            (client.account_id,))
        return row and row["stop_token"]

    def test_the_whole_way(self):
        self.assertEqual(self.ana.get(API).json(), {
            "available": True, "address": None, "waiting": None,
            "kinds": dict.fromkeys(ALL, False)})
        self.assertEqual(self._on(self.ana)["address"], "ana@example.com")
        self.assertEqual(self.sent[0][0], "ana@example.com")
        self.assertEqual(self.ana.put(f"{API}/kinds", json=ALL).json()["kinds"], ALL)
        self.assertIsNone(self.ana.delete(API).json()["address"])
        self.assertIsNone(self._token(self.ana))

    def test_a_guest_is_refused_everywhere(self):
        guest = TestClient(self.app, headers=BROWSER)
        for method, path, body in (("GET", API, None), ("POST", f"{API}/code", {"address": "a@b.co"}),
                                   ("POST", f"{API}/confirm", {"code": "123456"}),
                                   ("PUT", f"{API}/kinds", ALL), ("DELETE", API, None)):
            with self.subTest(path):
                self.assertEqual(guest.request(method, path, json=body).status_code, 401)
        self.assertEqual(self.sent, [])

    def test_five_wrong_tries_are_counted_across_requests(self):
        self._ask(self.ana)
        right = self._code()
        wrong = f"{(int(right) + 1) % 1_000_000:06d}"
        for _ in range(5):
            self.assertEqual(self.ana.post(f"{API}/confirm", json={"code": wrong}).status_code, 422)
        self.assertEqual(self.ana.post(f"{API}/confirm", json={"code": right}).status_code, 422)

    def test_three_codes_a_day_for_an_account(self):
        for n in range(3):
            self.assertEqual(self._ask(self.ana, f"ana{n}@example.com").status_code, 200)
        self.assertEqual(self._ask(self.ana, "ana4@example.com").status_code, 429)
        self.assertEqual(len(self.sent), 3)

    def test_three_codes_a_day_for_an_address_whoever_asks(self):
        ben = self._player("ben_sorts")
        self._ask(self.ana), self._ask(self.ana), self._ask(ben, "ANA@example.com")
        self.assertEqual(self._ask(ben).status_code, 429)
        self.assertEqual(self._ask(ben, "ben@example.com").status_code, 200)

    def test_an_address_in_use_by_somebody_else_answers_the_same(self):
        ben = self._player("ben_sorts")
        self._on(self.ana)
        self.assertEqual(self._ask(ben).json()["waiting"], {
            "address": "ana@example.com", "expired": False})

    def test_a_failure_to_send_is_said_and_carries_no_address(self):
        self.failure = "HTTP 422"
        answer = self._ask(self.ana)
        self.assertEqual(answer.status_code, 503)
        self.assertNotIn("ana@example.com", answer.text)
        # no code left, so the app does not say one was sent, and it does not
        # use up one of the three of the day
        self.assertIsNone(self.ana.get(API).json()["waiting"])
        self._ask(self.ana), self._ask(self.ana)
        self.failure = None
        self.assertEqual(self._on(self.ana)["address"], "ana@example.com")
        self.failure = "HTTP 500"
        self._ask(self.ana, "new@example.com")
        kept = self.ana.get(API).json()
        self.assertEqual((kept["address"], kept["waiting"]), ("ana@example.com", None))

    def test_switched_off_nobody_can_ask_but_anybody_can_stop(self):
        self._on(self.ana)
        with mock.patch.dict(os.environ, {"SORT_TESTER_EMAIL_NOTICES": ""}):
            self.assertEqual(self._ask(self.ana).status_code, 404)
            self.assertEqual(self.ana.put(f"{API}/kinds", json=ALL).status_code, 404)
            # the row in Settings stays for somebody who still has an address here
            self.assertTrue(self.ana.get(API).json()["available"])
            self.assertFalse(self.ana.delete(API).json()["available"])

    def test_opening_the_link_changes_nothing_and_the_button_stops(self):
        self._on(self.ana)
        link = f"/stop-emails/{self._token(self.ana)}"
        nobody = TestClient(self.app)
        page = nobody.get(link)
        self.assertEqual((page.status_code, page.headers["cache-control"]), (200, "no-store"))
        self.assertIn("Stop the emails?", page.text)
        self.assertNotIn("ana@example.com", page.text)
        self.assertIsNotNone(self._token(self.ana))
        # a mail program's own button: no session, no origin
        done = nobody.post(link, data={"List-Unsubscribe": "One-Click"})
        self.assertEqual(done.status_code, 200)
        self.assertIsNone(self._token(self.ana))

    def test_the_link_says_the_same_for_a_token_that_is_not_real(self):
        self._on(self.ana)
        nobody, wrong = TestClient(self.app), f"/stop-emails/{'x' * 43}"
        real = f"/stop-emails/{self._token(self.ana)}"
        self.assertEqual(nobody.get(wrong).text, nobody.get(real).text)
        self.assertEqual(nobody.post(wrong).text, nobody.post(real).text)

    def test_the_page_speaks_spanish_to_a_spanish_browser(self):
        page = TestClient(self.app).get(
            f"/stop-emails/{'x' * 43}", headers={"Accept-Language": "es-MX,es;q=0.9,en;q=0.8"})
        self.assertIn('<html lang="es">', page.text)
        self.assertIn("¿Dejar de recibir emails?", page.text)

    def test_deleting_the_account_deletes_the_address_at_once(self):
        self._on(self.ana)
        gone = self.ana.post("/api/auth/account/delete", json={
            "login_id": self.ana.login_id, "acknowledge": True})
        self.assertEqual(gone.status_code, 202, gone.text)
        self.assertIsNone(self._token(self.ana))

    def test_the_sweep_forgets_what_was_never_confirmed(self):
        self._ask(self.ana)
        later = datetime.now(timezone.utc) + timedelta(hours=2)
        retention.sweep(self.conn, clock=SimpleNamespace(now=lambda: later))
        self.assertIsNone(self._token(self.ana))


if __name__ == "__main__":
    unittest.main()
