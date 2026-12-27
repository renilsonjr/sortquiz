"""Sort Social: what supervisors post, and who may read it (#568).

A closed room. Its members are the approved supervisors and the owner;
a regular player, or an account that only asked to be a supervisor, is
refused everywhere here.

The rules, as the owner set them on 2026-12-04:

* A post is **public** (every member reads it) or **private** ("Only I
  can see": its author reads it and nobody else, the owner included). A
  private post is stored like any other; it is simply never returned to
  anybody but its author.
* Replies and likes belong to public posts only. A private post has one
  reader, so there is nobody to reply.
* The author removes their own post or reply. The owner removes any
  public post and any reply. The owner asking for somebody else's private
  post is answered exactly like a post that does not exist.
* What a member wrote is shown only while they are a member: when the
  owner removes a supervisor, that person's public posts and replies
  leave the feed, and come back if the owner approves them again.
* Text only. Nothing here is ever drawn as markup; the page escapes it.
"""
from datetime import datetime
from uuid import UUID

from backend.auth import supervisors
from backend.auth.owner import is_active_owner
from backend.db import migrate

PUBLIC = "public"
PRIVATE = "private"
POST_MAX = 500
REPLY_MAX = 300
POSTS_PER_DAY = 20
REPLIES_PER_DAY = 60
PAGE = 20
# a thread is a conversation under one post, not an archive
REPLIES_SHOWN = 200

# shared with the chat (social_chat.py): an author counts while they are an approved supervisor or the owner
MEMBER = (
    "(a.deleted_at IS NULL AND (a.supervisor_status = 'approved' OR a.is_owner = true))"
)


class SocialError(Exception):
    """A refusal with a reason the member may be shown."""

    def __init__(self, reason: str, *, forbidden: bool = False, missing: bool = False):
        super().__init__(reason)
        self.reason = reason
        self.forbidden = forbidden
        self.missing = missing


def require_member(conn, account_id) -> bool:
    """Refuse a non-member; answer whether this member is the owner."""
    owner = is_active_owner(conn, account_id)
    if not owner and not supervisors.is_supervisor(conn, account_id):
        raise SocialError("Sort Social is for supervisors.", forbidden=True)
    return owner


def tidy(text: str, limit: int, what: str) -> str:
    # line breaks are part of what somebody wrote; trailing spaces and the
    # blank lines around the text are not, and three blank lines in a row
    # are one
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    kept: list[str] = []
    for line in lines:
        if line == "" and kept and kept[-1] == "":
            continue
        kept.append(line)
    text = "\n".join(kept).strip()
    if not text:
        raise SocialError(f"A {what} needs some text.")
    if len(text) > limit:
        raise SocialError(f"A {what} can have up to {limit} characters.")
    return text


_POST_COLUMNS = """
    p.id, p.body, p.visibility, p.created_at,
    a.username AS author, a.avatar AS author_avatar, a.is_owner AS author_is_owner,
    (p.author_account_id = %(me)s) AS mine,
    (SELECT count(*) FROM social_likes l WHERE l.post_id = p.id) AS likes,
    EXISTS (SELECT 1 FROM social_likes l WHERE l.post_id = p.id AND l.account_id = %(me)s) AS liked,
    (SELECT count(*) FROM social_replies r JOIN accounts a ON a.id = r.author_account_id
        WHERE r.post_id = p.id AND """ + MEMBER + """) AS replies
"""

# what one member may read: their own posts of either kind, and the public
# posts of whoever is a member right now
_VISIBLE = (
    "(p.author_account_id = %(me)s OR (p.visibility = 'public' AND " + MEMBER + "))"
)


def _with_powers(row: dict, owner: bool) -> dict:
    row["can_remove"] = bool(row["mine"] or (owner and row["visibility"] == PUBLIC))
    return row


def feed(conn, account_id, *, before: tuple[datetime, UUID] | None = None) -> dict:
    """One page of the feed, newest first, and where the next page starts."""
    owner = require_member(conn, account_id)
    params = {"me": account_id, "limit": PAGE + 1}
    older = ""
    if before is not None:
        older = " AND (p.created_at, p.id) < (%(at)s, %(id)s)"
        params["at"], params["id"] = before
    rows = migrate.fetch_all(
        conn,
        f"SELECT {_POST_COLUMNS} FROM social_posts p"
        " JOIN accounts a ON a.id = p.author_account_id"
        f" WHERE {_VISIBLE}{older}"
        " ORDER BY p.created_at DESC, p.id DESC LIMIT %(limit)s",
        params,
    )
    page = [_with_powers(row, owner) for row in rows[:PAGE]]
    more = len(rows) > PAGE
    return {"posts": page, "next": (page[-1]["created_at"], page[-1]["id"]) if more else None}


def _visible_post(conn, account_id, post_id: UUID, *, lock: bool = False) -> dict:
    row = migrate.fetch_one(
        conn,
        f"SELECT {_POST_COLUMNS}, p.author_account_id FROM social_posts p"
        " JOIN accounts a ON a.id = p.author_account_id"
        f" WHERE p.id = %(post)s AND {_VISIBLE}" + (" FOR UPDATE OF p" if lock else ""),
        {"me": account_id, "post": post_id},
    )
    if row is None:
        # a private post of somebody else's, a removed one and one that never
        # existed are the same answer, so nothing can be learned by asking
        raise SocialError("That post is no longer here.", missing=True)
    return row


def _public_post(conn, account_id, post_id: UUID) -> dict:
    post = _visible_post(conn, account_id, post_id)
    if post["visibility"] != PUBLIC:
        raise SocialError("Only you can see this post, so it has no replies or likes.")
    return post


