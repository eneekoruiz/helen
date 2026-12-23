#!/bin/bash
cd /home/claude/helen; rm -f /tmp/all.txt
ls tests/*.test.ts | xargs -n1 basename -s .test.ts | xargs -P 2 -I{} sh -c 'TAIL=1 timeout 170 /home/claude/tools/t.sh {} >> /tmp/all.txt 2>&1 || true'
