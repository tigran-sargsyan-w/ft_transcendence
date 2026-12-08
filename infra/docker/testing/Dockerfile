# Toolchain only. Source is mounted from a private test snapshot at runtime.
FROM node:22-bookworm-slim AS node_runtime
FROM docker:29-cli AS docker_cli
FROM python:3.12-slim-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash ca-certificates curl git libnss3-tools libstdc++6 make openssl util-linux \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node_runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=docker_cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
RUN groupadd --gid 10001 runner \
    && useradd --uid 10001 --gid 10001 --create-home --shell /bin/sh runner \
    && python --version && node --version && docker compose version \
    && command -v certutil && openssl version && make --version
ENV HOME=/home/runner PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 NO_COLOR=1
WORKDIR /repo
USER 10001:10001
