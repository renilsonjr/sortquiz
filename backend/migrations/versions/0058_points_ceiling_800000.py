"""Raise how far a balance may travel, from 100000 to 800000.

Revision ID: 0058
Revises: 0057
Create Date: 2026-12-09

Owner decision, 2026-12-09: 100000 is too low a stopping point, so the
ceiling becomes 800000 and the floor -800000.

Unlike 0040 this is not a rewrite. The columns have been ``integer`` since
that migration, which holds +/-2147483647, so only the three CHECK rules
that name the old figures change. Each is dropped and added again inside
the one transaction Alembic runs this in, so there is no moment where a
balance is unbounded.

Run this before the image that clamps at the new figure, never after. The
other order leaves the app writing totals the database refuses, and the
account that reached them could not finish another attempt.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0058"
down_revision: Union[str, Sequence[str], None] = "0057"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_CEILING = 100000
CEILING = 800000


def _set_bounds(ceiling: int) -> None:
    floor = -ceiling
    op.execute("ALTER TABLE balances DROP CONSTRAINT IF EXISTS balances_points_range")
    op.execute(
        "ALTER TABLE balance_history"
        " DROP CONSTRAINT IF EXISTS balance_history_adjustment_range"
    )
    op.execute(
        "ALTER TABLE balance_history"
        " DROP CONSTRAINT IF EXISTS balance_history_points_after_range"
    )
    op.execute(
        "ALTER TABLE balances"
        " ADD CONSTRAINT balances_points_range"
        f" CHECK (current_points BETWEEN {floor} AND {ceiling})"
    )
    # The difference between two bounded totals spans twice the range.
    op.execute(
        "ALTER TABLE balance_history"
        " ADD CONSTRAINT balance_history_adjustment_range"
        f" CHECK (adjustment BETWEEN {floor * 2} AND {ceiling * 2})"
    )
    op.execute(
        "ALTER TABLE balance_history"
        " ADD CONSTRAINT balance_history_points_after_range"
        f" CHECK (points_after BETWEEN {floor} AND {ceiling})"
    )


def upgrade() -> None:
    _set_bounds(CEILING)


def downgrade() -> None:
    """Back to the 100000 rule.

    This fails, on purpose, if any row already holds a total past the old
    bound: going back has to be a decision about those rows, not a silent
    cut to somebody's balance.
    """
    _set_bounds(OLD_CEILING)
