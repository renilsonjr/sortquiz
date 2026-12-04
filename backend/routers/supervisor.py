"""What an approved supervisor reads (#569). The rules live in backend/auth."""
from fastapi import APIRouter, Depends, HTTPException, status

from backend.auth import notices
from backend.routers.deps import current_account, get_db, utc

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
