"""Duel invitations: who challenged whom, and who may not.

Revision ID: 0068
Revises: 0067
Create Date: 2026-12-27

An invitation (#674) points at an ordinary Versus room that is kept for one
player: `versus_rooms.reserved` is what stops that room's code from opening
it. Whether an invitation is still open is not stored. It is open while its
room is waiting and nobody has answered it, so a room that runs out or is
closed takes the invitation with it.

`versus_invite_stops` is who a player does not want to hear from, and
`accounts.duel_invites` turns every invitation off.

Invitations and stops go with either account (ON DELETE CASCADE), and an
invitation is deleted after seven days (backend/retention.py). The room is
swept much sooner, and leaves the invitation behind for the daily limit.

Two new tables, so the runtime role needs SELECT, INSERT, UPDATE, DELETE on
each before the image that reads them is deployed. The clean-up that runs
once a minute deletes from versus_invites, so this is needed also while
nobody invites anybody.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0068"
down_revision: Union[str, Sequence[str], None] = "0067"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE versus_rooms ADD COLUMN reserved boolean NOT NULL DEFAULT false")
    op.execute("ALTER TABLE accounts ADD COLUMN duel_invites boolean NOT NULL DEFAULT true")
    op.execute(
        """
        CREATE TABLE versus_invites (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            room_id uuid UNIQUE REFERENCES versus_rooms(id) ON DELETE SET NULL,
            from_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            to_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            rematch boolean NOT NULL DEFAULT false,
            answer text CHECK (answer IN ('accepted', 'declined')),
            created_at timestamptz NOT NULL,
            CHECK (from_account_id <> to_account_id)
        )
        """
    )
    op.execute("CREATE INDEX versus_invites_to ON versus_invites (to_account_id, created_at DESC)")
    op.execute("CREATE INDEX versus_invites_from ON versus_invites (from_account_id, created_at DESC)")
    op.execute("CREATE INDEX versus_invites_by_age ON versus_invites (created_at)")
    op.execute(
        """
        CREATE TABLE versus_invite_stops (
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            stopped_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL,
            PRIMARY KEY (account_id, stopped_account_id),
            CHECK (account_id <> stopped_account_id)
        )
        """
    )
    op.execute("CREATE INDEX versus_invite_stops_stopped ON versus_invite_stops (stopped_account_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS versus_invite_stops")
    op.execute("DROP TABLE IF EXISTS versus_invites")
    op.execute("ALTER TABLE accounts DROP COLUMN IF EXISTS duel_invites")
    op.execute("ALTER TABLE versus_rooms DROP COLUMN IF EXISTS reserved")
