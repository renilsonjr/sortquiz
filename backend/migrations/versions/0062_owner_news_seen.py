"""When the owner last opened each list that only brings news.

Revision ID: 0062
Revises: 0061
Create Date: 2026-12-27

The red numbers in the owner's app (backend/auth/owner_news.py) count two
kinds of thing. What needs an answer is counted from its own table and stops
counting when it is answered. New accounts, Sort Social and feedback need no
answer, so they are counted from the moment the owner last opened the list.
That moment is what this table holds, one row per list.

The rows start at the time this migration runs: what is already there is not
news.

One new table, so the runtime role needs a GRANT before the image that reads
it is deployed: SELECT, UPDATE on owner_news_seen.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0062"
down_revision: Union[str, Sequence[str], None] = "0061"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE owner_news_seen (
            tool text PRIMARY KEY CHECK (tool IN ('accounts', 'social', 'feedback')),
            seen_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("INSERT INTO owner_news_seen (tool) VALUES ('accounts'), ('social'), ('feedback')")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS owner_news_seen")
