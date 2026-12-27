"""What the owner's email notices have already told.

Revision ID: 0063
Revises: 0062
Create Date: 2026-12-27

One row (backend/owner_email.py). ``known`` holds, for each of the owner's
tools, how many waiting things the owner was already told about; only what is
above it goes in the next email. ``attempted_at`` is the last try, whether it
worked or not, and keeps the emails fifteen minutes apart. ``sent_at`` is the
last one the email service accepted.

No address and no text is stored here.

One new table, so the runtime role needs a GRANT before the image that uses
it is deployed: SELECT, UPDATE on owner_email_state.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0063"
down_revision: Union[str, Sequence[str], None] = "0062"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE owner_email_state (
            only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
            known jsonb NOT NULL DEFAULT '{}',
            attempted_at timestamptz,
            sent_at timestamptz
        )
        """
    )
    op.execute("INSERT INTO owner_email_state DEFAULT VALUES")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS owner_email_state")
