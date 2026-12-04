"""The notice board the owner writes for supervisors (issue #565).

Revision ID: 0049
Revises: 0048
Create Date: 2026-12-04

One small table. A notice is a title, a few lines of text, and whether it
is pinned to the top. Only the owner writes; approved supervisors read.
Nothing here points at an account: a notice is the owner's words and no
one else's, so deleting an account never has to touch this table.

A new table, so the runtime role needs a GRANT on it (SELECT, INSERT,
UPDATE, DELETE) before the image that reads it is deployed.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0049"
down_revision: Union[str, Sequence[str], None] = "0048"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE supervisor_notices (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
            body text NOT NULL CHECK (char_length(body) <= 1000),
            pinned boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS supervisor_notices")
