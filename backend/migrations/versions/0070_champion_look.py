"""The look a Season 1 winner chose for their profile.

Revision ID: 0070
Revises: 0069
Create Date: 2026-12-28

NULL until they choose. Who is a winner is not stored here: it is read from
``season_prizes`` every time (``backend/auth/champions.py``).

A column on a table the runtime role already holds, so no GRANT. The image
that reads it needs it there first: the leaderboard and sign-in both do.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0070"
down_revision: Union[str, Sequence[str], None] = "0069"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE accounts ADD COLUMN champion_look text"
        " CHECK (champion_look ~ '^[a-z]+-[0-2]-[a-z]+-[a-z]+-[a-z]+$')"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE accounts DROP COLUMN IF EXISTS champion_look")
