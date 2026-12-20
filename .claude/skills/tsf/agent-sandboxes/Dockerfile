# Tiny Software Factory in a container.
# The project (with its .tsf/ folder) is mounted at /workspace at run time; the image only holds
# Node, git and bash. Build context: the project root.
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git bash ca-certificates ripgrep \
 && rm -rf /var/lib/apt/lists/*

# Run as the unprivileged user that ships with the Node image.
USER node
WORKDIR /workspace/.tsf

# TSF_BIND is honoured only together with TSF_SANDBOX=1. The compose file publishes the port on
# the host's loopback, so the factory is still reachable from this machine only.
ENV TSF_SANDBOX=1 \
    TSF_BIND=0.0.0.0 \
    NODE_ENV=production

# Dependencies are installed into the mounted project on first start, so the image never goes
# stale against the factory's package.json. The client is built if it is missing.
CMD ["bash", "-lc", "([ -d node_modules ] || npm install --no-audit --no-fund) && ([ -f client/dist/index.html ] || npm run build) && exec node server/main.ts"]
