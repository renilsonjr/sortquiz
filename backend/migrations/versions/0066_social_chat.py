"""The chat inside Sort Social: messages, and how far each member has read.

Revision ID: 0066
Revises: 0065
Create Date: 2026-12-27

Two tables (#667). A message is one line of the room supervisors and the
owner share. Its id grows with time, so it is also the order of the room and
the mark of how far somebody has read. `client_key` is drawn by the phone:
sending the same message again after a lost answer finds the row that is
already there instead of writing a second one.

Everything goes with its author's account (ON DELETE CASCADE). Messages are
deleted after thirty days (backend/retention.py). The mark of who has read
how far is a number and not a reference, so deleting a message leaves it.

Two new tables, so the runtime role needs SELECT, INSERT, UPDATE, DELETE on
each before the image that reads them is deployed. UPDATE is needed although
no message is ever changed: removing one locks its row first. The clean-up
that runs once a minute reads social_messages, so this is needed also while
nobody uses the chat.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0066"
down_revision: Union[str, Sequence[str], None] = "0065"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE social_messages (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            author_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            client_key uuid NOT NULL,
            body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (author_account_id, client_key)
        )
        """
    )
    op.execute(
        "CREATE INDEX social_messages_by_author ON social_messages (author_account_id, created_at DESC)"
    )
    op.execute("CREATE INDEX social_messages_by_age ON social_messages (created_at)")
    op.execute(
        """
        CREATE TABLE social_chat_reads (
            account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
            last_read_id bigint NOT NULL
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS social_chat_reads")
    op.execute("DROP TABLE IF EXISTS social_messages")
