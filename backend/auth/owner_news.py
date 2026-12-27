"""The red numbers on the owner's tools: how many things wait in each.

Two kinds. What needs an answer (photos, chart changes, supervisor requests,
recovery messages, cases, ties) counts until it is answered. What is only
news (accounts, social, feedback) counts until the owner opens the list.

Counts only: no name and no text leaves here.
"""
from backend.auth.owner import is_active_owner
from backend.db import migrate

NEWS = ("accounts", "social", "feedback")

_SEEN = "(SELECT seen_at FROM owner_news_seen WHERE tool = '{}')"

_COUNTS = {
    "photos": "SELECT count(*) FROM profile_photos p JOIN accounts a ON a.id = p.account_id"
    " WHERE p.status = 'waiting' AND a.deleted_at IS NULL",
    # a request whose last day passed can no longer be answered
    "changes": "SELECT count(*) FROM chart_changes"
    " WHERE status = 'waiting' AND last_day >= %(today)s",
    "supervisors": "SELECT count(*) FROM accounts"
    " WHERE supervisor_status = 'requested' AND deleted_at IS NULL",
    "messages": "SELECT count(*) FROM recovery_messages WHERE resolved_at IS NULL",
    "cases": "SELECT (SELECT count(*) FROM support_tickets WHERE closed_at IS NULL)"
    " + (SELECT count(*) FROM connection_flags WHERE closed_at IS NULL)",
    "ties": "SELECT count(*) FROM tiebreak_groups WHERE status = 'owner_selection'",
    "accounts": "SELECT count(*) FROM accounts WHERE deleted_at IS NULL AND NOT is_owner"
    " AND created_at > " + _SEEN.format("accounts"),
    # posts and replies; a private post is its author's alone, so not even
    # its existence is told
    "social": "SELECT (SELECT count(*) FROM social_posts WHERE visibility = 'public'"
    " AND author_account_id <> %(owner)s AND created_at > " + _SEEN.format("social") + ")"
    " + (SELECT count(*) FROM social_replies WHERE author_account_id <> %(owner)s"
    " AND created_at > " + _SEEN.format("social") + ")",
    # a skipped question is not an answer
    "feedback": "SELECT count(*) FROM app_feedback WHERE score IS NOT NULL"
    " AND created_at > " + _SEEN.format("feedback"),
}

_ALL = "SELECT " + ", ".join(f"({sql}) AS {tool}" for tool, sql in _COUNTS.items())


class NotOwner(Exception):
    """Only the owner has these numbers."""


def counts(conn, owner_account_id, today) -> dict[str, int]:
    if not is_active_owner(conn, owner_account_id):
        raise NotOwner
    row = migrate.fetch_one(conn, _ALL, {"owner": owner_account_id, "today": today})
    return {tool: int(row[tool]) for tool in _COUNTS}


def mark_seen(conn, owner_account_id, tool: str) -> None:
    """The owner opened this list. What arrives after this counts again."""
    if not is_active_owner(conn, owner_account_id):
        raise NotOwner
    migrate.execute(
        conn, "UPDATE owner_news_seen SET seen_at = now() WHERE tool = %s", (tool,)
    )
