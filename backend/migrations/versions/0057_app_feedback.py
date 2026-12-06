"""What players say about the app: a recommendation score and readiness.

Revision ID: 0057
Revises: 0056
Create Date: 2026-12-06

Two small questions, asked on Home, each at most once per account.

``app_feedback`` holds the answer to "would you recommend this app to a new
employee", 0 to 10, with an optional comment. One row per account. A NULL
score means the player said no thanks: the row is what stops the question
from being asked again.

``readiness_answers`` holds "how ready do you feel to sort", 1 to 5, asked
of a new account in its first days (stage ``first``) and again some weeks
later (stage ``later``). One row per account per stage; a NULL score is a
skip. The pair is the before and after.

Neither table reaches Quiz Cup points, prizes, badges or any board.

**Both tables need a GRANT to the runtime role before the image that reads
them is deployed.** A new table does not inherit the privileges of the ones
beside it. DELETE is part of it: deleting an account removes its answers.

    GRANT SELECT, INSERT, UPDATE, DELETE ON app_feedback TO "<app-role>";
    GRANT SELECT, INSERT, UPDATE, DELETE ON readiness_answers TO "<app-role>";

Run them against the application database first, then swap the image.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0057"
down_revision: Union[str, Sequence[str], None] = "0056"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE app_feedback (
            account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
            score smallint NULL CHECK (score BETWEEN 0 AND 10),
            comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
            created_at timestamptz NOT NULL
        )
        """
    )
    op.execute(
        """
        CREATE TABLE readiness_answers (
            account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            stage text NOT NULL CHECK (stage IN ('first', 'later')),
            score smallint NULL CHECK (score BETWEEN 1 AND 5),
            created_at timestamptz NOT NULL,
            PRIMARY KEY (account_id, stage)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE readiness_answers")
    op.execute("DROP TABLE app_feedback")
