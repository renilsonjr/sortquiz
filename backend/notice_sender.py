"""The words of a notice sent by email, and the thread that sends them.

The owner's text goes as it was written. What is around it (why the person
gets it, the link to stop) is in English and Spanish.
"""
import logging
from html import escape

from backend import email_notices, email_page, mailer
from backend.auth import notice_emails
from backend.routers import deps

logger = logging.getLogger(__name__)

# enough for a day's limit in a few minutes, and never a long hold
PER_LOOK = 20
KIND_WORDS = {
    "work_schedule": ("Work schedule", "horario de trabajo"),
    "sort_changes": ("Sort changes", "cambios del sort"),
    "training": ("Training & Quiz Cup", "práctica y Quiz Cup"),
    "news": ("News", "novedades"),
    "duels": ("Duel challenge", "desafíos de duelo"),
}


def parts(kind: str, title: str, body: str) -> dict:
    """The email in pieces, plain text: the owner's preview draws the same."""
    english, spanish = KIND_WORDS[kind]
    return {
        "place": email_page.PLACE, "label": english,
        "title": title, "body": body, "button": email_page.BUTTON,
        "why": [
            {"lang": "en", "stop": "Stop the emails",
             "text": f"You get this because you asked for {english} emails in Sort Quiz."},
            {"lang": "es", "stop": "Dejar de recibirlos",
             "text": f"Recibes este email porque pediste los avisos de {spanish} en Sort Quiz."},
        ],
    }


def written(settings: email_notices.Settings, kind: str, title: str, body: str, token: str,
            *, spanish: str = ""):
    """(text, html, headers) of one email. *spanish* is the body once more,
    for the words that are the app's own."""
    say = parts(kind, title, body)
    app, stop = settings.app_url.rstrip("/"), email_notices.stop_url(settings, token)
    text = "\n\n".join(filter(None, [
        f"Sort Quiz · {say['place']}", title, body, spanish, f"{say['button']}: {app}", "--",
        *(f"{why['text']}\n{why['stop']}: {stop}" for why in say["why"]),
    ])) + "\n"
    html = email_page.page(
        app,
        email_page.label(say["label"]) + email_page.title(title)
        + (email_page.paragraph(body) if body else "")
        + (email_page.paragraph(spanish, lang="es") if spanish else ""),
        first_words=body or say["why"][0]["text"],
        under="".join(
            email_page.small(f"{escape(why['text'])} {email_page.link(stop, why['stop'])}",
                             lang=why["lang"])
            for why in say["why"]
        ),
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
