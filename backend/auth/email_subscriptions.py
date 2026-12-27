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
import string
from datetime import timedelta

from backend.db import migrate

# the kinds the owner writes a notice for, and the one the app sends by itself
NOTICE_KINDS = ("work_schedule", "sort_changes", "training", "news")
KINDS = (*NOTICE_KINDS, "duels")
CODE_LASTS = timedelta(minutes=10)
MAX_TRIES = 5
# after its code expires, an address nobody confirmed is kept this long
KEEP_UNCONFIRMED = timedelta(hours=1)
MAX_ADDRESS = 254

# one plain address: no name, no list, no line break, nothing outside ASCII
_IN_DOMAIN = frozenset(string.ascii_letters + string.digits + "-")
_BEFORE_AT = _IN_DOMAIN | frozenset("!#$%&'*+./=?^_`{|}~")


class SubscriptionError(Exception):
    """A refusal with a reason the person may be shown."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _is_one_address(text: str) -> bool:
    name, _, domain = text.partition("@")
    parts = domain.split(".")
    return (bool(name) and _BEFORE_AT.issuperset(name) and len(parts) > 1
            and all(part and _IN_DOMAIN.issuperset(part) for part in parts))


def clean_address(typed: str) -> str:
    address = typed.strip()
    if len(address) > MAX_ADDRESS or not _is_one_address(address):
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


def drop_waiting(conn, account_id) -> None:
    """The code never left. What was typed goes; an address in use stays."""
    _drop_waiting(conn, "account_id = %s", account_id)


def _drop_waiting(conn, which: str, value) -> None:
    migrate.execute(
        conn, f"DELETE FROM email_subscriptions WHERE address IS NULL AND {which}", (value,)
    )
    migrate.execute(
        conn,
        "UPDATE email_subscriptions SET waiting_address = NULL, code_hash = NULL,"
        f" code_expires_at = NULL, code_tries = 0 WHERE {which}",
        (value,),
    )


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
    """A page opened before duels existed does not name them: they stay."""
    if not set(NOTICE_KINDS) <= set(kinds) <= set(KINDS):
        raise ValueError("every kind needs an answer")
    named = [kind for kind in KINDS if kind in kinds]
    row = migrate.fetch_one(
        conn,
        "UPDATE email_subscriptions SET " + ", ".join(f"{kind} = %s" for kind in named)
        + " WHERE account_id = %s AND address IS NOT NULL RETURNING account_id",
        (*(kinds[kind] for kind in named), account_id),
    )
    if row is None:
        raise SubscriptionError("Confirm your email first.")


def forget_account(conn, account_id) -> None:
    migrate.execute(conn, "DELETE FROM email_subscriptions WHERE account_id = %s", (account_id,))


def stop(conn, token: str) -> None:
    """The link in an email. Says nothing about whether the token was real.
    Two accounts may share an address and get one email, so the link stops
    every account that uses it: the page promises no more emails."""
    migrate.execute(
        conn,
        "DELETE FROM email_subscriptions WHERE stop_token = %s OR lower(address) ="
        " (SELECT lower(address) FROM email_subscriptions WHERE stop_token = %s)",
        (token, token),
    )


def purge_unconfirmed(conn, *, clock) -> None:
    _drop_waiting(conn, "code_expires_at < %s", clock.now() - KEEP_UNCONFIRMED)
