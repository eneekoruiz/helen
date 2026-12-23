# Herramientas para trabajar en Helen sin instalar nada

Sirven en una máquina sin acceso a npm, con TypeScript, Playwright y esbuild en `/opt/npm-tools/node_modules`. Los guiones esperan estas rutas:

- `tools/` en `/home/claude/tools`
- `harness/` en `/home/claude/plan/ui/harness`, con `node_modules` enlazado a los módulos disponibles (React, zod, lucide y demás; lo que falte se sustituye en `shims/`)
- `gestor/` en `/home/claude/plan/gestor`

## Uso

- `tools/webcheck.sh <ruta absoluta de web>`: tipos, pruebas y codificación.
- `tools/ver.sh`: compila y levanta 4310 (datos inventados) y 4320 (servidor real en demo).
- E2E: `cd /home/claude/plan/ui/harness && node /opt/npm-tools/node_modules/playwright/cli.js test -c pw.config.ts`.
- Una prueba suelta, desde `web/`: `TZ=UTC WEB=$PWD node --import /home/claude/plan/ui/harness/hooks.mjs --test tests/x.test.ts`.
- Fotos: `BASE=http://localhost:4320 node shot.mjs nombre / "" phone light`.
- `tools/subir.sh "mensaje"`: comprueba, confirma y sube a `claude/web-helen`. Con `E2E=1` pasa también el navegador.
- `gestor/chat.patch`: el enganche de contraseñas en `web/src/server/chat.ts`, con sus pruebas.
- `frases/`: conversaciones inventadas de personas distintas y lo que debería hacer Helen con cada una.

Si hay red, `npm ci` en la raíz y en `web/` y los comandos de siempre valen igual.
