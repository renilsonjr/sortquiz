"""A player's own photo as their profile icon.

The player sends one, the owner looks at it, and only then do others see
it. Nothing about the file a player picked is kept: the phone crops it to a
256 x 256 JPEG, and this module puts together a new file from the picture
parts of that one, which leaves behind whatever else it carried (where it
was taken, say).

No image library: the server never decodes a picture, it only reads the
JPEG's own list of parts. Every release of the usual library had an open
advisory when this was written.

An account has at most one photo in use and one waiting. ``accounts.avatar``
holds the id of the one in use.
"""
import base64
import binascii
import secrets
from datetime import timedelta

from backend.db import migrate

SIDE = 256
MAX_BYTES = 40_000
PER_DAY = 3
KEEP_ANSWER = timedelta(days=30)
_UNREADABLE = "That photo could not be read. Choose another one."


class PhotoError(Exception):
    """Refused; the message is a sentence the person can read."""

    def __init__(self, reason: str, *, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.missing = missing


# The parts of a JPEG that make the picture: quantization and Huffman tables,
# the restart interval, the frame (baseline or progressive) and the scans.
_TABLES = frozenset({0xDB, 0xC4, 0xDD})
_FRAMES = frozenset({0xC0, 0xC2})
_FRAME_HEADER = b"\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"


def clean_image(encoded: str) -> bytes:
    """The JPEG to store, put together again from what the phone sent."""
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise PhotoError(_UNREADABLE) from None
    if len(raw) > MAX_BYTES:
        raise PhotoError("That photo is too large.")
    try:
        image = _picture_parts(raw)
    except (IndexError, ValueError):
        raise PhotoError(_UNREADABLE) from None
    if len(image) > MAX_BYTES:
        raise PhotoError("That photo is too large.")
    return image


def _picture_parts(raw: bytes) -> bytes:
    """*raw* with only its picture parts, or ValueError when it is not a
    whole JPEG of the one size. Notes, camera details, thumbnails and
    anything after the end are dropped; an unknown part is refused."""
    if raw[:2] != b"\xff\xd8":
        raise ValueError("not a JPEG")
    out = bytearray(b"\xff\xd8" + _FRAME_HEADER)
    seen = set()
    at = 2
    while True:
        if raw[at] != 0xFF:
            raise ValueError("no marker where one belongs")
        while raw[at] == 0xFF:
            at += 1
        marker = raw[at]
        at += 1
        if marker == 0xD9:
            if not {0xDB, 0xC4, 0xDA} <= seen:
                raise ValueError("ends before the picture")
            return bytes(out + b"\xff\xd9")
        length = int.from_bytes(raw[at:at + 2], "big")
        part = raw[at:at + length]
        if length < 2 or len(part) != length:
            raise ValueError("cut short")
        at += length
        if 0xE0 <= marker <= 0xEF or marker == 0xFE:
            continue
        if marker in _FRAMES:
            if seen & _FRAMES:
                raise ValueError("two frames")
            size = (int.from_bytes(part[5:7], "big"), int.from_bytes(part[3:5], "big"))
            if part[2] != 8 or size != (SIDE, SIDE) or part[7] not in (1, 3):
                raise ValueError("another size or kind")
        elif marker == 0xDA:
            if not seen & _FRAMES:
                raise ValueError("a scan before the frame")
        elif marker not in _TABLES:
            raise ValueError("an unknown part")
        seen.add(marker)
        out += bytes((0xFF, marker)) + part
        if marker == 0xDA:
            # the picture itself runs to the next marker; FF 00 is a plain
            # FF in it, and FF D0 to D7 are its own restart points
            start = at
            while raw[at] != 0xFF or raw[at + 1] == 0 or 0xD0 <= raw[at + 1] <= 0xD7:
                at += 1
            out += raw[start:at]


def _lock_account(conn, account_id):
    return migrate.fetch_one(
        conn,
        "SELECT id, is_owner, legacy_avatar FROM accounts"
        " WHERE id = %s AND deleted_at IS NULL FOR UPDATE",
        (account_id,),
    )


def _close(conn, account_id, status, closes, now) -> None:
    """End the account's photo in state *status*: the picture goes."""
    migrate.execute(
        conn,
        "UPDATE profile_photos SET status = %s, image = NULL, decided_at = %s"
        " WHERE account_id = %s AND status = %s",
        (closes, now, account_id, status),
    )


def _use(conn, account_id, photo_id, now) -> None:
    """Make a waiting photo the account's icon, in place of the last one."""
    _close(conn, account_id, "approved", "removed", now)
    migrate.execute(
        conn,
        "UPDATE profile_photos SET status = 'approved', decided_at = %s WHERE id = %s",
        (now, photo_id),
    )
    migrate.execute(
        conn, "UPDATE accounts SET avatar = %s WHERE id = %s", (photo_id, account_id)
    )


def send(conn, account_id, encoded: str, *, now) -> None:
    """Keep a photo for the owner to look at. The owner's own is used at once."""
    image = clean_image(encoded)
    account = _lock_account(conn, account_id)
    if account is None:
        raise PhotoError("Not found", missing=True)
    if _sent_today(conn, account_id, now) >= PER_DAY:
        raise PhotoError("You can send 3 photos a day. Try again tomorrow.")
    _close(conn, account_id, "waiting", "withdrawn", now)
    photo_id = "p" + secrets.token_hex(8)[:15]
    migrate.execute(
        conn,
        "INSERT INTO profile_photos (id, account_id, status, image, created_at)"
        " VALUES (%s, %s, 'waiting', %s, %s)",
        (photo_id, account_id, image, now),
    )
    if account["is_owner"]:
        _use(conn, account_id, photo_id, now)


def _sent_today(conn, account_id, now) -> int:
    return migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM profile_photos WHERE account_id = %s AND created_at > %s",
        (account_id, now - timedelta(days=1)),
    )["n"]


