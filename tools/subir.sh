#!/bin/bash
# subir.sh "<mensaje>": comprueba todo y solo entonces hace commit y sube. Nada se sube sin pasar por aquí.
cd /home/claude/wt/ui || exit 1
/home/claude/tools/webcheck.sh /home/claude/wt/ui/web > /tmp/wc.txt 2>&1; W=$?
grep -q "codificación: bien" /tmp/wc.txt || W=1; grep -q "^# fail 0" /tmp/wc.txt || W=1
/home/claude/tools/rootcheck.sh /home/claude/wt/ui > /tmp/rc.txt 2>&1; R=$?
/home/claude/tools/t-ui.sh encoding docsFacts > /tmp/enc.txt 2>&1; D=$?
if [ $W -ne 0 ] || [ $R -ne 0 ] || [ $D -ne 0 ]; then echo "NO SUBIDO"; tail -12 /tmp/wc.txt; tail -5 /tmp/rc.txt; tail -8 /tmp/enc.txt; exit 1; fi
if [ -n "$E2E" ]; then (cd /home/claude/plan/ui/harness && node build.mjs /home/claude/wt/ui/web > /tmp/hbuild.log 2>&1; timeout 240 node /opt/npm-tools/node_modules/playwright/cli.js test -c pw.config.ts 2>&1 | grep -E "passed|failed") | tee /tmp/e2e.txt; grep -q failed /tmp/e2e.txt && { echo "NO SUBIDO: pruebas de uso"; exit 1; }; fi
git add -A && git commit -qm "$1" && git push -q origin HEAD:claude/web-helen 2>&1 | grep -v remote; git log --oneline -1 | cat; echo SUBIDO
