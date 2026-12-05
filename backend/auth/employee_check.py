"""Employee check: a supervisor's list of who is here today.

One list per supervisor. A row is a name, the date the person started, a
tick for "here", the time in, the time out and a note. The supervisor adds, changes and removes rows,
and "new day" clears the ticks, times and notes while keeping the names.
The day that was cleared is kept as history for ``HISTORY_DAYS``, where
the supervisor can read it and remove it.

Nobody else reads it: not another supervisor, and there is no owner view.

The name and the note are personal data about a person who may have no
account. So a row nobody has touched for ``RETENTION_DAYS`` is removed,
the supervisor can remove one at any time, and deleting the supervisor's
account removes the whole list.
"""
import re
from datetime import date, timedelta
from uuid import UUID

from backend.auth import supervisors
from backend.db import migrate

NAME_MAX = 40
NOTE_MAX = 120
# a shift is a few dozen people; this only stops a page stuck in a loop
ROWS_MAX = 100
RETENTION_DAYS = 90
# a day that was closed stays readable this long
HISTORY_DAYS = 30
# far more than thirty days of shifts; it only stops a page stuck in a loop
HISTORY_MAX = 120
HHMM = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
COLUMNS = "id, employee_name, present, time_in, time_out, note, seniority_date, updated_at"
# nobody on a shift today started before this; it only refuses a mistyped year
SINCE_MIN = date(1950, 1, 1)
# what a change may carry, and the column each one writes
FIELDS = {
    "name": "employee_name",
    "present": "present",
    "time_in": "time_in",
    "time_out": "time_out",
    "note": "note",
    "since": "seniority_date",
}


class CheckError(Exception):
    """A refusal with a reason the supervisor may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def _require_supervisor(conn, account_id) -> None:
    if not supervisors.keeps_tools(conn, account_id):
        raise CheckError("Only a supervisor keeps an employee list.", forbidden=True)


def _name(value) -> str:
    name = " ".join(str(value).split())
    if not name:
        raise CheckError("Type a name.")
    if len(name) > NAME_MAX:
        raise CheckError(f"The name can have up to {NAME_MAX} characters.")
    return name


def _time(value):
    """'' and None both mean "no time"."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not HHMM.match(value):
        raise CheckError("That is not a time.")
    return value


def _since(value):
    """The date a person started, as 'YYYY-MM-DD'. '' and None clear it."""
    if value is None or value == "":
        return None
    try:
        found = date.fromisoformat(value) if isinstance(value, str) and len(value) == 10 else None
    except ValueError:
        found = None
    if found is None:
        raise CheckError("That is not a date.")
    # a day of slack, because the page's "today" is in the supervisor's
    # own time zone and the server's is not
    if found < SINCE_MIN or found > date.today() + timedelta(days=1):
        raise CheckError("The start date cannot be in the future.")
    return found


def _note(value) -> str:
    note = " ".join(str(value or "").split())
    if len(note) > NOTE_MAX:
        raise CheckError(f"The note can have up to {NOTE_MAX} characters.")
    return note


def mine(conn, account_id) -> list[dict]:
    """The supervisor's list, in the order the names were added."""
    _require_supervisor(conn, account_id)
    return migrate.fetch_all(
        conn,
        f"SELECT {COLUMNS} FROM supervisor_employee_checks"
        " WHERE supervisor_account_id = %s ORDER BY created_at, id",
        (account_id,),
    )


def add(conn, account_id, *, name: str) -> dict:
    _require_supervisor(conn, account_id)
    name = _name(name)
    count = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM supervisor_employee_checks WHERE supervisor_account_id = %s",
        (account_id,),
    )["n"]
    if count >= ROWS_MAX:
        raise CheckError(f"The list can have up to {ROWS_MAX} names.")
    return migrate.fetch_one(
        conn,
        "INSERT INTO supervisor_employee_checks (supervisor_account_id, employee_name)"
        f" VALUES (%s, %s) RETURNING {COLUMNS}",
        (account_id, name),
    )


