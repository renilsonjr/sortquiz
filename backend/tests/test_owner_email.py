"""The owner's email notices. Nothing here reaches the email service."""
import io
import json
import os
import threading
import unittest
import urllib.error
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from unittest import mock

from fastapi.testclient import TestClient

from backend import owner_email
from backend.auth import owner_news
from backend.db import migrate, pool, settings
from backend.main import create_app

ON = owner_email.Settings("re_test_key", "owner@example.com", app_url="https://play.example.com")
NOON = datetime(2026, 12, 27, 12, tzinfo=timezone.utc)
VARS = (owner_email.KEY_ENV_VAR, owner_email.ADDRESS_ENV_VAR, owner_email.FROM_ENV_VAR)


def logs_on(case):
    """alembic's fileConfig, run by database tests earlier in a full suite,
    turns off every logger that already exists; the app process never runs it."""
    previous = owner_email.logger.disabled
    owner_email.logger.disabled = False
    case.addCleanup(setattr, owner_email.logger, "disabled", previous)


def environment(**values):
    clean = {k: v for k, v in os.environ.items() if k not in VARS}
    return mock.patch.dict(os.environ, {**clean, **values}, clear=True)


class SettingsTests(unittest.TestCase):
    def setUp(self):
        logs_on(self)

    def test_off_by_default_and_off_with_half_or_a_bad_value(self):
        with environment():
            self.assertIsNone(owner_email.settings_from_environment())
        for key, address in (("re_x", ""), ("", "a@b.co"), ("re_x", "not an address"),
                             ("re_x", "a@b.co, c@d.co"), ("re x\n1", "a@b.co")):
            with environment(**{VARS[0]: key, VARS[1]: address}), \
                    self.assertLogs(owner_email.logger, "WARNING") as logged:
                self.assertIsNone(owner_email.settings_from_environment(), (key, address))
            if address:
                self.assertNotIn(address, "".join(logged.output))

    def test_on_with_both_and_neither_is_printed(self):
        with environment(**{VARS[0]: "re_x", VARS[1]: "a@b.co"}):
            found = owner_email.settings_from_environment()
        self.assertEqual((found.key, found.address, found.sender),
                         ("re_x", "a@b.co", owner_email.DEFAULT_FROM))
        self.assertNotIn("re_x", repr(found))
        self.assertNotIn("a@b.co", repr(found))


class MessageTests(unittest.TestCase):
    def test_every_tool_with_a_number_has_words(self):
        self.assertEqual(set(owner_email.WORDS), set(owner_news._COUNTS))

    def test_it_counts_and_says_one_or_many(self):
        subject, text = owner_email.message(
            owner_email.Plan({"accounts": 2, "photos": 1}, {}, False), ON.app_url)
        self.assertEqual(subject, "Sort Quiz: 3 new")
        self.assertEqual(text, "New in Sort Quiz:\n- 1 profile photo to approve\n- 2 new accounts"
                               "\n\nOpen the app to see it: https://play.example.com\n")

    def test_the_first_one_says_the_notices_are_on(self):
        subject, text = owner_email.message(owner_email.Plan({}, {}, True), "")
        self.assertEqual(subject, "Sort Quiz: email notices are on")
        self.assertIn("at most every 15 minutes", text)


class SendTests(unittest.TestCase):
    def setUp(self):
        logs_on(self)

    def _send(self, **how):
        with mock.patch.object(owner_email.urllib.request, "urlopen", **how) as opened:
            return owner_email.send(ON, "subject", "text"), opened

    def test_what_goes_out(self):
        sent, opened = self._send()
        self.assertTrue(sent)
        request = opened.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.resend.com/emails")
        self.assertEqual(request.get_header("Authorization"), "Bearer re_test_key")
        self.assertEqual(json.loads(request.data), {
            "from": owner_email.DEFAULT_FROM, "to": ["owner@example.com"],
            "subject": "subject", "text": "text"})
        self.assertEqual(opened.call_args.kwargs["timeout"], 10)

    def test_a_refusal_or_no_network_is_logged_without_key_or_address(self):
        refusal = urllib.error.HTTPError(
            owner_email.API_URL, 403, "no", {}, io.BytesIO(b"only owner@example.com"))
        for error in (refusal, TimeoutError("re_test_key"), ValueError("owner@example.com")):
            with self.assertLogs(owner_email.logger, "WARNING") as logged:
                self.assertFalse(self._send(side_effect=error)[0])
            said = "".join(logged.output)
            self.assertNotIn("owner@example.com", said)
            self.assertNotIn("re_test_key", said)


