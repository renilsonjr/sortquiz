"""Delete what has outlived its retention period.

One list of everything this server promises to forget, and when. Each
line belongs to a different part of the app, which is why the list lives
above all of them rather than inside one router.

How often this runs is not decided here: see backend/sweep_interval.py.
"""
from backend.auth import (
    deletion,
    email_subscriptions,
    employee_check,
    new_hires,
    notice_emails,
    profile_photos,
    recovery_messages,
    sessions,
    social_chat,
    test_results,
)
from backend.support import retention as support_retention
from backend.versus import invites as versus_invites


def sweep(conn, *, clock) -> None:
    """Run every retention deletion, and keep the result.

    Committed here rather than left to the caller: most requests that
    carry this sweep only read and never commit, and a sweep that waits a
    minute for its next turn must not be rolled back by whichever request
    drew it. The caller hands over a connection with nothing else open on
    it, so this commits the sweep and only the sweep.
    """
    # a closed ticket's description goes fifteen days after its own closure,
    # and an attempt's shared connection log goes fifteen days after the last
    # case on it closes (#26)
    support_retention.purge_due_cases(conn, clock=clock)
    # accepted account deletions (#47)
    deletion.purge_deleted_accounts(conn)
    # expired session rows authenticate nobody but still point at an account,
    # so they go a day after they die
    sessions.purge_expired_sessions(conn)
    # a recovery message is free text and may name a person: it goes thirty
    # days after the owner marked it resolved
    recovery_messages.purge_resolved(conn, clock=clock)
    # a supervisor's test result names a person who has no account here: it
    # goes ninety days after the test (#566)
    test_results.purge_old(conn, clock=clock)
    # an Employee check row names a person too: it goes ninety days after
    # the supervisor last touched it
    employee_check.purge_stale(conn, clock=clock)
    # and a day that was closed goes thirty days after it was closed
    employee_check.purge_history(conn, clock=clock)
    # a New hires row names a person as well: same ninety days
    new_hires.purge_stale(conn, clock=clock)
    # the answer to a photo, thirty days after it was sent; the picture
    # itself went when it was declined or replaced
    profile_photos.purge_old(conn, clock=clock)
    # an email address nobody confirmed goes an hour after its code expires
    email_subscriptions.purge_unconfirmed(conn, clock=clock)
    # what was said in the supervisors' chat goes thirty days after it was
    # written (#667)
    social_chat.purge_old(conn, clock=clock)
    # who challenged whom to a duel, seven days after it was asked (#674)
    versus_invites.purge_old(conn, clock=clock)
    # and who a notice was emailed to, thirty days after it was posted
    notice_emails.purge_old(conn, clock=clock)
    conn.commit()
