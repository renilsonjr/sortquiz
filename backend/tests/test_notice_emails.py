"""A notice sent by email: who gets it, when, and never twice. The email
service is a stand-in; nothing leaves."""
import os
import unittest
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import mock
from uuid import uuid4

from fastapi.testclient import TestClient

from backend import email_notices, notice_sender, retention
from backend.auth import email_subscriptions, notice_emails
from backend.db import migrate, pool, settings
from backend.main import create_app

NOON = datetime(2027, 1, 18, 12, tzinfo=timezone.utc)
BROWSER = {"User-Agent": "test/1.0", "Origin": "http://testserver"}
API = "/api/ranked/owner/notice-emails"
BOARD = "/api/ranked/owner/notices"
ON = {
    "SORT_TESTER_EMAIL_NOTICES": "everyone", "SORT_TESTER_RESEND_API_KEY": "re_x",
    "SORT_TESTER_EMAIL_FROM": "Sort Quiz <notices@mail.example.com>",
    "SORT_TESTER_APP_ORIGIN": "http://testserver", "SORT_TESTER_OWNER_EMAIL": "boss@example.com",
    "SORT_TESTER_EMAIL_DAILY_LIMIT": "",
}
DRAFT = {"title": "Monday starts at 5:30 PM", "body": "Tuesday stays.\nBring <gloves>.",
         "audience": "everyone", "kind": "work_schedule"}


