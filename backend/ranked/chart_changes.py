"""Temporary chart changes: a supervisor asks, the owner decides.

Owner decision, 2026-12-24: nothing a supervisor sends is live until the
owner approves it. The owner's own changes are live at once.

A change moves one row of the chart to another belt, on one or more
services, from its first day to its last, both included. The days are the
building's (New Jersey). Only a row the reviewed bank asks about with its
plain code can change; the rules that override the whole chart (1S, 2S,
Next Day Air Early, the Kentucky address) cannot.

While a change is on, Quiz Cup, tie-breaks and Versus do not ask about that
row at all: the bank still carries the official belt, and nobody may lose
points for knowing today's. A question that was already drawn keeps the
answer it was drawn with.
"""
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from uuid import UUID

from backend.auth import supervisors
from backend.auth.owner import is_active_owner
from backend.db import migrate
from backend.ranked_bank import packages
from backend.ranked_bank.coverage import available_range_prefixes
from backend.ranked_bank.models import BankUnavailableError
from backend.ranked_bank.selection import select_assignment

TIME_ZONE = "America/New_York"
SERVICES = ("GND", "NDA", "2DA", "3DS")
REASON_MAX = 120
# "temporary" has an end somebody can remember; longer than this is a
# change to the official chart
DAYS_MAX = 31
AHEAD_MAX = 60
# one supervisor's open requests, and the changes that can be approved at
# once: enough for a bad week, and few enough that the quizzes keep a bank
WAITING_MAX = 10
APPROVED_MAX = 20
LIST_MAX = 100
_LOCK = 6000060

COLUMNS = (
    "c.id, c.status, c.services, c.state_label, c.code_label, c.belt, c.first_day,"
    " c.last_day, c.reason, c.requested_by, c.decided_by, c.created_at,"
    " r.username AS requester"
)
_FROM = (
    " FROM chart_changes c"
    " LEFT JOIN accounts r ON r.id = c.requested_by AND r.deleted_at IS NULL"
)


class ChangeError(Exception):
    """A refusal with a reason the person asking may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def today(conn, now: datetime | None = None) -> date:
    """The day in the building. Postgres knows the time zone; the image the
    app runs in may not carry a time zone database."""
    return migrate.fetch_one(
        conn,
        "SELECT (%s::timestamptz AT TIME ZONE %s)::date AS day",
        (now or datetime.now(timezone.utc), TIME_ZONE),
    )["day"]


def _require_owner(conn, account_id) -> None:
    if not is_active_owner(conn, account_id):
        raise ChangeError("Only the owner decides chart changes.", forbidden=True)


def _rows(bank, services, state, code) -> dict:
    """The bank's question for this chart row, by service."""
    return {
        q.context.service: q
        for q in bank.questions
        if q.context.mode == "ordinary"
        and q.source.state_label == state
        and q.source.code_label == code
        and q.context.service in services
    }


def _checked(bank, day, *, services, state, code, belt, first_day, last_day, reason) -> tuple:
    services = [one for one in SERVICES if one in set(services)]
    if not services:
        raise ChangeError("Choose at least one service.")
    rows = _rows(bank, services, state, code)
    if len(rows) != len(services):
        raise ChangeError("That code is not on the chart for every service chosen.")
    if belt not in {q.correct_belt for q in bank.questions}:
        raise ChangeError("Choose the new belt.")
    if any(q.correct_belt == belt for q in rows.values()):
        raise ChangeError(f"That code already goes to {belt}.")
    if first_day < day:
        raise ChangeError("The first day has already passed.")
    if last_day < first_day:
        raise ChangeError("The last day is before the first day.")
    if (last_day - first_day).days >= DAYS_MAX:
        raise ChangeError(f"A temporary change lasts up to {DAYS_MAX} days.")
    if (first_day - day).days > AHEAD_MAX:
        raise ChangeError(f"The first day can be up to {AHEAD_MAX} days from today.")
    reason = " ".join(reason.split())
    if not reason:
        raise ChangeError("Write the reason.")
    if len(reason) > REASON_MAX:
        raise ChangeError(f"The reason can have up to {REASON_MAX} characters.")
    return services, reason


def _lock(conn) -> None:
    """One writer at a time, so two requests cannot both pass the checks."""
    migrate.execute(conn, "SELECT pg_advisory_xact_lock(%s)", (_LOCK,))


