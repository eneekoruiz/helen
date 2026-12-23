#!/bin/bash
# ci.sh <branch-or-sha> [job name] : waits for the job and prints its verdict, with the interesting tail when it fails
SHA=$(gh api "repos/eneekoruiz/helen/commits/$1" --jq .sha); JOB=${2:-Web}
for i in $(seq 1 ${TRIES:-22}); do R=$(gh api "repos/eneekoruiz/helen/commits/$SHA/check-runs?per_page=50" --jq ".check_runs[] | select(.name==\"$JOB\") | \"\(.status) \(.conclusion) \(.id)\"" 2>/dev/null | head -1); [[ "$R" == completed* ]] && break; sleep 12; done
echo "$JOB ${SHA:0:7}: $R"; [[ "$R" == *success* ]] || gh api "repos/eneekoruiz/helen/actions/jobs/$(echo "$R" | awk '{print $3}')/logs" 2>/dev/null | sed 's/^[0-9T:.Z-]* //' | grep -vE "^##\[(group|endgroup)|npm warn|git config|^\s*$|✔" | grep -nE "error|Error|fail|✘|Expected|Received|warn" -A6 | head -${LINES_MAX:-60}
gh api "repos/eneekoruiz/helen/commits/$SHA/status" --jq '.statuses[0] | "Vercel: \(.state) \(.target_url)"' 2>/dev/null
