"""The two Home questions and the owner's summary. Rules: backend/feedback."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.feedback import answers
from backend.ranked.clock import system_clock
from backend.routers.deps import current_account, get_db, require_owner, utc
from backend.text_input import PlainText

router = APIRouter(prefix="/api/feedback", tags=["feedback"])

_CLOCK = system_clock()


class RecommendRequest(BaseModel):
    # None is "no thanks"
    score: Optional[int] = Field(default=None, ge=0, le=10)
    comment: PlainText = Field(default="", max_length=2000)


class ReadyRequest(BaseModel):
    stage: str = Field(max_length=8)
    # None is a skip
    score: Optional[int] = Field(default=None, ge=1, le=5)


def _refused(error: answers.AnswerRefused) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error))


@router.get("/prompt")
def prompt(account: dict = Depends(current_account), conn=Depends(get_db)):
    """The one question this account is owed now, or none."""
    ask = answers.due(conn, account["id"], _CLOCK.now(), is_owner=account["is_owner"])
    return {"ask": ask}


@router.post("/recommend", status_code=status.HTTP_204_NO_CONTENT)
def recommend(
    payload: RecommendRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    try:
        answers.record_recommend(
            conn, account["id"], _CLOCK.now(), score=payload.score, comment=payload.comment
        )
    except answers.AnswerRefused as error:
        raise _refused(error) from None
    conn.commit()


@router.post("/readiness", status_code=status.HTTP_204_NO_CONTENT)
def readiness(
    payload: ReadyRequest,
    account: dict = Depends(current_account),
    conn=Depends(get_db),
):
    try:
        answers.record_ready(
            conn, account["id"], _CLOCK.now(), stage=payload.stage, score=payload.score
        )
    except answers.AnswerRefused as error:
        raise _refused(error) from None
    conn.commit()


@router.get("/summary")
def read_summary(account: dict = Depends(current_account), conn=Depends(get_db)):
    """Totals and comments, for the owner only. No names."""
    require_owner(account)
    body = answers.summary(conn)
    body["comments"] = [
        {"score": row["score"], "comment": row["comment"], "created_at": utc(row["created_at"])}
        for row in body["comments"]
    ]
    return body
