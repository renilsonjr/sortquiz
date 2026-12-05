"""The Loader mini-game's best score, per season, account and level (#589).

Revision ID: 0056
Revises: 0055
Create Date: 2026-12-05

Loader is the second mini-game. The owner decided on 2026-12-05 that its
score is kept the way Handler's is: one best per account per level, inside
a season, with a leaderboard per level. So this table has the shape
Handler's reached after 0041 and 0042, in one step.

It is the ONLY thing Loader stores. No round, no attempt, no timestamp, and
nothing here reaches Ranked points, prizes, badges or the Shift log.

Three levels, named here rather than left open, so a typo cannot quietly
create a fourth board nobody can see. The column is called ``mode``, as in
Handler's table, so the two are read the same way. A score is a whole
number and never negative.

**This table needs a GRANT to the runtime role before the image that reads
it is deployed.** A new table does not inherit the privileges of the ones
beside it, so the app would start and then fail on the first read. DELETE
is part of it: deleting an account removes its Loader scores outright, and
that is a DELETE the app runs.

    GRANT SELECT, INSERT, UPDATE, DELETE ON loader_best_scores TO "<app-role>";

Run it against the application database first, then swap the image.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0056"
down_revision: Union[str, Sequence[str], None] = "0055"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MODES = ("easy", "medium", "expert")


def upgrade() -> None:
    modes = ", ".join(f"'{mode}'" for mode in MODES)
    op.execute(
        f"""
        CREATE TABLE loader_best_scores (
            season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            mode text NOT NULL CHECK (mode IN ({modes})),
            score integer NOT NULL CHECK (score >= 0),
            PRIMARY KEY (season_id, account_id, mode)
        )
        """
    )
    # The board is read as "this season, this level, highest first".
    op.execute(
        "CREATE INDEX loader_best_scores_board"
        " ON loader_best_scores (season_id, mode, score DESC)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS loader_best_scores")
