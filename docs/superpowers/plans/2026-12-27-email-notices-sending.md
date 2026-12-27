# Email Notices, Sending Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner writes a notice on the board and, if they choose, it also goes by email to the people who asked for that kind.

**Architecture:** Posting the notice writes one row per person in the same transaction; a thread of its own sends them one by one through Resend and writes down each answer. The rules (`auth/notice_emails.py`) never touch the network, and the sender never decides who receives. The owner's screens get one choice on the form, a look at the email before it leaves, and numbers on the board.

**Tech Stack:** FastAPI, psycopg, Postgres, Alembic raw SQL, vanilla ES modules, `node --test`, `unittest`.

**Design:** [email notices](../specs/2026-12-27-email-notices-design.md). **Approved mockup (owner, 2026-12-27):** `mockups/email-notices.html`, screens 5 to 9. Issue: [660](https://github.com/renilsonjr/sortquiz/issues/660). It builds on the [sign-up](2026-12-27-email-notices-signup.md), already merged.

**Not in this plan:** the privacy page, the deletion screens' words, the manual and Decisions 14 and 15 (Task 7 of the sign-up plan, for the launch), and the rehearsal with real people (issue 661).

## Global Constraints

- No log, no error message and no answer to the owner's screens carries an address, a code, a link or the key.
- Only the owner sends. Sending, the test and cancelling ask for the Quiz Code again, like every other owner write.
- Nobody receives the same notice twice. When in doubt, the email is a failure, not a repeat.
- Who receives is asked again at the moment each email leaves: still signed up, still that kind, still a supervisor when the notice is for supervisors.
- At most 80 notices in any 24 hours, from `SORT_TESTER_EMAIL_DAILY_LIMIT`. A typing mistake there keeps 80.
- Editing a notice sends nothing. Removing it keeps back what has not left.
- The owner's text goes as written, always escaped in the HTML version. The fixed parts are in English and Spanish.
- Everything is off while `SORT_TESTER_EMAIL_NOTICES` is empty: the form looks as it does today and nothing leaves.
- Tests use a stand-in for Resend, never a real email.
- Migration is `0065`, after `0064`. The runtime role needs `SELECT, INSERT, UPDATE, DELETE` on `email_sends` and `email_deliveries` before the image. If another change takes 0065 first, renumber this one.

## Choices this plan makes

| Choice | Why |
|---|---|
| One call to Resend per email, not groups of 100 | The design said groups. A group repeated after a crash must be word for word the same, or Resend refuses it (409); if one person turned the emails off in between, the other 99 would fail too. One call each, with the delivery's id as the key, has no such problem, and 80 calls take minutes |
| The whole queue rests 15 minutes after a try without an answer | Resend is probably down for everybody. It also keeps a second server process, during a deploy, from sending the same email |
| 400, 409 and 422 are failures at once; 429 waits and is not a try; the rest is tried three times | The first three will not change by repeating. 429 means nothing was sent |
| A notice older than three days does not leave any more | After a long stop, "we start Monday" must not arrive on Wednesday |
| The look at the email gives a ticket, and posting carries it | Pressing twice, or again after a lost answer, posts and sends once |
| The link to stop turns off every account with that address | Two accounts with one address get one email, so the link in it has to stop both. Today it stops one |
| The preview says "in the next days", not "tomorrow" | With an earlier notice still waiting, it can take more than one day |
| A restore also empties the queue | The restored data would hold emails that already left |
| Ten tests a day | They use the same 100 |

The code below ran on 2026-12-27: the new tests, the related server tests, the whole app suite, and the real app at phone width with a stand-in for Resend, compared with the mockup. The full server suite was not run; CI runs it.

## Files

| File | Responsibility |
|---|---|
| `backend/mailer.py` | also carries an HTML version, headers and a key against repeats |
| `backend/migrations/versions/0065_notice_emails.py` (new) | the two tables |
| `backend/auth/notice_emails.py` (new) | who receives, the limit, the queue, the counts. No network |
| `backend/notice_sender.py` (new) | the email's words; takes from the queue and sends |
| `backend/email_notices.py` | the daily limit setting; `stop_url` moves here |
| `backend/routers/notice_emails.py` (new) | the owner's look, test, counts and cancel |
| `backend/routers/ranked_owner.py` | posting a notice also fills the queue |
| `backend/main.py`, `backend/owner_email.py` | a second thread, for notices |
| `backend/auth/deletion.py`, `backend/retention.py` | forget deliveries |
| `src/noticeEmails.js` (new) | the choice, the look at the email, the numbers |
| `src/ownerScreens.js`, `src/i18n.js`, `index.html` | use it; Spanish; styles |

Each `diff` block can be applied with `git apply`. Run server tests with the scratch database (Postgres on port 5455):

```sh
export SORT_TESTER_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5455/sort_tester_unittest_scratch
PY=/Users/renilsonjr/Sort-Tester-Live/backend/.venv/bin/python
```

---

### Task 1: An email with a page, a link and a key

**Files:** Modify `backend/mailer.py`; Test `backend/tests/test_mailer.py`

**Interfaces:**
- Produces: `mailer.send(key, sender, to, subject, text, *, html=None, headers=None, once=None) -> str | None`. Without the new arguments the request is the same as today.

- [ ] **Step 1: Write the failing test**

```diff
diff --git a/backend/tests/test_mailer.py b/backend/tests/test_mailer.py
index e84a4fe..3e7c54f 100644
--- a/backend/tests/test_mailer.py
+++ b/backend/tests/test_mailer.py
@@ -23,6 +23,15 @@ class SendTests(unittest.TestCase):
             "from": "Quiz <a@b.co>", "to": ["ana@example.com"], "subject": "subject", "text": "text"})
         self.assertEqual(opened.call_args.kwargs["timeout"], 10)
 
+    def test_a_notice_carries_its_page_its_link_and_its_key(self):
+        with mock.patch.object(mailer.urllib.request, "urlopen") as opened:
+            mailer.send("re_key", "a@b.co", "c@d.co", "s", "t", html="<p>t</p>",
+                        headers={"List-Unsubscribe": "<x>"}, once="notice/1")
+        request = opened.call_args.args[0]
+        self.assertEqual(request.get_header("Idempotency-key"), "notice/1")
+        body = json.loads(request.data)
+        self.assertEqual((body["html"], body["headers"]), ("<p>t</p>", {"List-Unsubscribe": "<x>"}))
+
     def test_a_failure_gives_a_reason_without_key_or_address(self):
         refusal = urllib.error.HTTPError(
             mailer.API_URL, 422, "no", {}, io.BytesIO(b"bad ana@example.com"))
```

- [ ] **Step 2: Run it.** `$PY -m unittest backend.tests.test_mailer` fails: `unexpected keyword argument 'html'`.
- [ ] **Step 3: Implement**

```diff
diff --git a/backend/mailer.py b/backend/mailer.py
index d96b16c..a974913 100644
--- a/backend/mailer.py
+++ b/backend/mailer.py
@@ -11,18 +11,24 @@ API_URL = "https://api.resend.com/emails"
 _TIMEOUT_SECONDS = 10
 
 
-def send(key: str, sender: str, to: str, subject: str, text: str) -> str | None:
-    """None when the service accepted the email, else why not."""
+def send(key: str, sender: str, to: str, subject: str, text: str, *, html: str | None = None,
+         headers: dict[str, str] | None = None, once: str | None = None) -> str | None:
+    """None when the service accepted the email, else why not. With *once*,
+    the same email handed over again within a day is not sent again."""
+    email = {"from": sender, "to": [to], "subject": subject, "text": text}
+    if html:
+        email["html"] = html
+    if headers:
+        email["headers"] = headers
     try:
         request = urllib.request.Request(
             API_URL,
-            data=json.dumps(
-                {"from": sender, "to": [to], "subject": subject, "text": text}
-            ).encode(),
+            data=json.dumps(email).encode(),
             headers={
                 "Authorization": f"Bearer {key}",
                 "Content-Type": "application/json",
                 "User-Agent": "sort-quiz",
+                **({"Idempotency-Key": once} if once else {}),
             },
             method="POST",
         )
```

- [ ] **Step 4: Run** `$PY -m unittest backend.tests.test_mailer backend.tests.test_owner_email`. Expected: OK.
- [ ] **Step 5: Commit** `An email can carry a page, a stop link and a key against repeats`.

---

### Task 2: The queue and the sender

**Files:**
- Create: `backend/migrations/versions/0065_notice_emails.py`, `backend/auth/notice_emails.py`, `backend/notice_sender.py`, `backend/tests/test_notice_emails.py`
- Modify: `backend/email_notices.py`, `backend/routers/email_notices.py`, `backend/auth/email_subscriptions.py`, `backend/auth/deletion.py`, `backend/retention.py`, `infra/azure/restore-runbook.md`

**Interfaces:**
- Consumes: `mailer.send` from Task 1; `email_subscriptions.KINDS`.
- Produces, in `notice_emails`: `forecast(conn, *, kind, audience, tags, limit, now) -> {"people", "today", "later"}`, `already_posted(conn, ticket) -> dict | None`, `queue(conn, ticket, notice, *, kind, tags, now)`, `counts(conn) -> {notice_id: {"sent", "failed", "waiting"}}`, `cancel(conn, notice_id)`, `claim`, `finish`, `forget_account(conn, account_id)`, `purge_old(conn, *, clock)`.
- Produces, in `notice_sender`: `parts(kind, title, body) -> dict`, `send(settings, to, subject, *, kind, title, body, token, once=None) -> str | None`, `look(settings) -> int`.
- Produces: `email_notices.Settings.daily_limit`, `email_notices.stop_url(settings, token)`.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_notice_emails.py`

```python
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


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it.** `$PY -m unittest backend.tests.test_notice_emails` fails: `cannot import name 'notice_sender'`.
- [ ] **Step 3: Write the migration** `backend/migrations/versions/0065_notice_emails.py`

```python
"""A notice from the board, sent by email too.

Revision ID: 0065
Revises: 0064
Create Date: 2026-12-27

``email_sends`` is one row per notice sent: the words as they left, so
editing the notice later changes nothing. Its id is the ticket the owner's
preview was given, which is what makes pressing the button twice send once.

``email_deliveries`` is one row per person: the account and what happened,
never the address, which is read at the moment of sending.

Both go thirty days after the notice (backend/auth/notice_emails.py).

Two new tables, so the runtime role needs a GRANT before the image that uses
them is deployed: SELECT, INSERT, UPDATE, DELETE on both.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0065"
down_revision: Union[str, Sequence[str], None] = "0064"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE email_sends (
            id uuid PRIMARY KEY,
            notice_id uuid REFERENCES supervisor_notices (id) ON DELETE SET NULL,
            kind text NOT NULL
                CHECK (kind IN ('work_schedule', 'sort_changes', 'training', 'news')),
            audience text NOT NULL CHECK (audience IN ('supervisors', 'everyone')),
            title text NOT NULL,
            body text NOT NULL,
            created_at timestamptz NOT NULL
        )
        """
    )
    op.execute(
        """
        CREATE TABLE email_deliveries (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            send_id uuid NOT NULL REFERENCES email_sends (id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            state text NOT NULL DEFAULT 'waiting'
                CHECK (state IN ('waiting', 'sent', 'failed', 'dropped')),
            tries integer NOT NULL DEFAULT 0,
            first_tried_at timestamptz,
            next_try_at timestamptz,
            UNIQUE (send_id, account_id)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS email_deliveries")
    op.execute("DROP TABLE IF EXISTS email_sends")
```

- [ ] **Step 4: Write `backend/auth/notice_emails.py`**

```python
"""Who gets a notice by email, and what became of each one.

Nothing here sends: backend/notice_sender.py takes one delivery at a time
from ``claim`` and gives the answer back to ``finish``. Counts are for the
owner; no address is ever returned except to the sender.

Never twice to the same person: the delivery is marked before the call, and
its id goes along as the service's idempotency key, which the service honours
for a day. After that a delivery nobody got an answer for is a failure: a
missing email is better than a repeated one.
"""
from datetime import timedelta

from backend.auth.email_subscriptions import KINDS
from backend.db import migrate

MAX_TRIES = 3
DAY = timedelta(hours=24)
# a delivery is not retried once its key is about to be forgotten
KEY_LASTS = timedelta(hours=23)
# after a try, and until it is answered, the whole queue waits this long
REST = timedelta(minutes=15)
# news this old is not news: it does not leave after a long stop
STALE = timedelta(days=3)
KEEP = timedelta(days=30)
# the service will answer these the same way every time
PERMANENT = ("HTTP 400", "HTTP 409", "HTTP 422")
NO_ROOM = "HTTP 429"

# asked for this kind, may read this audience, and is in the rehearsal if
# there is one. The placeholders: audience, tags, tags.
_WANTS = (
    " s.address IS NOT NULL AND s.{kind} AND a.deleted_at IS NULL"
    " AND (%s = 'everyone' OR a.supervisor_status = 'approved')"
    " AND (%s::text[] IS NULL OR a.tag = ANY(%s::text[]))"
)


def _wants(kind: str, audience: str, tags) -> tuple[str, tuple]:
    if kind not in KINDS:
        raise ValueError("unknown kind")
    named = None if tags is None else sorted(tags)
    return _WANTS.format(kind=kind), (audience, named, named)


def _count(conn, query: str, values=()) -> int:
    return migrate.fetch_one(conn, f"SELECT count(*) AS n FROM {query}", values)["n"]


def _used(conn, now) -> int:
    return _count(conn, "email_deliveries WHERE first_tried_at > %s", (now - DAY,))


def forecast(conn, *, kind: str, audience: str, tags, limit: int, now) -> dict:
    """How many people, and how many of them today."""
    wants, values = _wants(kind, audience, tags)
    people = migrate.fetch_one(
        conn,
        "SELECT count(DISTINCT lower(s.address)) AS n FROM email_subscriptions s"
        " JOIN accounts a ON a.id = s.account_id WHERE" + wants,
        values,
    )["n"]
    ahead = _count(conn, "email_deliveries WHERE state = 'waiting' AND first_tried_at IS NULL")
    today = min(people, max(0, limit - _used(conn, now) - ahead))
    return {"people": people, "today": today, "later": people - today}


def already_posted(conn, ticket) -> dict | None:
    """The send made with this ticket, if there is one. Holds the ticket until
    the transaction ends, so two presses cannot both find none."""
    migrate.fetch_one(
        conn, "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0)) AS held", (str(ticket),)
    )
    return migrate.fetch_one(conn, "SELECT notice_id FROM email_sends WHERE id = %s", (ticket,))


def queue(conn, ticket, notice: dict, *, kind: str, tags, now) -> None:
    """One row per person; two accounts with one address are one person."""
    wants, values = _wants(kind, notice["audience"], tags)
    migrate.execute(
        conn,
        "INSERT INTO email_sends (id, notice_id, kind, audience, title, body, created_at)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (ticket, notice["id"], kind, notice["audience"], notice["title"], notice["body"], now),
    )
    migrate.execute(
        conn,
        "INSERT INTO email_deliveries (send_id, account_id)"
        " SELECT %s, who.account_id FROM (SELECT DISTINCT ON (lower(s.address)) s.account_id"
        " FROM email_subscriptions s JOIN accounts a ON a.id = s.account_id WHERE" + wants
        + " ORDER BY lower(s.address), s.confirmed_at) who",
        (ticket, *values),
    )


def counts(conn) -> dict[str, dict]:
    """For each notice sent by email: how many the service accepted, how many
    failed and how many have not left."""
    rows = migrate.fetch_all(
        conn,
        "SELECT s.notice_id, count(d.id) FILTER (WHERE d.state = 'sent') AS sent,"
        " count(d.id) FILTER (WHERE d.state = 'failed') AS failed,"
        " count(d.id) FILTER (WHERE d.state = 'waiting') AS waiting"
        " FROM email_sends s LEFT JOIN email_deliveries d ON d.send_id = s.id"
        " WHERE s.notice_id IS NOT NULL GROUP BY s.notice_id",
    )
    return {str(row.pop("notice_id")): dict(row) for row in rows}


def cancel(conn, notice_id) -> None:
    """What has not left stays. One already on its way still counts as sent."""
    migrate.execute(
        conn,
        "UPDATE email_deliveries SET state = 'dropped' WHERE state = 'waiting'"
        " AND send_id IN (SELECT id FROM email_sends WHERE notice_id = %s)",
        (notice_id,),
    )


def claim(conn, *, tags, limit: int, now) -> dict | None:
    """The next email to send, marked as tried, or None. Commit before sending."""
    migrate.execute(
        conn,
        "UPDATE email_deliveries SET state = 'failed' WHERE state = 'waiting'"
        " AND (first_tried_at < %s OR (tries >= %s AND next_try_at <= %s))",
        (now - KEY_LASTS, MAX_TRIES, now),
    )
    migrate.execute(
        conn,
        "UPDATE email_deliveries d SET state = 'dropped' FROM email_sends s"
        " WHERE s.id = d.send_id AND d.state = 'waiting' AND s.created_at < %s",
        (now - STALE,),
    )
    # one try without an answer yet, or one that failed: nobody else goes now.
    # It also keeps a second server process from sending the same email.
    if _count(conn, "email_deliveries WHERE state = 'waiting' AND next_try_at > %s", (now,)):
        return None
    full = _used(conn, now) >= limit
    while True:
        row = migrate.fetch_one(
            conn,
            "SELECT d.id, d.send_id, d.account_id, s.kind, s.audience, s.title, s.body"
            " FROM email_deliveries d JOIN email_sends s ON s.id = d.send_id"
            " WHERE d.state = 'waiting'" + (" AND d.first_tried_at IS NOT NULL" if full else "")
            + " ORDER BY d.first_tried_at NULLS LAST, s.created_at, d.id"
            " LIMIT 1 FOR UPDATE OF d SKIP LOCKED",
        )
        if row is None:
            return None
        wants, values = _wants(row["kind"], row["audience"], tags)
        # asked again now: somebody may have turned the emails off, or stopped
        # being a supervisor, or taken an address this notice already went to
        person = migrate.fetch_one(
            conn,
            "SELECT s.address, s.stop_token FROM email_subscriptions s"
            " JOIN accounts a ON a.id = s.account_id WHERE" + wants
            + " AND s.account_id = %s AND NOT EXISTS (SELECT 1 FROM email_deliveries other"
            " JOIN email_subscriptions o ON o.account_id = other.account_id"
            " WHERE other.send_id = %s AND other.state = 'sent'"
            " AND lower(o.address) = lower(s.address))",
            (*values, row["account_id"], row["send_id"]),
        )
        if person is None:
            migrate.execute(
                conn, "UPDATE email_deliveries SET state = 'dropped' WHERE id = %s", (row["id"],)
            )
            continue
        tried = migrate.fetch_one(
            conn,
            "UPDATE email_deliveries SET tries = tries + 1, next_try_at = %s,"
            " first_tried_at = COALESCE(first_tried_at, %s) WHERE id = %s RETURNING tries",
            (now + REST, now, row["id"]),
        )
        return {**row, **person, "tries": tried["tries"]}


def finish(conn, delivery: dict, reason: str | None) -> bool:
    """Write down the answer. True when the next one may go right away."""
    if reason is None:
        # true even if it was cancelled in the meantime: it did leave
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET state = 'sent', next_try_at = NULL WHERE id = %s",
            (delivery["id"],),
        )
        return True
    if reason == NO_ROOM:
        # refused before anything was sent, so this was not a try
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET tries = tries - 1,"
            " first_tried_at = CASE WHEN tries = 1 THEN NULL ELSE first_tried_at END"
            " WHERE id = %s AND state = 'waiting'",
            (delivery["id"],),
        )
        return False
    permanent = reason in PERMANENT
    if permanent or delivery["tries"] >= MAX_TRIES:
        migrate.execute(
            conn,
            "UPDATE email_deliveries SET state = 'failed' WHERE id = %s AND state = 'waiting'",
            (delivery["id"],),
        )
    return permanent


def forget_account(conn, account_id) -> None:
    migrate.execute(conn, "DELETE FROM email_deliveries WHERE account_id = %s", (account_id,))


def purge_old(conn, *, clock) -> None:
    migrate.execute(conn, "DELETE FROM email_sends WHERE created_at < %s", (clock.now() - KEEP,))
```

- [ ] **Step 5: Write `backend/notice_sender.py`**

```python
"""The words of a notice sent by email, and the thread that sends them.

The owner's text goes as it was written. What is around it (why the person
gets it, the link to stop) is in English and Spanish.
"""
import logging
from html import escape

from backend import email_notices, mailer
from backend.auth import notice_emails
from backend.routers import deps

logger = logging.getLogger(__name__)

# enough for a day's limit in a few minutes, and never a long hold
PER_LOOK = 20
TOP = "Sort Quiz · Saddle Brook · Twilight"
BUTTON = "Open Sort Quiz"
KIND_WORDS = {
    "work_schedule": ("Work schedule", "horario de trabajo"),
    "sort_changes": ("Sort changes", "cambios del sort"),
    "training": ("Training & Quiz Cup", "práctica y Quiz Cup"),
    "news": ("News", "novedades"),
}


def parts(kind: str, title: str, body: str) -> dict:
    """The email in pieces, plain text: the owner's preview draws the same."""
    english, spanish = KIND_WORDS[kind]
    return {
        "top": TOP, "title": title, "body": body, "button": BUTTON,
        "why": [
            {"lang": "en", "stop": "Stop the emails",
             "text": f"You get this because you asked for {english} emails in Sort Quiz."},
            {"lang": "es", "stop": "Dejar de recibirlos",
             "text": f"Recibes este email porque pediste los avisos de {spanish} en Sort Quiz."},
        ],
    }


def written(settings: email_notices.Settings, kind: str, title: str, body: str, token: str):
    """(text, html, headers) of one email."""
    say = parts(kind, title, body)
    app, stop = settings.app_url.rstrip("/"), email_notices.stop_url(settings, token)
    text = "\n\n".join(filter(None, [
        say["top"], title, body, f"{say['button']}: {app}", "--",
        *(f"{why['text']}\n{why['stop']}: {stop}" for why in say["why"]),
    ])) + "\n"
    paragraph = (
        f'<p style="margin:0 0 18px;font-size:16px;line-height:1.5;white-space:pre-line">'
        f"{escape(body)}</p>" if body else ""
    )
    reasons = "".join(
        f'<p lang="{why["lang"]}" style="margin:0 0 8px;color:#6b5945;font-size:12.5px;line-height:1.45">'
        f'{escape(why["text"])} <a href="{escape(stop)}" style="color:#6b5945;font-weight:700">'
        f'{escape(why["stop"])}</a></p>'
        for why in say["why"]
    )
    html = (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="color-scheme" content="light"></head>'
        '<body style="margin:0;background:#ffffff">'
        '<div style="max-width:560px;margin:0 auto;padding:20px 18px;background:#ffffff;'
        'color:#2b1c10;font-family:Inter,-apple-system,Segoe UI,Arial,sans-serif">'
        f'<p style="margin:0 0 14px;color:#7a6650;font-size:12.5px;font-weight:600">{escape(say["top"])}</p>'
        f'<h1 style="margin:0 0 10px;font-size:22px;line-height:1.2">{escape(title)}</h1>{paragraph}'
        f'<a href="{escape(app)}" style="display:inline-block;padding:12px 20px;border-radius:10px;'
        f'background:#38261b;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none">'
        f'{escape(say["button"])}</a>'
        f'<div style="margin-top:22px;padding-top:14px;border-top:1px solid #e8ddcc">{reasons}</div>'
        "</div></body></html>"
    )
    # the mail program's own button: one press, a POST to the same link
    headers = {
        "List-Unsubscribe": f"<{stop}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    return text, html, headers


def send(settings: email_notices.Settings, to: str, subject: str, *, kind: str, title: str,
         body: str, token: str, once: str | None = None) -> str | None:
    text, html, headers = written(settings, kind, title, body, token)
    return mailer.send(settings.key, settings.sender, to, subject, text,
                       html=html, headers=headers, once=once)


def look(settings: email_notices.Settings, *, connection=deps.db_connection) -> int:
    """Send what may go now, one at a time. The database connection is given
    back while each email is on its way. Returns how many were accepted."""
    accepted = 0
    for _ in range(PER_LOOK):
        with connection() as conn:
            one = notice_emails.claim(
                conn, tags=settings.tags, limit=settings.daily_limit, now=deps.CLOCK.now()
            )
            conn.commit()
        if one is None:
            break
        reason = send(settings, one["address"], one["title"], kind=one["kind"], title=one["title"],
                      body=one["body"], token=one["stop_token"], once=f"notice/{one['id']}")
        with connection() as conn:
            go_on = notice_emails.finish(conn, one, reason)
            conn.commit()
        if reason:
            logger.warning("notice email not sent: %s", reason)
        else:
            accepted += 1
        if not go_on:
            break
    return accepted
```

- [ ] **Step 6: The limit, the stop link, the forgetting and the restore step**

```diff
diff --git a/backend/auth/deletion.py b/backend/auth/deletion.py
index 6a2728b..1573e35 100644
--- a/backend/auth/deletion.py
+++ b/backend/auth/deletion.py
@@ -13,7 +13,7 @@ backups and outside providers, which do not exist yet (#13, #41).
 from datetime import datetime, timezone
 
 from backend.auth.owner import is_active_owner
-from backend.auth import deletion_list, email_subscriptions, profile_photos
+from backend.auth import deletion_list, email_subscriptions, notice_emails, profile_photos
 from backend.auth.credentials import normalize_login_id, verify_login_id
 from backend.db import migrate
 from backend.handler import best_scores as handler_best_scores
@@ -125,6 +125,7 @@ def _apply(conn, account_id, now) -> None:
         profile_photos.forget_account(conn, account_id)
         # and the email address, if it gave one
         email_subscriptions.forget_account(conn, account_id)
+        notice_emails.forget_account(conn, account_id)
         # and what it answered about the app
         feedback_answers.forget_account(conn, account_id)
         link = migrate.fetch_one(
diff --git a/backend/auth/email_subscriptions.py b/backend/auth/email_subscriptions.py
index 3d24ac5..d09489f 100644
--- a/backend/auth/email_subscriptions.py
+++ b/backend/auth/email_subscriptions.py
@@ -145,8 +145,15 @@ def forget_account(conn, account_id) -> None:
 
 
 def stop(conn, token: str) -> None:
-    """The link in an email. Says nothing about whether the token was real."""
-    migrate.execute(conn, "DELETE FROM email_subscriptions WHERE stop_token = %s", (token,))
+    """The link in an email. Says nothing about whether the token was real.
+    Two accounts may share an address and get one email, so the link stops
+    every account that uses it: the page promises no more emails."""
+    migrate.execute(
+        conn,
+        "DELETE FROM email_subscriptions WHERE stop_token = %s OR lower(address) ="
+        " (SELECT lower(address) FROM email_subscriptions WHERE stop_token = %s)",
+        (token, token),
+    )
 
 
 def purge_unconfirmed(conn, *, clock) -> None:
diff --git a/backend/email_notices.py b/backend/email_notices.py
index ece3f7c..8a5659c 100644
--- a/backend/email_notices.py
+++ b/backend/email_notices.py
@@ -7,12 +7,17 @@ service's own sender reaches only the owner) and the app's public address,
 which the link to stop is made of.
 """
 import os
+import re
 from dataclasses import dataclass, field
 
 from backend.owner_email import FROM_ENV_VAR, KEY_ENV_VAR
 
 WHO_ENV_VAR = "SORT_TESTER_EMAIL_NOTICES"
 EVERYONE = "everyone"
+# how many notices may leave in any 24 hours. The service's free plan has 100
+# a day; the rest is for codes and for the owner's own notices.
+LIMIT_ENV_VAR = "SORT_TESTER_EMAIL_DAILY_LIMIT"
+DEFAULT_LIMIT = 80
 
 CODE_SUBJECT = "Your Sort Quiz code"
 CODE_TEXT = """\
@@ -33,6 +38,7 @@ class Settings:
     app_url: str
     # None is everyone
     tags: frozenset[str] | None
+    daily_limit: int = DEFAULT_LIMIT
 
     def allows(self, account: dict) -> bool:
         return self.tags is None or account["tag"] in self.tags
@@ -48,4 +54,11 @@ def settings_from_environment() -> Settings | None:
     tags = None if who.lower() == EVERYONE else frozenset(
         tag.strip().lstrip("#").upper() for tag in who.split(",") if tag.strip()
     )
-    return Settings(key, sender, app_url, tags)
+    typed = os.environ.get(LIMIT_ENV_VAR, "").strip()
+    # a typing mistake keeps the safe number
+    limit = int(typed) if re.fullmatch(r"[0-9]{1,6}", typed) else DEFAULT_LIMIT
+    return Settings(key, sender, app_url, tags, limit)
+
+
+def stop_url(settings: Settings, token: str) -> str:
+    return f"{settings.app_url.rstrip('/')}/stop-emails/{token}"
diff --git a/backend/retention.py b/backend/retention.py
index f040128..db1392b 100644
--- a/backend/retention.py
+++ b/backend/retention.py
@@ -11,6 +11,7 @@ from backend.auth import (
     email_subscriptions,
     employee_check,
     new_hires,
+    notice_emails,
     profile_photos,
     recovery_messages,
     sessions,
@@ -55,4 +56,6 @@ def sweep(conn, *, clock) -> None:
     profile_photos.purge_old(conn, clock=clock)
     # an email address nobody confirmed goes an hour after its code expires
     email_subscriptions.purge_unconfirmed(conn, clock=clock)
+    # and who a notice was emailed to, thirty days after it was posted
+    notice_emails.purge_old(conn, clock=clock)
     conn.commit()
diff --git a/backend/routers/email_notices.py b/backend/routers/email_notices.py
index e702e8e..b52a43e 100644
--- a/backend/routers/email_notices.py
+++ b/backend/routers/email_notices.py
@@ -170,10 +170,6 @@ button:focus-visible{{outline:3px solid var(--ink);outline-offset:3px}}
 </html>"""
 
 
-def stop_url(settings: email_notices.Settings, token: str) -> str:
-    return f"{settings.app_url.rstrip('/')}/stop-emails/{token}"
-
-
 def _stop_page(request: Request, *, done: bool) -> HTMLResponse:
     first = request.headers.get("accept-language", "").strip().lower()
     lang = "es" if first.startswith("es") else "en"
diff --git a/infra/azure/restore-runbook.md b/infra/azure/restore-runbook.md
index 5348d1b..169336a 100644
--- a/infra/azure/restore-runbook.md
+++ b/infra/azure/restore-runbook.md
@@ -160,6 +160,17 @@ Every id from the list must appear under `purged`, and `pending_purge_left`
 must be `0`. Extra ids are accounts that were already pending at the restore
 point; purging them is correct.
 
+Then empty the queue of notices sent by email. One that left after the restore
+point is waiting again in the restored data and would go out twice:
+
+```sh
+psql -X -v ON_ERROR_STOP=1 -c "DELETE FROM email_sends" \
+  -c "SELECT count(*) AS deliveries_left FROM email_deliveries"
+```
+
+`deliveries_left` must be `0`. The notices stay on the board; only their email
+counts are gone.
+
 Then turn every email notice off. Somebody who had turned them off after the
 restore point is back on the list, and nothing outside the database says who:
 
```

- [ ] **Step 7: Run** `$PY -m unittest backend.tests.test_notice_emails backend.tests.test_email_subscriptions backend.tests.test_email_notice_routes backend.tests.test_db_migration backend.tests.test_docs_hygiene`. Expected: OK.
- [ ] **Step 8: Commit** `Notices by email: the queue and the sender`.

---

### Task 3: The owner's routes and the thread

**Files:**
- Create: `backend/routers/notice_emails.py`
- Modify: `backend/routers/ranked_owner.py`, `backend/auth/notices.py`, `backend/main.py`, `backend/owner_email.py`, `infra/azure/container-apps-app.md`, `backend/tests/test_notice_emails.py`

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces, all for the owner only, under `/api/ranked/owner/notice-emails`:
  - `GET` answers `{"available": bool, "counts": {notice_id: {"sent", "failed", "waiting"}}}`
  - `POST /preview` with `{title, body, audience, kind}` answers `{"people", "today", "later", "limit", "email": {"top", "title", "body", "button", "why": [{"lang", "text", "stop"}]}, "ticket"}`
  - `POST /test` with the same body: 204, or 422, 429, 503 with a sentence
  - `POST /{notice_id}/cancel`: 204
- Produces: `POST /api/ranked/owner/notices` also takes `email_kind` and `email_ticket`, both or neither. A repeated ticket answers `{"already_posted": true}`.

- [ ] **Step 1: Write the failing tests.** In `backend/tests/test_notice_emails.py`, before `if __name__ == "__main__":`

```python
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
```

- [ ] **Step 2: Run it.** `$PY -m unittest backend.tests.test_notice_emails` fails with 404 on `/preview`.
- [ ] **Step 3: Write `backend/routers/notice_emails.py`**

```python
"""The owner sends a notice by email too: what the screens ask before and
after. Posting itself is POST /api/ranked/owner/notices. The rules live in
backend/auth/notice_emails.py; the words in backend/notice_sender.py."""
import logging
import secrets
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from backend import email_notices, notice_sender, owner_email
from backend.auth import notice_emails, notices
from backend.routers import deps
from backend.routers.deps import (
    current_account, get_plain_db, require_owner, require_recent_reauth, unprocessable,
)
from backend.routers.supervisor import notice_refusal
from backend.text_input import PlainText

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/ranked/owner/notice-emails", tags=["email notices"])

EMAILS_OFF = "Sending by email is off."
NO_ADDRESS = "The server does not have your email address."
TOO_MANY = "That is enough tests for one day."
NOT_SENT = "The email could not be sent. Try again in a few minutes."
Kind = Literal["work_schedule", "sort_changes", "training", "news"]


class Draft(BaseModel):
    title: PlainText
    body: PlainText = ""
    audience: str
    kind: Kind


def settings_or_refuse() -> email_notices.Settings:
    found = email_notices.settings_from_environment()
    if found is None:
        raise unprocessable(EMAILS_OFF)
    return found


def _checked(draft: Draft) -> tuple[str, str, str]:
    try:
        return notices.checked(draft.title, draft.body, draft.audience)
    except notices.NoticeError as error:
        raise notice_refusal(error) from None


@router.get("")
def overview(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    return {
        "available": email_notices.settings_from_environment() is not None,
        "counts": notice_emails.counts(conn),
    }


@router.post("/preview")
def preview(draft: Draft, account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    settings = settings_or_refuse()
    title, body, audience = _checked(draft)
    return {
        **notice_emails.forecast(
            conn, kind=draft.kind, audience=audience, tags=settings.tags,
            limit=settings.daily_limit, now=deps.CLOCK.now(),
        ),
        "limit": settings.daily_limit,
        "email": notice_sender.parts(draft.kind, title, body),
        # posting with it twice posts and sends once
        "ticket": str(uuid4()),
    }


@router.post("/test", status_code=status.HTTP_204_NO_CONTENT)
def send_test(request: Request, draft: Draft, account: dict = Depends(current_account)):
    require_owner(account)
    settings = settings_or_refuse()
    title, body, _audience = _checked(draft)
    with deps.db_connection() as conn:
        require_recent_reauth(request, conn)
    owner = owner_email.settings_from_environment()
    if owner is None:
        raise unprocessable(NO_ADDRESS)
    limiter = request.app.state.email_test_limiter
    if not limiter.reserve("owner"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=TOO_MANY)
    # a link that belongs to nobody: pressing it in a test turns nothing off
    reason = notice_sender.send(settings, owner.address, f"[Test] {title}", kind=draft.kind,
                                title=title, body=body, token=secrets.token_urlsafe(32))
    if reason:
        limiter.release("owner")
        logger.warning("test email not sent: %s", reason)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_SENT)


@router.post("/{notice_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel(request: Request, notice_id: UUID, account: dict = Depends(current_account),
           conn=Depends(get_plain_db)):
    require_owner(account)
    require_recent_reauth(request, conn)
    notice_emails.cancel(conn, notice_id)
    conn.commit()
```

- [ ] **Step 4: Posting, the thread and the setup guide**

```diff
diff --git a/backend/auth/notices.py b/backend/auth/notices.py
index ba6b192..bc4e6f0 100644
--- a/backend/auth/notices.py
+++ b/backend/auth/notices.py
@@ -59,6 +59,11 @@ def _audience(value: str) -> str:
     return value
 
 
+def checked(title: str, body: str, audience: str) -> tuple[str, str, str]:
+    """What the board would keep of a notice, before it is posted."""
+    return (*_clean(title, body), _audience(audience))
+
+
 _COLUMNS = "id, title, body, pinned, audience, created_at, updated_at"
 
 
diff --git a/backend/main.py b/backend/main.py
index 03c641f..6942fc7 100644
--- a/backend/main.py
+++ b/backend/main.py
@@ -13,7 +13,7 @@ from fastapi.staticfiles import StaticFiles
 import psycopg
 from psycopg_pool import PoolTimeout
 
-from backend import http_hardening, origin_guard, owner_email
+from backend import email_notices, http_hardening, notice_sender, origin_guard, owner_email
 from backend.db import settings as db_settings
 from backend.db.entra_token import TokenUnavailable
 from backend.auth import deletion_list, settings as auth_settings
@@ -23,7 +23,7 @@ from backend.sweep_interval import SweepInterval
 from backend.ranked import engine as ranked_engine
 from backend.routers import (
     auth, chart_changes as chart_changes_router, email_notices as email_notices_router,
-    feedback as feedback_router,
+    feedback as feedback_router, notice_emails as notice_emails_router,
     handler as handler_router, loader as loader_router,
     owner_news as owner_news_router, profile_photos as profile_photos_router, ranked, ranked_owner, ranked_season,
     ranked_support, recovery_messages as recovery_messages_router,
@@ -84,13 +84,18 @@ def create_app() -> FastAPI:
         # really running claims to have started.
         ranked_engine.set_process_started_at(datetime.now(timezone.utc))
         email_settings = owner_email.settings_from_environment()
-        notifier = owner_email.Notifier(email_settings) if email_settings else None
-        if notifier:
+        notifiers = [owner_email.Notifier(email_settings)] if email_settings else []
+        # a thread of its own, so a long notice never holds the owner's news
+        notice_settings = email_notices.settings_from_environment()
+        if notice_settings:
+            notifiers.append(owner_email.Notifier(
+                notice_settings, look=notice_sender.look, name="notice email"))
+        for notifier in notifiers:
             notifier.start()
         try:
             yield
         finally:
-            if notifier:
+            for notifier in notifiers:
                 notifier.stop()
             ranked_engine.set_process_started_at(None)
 
@@ -120,6 +125,9 @@ def create_app() -> FastAPI:
         max_attempts=3, window_seconds=86400.0)
     application.state.email_code_total = AddressAttemptLimiter(
         max_attempts=60, window_seconds=86400.0)
+    # tests of a notice, to the owner only; they use the same hundred
+    application.state.email_test_limiter = AddressAttemptLimiter(
+        max_attempts=10, window_seconds=86400.0)
 
     app_origin = os.environ.get("SORT_TESTER_APP_ORIGIN", "").strip()
 
@@ -179,6 +187,7 @@ def create_app() -> FastAPI:
     application.include_router(profile_photos_router.router)
     application.include_router(owner_news_router.router)
     application.include_router(email_notices_router.router)
+    application.include_router(notice_emails_router.router)
 
     @application.exception_handler(TokenUnavailable)
     @application.exception_handler(PoolTimeout)
diff --git a/backend/owner_email.py b/backend/owner_email.py
index a745d58..d2532ea 100644
--- a/backend/owner_email.py
+++ b/backend/owner_email.py
@@ -167,12 +167,14 @@ def tick(settings: Settings, *, connection=deps.db_connection, sender=send) -> b
 class Notifier:
     """The thread. Started and stopped with the server."""
 
-    def __init__(self, settings: Settings, *, every: float = EVERY_SECONDS, look=tick):
+    def __init__(self, settings: Settings, *, every: float = EVERY_SECONDS, look=tick,
+                 name: str = "owner email"):
         self._settings = settings
         self._every = every
         self._look = look
+        self._name = name
         self._stop = threading.Event()
-        self._thread = threading.Thread(target=self._run, name="owner-email", daemon=True)
+        self._thread = threading.Thread(target=self._run, name=name.replace(" ", "-"), daemon=True)
 
     def start(self) -> None:
         self._thread.start()
@@ -190,5 +192,5 @@ class Notifier:
             except Exception as error:  # noqa: BLE001 - the thread outlives any one failure
                 # once, not every minute, while the same trouble lasts
                 if not failing:
-                    logger.warning("owner email check failed: %s", type(error).__name__)
+                    logger.warning("%s check failed: %s", self._name, type(error).__name__)
                 failing = True
diff --git a/backend/routers/ranked_owner.py b/backend/routers/ranked_owner.py
index 9f1fd47..d0bb897 100644
--- a/backend/routers/ranked_owner.py
+++ b/backend/routers/ranked_owner.py
@@ -12,7 +12,7 @@ from uuid import UUID
 from fastapi import APIRouter, Depends, HTTPException, Request, status
 from pydantic import BaseModel
 
-from backend.auth import eligibility, notices, recovery, recovery_messages, supervisors, test_results
+from backend.auth import eligibility, notice_emails, notices, recovery, recovery_messages, supervisors, test_results
 from backend.auth import deletion as account_deletion
 from backend.auth.deletion_list import DeletionListUnavailable
 from backend.auth.username_filter import is_blocked
@@ -27,6 +27,7 @@ from backend.ranked import seasons
 from backend.ranked import tiebreaks as ranked_tiebreaks
 from backend.ranked import flags as ranked_flags
 from backend.ranked import group_report as ranked_group_report
+from backend.routers.notice_emails import Kind, settings_or_refuse
 from backend.routers.supervisor import notice_json, notice_refusal, result_json, result_refusal
 from backend.text_input import PlainText
 
@@ -239,6 +240,12 @@ class NoticeRequest(BaseModel):
     audience: str = "supervisors"
 
 
+class NewNoticeRequest(NoticeRequest):
+    # both, to send it by email too: the kind, and the ticket the preview gave
+    email_kind: Kind | None = None
+    email_ticket: UUID | None = None
+
+
 def _notice_uuid(notice_id: str) -> UUID:
     try:
         return UUID(notice_id)
@@ -251,12 +258,18 @@ def _notice_uuid(notice_id: str) -> UUID:
 @router.post("/owner/notices", status_code=status.HTTP_201_CREATED)
 def write_notice(
     request: Request,
-    payload: NoticeRequest,
+    payload: NewNoticeRequest,
     account: dict = Depends(current_account),
     conn=Depends(get_db),
 ):
     require_owner(account)
     require_recent_reauth(request, conn)
+    if (payload.email_kind is None) != (payload.email_ticket is None):
+        raise unprocessable("Look at the email before sending it.")
+    emails = settings_or_refuse() if payload.email_kind else None
+    if emails and notice_emails.already_posted(conn, payload.email_ticket):
+        # pressed twice, or the first answer never arrived
+        return {"already_posted": True}
     try:
         row = notices.write(
             conn,
@@ -268,6 +281,9 @@ def write_notice(
         )
     except notices.NoticeError as error:
         raise notice_refusal(error) from None
+    if emails:
+        notice_emails.queue(conn, payload.email_ticket, row, kind=payload.email_kind,
+                            tags=emails.tags, now=deps.CLOCK.now())
     conn.commit()
     return notice_json(row)
 
@@ -308,6 +324,8 @@ def remove_notice(
     require_owner(account)
     require_recent_reauth(request, conn)
     try:
+        # what has not left by email does not leave after this
+        notice_emails.cancel(conn, _notice_uuid(notice_id))
         notices.remove(conn, account["id"], _notice_uuid(notice_id))
     except notices.NoticeError as error:
         raise notice_refusal(error) from None
diff --git a/infra/azure/container-apps-app.md b/infra/azure/container-apps-app.md
index 293192d..d057d12 100644
--- a/infra/azure/container-apps-app.md
+++ b/infra/azure/container-apps-app.md
@@ -1492,7 +1492,8 @@ Off unless `SORT_TESTER_EMAIL_NOTICES` is set. It needs three things first:
 1. Migration 0064, and `SELECT, INSERT, UPDATE, DELETE` on
    `email_subscriptions` for the runtime role (§1d-i). **This one is needed
    before the image, also with the setting off:** the clean-up that runs once a
-   minute and the deletion of an account both use the table.
+   minute and the deletion of an account both use the table. The same goes for
+   migration 0065 and its two tables, `email_sends` and `email_deliveries`.
 2. A sending subdomain verified at Resend, and `SORT_TESTER_EMAIL_FROM` set to
    a sender on it. Without it Resend delivers only to its own account.
 3. `SORT_TESTER_APP_ORIGIN`, already set by the template: the link to stop uses it.
@@ -1507,8 +1508,12 @@ az containerapp update -n ca-sort-app-stg -g rg-sort-tester-staging \
   --query "properties.provisioningState" -o tsv
 ```
 
-To stop new sign-ups, remove the setting. People who signed up can still turn
-the emails off.
+To stop new sign-ups and every notice still waiting to leave, remove the
+setting. People who signed up can still turn the emails off.
+
+At most 80 notices leave in any 24 hours, because the free Resend plan allows
+100 emails a day and codes need room too. With a paid plan, set
+`SORT_TESTER_EMAIL_DAILY_LIMIT` to the new number.
 
 ## What this runbook does not do
 
```

- [ ] **Step 5: Run** `$PY -m unittest backend.tests.test_notice_emails backend.tests.test_notices backend.tests.test_owner_email backend.tests.test_docs_hygiene`. Expected: OK.
- [ ] **Step 6: Commit** `Notices by email: look, test, post once and cancel`.

---

### Task 4: The owner's screens

**Files:**
- Create: `src/noticeEmails.js`, `tests/notice-emails.test.mjs`
- Modify: `src/ownerScreens.js`, `src/emailNotices.js`, `src/i18n.js`, `index.html`, `tests/owner-screens-run.test.mjs`, `tests/notices-for-players.test.mjs`
- Generated: `mockups/handler-preview.css`

**Interfaces:**
- Consumes: the routes of Task 3; `KINDS` from `src/emailNotices.js`.
- Produces: `createNoticeEmails({ labPage, t, esc, api, apiSendOwner, stopQuizClock, toBoard, toForm })` with `startMarkup, choiceMarkup, wire, chosen, problem, look, showPreview, paintCounts`.

- [ ] **Step 1: Write the failing test** in `tests/notice-emails.test.mjs`

```js
// Sending a notice by email too: the owner's screens, run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';
import { standInPage } from './helpers/stand-in-page.mjs';

const { modules: [notices], cleanup } = await loadAppModules(['src/noticeEmails.js']);
test.after(cleanup);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DRAFT = { title: 'Hours', body: '<b>5 PM</b>', pinned: true, audience: 'everyone', kind: 'training', byEmail: true };
const FOUND = {
  people: 14, today: 14, later: 0, limit: 80, ticket: 'ticket-1',
  email: { top: 'top', title: 'Hours', body: '<b>5 PM</b>', button: 'Open', why: [{ lang: 'en', text: 'why', stop: 'stop' }] },
};

function screens(answer = { ok: true, status: 201, data: {} }) {
  const page = standInPage();
  const seen = { drawn: [], sent: [], board: [], form: [] };
  const buttons = new Map();
  const said = page.element();
  const made = notices.createNoticeEmails({
    labPage: (html) => {
      seen.drawn.push(html);
      const view = page.element();
      view.querySelector = (id) => {
        if (id === '#mail-said') return said;
        if (!html.includes(`id="${id.slice(1)}"`)) return null;
        const found = page.element();
        found.addEventListener = (_type, handler) => buttons.set(id, handler);
        return found;
      };
      return view;
    },
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
    esc: (text) => String(text ?? '').replace(/</g, '&lt;'),
    api: async () => null,
    apiSendOwner: async (...call) => { seen.sent.push(call); return answer; },
    stopQuizClock() {}, toBoard: (...call) => seen.board.push(call), toForm: (draft) => seen.form.push(draft),
  });
  return { ...seen, made, said, press: (id) => buttons.get(id)(), buttons };
}

test('the look shows how many people and the email, and sends nothing', () => {
  const { made, drawn, sent } = screens();
  made.showPreview(DRAFT, FOUND);
  assert.match(drawn[0], /<b>14<\/b>/);
  assert.match(drawn[0], /Post and send to 14 people/);
  assert.doesNotMatch(drawn[0], /<b>5 PM/, 'the owner\'s words are text');
  assert.doesNotMatch(drawn[0], /mail-board-only|Not everybody/);
  assert.deepEqual(sent, []);
});

test('over the limit it says how many wait, and nobody at all leaves no send button', () => {
  const { made, drawn } = screens();
  made.showPreview(DRAFT, { ...FOUND, people: 95, today: 80, later: 15 });
  assert.match(drawn[0], /Send 80 now, 15 later/);
  assert.match(drawn[0], /id="mail-board-only"/);
  made.showPreview(DRAFT, { ...FOUND, people: 0, today: 0 });
  assert.doesNotMatch(drawn[1], /id="mail-post"/);
  assert.match(drawn[1], /id="mail-board-only"/);
  made.showPreview(DRAFT, { ...FOUND, people: 1, today: 1 });
  assert.match(drawn[2], /Post and send to 1 person</);
});

test('posting carries the ticket; only the board does not', async () => {
  const { made, sent, board, press } = screens();
  made.showPreview(DRAFT, { ...FOUND, people: 95, today: 80, later: 15 });
  await press('#mail-post');
  await press('#mail-board-only');
  const notice = { title: 'Hours', body: '<b>5 PM</b>', pinned: true, audience: 'everyone' };
  assert.deepEqual(sent[0], ['POST', '/ranked/owner/notices', { ...notice, email_kind: 'training', email_ticket: 'ticket-1' }]);
  assert.deepEqual(sent[1], ['POST', '/ranked/owner/notices', notice]);
  assert.equal(board.length, 2);
});

test('a lost answer keeps the screen and says pressing again is safe', async () => {
  const { made, board, press, said } = screens({ ok: false, status: 0, reason: 'x' });
  made.showPreview(DRAFT, FOUND);
  await press('#mail-post');
  assert.equal(board.length, 0);
  assert.match(said.textContent, /will not post or send twice/);
});

test('back to the notice keeps what was typed', () => {
  const { made, form, press } = screens();
  made.showPreview(DRAFT, FOUND);
  press('#mail-back');
  assert.deepEqual(form, [DRAFT]);
});

test('a kind is needed, and a starting text is finished first', () => {
  const { made } = screens();
  assert.match(made.problem({ ...DRAFT, kind: null }), /Choose the kind/);
  assert.match(made.problem({ ...DRAFT, title: 'We start on [day]' }), /brackets/);
  assert.equal(made.problem(DRAFT), null);
});

test('every word has Spanish, the server\'s reasons too', () => {
  const i18n = read('src/i18n.js');
  const source = read('src/noticeEmails.js');
  const said = [...source.matchAll(/(?:\bt\(|label: |title: |body: |one \? |\|\| |number\(count\.\w+, )'((?:[^'\\]|\\.)+)'(?: : '((?:[^'\\]|\\.)+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
  const server = [...read('backend/routers/notice_emails.py').matchAll(/^[A-Z_]+ = "([^"]+\.)"$/gm)].map((m) => m[1]);
  assert.ok(said.length > 35 && server.length === 4, `${said.length} words, ${server.length} reasons`);
  for (const text of [...said, ...server, 'Look at the email before sending it.']) assert.ok(i18n.includes(`'${text}': '`), `no Spanish: ${text}`);
});
```

- [ ] **Step 2: Let the walk through the owner's screens reach the new one**

```diff
diff --git a/tests/notices-for-players.test.mjs b/tests/notices-for-players.test.mjs
index e4c363f..e83ca4a 100644
--- a/tests/notices-for-players.test.mjs
+++ b/tests/notices-for-players.test.mjs
@@ -72,7 +72,7 @@ test('notices that already exist stay with supervisors', () => {
 });
 
 test('the owner chooses who reads it, and sees the choice on the list', () => {
-  assert.match(owner, /<input id="notice-everyone" type="checkbox"\$\{\(notice \? notice\.audience === 'everyone' : true\) \? ' checked' : ''\}>/);
+  assert.match(owner, /<input id="notice-everyone" type="checkbox"\$\{\(typed \? typed\.audience === 'everyone' : true\) \? ' checked' : ''\}>/);
   assert.match(owner, /audience: view\.querySelector\('#notice-everyone'\)\.checked \? 'everyone' : 'supervisors',/);
   assert.match(owner, /t\(notice\.audience === 'everyone' \? 'Everyone' : 'Supervisors only'\)/);
 });
diff --git a/tests/owner-screens-run.test.mjs b/tests/owner-screens-run.test.mjs
index 8e6fb6b..d65daf6 100644
--- a/tests/owner-screens-run.test.mjs
+++ b/tests/owner-screens-run.test.mjs
@@ -27,6 +27,9 @@ const ROW = {
   last_loss_at: '2026-11-01T10:05:00Z', completed_at: null, resolved_at: null,
   description: 'it froze', events: [{ kind: 'connection_lost', occurred_at: '2026-11-01T10:00:00Z' }],
   approved: true, has_played: true, is_owner: false,
+  // what looking at a notice's email answers
+  people: 2, today: 1, later: 1, limit: 1, ticket: 'a1',
+  email: { top: '', title: '', body: 'x', button: '', why: [{ lang: 'en', text: '', stop: '' }] },
   login_id: 'river-42', label: 'Season 1', closes_at: '2026-12-31T00:00:00Z',
 };
 const ANSWERS = {
@@ -40,6 +43,8 @@ const ANSWERS = {
     cases: [{ group_id: 'a1', hats: 1, tied_points: 900, players: [{ ...ROW, history: [{ outcome: 'completed', round: 1, score: 4 }] }] }],
   },
   '/ranked/flags': [ROW],
+  '/supervisor/notices': { notices: [{ ...ROW, title: 'Hours', audience: 'everyone' }] },
+  '/ranked/owner/notice-emails': { available: true, counts: { a1: { sent: 1, failed: 1, waiting: 1 } } },
   '/ranked/support/review': [ROW],
   '/ranked/owner/group-report': {
     generated_at: '2026-12-09T17:00:00+00:00', weeks_covered: 8, min_players: 3, min_row_answers: 10,
@@ -54,9 +59,10 @@ const ANSWERS = {
 
 async function walk(serverAnswers) {
   // every data-* attribute reads as the one row's id, except the label a
-  // case button carries, which becomes that screen's title
+  // case button carries, which becomes that screen's title, and a notice's
+  // place in the list
   const { element, pressEverything } = standInPage({
-    data: (key) => (key === 'label' ? 'Close · network instability' : 'a1'),
+    data: (key) => ({ label: 'Close · network instability', index: '0', mailNotice: '0' }[key] ?? 'a1'),
   });
   const titles = new Set();
   const send = async () => (serverAnswers ? { ok: true, data: ROW } : { ok: false, reason: '' });
@@ -89,7 +95,7 @@ const EVERY_SCREEN = [
   'Start the official season', 'The official season has started',
   'Prize selection', 'Give the prize to', 'Case review', 'Close · network instability?',
   'Access recovery', 'Recovery messages', 'Ana · #K7Q2MX', 'Hand this over now',
-  'Server outage', 'Group report',
+  'Server outage', 'Group report', 'Notice board', 'Write a notice', 'Check the email',
 ];
 
 test('every owner screen can be drawn and every button pressed', async () => {
```

- [ ] **Step 3: Run them.** `node --test tests/notice-emails.test.mjs tests/owner-screens-run.test.mjs` fails: `src/noticeEmails.js` not found, and `never drawn: Check the email`.
- [ ] **Step 4: Write `src/noticeEmails.js`**

```js
// Sending a notice by email too, from the owner's notice board: the choice
// on the form, the look at the email before it leaves, and the numbers on
// each notice afterwards. Numbers only: no address ever reaches this page.
import { KINDS } from './emailNotices.js';

const PATH = '/ranked/owner/notice-emails';
const STARTERS = [
  { label: 'Time to train', title: 'Time to train', body: 'Five minutes of practice before the shift helps. Open Sort Quiz and pick a belt.' },
  { label: 'Quiz Cup', title: 'Quiz Cup is on', body: 'Play Quiz Cup in Sort Quiz and climb the board.' },
  { label: 'Start date', title: 'We start on [day]', body: 'We start on [day] at [time].' },
];

export function createNoticeEmails({ labPage, t, esc, api, apiSendOwner, stopQuizClock, toBoard, toForm }) {
  const label = (kind) => t(KINDS.find((one) => one.id === kind)?.label ?? '');

  let offered = false;

  // Empty and hidden until the server says emails are on.
  const startMarkup = () => '<div id="notice-start" hidden></div>';
  const choiceMarkup = () => '<div id="notice-email" class="mail-box" hidden></div>';

  // Fill both. The button changes its name with the tick, so nobody posts
  // thinking they will still see the email first.
  async function wire(view, draft, save) {
    offered = false;
    const state = await api(PATH);
    if (!state?.available || !view.isConnected) return;
    offered = true;
    const start = view.querySelector('#notice-start');
    const box = view.querySelector('#notice-email');
    start.innerHTML = `
      <p class="mail-label" id="notice-start-label">${esc(t('Start from'))}</p>
      <div class="mail-starts" role="group" aria-labelledby="notice-start-label">
        ${STARTERS.map((one) => `<button class="ghost" type="button" data-start>${esc(t(one.label))}</button>`).join('')}
      </div>
      <p class="notice" id="notice-start-said" role="status" hidden></p>`;
    box.innerHTML = `
      <label class="check-row">
        <input id="notice-by-email" type="checkbox"${draft?.byEmail ? ' checked' : ''}>
        <span class="check-box" aria-hidden="true"></span>
        <span class="check-label">${esc(t('Send by email too'))}</span>
      </label>
      <div id="notice-kinds" hidden>
        <p class="mail-label" id="notice-kinds-label">${esc(t('Kind of notice'))}</p>
        <div class="mail-kinds" role="group" aria-labelledby="notice-kinds-label">
          ${KINDS.map((one) => `<button type="button" class="sv-seg-btn" data-email-kind="${one.id}" aria-pressed="${one.id === draft?.kind}">${esc(t(one.label))}</button>`).join('')}
        </div>
      </div>`;
    const tick = box.querySelector('#notice-by-email');
    const paint = () => {
      box.querySelector('#notice-kinds').hidden = !tick.checked;
      save.textContent = t(tick.checked ? 'See the email' : 'Post the notice');
    };
    const kinds = box.querySelectorAll('[data-email-kind]');
    kinds.forEach((button) => button.addEventListener('click', () => {
      kinds.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    }));
    tick.addEventListener('change', paint);
    const title = view.querySelector('#notice-title');
    const body = view.querySelector('#notice-body');
    start.querySelectorAll('[data-start]').forEach((button, index) => button.addEventListener('click', () => {
      const typed = [title.value.trim(), body.value.trim()];
      // what the owner wrote is never replaced
      const free = !typed.some(Boolean) || STARTERS.some((one) => t(one.title) === typed[0] && t(one.body) === typed[1]);
      const said = start.querySelector('#notice-start-said');
      said.hidden = free;
      said.textContent = free ? '' : t('Clear the title and the text first.');
      if (!free) return;
      const one = STARTERS[index];
      title.value = t(one.title);
      body.value = t(one.body);
    }));
    paint();
    start.hidden = false;
    box.hidden = false;
  }

  function chosen(view) {
    if (!offered) return { byEmail: false, kind: null };
    return {
      byEmail: view.querySelector('#notice-by-email').checked,
      kind: view.querySelector('[data-email-kind][aria-pressed="true"]')?.dataset.emailKind ?? null,
    };
  }

  // Why this draft cannot be looked at yet, or null.
  function problem(draft) {
    if (!draft.kind) return t('Choose the kind of notice.');
    if (/\[[^\]]*\]/.test(`${draft.title} ${draft.body}`)) return t('Fill in the words in [brackets] first.');
    return null;
  }

  const asked = ({ title, body, audience, kind }) => ({ title, body, audience, kind });
  const look = (draft) => apiSendOwner('POST', `${PATH}/preview`, asked(draft));

  function emailMarkup(email) {
    return `
      <div class="mail-preview">
        <p class="mail-top">${esc(email.top)}</p>
        <h2>${esc(email.title)}</h2>
        ${email.body ? `<p class="mail-body">${esc(email.body)}</p>` : ''}
        <span class="mail-open">${esc(email.button)}</span>
        <div class="mail-why">${email.why.map((why) => `<p lang="${esc(why.lang)}">${esc(why.text)} <b>${esc(why.stop)}</b></p>`).join('')}</div>
      </div>`;
  }

  function showPreview(draft, found) {
    stopQuizClock();
    const { people, today, later, limit } = found;
    const one = people === 1;
    const post = later
      ? t('Send {today} now, {later} later', { today, later })
      : t(one ? 'Post and send to 1 person' : 'Post and send to {count} people', { count: people });
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Notice board'))}</p>
        <h1 class="lab-title">${esc(t('Check the email'))}</h1>
        <div class="mail-count"><b>${people}</b><span>${esc(t(one ? 'person will get this email' : 'people will get this email'))}
          <small>${esc(label(draft.kind))} · ${esc(t(draft.audience === 'everyone' ? 'players and supervisors' : 'supervisors'))}</small></span></div>
        ${later ? `<div class="board-notice"><h2>${esc(t('Not everybody gets it today'))}</h2>
          <p>${esc(t('The limit is {limit} emails a day. {today} go now and {later} go in the next days. You can cancel those until they leave.', { limit, today, later }))}</p></div>` : ''}
        ${people ? '' : `<p class="lab-intro">${esc(t('Nobody asked for this kind yet, so no email will leave.'))}</p>`}
        ${emailMarkup(found.email)}
        <button id="mail-test" class="ghost" type="button">${esc(t('Send me a test'))}</button>
        <p class="notice" id="mail-said" role="status" hidden></p>
        ${people ? `<button id="mail-post" class="primary" type="button">${esc(post)}</button>
        <p class="lab-intro">${esc(t('An email that was sent cannot be taken back.'))}</p>` : ''}
        ${later || !people ? `<button id="mail-board-only" class="ghost" type="button">${esc(t('Only post on the board'))}</button>` : ''}
        <button id="mail-back" class="ghost" type="button">${esc(t('Back to the notice'))}</button>
      </section>
    `, 'profile', () => showPreview(draft, found));
    const buttons = ['#mail-test', '#mail-post', '#mail-board-only', '#mail-back'].map((id) => view.querySelector(id)).filter(Boolean);
    const said = view.querySelector('#mail-said');
    async function ask(path, body, lost) {
      buttons.forEach((button) => { button.disabled = true; });
      said.hidden = true;
      const result = await apiSendOwner('POST', path, body);
      buttons.forEach((button) => { button.disabled = false; });
      if (result.ok) return true;
      said.hidden = false;
      said.classList.remove('done');
      said.textContent = result.status === 0 && lost ? lost : t(result.reason || 'That did not work. Nothing has been changed.');
      return false;
    }
    const notice = { title: draft.title, body: draft.body, pinned: draft.pinned, audience: draft.audience };
    view.querySelector('#mail-back').addEventListener('click', () => toForm(draft));
    view.querySelector('#mail-test').addEventListener('click', async () => {
      if (!await ask(`${PATH}/test`, asked(draft))) return;
      said.hidden = false;
      said.classList.add('done');
      said.textContent = t('Test sent to you. Look in spam too.');
    });
    view.querySelector('#mail-post')?.addEventListener('click', async () => {
      const done = await ask('/ranked/owner/notices', { ...notice, email_kind: draft.kind, email_ticket: found.ticket },
        t('No answer from the server. Press again: it will not post or send twice.'));
      if (done) toBoard(t('Notice posted. The emails leave in a few minutes.'));
    });
    view.querySelector('#mail-board-only')?.addEventListener('click', async () => {
      if (await ask('/ranked/owner/notices', notice)) toBoard(t('Notice posted.'));
    });
    return view;
  }

  // The numbers under each notice that was emailed, once they arrive.
  async function paintCounts(panel, notices) {
    const state = await api(PATH);
    if (!state?.counts || !panel.isConnected) return;
    panel.querySelectorAll('[data-mail-notice]').forEach((slot) => {
      const notice = notices[Number(slot.dataset.mailNotice)];
      const count = state.counts[notice?.id];
      if (!count || !(count.sent + count.failed + count.waiting)) return;
      const number = (n, word) => (n ? `<span><b>${n}</b> ${esc(t(word))}</span>` : '');
      slot.innerHTML = `
        <div class="mail-stats">${number(count.sent, 'sent by email')}${number(count.failed, 'failed')}${number(count.waiting, 'waiting')}</div>
        ${count.waiting ? `<button class="ghost danger" type="button">${esc(t('Cancel the {count} waiting', { count: count.waiting }))}</button>` : ''}`;
      slot.hidden = false;
      if (!count.waiting) return;
      const button = slot.querySelector('button');
      button.addEventListener('click', async () => {
        button.disabled = true;
        const result = await apiSendOwner('POST', `${PATH}/${notice.id}/cancel`);
        toBoard(result.ok ? t('Cancelled. Those emails will not be sent.') : (result.reason || t('That did not work. Nothing has been changed.')), !result.ok);
      });
    });
  }

  return { startMarkup, choiceMarkup, wire, chosen, problem, look, showPreview, paintCounts };
}
```

- [ ] **Step 5: Use it, with the Spanish and the styles.** The board's opening sentence is corrected too: it still said players do not see the notices.

```diff
diff --git a/index.html b/index.html
index fd5cccf..772f207 100644
--- a/index.html
+++ b/index.html
@@ -382,6 +382,26 @@
   .email-kinds .check-row { padding: 11px 0; }
   .email-kinds .check-row + .check-row { border-top: 1px solid var(--line); }
   .email-kinds .check-label { font-size: 15px; }
+  .mail-label { margin: 4px 0 6px; color: var(--muted); font-size: 13px; font-weight: 700; }
+  .mail-starts { display: flex; flex-wrap: wrap; gap: 8px; }
+  .mail-starts .ghost { width: auto; min-height: 44px; margin: 0; padding: 9px 13px; font-size: 13px; }
+  .mail-box { padding: 10px 14px 14px; border: 1px solid var(--gold); border-radius: 18px; background: var(--panel); }
+  .mail-kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
+  .mail-kinds .sv-seg-btn { min-height: 44px; border: 1px solid var(--line); padding: 6px 8px; }
+  .mail-count { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 18px; background: var(--panel); }
+  .mail-count b { font-size: 38px; font-weight: 900; font-variant-numeric: tabular-nums; }
+  .mail-count span { font-size: 15px; font-weight: 700; }
+  .mail-count small { display: block; margin-top: 2px; color: var(--muted); font-size: 13px; font-weight: 500; }
+  /* the email itself: always light, as it arrives (backend/notice_sender.py) */
+  .mail-preview { padding: 20px 18px; border: 1px solid var(--line); border-radius: 18px; background: #fff; color: #2b1c10; overflow-wrap: anywhere; }
+  .mail-preview p { margin: 0 0 8px; color: #6b5945; font-size: 12.5px; line-height: 1.45; }
+  .mail-preview .mail-top { margin-bottom: 14px; color: #7a6650; font-weight: 600; }
+  .mail-preview h2 { margin: 0 0 10px; color: #2b1c10; font-size: 22px; line-height: 1.2; font-weight: 800; letter-spacing: -.01em; text-transform: none; }
+  .mail-preview .mail-body { margin-bottom: 18px; color: #2b1c10; font-size: 16px; line-height: 1.5; white-space: pre-line; }
+  .mail-open { display: inline-block; padding: 12px 20px; border-radius: 10px; background: #38261b; color: #fff; font-size: 15px; font-weight: 700; }
+  .mail-why { margin-top: 22px; padding-top: 14px; border-top: 1px solid #e8ddcc; }
+  .mail-stats { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 4px 0 8px; padding-top: 10px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
+  .mail-stats b { margin-right: 4px; color: var(--ink); font-size: 20px; font-weight: 900; font-variant-numeric: tabular-nums; }
   .email-form { display: flex; flex-direction: column; gap: 10px; }
   .email-code { letter-spacing: .24em; text-align: center; font-size: 26px; font-weight: 800; font-variant-numeric: tabular-nums; }
 
diff --git a/src/emailNotices.js b/src/emailNotices.js
index 6df31d8..e2e2a56 100644
--- a/src/emailNotices.js
+++ b/src/emailNotices.js
@@ -1,7 +1,7 @@
 // Notices by email, in Settings: type an address, prove it with a code,
 // choose the kinds, or turn it all off. The server decides everything; which
 // screen opens follows from what it answers.
-const KINDS = [
+export const KINDS = [
   { id: 'work_schedule', label: 'Work schedule', detail: 'Hours and days' },
   { id: 'sort_changes', label: 'Sort changes', detail: 'A code that goes to another belt' },
   { id: 'training', label: 'Training & Quiz Cup', detail: 'Practice, the competition, start dates' },
diff --git a/src/i18n.js b/src/i18n.js
index 234eec6..6998384 100644
--- a/src/i18n.js
+++ b/src/i18n.js
@@ -384,6 +384,46 @@ const ES = {
   'That did not work. Nothing has been changed.': 'Eso no funcionó. No se ha cambiado nada.',
   'Cancelled. Nothing has been changed.': 'Cancelado. No se ha cambiado nada.',
   'Back': 'Volver',
+  'Start from': 'Empezar con',
+  'Time to train': 'Hora de practicar',
+  'Five minutes of practice before the shift helps. Open Sort Quiz and pick a belt.': 'Cinco minutos de práctica antes del turno ayudan. Abre Sort Quiz y elige un color.',
+  'Quiz Cup is on': 'La Quiz Cup está en marcha',
+  'Play Quiz Cup in Sort Quiz and climb the board.': 'Juega la Quiz Cup en Sort Quiz y sube en la tabla.',
+  'We start on [day]': 'Empezamos el [día]',
+  'We start on [day] at [time].': 'Empezamos el [día] a las [hora].',
+  'Send by email too': 'Enviar también por email',
+  'Kind of notice': 'Tipo de aviso',
+  'See the email': 'Ver el email',
+  'Clear the title and the text first.': 'Borra primero el título y el texto.',
+  'Choose the kind of notice.': 'Elige el tipo de aviso.',
+  'Fill in the words in [brackets] first.': 'Completa primero las palabras entre [corchetes].',
+  'Send {today} now, {later} later': 'Enviar {today} ahora, {later} después',
+  'Post and send to 1 person': 'Publicar y enviar a 1 persona',
+  'Post and send to {count} people': 'Publicar y enviar a {count} personas',
+  'Check the email': 'Revisa el email',
+  'person will get this email': 'persona recibirá este email',
+  'people will get this email': 'personas recibirán este email',
+  'players and supervisors': 'jugadores y supervisores',
+  'supervisors': 'supervisores',
+  'Not everybody gets it today': 'No todos lo reciben hoy',
+  'The limit is {limit} emails a day. {today} go now and {later} go in the next days. You can cancel those until they leave.': 'El límite es de {limit} emails al día. {today} salen ahora y {later} en los próximos días. Puedes cancelar esos hasta que salgan.',
+  'Nobody asked for this kind yet, so no email will leave.': 'Nadie ha pedido este tipo todavía, así que no saldrá ningún email.',
+  'Send me a test': 'Enviarme una prueba',
+  'An email that was sent cannot be taken back.': 'Un email enviado no se puede deshacer.',
+  'Only post on the board': 'Solo publicar en el tablón',
+  'Back to the notice': 'Volver al aviso',
+  'Test sent to you. Look in spam too.': 'Prueba enviada. Mira también en spam.',
+  'No answer from the server. Press again: it will not post or send twice.': 'El servidor no respondió. Pulsa otra vez: no se publicará ni enviará dos veces.',
+  'Notice posted. The emails leave in a few minutes.': 'Aviso publicado. Los emails salen en unos minutos.',
+  'sent by email': 'por email',
+  'failed': 'con fallo',
+  'waiting': 'en espera',
+  'Cancel the {count} waiting': 'Cancelar los {count} en espera',
+  'Cancelled. Those emails will not be sent.': 'Cancelado. Esos emails no se enviarán.',
+  'Sending by email is off.': 'El envío por email está desactivado.',
+  'The server does not have your email address.': 'El servidor no tiene tu dirección de email.',
+  'That is enough tests for one day.': 'Ya son suficientes pruebas por hoy.',
+  'Look at the email before sending it.': 'Revisa el email antes de enviarlo.',
   'Email notices': 'Avisos por email',
   'Get an email when there is something new. You choose what, and you can stop at any time.': 'Recibe un email cuando haya algo nuevo. Tú eliges qué, y puedes dejarlo cuando quieras.',
   'Your email': 'Tu email',
@@ -1039,7 +1079,7 @@ const ES = {
   'No notices yet.': 'Todavía no hay avisos.',
   'Could not load the notices. Try again in a moment.': 'No se pudieron cargar los avisos. Inténtalo de nuevo en un momento.',
   'What supervisors read on their Home.': 'Lo que los supervisores leen en su Inicio.',
-  'Supervisors see these on their Home, exactly as you write them. Players do not see them.': 'Los supervisores los ven en su Inicio, tal como los escribes. Los jugadores no los ven.',
+  'People see these on their Home, exactly as you write them. Each one says who can read it.': 'La gente los ve en su Inicio, tal como los escribes. Cada uno dice quién puede leerlo.',
   'Write a notice': 'Escribir un aviso',
   'Edit the notice': 'Editar el aviso',
   'Edit': 'Editar',
diff --git a/src/ownerScreens.js b/src/ownerScreens.js
index 629aa76..62abd6e 100644
--- a/src/ownerScreens.js
+++ b/src/ownerScreens.js
@@ -7,6 +7,7 @@
 // the translator, the ways to reach the server -- so this module draws the
 // owner's screens and nothing else, the same arrangement src/versus/ has.
 import { groupReportMarkup } from './groupReport.js';
+import { createNoticeEmails } from './noticeEmails.js';
 import { createPhotoReviewScreens } from './photoReviewScreens.js';
 
 export function createOwnerScreens(deps) {
@@ -17,6 +18,11 @@ export function createOwnerScreens(deps) {
   } = deps;
 
   const photos = createPhotoReviewScreens({ labPage, t, esc, api, apiSendOwner, backLink, stopQuizClock });
+  const emails = createNoticeEmails({
+    labPage, t, esc, api, apiSendOwner, stopQuizClock,
+    toBoard: (message, bad) => showOwnerNotices(message, bad),
+    toForm: (draft) => showNoticeForm(null, draft),
+  });
 
   // Owner tools (#11), built to the screens approved on 2026-11-15.
   //
@@ -383,7 +389,7 @@ export function createOwnerScreens(deps) {
         <p class="lab-eyebrow">${esc(t('Owner'))}</p>
         <h1 class="lab-title">${esc(t('Notice board'))}</h1>
         ${message ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(message)}</p></div>` : ''}
-        <p class="lab-intro">${esc(t('Supervisors see these on their Home, exactly as you write them. Players do not see them.'))}</p>
+        <p class="lab-intro">${esc(t('People see these on their Home, exactly as you write them. Each one says who can read it.'))}</p>
         <button id="notice-new" class="primary" type="button">${esc(t('Write a notice'))}</button>
         <div id="notice-panel" class="sv-stack"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
       </section>
@@ -410,12 +416,14 @@ export function createOwnerScreens(deps) {
         <div class="sv-notice-head"><b>${esc(notice.title)}</b>${notice.pinned ? `<span class="sv-pin">${esc(t('Pinned'))}</span>` : ''}<span class="sv-pin sv-audience">${esc(t(notice.audience === 'everyone' ? 'Everyone' : 'Supervisors only'))}</span></div>
         ${notice.body ? `<p class="sv-body">${esc(notice.body)}</p>` : ''}
         <span class="sv-meta">${esc(t('Posted {date}', { date: language.date(notice.created_at) }))}</span>
+        <div data-mail-notice="${index}" hidden></div>
         <span class="sup-acts sv-card-acts">
           <button class="ghost notice-edit" type="button" data-index="${index}">${esc(t('Edit'))}</button>
           <button class="ghost notice-pin" type="button" data-index="${index}">${esc(t(notice.pinned ? 'Unpin' : 'Pin'))}</button>
           <button class="ghost notice-remove" type="button" data-index="${index}">${esc(t('Remove'))}</button>
         </span>
       </article>`).join('');
+    emails.paintCounts(panel, notices);
     const picked = (button) => notices[Number(button.dataset.index)];
     panel.querySelectorAll('.notice-edit').forEach((button) => {
       button.addEventListener('click', () => showNoticeForm(picked(button)));
@@ -442,18 +450,22 @@ export function createOwnerScreens(deps) {
 
   // One form for a new notice and for editing one. What was typed stays on
   // the screen when the server refuses, so nothing has to be written twice.
-  function showNoticeForm(notice = null) {
+  // A new one may also go by email (src/noticeEmails.js); `draft` is what was
+  // typed before looking at the email.
+  function showNoticeForm(notice = null, draft = null) {
     stopQuizClock();
+    const typed = notice ?? draft;
     const view = labPage(`
       <section class="lab-screen">
         <p class="lab-eyebrow">${esc(t('Notice board'))}</p>
         <h1 class="lab-title">${esc(t(notice ? 'Edit the notice' : 'Write a notice'))}</h1>
+        ${notice ? '' : emails.startMarkup()}
         <label class="field"><span>${esc(t('Title'))}</span>
-          <input id="notice-title" type="text" autocomplete="off" maxlength="80" value="${esc(notice?.title ?? '')}"></label>
+          <input id="notice-title" type="text" autocomplete="off" maxlength="80" value="${esc(typed?.title ?? '')}"></label>
         <label class="field"><span>${esc(t('Text'))}</span>
-          <textarea id="notice-body" rows="7" maxlength="1000">${esc(notice?.body ?? '')}</textarea></label>
+          <textarea id="notice-body" rows="7" maxlength="1000">${esc(typed?.body ?? '')}</textarea></label>
         <label class="check-row" for="notice-pinned">
-          <input id="notice-pinned" type="checkbox"${notice?.pinned ? ' checked' : ''}>
+          <input id="notice-pinned" type="checkbox"${typed?.pinned ? ' checked' : ''}>
           <span class="check-box" aria-hidden="true"></span>
           <span class="check-label">${esc(t('Pin to the top'))}</span>
         </label>
@@ -461,19 +473,26 @@ export function createOwnerScreens(deps) {
               unticks this; an existing one keeps what it had. Notices
               written before this choice existed are supervisors only. */ ''}
         <label class="check-row" for="notice-everyone">
-          <input id="notice-everyone" type="checkbox"${(notice ? notice.audience === 'everyone' : true) ? ' checked' : ''}>
+          <input id="notice-everyone" type="checkbox"${(typed ? typed.audience === 'everyone' : true) ? ' checked' : ''}>
           <span class="check-box" aria-hidden="true"></span>
           <span class="check-label">${esc(t('Show to players too'))}</span>
         </label>
         <p class="lab-intro notice-audience-note">${esc(t('Unticked, only supervisors and you can read it.'))}</p>
+        ${notice ? '' : emails.choiceMarkup()}
         <p class="notice" id="notice-said" role="status" hidden></p>
         <button id="notice-save" class="primary" type="button">${esc(t(notice ? 'Save the notice' : 'Post the notice'))}</button>
         <button id="notice-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
       </section>
-    `, 'profile', () => showNoticeForm(notice));
+    `, 'profile', () => showNoticeForm(notice, draft));
     const said = view.querySelector('#notice-said');
     const save = view.querySelector('#notice-save');
     view.querySelector('#notice-cancel').addEventListener('click', () => showOwnerNotices());
+    if (!notice) emails.wire(view, draft, save);
+    const refuse = (reason) => {
+      said.hidden = false;
+      said.textContent = reason;
+      save.disabled = false;
+    };
     save.addEventListener('click', async () => {
       const payload = {
         title: view.querySelector('#notice-title').value,
@@ -482,11 +501,22 @@ export function createOwnerScreens(deps) {
         audience: view.querySelector('#notice-everyone').checked ? 'everyone' : 'supervisors',
       };
       if (!payload.title.trim()) {
-        said.hidden = false;
-        said.textContent = t('A notice needs a title.');
+        refuse(t('A notice needs a title.'));
+        return;
+      }
+      const next = notice ? { byEmail: false } : { ...payload, ...emails.chosen(view) };
+      const wrong = next.byEmail ? emails.problem(next) : null;
+      if (wrong) {
+        refuse(wrong);
         return;
       }
       save.disabled = true;
+      if (next.byEmail) {
+        const found = await emails.look(next);
+        if (found.ok && found.data) emails.showPreview(next, found.data);
+        else refuse(found.reason || t('That did not work. Nothing has been changed.'));
+        return;
+      }
       const result = notice
         ? await apiSendOwner('PUT', `/ranked/owner/notices/${notice.id}`, payload)
         : await apiSendOwner('POST', '/ranked/owner/notices', payload);
@@ -494,9 +524,7 @@ export function createOwnerScreens(deps) {
         showOwnerNotices(t(notice ? 'Notice saved.' : 'Notice posted.'));
         return;
       }
-      said.hidden = false;
-      said.textContent = result.reason || t('That did not work. Nothing has been changed.');
-      save.disabled = false;
+      refuse(result.reason || t('That did not work. Nothing has been changed.'));
     });
     return view;
   }
```

- [ ] **Step 6: Refresh the generated styles:** `node tools/build-handler-preview-css.mjs`.
- [ ] **Step 7: Run** `node --test tests/*.test.mjs`. Expected: every test passes.
- [ ] **Step 8: See it** in the real app, with a local database, a stand-in for `mailer.send` and a limit of 4 with 6 invented people. Compare with mockup screens 5 to 9 at 375 px, light and dark, English and Spanish: start from a text, forget the kind, look, test, go back (the text is still there), post with a double press (one notice), read the numbers, cancel the rest.
- [ ] **Step 9: Commit** `Notices by email: the owner's screens`.

---

### Task 5: Pull request

- [ ] **Step 1:** Run the server tests of Tasks 1 to 3 and the app suite once more, open the pull request for issue 660 and wait for CI, which runs the full server suite.
- [ ] **Step 2:** Say in the pull request that merging deploys nothing, and that migration 0065 and the grants on `email_sends` and `email_deliveries` come before the image.
