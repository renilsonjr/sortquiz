"""New hires: a supervisor's list of people in their training pack.

One list per supervisor. A row is a name, the date the person started and
the day of the training pack they have reached, 0 to ``TRAINING_DAYS``.
The supervisor types the day from what the company's own training app
shows; nothing here is computed from the start date.

Nobody else reads it: not another supervisor, and there is no owner view.

The name is personal data about a person who may have no account. So a row
nobody has touched for ``RETENTION_DAYS`` is removed, the supervisor can
remove one at any time, and deleting the supervisor's account removes the
whole list.
"""
from datetime import timedelta
from uuid import UUID

from backend.auth import employee_check, supervisors
from backend.auth.employee_check import CheckError
from backend.db import migrate

NAME_MAX = employee_check.NAME_MAX
# the training pack every new hire goes through
TRAINING_DAYS = 30
# far more than one supervisor trains at once; it only stops a page stuck in a loop
ROWS_MAX = 100
RETENTION_DAYS = 90
COLUMNS = "id, hire_name, start_date, training_day, updated_at"
# what a change may carry, and the column each one writes
FIELDS = {"name": "hire_name", "since": "start_date", "day": "training_day"}


def _require_supervisor(conn, account_id) -> None:
    if not supervisors.keeps_tools(conn, account_id):
        raise CheckError("Only a supervisor keeps a new hires list.", forbidden=True)


def _day(value) -> int:
    # a bool is an int in Python, and true is not a day
    if isinstance(value, bool) or not isinstance(value, int):
        raise CheckError("That is not a number of days.")
    if value < 0 or value > TRAINING_DAYS:
        raise CheckError(f"The training pack has {TRAINING_DAYS} days.")
    return value


def mine(conn, account_id) -> list[dict]:
    """The supervisor's list, in the order the names were added."""
    _require_supervisor(conn, account_id)
    return migrate.fetch_all(
        conn,
        f"SELECT {COLUMNS} FROM supervisor_new_hires"
        " WHERE supervisor_account_id = %s ORDER BY created_at, id",
        (account_id,),
    )


def add(conn, account_id, *, name: str) -> dict:
    _require_supervisor(conn, account_id)
    name = employee_check._name(name)
    count = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM supervisor_new_hires WHERE supervisor_account_id = %s",
        (account_id,),
    )["n"]
    if count >= ROWS_MAX:
        raise CheckError(f"The list can have up to {ROWS_MAX} names.")
    return migrate.fetch_one(
        conn,
        "INSERT INTO supervisor_new_hires (supervisor_account_id, hire_name)"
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
            value = employee_check._name(value)
        elif field == "since":
            value = employee_check._since(value)
        else:
            value = _day(value)
        wanted[FIELDS[field]] = value
    if not wanted:
        raise CheckError("Nothing to change.")
    sets = ", ".join(f"{column} = %s" for column in wanted)
    row = migrate.fetch_one(
        conn,
        f"UPDATE supervisor_new_hires SET {sets}, updated_at = now()"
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
        "DELETE FROM supervisor_new_hires"
        " WHERE id = %s AND supervisor_account_id = %s RETURNING id",
        (row_id, account_id),
    )
    if row is None:
        raise CheckError("That name is no longer on the list.", missing=True)


def purge_stale(conn, *, clock) -> int:
    """Delete rows nobody has touched for the retention period. Committing
    is the caller's."""
    result = migrate.execute(
        conn,
        "DELETE FROM supervisor_new_hires WHERE updated_at < %s",
        (clock.now() - timedelta(days=RETENTION_DAYS),),
    )
    return getattr(result, "rowcount", 0)
