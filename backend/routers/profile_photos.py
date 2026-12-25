"""Profile photos over HTTP. The rules live in backend/auth/profile_photos.py."""
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from backend.auth import profile_photos
from backend.routers import deps
from backend.routers.deps import (
    current_account, get_db, get_plain_db, require_owner, require_recent_reauth, utc,
)

router = APIRouter(prefix="/api", tags=["profile photos"])


class PhotoRequest(BaseModel):
    # base64, inside the 64 KB every request body is held to
    image: str = Field(max_length=60_000)


def _refusal(error: profile_photos.PhotoError) -> HTTPException:
    code = status.HTTP_404_NOT_FOUND if error.missing else status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=code, detail=error.reason)


@router.get("/profile-photo")
def my_photo(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    return profile_photos.mine(conn, account["id"], now=deps.CLOCK.now())


@router.post("/profile-photo", status_code=status.HTTP_201_CREATED)
def send_photo(
    payload: PhotoRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    now = deps.CLOCK.now()
    try:
        profile_photos.send(conn, account["id"], payload.image, now=now)
    except profile_photos.PhotoError as error:
        raise _refusal(error) from None
    conn.commit()
    return profile_photos.mine(conn, account["id"], now=now)


@router.post("/profile-photo/withdraw")
def withdraw_photo(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    now = deps.CLOCK.now()
    profile_photos.withdraw(conn, account["id"], now=now)
    conn.commit()
    return profile_photos.mine(conn, account["id"], now=now)


@router.delete("/profile-photo")
def delete_photo(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    now = deps.CLOCK.now()
    profile_photos.delete_mine(conn, account["id"], now=now)
    conn.commit()
    return profile_photos.mine(conn, account["id"], now=now)


@router.get("/profile-photos/{photo_id}")
def photo_picture(
    photo_id: str, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    image = profile_photos.picture(
        conn, photo_id, viewer_id=account["id"], viewer_is_owner=account["is_owner"]
    )
    if image is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return Response(image, media_type="image/jpeg")


@router.get("/ranked/owner/profile-photos")
def photos_for_owner(account: dict = Depends(current_account), conn=Depends(get_db)):
    require_owner(account)
    return {
        "photos": [
            {**row, "created_at": utc(row["created_at"])} for row in profile_photos.for_owner(conn)
        ]
    }


def _decide(request, photo_id, account, conn, action) -> Response:
    require_owner(account)
    require_recent_reauth(request, conn)
    try:
        profile_photos.decide(conn, photo_id, action, now=deps.CLOCK.now())
    except profile_photos.PhotoError as error:
        raise _refusal(error) from None
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/ranked/owner/profile-photos/{photo_id}/approve", status_code=204)
def approve_photo(
    request: Request, photo_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    return _decide(request, photo_id, account, conn, "approve")


@router.post("/ranked/owner/profile-photos/{photo_id}/decline", status_code=204)
def decline_photo(
    request: Request, photo_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    return _decide(request, photo_id, account, conn, "decline")


@router.post("/ranked/owner/profile-photos/{photo_id}/remove", status_code=204)
def remove_photo(
    request: Request, photo_id: str,
    account: dict = Depends(current_account), conn=Depends(get_db),
):
    return _decide(request, photo_id, account, conn, "remove")