def _refuse_overlap(conn, *, services, state, code, first_day, last_day) -> None:
    clash = migrate.fetch_one(
        conn,
        "SELECT status FROM chart_changes"
        " WHERE status IN ('waiting', 'approved') AND state_label = %s AND code_label = %s"
        " AND services && %s::text[] AND first_day <= %s AND last_day >= %s"
        " ORDER BY status LIMIT 1",
        (state, code, services, last_day, first_day),
    )
    if clash is not None:
        raise ChangeError(
            "That code already has a change for those days."
            if clash["status"] == "approved"
            else "That code already has a request for those days."
        )


def _refuse_too_many(conn, bank, day, *, services, state, code) -> None:
    """The quizzes must still be drawable with every approved change on."""
    approved = _approved(conn, day, upcoming=True)
    if len(approved) >= APPROVED_MAX:
        raise ChangeError("There are too many changes at once. End one first.")
    adding = {"services": services, "state_label": state, "code_label": code}
    left = _without(bank, [*approved, adding])
    try:
        select_assignment(left, quotas=(5, 5, 5))
    except BankUnavailableError:
        raise ChangeError("There are too many changes at once. End one first.") from None


def _insert(conn, account_id, *, status, services, state, code, belt, first_day, last_day,
            reason, now) -> UUID:
    decided = status == "approved"
    return migrate.fetch_one(
        conn,
        "INSERT INTO chart_changes (status, services, state_label, code_label, belt,"
        " first_day, last_day, reason, requested_by, decided_by, created_at, decided_at)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
        (status, services, state, code, belt, first_day, last_day, reason, account_id,
         account_id if decided else None, now, now if decided else None),
    )["id"]


def ask(conn, account_id, bank, *, now, **wanted) -> dict:
    """A supervisor's request. Nothing changes until the owner approves it."""
    if not supervisors.is_supervisor(conn, account_id):
        raise ChangeError("Only a supervisor may ask for a chart change.", forbidden=True)
    _lock(conn)
    day = today(conn, now)
    wanted["services"], wanted["reason"] = _checked(bank, day, **wanted)
    waiting = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM chart_changes"
        " WHERE requested_by = %s AND status = 'waiting' AND last_day >= %s",
        (account_id, day),
    )["n"]
    if waiting >= WAITING_MAX:
        raise ChangeError(f"You can have up to {WAITING_MAX} requests waiting.")
    _refuse_overlap(conn, **{k: v for k, v in wanted.items() if k not in ("belt", "reason")})
    return one(conn, _insert(conn, account_id, status="waiting", now=now, **wanted))


def publish(conn, account_id, bank, *, now, **wanted) -> dict:
    """The owner's own change: approved as it is written."""
    _require_owner(conn, account_id)
    _lock(conn)
    day = today(conn, now)
    wanted["services"], wanted["reason"] = _checked(bank, day, **wanted)
    _refuse_overlap(conn, **{k: v for k, v in wanted.items() if k not in ("belt", "reason")})
    _refuse_too_many(conn, bank, day, services=wanted["services"], state=wanted["state"],
                     code=wanted["code"])
    return one(conn, _insert(conn, account_id, status="approved", now=now, **wanted))


def one(conn, change_id) -> dict:
    row = migrate.fetch_one(conn, f"SELECT {COLUMNS}{_FROM} WHERE c.id = %s", (change_id,))
    if row is None:
        raise ChangeError("That change is no longer here.", missing=True)
    return row


def _locked(conn, change_id) -> dict:
    _lock(conn)
    return one(conn, change_id)


def cancel(conn, account_id, change_id: UUID) -> dict:
    """The requester takes an unanswered request back. Somebody else's is
    answered exactly like one that does not exist."""
    row = _locked(conn, change_id)
    if row["requested_by"] != account_id:
        raise ChangeError("That change is no longer here.", missing=True)
    if row["status"] != "waiting":
        raise ChangeError("The owner has already answered this request.")
    migrate.execute(
        conn, "UPDATE chart_changes SET status = 'cancelled' WHERE id = %s", (change_id,)
    )
    return one(conn, change_id)


