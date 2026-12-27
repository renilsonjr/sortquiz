"""The owner's Ranked screens over HTTP: prize approvals, accounts, Quiz Code
recoveries, recovery messages, tie-break selections, flags and confirmed
server outages.

Same /api/ranked prefix as ranked.py. Every route here checks the owner
itself, and the rule it carries re-checks inside its own transaction.
"""
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from backend.auth import eligibility, notice_emails, notices, recovery, recovery_messages, supervisors, test_results
from backend.auth import deletion as account_deletion
from backend.auth.deletion_list import DeletionListUnavailable
from backend.auth.username_filter import is_blocked
from backend.routers import deps
from backend.routers.deps import (
    current_account, get_db, get_plain_db, require_owner, require_recent_reauth, reviewed_bank,
    unprocessable, utc,
)
from backend.db import migrate
from backend.ranked import outages as ranked_outages
from backend.ranked import seasons
from backend.ranked import tiebreaks as ranked_tiebreaks
from backend.ranked import flags as ranked_flags
from backend.ranked import group_report as ranked_group_report
from backend.routers.notice_emails import Kind, settings_or_refuse
from backend.routers.supervisor import notice_json, notice_refusal, result_json, result_refusal
from backend.text_input import PlainText

router = APIRouter(prefix="/api/ranked", tags=["ranked"])


# Prize eligibility, the owner's own screen (#11). The rule lives in
# backend/auth/eligibility.py; these three only carry it over HTTP. There
# is no player list, no points endpoint and no history here, because the
# owner was never granted those: what is missing is missing on purpose.
class ApproveRequest(BaseModel):
    tag: str
    roster_reference: PlainText


def _approval_json(approval) -> dict:
    return {
        "account_id": str(approval.account_id),
        "username": approval.username,
        "tag": approval.tag,
        "roster_reference": approval.roster_reference,
        "established_at": utc(approval.established_at),
    }


@router.get("/owner/approvals")
def list_approvals(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        approvals = eligibility.approvals(conn, account["id"])
    except eligibility.EligibilityError as error:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=error.reason
        ) from None
    return {
        "approvals_open": seasons.approvals_open(conn, deps.CLOCK.now()),
        "approvals": [_approval_json(approval) for approval in approvals],
    }


