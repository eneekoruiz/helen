#!/bin/bash
# Compila y levanta las dos vistas: 4315 con datos inventados (para e2e), 4325 con el servidor de verdad en modo demo (para mirar pantallas)
cd /home/claude/plan/gestor/harness; for pid in $(lsof -t -nP -iTCP:4315 -iTCP:4325 -sTCP:LISTEN 2>/dev/null); do [ "$(readlink /proc/$pid/cwd)" = "$PWD" ] && kill "$pid"; done; sleep 0.5
node build.mjs /home/claude/wt/gestor/web || exit 1
(WEB=/home/claude/wt/gestor/web PORT=4315 nohup node server.mjs > server.log 2>&1 &)
(WEB=/home/claude/wt/gestor/web PORT=4325 nohup node --import /opt/npm-tools/node_modules/tsx/dist/esm/index.mjs --import ./hooks.mjs real.mjs > real.log 2>&1 &)
sleep 3; curl -s -o /dev/null -w '4315 %{http_code}\n' http://localhost:4315/; curl -s -o /dev/null -w '4325 %{http_code}\n' http://localhost:4325/