def change(conn, account_id, row_id: UUID, changes: dict) -> dict:
    """Change the fields given, and only those. Somebody else's row is
    answered exactly like one that does not exist."""
    _require_supervisor(conn, account_id)
    wanted = {}
    for field, value in changes.items():
        if field not in FIELDS:
            continue
        if field == "name":
            value = _name(value)
        elif field == "present":
            if not isinstance(value, bool):
                raise CheckError("That is not a tick.")
        elif field in ("time_in", "time_out"):
            value = _time(value)
        elif field == "since":
            value = _since(value)
        else:
            value = _note(value)
        wanted[FIELDS[field]] = value
    if not wanted:
        raise CheckError("Nothing to change.")
    sets = ", ".join(f"{column} = %s" for column in wanted)
    row = migrate.fetch_one(
        conn,
        f"UPDATE supervisor_employee_checks SET {sets}, updated_at = now()"
        f" WHERE id = %s AND supervisor_account_id = %s RETURNING {COLUMNS}",
        (*wanted.values(), row_id, account_id),
    )
    if row is None:
        raise CheckError("That name is no longer on the list.", missing=True)
    return row


def remove(conn, account_id, row_id: UUID) -> None:
    _require_supervisor(conn, account_id)
    row = migrate.fetch_one(
        conn,
        "DELETE FROM supervisor_employee_checks"
        " WHERE id = %s AND supervisor_account_id = %s RETURNING id",
        (row_id, account_id),
    )
    if row is None:
        raise CheckError("That name is no longer on the list.", missing=True)


def new_day(conn, account_id) -> list[dict]:
    """Keep the names and their start dates; clear every tick, time and note.

    The day as it stood goes to the history first, as one row. A list with
    nothing ticked or written is not a day worth keeping, so it is not.
    """
    _require_supervisor(conn, account_id)
    migrate.execute(
        conn,
        "INSERT INTO supervisor_employee_days (supervisor_account_id, people, here, total)"
        " SELECT %s,"
        "  jsonb_agg(jsonb_build_object("
        "   'name', employee_name, 'present', present,"
        "   'time_in', coalesce(time_in, ''), 'time_out', coalesce(time_out, ''), 'note', note)"
        "   ORDER BY created_at, id),"
        "  count(*) FILTER (WHERE present), count(*)"
        " FROM supervisor_employee_checks WHERE supervisor_account_id = %s"
        " HAVING bool_or(present OR time_in IS NOT NULL OR time_out IS NOT NULL OR note <> '')",
        (account_id, account_id),
    )
    # the oldest days make room, so the history never grows without end
    migrate.execute(
        conn,
        "DELETE FROM supervisor_employee_days WHERE id IN ("
        " SELECT id FROM supervisor_employee_days WHERE supervisor_account_id = %s"
        f" ORDER BY closed_at DESC, id OFFSET {HISTORY_MAX})",
        (account_id,),
    )
    migrate.execute(
        conn,
        "UPDATE supervisor_employee_checks"
        " SET present = false, time_in = NULL, time_out = NULL, note = '', updated_at = now()"
        " WHERE supervisor_account_id = %s",
        (account_id,),
    )
    return mine(conn, account_id)


def history(conn, account_id) -> list[dict]:
    """The days the supervisor closed, newest first."""
    _require_supervisor(conn, account_id)
    return migrate.fetch_all(
        conn,
        "SELECT id, people, here, total, closed_at FROM supervisor_employee_days"
        " WHERE supervisor_account_id = %s ORDER BY closed_at DESC, id",
        (account_id,),
    )


def remove_day(conn, account_id, day_id: UUID) -> None:
    _require_supervisor(conn, account_id)
    row = migrate.fetch_one(
        conn,
        "DELETE FROM supervisor_employee_days"
        " WHERE id = %s AND supervisor_account_id = %s RETURNING id",
        (day_id, account_id),
    )
    if row is None:
        raise CheckError("That day is no longer in the history.", missing=True)


def purge_history(conn, *, clock) -> int:
    """Delete days closed longer ago than the history is kept."""
    result = migrate.execute(
        conn,
        "DELETE FROM supervisor_employee_days WHERE closed_at < %s",
        (clock.now() - timedelta(days=HISTORY_DAYS),),
    )
    return getattr(result, "rowcount", 0)


def purge_stale(conn, *, clock) -> int:
    """Delete rows nobody has touched for the retention period. Committing
    is the caller's."""
    result = migrate.execute(
        conn,
        "DELETE FROM supervisor_employee_checks WHERE updated_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
    return getattr(result, "rowcount", 0)
