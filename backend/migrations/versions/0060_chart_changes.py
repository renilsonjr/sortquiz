"""Temporary chart changes: a belt that is different for a few days.

Revision ID: 0060
Revises: 0059
Create Date: 2026-12-24

The official chart stays in the code (src/chart.js and the reviewed bank).
A row here is a change on top of it: one chart row, on one or more
services, goes to another belt from ``first_day`` to ``last_day``, both
included. A supervisor asks and the owner decides; the owner's own changes
start approved. Nothing is written when the last day passes: the dates
decide, so the official belt comes back by itself.

A row is never deleted, so the list is also the history of who asked and
what was decided. The two account columns go to NULL when that account is
deleted: the change stays and the name goes.

One new table, so the runtime role needs a GRANT before the image that
writes it is deployed: SELECT, INSERT, UPDATE, DELETE on chart_changes.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0060"
down_revision: Union[str, Sequence[str], None] = "0059"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE chart_changes (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            status text NOT NULL
                CHECK (status IN ('waiting', 'approved', 'declined', 'cancelled', 'ended')),
            services text[] NOT NULL CHECK (
                cardinality(services) BETWEEN 1 AND 4
                AND services <@ ARRAY['GND', 'NDA', '2DA', '3DS']
            ),
            state_label text NOT NULL CHECK (char_length(state_label) BETWEEN 1 AND 40),
            code_label text NOT NULL CHECK (char_length(code_label) BETWEEN 1 AND 40),
            belt text NOT NULL CHECK (char_length(belt) BETWEEN 1 AND 16),
            first_day date NOT NULL,
            last_day date NOT NULL,
            reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 120),
            requested_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
            decided_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            decided_at timestamptz,
            ended_at timestamptz,
            CHECK (last_day >= first_day),
            CHECK (status IN ('waiting', 'cancelled') OR decided_at IS NOT NULL),
            CHECK ((status = 'ended') = (ended_at IS NOT NULL))
        )
        """
    )
    op.execute("CREATE INDEX chart_changes_by_status ON chart_changes (status, last_day)")
    op.execute("CREATE INDEX chart_changes_by_requester ON chart_changes (requested_by, created_at)")
    op.execute("CREATE INDEX chart_changes_by_decider ON chart_changes (decided_by)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS chart_changes")
