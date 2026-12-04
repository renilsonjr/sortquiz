"""Results of the tests a supervisor gives (#566).

A supervisor types who is being tested, picks a test and hands over their
own phone. When the test ends the page sends the result here and it is
kept under the supervisor's account: the supervisor reads their own list
on any device, and the owner reads everyone's.

What this is not: a score anybody can win with. The test runs on the phone
and the phone reports the result, the same as Practice, so nothing here
touches points, badges, the leaderboard or the hats.

The typed name is personal data about a person with no account. So a
result is removed ``RETENTION_DAYS`` after the test, a supervisor can
remove one of their own at any time (a name typed wrong, a person who asks),
and deleting the supervisor's account removes all of theirs.
"""
from datetime import timedelta
from uuid import UUID

from backend.auth import supervisors
from backend.auth.owner import is_active_owner
from backend.db import migrate

NAME_MAX = 40
KEY_MAX = 60
LABEL_MAX = 80
TOTAL_MAX = 100
# two hours is far longer than any test here; it only stops a nonsense value
TOTAL_MS_MAX = 2 * 60 * 60 * 1000
RETENTION_DAYS = 90
# what one supervisor may record in a day: a building's whole shift fits
# many times over, and a page stuck in a loop does not fill the table
DAILY_MAX = 300
# the lists are screens, not exports
MINE_MAX = 200
EVERYONE_MAX = 300
KINDS = ("practice", "flash")


class ResultError(Exception):
    """A refusal with a reason the supervisor may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def _require_supervisor(conn, account_id) -> None:
    if not supervisors.is_supervisor(conn, account_id):
        raise ResultError("Only a supervisor gives tests.", forbidden=True)


def record(
    conn,
    account_id,
    *,
    tested_name: str,
    kind: str,
    test_key: str,
    test_label: str,
    correct: int,
    total: int,
    total_ms: int,
) -> dict:
    """Keep one result under the supervisor's account."""
    _require_supervisor(conn, account_id)
    tested_name = " ".join(tested_name.split())
    test_key = test_key.strip()
    test_label = " ".join(test_label.split())
    if not tested_name:
        raise ResultError("Type who is being tested.")
    if len(tested_name) > NAME_MAX:
        raise ResultError(f"The name can have up to {NAME_MAX} characters.")
    if kind not in KINDS:
        raise ResultError("That is not a kind of test.")
    if not test_key or len(test_key) > KEY_MAX or not test_label or len(test_label) > LABEL_MAX:
        raise ResultError("That is not a test.")
    if not 1 <= total <= TOTAL_MAX or not 0 <= correct <= total:
        raise ResultError("That is not a score.")
    if not 0 <= total_ms <= TOTAL_MS_MAX:
        raise ResultError("That is not a time.")
    today = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM supervisor_test_results"
        " WHERE supervisor_account_id = %s AND created_at > now() - interval '1 day'",
        (account_id,),
    )["n"]
    if today >= DAILY_MAX:
        raise ResultError("Too many results in one day. Try again tomorrow.")
    return migrate.fetch_one(
        conn,
        "INSERT INTO supervisor_test_results"
        " (supervisor_account_id, tested_name, kind, test_key, test_label, correct, total, total_ms)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s, %s)"
        " RETURNING id, tested_name, kind, test_key, test_label, correct, total, total_ms, created_at",
        (account_id, tested_name, kind, test_key, test_label, correct, total, total_ms),
    )


def mine(conn, account_id) -> list[dict]:
    """The supervisor's own results, newest first."""
    _require_supervisor(conn, account_id)
    return migrate.fetch_all(
        conn,
        "SELECT id, tested_name, kind, test_key, test_label, correct, total, total_ms, created_at"
        " FROM supervisor_test_results WHERE supervisor_account_id = %s"
        f" ORDER BY created_at DESC, id LIMIT {MINE_MAX}",
        (account_id,),
    )


def remove(conn, account_id, result_id: UUID) -> None:
    """Remove one of the supervisor's own results. Somebody else's is
    answered exactly like one that does not exist."""
    _require_supervisor(conn, account_id)
    row = migrate.fetch_one(
        conn,
        "DELETE FROM supervisor_test_results"
        " WHERE id = %s AND supervisor_account_id = %s RETURNING id",
        (result_id, account_id),
    )
    if row is None:
        raise ResultError("That result is no longer on the list.", missing=True)


def everyone(conn, owner_account_id) -> list[dict]:
    """Every supervisor's results, for the owner. Newest first."""
    if not is_active_owner(conn, owner_account_id):
        raise ResultError("Only the owner sees every supervisor's results.", forbidden=True)
    return migrate.fetch_all(
        conn,
        "SELECT r.id, r.tested_name, r.kind, r.test_key, r.test_label, r.correct, r.total,"
        " r.total_ms, r.created_at, a.username AS supervisor, a.tag AS supervisor_tag"
        " FROM supervisor_test_results r JOIN accounts a ON a.id = r.supervisor_account_id"
        f" ORDER BY r.created_at DESC, r.id LIMIT {EVERYONE_MAX}",
    )


def purge_old(conn, *, clock) -> int:
    """Delete results older than the retention period. Committing is the
    caller's. With nothing due this is one DELETE that matches nothing."""
    result = migrate.execute(
        conn,
        "DELETE FROM supervisor_test_results WHERE created_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
    return getattr(result, "rowcount", 0)
