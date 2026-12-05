"""New hires: a supervisor's list of people in their training pack.

Revision ID: 0054
Revises: 0053
Create Date: 2026-12-05

A supervisor keeps a list of the people who just started: a name, the date
the person started, and the day of the training pack they have reached.
The pack is thirty days long. The supervisor types the day from what the
company's own training app shows, so nothing here is computed from the
start date.

``hire_name`` is what the supervisor typed about a person who may have no
account here. That is personal data, which is why a row goes with its
supervisor's account (ON DELETE CASCADE) and why backend/retention.py
removes a row nobody has touched for a fixed number of days.

One new table, so the runtime role needs a GRANT before the image that
writes it is deployed: SELECT, INSERT, UPDATE, DELETE on
supervisor_new_hires.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0054"
down_revision: Union[str, Sequence[str], None] = "0053"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE supervisor_new_hires (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            supervisor_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            hire_name text NOT NULL CHECK (char_length(hire_name) BETWEEN 1 AND 40),
            start_date date CHECK (start_date >= DATE '1950-01-01'),
            training_day integer NOT NULL DEFAULT 0 CHECK (training_day BETWEEN 0 AND 30),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX supervisor_new_hires_by_supervisor"
        " ON supervisor_new_hires (supervisor_account_id, created_at)"
    )
    op.execute("CREATE INDEX supervisor_new_hires_by_touch ON supervisor_new_hires (updated_at)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS supervisor_new_hires")
