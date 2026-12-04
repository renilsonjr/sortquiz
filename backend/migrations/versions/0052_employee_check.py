"""Employee check: a supervisor's list of who is here today.

Revision ID: 0052
Revises: 0051
Create Date: 2026-12-04

A supervisor keeps a list of the people on their shift: a name, a tick
when the person arrives, the time in, the time out and a short note. It is
kept under the supervisor's account so it follows them across devices.

``employee_name`` and ``note`` are what the supervisor typed about a
person who may have no account here. That is personal data, which is why
a row goes with its supervisor's account (ON DELETE CASCADE) and why
backend/retention.py removes a row nobody has touched for a fixed number
of days.

The times are kept as the text the page shows, 'HH:MM' on a 24-hour
clock. They are a note of what the supervisor saw, not a time record
anything is computed from, and there is no date beside them.

``supervisor_employee_days`` is the history: when the supervisor starts a
new day, the list as it stood is kept there as one row, and
backend/retention.py removes it thirty days later.

Two new tables, so the runtime role needs a GRANT on each before the image
that writes them is deployed: SELECT, INSERT, UPDATE, DELETE on
supervisor_employee_checks, and SELECT, INSERT, DELETE on
supervisor_employee_days.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0052"
down_revision: Union[str, Sequence[str], None] = "0051"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

HHMM = "^([01][0-9]|2[0-3]):[0-5][0-9]$"


def upgrade() -> None:
    op.execute(
        f"""
        CREATE TABLE supervisor_employee_checks (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            supervisor_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            employee_name text NOT NULL CHECK (char_length(employee_name) BETWEEN 1 AND 40),
            present boolean NOT NULL DEFAULT false,
            time_in text CHECK (time_in ~ '{HHMM}'),
            time_out text CHECK (time_out ~ '{HHMM}'),
            note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 120),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX supervisor_employee_checks_by_supervisor"
        " ON supervisor_employee_checks (supervisor_account_id, created_at)"
    )
    op.execute(
        "CREATE INDEX supervisor_employee_checks_by_touch"
        " ON supervisor_employee_checks (updated_at)"
    )
    op.execute(
        """
        CREATE TABLE supervisor_employee_days (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            supervisor_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            people jsonb NOT NULL,
            here integer NOT NULL CHECK (here >= 0),
            total integer NOT NULL CHECK (total BETWEEN 1 AND 100),
            closed_at timestamptz NOT NULL DEFAULT now(),
            CHECK (here <= total)
        )
        """
    )
    op.execute(
        "CREATE INDEX supervisor_employee_days_by_supervisor"
        " ON supervisor_employee_days (supervisor_account_id, closed_at DESC)"
    )
    op.execute(
        "CREATE INDEX supervisor_employee_days_by_time ON supervisor_employee_days (closed_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS supervisor_employee_days")
    op.execute("DROP TABLE IF EXISTS supervisor_employee_checks")
