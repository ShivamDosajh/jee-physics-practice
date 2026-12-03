import json

import pytest

from worker.config import content_dir


@pytest.fixture(scope="session")
def bank() -> list[dict]:
    """The dev-seed questions, with a fake uuid per external_id."""
    qs = json.loads((content_dir() / "questions" / "dev_seed.json").read_text())
    for i, q in enumerate(qs):
        q["id"] = f"00000000-0000-0000-0000-{i:012d}"
    return qs


@pytest.fixture(scope="session")
def diagnostic(bank) -> list[dict]:
    by_ext = {q["external_id"]: q for q in bank}
    return [by_ext[e] for e in json.loads((content_dir() / "diagnostic.json").read_text())]
