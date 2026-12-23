#!/bin/bash
# ver.sh: compila lo mío y levanta 4310 (datos inventados, para las pruebas de uso) y 4320 (servidor de verdad en modo demo)
cd /home/claude/plan/ui/harness; for pid in $(lsof -t -nP -iTCP:4310 -iTCP:4320 -sTCP:LISTEN 2>/dev/null); do [ "$(readlink /proc/$pid/cwd)" = "$PWD" ] && kill "$pid"; done; sleep 0.5
node build.mjs /home/claude/wt/ui/web || exit 1
(WEB=/home/claude/wt/ui/web nohup node server.mjs > server.log 2>&1 &)
(WEB=/home/claude/wt/ui/web PORT=4320 nohup node --import /opt/npm-tools/node_modules/tsx/dist/esm/index.mjs --import ./hooks.mjs real.mjs > real.log 2>&1 &)
sleep 4; curl -s -o /dev/null -w '4310 %{http_code} ' http://localhost:4310/; curl -s -o /dev/null -w '4320 %{http_code}\n' http://localhost:4320/