class NotifierTests(unittest.TestCase):
    def setUp(self):
        logs_on(self)

    def test_a_failure_does_not_end_the_thread_and_is_said_once(self):
        looks, enough = [], threading.Event()

        def look(_settings):
            looks.append(1)
            if len(looks) >= 3:
                enough.set()
            raise RuntimeError("database away")

        with self.assertLogs(owner_email.logger, "WARNING") as logged:
            notifier = owner_email.Notifier(ON, every=0.001, look=look)
            notifier.start()
            self.assertTrue(enough.wait(5))
            notifier.stop()
        self.assertFalse(notifier._thread.is_alive())
        self.assertEqual(len(logged.output), 1)

    def test_the_server_starts_it_only_when_it_is_set_up(self):
        with mock.patch.object(owner_email, "Notifier") as made:
            with environment(), TestClient(create_app()):
                made.assert_not_called()
            with environment(**{VARS[0]: "re_x", VARS[1]: "a@b.co"}), TestClient(create_app()):
                made.return_value.start.assert_called_once_with()
                made.return_value.stop.assert_not_called()
            made.return_value.stop.assert_called_once_with()


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class TickTests(unittest.TestCase):
    def setUp(self):
        try:
            conninfo, admin = settings.test_database_url(), settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None
        pool.close_pool()
        migrate.reset_scratch_to_head(admin, settings.SCRATCH_DB_NAME)
        self.conn = migrate.connect(conninfo)
        self.addCleanup(self.conn.close)
        self.now = NOON
        self.sent = []
        self.works = True
        clock = mock.patch.object(owner_email.deps, "CLOCK", mock.Mock(now=lambda: self.now))
        clock.start()
        self.addCleanup(clock.stop)

    def _run(self, sql, *params):
        migrate.execute(self.conn, sql, params)
        self.conn.commit()

    def _owner(self):
        self._run("INSERT INTO accounts (id, username, username_lower, tag, is_owner)"
                  " VALUES (gen_random_uuid(), 'the_owner', 'the_owner', 'AAAAAA', true)")

    def _message(self):
        self._run("INSERT INTO recovery_messages (body, created_at) VALUES ('secret words', now())")

    def _tick(self, minutes=0):
        self.now += timedelta(minutes=minutes)

        @contextmanager
        def connection():
            yield self.conn

        def sender(_settings, subject, text):
            self.sent.append((subject, text))
            return self.works

        return owner_email.tick(ON, connection=connection, sender=sender)

    def test_without_an_owner_nothing_is_sent(self):
        self.assertFalse(self._tick())
        self.assertEqual(self.sent, [])

    def test_the_first_look_says_hello_once(self):
        self._owner()
        self.assertTrue(self._tick())
        self.assertFalse(self._tick(60))
        self.assertEqual([subject for subject, _ in self.sent], ["Sort Quiz: email notices are on"])

    def test_new_things_wait_for_the_fifteen_minutes_and_go_together(self):
        self._owner()
        self._tick()
        self._message()
        self.assertFalse(self._tick(1))
        self._message()
        self.assertFalse(self._tick(13))
        self.assertTrue(self._tick(1))
        subject, text = self.sent[-1]
        self.assertEqual(subject, "Sort Quiz: 2 new")
        self.assertIn("- 2 recovery messages", text)
        self.assertNotIn("secret words", text)
        self.assertFalse(self._tick(60), "the same two are not told again")
        self._message()
        self.assertTrue(self._tick(1))
        self.assertEqual(self.sent[-1][0], "Sort Quiz: 1 new")

    def test_what_was_answered_in_time_is_not_sent_and_the_next_one_is(self):
        self._owner()
        self._tick()
        self._message()
        self._tick(1)
        self._run("UPDATE recovery_messages SET resolved_at = now()")
        self.assertFalse(self._tick(30))
        self._message()
        self.assertTrue(self._tick(1))
        self._run("UPDATE recovery_messages SET resolved_at = now()")
        self._tick(1)
        self._message()
        self.assertTrue(self._tick(20))
        self.assertEqual(self.sent[-1][0], "Sort Quiz: 1 new")

    def test_a_failed_send_is_tried_again_fifteen_minutes_later(self):
        self._owner()
        self._message()
        self.works = False
        self.assertFalse(self._tick())
        self.works = True
        self.assertFalse(self._tick(14))
        self.assertEqual(len(self.sent), 1)
        self.assertTrue(self._tick(1))
        self.assertEqual(self.sent[0], self.sent[1])


if __name__ == "__main__":
    unittest.main()
