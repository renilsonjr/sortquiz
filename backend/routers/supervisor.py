"""What an approved supervisor reads (#569). The rules live in backend/auth."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.auth import notices, test_results
from backend.routers.deps import current_account, get_db, utc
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
