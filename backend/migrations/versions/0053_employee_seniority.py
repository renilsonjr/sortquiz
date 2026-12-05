"""Time cards: the date each person on the list started.

Revision ID: 0053
Revises: 0052
Create Date: 2026-12-05

The owner asked to see who has worked longer and to put the list in that
order. The supervisor may write the date a person started beside their
name; the page shows the time since then and sorts by it.

One nullable column on ``supervisor_employee_checks``. It is personal data
like the name and the note on the same row, and it leaves with them: when
the supervisor removes the line, when nobody has touched the line for the
retention period, and when the supervisor's account is deleted.

No new table, so no new GRANT: the runtime role's rights on the table
cover the new column.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0053"
down_revision: Union[str, Sequence[str], None] = "0052"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE supervisor_employee_checks"
        " ADD COLUMN seniority_date date"
        " CHECK (seniority_date >= DATE '1950-01-01')"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE supervisor_employee_checks DROP COLUMN seniority_date")
