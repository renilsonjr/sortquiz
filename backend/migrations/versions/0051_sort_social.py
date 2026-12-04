"""Sort Social: posts, replies and likes between supervisors (issue #568).

Revision ID: 0051
Revises: 0050
Create Date: 2026-12-04

Three tables. A post is 'public' (every approved supervisor and the owner
read it) or 'private' (only its author reads it; the owner does not see
it in the app either, though the text is stored here all the same, and
the privacy page says so). A reply and a like always belong to a public
post.

Everything goes with its author's account and with its post (ON DELETE
CASCADE): deleting an account removes that person's posts, replies and
likes, and removing a post removes what was said under it.

Three new tables, so the runtime role needs a GRANT on each (SELECT,
INSERT, DELETE) before the image that reads them is deployed.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0051"
down_revision: Union[str, Sequence[str], None] = "0050"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE social_posts (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            author_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
            visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX social_posts_newest ON social_posts (created_at DESC, id DESC)")
    op.execute(
        "CREATE INDEX social_posts_by_author ON social_posts (author_account_id, created_at DESC)"
    )
    op.execute(
        """
        CREATE TABLE social_replies (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            post_id uuid NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
            author_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX social_replies_by_post ON social_replies (post_id, created_at, id)")
    op.execute(
        "CREATE INDEX social_replies_by_author ON social_replies (author_account_id, created_at DESC)"
    )
    op.execute(
        """
        CREATE TABLE social_likes (
            post_id uuid NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (post_id, account_id)
        )
        """
    )
    op.execute("CREATE INDEX social_likes_by_account ON social_likes (account_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS social_likes")
    op.execute("DROP TABLE IF EXISTS social_replies")
    op.execute("DROP TABLE IF EXISTS social_posts")