def withdraw(conn, account_id, *, now) -> None:
    """The player takes back the photo that is waiting."""
    _lock_account(conn, account_id)
    _close(conn, account_id, "waiting", "withdrawn", now)


def _stop_using(conn, account_id, now) -> None:
    migrate.execute(
        conn,
        "UPDATE accounts SET avatar = NULL WHERE id = %s AND avatar IN"
        " (SELECT id FROM profile_photos WHERE account_id = %s AND status = 'approved')",
        (account_id, account_id),
    )
    _close(conn, account_id, "approved", "removed", now)


def delete_mine(conn, account_id, *, now) -> None:
    """The player deletes their approved photo."""
    _lock_account(conn, account_id)
    _stop_using(conn, account_id, now)


def mine(conn, account_id, *, now) -> dict:
    """What the player's own icon screen shows."""
    account = migrate.fetch_one(
        conn, "SELECT avatar, legacy_avatar FROM accounts WHERE id = %s", (account_id,)
    )
    rows = migrate.fetch_all(
        conn,
        "SELECT id, status FROM profile_photos WHERE account_id = %s"
        " ORDER BY created_at DESC, id",
        (account_id,),
    )
    by_status = {row["status"]: row["id"] for row in reversed(rows)}
    return {
        "avatar": account["avatar"],
        "legacy": account["legacy_avatar"],
        "photo": by_status.get("approved"),
        "waiting": by_status.get("waiting"),
        "declined": bool(rows) and rows[0]["status"] == "declined",
        "left_today": max(0, PER_DAY - _sent_today(conn, account_id, now)),
    }


def may_use(conn, account_id, key: str) -> bool:
    """Whether the account may put *key* on: its own Season 1 icon, or its
    own approved photo."""
    return migrate.fetch_one(
        conn,
        "SELECT 1 FROM accounts a WHERE a.id = %s AND (a.legacy_avatar = %s OR EXISTS"
        " (SELECT 1 FROM profile_photos p WHERE p.account_id = a.id AND p.id = %s"
        "  AND p.status = 'approved'))",
        (account_id, key, key),
    ) is not None


def picture(conn, photo_id: str, *, viewer_id, viewer_is_owner: bool) -> bytes | None:
    """The JPEG, when this viewer may see it. An approved photo is for every
    signed-in player; a waiting one for its sender and the owner."""
    row = migrate.fetch_one(
        conn,
        "SELECT p.image, p.status, p.account_id FROM profile_photos p"
        " JOIN accounts a ON a.id = p.account_id"
        " WHERE p.id = %s AND p.image IS NOT NULL AND a.deleted_at IS NULL",
        (photo_id,),
    )
    if row is None:
        return None
    if row["status"] != "approved" and not viewer_is_owner and row["account_id"] != viewer_id:
        return None
    return bytes(row["image"])


def for_owner(conn) -> list[dict]:
    """Every photo waiting or in use; the ones waiting first, oldest first."""
    return migrate.fetch_all(
        conn,
        "SELECT p.id, p.status, p.created_at, a.username, a.tag FROM profile_photos p"
        " JOIN accounts a ON a.id = p.account_id"
        " WHERE p.image IS NOT NULL AND a.deleted_at IS NULL"
        " ORDER BY p.status = 'waiting' DESC,"
        " CASE WHEN p.status = 'waiting' THEN p.created_at END, a.username_lower",
    )


def decide(conn, photo_id: str, action: str, *, now) -> None:
    """The owner's answer: ``approve`` or ``decline`` a waiting photo, or
    ``remove`` one in use."""
    found = migrate.fetch_one(
        conn, "SELECT account_id FROM profile_photos WHERE id = %s", (photo_id,)
    )
    # the account first, as send() does, so the two cannot wait on each other
    if found is None or _lock_account(conn, found["account_id"]) is None:
        raise PhotoError("Not found", missing=True)
    row = migrate.fetch_one(
        conn, "SELECT status FROM profile_photos WHERE id = %s", (photo_id,)
    )
    if row["status"] != ("approved" if action == "remove" else "waiting"):
        raise PhotoError("That photo is no longer there. The list was updated.")
    if action == "approve":
        _use(conn, found["account_id"], photo_id, now)
    elif action == "decline":
        _close(conn, found["account_id"], "waiting", "declined", now)
    else:
        _stop_using(conn, found["account_id"], now)


def forget_account(conn, account_id) -> None:
    """A deleted account's photos go with it, at once."""
    migrate.execute(conn, "DELETE FROM profile_photos WHERE account_id = %s", (account_id,))


def purge_old(conn, *, clock) -> None:
    """Answers with no picture left go after thirty days."""
    migrate.execute(
        conn,
        "DELETE FROM profile_photos WHERE image IS NULL AND created_at < %s",
        (clock.now() - KEEP_ANSWER,),
    )
