#!/bin/bash
cd /home/claude/wt/ui; rm -f /tmp/all-ui.txt
ls tests/*.test.ts | xargs -n1 basename -s .test.ts | xargs -P 2 -I{} sh -c 'TAIL=1 timeout 170 /home/claude/tools/t-ui.sh {} >> /tmp/all-ui.txt 2>&1 || true'
