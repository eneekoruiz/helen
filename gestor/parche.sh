#!/bin/bash
# Separa el enganche de chat.ts (y sus pruebas) de lo que va en la rama: deja la rama sin él y el parche al día.
set -e
cd /home/claude/wt/gestor
FULL=$(mktemp); cp web/tests/gestor.test.ts "$FULL"
python3 - <<'P'
import re
p='/home/claude/wt/gestor/web/tests/gestor.test.ts'; s=open(p,encoding='utf-8').read()
i=s.index("const turn = async (request: Partial<ChatRequest>"); s=s[:i].rstrip()+"\n"
s=s.replace("import type { Card, Channel, ChatEvent, ChatRequest, HelenState, Turn }","import type { Card, Channel, HelenState, Turn }").replace("import { talk } from '../src/server/chat.ts';\n","").replace("import { all, call, NOW, read, say, token, World }","import { NOW, token, World }")
open(p,'w',encoding='utf-8').write(s)
P
cp web/src/server/chat.ts /tmp/chat-full.ts; git checkout -q -- web/src/server/chat.ts
git add web/tests/gestor.test.ts
cp "$FULL" web/tests/gestor.test.ts; cp /tmp/chat-full.ts web/src/server/chat.ts
git diff -- web/src/server/chat.ts web/tests/gestor.test.ts > /home/claude/plan/gestor/chat.patch
git checkout -q -- web/tests/gestor.test.ts web/src/server/chat.ts
git apply --check /home/claude/plan/gestor/chat.patch && echo "parche al día: $(wc -l < /home/claude/plan/gestor/chat.patch) líneas"
