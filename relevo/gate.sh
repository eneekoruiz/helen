#!/bin/bash
# Types, unit tests, build and browser tests of web/ in the folder given.
set -e
cd "$1/web"
(cd .. && npx vitest run tests/encoding.test.ts 2>&1 | grep -E "^\+ +\"|Tests ") 
(cd .. && npx vitest run tests/encoding.test.ts > /dev/null 2>&1)
npx tsc --noEmit
node --test "tests/**/*.test.ts" 2>&1 | grep -E "^not ok|^# (pass|fail)" 
port=$(( 4000 + RANDOM % 900 ))
npm run build > /tmp/build-$port.log 2>&1 || { tail -40 /tmp/build-$port.log; exit 1; }
setsid npx next start -p $port > /tmp/start-$port.log 2>&1 &
pid=$!
trap "set +e; kill -- -$pid 2>/dev/null" EXIT
for i in $(seq 30); do curl -s -o /dev/null http://localhost:$port && break; sleep 1; done
BASE_URL=http://localhost:$port npx playwright test --reporter=line 2>&1 | tail -30
exit ${PIPESTATUS[0]}
