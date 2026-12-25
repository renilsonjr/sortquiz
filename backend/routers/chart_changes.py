"""Temporary chart changes over HTTP. The rules live in
backend/ranked/chart_changes.py."""
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from backend.ranked import chart_changes
from backend.routers import deps
from backend.routers.deps import (
    current_account, get_db, get_plain_db, require_owner, require_recent_reauth, reviewed_bank,
    utc,
)
from backend.text_input import PlainText

router = APIRouter(prefix="/api", tags=["chart changes"])


class ChangeRequest(BaseModel):
    services: list[str] = Field(max_length=4)
    state: PlainText
    code: PlainText
    belt: str
    first_day: date
    last_day: date
    reason: PlainText


def _refusal(error: chart_changes.ChangeError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


def _change_id(value: str) -> UUID:
    try:
        return UUID(value)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        ) from None


def _json(row, day, account_id) -> dict:
    return {
        "id": str(row["id"]),
        "status": chart_changes.shown_status(row, day),
        "services": row["services"],
        "state": row["state_label"],
        "code": row["code_label"],
        "belt": row["belt"],
        "first_day": row["first_day"].isoformat(),
        "last_day": row["last_day"].isoformat(),
        "reason": row["reason"],
        # null once that account is deleted
        "requested_by": row["requester"],
        "mine": row["requested_by"] == account_id,
        "created_at": utc(row["created_at"]),
    }


@router.get("/chart-changes")
def current_changes(conn=Depends(get_plain_db)):
    """The changes on today. Open to a guest, like the chart itself, and it
    says nothing about who asked or why."""
    return {
        "changes": [
            {
                "services": row["services"],
                "state": row["state_label"],
                "code": row["code_label"],
                "belt": row["belt"],
                "last_day": row["last_day"].isoformat(),
                "until": utc(row["until"]),
            }
            for row in chart_changes.current(conn, deps.CLOCK.now())
        ]
    }


@router.get("/supervisor/chart-changes")
def list_changes(account: dict = Depends(current_account), conn=Depends(get_db)):
    day = chart_changes.today(conn, deps.CLOCK.now())
    try:
        rows = chart_changes.listing(conn, account["id"], day)
    except chart_changes.ChangeError as error:
        raise _refusal(error) from None
    return {
        "changes": [_json(row, day, account["id"]) for row in rows],
        "today": day.isoformat(),
    }


def _answer(conn, account, act) -> dict:
    now = deps.CLOCK.now()
    try:
        row = act(now)
    except chart_changes.ChangeError as error:
        raise _refusal(error) from None
    conn.commit()
    return _json(row, chart_changes.today(conn, now), account["id"])


@router.post("/supervisor/chart-changes", status_code=status.HTTP_201_CREATED)
def ask_for_change(
    payload: ChangeRequest, account: dict = Depends(current_account), conn=Depends(get_db)
):
    return _answer(conn, account, lambda now: chart_changes.ask(
        conn, account["id"], reviewed_bank(), now=now, **payload.model_dump()
    ))


@router.post("/supervisor/chart-changes/{change_id}/cancel")
def cancel_change(
    change_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    wanted = _change_id(change_id)
    return _answer(conn, account, lambda now: chart_changes.cancel(conn, account["id"], wanted))


@router.post("/ranked/owner/chart-changes", status_code=status.HTTP_201_CREATED)
def publish_change(
    request: Request,
    payload: ChangeRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    return _answer(conn, account, lambda now: chart_changes.publish(
        conn, account["id"], reviewed_bank(), now=now, **payload.model_dump()
    ))


def _decide(request, change_id, account, conn, approve: bool) -> dict:
    require_owner(account)
    require_recent_reauth(request, conn)
    wanted = _change_id(change_id)
    return _answer(conn, account, lambda now: chart_changes.decide(
        conn, account["id"], wanted, reviewed_bank(), approve=approve, now=now
    ))


@router.post("/ranked/owner/chart-changes/{change_id}/approve")
def approve_change(
    request: Request, change_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    return _decide(request, change_id, account, conn, True)


@router.post("/ranked/owner/chart-changes/{change_id}/decline")
def decline_change(
    request: Request, change_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    return _decide(request, change_id, account, conn, False)


@router.post("/ranked/owner/chart-changes/{change_id}/end")
def end_change(
    request: Request, change_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    wanted = _change_id(change_id)
    return _answer(
        conn, account, lambda now: chart_changes.end(conn, account["id"], wanted, now=now)
    )
