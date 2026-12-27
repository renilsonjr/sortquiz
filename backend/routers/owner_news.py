"""The owner's red numbers over HTTP. The rules live in
backend/auth/owner_news.py."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status

from backend.auth import owner_news, social_chat
from backend.ranked import chart_changes
from backend.routers import deps
from backend.routers.deps import current_account, get_plain_db, require_owner

router = APIRouter(prefix="/api/ranked/owner/news", tags=["owner news"])


def _forbidden() -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")


@router.get("")
def read_news(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    try:
        counts = owner_news.counts(
            conn, account["id"], chart_changes.today(conn, deps.CLOCK.now())
        )
        # added here and not in owner_news: those counts are also what the
        # owner is emailed about, and a chat is not worth an email a message
        return {**counts, "chat": social_chat.unread(conn, account["id"])}
    except owner_news.NotOwner:
        raise _forbidden() from None


@router.post("/{tool}/seen", status_code=status.HTTP_204_NO_CONTENT)
def news_seen(
    tool: Literal["accounts", "social", "feedback"],
    account: dict = Depends(current_account),
    conn=Depends(get_plain_db),
):
    require_owner(account)
    try:
        owner_news.mark_seen(conn, account["id"], tool)
    except owner_news.NotOwner:
        raise _forbidden() from None
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
