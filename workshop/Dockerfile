# The workshop: a throw-away place where he edits code and runs its checks. Nothing secret is ever in it.
# The same Node version as in .github/workflows/ci.yml, so that both checks mean the same.
ARG BASE=node:22-bookworm-slim
FROM ${BASE}
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /work /check /deps/node_modules /opt/workshop && chown 1000:1000 /deps /deps/node_modules
ENV HOME=/tmp NO_UPDATE_NOTIFIER=1 npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
WORKDIR /deps
# The package files of the main branch, never his own. This is the only moment with a network, so their install scripts do not run.
COPY packages/ ./
USER 1000:1000
RUN if [ -f package-lock.json ]; then npm ci --ignore-scripts --cache /tmp/npm; \
  elif [ -f package.json ]; then npm install --no-package-lock --ignore-scripts --cache /tmp/npm; fi; \
  code=$?; rm -rf /tmp/npm; exit $code
# Where he works is in memory and put over these folders. Some versions of Docker then use the rights of the folder here
# instead of those we ask for (EACCES on /work/in.bundle), so both say the same. Down here, so that nothing above is installed again.
USER 0:0
RUN chmod 1777 /work /check
USER 1000:1000
# He can't change these either: the disk is read-only while he works.
COPY --chmod=644 tools.ts /opt/workshop/
CMD ["sleep", "43200"]
