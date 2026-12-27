# Email Notices, Sign-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in person can give an email address, prove it is theirs with a code, choose which notices they want, and stop at any time.

**Architecture:** One table and one rules module (`email_subscriptions`) that never talks to the network; one small module that hands an email to Resend (`mailer`), shared with the owner's own notices; one router that joins them behind a server setting. The app gets one row in Settings and three small screens. Everything is off until the setting is turned on.

**Tech Stack:** FastAPI, psycopg, Postgres, Alembic raw SQL, vanilla ES modules, `node --test`, `unittest`.

**Design:** [email notices](../specs/2026-12-27-email-notices-design.md). **Approved mockup (owner, 2026-12-27):** `mockups/email-notices.html`, screens 1 to 4 and 10. Issue: [659](https://github.com/renilsonjr/sortquiz/issues/659).

**Not in this plan:** sending a notice from the board (screens 5 to 9, issue 660). It gets its own plan once this one is merged, because it is built on the names below.

## Global Constraints

- No log and no error message carries an address, a code, a link or the key.
- The screen never tells whether an address belongs to another account.
- Code: six digits, ten minutes, five tries. At most three codes a day per account and three a day per address.
- An address that is not confirmed is deleted within 24 hours.
- The four kinds are `work_schedule`, `sort_changes`, `training`, `news`. None is ticked for the person.
- Turning the emails off deletes the address. So does deleting the account.
- The stop link opens a page with one button; opening it changes nothing.
- Off by a server setting. Turning off and the stop link work even when the setting is off.
- Tests use a stand-in for Resend, never a real email.
- Everything a person reads exists in English and Spanish.
- Migration is `0064`, after `0063`. The runtime role needs `SELECT, INSERT, UPDATE, DELETE` on the new table before the image.
- The privacy page and "We never ask for ... email" stay as they are until Task 7, which is merged only for the launch.

## Choices this plan makes

| Choice | Why |
|---|---|
| The daily code limits live in memory, like the app's other limits | Counting them in the database would mean keeping an address after the person turned the emails off. A restart forgets the counts; the limit below still protects the account |
| At most 60 codes a day in total | Resend allows 100 emails a day. A flood of codes must leave room for the owner's own notices. On launch day no notice should be sent to everybody by email, so sign-ups have room |
| `SORT_TESTER_EMAIL_NOTICES` is empty, `everyone`, or a list of tags | A list of tags is the rehearsal with a few people (stage 5), with no code to change after it |
| An unconfirmed address goes one hour after its code expires | Well inside the 24 hours promised, even on a quiet night |
| Changing the address makes a new stop link | A link in an old email must not act on the new address |

The code below was run once on a throwaway copy on 2026-12-27 (the new tests, the related server tests and the whole app suite). The full server suite was not; CI runs it.

## Files

| File | Responsibility |
|---|---|
| `backend/mailer.py` (new) | hand one email to Resend, say why it failed |
| `backend/owner_email.py` | uses the mailer; behaviour unchanged |
| `backend/migrations/versions/0064_email_subscriptions.py` (new) | the table |
| `backend/auth/email_subscriptions.py` (new) | address, code, kinds, stop. No network |
| `backend/email_notices.py` (new) | the server setting and the code email's text |
| `backend/routers/email_notices.py` (new) | the routes and the stop page |
| `backend/origin_guard.py` | one exception, for the stop link |
| `backend/auth/deletion.py`, `backend/retention.py` | forget the address |
| `src/emailNotices.js` (new) | the screens |
| `src/profileScreens.js`, `src/i18n.js`, `index.html` | the Settings row, Spanish, styles |

Run server tests with the scratch database (Postgres on port 5455):

```sh
export SORT_TESTER_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5455/sort_tester_unittest_scratch
PY=/Users/renilsonjr/Sort-Tester-Live/backend/.venv/bin/python
```

---

### Task 1: One place that sends an email

**Files:**
- Create: `backend/mailer.py`, `backend/tests/test_mailer.py`
- Modify: `backend/owner_email.py` (`send`, `API_URL`, `_TIMEOUT_SECONDS`, imports), `backend/tests/test_owner_email.py` (`SendTests`)

**Interfaces:**
- Produces: `mailer.send(key: str, sender: str, to: str, subject: str, text: str) -> str | None`. `None` means Resend accepted it; otherwise a short reason such as `"HTTP 403"` or `"TimeoutError"`. Never raises.

- [ ] **Step 1: Write the failing test** in `backend/tests/test_mailer.py`

```python
"""Handing one email to the service. Nothing here reaches it."""
import io
import json
import unittest
import urllib.error
from unittest import mock

from backend import mailer


class SendTests(unittest.TestCase):
    def _send(self, **how):
        with mock.patch.object(mailer.urllib.request, "urlopen", **how) as opened:
            return mailer.send("re_key", "Quiz <a@b.co>", "ana@example.com", "subject", "text"), opened

    def test_what_goes_out(self):
        reason, opened = self._send()
        self.assertIsNone(reason)
        request = opened.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.resend.com/emails")
        self.assertEqual(request.get_header("Authorization"), "Bearer re_key")
        self.assertEqual(json.loads(request.data), {
            "from": "Quiz <a@b.co>", "to": ["ana@example.com"], "subject": "subject", "text": "text"})
        self.assertEqual(opened.call_args.kwargs["timeout"], 10)

    def test_a_failure_gives_a_reason_without_key_or_address(self):
        refusal = urllib.error.HTTPError(
            mailer.API_URL, 422, "no", {}, io.BytesIO(b"bad ana@example.com"))
        for error, reason in ((refusal, "HTTP 422"), (TimeoutError("re_key"), "TimeoutError"),
                              (ValueError("ana@example.com"), "ValueError")):
            with self.subTest(reason):
                self.assertEqual(self._send(side_effect=error)[0], reason)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it.** `$PY -m unittest backend.tests.test_mailer` fails: `cannot import name 'mailer'`.

- [ ] **Step 3: Write `backend/mailer.py`**

```python
"""Hand one email to the email service (Resend). Who and why is the caller's.

Never raises, and never logs: the service's answer can repeat the address and
an exception can carry the key, so the caller gets only a short reason.
"""
import json
import urllib.error
import urllib.request

API_URL = "https://api.resend.com/emails"
_TIMEOUT_SECONDS = 10


def send(key: str, sender: str, to: str, subject: str, text: str) -> str | None:
    """None when the service accepted the email, else why not."""
    try:
        request = urllib.request.Request(
            API_URL,
            data=json.dumps(
                {"from": sender, "to": [to], "subject": subject, "text": text}
            ).encode(),
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
                "User-Agent": "sort-quiz",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=_TIMEOUT_SECONDS):
            return None
    except urllib.error.HTTPError as error:
        error.close()
        return f"HTTP {error.code}"
    except Exception as error:  # noqa: BLE001 - no detail: it could carry the key
        return type(error).__name__
```

- [ ] **Step 4: Make the owner's notices use it.** In `backend/owner_email.py` delete `API_URL`, `_TIMEOUT_SECONDS` and the imports `json`, `urllib.error`, `urllib.request`; add `mailer` to a `from backend import mailer` line; replace `send`:

```python
def send(settings: Settings, subject: str, text: str) -> bool:
    """True when the service accepted the email. Never raises, and logs
    neither the key nor the address."""
    reason = mailer.send(settings.key, settings.sender, settings.address, subject, text)
    if reason:
        logger.warning("owner email failed: %s", reason)
    return reason is None
```

In `test_owner_email.py` replace the whole `SendTests` class, and drop the imports it alone used (`io`, `json`, `urllib.error`):

```python
class SendTests(unittest.TestCase):
    def setUp(self):
        logs_on(self)

    def test_it_goes_to_the_owner(self):
        with mock.patch.object(owner_email.mailer, "send", return_value=None) as sent:
            self.assertTrue(owner_email.send(ON, "subject", "text"))
        sent.assert_called_once_with(
            "re_test_key", owner_email.DEFAULT_FROM, "owner@example.com", "subject", "text")

    def test_a_failure_is_logged_with_the_reason_only(self):
        with mock.patch.object(owner_email.mailer, "send", return_value="HTTP 403"), \
                self.assertLogs(owner_email.logger, "WARNING") as logged:
            self.assertFalse(owner_email.send(ON, "subject", "text"))
        self.assertEqual(logged.output, ["WARNING:backend.owner_email:owner email failed: HTTP 403"])
```

The log line still starts with `owner email`, which is what the check in `infra/azure/container-apps-app.md` §11 searches for.

- [ ] **Step 5: Run** `$PY -m unittest backend.tests.test_mailer backend.tests.test_owner_email`. Expected: OK.
- [ ] **Step 6: Commit** `One place that sends an email`.

---

### Task 2: The table and its rules

**Files:**
- Create: `backend/migrations/versions/0064_email_subscriptions.py`, `backend/auth/email_subscriptions.py`, `backend/tests/test_email_subscriptions.py`

**Interfaces:**
- Produces, in `backend.auth.email_subscriptions` (the caller commits):
  - `KINDS: tuple[str, ...]`
  - `clean_address(typed: str) -> str`, raises `SubscriptionError`
  - `mine(conn, account_id, *, now) -> dict` with `address`, `waiting` (`{"address", "expired"}` or `None`) and `kinds` (`{kind: bool}`)
  - `start(conn, account_id, address: str, *, now) -> str`, the six-digit code
  - `confirm(conn, account_id, typed: str, *, now) -> None`; **the caller commits also when it raises**, or a wrong try is not counted
  - `choose(conn, account_id, kinds: dict[str, bool]) -> None`
  - `forget_account(conn, account_id) -> None`, `stop(conn, token: str) -> None`
  - `purge_unconfirmed(conn, *, clock) -> None`
  - `SubscriptionError(reason)` with `.reason`

- [ ] **Step 1: Write the migration**

```python
"""Who asked for notices by email, and for which.

Revision ID: 0064
Revises: 0063
Create Date: 2026-12-27

One row per account that asked (backend/auth/email_subscriptions.py).
``address`` is used only once it is confirmed. ``waiting_address`` is one that
was typed and not proved yet, with the hash of the code sent to it, so an
address in use keeps working while a new one is being confirmed.
``stop_token`` is the link in every email that turns them off.

Turning the emails off deletes the row, and so does deleting the account.
After a restore of the database every row is deleted before the app serves
anyone: somebody who had turned the emails off could be back in it.

One new table, so the runtime role needs a GRANT before the image that uses
it is deployed: SELECT, INSERT, UPDATE, DELETE on email_subscriptions.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0064"
down_revision: Union[str, Sequence[str], None] = "0063"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE email_subscriptions (
            account_id uuid PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
            address text CHECK (length(address) <= 254),
            confirmed_at timestamptz,
            work_schedule boolean NOT NULL DEFAULT false,
            sort_changes boolean NOT NULL DEFAULT false,
            training boolean NOT NULL DEFAULT false,
            news boolean NOT NULL DEFAULT false,
            stop_token text NOT NULL UNIQUE,
            waiting_address text CHECK (length(waiting_address) <= 254),
            code_hash text,
            code_expires_at timestamptz,
            code_tries integer NOT NULL DEFAULT 0,
            CHECK ((address IS NULL) = (confirmed_at IS NULL)),
            CHECK ((waiting_address IS NULL) = (code_hash IS NULL)),
            CHECK ((waiting_address IS NULL) = (code_expires_at IS NULL)),
            CHECK (address IS NOT NULL OR waiting_address IS NOT NULL)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS email_subscriptions")
```

- [ ] **Step 2: Write the failing tests** in `backend/tests/test_email_subscriptions.py`

```python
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
```

- [ ] **Step 3: Run it.** `$PY -m unittest backend.tests.test_email_subscriptions` fails: `cannot import name 'email_subscriptions'`.

- [ ] **Step 4: Write `backend/auth/email_subscriptions.py`**

```python
"""Who asked for notices by email, and for which kinds.

A person types an address, a six-digit code goes to it, and only the right
code makes the address count. Nothing is ticked for them. Turning the emails
off deletes the row, address included.

This module never sends anything and never logs. It also never says that
another account uses the same address.
"""
import hashlib
import hmac
import re
import secrets
from datetime import timedelta

from backend.db import migrate

KINDS = ("work_schedule", "sort_changes", "training", "news")
CODE_LASTS = timedelta(minutes=10)
MAX_TRIES = 5
# after its code expires, an address nobody confirmed is kept this long
KEEP_UNCONFIRMED = timedelta(hours=1)
MAX_ADDRESS = 254

# one plain address: no name, no list, no line break, nothing outside ASCII
_ADDRESS = re.compile(r"[!#-'*+\-./0-9=?A-Z^_`a-z{|}~]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")


class SubscriptionError(Exception):
    """A refusal with a reason the person may be shown."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def clean_address(typed: str) -> str:
    address = typed.strip()
    if len(address) > MAX_ADDRESS or not _ADDRESS.fullmatch(address):
        raise SubscriptionError("That does not look like an email address.")
    return address


def _hash(account_id, code: str) -> str:
    return hashlib.sha256(f"{account_id}:{code}".encode()).hexdigest()


def mine(conn, account_id, *, now) -> dict:
    row = migrate.fetch_one(
        conn, "SELECT * FROM email_subscriptions WHERE account_id = %s", (account_id,)
    )
    if row is None:
        return {"address": None, "waiting": None, "kinds": dict.fromkeys(KINDS, False)}
    waiting = row["waiting_address"] and {
        "address": row["waiting_address"],
        "expired": now >= row["code_expires_at"] or row["code_tries"] >= MAX_TRIES,
    }
    return {
        "address": row["address"],
        "waiting": waiting,
        "kinds": {kind: row[kind] for kind in KINDS},
    }


def start(conn, account_id, address: str, *, now) -> str:
    """Keep the address as unproved and return the code to send to it."""
    code = f"{secrets.randbelow(1_000_000):06d}"
    migrate.execute(
        conn,
        "INSERT INTO email_subscriptions"
        " (account_id, stop_token, waiting_address, code_hash, code_expires_at)"
        " VALUES (%s, %s, %s, %s, %s)"
        " ON CONFLICT (account_id) DO UPDATE SET waiting_address = EXCLUDED.waiting_address,"
        " code_hash = EXCLUDED.code_hash, code_expires_at = EXCLUDED.code_expires_at,"
        " code_tries = 0",
        (account_id, secrets.token_urlsafe(32), address, _hash(account_id, code), now + CODE_LASTS),
    )
    return code


def confirm(conn, account_id, typed: str, *, now) -> None:
    """Commit after this even when it raises: a wrong try has to count."""
    row = migrate.fetch_one(
        conn,
        "UPDATE email_subscriptions SET code_tries = code_tries + 1"
        " WHERE account_id = %s AND waiting_address IS NOT NULL"
        " AND code_expires_at > %s AND code_tries < %s RETURNING code_hash",
        (account_id, now, MAX_TRIES),
    )
    if row is None:
        raise SubscriptionError("That code no longer works. Ask for a new one.")
    if not hmac.compare_digest(row["code_hash"], _hash(account_id, re.sub(r"\s", "", typed))):
        raise SubscriptionError("That is not the code. Check the email and try again.")
    # a new link too: the one in emails to an older address must not act on this one
    migrate.execute(
        conn,
        "UPDATE email_subscriptions SET address = waiting_address, confirmed_at = %s,"
        " stop_token = %s, waiting_address = NULL, code_hash = NULL, code_expires_at = NULL,"
        " code_tries = 0 WHERE account_id = %s",
        (now, secrets.token_urlsafe(32), account_id),
    )


def choose(conn, account_id, kinds: dict[str, bool]) -> None:
    if set(kinds) != set(KINDS):
        raise ValueError("every kind needs an answer")
    row = migrate.fetch_one(
        conn,
        "UPDATE email_subscriptions SET " + ", ".join(f"{kind} = %s" for kind in KINDS)
        + " WHERE account_id = %s AND address IS NOT NULL RETURNING account_id",
        (*(kinds[kind] for kind in KINDS), account_id),
    )
    if row is None:
        raise SubscriptionError("Confirm your email first.")


def forget_account(conn, account_id) -> None:
    migrate.execute(conn, "DELETE FROM email_subscriptions WHERE account_id = %s", (account_id,))


def stop(conn, token: str) -> None:
    """The link in an email. Says nothing about whether the token was real."""
    migrate.execute(conn, "DELETE FROM email_subscriptions WHERE stop_token = %s", (token,))


def purge_unconfirmed(conn, *, clock) -> None:
    before = clock.now() - KEEP_UNCONFIRMED
    migrate.execute(
        conn,
        "DELETE FROM email_subscriptions WHERE address IS NULL AND code_expires_at < %s",
        (before,),
    )
    migrate.execute(
        conn,
        "UPDATE email_subscriptions SET waiting_address = NULL, code_hash = NULL,"
        " code_expires_at = NULL, code_tries = 0 WHERE code_expires_at < %s",
        (before,),
    )
```

- [ ] **Step 5: Run** the same command. Expected: OK. Also run `$PY -m unittest backend.tests.test_db_migration`.
- [ ] **Step 6: Commit** `Email notices: the table and its rules`.

---

### Task 3: The setting, the code email and the routes

**Files:**
- Create: `backend/email_notices.py`, `backend/routers/email_notices.py`, `backend/tests/test_email_notice_routes.py`
- Modify: `backend/main.py` (imports, two limiters, router)

**Interfaces:**
- Consumes: Task 1 `mailer.send`, Task 2 `email_subscriptions`.
- Produces:
  - `email_notices.settings_from_environment() -> Settings | None`, `Settings(key, sender, app_url, tags)` and `Settings.allows(account: dict) -> bool`
  - `GET /api/email-notices` → `{"available": bool, "address", "waiting", "kinds"}`
  - `POST /api/email-notices/code {"address"}`, `POST /api/email-notices/confirm {"code"}`, `PUT /api/email-notices/kinds {four booleans}`, `DELETE /api/email-notices`; each answers the same shape as the GET. Refusals carry `detail`: 422 what was typed, 429 too many, 503 not sent, 404 not available.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_email_notice_routes.py`

```python
"""Asking for emails, over HTTP. Nothing here reaches the email service."""
import os
import re
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from backend import email_notices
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

    def _deliver(self, key, sender, to, subject, text):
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

    def test_switched_off_nobody_can_ask_but_anybody_can_stop(self):
        self._on(self.ana)
        with mock.patch.dict(os.environ, {"SORT_TESTER_EMAIL_NOTICES": ""}):
            self.assertEqual(self._ask(self.ana).status_code, 404)
            self.assertEqual(self.ana.put(f"{API}/kinds", json=ALL).status_code, 404)
            # the row in Settings stays for somebody who still has an address here
            self.assertTrue(self.ana.get(API).json()["available"])
            self.assertFalse(self.ana.delete(API).json()["available"])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it.** `$PY -m unittest backend.tests.test_email_notice_routes` fails: `cannot import name 'email_notices'`.

- [ ] **Step 3: Write `backend/email_notices.py`**

```python
"""Notices by email for the people who use the app: the switch and the words.

Off unless ``SORT_TESTER_EMAIL_NOTICES`` says who may ask for them:
``everyone``, or the tags of a few accounts, separated by commas, for a
rehearsal. It also needs the key, a sender on a verified domain (the
service's own sender reaches only the owner) and the app's public address,
which the link to stop is made of.
"""
import os
from dataclasses import dataclass, field

from backend.owner_email import FROM_ENV_VAR, KEY_ENV_VAR

WHO_ENV_VAR = "SORT_TESTER_EMAIL_NOTICES"
EVERYONE = "everyone"

CODE_SUBJECT = "Your Sort Quiz code"
CODE_TEXT = """\
Your code is {code}. It works for 10 minutes.
Type it in Sort Quiz: Settings, Email notices.
If you did not ask for it, ignore this email.

Tu código es {code}. Vale 10 minutos.
Escríbelo en Sort Quiz: Ajustes, Avisos por email.
Si no lo pediste, ignora este email.
"""


@dataclass(frozen=True)
class Settings:
    key: str = field(repr=False)
    sender: str
    app_url: str
    # None is everyone
    tags: frozenset[str] | None

    def allows(self, account: dict) -> bool:
        return self.tags is None or account["tag"] in self.tags


def settings_from_environment() -> Settings | None:
    who, key, sender, app_url = (
        os.environ.get(name, "").strip()
        for name in (WHO_ENV_VAR, KEY_ENV_VAR, FROM_ENV_VAR, "SORT_TESTER_APP_ORIGIN")
    )
    if not (who and key and sender and app_url):
        return None
    tags = None if who.lower() == EVERYONE else frozenset(
        tag.strip().lstrip("#").upper() for tag in who.split(",") if tag.strip()
    )
    return Settings(key, sender, app_url, tags)
```

- [ ] **Step 4: Write `backend/routers/email_notices.py`**

```python
"""Asking for notices by email. The rules live in
backend/auth/email_subscriptions.py; the switch in backend/email_notices.py."""
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from backend import email_notices, mailer
from backend.auth import email_subscriptions
from backend.routers import deps
from backend.routers.deps import current_account, get_plain_db, unprocessable
from backend.text_input import PlainText

logger = logging.getLogger(__name__)
router = APIRouter(tags=["email notices"])

PATH = "/api/email-notices"
TOO_MANY = "You asked for too many codes. Try again tomorrow."
NOT_SENT = "The email could not be sent. Try again in a few minutes."


class AddressRequest(BaseModel):
    address: PlainText = Field(max_length=300)


class CodeRequest(BaseModel):
    code: PlainText = Field(max_length=20)


class KindsRequest(BaseModel):
    work_schedule: bool
    sort_changes: bool
    training: bool
    news: bool


def _settings_for(account: dict) -> email_notices.Settings:
    found = email_notices.settings_from_environment()
    if found is None or not found.allows(account):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return found


def _state(conn, account: dict) -> dict:
    mine = email_subscriptions.mine(conn, account["id"], now=deps.CLOCK.now())
    found = email_notices.settings_from_environment()
    allowed = found is not None and found.allows(account)
    # somebody who already gave an address keeps the row that deletes it
    return {"available": allowed or bool(mine["address"] or mine["waiting"]), **mine}


@router.get(PATH)
def my_emails(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    return _state(conn, account)


@router.post(f"{PATH}/code")
def send_code(request: Request, payload: AddressRequest, account: dict = Depends(current_account)):
    settings = _settings_for(account)
    try:
        address = email_subscriptions.clean_address(payload.address)
    except email_subscriptions.SubscriptionError as error:
        raise unprocessable(error.reason) from None
    codes, codes_in_all = request.app.state.email_code_limiter, request.app.state.email_code_total
    taken = []
    for limiter, key in ((codes, f"account:{account['id']}"),
                         (codes, f"address:{address.lower()}"), (codes_in_all, "all")):
        if not limiter.reserve(key):
            for other, used in taken:
                other.release(used)
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=TOO_MANY)
        taken.append((limiter, key))
    with deps.db_connection() as conn:
        code = email_subscriptions.start(conn, account["id"], address, now=deps.CLOCK.now())
        conn.commit()
    # the database connection is given back while the email is on its way
    reason = mailer.send(settings.key, settings.sender, address,
                         email_notices.CODE_SUBJECT, email_notices.CODE_TEXT.format(code=code))
    if reason:
        logger.warning("email code not sent: %s", reason)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_SENT)
    with deps.db_connection() as conn:
        return _state(conn, account)