class WordsTests(unittest.TestCase):
    SET = email_notices.Settings("re_x", "Quiz <a@b.co>", "https://quiz.test/", None)

    def test_the_owners_words_are_text_and_the_link_is_in_both_versions(self):
        text, html, headers = notice_sender.written(
            self.SET, "work_schedule", "A & <b>", DRAFT["body"], "tok")
        for version in (text, html):
            self.assertEqual(version.count("https://quiz.test/stop-emails/tok"), 2)
            self.assertIn("horario de trabajo", version)
        self.assertIn("Bring <gloves>.", text)
        self.assertIn("A &amp; &lt;b&gt;", html)
        self.assertNotIn("<gloves>", html)
        self.assertEqual(headers, {
            "List-Unsubscribe": "<https://quiz.test/stop-emails/tok>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"})

    def test_every_kind_has_words(self):
        self.assertEqual(set(notice_sender.KIND_WORDS), set(email_subscriptions.KINDS))

    def test_the_limit_is_a_setting_and_a_mistake_keeps_the_safe_one(self):
        for typed, limit in (("", 80), ("500", 500), ("0", 0), ("many", 80), ("-1", 80)):
            with self.subTest(typed), mock.patch.dict(
                    os.environ, {**ON, "SORT_TESTER_EMAIL_DAILY_LIMIT": typed}):
                self.assertEqual(email_notices.settings_from_environment().daily_limit, limit)


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class NoticeEmailTests(unittest.TestCase):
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
        self.now, self.sent, self.answers = NOON, [], {}
        sender = mock.patch("backend.mailer.send", self._deliver)
        sender.start()
        self.addCleanup(sender.stop)
        self.people = 0

    # -- stand-ins ---------------------------------------------------------
    def _deliver(self, key, sender, to, subject, text, *, html=None, headers=None, once=None):
        self.sent.append(SimpleNamespace(to=to, subject=subject, text=text, once=once))
        answer = self.answers.get(to)
        return answer() if callable(answer) else answer

    def _person(self, address, *, kinds=("work_schedule",), supervisor=False, tag=None):
        self.people += 1
        account_id = migrate.fetch_one(
            self.conn,
            "INSERT INTO accounts (id, username, username_lower, tag, supervisor_status)"
            " VALUES (gen_random_uuid(), %s, %s, %s, %s) RETURNING id",
            (f"person_{self.people}", f"person_{self.people}", tag or f"T{self.people:05d}",
             "approved" if supervisor else None))["id"]
        code = email_subscriptions.start(self.conn, account_id, address, now=NOON)
        email_subscriptions.confirm(self.conn, account_id, code, now=NOON)
        email_subscriptions.choose(
            self.conn, account_id, {kind: kind in kinds for kind in email_subscriptions.KINDS})
        self.conn.commit()
        return account_id

    def _queue(self, *, audience="everyone", tags=None):
        notice = migrate.fetch_one(
            self.conn,
            "INSERT INTO supervisor_notices (title, body, audience) VALUES ('Hours', 'x', %s)"
            " RETURNING id, title, body, audience", (audience,))
        notice_emails.queue(self.conn, uuid4(), notice, kind="work_schedule", tags=tags, now=self.now)
        self.conn.commit()
        return notice["id"]

    def _look(self, *, tags=None, limit=80):
        @contextmanager
        def connection():
            yield self.conn
        found = email_notices.Settings("re_x", "Quiz <a@b.co>", "https://quiz.test", tags, limit)
        with mock.patch.object(notice_sender.deps, "CLOCK", SimpleNamespace(now=lambda: self.now)):
            return notice_sender.look(found, connection=connection)

    def _to(self):
        return [one.to for one in self.sent]

    def _counts(self, notice_id):
        self.conn.rollback()
        return notice_emails.counts(self.conn)[str(notice_id)]

    # -- who ---------------------------------------------------------------
    def test_only_who_asked_for_the_kind_and_one_address_gets_one(self):
        self._person("ana@example.com")
        self._person("Ana@Example.com")
        self._person("ben@example.com", kinds=("news",))
        waiting = self._person("cat@example.com")
        migrate.execute(self.conn, "UPDATE accounts SET deleted_at = now() WHERE id = %s", (waiting,))
        forecast = notice_emails.forecast(
            self.conn, kind="work_schedule", audience="everyone", tags=None, limit=80, now=NOON)
        self.assertEqual(forecast, {"people": 1, "today": 1, "later": 0})
        notice = self._queue()
        self.assertEqual(self._look(), 1)
        self.assertEqual(self._to(), ["ana@example.com"])
        self.assertEqual(self._counts(notice), {"sent": 1, "failed": 0, "waiting": 0})
        self._look()
        self.assertEqual(len(self.sent), 1)

    def test_each_kind_reaches_the_people_who_ticked_that_one(self):
        # one person for the first kind, two for the second, and so on
        for number, kind in enumerate(email_subscriptions.NOTICE_KINDS, 1):
            for one in range(number):
                self._person(f"{kind}{one}@example.com", kinds=(kind,))
        found = [notice_emails.forecast(self.conn, kind=kind, audience="everyone", tags=None,
                                        limit=80, now=NOON)["people"]
                 for kind in email_subscriptions.NOTICE_KINDS]
        self.assertEqual(found, [1, 2, 3, 4])

    def test_supervisors_only_is_checked_again_when_it_leaves(self):
        self._person("player@example.com")
        self._person("sam@example.com", supervisor=True)
        gone = self._person("was@example.com", supervisor=True)
        self._queue(audience="supervisors")
        migrate.execute(self.conn, "UPDATE accounts SET supervisor_status = NULL WHERE id = %s", (gone,))
        self._look()
        self.assertEqual(self._to(), ["sam@example.com"])

    def test_a_rehearsal_reaches_only_its_tags(self):
        self._person("in@example.com", tag="AAAAAA")
        self._person("out@example.com", tag="BBBBBB")
        self._queue()
        self._look(tags=frozenset({"AAAAAA"}))
        self.assertEqual(self._to(), ["in@example.com"])

    def test_turning_the_emails_off_a_moment_before_is_respected(self):
        self._person("ana@example.com")
        ben = self._person("ben@example.com")
        notice = self._queue()
        email_subscriptions.forget_account(self.conn, ben)
        self._look()
        self.assertEqual(self._to(), ["ana@example.com"])
        self.assertEqual(self._counts(notice)["waiting"], 0)

    def test_the_link_stops_every_account_with_the_address(self):
        first = self._person("ana@example.com")
        self._person("ANA@example.com")
        self._person("ben@example.com")
        token = migrate.fetch_one(
            self.conn, "SELECT stop_token FROM email_subscriptions WHERE account_id = %s", (first,)
        )["stop_token"]
        email_subscriptions.stop(self.conn, "nobody")
        email_subscriptions.stop(self.conn, token)
        left = migrate.fetch_all(self.conn, "SELECT address FROM email_subscriptions")
        self.assertEqual([row["address"] for row in left], ["ben@example.com"])

    # -- never twice -------------------------------------------------------
    def test_a_stop_before_the_answer_repeats_with_the_same_key(self):
        self._person("ana@example.com")
        notice = self._queue()

        def die():
            raise KeyboardInterrupt
        self.answers["ana@example.com"] = die
        with self.assertRaises(KeyboardInterrupt):
            self._look()
        self.answers.clear()
        self.assertEqual(self._look(), 0, "another process does not send it meanwhile")
        self.now += notice_emails.REST
        self.assertEqual(self._look(), 1)
        self.assertEqual(self.sent[0].once, self.sent[1].once)
        self.assertEqual(self._counts(notice)["sent"], 1)

    def test_past_the_life_of_the_key_it_is_a_failure(self):
        self._person("ana@example.com")
        notice = self._queue()
        self.answers["ana@example.com"] = "TimeoutError"
        self._look()
        self.now += notice_emails.KEY_LASTS + timedelta(minutes=1)
        self.answers.clear()
        self._look()
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self._counts(notice), {"sent": 0, "failed": 1, "waiting": 0})

    # -- failures ----------------------------------------------------------
    def test_a_bad_address_fails_alone_and_a_lost_answer_is_tried_three_times(self):
        self._person("bad@example.com")
        self._person("ok@example.com")
        self.answers["bad@example.com"] = "HTTP 422"
        first = self._queue()
        self.assertEqual(self._look(), 1)
        self.assertEqual(self._counts(first), {"sent": 1, "failed": 1, "waiting": 0})
        self.sent.clear()
        self.answers = {"bad@example.com": "HTTP 500", "ok@example.com": "HTTP 500"}
        self._queue()
        for _ in range(3):
            self._look()
            self._look()
            self.now += notice_emails.REST
        # the first person three times, fifteen minutes apart; then the next
        self.assertEqual(len(self.sent), 4)
        self.assertEqual(self._to()[:3], [self.sent[0].to] * 3)
        self.assertNotEqual(self.sent[3].to, self.sent[0].to)

    def test_no_room_at_the_service_waits_and_is_not_a_try(self):
        self._person("ana@example.com")
        notice = self._queue()
        self.answers["ana@example.com"] = "HTTP 429"
        for _ in range(5):
            self._look()
            self.now += notice_emails.REST
        self.assertEqual(self._counts(notice)["waiting"], 1)
        self.answers.clear()
        self.assertEqual(self._look(), 1)

    # -- the day's limit ---------------------------------------------------
    def test_the_limit_holds_for_a_day_and_the_rest_can_be_cancelled(self):
        for name in "abcde":
            self._person(f"{name}@example.com")
        self.assertEqual(
            notice_emails.forecast(self.conn, kind="work_schedule", audience="everyone",
                                   tags=None, limit=3, now=NOON),
            {"people": 5, "today": 3, "later": 2})
        notice = self._queue()
        self.assertEqual(self._look(limit=3), 3)
        self.assertEqual(self._look(limit=3), 0)
        self.assertEqual(self._counts(notice), {"sent": 3, "failed": 0, "waiting": 2})
        self.now += timedelta(hours=24, minutes=1)
        self.assertEqual(self._look(limit=1), 1)
        notice_emails.cancel(self.conn, notice)
        self.now += timedelta(hours=25)
        self.assertEqual(self._look(limit=3), 0)
        self.assertEqual(len(set(self._to())), 4)

    def test_an_old_notice_does_not_leave_after_a_long_stop(self):
        self._person("ana@example.com")
        self._queue()
        self.now += notice_emails.STALE + timedelta(minutes=1)
        self._look()
        self.assertEqual(self.sent, [])

    # -- forgetting --------------------------------------------------------
    def test_thirty_days_later_nobody_is_named_and_an_account_goes_at_once(self):
        ana = self._person("ana@example.com")
        self._person("ben@example.com")
        self._queue()
        notice_emails.forget_account(self.conn, ana)
        self.assertEqual(notice_emails._count(self.conn, "email_deliveries"), 1)
        retention.sweep(self.conn, clock=SimpleNamespace(now=lambda: NOON + timedelta(days=29)))
        self.assertEqual(notice_emails._count(self.conn, "email_deliveries"), 1)
        retention.sweep(self.conn, clock=SimpleNamespace(now=lambda: NOON + timedelta(days=31)))
        self.assertEqual(notice_emails._count(self.conn, "email_deliveries"), 0)

    # -- over HTTP ---------------------------------------------------------
    def _client(self, username, owner=False):
        client = TestClient(create_app(), headers=BROWSER)
        made = client.post("/api/auth/register", json={"username": username}).json()
        client.post("/api/auth/login", json={"username": username, "login_id": made["login_id"]})
        if owner:
            migrate.execute(self.conn, "UPDATE accounts SET is_owner = true WHERE id = %s",
                            (made["account_id"],))
            self.conn.commit()
            self.assertEqual(client.post(
                "/api/auth/reauthenticate", json={"login_id": made["login_id"]}).status_code, 204)
        return client

    def test_look_test_and_post_once(self):
        self._person("ana@example.com")
        owner = self._client("the_owner", owner=True)
        found = owner.post(f"{API}/preview", json=DRAFT)
        self.assertEqual(found.status_code, 200, found.text)
        found = found.json()
        self.assertEqual((found["people"], found["today"], found["later"], found["limit"]), (1, 1, 0, 80))
        self.assertEqual(found["email"]["body"], DRAFT["body"])
        self.assertEqual(self.sent, [])
        self.assertEqual(owner.post(f"{API}/test", json=DRAFT).status_code, 204)
        self.assertEqual((self.sent[0].to, self.sent[0].subject),
                         ("boss@example.com", "[Test] Monday starts at 5:30 PM"))
        notice = {"title": DRAFT["title"], "body": DRAFT["body"], "audience": "everyone",
                  "email_kind": "work_schedule", "email_ticket": found["ticket"]}
        self.assertEqual(owner.post(BOARD, json=notice).status_code, 201)
        self.assertEqual(owner.post(BOARD, json=notice).json(), {"already_posted": True})
        board = owner.get("/api/supervisor/notices").json()["notices"]
        self.assertEqual(len(board), 1)
        counted = owner.get(API)
        self.assertEqual(counted.json()["counts"], {
            board[0]["id"]: {"sent": 0, "failed": 0, "waiting": 1}})
        self.assertNotIn("ana@example.com", counted.text)
        self.assertEqual(owner.post(f"{API}/{board[0]['id']}/cancel").status_code, 204)
        self.assertEqual(owner.get(API).json()["counts"][board[0]["id"]]["waiting"], 0)

    def test_removing_the_notice_keeps_back_what_has_not_left(self):
        self._person("ana@example.com")
        owner = self._client("the_owner", owner=True)
        ticket = owner.post(f"{API}/preview", json=DRAFT).json()["ticket"]
        made = owner.post(BOARD, json={"title": "x", "audience": "everyone",
                                       "email_kind": "work_schedule", "email_ticket": ticket}).json()
        self.assertEqual(owner.delete(f"{BOARD}/{made['id']}").status_code, 204)
        self._look()
        self.assertEqual(self.sent, [])

    def test_only_the_owner_and_only_while_it_is_on(self):
        player, owner = self._client("a_player"), self._client("the_owner", owner=True)
        calls = (("get", API, None), ("post", f"{API}/preview", DRAFT), ("post", f"{API}/test", DRAFT),
                 ("post", f"{API}/{uuid4()}/cancel", None))
        for method, path, body in calls:
            for client in (player, TestClient(create_app(), headers=BROWSER)):
                with self.subTest(path):
                    how = {"json": body} if body else {}
                    self.assertIn(getattr(client, method)(path, **how).status_code, (401, 403, 404))
        with mock.patch.dict(os.environ, {"SORT_TESTER_EMAIL_NOTICES": ""}):
            self.assertFalse(owner.get(API).json()["available"])
            self.assertEqual(owner.post(f"{API}/preview", json=DRAFT).status_code, 422)
            self.assertEqual(owner.post(BOARD, json={
                "title": "x", "email_kind": "news", "email_ticket": str(uuid4())}).status_code, 422)
            self.assertEqual(owner.post(BOARD, json={"title": "x"}).status_code, 201)
        self.assertEqual(owner.post(BOARD, json={"title": "x", "email_kind": "news"}).status_code, 422)
        self.assertEqual(owner.post(f"{API}/preview", json={**DRAFT, "title": " "}).status_code, 422)
        self.assertEqual(self.sent, [])


if __name__ == "__main__":
    unittest.main()
