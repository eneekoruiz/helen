# Este ordenador y Helen en la web

El ordenador llama a tu web (`POST /api/pc`) con la sesión propia de Helen que guarda en privado, cuenta cómo van tus IAs y hace lo que le pidas, dentro de lo que permitas aquí. Nada escucha desde internet. Detalle del PC de casa en [PC-CASA.md](PC-CASA.md).

## En cada ordenador

Instala y escribe una sola cosa:

```powershell
git pull; npm ci; npm run build; npm link
helen conectar
```

Te pide el código de la web o tu cuenta de Helen (una vez); Recordatorios no interviene, el nombre del equipo, si lo dejas siempre encendido y si Helen puede hacer «todo lo de la lista» o «solo mirar». Encuentra `ai-ecosystem` y tus proyectos, deja el arranque automático puesto y en marcha, y ofrece «Oye Helen». Repítelo para cambiar respuestas, o sin preguntas: `helen conectar --todo --nombre "PC de casa" --siempre --si`. Cambiar solo los permisos: `helen assistant cloud control todo` (o `nada`).

## Paso a paso, si prefieres


```powershell
helen assistant cloud connect https://mi-coach-nutricional.vercel.app --tareas --archivos --control todo
helen assistant cloud name "PC de casa" --siempre     # --siempre solo en el que no se apaga
helen assistant cloud share                            # carpeta común, con Syncthing
helen assistant serve
```

Sin `--tareas`, `--archivos` o `--control` no se permite nada de eso. `--control` admite una lista (`open,volume,media,lock,screenshot,notify,sleep,shutdown,wake,power,terminal`) o `todo`. `power` es el ritmo del procesador: sin él, el ordenador no baja el ruido de noche. `helen assistant service` imprime cómo arrancarlo al iniciar sesión. `cloud status` y `cloud disconnect` hacen lo que dicen.

## Qué sale del ordenador

- Nombre, tipo (por la batería), carga de CPU y memoria, dirección de la tarjeta de red (para poder encenderlo).
- La cola de Orca, las últimas conversaciones de Claude Code, Codex y Antigravity (lo último que pediste y respondieron, si te preguntan o te piden permiso y qué les queda por hacer, recortado y sin claves) y las cuotas.
- Si `gh` tiene sesión: CI de la rama principal, PR abiertas y alertas de tus repos con actividad en 30 días (cada 15 minutos).
- Archivos: solo el que pidas, solo a tu chat privado de Telegram o a la carpeta común. Nunca ocultos, claves ni `.env`. Se busca en Escritorio, Documentos, Descargas y proyectos.
- Las capturas de pantalla van a tu Telegram, no a la web.

Con la nube conectada, `serve` no sondea Telegram: lo lleva la web. `helen ask` y `helen chat` preguntan a la web y solo contestan en local si la web seguro que no ha hecho nada.

## Carpeta común

`~/Helen/Compartido`, y ninguna otra. Si falta Syncthing: `winget install Syncthing.Syncthing`, ejecuta `syncthing` una vez y repite `cloud share`.

## «Oye Helen» (solo Windows)

```powershell
helen assistant oye test        # escucha 30 segundos y enseña lo que oye
helen assistant oye install     # desde que inicias sesión
helen assistant oye stop | start | uninstall
```

Reconocimiento sin conexión de Windows con una lista cerrada de frases; el audio no sale del equipo ni se guarda. Al oírte abre la web en una ventana propia de Edge o Chrome ya escuchando. La primera vez hay que permitirle el micrófono a la web. Si salta solo, súbele el umbral: `--umbral 0.7` (al instalar); si no te oye, bájalo.

## Antigravity

La cola de Orca no puede lanzarlo sin ventana. Helen deja el encargo en el portapapeles y en `~/.helen/encargos/` para que lo pegues.

Para que un equipo pueda mandarte archivos o capturas necesita tu bot en ese equipo: la variable `HELEN_TELEGRAM_TOKEN` y `helen assistant telegram allow <tu chat id>`.

## El navegador (gestiones en webs)

Si en el equipo está Claude Code (o Codex), Helen puede rellenar webs en una ventana visible con un perfil propio de Edge: por ejemplo, el carro de Mercadona. El agente solo tiene el navegador (Playwright MCP): ni terminal, ni archivos, ni tus otras conexiones. Un encargo cada vez, con 10 minutos como máximo.

Sus reglas (`templates/navegador/`) le prohíben pagar, tramitar, enviar, publicar, borrar, aceptar condiciones, crear cuentas y escribir contraseñas. Además, en ese navegador los botones de pagar, tramitar o confirmar una compra no hacen nada, decida lo que decida el modelo: paga tú desde tu navegador o tu móvil. Lo demás son instrucciones al modelo, no un bloqueo: revisa lo que deja hecho.

La primera vez te dejará la ventana abierta para que inicies sesión tú; ciérrala y vuelve a pedirlo. Hace falta haber iniciado sesión en `claude` (o `codex login`).
