#!/bin/bash
# equipo.sh <nombre> <puerto falso> <puerto real>: copia de trabajo y banco de pruebas propios para un agente
N=$1; A=$2; B=$3; W=/home/claude/wt/$N; P=/home/claude/plan/$N; UI=/home/claude/plan/ui/harness
[ -d $W ] || (cd /home/claude/wt/ui && git worktree add -q -b claude/$N $W ${BASE_REF:-HEAD})
[ -e $W/node_modules ] || ln -s /home/claude/shim/node_modules $W/node_modules
mkdir -p $P/harness && (cd $UI && tar cf - --exclude='*.png' --exclude='*.log' --exclude=./out --exclude=./results --exclude=./node_modules .) | tar xf - -C $P/harness
ln -sfn /home/claude/shim/node_modules $P/harness/node_modules
cd $P/harness && for f in $(grep -rlE "/home/claude/plan/ui|/home/claude/wt/ui|4310|4320" --include=*.mjs --include=*.ts --include=*.tsx --include=*.sh --include=*.json . --exclude-dir=node_modules); do sed -i "s#/home/claude/plan/ui#$P#g; s#/home/claude/wt/ui#$W#g; s#4310#$A#g; s#4320#$B#g" $f; done
sed "s#/home/claude/plan/ui/harness#$P/harness#g; s#/home/claude/wt/ui#$W#g" /home/claude/tools/webcheck.sh > $P/check.sh; chmod +x $P/check.sh
cat > $P/ver.sh <<V
#!/bin/bash
# Compila y levanta las dos vistas: $A con datos inventados (para e2e), $B con el servidor de verdad en modo demo (para mirar pantallas)
cd $P/harness; for pid in \$(lsof -t -nP -iTCP:$A -iTCP:$B -sTCP:LISTEN 2>/dev/null); do [ "\$(readlink /proc/\$pid/cwd)" = "\$PWD" ] && kill "\$pid"; done; sleep 0.5
node build.mjs $W/web || exit 1
(WEB=$W/web PORT=$A nohup node server.mjs > server.log 2>&1 &)
(WEB=$W/web PORT=$B nohup node --import /opt/npm-tools/node_modules/tsx/dist/esm/index.mjs --import ./hooks.mjs real.mjs > real.log 2>&1 &)
sleep 3; curl -s -o /dev/null -w '$A %{http_code}\n' http://localhost:$A/; curl -s -o /dev/null -w '$B %{http_code}\n' http://localhost:$B/
V
chmod +x $P/ver.sh; echo "listo $N: $W · $P"
