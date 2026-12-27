"""The email about a duel challenge: who gets it, and who never does. The
email service is a stand-in; nothing leaves."""
from contextlib import contextmanager
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

from backend import email_notices
from backend.auth import email_subscriptions, notice_emails
from backend.db import migrate
from backend.ranked.clock import system_clock
from backend.tests.test_versus_invites import INVITES
from backend.tests.test_versus_rooms import VersusRoomsTestCase as _Rooms
from backend.versus import invite_emails

KINDS = email_subscriptions.KINDS


class ChallengeEmailTests(_Rooms):
    def setUp(self):
        super().setUp()
        self.ana = self._player("anahost")
        self.bea = self._player("beajoiner")
        self.conn = migrate.connect(self.conninfo)
        self.addCleanup(self.conn.close)
        self.sent, self.answer = [], None
        sender = mock.patch("backend.mailer.send", self._deliver)
        sender.start()
        self.addCleanup(sender.stop)
        self._sign_up("beajoiner", "bea@example.com")
        self._away("beajoiner")

    def _deliver(self, key, sender, to, subject, text, *, html=None, headers=None, once=None):
        self.sent.append(SimpleNamespace(to=to, subject=subject, text=text, html=html, once=once))
        return self.answer

    def _id(self, username):
        return self._one("SELECT id FROM accounts WHERE username = %s", (username,))["id"]

    def _sign_up(self, username, address, *, duels=True):
        now, who = system_clock().now(), self._id(username)
        code = email_subscriptions.start(self.conn, who, address, now=now)
        email_subscriptions.confirm(self.conn, who, code, now=now)
        email_subscriptions.choose(self.conn, who, {**dict.fromkeys(KINDS, False), "duels": duels})
        self.conn.commit()

    def _away(self, username):
        self._sql("UPDATE sessions SET last_seen_at = now() - interval '2 minutes'"
                  " WHERE account_id = %s", (self._id(username),))

    def _ask(self, client, username, **more):
        answer = client.post(INVITES, json={"username": username, "game": "quiz", **more})
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()

    def _look(self, *, tags=None, limit=80):
        @contextmanager
        def connection():
            yield self.conn
        found = email_notices.Settings("re_x", "Quiz <a@b.co>", "https://quiz.test", tags, limit)
        return invite_emails.look(found, connection=connection)

    def test_a_closed_app_gets_one_email_and_never_a_second(self):
        self._ask(self.ana, "beajoiner")
        self.assertEqual((self._look(), self._look()), (1, 0))
        [email] = self.sent
        self.assertEqual((email.to, email.subject), ("bea@example.com", "anahost challenged you"))
        for words in ("A Quiz duel, at ", "A challenge waits 5 minutes.", "anahost te desafió",
                      "https://quiz.test/stop-emails/"):
            self.assertIn(words, email.text)
            self.assertIn(words, email.html)

    def test_a_failed_one_is_not_tried_again(self):
        self.answer = "HTTP 500"
        self._ask(self.ana, "beajoiner")
        self.assertEqual((self._look(), self._look(), len(self.sent)), (0, 0, 1))

    def test_an_open_app_gets_the_card_and_no_email(self):
        self._ask(self.ana, "beajoiner")
        self.bea.get(INVITES)
        self.assertEqual(self._look(), 0)

    def test_never_without_the_tick(self):
        self._sign_up("beajoiner", "bea@example.com", duels=False)
        self._ask(self.ana, "beajoiner")
        self.assertEqual(self._look(), 0)

    def test_never_a_rematch(self):
        self._ask(self.ana, "beajoiner", rematch=True)
        self.assertEqual(self._look(), 0)

    def test_never_when_it_is_already_over(self):
        for how in ("UPDATE versus_rooms SET expires_at = now() - interval '1 second'",
                    "UPDATE versus_rooms SET state = 'closed'",
                    "UPDATE versus_invites SET answer = 'declined'"):
            with self.subTest(how):
                self._ask(self.ana, "beajoiner")
                self._sql(how)
                self.assertEqual(self._look(), 0)

    def test_never_from_a_stopped_player_or_with_challenges_off(self):
        who = {"me": self._id("beajoiner"), "them": self._id("anahost")}
        self._ask(self.ana, "beajoiner")
        self._sql("INSERT INTO versus_invite_stops (account_id, stopped_account_id, created_at)"
                  " VALUES (%(me)s, %(them)s, now())", who)
        self.assertEqual(self._look(), 0)
        self._sql("DELETE FROM versus_invite_stops")
        self._sql("UPDATE accounts SET duel_invites = false WHERE id = %(me)s", who)
        self.assertEqual(self._look(), 0)
        self._sql("UPDATE accounts SET duel_invites = true WHERE id = %(me)s", who)
        self.assertEqual(self._look(), 1)

    def test_a_rehearsal_reaches_only_its_tags(self):
        self._ask(self.ana, "beajoiner")
        self.assertEqual(self._look(tags=frozenset({"nobody-has-this"})), 0)

    def test_three_a_day_for_one_person(self):
        self._ask(self.ana, "beajoiner")
        self._look()
        self._sql("INSERT INTO versus_invites (from_account_id, to_account_id, game, created_at,"
                  " emailed_at) SELECT from_account_id, to_account_id, 'quiz', now(), now()"
                  " FROM versus_invites, generate_series(1, 2)")
        carl = self._player("carlosthird")
        self._ask(carl, "beajoiner")
        self.assertEqual(self._look(), 0)
        self._sql("UPDATE versus_invites SET emailed_at = emailed_at - interval '2 days'"
                  " WHERE emailed_at IS NOT NULL")
        self.assertEqual(self._look(), 1)

    def test_challenges_share_the_limit_and_leave_most_of_it(self):
        self.assertEqual(invite_emails.share(80), 30)
        self._ask(self.ana, "beajoiner")
        self.assertEqual(self._look(limit=2), 0)
        self.assertEqual(self._look(limit=8), 1)
        self.assertEqual(notice_emails.used(self.conn, system_clock().now()), 1)
        self.assertEqual(notice_emails.used(
            self.conn, system_clock().now() + timedelta(days=2)), 0)

    def test_a_page_from_before_duels_keeps_the_choice(self):
        old = dict.fromkeys(email_subscriptions.NOTICE_KINDS, True)
        email_subscriptions.choose(self.conn, self._id("beajoiner"), old)
        now = email_subscriptions.mine(
            self.conn, self._id("beajoiner"), now=system_clock().now())
        self.assertEqual(now["kinds"], dict.fromkeys(KINDS, True))


# The room tests belong to their own module; here they are only the set-up.
for _name in [name for name in dir(_Rooms) if name.startswith("test_")]:
    if _name not in ChallengeEmailTests.__dict__:
        setattr(ChallengeEmailTests, _name, None)
del _Rooms
