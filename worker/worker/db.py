"""Postgres access for the worker (psycopg 3, dict rows)."""

from __future__ import annotations

import json
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg.types.numeric import FloatLoader

from .config import database_url


def connect(autocommit: bool = False) -> psycopg.Connection[dict[str, Any]]:
    conn = psycopg.connect(database_url(), row_factory=dict_row, autocommit=autocommit)
    # numeric columns come back as float, not Decimal (scores, tolerances, answers).
    conn.adapters.register_loader("numeric", FloatLoader)
    return conn


def jsonb(value: Any) -> Jsonb:
    return Jsonb(value, dumps=lambda v: json.dumps(v, default=float))


def enqueue(conn: psycopg.Connection, job_type: str, payload: dict, *, dedupe: bool = False) -> int | None:
    """Inserts a job. With dedupe, skips it when an identical job is already queued or running."""
    if dedupe:
        row = conn.execute(
            "select id from jobs where type = %s and payload = %s and status in ('queued','running') limit 1",
            (job_type, jsonb(payload)),
        ).fetchone()
        if row:
            return None
    row = conn.execute(
        "insert into jobs (type, payload) values (%s, %s) returning id", (job_type, jsonb(payload))
    ).fetchone()
    return row["id"] if row else None
