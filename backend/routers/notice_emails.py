"""The owner sends a notice by email too: what the screens ask before and
after. Posting itself is POST /api/ranked/owner/notices. The rules live in
backend/auth/notice_emails.py; the words in backend/notice_sender.py."""
import logging
import secrets
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from backend import email_notices, notice_sender, owner_email
from backend.auth import notice_emails, notices
from backend.routers import deps
from backend.routers.deps import (
    current_account, get_plain_db, require_owner, require_recent_reauth, unprocessable,
)
from backend.routers.supervisor import notice_refusal
from backend.text_input import PlainText

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/ranked/owner/notice-emails", tags=["email notices"])

EMAILS_OFF = "Sending by email is off."
NO_ADDRESS = "The server does not have your email address."
TOO_MANY = "That is enough tests for one day."
NOT_SENT = "The email could not be sent. Try again in a few minutes."
Kind = Literal["work_schedule", "sort_changes", "training", "news"]


class Draft(BaseModel):
    title: PlainText
    body: PlainText = ""
    audience: str
    kind: Kind


def settings_or_refuse() -> email_notices.Settings:
    found = email_notices.settings_from_environment()
    if found is None:
        raise unprocessable(EMAILS_OFF)
    return found


def _checked(draft: Draft) -> tuple[str, str, str]:
    try:
        return notices.checked(draft.title, draft.body, draft.audience)
    except notices.NoticeError as error:
        raise notice_refusal(error) from None


@router.get("")
def overview(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    return {
        "available": email_notices.settings_from_environment() is not None,
        "counts": notice_emails.counts(conn),
    }


@router.post("/preview")
def preview(draft: Draft, account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    settings = settings_or_refuse()
    title, body, audience = _checked(draft)
    return {
        **notice_emails.forecast(
            conn, kind=draft.kind, audience=audience, tags=settings.tags,
            limit=settings.daily_limit, now=deps.CLOCK.now(),
        ),
        "limit": settings.daily_limit,
        "email": notice_sender.parts(draft.kind, title, body),
        # posting with it twice posts and sends once
        "ticket": str(uuid4()),
    }


@router.post("/test", status_code=status.HTTP_204_NO_CONTENT)
def send_test(request: Request, draft: Draft, account: dict = Depends(current_account)):
    require_owner(account)
    settings = settings_or_refuse()
    title, body, _audience = _checked(draft)
    with deps.db_connection() as conn:
        require_recent_reauth(request, conn)
    owner = owner_email.settings_from_environment()
    if owner is None:
        raise unprocessable(NO_ADDRESS)
    limiter = request.app.state.email_test_limiter
    if not limiter.reserve("owner"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=TOO_MANY)
    # a link that belongs to nobody: pressing it in a test turns nothing off
    reason = notice_sender.send(settings, owner.address, f"[Test] {title}", kind=draft.kind,
                                title=title, body=body, token=secrets.token_urlsafe(32))
    if reason:
        limiter.release("owner")
        logger.warning("test email not sent: %s", reason)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_SENT)


@router.post("/{notice_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel(request: Request, notice_id: UUID, account: dict = Depends(current_account),
           conn=Depends(get_plain_db)):
    require_owner(account)
    require_recent_reauth(request, conn)
    notice_emails.cancel(conn, notice_id)
    conn.commit()