def decide(conn, account_id, change_id: UUID, bank, *, approve: bool, now) -> dict:
    _require_owner(conn, account_id)
    row = _locked(conn, change_id)
    day = today(conn, now)
    if row["status"] != "waiting":
        raise ChangeError("This request was already answered.")
    if approve:
        if row["last_day"] < day:
            raise ChangeError("The last day of this request has passed.")
        rows = _rows(bank, row["services"], row["state_label"], row["code_label"])
        # the official chart may have moved since the request was written
        if len(rows) != len(row["services"]) or any(
            q.correct_belt == row["belt"] for q in rows.values()
        ):
            raise ChangeError("The official chart changed since this request. Decline it.")
        _refuse_too_many(conn, bank, day, services=row["services"],
                         state=row["state_label"], code=row["code_label"])
    migrate.execute(
        conn,
        "UPDATE chart_changes SET status = %s, decided_by = %s, decided_at = %s WHERE id = %s",
        ("approved" if approve else "declined", account_id, now, change_id),
    )
    return one(conn, change_id)


def end(conn, account_id, change_id: UUID, *, now) -> dict:
    """Bring the official belt back now, or call off one that has not begun."""
    _require_owner(conn, account_id)
    row = _locked(conn, change_id)
    if row["status"] != "approved" or row["last_day"] < today(conn, now):
        raise ChangeError("This change is not on.")
    migrate.execute(
        conn,
        "UPDATE chart_changes SET status = 'ended', ended_at = %s WHERE id = %s",
        (now, change_id),
    )
    return one(conn, change_id)


def listing(conn, account_id, day) -> list[dict]:
    """The owner reads every request; a supervisor reads their own. What is
    waiting comes first, then what is approved, then the history."""
    if is_active_owner(conn, account_id):
        where, params = "", (day,)
    elif supervisors.is_supervisor(conn, account_id):
        where, params = " WHERE c.requested_by = %s", (account_id, day)
    else:
        raise ChangeError("Only a supervisor reads chart requests.", forbidden=True)
    return migrate.fetch_all(
        conn,
        f"SELECT {COLUMNS}{_FROM}{where}"
        # what is still open goes before a history that only grows: the
        # owner must always be able to answer it or end it
        " ORDER BY CASE WHEN c.last_day < %s THEN 2 WHEN c.status = 'waiting' THEN 0"
        " WHEN c.status = 'approved' THEN 1 ELSE 2 END,"
        f" c.last_day DESC, c.created_at DESC, c.id LIMIT {LIST_MAX}",
        params,
    )


def shown_status(row, day) -> str:
    """What the screen says. The dates end a change; nothing is written."""
    if row["last_day"] < day:
        return {"waiting": "expired", "approved": "finished"}.get(row["status"], row["status"])
    if row["status"] == "approved" and row["first_day"] > day:
        return "scheduled"
    return row["status"]


def _approved(conn, day, *, upcoming: bool = False) -> list[dict]:
    return migrate.fetch_all(
        conn,
        "SELECT services, state_label, code_label, belt, last_day,"
        " ((last_day + 1)::timestamp AT TIME ZONE %s) AS until"
        " FROM chart_changes WHERE status = 'approved' AND last_day >= %s"
        " AND (%s OR first_day <= %s) ORDER BY state_label, code_label, id",
        (TIME_ZONE, day, upcoming, day),
    )


def current(conn, now) -> list[dict]:
    """The changes on today, for everybody's chart: no names, no reason."""
    return _approved(conn, today(conn, now))


def _without(bank, changes):
    gone = {
        (service, row["state_label"], row["code_label"])
        for row in changes
        for service in row["services"]
    }
    if not gone:
        return bank
    return replace(bank, questions=tuple(
        q for q in bank.questions
        if q.context.mode != "ordinary"
        or (q.context.service, q.source.state_label, q.source.code_label) not in gone
    ))


def drawable(conn, bank, *, now=None, upcoming: bool = False):
    """The bank to draw new questions from: without the rows a change moves.

    Only for drawing. A question already asked is judged against the whole
    bank. ``upcoming`` leaves out the changes that have not begun as well,
    for a tie-break round, which stays open after it is drawn.
    """
    return _without(bank, _approved(conn, today(conn, now), upcoming=upcoming))


def closed_packages(bank, left) -> frozenset:
    """The package questions whose answer is the belt of a ZIP that a change
    moves: they cannot be asked either."""
    keep = {q.canonical_id for q in left.questions}
    moved = {
        (q.context.service, prefix)
        for q in bank.questions
        if q.canonical_id not in keep
        for prefix in available_range_prefixes(q)
    }
    return frozenset(
        q.canonical_id for q in packages.NEAR_MISSES
        if (q.route.service, q.route.routing_code) in moved
    )
