# His terminal: a place of its own, apart from his desktop. It has the internet, and none of his sign-ins.
ARG BASE=node:22-bookworm-slim
FROM ${BASE}
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      bash tzdata ca-certificates curl wget git make g++ python3 python3-pip python3-venv sqlite3 jq zip unzip xz-utils ripgrep file procps iproute2 poppler-utils imagemagick \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /home/jarjar/Shared /opt/terminal && chown -R 1000:1000 /home/jarjar
# What he installs goes in his own folder, which stays.
ENV HOME=/home/jarjar LANG=C.UTF-8 PIP_BREAK_SYSTEM_PACKAGES=1 PIP_DISABLE_PIP_VERSION_CHECK=1 npm_config_prefix=/home/jarjar/.local npm_config_update_notifier=false npm_config_fund=false \
    PATH=/home/jarjar/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# He can't change these: they belong to root, and the disk is read-only while he works.
COPY --chmod=755 fence.sh run.py /opt/terminal/
USER 1000:1000
WORKDIR /home/jarjar
CMD ["sleep", "infinity"]