@router.post(f"{PATH}/confirm")
def confirm_code(
    payload: CodeRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    _settings_for(account)
    try:
        email_subscriptions.confirm(conn, account["id"], payload.code, now=deps.CLOCK.now())
    except email_subscriptions.SubscriptionError as error:
        conn.commit()  # the wrong try counts
        raise unprocessable(error.reason) from None
    conn.commit()
    return _state(conn, account)


@router.put(f"{PATH}/kinds")
def choose_kinds(
    payload: KindsRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    _settings_for(account)
    try:
        email_subscriptions.choose(conn, account["id"], payload.model_dump())
    except email_subscriptions.SubscriptionError as error:
        raise unprocessable(error.reason) from None
    conn.commit()
    return _state(conn, account)


@router.delete(PATH)
def turn_off(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    email_subscriptions.forget_account(conn, account["id"])
    conn.commit()
    return _state(conn, account)
```

- [ ] **Step 5: Wire it in `backend/main.py`.** Add `email_notices as email_notices_router` to the `from backend.routers import (...)` list, and after `address_attempt_limiter`:

```python
    # codes that prove an email address: three a day per account and per
    # address, and sixty in all, so a flood of them cannot use up the email
    # service's hundred a day
    application.state.email_code_limiter = AddressAttemptLimiter(
        max_attempts=3, window_seconds=86400.0)
    application.state.email_code_total = AddressAttemptLimiter(
        max_attempts=60, window_seconds=86400.0)
```

and after the other routers: `application.include_router(email_notices_router.router)`.

- [ ] **Step 6: Run** `$PY -m unittest backend.tests.test_email_notice_routes`. Expected: OK.
- [ ] **Step 7: Commit** `Email notices: ask, confirm, choose and turn off`.

---

### Task 4: The link to stop

**Files:**
- Modify: `backend/routers/email_notices.py`, `backend/origin_guard.py`, `backend/tests/test_email_notice_routes.py`, `backend/tests/test_origin_guard.py`

**Interfaces:**
- Produces: `GET` and `POST /stop-emails/{token}`, and `email_notices_router.stop_url(settings, token: str) -> str` for the sending plan (link in the text and the `List-Unsubscribe` header).

- [ ] **Step 1: Write the failing tests.** Add to `RouteTests`:

```python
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
```

and to `backend/tests/test_origin_guard.py`:

```python
class StopLinkTests(unittest.TestCase):
    """The one write a stranger may make: a mail program's stop button."""

    def test_only_that_address_and_only_post(self):
        app, token = client(), "a" * 43
        foreign = {"Origin": "https://mail.example"}
        # the database is not configured here, so being let through is a 500
        self.assertNotEqual(app.post(f"/stop-emails/{token}", headers=foreign).status_code, 403)
        for method, path in (("DELETE", f"/stop-emails/{token}"), ("POST", "/stop-emails/short"),
                             ("POST", f"/stop-emails/{token}/more"),
                             ("POST", f"/api/stop-emails/{token}"),
                             ("DELETE", "/api/email-notices")):
            with self.subTest(path):
                self.assertEqual(app.request(method, path, headers=foreign).status_code, 403)
```

- [ ] **Step 2: Run both.** `$PY -m unittest backend.tests.test_email_notice_routes backend.tests.test_origin_guard` fails with 404 and 403.

- [ ] **Step 3: Add the exception in `backend/origin_guard.py`.** `import re` at the top, then:

```python
# The one exception: the link in an email that turns the emails off. A mail
# program presses it from its own servers, so it states no origin of ours. It
# reads no cookie, needs the 43-character token and can only turn emails off.
_STOP_LINK = re.compile(r"/stop-emails/[A-Za-z0-9_-]{43}")
```

and in `guard_cross_site_writes`, after the first `if`:

```python
        if request.method == "POST" and _STOP_LINK.fullmatch(request.url.path):
            return await call_next(request)
```

Add one line to the module's "Allowed" list: ``- a POST to `/stop-emails/<token>`, from anywhere (see `_STOP_LINK`).``

- [ ] **Step 4: Add the page to `backend/routers/email_notices.py`** (import `HTMLResponse` from `fastapi.responses`)

```python
_STOP_WORDS = {
    "en": {
        "ask": "Stop the emails?", "button": "Stop all emails",
        "what": "You will get no more emails from Sort Quiz, and your address is deleted."
                " Your account stays the same.",
        "some": "To keep some of them, open Settings, Email notices in the app.",
        "done": "The emails are off",
        "after": "Your address is deleted. You can turn the emails on again in the app:"
                 " Settings, Email notices.",
    },
    "es": {
        "ask": "¿Dejar de recibir emails?", "button": "Dejar de recibir todos",
        "what": "No recibirás más emails de Sort Quiz y tu dirección se borra."
                " Tu cuenta sigue igual.",
        "some": "Para conservar algunos, abre Ajustes, Avisos por email en la app.",
        "done": "Ya no recibirás emails",
        "after": "Tu dirección se borró. Puedes volver a activarlos en la app:"
                 " Ajustes, Avisos por email.",
    },
}
_STOP_PAGE = """<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sort Quiz</title>
<style>
:root{{--bg:#fbf4e8;--ink:#2b1c10;--muted:#6b5945}}
@media (prefers-color-scheme:dark){{:root{{--bg:#140d09;--ink:#fffdf8;--muted:#c9bbab}}}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 Inter,-apple-system,"Segoe UI",sans-serif}}
main{{max-width:460px;margin:0 auto;padding:56px 20px}}
b{{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:13px;background:#f0b93a;color:#3b2a12}}
h1{{font-size:30px;line-height:1.15;margin:18px 0 10px}}
p{{color:var(--muted);margin:0 0 20px}}
button{{width:100%;min-height:52px;margin:0 0 20px;border:0;border-radius:14px;background:#f0b93a;color:#2a1c0a;font:inherit;font-weight:800;cursor:pointer}}
button:focus-visible{{outline:3px solid var(--ink);outline-offset:3px}}
</style>
</head>
<body><main><b>RJ</b>{body}</main></body>
</html>"""


def stop_url(settings: email_notices.Settings, token: str) -> str:
    return f"{settings.app_url.rstrip('/')}/stop-emails/{token}"


def _stop_page(request: Request, *, done: bool) -> HTMLResponse:
    first = request.headers.get("accept-language", "").strip().lower()
    lang = "es" if first.startswith("es") else "en"
    words = _STOP_WORDS[lang]
    if done:
        body = f"<h1>{words['done']}</h1><p>{words['after']}</p>"
    else:
        body = (f"<h1>{words['ask']}</h1><p>{words['what']}</p>"
                f'<form method="post"><button>{words["button"]}</button></form>'
                f"<p>{words['some']}</p>")
    return HTMLResponse(_STOP_PAGE.format(lang=lang, body=body),
                        headers={"Cache-Control": "no-store"})


# Opening the link changes nothing: mail scanners open links by themselves.
@router.get("/stop-emails/{token}", include_in_schema=False)
def stop_page(request: Request, token: str):
    return _stop_page(request, done=False)


@router.post("/stop-emails/{token}", include_in_schema=False)
def stop_emails(request: Request, token: str, conn=Depends(get_plain_db)):
    email_subscriptions.stop(conn, token)
    conn.commit()
    return _stop_page(request, done=True)
```

- [ ] **Step 5: Run both again.** Expected: OK.
- [ ] **Step 6: Check no token is logged.** `grep -n "no-access-log" infra/azure/app.Dockerfile` must find the server's start line: the token is in the address.
- [ ] **Step 7: Commit** `Email notices: the link to stop`.

---

### Task 5: Forgetting the address

**Files:**
- Modify: `backend/auth/deletion.py` (`_apply`), `backend/retention.py`, `backend/tests/test_email_notice_routes.py`, `infra/azure/restore-runbook.md` (step 4), `infra/azure/container-apps-app.md` (§11)

- [ ] **Step 1: Write the failing tests.** Add to `RouteTests` (and `from datetime import datetime, timedelta, timezone`, `from types import SimpleNamespace`, `from backend import retention` at the top):

```python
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
```

- [ ] **Step 2: Run them.** Both fail: a token is still there.
- [ ] **Step 3: Implement.** In `backend/auth/deletion.py` add `email_subscriptions` to the `backend.auth` import, and in `_apply` after `profile_photos.forget_account(...)`:

```python
        # and the email address, if it gave one
        email_subscriptions.forget_account(conn, account_id)
```

In `backend/retention.py` add `email_subscriptions` to the import list, and before the final `conn.commit()`:

```python
    # an email address nobody confirmed goes an hour after its code expires
    email_subscriptions.purge_unconfirmed(conn, clock=clock)
```

- [ ] **Step 4: Restore runbook.** In `infra/azure/restore-runbook.md`, at the end of "Step 4", before "Limits of this step":

````markdown
Then turn every email notice off. Somebody who had turned them off after the
restore point is back on the list, and nothing outside the database says who:

```sh
psql -X -v ON_ERROR_STOP=1 -c "DELETE FROM email_subscriptions" \
  -c "SELECT count(*) AS subscriptions_left FROM email_subscriptions"
```

`subscriptions_left` must be `0`. People who want the emails sign up again;
say so on the notice board. Not rehearsed yet.
````

- [ ] **Step 5: Setup guide.** At the end of §11 of `infra/azure/container-apps-app.md`, before "What this runbook does not do":

````markdown
### 11a. Email notices for the people who use the app

Off unless `SORT_TESTER_EMAIL_NOTICES` is set. It needs three things first:

1. Migration 0064, and `SELECT, INSERT, UPDATE, DELETE` on
   `email_subscriptions` for the runtime role (§1d-i).
2. A sending subdomain verified at Resend, and `SORT_TESTER_EMAIL_FROM` set to
   a sender on it. Without it Resend delivers only to its own account.
3. `SORT_TESTER_APP_ORIGIN`, already set by the template: the link to stop uses it.

For a rehearsal the value is the tags of the people taking part, separated by
commas. For everybody it is `everyone`. The privacy page must already say so:
the change that updates it is merged and deployed before this is set.

```sh
az containerapp update -n ca-sort-app-stg -g rg-sort-tester-staging \
  --set-env-vars SORT_TESTER_EMAIL_NOTICES=<tags-or-everyone> \
  --query "properties.provisioningState" -o tsv
```

To stop new sign-ups, remove the setting. People who signed up can still turn
the emails off.
````

- [ ] **Step 6: Run** `$PY -m unittest backend.tests.test_email_notice_routes backend.tests.test_auth_deletion backend.tests.test_owner_account_deletion backend.tests.test_retention_sweep_interval`. Expected: OK. Then run the docs hygiene test named in CI.
- [ ] **Step 7: Commit** `Email notices: the address goes with the account, the sweep and a restore`.

---

### Task 6: The screens

**Files:**
- Create: `src/emailNotices.js`, `tests/email-notices.test.mjs`
- Modify: `src/profileScreens.js` (import, `fillSettings`), `src/i18n.js`, `index.html` (`modulepreload`, styles), `mockups/handler-preview.css` (generated)

**Interfaces:**
- Consumes: the routes of Task 3.
- Produces: `createEmailNotices({ labPage, t, esc, ICONS, api, apiSend, stopQuizClock, toSettings }) -> { open(), paintRow(row) }`.

- [ ] **Step 1: Write the failing test** in `tests/email-notices.test.mjs`

```js
// Email notices in Settings: the three screens, run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';
import { standInPage } from './helpers/stand-in-page.mjs';

const { modules: [emails], cleanup } = await loadAppModules(['src/emailNotices.js']);
test.after(cleanup);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const KINDS = { work_schedule: true, sort_changes: false, training: false, news: false };
const NEW = { available: true, address: null, waiting: null, kinds: KINDS };

async function run(state, answer = { ok: true, data: NEW }) {
  const page = standInPage();
  const drawn = [];
  const sent = [];
  const screens = emails.createEmailNotices({
    labPage: (html) => { drawn.push(html); return page.element(); },
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
    esc: (text) => String(text ?? '').replace(/</g, '&lt;'),
    ICONS: new Proxy({}, { get: () => '' }),
    api: async () => state,
    apiSend: async (...call) => { sent.push(call); return answer; },
    stopQuizClock() {}, toSettings() {},
  });
  await screens.open();
  return { page, drawn, sent, screens };
}

test('each state opens its own screen', async () => {
  assert.match((await run(NEW)).drawn.at(-1), /id="email-address"/);
  const waiting = await run({ ...NEW, waiting: { address: '<b>@x.co', expired: false } });
  assert.match(waiting.drawn.at(-1), /id="email-code"[^>]*autocomplete="one-time-code"/);
  assert.doesNotMatch(waiting.drawn.at(-1), /<b>@x\.co/, 'the address is escaped');
  const on = (await run({ ...NEW, address: 'ana@example.com' })).drawn.at(-1);
  assert.equal((on.match(/data-kind="/g) || []).length, 4);
  assert.match(on, /data-kind="work_schedule" checked/);
  assert.doesNotMatch(on, /data-kind="news" checked/);
});

test('an expired code says so, and offers a new one', async () => {
  const { drawn } = await run({ ...NEW, waiting: { address: 'a@b.co', expired: true } });
  assert.match(drawn.at(-1), /That code no longer works\. Ask for a new one\./);
});

test('every button works, answered or refused, and with the server away', async () => {
  for (const state of [NEW, { ...NEW, waiting: { address: 'a@b.co', expired: false } }, { ...NEW, address: 'a@b.co' }, null]) {
    for (const answer of [{ ok: true, data: NEW }, { ok: false, reason: 'no' }]) {
      const { page } = await run(state, answer);
      await page.pressEverything(40);
    }
  }
});

test('the row shows only where the server offers it', async () => {
  for (const [state, hidden] of [[NEW, false], [{ ...NEW, available: false }, true], [null, true]]) {
    const { screens } = await run(state);
    const row = { hidden: true, addEventListener() {} };
    await screens.paintRow(row);
    assert.equal(row.hidden, hidden);
  }
  const profile = read('src/profileScreens.js');
  assert.match(profile, /<button id="profile-emails" class="lab-choice" type="button" hidden>/);
});

test('every word has Spanish, the server\'s reasons too', () => {
  const i18n = read('src/i18n.js');
  const said = [...read('src/emailNotices.js').matchAll(/(?:\bt\(|label: |detail: )'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]);
  const server = [...(read('backend/routers/email_notices.py') + read('backend/auth/email_subscriptions.py'))
    .matchAll(/(?:TOO_MANY = |NOT_SENT = |SubscriptionError\()"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(said.length > 20 && server.length === 6, `${said.length} words, ${server.length} reasons`);
  for (const text of [...said, ...server]) assert.ok(i18n.includes(`'${text}': '`), `no Spanish: ${text}`);
});
```

- [ ] **Step 2: Run it.** `node --test tests/email-notices.test.mjs` fails: `src/emailNotices.js` not found.

- [ ] **Step 3: Write `src/emailNotices.js`**

```js
// Notices by email, in Settings: type an address, prove it with a code,
// choose the kinds, or turn it all off. The server decides everything; which
// screen opens follows from what it answers.
const KINDS = [
  { id: 'work_schedule', label: 'Work schedule', detail: 'Hours and days' },
  { id: 'sort_changes', label: 'Sort changes', detail: 'A code that goes to another belt' },
  { id: 'training', label: 'Training & Quiz Cup', detail: 'Practice, the competition, start dates' },
  { id: 'news', label: 'News', detail: 'What is new in the app' },
];
const PATH = '/email-notices';

export function createEmailNotices({ labPage, t, esc, ICONS, api, apiSend, stopQuizClock, toSettings }) {
  const head = (eyebrow, title) => `<p class="lab-eyebrow">${esc(t(eyebrow))}</p><h1 class="lab-title">${esc(t(title))}</h1>`;
  const said = (text = '') => `<p class="notice" id="email-said" role="status"${text ? '' : ' hidden'}>${esc(text)}</p>`;

  function say(view, text, done = false) {
    const line = view.querySelector('#email-said');
    line.hidden = false;
    line.classList.toggle('done', done);
    line.textContent = text;
  }

  // One request at a time from one button. The new state on success, else
  // null with the reason on the screen.
  async function ask(view, button, method, path, body) {
    button.disabled = true;
    const result = await apiSend(method, path, body);
    button.disabled = false;
    if (result.ok && result.data) return result.data;
    say(view, t(result.reason || 'That did not work.'));
    return null;
  }

  async function open() {
    const state = await api(PATH);
    if (!state) return showAway();
    return show(state);
  }

  function show(state) {
    if (state.waiting) return showCode(state);
    return state.address ? showKinds(state) : showAddress(state);
  }

  function showAway() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <p class="lab-intro" role="status">${esc(t('Could not load this. Try again in a moment.'))}</p>
        <button id="email-back" class="ghost" type="button">${esc(t('Back'))}</button>
      </section>
    `, 'profile', open);
    view.querySelector('#email-back').addEventListener('click', toSettings);
    return view;
  }

  function showAddress(state) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <p class="lab-intro">${esc(t('Get an email when there is something new. You choose what, and you can stop at any time.'))}</p>
        <form id="email-form" novalidate>
          <label class="field"><span>${esc(t('Your email'))}</span>
            <input id="email-address" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"></label>
          ${said()}
          <button id="email-go" class="primary" type="submit">${esc(t('Send me a code'))}</button>
          <button id="email-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        </form>
        <p class="lab-intro">${esc(t('Nobody in the app can see your email. It is deleted when you turn this off or delete your account.'))}</p>
      </section>
    `, 'profile', () => showAddress(state));
    view.querySelector('#email-cancel').addEventListener('click', () => (state.address ? show(state) : toSettings()));
    view.querySelector('#email-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = await ask(view, view.querySelector('#email-go'), 'POST', `${PATH}/code`, { address: view.querySelector('#email-address').value });
      if (next) show(next);
    });
    return view;
  }

  function showCode(state) {
    stopQuizClock();
    const { address, expired } = state.waiting;
    const view = labPage(`
      <section class="lab-screen">
        ${head('Email notices', 'Type the code')}
        <p class="lab-intro">${esc(t('We sent a 6-digit code to {address}. It works for 10 minutes.', { address }))}</p>
        <form id="email-form" novalidate>
          <label class="field"><span>${esc(t('Code'))}</span>
            <input id="email-code" class="email-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>
          ${said(expired ? t('That code no longer works. Ask for a new one.') : '')}
          <button id="email-go" class="primary" type="submit">${esc(t('Confirm'))}</button>
          <button id="email-again" class="ghost" type="button">${esc(t('Send a new code'))}</button>
          <button id="email-other" class="ghost" type="button">${esc(t('Use another email'))}</button>
        </form>
        <p class="lab-intro">${esc(t('Nothing arrived? Look in spam. You can ask for up to 3 codes a day.'))}</p>
      </section>
    `, 'profile', () => showCode(state));
    view.querySelector('#email-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = await ask(view, view.querySelector('#email-go'), 'POST', `${PATH}/confirm`, { code: view.querySelector('#email-code').value });
      if (next) show(next);
    });
    view.querySelector('#email-again').addEventListener('click', async (event) => {
      const next = await ask(view, event.currentTarget, 'POST', `${PATH}/code`, { address });
      if (next) say(view, t('A new code is on its way.'), true);
    });
    view.querySelector('#email-other').addEventListener('click', () => showAddress(state));
    return view;
  }

  function showKinds(state) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <div class="email-row">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.recoveryMessages}</span>
          <span><b>${esc(state.address)}</b><small>${esc(t('Confirmed'))}</small></span>
          <button id="email-change" class="ghost" type="button">${esc(t('Change'))}</button>
        </div>
        <p class="lab-eyebrow" id="email-kinds-label">${esc(t('Send me'))}</p>
        <div class="email-kinds" role="group" aria-labelledby="email-kinds-label">
          ${KINDS.map(({ id, label, detail }) => `
          <label class="check-row">
            <input type="checkbox" data-kind="${id}"${state.kinds[id] ? ' checked' : ''}>
            <span class="check-box" aria-hidden="true"></span>
            <span class="check-label">${esc(t(label))}<small>${esc(t(detail))}</small></span>
          </label>`).join('')}
        </div>
        ${said()}
        <button id="email-save" class="primary" type="button">${esc(t('Save'))}</button>
        <button id="email-off" class="ghost danger" type="button">${esc(t('Turn off and delete my email'))}</button>
        <button id="email-back" class="ghost" type="button">${esc(t('Back'))}</button>
      </section>
    `, 'profile', () => showKinds(state));
    view.querySelector('#email-back').addEventListener('click', toSettings);
    view.querySelector('#email-change').addEventListener('click', () => showAddress(state));
    view.querySelector('#email-save').addEventListener('click', async (event) => {
      const kinds = Object.fromEntries([...view.querySelectorAll('[data-kind]')].map((box) => [box.dataset.kind, box.checked]));
      const next = await ask(view, event.currentTarget, 'PUT', `${PATH}/kinds`, kinds);
      if (!next) return;
      // kept, so changing the language redraws what was saved
      state = next;
      const none = !Object.values(next.kinds).some(Boolean);
      say(view, t(none ? 'Saved. Nothing is ticked, so you get no emails.' : 'Saved.'), true);
    });
    view.querySelector('#email-off').addEventListener('click', async (event) => {
      const next = await ask(view, event.currentTarget, 'DELETE', PATH);
      if (next) toSettings();
    });
    return view;
  }

  // The row in Settings is absent, not disabled, where it is not offered.
  async function paintRow(row) {
    row.addEventListener('click', open);
    const state = await api(PATH);
    if (state?.available) row.hidden = false;
  }

  return { open, paintRow };
}
```

- [ ] **Step 4: Put the row in Settings.** In `src/profileScreens.js` import `createEmailNotices` from `./emailNotices.js`; before `fillSettings`:

```js
  const emails = createEmailNotices({
    labPage, t, esc, ICONS, api, apiSend, stopQuizClock,
    toSettings: () => showProfile('settings'),
  });
```

In `fillSettings`, after the Color vision row:

```js
      <button id="profile-emails" class="lab-choice" type="button" hidden>
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.recoveryMessages}</span>
        <span><strong>${esc(t('Email notices'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
```

and beside the other listeners: `emails.paintRow(panel.querySelector('#profile-emails'));`. In `tests/profile-screens-run.test.mjs` add to `ANSWERS`: `'/email-notices': { available: true, address: null, waiting: null, kinds: {} },` and `'Email notices'` to `EVERY_SCREEN`. In `tests/settings-order.test.mjs` add `'profile-emails',` to `WANTED`, after `'profile-color-vision'`: the owner approved that place in the mockup.

- [ ] **Step 5: Spanish**, in `src/i18n.js`. Skip a line whose English is already there (`Cancel`, `Back` and others are); a second one would silently win.

```js
  'Email notices': 'Avisos por email',
  'Get an email when there is something new. You choose what, and you can stop at any time.': 'Recibe un email cuando haya algo nuevo. Tú eliges qué, y puedes dejarlo cuando quieras.',
  'Your email': 'Tu email',
  'Send me a code': 'Enviarme un código',
  'Nobody in the app can see your email. It is deleted when you turn this off or delete your account.': 'Nadie en la app puede ver tu email. Se borra cuando lo desactivas o eliminas tu cuenta.',
  'Type the code': 'Escribe el código',
  'We sent a 6-digit code to {address}. It works for 10 minutes.': 'Enviamos un código de 6 números a {address}. Vale 10 minutos.',
  'Code': 'Código',
  'Confirm': 'Confirmar',
  'Send a new code': 'Enviar un código nuevo',
  'A new code is on its way.': 'Un código nuevo va en camino.',
  'Use another email': 'Usar otro email',
  'Nothing arrived? Look in spam. You can ask for up to 3 codes a day.': '¿No llegó nada? Mira en spam. Puedes pedir hasta 3 códigos al día.',
  'Confirmed': 'Confirmado',
  'Change': 'Cambiar',
  'Send me': 'Quiero recibir',
  'Work schedule': 'Horario de trabajo',
  'Hours and days': 'Horas y días',
  'Sort changes': 'Cambios del sort',
  'A code that goes to another belt': 'Un código que va a otro color',
  'Training & Quiz Cup': 'Práctica y Quiz Cup',
  'Practice, the competition, start dates': 'Práctica, competencia y fechas de inicio',
  'News': 'Novedades',
  'What is new in the app': 'Lo nuevo en la app',
  'Save': 'Guardar',
  'Saved.': 'Guardado.',
  'Saved. Nothing is ticked, so you get no emails.': 'Guardado. No hay nada marcado, así que no recibes emails.',
  'Turn off and delete my email': 'Desactivar y borrar mi email',
  'Could not load this. Try again in a moment.': 'No se pudo cargar. Inténtalo de nuevo en un momento.',
  'That does not look like an email address.': 'Eso no parece una dirección de email.',
  'That is not the code. Check the email and try again.': 'Ese no es el código. Revisa el email e inténtalo de nuevo.',
  'That code no longer works. Ask for a new one.': 'Ese código ya no sirve. Pide uno nuevo.',
  'Confirm your email first.': 'Primero confirma tu email.',
  'You asked for too many codes. Try again tomorrow.': 'Pediste demasiados códigos. Inténtalo mañana.',
  'The email could not be sent. Try again in a few minutes.': 'No se pudo enviar el email. Inténtalo en unos minutos.',
```

- [ ] **Step 6: Styles and preload**, in `index.html`: `<link rel="modulepreload" href="src/emailNotices.js">` beside the others, and after `.check-label`:

```css
  /* Email notices, in Settings: the address in use and the four kinds. */
  .email-row { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 18px; background: var(--panel); }
  .email-row > span:nth-child(2) { flex: 1; min-width: 0; }
  .email-row b { display: block; font-size: 15px; overflow-wrap: anywhere; }
  .email-row small, .email-kinds small { display: block; margin-top: 2px; color: var(--muted); font-size: 13px; font-weight: 500; }
  .email-row .ghost { flex: none; width: auto; min-height: 44px; margin: 0; padding: 9px 13px; font-size: 13px; }
  .email-kinds { border: 1px solid var(--line); border-radius: 18px; background: var(--panel); padding: 4px 14px; }
  .email-kinds .check-row { padding: 11px 0; }
  .email-kinds .check-row + .check-row { border-top: 1px solid var(--line); }
  .email-kinds .check-label { font-size: 15px; }
  .email-code { letter-spacing: .24em; text-align: center; font-size: 26px; font-weight: 800; font-variant-numeric: tabular-nums; }
```

Then `node tools/build-handler-preview-css.mjs`.

- [ ] **Step 7: Run** `node --test tests/*.test.mjs`. Expected: every test passes.
- [ ] **Step 8: See it.** Start the real app with a local database and the four settings of Task 3's `ON`, a key that is not real and `SORT_TESTER_APP_ORIGIN` on the local address. The code cannot arrive, so read the 503 message on the screen, then confirm an address by calling `email_subscriptions.start` in a Python shell on the local database and typing the code it returns. Compare with mockup screens 1 to 4 and 10 at 375 px, light and dark, English and Spanish.
- [ ] **Step 9: Commit** `Email notices: the row and the screens in Settings`.

**Tasks 1 to 6 are one pull request.** Nobody sees anything after it: the setting is off.

---

### Task 7: What the app says about email (its own pull request, held for the launch)

Open it only when sending (issue 660) is ready. Merge and deploy it **before** `SORT_TESTER_EMAIL_NOTICES` is set for the first time, rehearsal included.

**Files:**
- Modify: `assets/privacy/privacy-en.html`, `privacy-es.html`, `src/profileScreens.js`, `src/i18n.js`, `docs/player-manual/manual.en.md`, `manual.es.md` and the PDFs, `src/auth.js` (`MANUAL_VERSION`), `docs/superpowers/specs/2026-11-07-ranked-decision-record.md`, `tests/privacy-page.test.mjs`, `tests/trimmed-subtitles.test.mjs`

- [ ] **Step 1: Write the failing test** in `tests/privacy-page.test.mjs`

```js
test('the pages say what email notices keep, who delivers them and how to stop', () => {
  assert.match(pages.en, /Your email address, only if you ask for email notices:<\/strong>[^<]*Resend[^<]*delivers/);
  assert.match(pages.en, /Email address: until you turn the emails off or delete your account\. An address you do not confirm is removed within 24 hours\./);
  assert.match(pages.es, /Tu dirección de email, solo si pides los avisos por email:<\/strong>[^<]*Resend[^<]*entrega/);
  assert.match(pages.es, /Dirección de email: hasta que desactives los emails o elimines tu cuenta\. Una dirección que no confirmas se borra en 24 horas\./);
  for (const html of Object.values(pages)) assert.doesNotMatch(html, /No email address|Sin correo electrónico/);
});
```

- [ ] **Step 2: Privacy pages.** English, as list items in "What we keep", "How long we keep it" and "Your choices", then the changed first item of "What we don’t do":

```html
<li><strong>Your email address, only if you ask for email notices:</strong> we use it to send the kinds of notice you tick, and nothing else. Nobody in the app can see it. A company called Resend delivers the emails, so it receives your address and the text of each email.</li>
<li>Email address: until you turn the emails off or delete your account. An address you do not confirm is removed within 24 hours. We keep which notices were sent to your account, without the address, for 30 days. Resend keeps its own record of delivered emails for a time it sets.</li>
<li>Change or stop email notices any time in Profile → Settings → Email notices, or with the link in every email.</li>
<li>No tracking cookies and no ads. We do not sell anything about you, and share only what an email notice needs to reach you.</li>
```

Spanish, in the same places:

```html
<li><strong>Tu dirección de email, solo si pides los avisos por email:</strong> la usamos para enviarte los tipos de aviso que marcas, y para nada más. Nadie en la app puede verla. Una empresa llamada Resend entrega los emails, así que recibe tu dirección y el texto de cada email.</li>
<li>Dirección de email: hasta que desactives los emails o elimines tu cuenta. Una dirección que no confirmas se borra en 24 horas. Guardamos qué avisos se enviaron a tu cuenta, sin la dirección, durante 30 días. Resend guarda su propio registro de los emails entregados durante el tiempo que ella decide.</li>
<li>Cambia o detén los avisos por email cuando quieras en Perfil → Ajustes → Avisos por email, o con el enlace que viene en cada email.</li>
<li>Sin cookies de rastreo y sin anuncios. No vendemos nada sobre ti, y solo compartimos lo que un aviso por email necesita para llegarte.</li>
```

Update "Last updated" in both. Before merging, read Resend's current retention on its own site; if it states a number for the plan in use, write the number.

- [ ] **Step 3: Deletion screen.** In `src/profileScreens.js` the two constants say "your profile, email, quiz history and points", as Decision 14 first had it, and the comment above them loses the sentence about the missing word. Change the two keys in `src/i18n.js` to match, with "tu perfil, tu email, tu historial de pruebas y tus puntos" in the Spanish, and the pattern in `tests/trimmed-subtitles.test.mjs`.

- [ ] **Step 4: Manual.** Replace in both languages: "There is no email." with "You do not need an email." / "No hay correo." with "No necesitas un correo."; and the last quote with "We never ask for your real name, employee ID or phone. Your email is optional, only for email notices (Settings)." / "Nunca pedimos tu nombre real, tu número de empleado ni tu teléfono. Tu correo es opcional, solo para los avisos por email (Ajustes)." Rebuild the PDFs with `docs/player-manual/build_pdf.py` and bump `MANUAL_VERSION`.

- [ ] **Step 5: Decision record.** In Decision 14 replace the bold sentence about no email address with: "**Email (owner decision 2026-12-27, supersedes 2026-11-14):** an address is collected only from a signed-in person who asks for email notices, is used only for those, and is deleted when they turn them off or delete the account. It is never used to sign in or to recover access." Under Decision 15's heading add: "**Update (2026-12-27, owner decision):** people may ask for notices by email; see the [design](2026-12-27-email-notices-design.md). The one-time reminder itself stays withdrawn."

- [ ] **Step 6: Run** `node --test tests/*.test.mjs`. Expected: every test passes. Commit `What the app says about email`.

---

## After this plan

1. Domain (issue 658): the owner adds the records at name.com. It blocks real codes, not this code.
2. The plan for sending (issue 660). It must also cancel, in the restore step of the runbook, every send that had not finished.
3. Rehearsal (issue 661): Task 7 deployed, then the setting with a few tags.
