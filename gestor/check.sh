#!/bin/bash
# webcheck.sh <web dir>: what the CI would say, as far as this machine can tell. TypeScript 5.9.3 like the lock.
WEB=${1:-/home/claude/wt/gestor/web}; H=/home/claude/plan/gestor/harness; cd $H; rc=0
python3 - "$WEB" <<'P'
import json,sys
w=sys.argv[1]; H='/home/claude/plan/gestor/harness'; T='/home/claude/refs/types/node_modules'
c={"extends":f"{w}/tsconfig.json","compilerOptions":{"noEmit":True,"incremental":False,"plugins":[],"baseUrl":w,"skipLibCheck":True,"preserveSymlinks":True,"typeRoots":[f"{T}/@types"],"types":["node","react","react-dom"],
 "paths":{"@/*":["src/*"],"next/link":[f"{H}/shims/link.tsx"],"next/navigation":[f"{H}/shims/navigation.ts"],"next/dynamic":[f"{H}/shims/dynamic.tsx"],"next/server":[f"{H}/shims/next-server.d.mts"],"next/font/local":[f"{H}/shims/localfont.ts"],"next":[f"{H}/shims/next.d.ts"],"sonner":[f"{H}/shims/sonner.tsx"],"@sentry/nextjs":[f"{H}/shims/sentry.ts"],"lucide-react":[f"{H}/shims/lucide.d.ts"],"@playwright/test":["/home/claude/shim/node_modules/@playwright/test"],"zod":["/home/claude/shim/node_modules/zod"],"react":[f"{T}/@types/react"],"react/jsx-runtime":[f"{T}/@types/react/jsx-runtime"],"react-dom/client":[f"{T}/@types/react-dom/client"],"csstype":[f"{T}/csstype"]}},
 "include":[f"{w}/src/**/*.ts",f"{w}/src/**/*.tsx",f"{w}/tests/**/*.ts",f"{H}/css.d.ts"],"exclude":[f"{w}/src/app/sw.ts"]}
json.dump(c,open(f"{H}/tsconfig.check.json","w"),indent=1)
P
echo "== tipos (5.9.3)"; node /home/claude/refs/ts59/lib/tsc.js -p tsconfig.check.json 2>&1 | grep -v "^ " | head -${LINES_MAX:-25}; [ ${PIPESTATUS[0]} -eq 0 ] || rc=1
echo "== pruebas"; (cd $WEB && TZ=UTC node --import $H/hooks.mjs --test "tests/**/*.test.ts" 2>&1 | grep -E "^not ok|^# (pass|fail)|^\s+(error|location):" | head -30)
(cd $WEB/.. && node -e "
const fs=require('fs'),path=require('path');const bad=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(['.git','.helen','.npm-cache','dist','node_modules'].includes(e.name))continue;const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(e.isFile()&&(e.name.startsWith('.')||/\.(json|md|rc|sh|tsx?|ya?ml)\$/.test(e.name))){const c=fs.readFileSync(p,'utf8');if(/[\u00C2\u00C3]|\u00E2[\u0080-\u00BF]|\uFFFD/.test(c)||/\p{L}\?\p{L}/u.test(c.replace(/https?:\/\/\S+/g,'')))bad.push(p)}}};walk('.');console.log('== codificación:',bad.length?bad:'bien')")
exit $rc
