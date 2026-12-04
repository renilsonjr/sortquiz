"""What an approved supervisor reads (#569). The rules live in backend/auth."""
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from backend.auth import notices, social, test_results
from backend.routers.deps import current_account, get_db, require_recent_reauth, utc
from backend.text_input import PlainText

router = APIRouter(prefix="/api/supervisor", tags=["supervisor"])


def notice_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "title": row["title"],
        "body": row["body"],
        "pinned": row["pinned"],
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
    """The board, for an approved supervisor's Home and the owner's screen.

    Read from the table on every request, so a notice the owner just wrote
    is there the next time a supervisor opens Home, with no new deploy.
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
