#!/bin/bash
# repo-read.sh owner/repo path [max lines]: print a file of a checked-out-less clone
d="/home/claude/refs/res/${1//\//__}"
timeout 60 git -C "$d" show "HEAD:$2" 2>&1 | sed -E 's/<img[^>]*>//g; s/!\[[^]]*\]\([^)]*\)//g' | grep -vE '^\s*$' | cut -c1-${W:-420} | sed -n "${4:-1},${3:-80}p"
