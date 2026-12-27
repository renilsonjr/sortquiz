"""Who asked for notices by email, and for which.

Revision ID: 0064
Revises: 0063
Create Date: 2026-12-27

One row per account that asked (backend/auth/email_subscriptions.py).
``address`` is used only once it is confirmed. ``waiting_address`` is one that
was typed and not proved yet, with the hash of the code sent to it, so an
address in use keeps working while a new one is being confirmed.
``stop_token`` is the link in every email that turns them off.

Turning the emails off deletes the row, and so does deleting the account.
After a restore of the database every row is deleted before the app serves
anyone: somebody who had turned the emails off could be back in it.

One new table, so the runtime role needs a GRANT before the image that uses
it is deployed: SELECT, INSERT, UPDATE, DELETE on email_subscriptions.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0064"
down_revision: Union[str, Sequence[str], None] = "0063"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE email_subscriptions (
            account_id uuid PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
            address text CHECK (length(address) <= 254),
            confirmed_at timestamptz,
            work_schedule boolean NOT NULL DEFAULT false,
            sort_changes boolean NOT NULL DEFAULT false,
            training boolean NOT NULL DEFAULT false,
            news boolean NOT NULL DEFAULT false,
            stop_token text NOT NULL UNIQUE,
            waiting_address text CHECK (length(waiting_address) <= 254),
            code_hash text,
            code_expires_at timestamptz,
            code_tries integer NOT NULL DEFAULT 0,
            CHECK ((address IS NULL) = (confirmed_at IS NULL)),
            CHECK ((waiting_address IS NULL) = (code_hash IS NULL)),
            CHECK ((waiting_address IS NULL) = (code_expires_at IS NULL)),
            CHECK (address IS NOT NULL OR waiting_address IS NOT NULL)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS email_subscriptions")
