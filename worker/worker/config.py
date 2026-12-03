"""Shared constants from content/config.json and environment settings."""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

WORKER_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = WORKER_DIR.parent

# Local convenience: worker/.env, then the web app's .env.local (for DATABASE_URL).
load_dotenv(WORKER_DIR / ".env")
load_dotenv(REPO_ROOT / "apps" / "web" / ".env.local")


def content_dir() -> Path:
    return Path(os.environ.get("CONTENT_DIR", REPO_ROOT / "content"))


@lru_cache
def app_config() -> dict:
    return json.loads((content_dir() / "config.json").read_text())


@lru_cache
def syllabus() -> dict:
    return json.loads((content_dir() / "syllabus.json").read_text())


def database_url() -> str:
    return os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres")


def llm_mode() -> str:
    return os.environ.get("LLM_MODE", "mock").strip().lower()


def llm_model() -> str:
    return os.environ.get("LLM_MODEL", "claude-sonnet-5-5")


def verifier_model() -> str:
    return os.environ.get("VERIFIER_MODEL", "claude-opus-5-5")
