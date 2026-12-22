# Este ordenador y Helen en la web

El ordenador llama a tu web (`POST /api/pc`) con la sesión de Recordatorios que Helen ya guarda, cuenta cómo van tus IAs y hace lo que le pidas, dentro de lo que permitas aquí. Nada escucha desde internet.

## En cada ordenador

```powershell
helen assistant cloud connect https://mi-coach-nutricional.vercel.app --tareas --archivos --control todo
helen assistant cloud name "PC de casa" --siempre     # --siempre solo en el que no se apaga
helen assistant cloud share                            # carpeta común, con Syncthing
helen assistant serve
```

Sin `--tareas`, `--archivos` o `--control` no se permite nada de eso. `--control` admite una lista (`open,volume,media,lock,screenshot,notify,sleep,shutdown,wake`) o `todo`. `helen assistant service` imprime cómo arrancarlo al iniciar sesión. `cloud status` y `cloud disconnect` hacen lo que dicen.

## Qué sale del ordenador

- Nombre, tipo (por la batería), carga de CPU y memoria, dirección de la tarjeta de red (para poder encenderlo).
- La cola de Orca, las últimas conversaciones de Claude Code, Codex y Antigravity (lo último que pediste y respondieron, recortado y sin claves) y las cuotas.
- Si `gh` tiene sesión: CI de la rama principal, PR abiertas y alertas de tus repos con actividad en 30 días (cada 15 minutos).
- Archivos: solo el que pidas, solo a tu chat privado de Telegram o a la carpeta común. Nunca ocultos, claves ni `.env`. Se busca en Escritorio, Documentos, Descargas y proyectos.
- Las capturas de pantalla van a tu Telegram, no a la web.

Con la nube conectada, `serve` no sondea Telegram: lo lleva la web. `helen ask`, `helen chat` y el WhatsApp propio preguntan a la web y solo contestan en local si la web seguro que no ha hecho nada.

## Carpeta común

`~/Helen/Compartido`, y ninguna otra. Si falta Syncthing: `winget install Syncthing.Syncthing`, ejecuta `syncthing` una vez y repite `cloud share`.
