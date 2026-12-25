import re
import secrets
import unicodedata

import argon2
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from backend.auth.settings import AuthSettings
from backend.auth.verification_gate import get_verification_gate
from backend.auth.wordlist import WORDS

# Quiz Codes issued before 2026-11-25: 16 Crockford base32 characters
# (I, L, O and U never appear), shown in groups of four.
_LEGACY_ALPHABET = set("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
_LEGACY_LENGTH = 16
# Quiz Codes from 2026-11-25: one English word and two digits.
_WORD_CODE = re.compile(r"[a-z]{3,8}[0-9]{2}")
# A password the person chose (#612), in place of a drawn code. Long enough
# that it is never mistaken for a word code, and short enough to fit the
# sign-in request.
CHOSEN_MIN_LENGTH = 12
CHOSEN_MAX_LENGTH = 64


def _code_shape(login_id: str) -> str | None:
    """The canonical form when this is a drawn Quiz Code, else None."""
    cleaned = login_id.replace("-", "").replace(" ", "").strip()
    upper = cleaned.upper()
    if len(upper) == _LEGACY_LENGTH and set(upper) <= _LEGACY_ALPHABET:
        return upper
    lower = cleaned.lower()
    if _WORD_CODE.fullmatch(lower):
        return lower
    return None


def _chosen_shape(login_id: str) -> str:
    """A chosen password as it is hashed: as typed, without the outer
    spaces, in one Unicode form so two keyboards agree on an accent."""
    return unicodedata.normalize("NFC", login_id).strip()


# What a guesser tries first and the other rules let through: one of these
# words, once or repeated, with only digits and signs around it.
_COMMON_WORDS = (
    "password", "passcode", "contrasena", "contraseña", "qwerty", "qwertyuiop",
    "iloveyou", "teamo", "welcome", "bienvenido", "letmein", "admin", "administrator",
    "sortquiz", "quizcode", "quizcup", "saddlebrook", "twilight",
)
_RUNS = ("0123456789" * 7, "abcdefghijklmnopqrstuvwxyz" * 3, "qwertyuiopasdfghjklzxcvbnm" * 3)


def _is_common(chosen: str) -> bool:
    lowered = chosen.lower()
    letters = "".join(ch for ch in lowered if ch.isalpha())
    if any(letters and letters == word * (len(letters) // len(word)) for word in _COMMON_WORDS):
        return True
    return any(lowered in run or lowered in run[::-1] for run in _RUNS)


class WeakPassword(ValueError):
    """The password the person chose breaks a rule; the message says which."""


def check_chosen_password(password: str, username: str) -> str:
    """Return the password as it will be hashed, or raise WeakPassword.

    The rules (#612): 12 to 64 characters, not the shape of a drawn Quiz
    Code (those ignore case and dashes, and a password must not), and not
    built around the username, and not one everybody tries first.
    """
    chosen = _chosen_shape(password or "")
    if len(chosen) < CHOSEN_MIN_LENGTH:
        raise WeakPassword(f"Use at least {CHOSEN_MIN_LENGTH} characters.")
    if len(chosen) > CHOSEN_MAX_LENGTH:
        raise WeakPassword(f"Use at most {CHOSEN_MAX_LENGTH} characters.")
    if _code_shape(chosen) is not None:
        raise WeakPassword("That has the shape of a Quiz Code. Choose something else.")
    name = (username or "").strip().lower()
    if name and name in chosen.lower():
        raise WeakPassword("Leave your username out of the password.")
    if len(set(chosen)) < 5:
        raise WeakPassword("Use more different characters.")
    if _is_common(chosen):
        raise WeakPassword("That password is too easy to guess. Choose something else.")
    return chosen


def normalize_login_id(login_id: str) -> str:
    """Return the canonical form of a login ID, either format.

    Dashes, spaces and case do not matter, so ``Banana-48``, ``banana 48``
    and ``banana48`` are the same code. A 16-character code from before
    2026-11-25 keeps its old rules (uppercase Crockford base32). A longer
    string that is neither is read as a password the person chose, and is
    returned as typed. Anything else raises ``ValueError``.
    """
    code = _code_shape(login_id)
    if code is not None:
        return code
    # Anything else long enough may be a password the person chose (#612):
    # kept as typed, case and spaces included.
    chosen = _chosen_shape(login_id)
    if CHOSEN_MIN_LENGTH <= len(chosen) <= CHOSEN_MAX_LENGTH:
        return chosen
    raise ValueError("Not a Quiz Code")


def generate_login_id(settings: AuthSettings | None = None) -> str:
    """Generate a new Quiz Code: one English word and two digits.

    For example ``banana-48``. Both parts come from ``secrets``. Codes need
    not be unique: sign-in names the account by username first.
    """
    word = secrets.choice(WORDS)
    return f"{word}-{secrets.choice(CODE_ENDINGS)}"


# Two-digit endings a new Quiz Code may draw (#516): every one from 00 to 99
# except the hate-symbol numbers and the one juvenile one, so no code reads
# as either. Codes already issued keep whatever ending they have.
_EXCLUDED_ENDINGS = frozenset({"14", "88", "69"})
CODE_ENDINGS: tuple[str, ...] = tuple(
    f"{n:02d}" for n in range(100) if f"{n:02d}" not in _EXCLUDED_ENDINGS
)


def new_lookup_key() -> str:
    """A random value for ``login_credentials.lookup_key``.

    The column is ``NOT NULL UNIQUE`` from the code-only sign-in days, when
    it held a SHA-256 of the code. Sign-in now finds the credential by
    account, and a hash of a word code could be reversed by trying every
    code, so nothing derived from the code is stored any more.
    """
    return secrets.token_hex(16)


def _hasher(settings: AuthSettings) -> PasswordHasher:
    return PasswordHasher(
        time_cost=settings.argon2_time_cost,
        memory_cost=settings.argon2_memory_cost,
        parallelism=settings.argon2_parallelism,
        type=argon2.Type.ID,
    )


def hash_login_id(login_id: str, settings: AuthSettings | None = None) -> str:
    """Hash a login ID for storage. Uses Argon2id."""
    if settings is None:
        settings = AuthSettings()
    normalized = normalize_login_id(login_id)
    with get_verification_gate().turn():
        return _hasher(settings).hash(normalized)


def verify_login_id(login_id: str, encoded_hash: str, settings: AuthSettings | None = None) -> bool:
    """Verify a login ID against its stored Argon2id verifier."""
    if settings is None:
        settings = AuthSettings()
    try:
        normalized = normalize_login_id(login_id)
    except ValueError:
        return False
    try:
        with get_verification_gate().turn():
            _hasher(settings).verify(encoded_hash, normalized)
        return True
    except VerifyMismatchError:
        return False
