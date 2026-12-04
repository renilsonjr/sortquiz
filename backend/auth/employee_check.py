"""Employee check: a supervisor's list of who is here today.

One list per supervisor. A row is a name, a tick for "here", the time in,
the time out and a note. The supervisor adds, changes and removes rows,
and "new day" clears the ticks, times and notes while keeping the names.

Nobody else reads it: not another supervisor, and there is no owner view.

The name and the note are personal data about a person who may have no
account. So a row nobody has touched for ``RETENTION_DAYS`` is removed,
the supervisor can remove one at any time, and deleting the supervisor's
account removes the whole list.
"""
import re
from datetime import timedelta
from uuid import UUID

from backend.auth import supervisors
from backend.db import migrate

NAME_MAX = 40
NOTE_MAX = 120
# a shift is a few dozen people; this only stops a page stuck in a loop
ROWS_MAX = 100
RETENTION_DAYS = 90
HHMM = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
COLUMNS = "id, employee_name, present, time_in, time_out, note, updated_at"
# what a change may carry, and the column each one writes
FIELDS = {
    "name": "employee_name",
    "present": "present",
    "time_in": "time_in",
    "time_out": "time_out",
    "note": "note",
}


class CheckError(Exception):
    """A refusal with a reason the supervisor may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def _require_supervisor(conn, account_id) -> None:
    if not supervisors.is_supervisor(conn, account_id):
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
    """Keep the names; clear every tick, time and note."""
    _require_supervisor(conn, account_id)
    migrate.execute(
        conn,
        "UPDATE supervisor_employee_checks"
        " SET present = false, time_in = NULL, time_out = NULL, note = '', updated_at = now()"
        " WHERE supervisor_account_id = %s",
        (account_id,),
    )
    return mine(conn, account_id)


def purge_stale(conn, *, clock) -> int:
    """Delete rows nobody has touched for the retention period. Committing
    is the caller's."""
    result = migrate.execute(
        conn,
        "DELETE FROM supervisor_employee_checks WHERE updated_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
    return getattr(result, "rowcount", 0)
