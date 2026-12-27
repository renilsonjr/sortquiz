"""An email when somebody challenges you, and the challenge you missed.

Revision ID: 0069
Revises: 0068
Create Date: 2026-12-27

``email_subscriptions.duels`` is the fifth kind of email a person may ask
for. It starts off for everybody, those who asked for other kinds included.

``versus_invites.game`` is kept on the invitation because its room is swept
an hour after it ends, and a missed challenge still says which duel it was.
``emailed_at`` is when an email about it was handed to the service, written
before the call so it can never leave twice. ``closed`` is the player putting
a missed one away.

Only columns on two tables the runtime role already holds, so no GRANT. The
image that reads them still needs them there first.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0069"
down_revision: Union[str, Sequence[str], None] = "0068"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE email_subscriptions ADD COLUMN duels boolean NOT NULL DEFAULT false")
    op.execute(
        """
        ALTER TABLE versus_invites
            ADD COLUMN game text CHECK (game IN ('quiz', 'handler')),
            ADD COLUMN emailed_at timestamptz,
            ADD COLUMN closed boolean NOT NULL DEFAULT false
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE versus_invites
            DROP COLUMN IF EXISTS game,
            DROP COLUMN IF EXISTS emailed_at,
            DROP COLUMN IF EXISTS closed
        """
    )
    op.execute("ALTER TABLE email_subscriptions DROP COLUMN IF EXISTS duels")