@router.post("/owner/approvals", status_code=status.HTTP_201_CREATED)
def approve_sorter(
    request: Request,
    payload: ApproveRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        target_id = eligibility.account_id_for_tag(conn, payload.tag)
        approval = eligibility.approve(
            conn,
            account["id"],
            target_id,
            payload.roster_reference,
            clock=deps.CLOCK,
        )
    except eligibility.EligibilityError as error:
        # 403 only when the caller is not the owner; everything else is a
        # refusal of this particular approval, not of the person asking.
        code = (
            status.HTTP_403_FORBIDDEN
            if error.reason.startswith("Only the owner")
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(status_code=code, detail=error.reason) from None
    conn.commit()
    return _approval_json(approval)


@router.delete("/owner/approvals/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_approval(
    request: Request,
    account_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        eligibility.withdraw(conn, account["id"], UUID(account_id))
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        ) from None
    except eligibility.EligibilityError as error:
        code = (
            status.HTTP_403_FORBIDDEN
            if error.reason.startswith("Only the owner")
            else status.HTTP_404_NOT_FOUND
        )
        raise HTTPException(status_code=code, detail=error.reason) from None
    conn.commit()
    return None


# Supervisors (#564): who asked at sign-up, who is one now. The rule lives
# in backend/auth/supervisors.py. Name and tag only, as everywhere on the
# owner's screens.
def _supervisor_row(row) -> dict:
    return {
        "account_id": str(row["account_id"]),
        "username": row["username"],
        "tag": row["tag"],
        "created_at": utc(row["created_at"]),
    }


def _supervisor_refusal(error: supervisors.SupervisorError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


def _account_uuid(account_id: str) -> UUID:
    try:
        return UUID(account_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        ) from None


@router.get("/owner/supervisors")
def list_supervisors(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        found = supervisors.listing(conn, account["id"])
    except supervisors.SupervisorError as error:
        raise _supervisor_refusal(error) from None
    return {
        "requests": [_supervisor_row(row) for row in found["requests"]],
        "supervisors": [_supervisor_row(row) for row in found["supervisors"]],
    }


@router.post("/owner/supervisors/{account_id}/approve")
def approve_supervisor(
    request: Request,
    account_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        approved = supervisors.approve(conn, account["id"], _account_uuid(account_id))
    except supervisors.SupervisorError as error:
        raise _supervisor_refusal(error) from None
    conn.commit()
    return {
        "account_id": str(approved["account_id"]),
        "username": approved["username"],
        "tag": approved["tag"],
    }


@router.post(
    "/owner/supervisors/{account_id}/decline", status_code=status.HTTP_204_NO_CONTENT
)
def decline_supervisor(
    request: Request,
    account_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        supervisors.clear(
            conn, account["id"], _account_uuid(account_id), expected=supervisors.REQUESTED
        )
    except supervisors.SupervisorError as error:
        raise _supervisor_refusal(error) from None
    conn.commit()
    return None


@router.delete("/owner/supervisors/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_supervisor(
    request: Request,
    account_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        supervisors.clear(
            conn, account["id"], _account_uuid(account_id), expected=supervisors.APPROVED
        )
    except supervisors.SupervisorError as error:
        raise _supervisor_refusal(error) from None
    conn.commit()
    return None


# The supervisors' notice board (#565). The owner writes, edits, pins and
# removes; the read is GET /api/supervisor/notices, shared with supervisors.
# The rule lives in backend/auth/notices.py.
class NoticeRequest(BaseModel):
    title: PlainText
    body: PlainText = ""
    pinned: bool = False
    # 'supervisors' when a client does not say: an older page, still open
    # in a tab, must not publish to players by leaving the field out.
    audience: str = "supervisors"


class NewNoticeRequest(NoticeRequest):
    # both, to send it by email too: the kind, and the ticket the preview gave
    email_kind: Kind | None = None
    email_ticket: UUID | None = None


def _notice_uuid(notice_id: str) -> UUID:
    try:
        return UUID(notice_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        ) from None


@router.post("/owner/notices", status_code=status.HTTP_201_CREATED)
def write_notice(
    request: Request,
    payload: NewNoticeRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    if (payload.email_kind is None) != (payload.email_ticket is None):
        raise unprocessable("Look at the email before sending it.")
    emails = settings_or_refuse() if payload.email_kind else None
    if emails and notice_emails.already_posted(conn, payload.email_ticket):
        # pressed twice, or the first answer never arrived
        return {"already_posted": True}
    try:
        row = notices.write(
            conn,
            account["id"],
            title=payload.title,
            body=payload.body,
            pinned=payload.pinned,
            audience=payload.audience,
        )
    except notices.NoticeError as error:
        raise notice_refusal(error) from None
    if emails:
        notice_emails.queue(conn, payload.email_ticket, row, kind=payload.email_kind,
                            tags=emails.tags, now=deps.CLOCK.now())
    conn.commit()
    return notice_json(row)


@router.put("/owner/notices/{notice_id}")
def edit_notice(
    request: Request,
    notice_id: str,
    payload: NoticeRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        row = notices.edit(
            conn,
            account["id"],
            _notice_uuid(notice_id),
            title=payload.title,
            body=payload.body,
            pinned=payload.pinned,
            audience=payload.audience,
        )
    except notices.NoticeError as error:
        raise notice_refusal(error) from None
    conn.commit()
    return notice_json(row)


@router.delete("/owner/notices/{notice_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_notice(
    request: Request,
    notice_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        # what has not left by email does not leave after this
        notice_emails.cancel(conn, _notice_uuid(notice_id))
        notices.remove(conn, account["id"], _notice_uuid(notice_id))
    except notices.NoticeError as error:
        raise notice_refusal(error) from None
    conn.commit()
    return None


# Every supervisor's test results (#566), for the owner to read. Nothing
# to write here: a result is recorded by the supervisor who gave the test.
@router.get("/owner/test-results")
def all_test_results(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = test_results.everyone(conn, account["id"])
    except test_results.ResultError as error:
        raise result_refusal(error) from None
    return {"results": [result_json(row) for row in rows], "kept_days": test_results.RETENTION_DAYS}


# How the whole group is doing in Quiz Cup (#610), for the owner to show
# management. Sums only: no name, tag or account id is in it, so it gives
# the owner nothing of any one player's record. Read-only.
@router.get("/owner/group-report")
def group_report(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    require_owner(account)
    report = ranked_group_report.report(conn, reviewed_bank(), now=deps.CLOCK.now())
    return {**report, "generated_at": utc(report["generated_at"])}


# Deleting an account that should not exist (#271): tests, duplicates,
# people who left. The rule lives in backend/auth/deletion.py. The list is
# the one place the owner sees accounts at all, and it carries nothing of a
# player's record.
class OwnerDeleteRequest(BaseModel):
    confirm_tag: str = ""


@router.get("/owner/accounts")
def list_accounts(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = account_deletion.accounts_for_owner(conn, account["id"])
    except account_deletion.NotOwnerError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden") from None
    return {
        "accounts": [
            {
                "account_id": str(row["account_id"]),
                "username": row["username"],
                "tag": row["tag"],
                "created_at": utc(row["created_at"]),
                "is_owner": row["is_owner"],
                "approved": row["approved"],
                "has_played": row["has_played"],
                # issue #515: an account made before the filter whose name
                # it would now refuse; the owner decides what to do
                "name_not_allowed": is_blocked(row["username"]),
            }
            for row in rows
        ]
    }


@router.post("/owner/accounts/{account_id}/delete", status_code=status.HTTP_202_ACCEPTED)
def delete_account_as_owner(
    request: Request,
    account_id: str,
    payload: OwnerDeleteRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    """Delete another account. Irreversible, so: owner only, the login ID
    entered again recently, and that account's tag typed to confirm."""
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        target = UUID(account_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    try:
        deleted = account_deletion.delete_by_owner(
            conn, account["id"], target, payload.confirm_tag, clock=deps.CLOCK
        )
    except account_deletion.NotOwnerError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden") from None
    except account_deletion.NoSuchAccountError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    except account_deletion.OwnerAccountError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The owner account cannot be deleted",
        ) from None
    except account_deletion.WrongTagError:
        raise unprocessable("That tag does not match this account. Nothing was changed.") from None
    except DeletionListUnavailable:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Deletion is temporarily unavailable. Nothing was changed; try again shortly.",
        ) from None
    return {"status": "accepted", "username": deleted["username"], "tag": deleted["tag"]}


# Access recovery (#11, box 2). The rule lives in backend/auth/recovery.py:
# these only carry it over HTTP. Opening a recovery grants nothing, and
# handing one over is refused unless a roster link older than the request
# exists, so the two steps are separate calls rather than one.
class RecoveryOpenRequest(BaseModel):
    tag: str


@router.get("/owner/recoveries")
def list_recoveries(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = recovery.recent_requests(conn, account["id"])
    except recovery.RecoveryError as error:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=error.reason
        ) from None
    return {
        "recoveries": [
            {
                "id": str(row["id"]),
                "username": row["username"],
                "tag": row["tag"],
                "opened_at": utc(row["opened_at"]),
                "completed_at": None if row["completed_at"] is None
                else utc(row["completed_at"]),
            }
            for row in rows
        ]
    }


@router.post("/owner/recoveries", status_code=status.HTTP_201_CREATED)
def open_recovery(
    payload: RecoveryOpenRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    try:
        request = recovery.open_request(conn, account["id"], payload.tag, clock=deps.CLOCK)
    except recovery.RecoveryError as error:
        code = (
            status.HTTP_403_FORBIDDEN
            if error.reason.startswith("Only the owner")
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(status_code=code, detail=error.reason) from None
    conn.commit()
    return {
        "id": str(request.id),
        "username": request.username,
        "tag": request.tag,
        "opened_at": utc(request.opened_at),
    }


@router.post("/owner/recoveries/{request_id}/handover")
def hand_over_recovery(
    request: Request,
    request_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    """Issue the new login ID. The response carries it once; the server
    keeps only its hash, so nothing can read it back afterwards."""
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        handover = recovery.hand_over(
            conn, account["id"], UUID(request_id), clock=deps.CLOCK
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        ) from None
    except recovery.RecoveryError as error:
        code = (
            status.HTTP_403_FORBIDDEN
            if error.reason.startswith("Only the owner")
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(status_code=code, detail=error.reason) from None
    conn.commit()
    return {
        "login_id": handover.login_id,
        "username": handover.username,
        "tag": handover.tag,
    }


# Recovery messages (#251): what a locked-out player typed on the sign-in
# screen. The rule lives in backend/auth/recovery_messages.py. No recent
# reauthentication here, unlike the recovery itself: reading a message and
# marking it resolved reveal no secret and grant nobody access.
@router.get("/owner/recovery-messages")
def list_recovery_messages(
    account: dict = Depends(current_account), conn=Depends(get_db)
):
    require_owner(account)
    try:
        rows = recovery_messages.list_messages(conn, account["id"])
    except recovery_messages.NotOwner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden"
        ) from None
    return {
        "open": sum(1 for row in rows if row["resolved_at"] is None),
        "messages": [
            {
                "id": str(row["id"]),
                "body": row["body"],
                "created_at": utc(row["created_at"]),
                "resolved_at": None if row["resolved_at"] is None
                else utc(row["resolved_at"]),
            }
            for row in rows
        ],
    }


@router.post(
    "/owner/recovery-messages/{message_id}/resolve",
    status_code=status.HTTP_204_NO_CONTENT,
)
def resolve_recovery_message(
    message_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    try:
        found = recovery_messages.resolve(
            conn, account["id"], UUID(message_id), clock=deps.CLOCK
        )
    except ValueError:
        found = False
    except recovery_messages.NotOwner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden"
        ) from None
    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    conn.commit()
    return None


# Prize selection (#24, slice 6). Where every "wait for the owner" lands.
# Recording a choice is a prize action, so it needs the login ID
# re-entered on this device within five minutes, like approvals.
class SelectionRequest(BaseModel):
    account_ids: list[str]


@router.get("/owner/selections")
def list_selections(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        cases = ranked_tiebreaks.selection_cases(conn, account["id"])
    except ranked_tiebreaks.SelectionError as error:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=error.reason) from None
    return {
        "cases": [
            {
                "group_id": str(case["group_id"]),
                "tied_points": case["tied_points"],
                "hats": case["hats"],
                "players": [
                    {
                        "account_id": str(p["id"]),
                        "username": p["username"],
                        "tag": p["tag"],
                        "history": [
                            {"round": h["round_number"], "outcome": h["outcome"], "score": h["score"]}
                            for h in p["history"]
                        ],
                    }
                    for p in case["players"]
                ],
            }
            for case in cases
        ]
    }


@router.post("/owner/selections/{group_id}")
def record_selection(
    request: Request,
    group_id: str,
    payload: SelectionRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        chosen = [UUID(a) for a in payload.account_ids]
        UUID(group_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    try:
        ranked_tiebreaks.record_selection(conn, account["id"], group_id, chosen, clock=deps.CLOCK)
    except ranked_tiebreaks.SelectionError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=error.reason
        ) from None
    return {"group_id": group_id, "recorded": True}


class CloseFlagRequest(BaseModel):
    outcome: Literal["network_instability", "insufficient_evidence"]


@router.get("/flags")
def list_flags(account: dict = Depends(current_account), conn=Depends(get_db)):
    """Open connection review flags, for the owner only. A flag is an
    instability signal, not proof of cheating; no player sees flags,
    including their own."""
    require_owner(account)
    return [
        {
            "attempt_id": str(flag["attempt_id"]),
            "username": flag["username"],
            "tag": flag["tag"],
            "first_loss_at": utc(flag["first_loss_at"]),
            "last_loss_at": utc(flag["last_loss_at"]),
            "flagged_at": utc(flag["flagged_at"]),
            "events": [
                {"kind": event["kind"], "occurred_at": utc(event["occurred_at"])}
                for event in flag["events"]
            ],
        }
        for flag in ranked_flags.open_flags(conn)
    ]


@router.post("/flags/{attempt_id}/close")
def close_flag(
    attempt_id: str,
    payload: CloseFlagRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    """Close a reviewed flag. Changes nothing about the player's points or
    access."""
    require_owner(account)
    try:
        UUID(attempt_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    try:
        outcome = ranked_flags.close_flag(conn, attempt_id, payload.outcome, clock=deps.CLOCK)
    except ranked_flags.FlagNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    return {"attempt_id": attempt_id, "outcome": outcome}


# Confirmed server outages (Decision 5). The rule, the owner check and the
# window limits live in backend/ranked/outages.py; this carries them over
# HTTP. Recording one voids Ranked attempts for every player in the window
# and restarts interrupted tie-break rounds, and none of it can be undone,
# so: owner only, and the Quiz Code re-entered within five minutes.
class OutageRequest(BaseModel):
    # optional so the owner check runs before any complaint about the body
    starts_at: datetime | None = None
    ends_at: datetime | None = None


# How many recorded outages the screen lists, newest first.
OUTAGES_SHOWN = 20


@router.get("/owner/outages")
def list_outages(account: dict = Depends(current_account), conn=Depends(get_db)):
    require_owner(account)
    rows = migrate.fetch_all(
        conn,
        "SELECT starts_at, ends_at, recorded_at FROM confirmed_outages"
        " ORDER BY starts_at DESC LIMIT %s",
        (OUTAGES_SHOWN,),
    )
    conn.commit()
    return {
        "max_window_minutes": int(ranked_outages.MAX_WINDOW.total_seconds() // 60),
        "max_lookback_days": ranked_outages.MAX_LOOKBACK.days,
        "outages": [
            {
                "starts_at": utc(row["starts_at"]),
                "ends_at": utc(row["ends_at"]),
                "recorded_at": utc(row["recorded_at"]),
            }
            for row in rows
        ],
    }


@router.post("/owner/outages", status_code=status.HTTP_201_CREATED)
def record_outage(
    request: Request,
    payload: OutageRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    require_owner(account)
    require_recent_reauth(request, conn)
    if payload.starts_at is None or payload.ends_at is None:
        raise unprocessable("Enter when the outage started and when it ended.")
    if payload.starts_at.tzinfo is None or payload.ends_at.tzinfo is None:
        raise unprocessable("The start and end need a time zone.")
    try:
        result = ranked_outages.record_outage(
            conn,
            acting_account_id=account["id"],
            starts_at=payload.starts_at,
            ends_at=payload.ends_at,
            clock=deps.CLOCK,
        )
    except ranked_outages.NotOwnerError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden") from None
    except ranked_outages.InvalidOutageError as error:
        raise unprocessable(error.reason) from None
    return {
        "starts_at": utc(payload.starts_at),
        "ends_at": utc(payload.ends_at),
        "attempts_voided": result.attempts_voided,
        "rounds_restarted": result.rounds_restarted,
        "flags_removed": result.flags_removed,
    }
