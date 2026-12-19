"""The top 3 lose points after three days without a quiz (#640).

Revision ID: 0059
Revises: 0058
Create Date: 2026-12-18

``top3_days`` remembers, per season, the last day already counted, so a day
is never counted twice. ``top3_idle`` holds how many days in a row each
top 3 player has gone without a completed quiz. ``top3_losses`` is the
record of every loss: what the player is shown, and why a balance moved
without a quiz.

**These tables need a GRANT to the runtime role before the image that uses
them is deployed.** Run it against the application database first, then
swap the image:

    GRANT SELECT, INSERT, UPDATE, DELETE ON top3_days, top3_idle, top3_losses TO "<app-role>";
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0059"
down_revision: Union[str, Sequence[str], None] = "0058"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE top3_days (
            season_id uuid PRIMARY KEY REFERENCES seasons(id) ON DELETE CASCADE,
            counted_through date NOT NULL
        )
        """
    )
    op.execute(
        """
        CREATE TABLE top3_idle (
            season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            idle_days smallint NOT NULL CHECK (idle_days >= 1),
            PRIMARY KEY (season_id, account_id)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE top3_losses (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            lost_at timestamptz NOT NULL,
            points_before integer NOT NULL,
            points_after integer NOT NULL,
            seen_at timestamptz NULL,
            CHECK (points_after >= 0 AND points_after < points_before),
            UNIQUE (season_id, account_id, lost_at)
        )
        """
    )
    op.execute("CREATE INDEX top3_losses_account ON top3_losses (account_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS top3_losses")
    op.execute("DROP TABLE IF EXISTS top3_idle")
    op.execute("DROP TABLE IF EXISTS top3_days")
