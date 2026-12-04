"""Worker polling loop: claims jobs with FOR UPDATE SKIP LOCKED every 2 s (spec section 5)."""

from __future__ import annotations

import logging
import signal
import sys
import time
import traceback
from typing import Any, Callable

import psycopg

from .attempts import expire_stale_attempts
from .config import llm_mode
from .db import connect

log = logging.getLogger("worker")

POLL_INTERVAL_S = 2.0
SWEEP_INTERVAL_S = 60.0
STALE_RUNNING_MINUTES = 15


Handler = Callable[[psycopg.Connection, dict[str, Any]], None]


def before_hooks() -> dict[str, Handler]:
    """Steps that run (autocommit) before the job's transaction, e.g. visible status changes."""
    from .jobs.analyze_attempt import before as analyze_before

    return {"analyze_attempt": analyze_before}


def handlers() -> dict[str, Handler]:
    from .jobs.analyze_attempt import run as analyze_attempt
    from .jobs.assemble_set import run as assemble_set
    from .jobs.generate_variants import run as generate_variants

    return {
        "analyze_attempt": analyze_attempt,
        "assemble_set": assemble_set,
        "generate_variants": generate_variants,
    }


def claim_job(conn: psycopg.Connection) -> dict[str, Any] | None:
    with conn.transaction():
        job = conn.execute(
            """select * from jobs where status = 'queued' and run_after <= now()
               order by run_after, id limit 1 for update skip locked"""
        ).fetchone()
        if job:
            conn.execute("update jobs set status = 'running', updated_at = now() where id = %s", (job["id"],))
    return job


def mark_failure(conn: psycopg.Connection, job: dict[str, Any], message: str) -> None:
    """tries += 1; back to queued with run_after = now() + 2^tries minutes; failed after max_tries."""
    tries = job["tries"] + 1
    final = tries >= job["max_tries"]
    with conn.transaction():
        conn.execute(
            """update jobs set tries = %s, last_error = %s, updated_at = now(),
                 status = %s, run_after = now() + make_interval(mins => %s)
               where id = %s""",
            (tries, message[:4000], "failed" if final else "queued", 2**tries, job["id"]),
        )
        if final and job["type"] == "analyze_attempt":
            conn.execute(
                "update attempts set analysis_status = 'failed' where id = %s",
                (job["payload"].get("attempt_id"),),
            )
        if final and job["type"] == "assemble_set":
            on_assemble_failed(conn, job["payload"])


def on_assemble_failed(conn: psycopg.Connection, payload: dict[str, Any]) -> None:
    from .jobs.assemble_set import mark_set_failed

    mark_set_failed(conn, payload)


def run_one(conn: psycopg.Connection, registry: dict[str, Handler], hooks: dict[str, Handler] | None = None) -> bool:
    """Claims and runs one job. The handler and the 'done' mark share one transaction."""
    job = claim_job(conn)
    if not job:
        return False
    log.info("job %s %s %s", job["id"], job["type"], job["payload"])
    try:
        handler = registry[job["type"]]
        hook = (hooks or {}).get(job["type"])
        if hook:
            with conn.transaction():
                hook(conn, job["payload"])
        with conn.transaction():
            handler(conn, job["payload"])
            conn.execute("update jobs set status = 'done', updated_at = now() where id = %s", (job["id"],))
        log.info("job %s done", job["id"])
    except Exception as exc:  # noqa: BLE001 - any job error is recorded and retried
        log.error("job %s failed: %s", job["id"], exc)
        traceback.print_exc()
        mark_failure(conn, job, f"{type(exc).__name__}: {exc}")
    return True


def requeue_stale_running(conn: psycopg.Connection) -> None:
    """Jobs left 'running' by a crashed worker go back to the queue."""
    with conn.transaction():
        conn.execute(
            """update jobs set status = 'queued', updated_at = now()
               where status = 'running' and updated_at < now() - make_interval(mins => %s)""",
            (STALE_RUNNING_MINUTES,),
        )


DRAIN_IDLE_POLLS = 3  # --drain exits after this many empty polls in a row
DRAIN_MAX_SECONDS = 20 * 60


def main(argv: list[str] | None = None) -> None:
    """Runs forever, or with --drain until the queue has nothing runnable (for scheduled runners
    such as GitHub Actions, which start the worker on demand instead of keeping it running)."""
    args = sys.argv[1:] if argv is None else argv
    drain = "--drain" in args
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s", stream=sys.stdout)
    stop = False

    def _stop(*_: Any) -> None:
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    registry = handlers()
    hooks = before_hooks()
    conn = connect()
    conn.autocommit = True  # each unit of work opens its own transaction block
    print(f"worker started (LLM_MODE={llm_mode()}{', drain' if drain else ''})", flush=True)
    last_sweep = 0.0
    idle_polls = 0
    started = time.monotonic()
    while not stop:
        if drain and (idle_polls >= DRAIN_IDLE_POLLS or time.monotonic() - started > DRAIN_MAX_SECONDS):
            break
        try:
            now = time.monotonic()
            if now - last_sweep >= SWEEP_INTERVAL_S:
                expire_stale_attempts(conn)
                requeue_stale_running(conn)
                last_sweep = now
            ran = False
            while not stop and run_one(conn, registry, hooks):
                ran = True
            idle_polls = 0 if ran else idle_polls + 1
        except psycopg.OperationalError as exc:
            log.error("database error, reconnecting: %s", exc)
            time.sleep(POLL_INTERVAL_S)
            try:
                conn = connect()
                conn.autocommit = True
            except psycopg.OperationalError:
                pass
            continue
        time.sleep(POLL_INTERVAL_S)
    log.info("worker stopped")


if __name__ == "__main__":
    main()
