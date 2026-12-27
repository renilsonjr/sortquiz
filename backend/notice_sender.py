"""The words of a notice sent by email, and the thread that sends them.

The owner's text goes as it was written. What is around it (why the person
gets it, the link to stop) is in English and Spanish.
"""
import logging
from html import escape

from backend import email_notices, mailer
from backend.auth import notice_emails
from backend.routers import deps

logger = logging.getLogger(__name__)

# enough for a day's limit in a few minutes, and never a long hold
PER_LOOK = 20
TOP = "Sort Quiz · Saddle Brook · Twilight"
BUTTON = "Open Sort Quiz"
KIND_WORDS = {
    "work_schedule": ("Work schedule", "horario de trabajo"),
    "sort_changes": ("Sort changes", "cambios del sort"),
    "training": ("Training & Quiz Cup", "práctica y Quiz Cup"),
    "news": ("News", "novedades"),
}


def parts(kind: str, title: str, body: str) -> dict:
    """The email in pieces, plain text: the owner's preview draws the same."""
    english, spanish = KIND_WORDS[kind]
    return {
        "top": TOP, "title": title, "body": body, "button": BUTTON,
        "why": [
            {"lang": "en", "stop": "Stop the emails",
             "text": f"You get this because you asked for {english} emails in Sort Quiz."},
            {"lang": "es", "stop": "Dejar de recibirlos",
             "text": f"Recibes este email porque pediste los avisos de {spanish} en Sort Quiz."},
        ],
    }


def written(settings: email_notices.Settings, kind: str, title: str, body: str, token: str):
    """(text, html, headers) of one email."""
    say = parts(kind, title, body)
    app, stop = settings.app_url.rstrip("/"), email_notices.stop_url(settings, token)
    text = "\n\n".join(filter(None, [
        say["top"], title, body, f"{say['button']}: {app}", "--",
        *(f"{why['text']}\n{why['stop']}: {stop}" for why in say["why"]),
    ])) + "\n"
    paragraph = (
        f'<p style="margin:0 0 18px;font-size:16px;line-height:1.5;white-space:pre-line">'
        f"{escape(body)}</p>" if body else ""
    )
    reasons = "".join(
        f'<p lang="{why["lang"]}" style="margin:0 0 8px;color:#6b5945;font-size:12.5px;line-height:1.45">'
        f'{escape(why["text"])} <a href="{escape(stop)}" style="color:#6b5945;font-weight:700">'
        f'{escape(why["stop"])}</a></p>'
        for why in say["why"]
    )
    html = (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="color-scheme" content="light"></head>'
        '<body style="margin:0;background:#ffffff">'
        '<div style="max-width:560px;margin:0 auto;padding:20px 18px;background:#ffffff;'
        'color:#2b1c10;font-family:Inter,-apple-system,Segoe UI,Arial,sans-serif">'
        f'<p style="margin:0 0 14px;color:#7a6650;font-size:12.5px;font-weight:600">{escape(say["top"])}</p>'
        f'<h1 style="margin:0 0 10px;font-size:22px;line-height:1.2">{escape(title)}</h1>{paragraph}'
        f'<a href="{escape(app)}" style="display:inline-block;padding:12px 20px;border-radius:10px;'
        f'background:#38261b;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none">'
        f'{escape(say["button"])}</a>'
        f'<div style="margin-top:22px;padding-top:14px;border-top:1px solid #e8ddcc">{reasons}</div>'
        "</div></body></html>"
    )
    # the mail program's own button: one press, a POST to the same link
    headers = {
        "List-Unsubscribe": f"<{stop}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    return text, html, headers


def send(settings: email_notices.Settings, to: str, subject: str, *, kind: str, title: str,
         body: str, token: str, once: str | None = None) -> str | None:
    text, html, headers = written(settings, kind, title, body, token)
    return mailer.send(settings.key, settings.sender, to, subject, text,
                       html=html, headers=headers, once=once)


def look(settings: email_notices.Settings, *, connection=deps.db_connection) -> int:
    """Send what may go now, one at a time. The database connection is given
    back while each email is on its way. Returns how many were accepted."""
    accepted = 0
    for _ in range(PER_LOOK):
        with connection() as conn:
            one = notice_emails.claim(
                conn, tags=settings.tags, limit=settings.daily_limit, now=deps.CLOCK.now()
            )
            conn.commit()
        if one is None:
            break
        reason = send(settings, one["address"], one["title"], kind=one["kind"], title=one["title"],
                      body=one["body"], token=one["stop_token"], once=f"notice/{one['id']}")
        with connection() as conn:
            go_on = notice_emails.finish(conn, one, reason)
            conn.commit()
        if reason:
            logger.warning("notice email not sent: %s", reason)
        else:
            accepted += 1
        if not go_on:
            break
    return accepted
