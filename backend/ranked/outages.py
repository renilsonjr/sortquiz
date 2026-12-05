"""Recording a confirmed server-wide outage (issue #25).

One entry point does the three things a confirmed outage requires: save it,
void and settle the attempts it interrupted (zero adjustment, no flag), and
remove any review flag the outage explains. A flag returns only if its attempt
still qualifies with the outage's events left out.

Deciding that an outage really happened needs trusted evidence (#13); this
module applies the consequences once it is confirmed. It lives apart from
:mod:`backend.ranked.flags` because it uses settlement, which uses flags.
"""
from dataclasses import dataclass
from datetime import timedelta

from backend.auth.owner import is_active_owner
from backend.db import migrate
from backend.ranked import engine, flags, settlement, tiebreaks


# The window the owner may record (owner decisions 2026-12-05). Real
# restarts and database blips last minutes, so a short cap stops a typo --
# the wrong day, the wrong hour -- from voiding a whole evening and
# restarting every open tie-break round. The lookback is how long an
# incident stays worth recording: settled attempts are never reversed, so
# an older window could only touch flags and open tie-break rounds.
MAX_WINDOW = timedelta(hours=2)
MAX_LOOKBACK = timedelta(days=7)


class NotOwnerError(PermissionError):
    """Raised when an account that is not the owner tries to record one."""


class InvalidOutageError(ValueError):
    """Raised when the window itself is refused; ``reason`` says why, in
    words the owner's screen shows as they are."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class OutageResult:
    """What recording one outage changed."""

    attempts_voided: int
    rounds_restarted: int
    flags_removed: int


def _require_owner(conn, acting_account_id) -> None:
    if not is_active_owner(conn, acting_account_id):
        raise NotOwnerError(acting_account_id)


def _check_window(conn, starts_at, ends_at, now) -> None:
    if ends_at < starts_at:
        raise InvalidOutageError("An outage cannot end before it starts.")
    if ends_at > now:
        raise InvalidOutageError(
            "An outage can only be recorded once it is over: the end cannot be in the future."
        )
    if ends_at - starts_at > MAX_WINDOW:
        raise InvalidOutageError("An outage window can be at most 2 hours long.")
    if starts_at < now - MAX_LOOKBACK:
        raise InvalidOutageError("An outage can only be recorded within 7 days of its start.")
    # one incident, one record: a second window over the same time would
    # void nothing and read as a failure. The lock keeps two owner tabs
    # from both passing this check at once.
    migrate.execute(conn, "LOCK TABLE confirmed_outages IN SHARE ROW EXCLUSIVE MODE")
    overlap = migrate.fetch_one(
        conn,
        "SELECT 1 AS hit FROM confirmed_outages"
        " WHERE starts_at <= %s AND ends_at >= %s LIMIT 1",
        (ends_at, starts_at),
    )
    if overlap is not None:
        raise InvalidOutageError(
            "This window overlaps an outage already recorded. Nothing was changed."
        )


def record_outage(conn, *, acting_account_id, starts_at, ends_at, clock) -> OutageResult:
    """Save a confirmed outage and apply its consequences.

    Returns how many attempts were voided, how many tie-break rounds were
    restarted, and how many flags were removed for good: flags whose run
    overlapped the outage and whose attempt no longer qualifies without it.

    The window must be over, at most :data:`MAX_WINDOW` long, start within
    :data:`MAX_LOOKBACK`, and not overlap one already recorded. A refused
    window raises :class:`InvalidOutageError` and writes nothing.

    The owner check lives **here**, not in the route that calls it
    (audit L5). This function voids attempts and rewrites flags for
    every account on the server; left as a bare primitive, it would be
    correct only for as long as every caller remembered. The window rules
    live here for the same reason.
    """
    _require_owner(conn, acting_account_id)
    try:
        _check_window(conn, starts_at, ends_at, clock.now())
    except InvalidOutageError:
        conn.rollback()
        raise
    migrate.execute(
        conn,
        "INSERT INTO confirmed_outages (starts_at, ends_at, recorded_at)"
        " VALUES (%s, %s, %s)",
        (starts_at, ends_at, clock.now()),
    )
    conn.commit()

    voided = engine.void_attempts_for_outage(
        conn, outage_start=starts_at, outage_end=ends_at
    )
    settlement.settle_pending(conn, clock=clock)
    # a prize tie-break round is restarted whole rather than voided attempt
    # by attempt (settled Decisions 9-10)
    restarted = tiebreaks.void_rounds_for_outage(
        conn, outage_start=starts_at, outage_end=ends_at, clock=clock
    )

    overlapping = migrate.fetch_all(
        conn,
        "SELECT attempt_id, closed_at FROM connection_flags"
        " WHERE first_loss_at <= %s AND last_loss_at >= %s FOR UPDATE",
        (ends_at, starts_at),
    )
    removed = 0
    for row in overlapping:
        # re-check without the outage's events: a run it does not explain stays
        run = flags.qualifying_run_for(conn, row["attempt_id"])
        if run is None:
            migrate.execute(
                conn, "DELETE FROM connection_flags WHERE attempt_id = %s",
                (row["attempt_id"],),
            )
            removed += 1
        elif row["closed_at"] is None:
            # still unstable on its own: an open flag shows the run that remains
            migrate.execute(
                conn,
                "UPDATE connection_flags SET first_loss_at = %s, last_loss_at = %s"
                " WHERE attempt_id = %s",
                (run.first_loss_at, run.last_loss_at, row["attempt_id"]),
            )
        # a closed flag that still qualifies keeps its review unchanged
    conn.commit()
    return OutageResult(
        attempts_voided=voided, rounds_restarted=restarted, flags_removed=removed
    )