def post(conn, account_id, *, body: str, visibility: str) -> dict:
    owner = require_member(conn, account_id)
    if visibility not in (PUBLIC, PRIVATE):
        raise SocialError("A post is Public or Only I can see.")
    body = tidy(body, POST_MAX, "post")
    today = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM social_posts"
        " WHERE author_account_id = %s AND created_at > now() - interval '1 day'",
        (account_id,),
    )["n"]
    if today >= POSTS_PER_DAY:
        raise SocialError("That is a lot of posts for one day. Try again tomorrow.")
    created = migrate.fetch_one(
        conn,
        "INSERT INTO social_posts (author_account_id, body, visibility)"
        " VALUES (%s, %s, %s) RETURNING id",
        (account_id, body, visibility),
    )
    return _with_powers(_visible_post(conn, account_id, created["id"]), owner)


def remove_post(conn, account_id, post_id: UUID) -> None:
    owner = require_member(conn, account_id)
    found = _visible_post(conn, account_id, post_id, lock=True)
    if not _with_powers(found, owner)["can_remove"]:
        raise SocialError("Only the author or the owner removes a post.", forbidden=True)
    migrate.execute(conn, "DELETE FROM social_posts WHERE id = %s", (post_id,))


def is_someone_elses(conn, account_id, post_id: UUID) -> bool:
    """Whether removing this post would be the owner's power, not the
    author's own. Lets the route ask for the Quiz Code only then."""
    row = migrate.fetch_one(
        conn, "SELECT author_account_id FROM social_posts WHERE id = %s", (post_id,)
    )
    return row is not None and row["author_account_id"] != account_id


_REPLY_COLUMNS = (
    "r.id, r.post_id, r.body, r.created_at, a.username AS author, a.avatar AS author_avatar,"
    " a.is_owner AS author_is_owner, (r.author_account_id = %(me)s) AS mine"
)


def replies(conn, account_id, post_id: UUID) -> list[dict]:
    """The conversation under a public post, oldest first."""
    owner = require_member(conn, account_id)
    found = _visible_post(conn, account_id, post_id)
    if found["visibility"] != PUBLIC:
        return []
    rows = migrate.fetch_all(
        conn,
        f"SELECT {_REPLY_COLUMNS} FROM social_replies r"
        " JOIN accounts a ON a.id = r.author_account_id"
        f" WHERE r.post_id = %(post)s AND {MEMBER}"
        f" ORDER BY r.created_at, r.id LIMIT {REPLIES_SHOWN}",
        {"me": account_id, "post": post_id},
    )
    for row in rows:
        row["can_remove"] = bool(row["mine"] or owner)
    return rows


def reply(conn, account_id, post_id: UUID, *, body: str) -> dict:
    require_member(conn, account_id)
    _public_post(conn, account_id, post_id)
    body = tidy(body, REPLY_MAX, "reply")
    today = migrate.fetch_one(
        conn,
        "SELECT count(*) AS n FROM social_replies"
        " WHERE author_account_id = %s AND created_at > now() - interval '1 day'",
        (account_id,),
    )["n"]
    if today >= REPLIES_PER_DAY:
        raise SocialError("That is a lot of replies for one day. Try again tomorrow.")
    created = migrate.fetch_one(
        conn,
        "INSERT INTO social_replies (post_id, author_account_id, body)"
        " VALUES (%s, %s, %s) RETURNING id",
        (post_id, account_id, body),
    )
    row = migrate.fetch_one(
        conn,
        f"SELECT {_REPLY_COLUMNS} FROM social_replies r"
        " JOIN accounts a ON a.id = r.author_account_id WHERE r.id = %(reply)s",
        {"me": account_id, "reply": created["id"]},
    )
    row["can_remove"] = True
    return row


def reply_is_someone_elses(conn, account_id, reply_id: UUID) -> bool:
    row = migrate.fetch_one(
        conn, "SELECT author_account_id FROM social_replies WHERE id = %s", (reply_id,)
    )
    return row is not None and row["author_account_id"] != account_id


def remove_reply(conn, account_id, reply_id: UUID) -> None:
    owner = require_member(conn, account_id)
    row = migrate.fetch_one(
        conn,
        "SELECT r.author_account_id, r.post_id FROM social_replies r WHERE r.id = %s FOR UPDATE",
        (reply_id,),
    )
    if row is None:
        raise SocialError("That reply is no longer here.", missing=True)
    # the reply must hang under a post this member can read
    _visible_post(conn, account_id, row["post_id"])
    if row["author_account_id"] != account_id and not owner:
        raise SocialError("Only the author or the owner removes a reply.", forbidden=True)
    migrate.execute(conn, "DELETE FROM social_replies WHERE id = %s", (reply_id,))


def like(conn, account_id, post_id: UUID, *, on: bool) -> dict:
    """Like or unlike; doing either twice changes nothing."""
    require_member(conn, account_id)
    _public_post(conn, account_id, post_id)
    if on:
        migrate.execute(
            conn,
            "INSERT INTO social_likes (post_id, account_id) VALUES (%s, %s)"
            " ON CONFLICT DO NOTHING",
            (post_id, account_id),
        )
    else:
        migrate.execute(
            conn,
            "DELETE FROM social_likes WHERE post_id = %s AND account_id = %s",
            (post_id, account_id),
        )
    count = migrate.fetch_one(
        conn, "SELECT count(*) AS n FROM social_likes WHERE post_id = %s", (post_id,)
    )["n"]
    return {"likes": count, "liked": on}
