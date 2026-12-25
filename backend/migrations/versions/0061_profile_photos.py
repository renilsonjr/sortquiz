"""Profile photos, and the Season 1 icon each player keeps.

Revision ID: 0061
Revises: 0060
Create Date: 2026-12-25

From this version a player's icon is a photo of their own. The animals of
Season 1 leave the list: each account keeps the one it was using when this
migration ran (``legacy_avatar``) and nobody can take another.

``accounts.avatar`` stays the one thing every screen reads. It holds the
animal's key as before, or the id of an approved photo.

A photo is a 256 x 256 JPEG of at most 40,000 bytes, so it lives here and
not in a storage account. The picture is dropped as soon as nobody may see
it; the row stays thirty days, for the daily limit and to tell the player
the answer.

One new table, so the runtime role needs a GRANT before the image that
writes it is deployed: SELECT, INSERT, UPDATE, DELETE on profile_photos.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0061"
down_revision: Union[str, Sequence[str], None] = "0060"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE accounts ADD COLUMN legacy_avatar varchar(16) NULL")
    op.execute("UPDATE accounts SET legacy_avatar = avatar WHERE avatar IS NOT NULL")
    op.execute(
        """
        CREATE TABLE profile_photos (
            id varchar(16) PRIMARY KEY CHECK (id ~ '^p[0-9a-f]{15}$'),
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            status text NOT NULL
                CHECK (status IN ('waiting', 'approved', 'declined', 'removed', 'withdrawn')),
            image bytea CHECK (octet_length(image) <= 40000),
            created_at timestamptz NOT NULL DEFAULT now(),
            decided_at timestamptz,
            CHECK ((status IN ('waiting', 'approved')) = (image IS NOT NULL))
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX profile_photos_one_waiting ON profile_photos (account_id)"
        " WHERE status = 'waiting'"
    )
    op.execute(
        "CREATE UNIQUE INDEX profile_photos_one_approved ON profile_photos (account_id)"
        " WHERE status = 'approved'"
    )
    op.execute("CREATE INDEX profile_photos_by_account ON profile_photos (account_id, created_at)")


def downgrade() -> None:
    op.execute("UPDATE accounts SET avatar = legacy_avatar WHERE avatar ~ '^p[0-9a-f]{15}$'")
    op.execute("DROP TABLE IF EXISTS profile_photos")
    op.execute("ALTER TABLE accounts DROP COLUMN IF EXISTS legacy_avatar")
