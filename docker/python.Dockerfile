# Một image cho cả dagster và api: cùng code, cùng phiên bản thư viện.
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.12.17 /uv /bin/uv
WORKDIR /app
ENV UV_LINK_MODE=copy PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1

# Cài thư viện trước để tận dụng cache khi chỉ sửa code.
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project --compile-bytecode

COPY . .
RUN uv sync --locked --no-dev

# Tạo sẵn manifest.json để API và agent đọc lineage mà không cần chạy dbt trước.
RUN dbt parse --project-dir dbt --profiles-dir dbt
