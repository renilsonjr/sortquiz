# Production image: the whole app on one origin (issue #76).
# FastAPI serves /api and the frontend (index.html, src/, assets/).
# Build from the repository root:
#   docker build --file infra/azure/app.Dockerfile --tag sort-tester-live-app .
# The allowlist of copied files is infra/azure/app.Dockerfile.dockerignore.
FROM python:3.14.10-alpine@sha256:a18b20ad69e74df6cf6d2e1b1a260d7a1ecf5380fd83b310f83ba88c461cf894

# OpenSSL in the base image (3.5.9-r0) has a HIGH finding fixed in
# Alpine's 3.5.9-r2 (CVE-2026-124709, a denial of service). The base tag
# has not been rebuilt with it, and the image scan blocks on HIGH, so the
# two packages are raised here. Only these two: a blanket `apk upgrade`
# would change the image on every build with no commit to explain it.
# Remove this once the pinned base image carries the fixed OpenSSL.
#
# BusyBox joined them on 2026-12-02: 1.37.0-r31 in the base has a HIGH
# finding fixed in 1.37.0-r32 (CVE-2026-140044, an information
# disclosure), reported on the three packages built from it. Same reason,
# same rule: named packages only, and to be removed with the base bump.
#
# SQLite joined them on 2026-12-08: sqlite-libs 3.53.4-r0 in the base has
# three HIGH findings fixed in 3.54.1-r0 (CVE-2026-119373, -119374 and
# -119379). The app does not use SQLite; Python links the library, and the
# scan reads what is installed, not what is called.
RUN apk upgrade --no-cache libcrypto3 libssl3 busybox busybox-binsh ssl_client sqlite-libs

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app

# Only what the app imports (26 packages), not the development environment.
COPY backend/requirements-runtime.txt /tmp/requirements.txt
# pip is needed to install and then has no job in a running container, so it
# is removed: nothing can be installed into the image afterwards, and the
# copies of other libraries that pip bundles inside itself go with it. Python
# also keeps a spare pip wheel in ensurepip; that goes too.
RUN python -m pip install --no-cache-dir -r /tmp/requirements.txt \
    && python -m pip check \
    && rm /tmp/requirements.txt \
    && python -m pip uninstall --yes pip \
    && rm -rf /usr/local/lib/python3.14/ensurepip \
    && adduser -D -u 10001 appuser

# Files stay owned by root: the app user can read them but not change them.
COPY index.html /app/index.html
COPY src /app/src
COPY assets /app/assets
COPY backend /app/backend

USER 10001:10001
EXPOSE 8000
# Migrations are a separate, explicit step:
#   python -m backend.db.upgrade_app --confirm <database>
CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header"]
