"""What an approved supervisor reads (#569). The rules live in backend/auth."""
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, status
from pydantic import BaseModel, Field

from backend.auth import employee_check, new_hires, notices, social, social_chat, test_results
from backend.routers.deps import current_account, get_db, get_plain_db, require_recent_reauth, utc
from backend.text_input import PlainText

router = APIRouter(prefix="/api/supervisor", tags=["supervisor"])


def notice_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "title": row["title"],
        "body": row["body"],
        "pinned": row["pinned"],
        "audience": row["audience"],
        "created_at": utc(row["created_at"]),
        "updated_at": utc(row["updated_at"]) if row["updated_at"] else None,
    }


def notice_refusal(error: notices.NoticeError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


@router.get("/notices")
def notice_board(account: dict = Depends(current_account), conn=Depends(get_db)):
    """The board, as this account may read it.

    An approved supervisor and the owner get every notice. A player gets
    the ones written for everyone, for their Home. Read from the table on
    every request, so a notice the owner just wrote is there the next time
    Home opens, with no new deploy.
    """
    try:
        rows = notices.board(conn, account["id"])
    except notices.NoticeError as error:
        raise notice_refusal(error) from None
    return {"notices": [notice_json(row) for row in rows]}


# Results of the tests a supervisor gives (#566). The rule lives in
# backend/auth/test_results.py. Every route acts on the session's own
# account: there is no supervisor id in a path.
class ResultRequest(BaseModel):
    tested_name: PlainText
    kind: str = "practice"
    test_key: PlainText
    test_label: PlainText
    correct: int
    total: int
    total_ms: int


def result_json(row) -> dict:
    found = {
        "id": str(row["id"]),
        "tested_name": row["tested_name"],
        "kind": row["kind"],
        "test_key": row["test_key"],
        "test_label": row["test_label"],
        "correct": row["correct"],
        "total": row["total"],
        "total_ms": row["total_ms"],
        "created_at": utc(row["created_at"]),
    }
    if "supervisor" in row:
        found["supervisor"] = row["supervisor"]
        found["supervisor_tag"] = row["supervisor_tag"]
    return found


def result_refusal(error: test_results.ResultError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


@router.post("/results", status_code=status.HTTP_201_CREATED)
def record_result(
    payload: ResultRequest, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        row = test_results.record(
            conn,
            account["id"],
            tested_name=payload.tested_name,
            kind=payload.kind,
            test_key=payload.test_key,
            test_label=payload.test_label,
            correct=payload.correct,
            total=payload.total,
            total_ms=payload.total_ms,
        )
    except test_results.ResultError as error:
        raise result_refusal(error) from None
    conn.commit()
    return result_json(row)


@router.get("/results")
def my_results(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = test_results.mine(conn, account["id"])
    except test_results.ResultError as error:
        raise result_refusal(error) from None
    return {"results": [result_json(row) for row in rows], "kept_days": test_results.RETENTION_DAYS}


@router.delete("/results/{result_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_result(
    result_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        wanted = UUID(result_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None
    try:
        test_results.remove(conn, account["id"], wanted)
    except test_results.ResultError as error:
        raise result_refusal(error) from None
    conn.commit()
    return None


# Employee check: the supervisor's own list of who is here. The rule lives
# in backend/auth/employee_check.py. Every route acts on the session's own
# account, and nobody else reads the list.
class EmployeeRequest(BaseModel):
    name: PlainText


class EmployeeChange(BaseModel):
    # only the fields that are sent are changed; a time sent as null or ""
    # clears it
    name: PlainText | None = None
    present: bool | None = None
    time_in: PlainText | None = None
    time_out: PlainText | None = None
    note: PlainText | None = None
    # the date the person started, 'YYYY-MM-DD'; null or "" clears it
    since: PlainText | None = None


def employee_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "name": row["employee_name"],
        "present": row["present"],
        "time_in": row["time_in"] or "",
        "time_out": row["time_out"] or "",
        "note": row["note"],
        "since": row["seniority_date"].isoformat() if row["seniority_date"] else "",
    }


def check_refusal(error: employee_check.CheckError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


@router.get("/employees")
def my_employees(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = employee_check.mine(conn, account["id"])
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    return {
        "employees": [employee_json(row) for row in rows],
        "kept_days": employee_check.RETENTION_DAYS,
        "history_days": employee_check.HISTORY_DAYS,
        "limits": {"name": employee_check.NAME_MAX, "note": employee_check.NOTE_MAX},
    }


@router.post("/employees", status_code=status.HTTP_201_CREATED)
def add_employee(
    payload: EmployeeRequest, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        row = employee_check.add(conn, account["id"], name=payload.name)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return employee_json(row)


# declared before the {row_id} routes so "new-day" is never read as an id
@router.post("/employees/new-day")
def employees_new_day(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = employee_check.new_day(conn, account["id"])
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return {"employees": [employee_json(row) for row in rows]}


def day_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "closed_at": utc(row["closed_at"]),
        "here": row["here"],
        "total": row["total"],
        "people": row["people"],
    }


@router.get("/employees/history")
def employee_history(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = employee_check.history(conn, account["id"])
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    return {"days": [day_json(row) for row in rows], "kept_days": employee_check.HISTORY_DAYS}


@router.delete("/employees/history/{day_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_employee_day(
    day_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    wanted = _employee_id(day_id)
    try:
        employee_check.remove_day(conn, account["id"], wanted)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return None


def _employee_id(row_id: str) -> UUID:
    try:
        return UUID(row_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None


@router.put("/employees/{row_id}")
def change_employee(
    row_id: str,
    payload: EmployeeChange,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    wanted = _employee_id(row_id)
    # a name or a tick sent as null is not a change; a time or a start date
    # sent as null is: it clears it
    changes = {
        field: getattr(payload, field)
        for field in payload.model_fields_set
        if getattr(payload, field) is not None or field in ("time_in", "time_out", "since")
    }
    try:
        row = employee_check.change(conn, account["id"], wanted, changes)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return employee_json(row)


@router.delete("/employees/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_employee(
    row_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    wanted = _employee_id(row_id)
    try:
        employee_check.remove(conn, account["id"], wanted)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return None


# Sort Social (#568). The rule lives in backend/auth/social.py: who is a
# member, what a private post means, who removes what. Every route acts as
# the session's own account.
class PostRequest(BaseModel):
    body: PlainText
    visibility: str = "public"


class ReplyRequest(BaseModel):
    body: PlainText


def _social_refusal(error: social.SocialError) -> HTTPException:
    if error.forbidden:
        code = status.HTTP_403_FORBIDDEN
    elif error.missing:
        code = status.HTTP_404_NOT_FOUND
    else:
        code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


def _social_id(value: str) -> UUID:
    try:
        return UUID(value)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found") from None


def _who(row) -> dict:
    return {
        "author": row["author"],
        "author_avatar": row["author_avatar"],
        "author_is_owner": row["author_is_owner"],
        "mine": row["mine"],
        "can_remove": row["can_remove"],
    }


def _post_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "body": row["body"],
        "visibility": row["visibility"],
        "created_at": utc(row["created_at"]),
        "likes": row["likes"],
        "liked": row["liked"],
        "replies": row["replies"],
        **_who(row),
    }


def _reply_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "body": row["body"],
        "created_at": utc(row["created_at"]),
        **_who(row),
    }


def _cursor(value: str | None):
    """`<when>_<post id>` as the feed handed it out, or nothing."""
    if not value:
        return None
    when, _, post_id = value.rpartition("_")
    try:
        return datetime.fromisoformat(when), UUID(post_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="That is not a place in the feed."
        ) from None


@router.get("/social/posts")
def social_feed(
    before: str | None = None, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        page = social.feed(conn, account["id"], before=_cursor(before))
    except social.SocialError as error:
        raise _social_refusal(error) from None
    following = page["next"]
    return {
        "posts": [_post_json(row) for row in page["posts"]],
        "next": f"{following[0].isoformat()}_{following[1]}" if following else None,
        "limits": {"post": social.POST_MAX, "reply": social.REPLY_MAX},
    }


@router.post("/social/posts", status_code=status.HTTP_201_CREATED)
def social_post(
    payload: PostRequest, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        row = social.post(conn, account["id"], body=payload.body, visibility=payload.visibility)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return _post_json(row)


@router.delete("/social/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def social_remove_post(
    request: Request,
    post_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    wanted = _social_id(post_id)
    # removing somebody else's post is the owner's power, and every owner
    # power asks for the Quiz Code again; removing your own does not
    if account["is_owner"] and social.is_someone_elses(conn, account["id"], wanted):
        require_recent_reauth(request, conn)
    try:
        social.remove_post(conn, account["id"], wanted)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return None


@router.get("/social/posts/{post_id}/replies")
def social_replies(
    post_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        rows = social.replies(conn, account["id"], _social_id(post_id))
    except social.SocialError as error:
        raise _social_refusal(error) from None
    return {"replies": [_reply_json(row) for row in rows]}


@router.post("/social/posts/{post_id}/replies", status_code=status.HTTP_201_CREATED)
def social_reply(
    post_id: str,
    payload: ReplyRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    try:
        row = social.reply(conn, account["id"], _social_id(post_id), body=payload.body)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return _reply_json(row)


@router.delete("/social/replies/{reply_id}", status_code=status.HTTP_204_NO_CONTENT)
def social_remove_reply(
    request: Request,
    reply_id: str,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    wanted = _social_id(reply_id)
    if account["is_owner"] and social.reply_is_someone_elses(conn, account["id"], wanted):
        require_recent_reauth(request, conn)
    try:
        social.remove_reply(conn, account["id"], wanted)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return None


@router.put("/social/posts/{post_id}/like")
def social_like(post_id: str, account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        found = social.like(conn, account["id"], _social_id(post_id), on=True)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return found


@router.delete("/social/posts/{post_id}/like")
def social_unlike(post_id: str, account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        found = social.like(conn, account["id"], _social_id(post_id), on=False)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return found


# The chat inside Sort Social (#667). The rule lives in
# backend/auth/social_chat.py. A phone with the chat open asks every few
# seconds, so these routes take the plain connection: they must not run the
# season's due work each time.
class MessageRequest(BaseModel):
    body: PlainText
    key: UUID


class ReadRequest(BaseModel):
    up_to: int = Field(ge=0, le=2**63 - 1)


def _message_json(row) -> dict:
    return {
        "id": row["id"],
        "body": row["body"],
        "created_at": utc(row["created_at"]),
        # lets the phone that sent it recognise its own message
        "key": str(row["client_key"]) if row["mine"] else None,
        **_who(row),
    }


@router.get("/social/messages")
def chat_messages(
    before: int | None = Query(default=None, ge=1, le=2**63 - 1),
    account: dict = Depends(current_account),
    conn=Depends(get_plain_db),
):
    try:
        page = social_chat.page(conn, account["id"], before=before)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    return {
        "messages": [_message_json(row) for row in page["messages"]],
        "more": page["more"],
        "read": social_chat.last_read(conn, account["id"]),
    }


@router.post("/social/messages", status_code=status.HTTP_201_CREATED)
def chat_send(
    payload: MessageRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    try:
        row = social_chat.send(conn, account["id"], body=payload.body, client_key=payload.key)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return _message_json(row)


@router.get("/social/messages/unread")
def chat_unread(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    try:
        return {"chat": social_chat.unread(conn, account["id"])}
    except social.SocialError as error:
        raise _social_refusal(error) from None


@router.post("/social/messages/read", status_code=status.HTTP_204_NO_CONTENT)
def chat_read(
    payload: ReadRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    try:
        social_chat.mark_read(conn, account["id"], payload.up_to)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return None


@router.delete("/social/messages/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
def chat_remove(
    request: Request,
    message_id: int = Path(ge=1, le=2**63 - 1),
    account: dict = Depends(current_account),
    conn=Depends(get_plain_db),
):
    if account["is_owner"] and social_chat.is_someone_elses(conn, message_id, account["id"]):
        require_recent_reauth(request, conn)
    try:
        social_chat.remove(conn, account["id"], message_id)
    except social.SocialError as error:
        raise _social_refusal(error) from None
    conn.commit()
    return None


# New hires: the supervisor's own list of people in their training pack.
# The rule lives in backend/auth/new_hires.py. Every route acts on the
# session's own account, and nobody else reads the list.
class HireChange(BaseModel):
    # only the fields that are sent are changed; a start date sent as null
    # or "" clears it
    name: PlainText | None = None
    since: PlainText | None = None
    # the day of the training pack the person has reached
    day: int | None = None


def hire_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "name": row["hire_name"],
        "since": row["start_date"].isoformat() if row["start_date"] else "",
        "day": row["training_day"],
    }


@router.get("/new-hires")
def my_new_hires(account: dict = Depends(current_account), conn=Depends(get_db)):
    try:
        rows = new_hires.mine(conn, account["id"])
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    return {
        "hires": [hire_json(row) for row in rows],
        "kept_days": new_hires.RETENTION_DAYS,
        "training_days": new_hires.TRAINING_DAYS,
        "limits": {"name": new_hires.NAME_MAX},
    }


@router.post("/new-hires", status_code=status.HTTP_201_CREATED)
def add_new_hire(
    payload: EmployeeRequest, account: dict = Depends(current_account), conn=Depends(get_db)
):
    try:
        row = new_hires.add(conn, account["id"], name=payload.name)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return hire_json(row)


@router.put("/new-hires/{row_id}")
def change_new_hire(
    row_id: str,
    payload: HireChange,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    wanted = _employee_id(row_id)
    # a name or a day sent as null is not a change; a start date sent as
    # null is: it clears it
    changes = {
        field: getattr(payload, field)
        for field in payload.model_fields_set
        if getattr(payload, field) is not None or field == "since"
    }
    try:
        row = new_hires.change(conn, account["id"], wanted, changes)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return hire_json(row)


@router.delete("/new-hires/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_new_hire(
    row_id: str, account: dict = Depends(current_account), conn=Depends(get_db)
):
    wanted = _employee_id(row_id)
    try:
        new_hires.remove(conn, account["id"], wanted)
    except employee_check.CheckError as error:
        raise check_refusal(error) from None
    conn.commit()
    return None
