# Helen runner: Node + Chromium, no npm dependencies.
# Build from the repo root:  docker build -t helen-runner runner/
# Run: docker run -d --restart unless-stopped -p 127.0.0.1:8787:8787 \
#        -e HELEN_RUNNER_TOKEN=<token largo aleatorio> helen-runner
# Put HTTPS in front (Caddy/Nginx/Cloudflare Tunnel): Helen in Vercel only
# delegates to an https:// HELEN_RUNNER_URL. Never expose the token in clear.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-liberation ca-certificates python3 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs ./

ENV PORT=8787 \
    HELEN_SANDBOX=runner \
    HELEN_CHROMIUM_BIN=/usr/bin/chromium \
    HELEN_CHROMIUM_NO_SANDBOX=1
# HELEN_SANDBOX_CODE=1 is deliberately NOT set: node/python3 code execution
# is an opt-in Eneko flips knowing it is not VM-isolated. See README.md.

USER node
EXPOSE 8787
CMD ["node", "server.mjs"]
