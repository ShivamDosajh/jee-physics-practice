# Worker image. Build from the repository root (the worker reads /content):
#   docker build -f worker/Dockerfile -t jee-worker .
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    LLM_MODE=mock \
    CONTENT_DIR=/app/content

RUN pip install --no-cache-dir uv==0.11.32

WORKDIR /app/worker
# Dependencies first, so code changes don't reinstall them.
COPY worker/pyproject.toml worker/uv.lock worker/.python-version ./
RUN uv sync --frozen --no-dev --no-install-project

COPY content /app/content
COPY worker/worker ./worker

RUN useradd --create-home --uid 10001 worker && chown -R worker /app
USER worker
ENV PATH="/app/worker/.venv/bin:$PATH"

# Needs DATABASE_URL; for LLM_MODE=live also ANTHROPIC_API_KEY (LLM_MODEL, VERIFIER_MODEL optional).
CMD ["python", "-m", "worker.main"]
