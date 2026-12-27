"""A notice from the board, sent by email too.

Revision ID: 0065
Revises: 0064
Create Date: 2026-12-27

``email_sends`` is one row per notice sent: the words as they left, so
editing the notice later changes nothing. Its id is the ticket the owner's
preview was given, which is what makes pressing the button twice send once.

``email_deliveries`` is one row per person: the account and what happened,
never the address, which is read at the moment of sending.

Both go thirty days after the notice (backend/auth/notice_emails.py).

Two new tables, so the runtime role needs a GRANT before the image that uses
them is deployed: SELECT, INSERT, UPDATE, DELETE on both.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0065"
down_revision: Union[str, Sequence[str], None] = "0064"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE email_sends (
            id uuid PRIMARY KEY,
            notice_id uuid REFERENCES supervisor_notices (id) ON DELETE SET NULL,
            kind text NOT NULL
                CHECK (kind IN ('work_schedule', 'sort_changes', 'training', 'news')),
            audience text NOT NULL CHECK (audience IN ('supervisors', 'everyone')),
            title text NOT NULL,
            body text NOT NULL,
            created_at timestamptz NOT NULL
        )
        """
    )
    op.execute(
        """
        CREATE TABLE email_deliveries (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            send_id uuid NOT NULL REFERENCES email_sends (id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            state text NOT NULL DEFAULT 'waiting'
                CHECK (state IN ('waiting', 'sent', 'failed', 'dropped')),
            tries integer NOT NULL DEFAULT 0,
            first_tried_at timestamptz,
            next_try_at timestamptz,
            UNIQUE (send_id, account_id)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS email_deliveries")
    op.execute("DROP TABLE IF EXISTS email_sends")
