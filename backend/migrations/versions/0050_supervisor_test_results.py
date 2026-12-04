"""Results of the tests a supervisor gives (issue #566).

Revision ID: 0050
Revises: 0049
Create Date: 2026-12-04

A supervisor types who is being tested, picks a test and hands over the
phone. The result is kept under the supervisor's account, so it follows the
supervisor across devices and the owner can see everyone's.

``tested_name`` is what the supervisor typed for the person tested. It is
personal data about somebody who has no account here, which is why a row
goes with its supervisor's account (ON DELETE CASCADE) and why
backend/retention.py removes it after a fixed number of days.

``kind`` is 'practice' for the Practice tests; 'flash' is reserved for the
Flash tests of #567 so that slice needs no change to this table.

A new table, so the runtime role needs a GRANT on it (SELECT, INSERT,
DELETE) before the image that writes it is deployed.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0050"
down_revision: Union[str, Sequence[str], None] = "0049"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE supervisor_test_results (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            supervisor_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            tested_name text NOT NULL CHECK (char_length(tested_name) BETWEEN 1 AND 40),
            kind text NOT NULL DEFAULT 'practice' CHECK (kind IN ('practice', 'flash')),
            test_key text NOT NULL CHECK (char_length(test_key) BETWEEN 1 AND 60),
            test_label text NOT NULL CHECK (char_length(test_label) BETWEEN 1 AND 80),
            correct integer NOT NULL CHECK (correct >= 0),
            total integer NOT NULL CHECK (total BETWEEN 1 AND 100),
            total_ms integer NOT NULL CHECK (total_ms >= 0),
            created_at timestamptz NOT NULL DEFAULT now(),
            CHECK (correct <= total)
        )
        """
    )
    op.execute(
        "CREATE INDEX supervisor_test_results_by_supervisor"
        " ON supervisor_test_results (supervisor_account_id, created_at DESC)"
    )
    op.execute(
        "CREATE INDEX supervisor_test_results_by_time"
        " ON supervisor_test_results (created_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS supervisor_test_results")
