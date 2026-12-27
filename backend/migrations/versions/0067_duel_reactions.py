"""A reaction in a duel: the last one each player sent.

Revision ID: 0067
Revises: 0066
Create Date: 2026-12-27

Three columns on the player's own row in a duel (#672): which of the six
drawn reactions was sent last, how many were sent, and when. The other
phone learns of it from the poll it already makes, and plays it once when
the count goes up. No history is kept, and nothing here touches a score.

No new table, so no GRANT: the runtime role already holds
`versus_match_players`. The image that reads these columns still needs
them there first.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0067"
down_revision: Union[str, Sequence[str], None] = "0066"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REACTIONS = ("clap", "fire", "laugh", "wow", "strong", "good_game")


def upgrade() -> None:
    keys = ", ".join(f"'{key}'" for key in REACTIONS)
    op.execute(
        f"""
        ALTER TABLE versus_match_players
            ADD COLUMN reaction text CHECK (reaction IN ({keys})),
            ADD COLUMN reaction_count integer NOT NULL DEFAULT 0
                CHECK (reaction_count >= 0),
            ADD COLUMN reacted_at timestamptz
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE versus_match_players
            DROP COLUMN IF EXISTS reaction,
            DROP COLUMN IF EXISTS reaction_count,
            DROP COLUMN IF EXISTS reacted_at
        """
    )
