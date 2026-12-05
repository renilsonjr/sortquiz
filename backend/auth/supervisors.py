"""Supervisor accounts: a request, and the owner's decision (#564).

A supervisor is a second kind of account. Anybody may tick "I am a
supervisor" when signing up, and an account that already exists may ask
from Settings; either way that only records a request, and the account
is a regular player account until the owner approves it. The owner may
decline a request and may remove a supervisor later; both put the account
back to a regular player and touch nothing else: points, badge and history
stay where they are.

Supervisors play Quiz Cup for points and badges but do not compete for the
hats (owner decision, 2026-12-04). So one account is never both: an
account approved for a hat cannot be made a supervisor until that approval
is withdrawn, and ``backend.auth.eligibility`` refuses the other way round.
The official standings leave supervisors out as well, so the rule holds
even if the two decisions ever race.
"""
from uuid import UUID

from backend.auth.owner import is_active_owner
from backend.db import migrate

REQUESTED = "requested"
APPROVED = "approved"

# the owner's screen is one short list; a cap keeps a flood of sign-ups
# from turning it into a page that cannot be read
MAX_ROWS = 200


class SupervisorError(Exception):
    """A refusal with a reason the owner may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def _require_owner(conn, owner_account_id) -> None:
    if not is_active_owner(conn, owner_account_id):
        raise SupervisorError("Only the owner may decide supervisors.", forbidden=True)


def listing(conn, owner_account_id) -> dict:
    """Open requests and current supervisors, for the owner's screen.

    Name, tag and when the account was created. Nothing of anybody's
    record: deciding who is a supervisor does not need one.
    """
    _require_owner(conn, owner_account_id)
    rows = migrate.fetch_all(
        conn,
        "SELECT id AS account_id, username, tag, created_at, supervisor_status"
        " FROM accounts"
        " WHERE deleted_at IS NULL AND supervisor_status IS NOT NULL"
        f" ORDER BY created_at, id LIMIT {MAX_ROWS}",
    )
    return {
        "requests": [row for row in rows if row["supervisor_status"] == REQUESTED],
        "supervisors": [row for row in rows if row["supervisor_status"] == APPROVED],
    }


def _locked(conn, account_id: UUID) -> dict:
    row = migrate.fetch_one(
        conn,
        "SELECT id, username, tag, is_owner, supervisor_status FROM accounts"
        " WHERE id = %s AND deleted_at IS NULL FOR UPDATE",
        (account_id,),
    )
    if row is None:
        raise SupervisorError("No such account.", missing=True)
    return row


def approve(conn, owner_account_id, account_id: UUID) -> dict:
    """Make the account that asked a supervisor."""
    _require_owner(conn, owner_account_id)
    account = _locked(conn, account_id)
    if account["supervisor_status"] == APPROVED:
        raise SupervisorError("That account is already a supervisor.")
    if account["supervisor_status"] != REQUESTED:
        raise SupervisorError("That account did not ask to be a supervisor.")
    hat = migrate.fetch_one(
        conn,
        "SELECT 1 AS approved FROM participant_links WHERE account_id = %s",
        (account_id,),
    )
    if hat is not None:
        raise SupervisorError(
            "That account is approved for a hat, and supervisors do not compete"
            " for the hats. Withdraw the hat approval first."
        )
    migrate.execute(
        conn,
        "UPDATE accounts SET supervisor_status = %s WHERE id = %s",
        (APPROVED, account_id),
    )
    return {"account_id": account["id"], "username": account["username"], "tag": account["tag"]}


def clear(conn, owner_account_id, account_id: UUID, *, expected: str) -> None:
    """Decline a request (``expected='requested'``) or remove a supervisor
    (``expected='approved'``). Either way the account is a regular player
    again and keeps everything it had."""
    _require_owner(conn, owner_account_id)
    account = _locked(conn, account_id)
    if account["supervisor_status"] != expected:
        raise SupervisorError(
            "That account has no open request."
            if expected == REQUESTED
            else "That account is not a supervisor.",
            missing=True,
        )
    migrate.execute(
        conn, "UPDATE accounts SET supervisor_status = NULL WHERE id = %s", (account_id,)
    )


def ask(conn, account_id) -> str:
    """The account's own request, made from Settings.

    Returns the status afterwards. Asking twice is the same as asking
    once, and an approved supervisor stays one. The owner's account does
    not ask: it decides. An account that was declined may ask again, as
    the owner may have declined by mistake.
    """
    account = _locked(conn, account_id)
    if account["is_owner"]:
        raise SupervisorError("The owner's account cannot be a supervisor.")
    if account["supervisor_status"] is None:
        migrate.execute(
            conn,
            "UPDATE accounts SET supervisor_status = %s WHERE id = %s",
            (REQUESTED, account_id),
        )
        return REQUESTED
    return account["supervisor_status"]


def withdraw(conn, account_id) -> None:
    """Take the account's own open request back. Only a request: a
    supervisor who no longer wants to be one asks the owner, so the list
    the owner approved never changes behind the owner's back."""
    account = _locked(conn, account_id)
    if account["supervisor_status"] == APPROVED:
        raise SupervisorError(
            "This account is already a supervisor. Ask the app owner to remove it."
        )
    if account["supervisor_status"] == REQUESTED:
        migrate.execute(
            conn, "UPDATE accounts SET supervisor_status = NULL WHERE id = %s", (account_id,)
        )


def is_supervisor(conn, account_id) -> bool:
    row = migrate.fetch_one(
        conn,
        "SELECT 1 AS ok FROM accounts"
        " WHERE id = %s AND deleted_at IS NULL AND supervisor_status = %s",
        (account_id, APPROVED),
    )
    return row is not None


def keeps_tools(conn, account_id) -> bool:
    """Who may give a test and keep a Time cards list: an approved
    supervisor, and the owner (owner decision, 2026-12-04: the owner's Home
    carries the same tools). Each still reads and changes only their own."""
    return is_supervisor(conn, account_id) or is_active_owner(conn, account_id)
