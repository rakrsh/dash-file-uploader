FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DASH_FILE_UPLOADER_STORAGE_ROOT=/var/lib/dash-file-uploader

WORKDIR /app

COPY pyproject.toml README.md LICENSE ./
COPY dash_file_uploader ./dash_file_uploader
COPY examples ./examples

RUN pip install . "gunicorn>=23,<24" \
    && groupadd --system --gid 10001 uploader \
    && useradd --system --uid 10001 --gid uploader --home-dir /app uploader \
    && mkdir -p "${DASH_FILE_UPLOADER_STORAGE_ROOT}" \
    && chown uploader:uploader "${DASH_FILE_UPLOADER_STORAGE_ROOT}"

USER 10001:10001
EXPOSE 8050

CMD ["gunicorn", "--bind", "0.0.0.0:8050", "--workers", "2", "examples.wsgi:app"]
