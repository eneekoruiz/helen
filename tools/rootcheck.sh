#!/bin/bash
# rootcheck.sh <repo dir>: types of the CLI with the real declarations of its dependencies, plus format of the changed files
R=${1:-/home/claude/wt/ui}; F=/home/claude/refs; cat > $R/tsconfig.zz-check.json <<J
{ "extends": "./tsconfig.json", "compilerOptions": { "noEmit": true, "incremental": false, "skipLibCheck": true, "rootDir": "/", "typeRoots": ["$F/dt/types"], "types": ["node"], "baseUrl": ".", "paths": {
  "@clack/prompts": ["$F/clack/packages/prompts/src/index.ts"], "@clack/core": ["$F/clack/packages/core/src/index.ts"], "commander": ["$F/commander/typings/index.d.ts"], "ora": ["$F/ora/index.d.ts"], "handlebars": ["$F/handlebars/types/index.d.ts"], "fs-extra": ["$F/dt/types/fs-extra/index.d.ts"], "jsonfile": ["$F/dt/types/jsonfile/index.d.ts"], "cli-progress": ["$F/dt/types/cli-progress/index.d.ts"], "qrcode": ["$F/dt/types/qrcode/index.d.ts"], "@anthropic-ai/sdk": ["$F/anthropic/src/index.ts"], "@anthropic-ai/sdk/*": ["$F/anthropic/src/*"], "undici-types": ["/home/claude/shim/node_modules/undici-types"], "undici-types/*": ["/home/claude/shim/node_modules/undici-types/*"], "zod": ["/home/claude/shim/node_modules/zod"], "picocolors": ["/home/claude/shim/node_modules/picocolors"] } } }
J
cd $R; node $F/ts59/lib/tsc.js -p tsconfig.zz-check.json 2>&1 | grep -E "^src|^tests" | head -${LINES_MAX:-15}; rm -f tsconfig.zz-check.json
B=$(git diff --name-only origin/main...HEAD -- src tests; git diff --name-only -- src tests); [ -n "$B" ] && node node_modules/prettier/bin/prettier.cjs --check $(echo "$B" | sort -u | while read f; do [ -f "$f" ] && echo "$f"; done) 2>&1 | grep warn | grep -v "core/mcp.ts\|Code style"
echo "rootcheck listo"
