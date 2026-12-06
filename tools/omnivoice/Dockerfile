# OmniVoice example: audio.cpp backend plus the Utsuwa-compatible proxy in one
# container. The base image is pinned by tag; pin a digest for a reproducible
# deployment.
ARG BASE_IMAGE=ghcr.io/0xshug0/audio.cpp:full-cuda12
FROM ${BASE_IMAGE}

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/omnivoice/bin:$PATH

# The base image already ships ffmpeg and curl and runs as the unprivileged
# `ubuntu` user. Package installation and the venv need root for this build
# step only; the runtime drops back to that user.
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-venv tini \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/omnivoice \
    && /opt/omnivoice/bin/pip install --no-cache-dir "fastapi>=0.115" "uvicorn>=0.32" "httpx>=0.27" "python-multipart>=0.0.9"

COPY server.json /app/server.json
COPY server.cpu.json /app/server.cpu.json
COPY omnivoice-proxy.py /app/omnivoice-proxy.py
COPY omnivoice_mapping.py /app/omnivoice_mapping.py
COPY start.sh /app/start.sh
RUN chmod +x /app/start.sh \
    && mkdir -p /data/voices \
    && chown -R ubuntu:ubuntu /data /opt/omnivoice

USER ubuntu

EXPOSE 8881

HEALTHCHECK --interval=30s --timeout=10s --start-period=600s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8881/health >/dev/null || exit 1

ENTRYPOINT ["/usr/bin/tini", "--", "/app/start.sh"]
