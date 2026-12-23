#!/bin/bash
# run test files of the helen repo with the local stand-in: t.sh name [name...]
cd /home/claude/wt/ui
rc=0
for t in "$@"; do node --import /opt/npm-tools/node_modules/tsx/dist/esm/index.mjs /home/claude/shim/run.mjs tests/$t.test.ts ${FILTER:+"$FILTER"} 2>&1 | tail -${TAIL:-40}; [ ${PIPESTATUS[0]} -eq 0 ] || rc=1; done
exit $rc
