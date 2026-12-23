#!/bin/bash
# rebuild + several shots; each arg: name|path|test|device|scheme|steps
cd /home/claude/plan/ui/harness; node build.mjs >/dev/null || exit 1
for a in "$@"; do IFS='|' read -r n p t d s st <<< "$a"; node shot.mjs "$n" "$p" "$t" "${d:-phone}" "${s:-light}" "$st"; done
