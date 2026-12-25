#!/bin/bash
# Waits for GitHub's checks of a branch: ci.sh <repo> <branch> [seconds]. Prints what is left and what failed.
sha=$(gh api "repos/eneekoruiz/$1/commits/${2//\//%2F}" --jq .sha)
end=$(( $(date +%s) + ${3:-540} ))
while :; do
  r=$(gh api "repos/eneekoruiz/$1/commits/$sha/check-runs?per_page=100" --jq '[.check_runs[] | {n:.name,s:.status,c:.conclusion}] | {total: length, left: (map(select(.s!="completed"))|map(.n)), bad: (map(select(.c!=null and .c!="success" and .c!="skipped" and .c!="neutral"))|map(.n))}' 2>/dev/null)
  case "$r" in *'"left":[]'*) case "$r" in *'"total":0'*|*'"total":1,'*) ;; *) break;; esac;; esac
  [ $(date +%s) -ge $end ] && break
  sleep 12
done
echo "${sha:0:7} $r"
