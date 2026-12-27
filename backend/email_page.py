"""How every email of the app looks: the dark band with the logo and the
sorter, a white card with what it says, one gold button.

Written for mail programs, not browsers: tables, styles on each element, no
script and no style sheet. The pictures come from the app's own address and
are the same for everybody, so nobody can tell from them who opened an email.
Many programs hide pictures, so nothing is said only by one. The plain text
version of each email stays with its own words.
"""
from html import escape

FONT = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;"
DARK, CREAM, INK, SOFT, GOLD = "#140d09", "#f3e9da", "#2b1c10", "#6b5945", "#f4bd38"
PLACE = "Saddle Brook · Twilight"
BUTTON = "Open Sort Quiz"


def label(words: str) -> str:
    """The small word above a title."""
    return (f'<p style="margin:0 0 8px;color:#8a5a12;font-size:12px;font-weight:800;'
            f'letter-spacing:1.2px;text-transform:uppercase">{escape(words)}</p>')


def title(words: str) -> str:
    return (f'<h1 style="margin:0 0 12px;color:{INK};font-size:25px;line-height:1.2;'
            f'font-weight:800;letter-spacing:-.4px">{escape(words)}</h1>')


def paragraph(words: str, *, lang: str = "") -> str:
    """Line breaks are kept; not every mail program knows white-space."""
    return (f'<p{f" lang={chr(34)}{lang}{chr(34)}" if lang else ""} style="margin:0 0 14px;color:{INK};'
            f'font-size:16px;line-height:1.5">{escape(words).replace(chr(10), "<br>")}</p>')


def small(html: str, *, lang: str) -> str:
    """The lines under the card. Takes HTML: they carry links."""
    return (f'<p lang="{lang}" style="margin:0 0 8px;color:{SOFT};font-size:12.5px;'
            f'line-height:1.5">{html}</p>')


def link(url: str, words: str) -> str:
    return f'<a href="{escape(url)}" style="color:{SOFT};font-weight:700">{escape(words)}</a>'


def rows(lines: list[tuple[int, str]]) -> str:
    """A number and what it counts, one under the other."""
    cells = "".join(
        f'<tr><td width="52" align="center" style="padding:10px 0;border-top:1px solid #eadfce">'
        f'<span style="display:inline-block;min-width:22px;padding:5px 7px;border-radius:10px;'
        f'background:{GOLD};color:{INK};font-size:17px;line-height:22px;font-weight:800">{number}</span></td>'
        f'<td style="padding:10px 0 10px 12px;border-top:1px solid #eadfce;color:{INK};'
        f'font-size:16px;line-height:1.35;font-weight:600">{escape(words)}</td></tr>'
        for number, words in lines
    )
    return ('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
            f' style="margin:0 0 18px;border-bottom:1px solid #eadfce">{cells}</table>')


def code_box(code: str) -> str:
    return (f'<p style="margin:0 0 18px;padding:16px 8px;border:2px solid {GOLD};border-radius:14px;'
            f'background:#fff8e6;color:{INK};text-align:center;font-size:34px;line-height:1.1;'
            f'font-weight:800;letter-spacing:8px">{escape(code)}</p>')


def page(app_url: str, inside: str, *, first_words: str, under: str = "") -> str:
    """The whole email. *first_words* is what the inbox shows beside the
    subject. Without the app's address there are no pictures and no button."""
    app = escape(app_url.rstrip("/"))
    logo = (f'<img src="{app}/assets/apple-touch-icon.png" width="52" height="52" alt="RJ"'
            f' style="display:block;border:0;color:{GOLD};font-size:22px;font-weight:800">') if app else ""
    sorter = (f'<img src="{app}/assets/email-sorter.png" width="44" height="83" alt=""'
              ' style="display:block;border:0">') if app else ""
    button = (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0"><tr>'
        f'<td bgcolor="{GOLD}" style="border-radius:14px;background:{GOLD}">'
        f'<a href="{app}" style="display:inline-block;padding:14px 26px;color:{INK};font-size:16px;'
        f'font-weight:800;text-decoration:none">{BUTTON}</a></td></tr></table>'
    ) if app else ""
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="color-scheme" content="light"></head>'
        f'<body style="margin:0;padding:0;background:{CREAM}">'
        f'<div style="display:none;max-height:0;overflow:hidden">{escape(first_words)}</div>'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{CREAM}"'
        f' style="background:{CREAM}"><tr><td align="center" style="padding:20px 12px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
        f' style="max-width:560px;{FONT}">'
        f'<tr><td bgcolor="{DARK}" style="background:{DARK};border-radius:20px 20px 0 0;'
        f'border-bottom:4px solid {GOLD};padding:14px 20px 0">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
        f'<td width="52" style="padding-bottom:14px">{logo}</td>'
        '<td style="padding:0 0 14px 12px">'
        '<p style="margin:0;color:#fffdf8;font-size:22px;line-height:1.2;font-weight:800;'
        'letter-spacing:-.4px">Sort Quiz</p>'
        f'<p style="margin:2px 0 0;color:#c9bbab;font-size:13px;line-height:1.3;font-weight:600">{PLACE}</p></td>'
        f'<td width="44" valign="bottom">{sorter}</td></tr></table></td></tr>'
        '<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 20px 20px;'
        f'padding:24px 20px 26px;word-break:break-word">{inside}{button}</td></tr>'
        + (f'<tr><td style="padding:18px 20px 4px">{under}</td></tr>' if under else "")
        + "</table></td></tr></table></body></html>"
    )
