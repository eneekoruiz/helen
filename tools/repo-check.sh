#!/bin/bash
# repo-check.sh owner/repo [...]: existence, last commit, licence and root files of public repos (read only, nothing is run)
base=/home/claude/refs/res
cd "$base" || exit 1
if [ -n "$(find . -maxdepth 1 -name '*:*')" ]; then echo "names with ':' in $base, stop"; exit 1; fi
for r in "$@"; do
  d="$base/${r//\//__}"
  if [ ! -d "$d" ]; then
    GIT_TERMINAL_PROMPT=0 GIT_LFS_SKIP_SMUDGE=1 timeout 90 git clone -q --depth 1 --filter=blob:none --no-checkout "https://github.com/$r" "$d" 2>/tmp/rc.err || { echo "## $r | FAIL $(tail -1 /tmp/rc.err | cut -c1-160)"; rm -rf "$d"; continue; }
  fi
  last=$(git -C "$d" log -1 --format='%cs %s' 2>/dev/null | cut -c1-110)
  lic=$(git -C "$d" ls-tree --name-only HEAD | grep -iE '^(licen[cs]e|copying|unlicense)' | tr '\n' ' ')
  f=$(echo $lic | awk '{print $1}')
  head=""
  [ -n "$f" ] && head=$(timeout 60 git -C "$d" show "HEAD:$f" 2>/dev/null | grep -vE '^\s*$' | head -3 | tr '\n' ' ' | tr -s ' ' | cut -c1-150)
  echo "## $r | $last | $lic| $head"
done
