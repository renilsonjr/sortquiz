"""Asking for notices by email. The rules live in
backend/auth/email_subscriptions.py; the switch in backend/email_notices.py."""
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from backend import email_notices, mailer
from backend.auth import email_subscriptions
from backend.routers import deps
from backend.routers.deps import current_account, get_plain_db, unprocessable
from backend.text_input import PlainText

logger = logging.getLogger(__name__)
router = APIRouter(tags=["email notices"])

PATH = "/api/email-notices"
TOO_MANY = "You asked for too many codes. Try again tomorrow."
NOT_SENT = "The email could not be sent. Try again in a few minutes."


class AddressRequest(BaseModel):
    address: PlainText = Field(max_length=300)


class CodeRequest(BaseModel):
    code: PlainText = Field(max_length=20)


class KindsRequest(BaseModel):
    work_schedule: bool
    sort_changes: bool
    training: bool
    news: bool
    # absent from a page opened before it existed
    duels: bool | None = None


def _settings_for(account: dict) -> email_notices.Settings:
    found = email_notices.settings_from_environment()
    if found is None or not found.allows(account):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return found


def _state(conn, account: dict) -> dict:
    mine = email_subscriptions.mine(conn, account["id"], now=deps.CLOCK.now())
    found = email_notices.settings_from_environment()
    allowed = found is not None and found.allows(account)
    # somebody who already gave an address keeps the row that deletes it
    return {"available": allowed or bool(mine["address"] or mine["waiting"]), **mine}


def _give_back(taken) -> None:
    for limiter, key in taken:
        limiter.release(key)


@router.get(PATH)
def my_emails(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    return _state(conn, account)


@router.post(f"{PATH}/code")
def send_code(request: Request, payload: AddressRequest, account: dict = Depends(current_account)):
    settings = _settings_for(account)
    try:
        address = email_subscriptions.clean_address(payload.address)
    except email_subscriptions.SubscriptionError as error:
        raise unprocessable(error.reason) from None
    codes, codes_in_all = request.app.state.email_code_limiter, request.app.state.email_code_total
    taken = []
    for limiter, key in ((codes, f"account:{account['id']}"),
                         (codes, f"address:{address.lower()}"), (codes_in_all, "all")):
        if not limiter.reserve(key):
            _give_back(taken)
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=TOO_MANY)
        taken.append((limiter, key))
    with deps.db_connection() as conn:
        code = email_subscriptions.start(conn, account["id"], address, now=deps.CLOCK.now())
        conn.commit()
    # the database connection is given back while the email is on its way
    reason = mailer.send(settings.key, settings.sender, address,
                         email_notices.CODE_SUBJECT, email_notices.CODE_TEXT.format(code=code),
                         html=email_notices.code_page(settings, code))
    if reason:
        logger.warning("email code not sent: %s", reason)
        _give_back(taken)
        with deps.db_connection() as conn:
            email_subscriptions.drop_waiting(conn, account["id"])
            conn.commit()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_SENT)
    with deps.db_connection() as conn:
        return _state(conn, account)


@router.post(f"{PATH}/confirm")
def confirm_code(
    payload: CodeRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    _settings_for(account)
    try:
        email_subscriptions.confirm(conn, account["id"], payload.code, now=deps.CLOCK.now())
    except email_subscriptions.SubscriptionError as error:
        conn.commit()  # the wrong try counts
        raise unprocessable(error.reason) from None
    conn.commit()
    return _state(conn, account)


@router.put(f"{PATH}/kinds")
def choose_kinds(
    payload: KindsRequest, account: dict = Depends(current_account), conn=Depends(get_plain_db)
):
    _settings_for(account)
    try:
        email_subscriptions.choose(conn, account["id"], payload.model_dump(exclude_none=True))
    except email_subscriptions.SubscriptionError as error:
        raise unprocessable(error.reason) from None
    conn.commit()
    return _state(conn, account)


@router.delete(PATH)
def turn_off(account: dict = Depends(current_account), conn=Depends(get_plain_db)):
    email_subscriptions.forget_account(conn, account["id"])
    conn.commit()
    return _state(conn, account)


_STOP_WORDS = {
    "en": {
        "ask": "Stop the emails?", "button": "Stop all emails",
        "what": "You will get no more emails from Sort Quiz, and your address is deleted."
                " Your account stays the same.",
        "some": "To keep some of them, open Settings, Email notices in the app.",
        "done": "The emails are off",
        "after": "Your address is deleted. You can turn the emails on again in the app:"
                 " Settings, Email notices.",
    },
    "es": {
        "ask": "¿Dejar de recibir emails?", "button": "Dejar de recibir todos",
        "what": "No recibirás más emails de Sort Quiz y tu dirección se borra."
                " Tu cuenta sigue igual.",
        "some": "Para conservar algunos, abre Ajustes, Avisos por email en la app.",
        "done": "Ya no recibirás emails",
        "after": "Tu dirección se borró. Puedes volver a activarlos en la app:"
                 " Ajustes, Avisos por email.",
    },
}
_STOP_PAGE = """<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sort Quiz</title>
<style>
:root{{--bg:#fbf4e8;--ink:#2b1c10;--muted:#6b5945}}
@media (prefers-color-scheme:dark){{:root{{--bg:#140d09;--ink:#fffdf8;--muted:#c9bbab}}}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 Inter,-apple-system,"Segoe UI",sans-serif}}
main{{max-width:460px;margin:0 auto;padding:56px 20px}}
b{{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:13px;background:#f0b93a;color:#3b2a12}}
h1{{font-size:30px;line-height:1.15;margin:18px 0 10px}}
p{{color:var(--muted);margin:0 0 20px}}
button{{width:100%;min-height:52px;margin:0 0 20px;border:0;border-radius:14px;background:#f0b93a;color:#2a1c0a;font:inherit;font-weight:800;cursor:pointer}}
button:focus-visible{{outline:3px solid var(--ink);outline-offset:3px}}
</style>
</head>
<body><main><b>RJ</b>{body}</main></body>
</html>"""


def _stop_page(request: Request, *, done: bool) -> HTMLResponse:
    first = request.headers.get("accept-language", "").strip().lower()
    lang = "es" if first.startswith("es") else "en"
    words = _STOP_WORDS[lang]
    if done:
        body = f"<h1>{words['done']}</h1><p>{words['after']}</p>"
    else:
        body = (f"<h1>{words['ask']}</h1><p>{words['what']}</p>"
                f'<form method="post"><button>{words["button"]}</button></form>'
                f"<p>{words['some']}</p>")
    return HTMLResponse(_STOP_PAGE.format(lang=lang, body=body),
                        headers={"Cache-Control": "no-store"})


# Opening the link changes nothing: mail scanners open links by themselves.
@router.get("/stop-emails/{token}", include_in_schema=False)
def stop_page(request: Request, token: str):
    return _stop_page(request, done=False)


@router.post("/stop-emails/{token}", include_in_schema=False)
def stop_emails(request: Request, token: str, conn=Depends(get_plain_db)):
    email_subscriptions.stop(conn, token)
    conn.commit()
    return _stop_page(request, done=True)
