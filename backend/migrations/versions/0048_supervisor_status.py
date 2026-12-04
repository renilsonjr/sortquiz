"""An account can ask to be a supervisor, and the owner decides (issue #564).

Revision ID: 0048
Revises: 0047
Create Date: 2026-12-04

One nullable column on ``accounts``:

* NULL        a regular player (also: a request the owner declined, or a
              supervisor the owner removed)
* 'requested' ticked "I am a supervisor" at sign-up; still a regular
              player in every way until the owner approves
* 'approved'  a supervisor

No new table, so no GRANT: the runtime role already holds ``accounts``.
Check ``has_column_privilege`` on the new column before the image swap all
the same.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0048"
down_revision: Union[str, Sequence[str], None] = "0047"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE accounts ADD COLUMN supervisor_status text"
        " CONSTRAINT accounts_supervisor_status_known"
        " CHECK (supervisor_status IN ('requested', 'approved'))"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE accounts DROP COLUMN IF EXISTS supervisor_status")
