"""The supervisors' notice board (#565).

The owner writes notices at any time: the week's hours, a reminder for the
building. Approved supervisors read them on their Home. A notice is shown
as the owner typed it, in the language the owner typed it in; nothing is
translated. A notice can be pinned, and pinned ones are read first.

Each notice has an audience (migration 0055). 'supervisors' is read by
approved supervisors and the owner, as every notice was at first.
'everyone' is also read by any signed-in player, on their Home. A player's
read is never refused: it returns the notices meant for everyone, which
may be none. A guest has no account and reads nothing.
"""
from uuid import UUID

from backend.auth import supervisors
from backend.auth.owner import is_active_owner
from backend.db import migrate

TITLE_MAX = 80
BODY_MAX = 1000
# a board, not an archive: the owner removes what is old
MAX_NOTICES = 30
AUDIENCES = ("supervisors", "everyone")


class NoticeError(Exception):
    """A refusal with a reason the owner may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def _require_owner(conn, account_id) -> None:
    if not is_active_owner(conn, account_id):
        raise NoticeError("Only the owner may write notices.", forbidden=True)


def _clean(title: str, body: str) -> tuple[str, str]:
    title = " ".join(title.split())
    # line breaks are the owner's layout (a list of hours); the spaces at
    # the ends of lines and the blank lines around the text are not
    body = "\n".join(line.rstrip() for line in body.replace("\r\n", "\n").split("\n")).strip()
    if not title:
        raise NoticeError("A notice needs a title.")
    if len(title) > TITLE_MAX:
        raise NoticeError(f"The title can have up to {TITLE_MAX} characters.")
    if len(body) > BODY_MAX:
        raise NoticeError(f"The text can have up to {BODY_MAX} characters.")
    return title, body


def _audience(value: str) -> str:
    if value not in AUDIENCES:
        raise NoticeError("Choose who the notice is for.")
    return value


def checked(title: str, body: str, audience: str) -> tuple[str, str, str]:
    """What the board would keep of a notice, before it is posted."""
    return (*_clean(title, body), _audience(audience))


_COLUMNS = "id, title, body, pinned, audience, created_at, updated_at"


def board(conn, account_id) -> list[dict]:
    """What this account may read, pinned first, then newest first.

    A supervisor and the owner read every notice. Anyone else reads only
    the notices whose audience is 'everyone'. The filter is in the query,
    so a supervisors-only notice never leaves the database for a player.
    """
    staff = supervisors.is_supervisor(conn, account_id) or is_active_owner(conn, account_id)
    return migrate.fetch_all(
        conn,
        f"SELECT {_COLUMNS} FROM supervisor_notices"
        + ("" if staff else " WHERE audience = 'everyone'")
        + " ORDER BY pinned DESC, created_at DESC, id",
    )


def write(
    conn, owner_account_id, *, title: str, body: str, pinned: bool, audience: str = "supervisors"
) -> dict:
    _require_owner(conn, owner_account_id)
    title, body = _clean(title, body)
    audience = _audience(audience)
    count = migrate.fetch_one(conn, "SELECT count(*) AS n FROM supervisor_notices")["n"]
    if count >= MAX_NOTICES:
        raise NoticeError(
            f"The board holds up to {MAX_NOTICES} notices. Remove an old one first."
        )
    return migrate.fetch_one(
        conn,
        "INSERT INTO supervisor_notices (title, body, pinned, audience) VALUES (%s, %s, %s, %s)"
        f" RETURNING {_COLUMNS}",
        (title, body, pinned, audience),
    )


def edit(
    conn,
    owner_account_id,
    notice_id: UUID,
    *,
    title: str,
    body: str,
    pinned: bool,
    audience: str = "supervisors",
) -> dict:
    _require_owner(conn, owner_account_id)
    title, body = _clean(title, body)
    audience = _audience(audience)
    row = migrate.fetch_one(
        conn,
        "UPDATE supervisor_notices SET title = %s, body = %s, pinned = %s, audience = %s,"
        f" updated_at = now() WHERE id = %s RETURNING {_COLUMNS}",
        (title, body, pinned, audience, notice_id),
    )
    if row is None:
        raise NoticeError("That notice is no longer on the board.", missing=True)
    return row


def remove(conn, owner_account_id, notice_id: UUID) -> None:
    _require_owner(conn, owner_account_id)
    row = migrate.fetch_one(
        conn, "DELETE FROM supervisor_notices WHERE id = %s RETURNING id", (notice_id,)
    )
    if row is None:
        raise NoticeError("That notice is no longer on the board.", missing=True)
