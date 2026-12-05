"""Notices: who a notice is for.

Revision ID: 0055
Revises: 0054
Create Date: 2026-12-05

The board was for supervisors only. The owner now wants players to read
announcements on their Home too. A notice gets an audience: 'supervisors'
(as every notice was until now) or 'everyone' (any signed-in account).

Every notice already on the board stays 'supervisors'. They were written
for supervisors, when nobody else could read them, so none of them is
shown to players until the owner opens it and chooses to.

A column on an existing table, with a default: no new table, so no GRANT.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0055"
down_revision: Union[str, Sequence[str], None] = "0054"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE supervisor_notices
            ADD COLUMN audience text NOT NULL DEFAULT 'supervisors'
                CHECK (audience IN ('supervisors', 'everyone'))
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE supervisor_notices DROP COLUMN audience")
