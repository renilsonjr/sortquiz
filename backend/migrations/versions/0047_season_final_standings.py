"""A finished season keeps its final board (Pre-Season 2).

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-03

Points live in `balances`, one row per account, not per season. When an
official season is over and its three hats are settled, the app opens the
next Pre-Season and puts every balance back to 0 (owner decision
2026-12-03). Without a copy, the finished season's board would turn into a
list of zeros at that moment.

So the board is copied here in the same transaction as the reset: one row
per player who was on the official board, with the place and points they
ended on. Names, tags and icons are still read from `accounts`, so a
deleted account leaves the old board like it leaves everything else.

**This table needs a GRANT to the runtime role before the image that
writes it is deployed.** Run it against the application database first,
then swap the image:

    GRANT SELECT, INSERT, UPDATE, DELETE ON season_final_standings TO "<app-role>";
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0047"
down_revision: Union[str, Sequence[str], None] = "0046"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE season_final_standings (
            season_id uuid NOT NULL REFERENCES seasons(id),
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            place integer NOT NULL CHECK (place >= 1),
            points integer NOT NULL,
            PRIMARY KEY (season_id, account_id)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS season_final_standings")
