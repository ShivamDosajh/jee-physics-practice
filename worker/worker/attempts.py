"""Attempt finishing from the worker side (the expiry sweep). Mirrors apps/web/lib/attempt.ts."""

from __future__ import annotations

import logging

import psycopg

from .config import app_config
from .db import enqueue

log = logging.getLogger(__name__)


def finish_attempt(conn: psycopg.Connection, attempt_id: str, status: str) -> bool:
    """Finishes an in-progress attempt in the caller's transaction. Returns False if already finished."""
    row = conn.execute(
        "select id from attempts where id = %s and status = 'in_progress' for update", (attempt_id,)
    ).fetchone()
    if not row:
        return False
    conn.execute(
        "update attempt_items set state = 'not_reached' where attempt_id = %s and state = 'unseen'", (attempt_id,)
    )
    conn.execute(
        """update attempts set status = %s, finished_at = now(), phase = 'review',
             score = (select coalesce(sum(marks), 0) from attempt_items where attempt_id = %s)
           where id = %s""",
        (status, attempt_id, attempt_id),
    )
    enqueue(conn, "analyze_attempt", {"attempt_id": str(attempt_id)})
    return True


def expire_stale_attempts(conn: psycopg.Connection) -> int:
    """Finishes attempts whose last heartbeat is older than attempt_expiry_ms with status 'expired'."""
    expiry_ms = app_config()["attempt_expiry_ms"]
    count = 0
    with conn.transaction():
        rows = conn.execute(
            """select id from attempts where status = 'in_progress'
                 and last_heartbeat_at < now() - make_interval(secs => %s / 1000.0)
               for update skip locked""",
            (expiry_ms,),
        ).fetchall()
        for r in rows:
            if finish_attempt(conn, r["id"], "expired"):
                count += 1
    if count:
        log.info("expired %d stale attempts", count)
    return count
