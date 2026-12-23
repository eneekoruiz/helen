#!/bin/bash
# type-check src + given tests with the TypeScript available here (missing optional packages are filtered out)
cd /home/claude/helen
node_modules/typescript/bin/tsc -p . --noEmit --types node 2>&1 | grep -vE "Cannot find module '(@anthropic-ai/sdk|handlebars|ora|cli-progress|qrcode|@clack/prompts|fs-extra|commander)|TS7016" 
