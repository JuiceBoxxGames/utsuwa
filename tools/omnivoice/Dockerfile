# OmniVoice example: audio.cpp backend plus the Utsuwa-compatible proxy in one
# container. The default is pinned by digest to the image that was built and
# tested; bump both the digest and the comment when updating the backend.
ARG BASE_IMAGE=ghcr.io/0xshug0/audio.cpp:full-cuda12@sha256:ae522e3900f4c26cb361bfe5cec4eca7089b88676a884a16165bc500acd655d9
FROM ${BASE_IMAGE}

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/omnivoice/bin:$PATH

# The base image already ships ffmpeg, curl and Python 3.12 and runs as the
# unprivileged `ubuntu` user. Package installation and the venv need root for
# this build step only; the runtime drops back to that user.
USER root
COPY requirements.txt /tmp/requirements.txt
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-venv tini \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/omnivoice \
    && /opt/omnivoice/bin/pip install --no-cache-dir -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt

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
