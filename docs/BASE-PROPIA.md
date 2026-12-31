# Base de datos propia de Helen (desacople de Recordatorios/Neon)

## Por qué

Helen era una app separada, pero su identidad, claves, interruptores, «parar todo»,
memoria, chat y diario vivían como documentos ocultos (`user_preferences_helen_*`)
en la cuenta de Recordatorios, cuya base es Neon. Neon agotó su transferencia
gratuita (5 GB/mes) y eso tumbó la puerta MCP entera, no solo las tareas.

La intención de Eneko: Helen **conectada** a Recordatorios, no viviendo dentro.

## Elección: Turso (libSQL/SQLite), verificado el 2026-12-29

| Opción | Gratis | El muro que muerde | Encaje |
|---|---|---|---|
| **Turso** | 100 bases, 5 GB, 500 M filas leídas/mes, 10 M escritas/mes, PITR 1 día, sin tarjeta | Bloquea al superar cualquier límite (margen enorme para documentos pequeños) | HTTP desde Vercel, sin dependencia nueva, SQLite portable |
| Cloudflare D1 | 5 GB, 5 M lecturas/día, 100 k escritas/día, 500 MB/base | Exige Workers (binding); Helen vive en Vercel, haría falta un Worker proxy | Bueno si Helen se mudara a Cloudflare; hoy añade una pieza |
| Neon | 1 GB/proyecto, 100 CU-h/mes, 5 GB egress/mes | El egress: es el que ya nos tumbó | Mismo muro, otra cuenta |
| Supabase | 500 MB, 5 GB egress, 2 proyectos | Pausa tras 1 semana sin uso + egress; su cuota ya nos limitó | Mismo muro |
| Upstash Redis | 250 MB, 500 k comandos/mes | Comandos: el polling de Helen lo agota | Caché, no base de documentos |

Helen guarda documentos JSON pequeños y un diario: lecturas/escrituras por filas
con índices le sobran; lo que no puede tener es medidor de egress ni pausa por
inactividad. Además SQLite se exporta a un archivo: salir de Turso es copiar un
fichero, no una migración.

## Qué va en cada sitio

- **Recordatorios:** sus tareas y listas, y las herramientas de esa app. Es una
  integración: puede faltar.
- **Base de Helen:** todo lo suyo (`user_preferences_helen_*`: identidad, claves,
  interruptores, «parar todo», memoria, conversación…) y el diario.
- El código está en `web/src/server/ownStore.ts`: `OwnDb` habla con Turso por HTTP,
  sin dependencia nueva, y `SplitStore` reparte cada cosa a su sitio. Los
  documentos van a nombre de `HELEN_OWNER_ID` (`eneko` si no se dice otra cosa),
  no del id de la cuenta de Recordatorios.
- La versión más alta gana, como en Recordatorios. Si dos escriben el mismo
  documento a la vez, el segundo se rehace sobre lo que dejó el primero.
- Con Recordatorios caído, Helen abre igual (puerta, claves, interruptores,
  memoria) y las tareas quedan en espera. Como entonces no se ve ninguna, no se da
  ninguna por borrada: no se quita nada del iPhone y ninguna copia sin tareas ocupa
  el sitio de una buena.
- **Cuando Recordatorios vuelve**, lo que había allí y lo que se escribió aquí
  mientras no contestaba se junta (`web/src/server/join.ts`): las listas se suman
  sin repetir y, si los dos dicen algo de lo mismo, vale lo último, salvo que solo
  sea el valor de fábrica de un documento recién nacido. No se pierde nada de
  ninguno, da igual cuál tenga la versión más alta. Una clave sembrada pasa a
  poder lo que podía la de verdad, y si esa clave ya la habías quitado, deja de
  valer. Pasa una vez por documento (`had` guarda hasta qué versión se ha leído),
  así que lo que quites después no vuelve. Lo que esté cifrado con una llave que
  este servidor no tiene espera a que escribas tu código.
- El reloj de Vercel (`/api/avisos`, cada 15 minutos) funciona con la base propia
  aunque falte la cuenta de Recordatorios: lo que calienta se apaga, y suenan los
  temporizadores y las alarmas.

## Encenderla

| Variable en Vercel | Para qué |
|---|---|
| `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` | Las pone la integración de Turso. `HELEN_DB_URL` y `HELEN_DB_TOKEN` valen igual y mandan si están |
| `HELEN_OWNER_EMAIL` | De quién es esta Helen. Si falta, vale `RECORDATORIOS_EMAIL`. **Sin ninguna de las dos no entra nadie** |
| `HELEN_OWNER_PASSWORD` | Opcional. Una contraseña solo para Helen, distinta de la de Recordatorios. Mientras esté puesta manda ella: si la cambias en Vercel, cambia aquí |
| `HELEN_FIRST_KEY` | Opcional. El id de la única clave de agente que puede entrar en una base recién creada |

Para volver atrás basta con quitar las de Turso: en Recordatorios no se borra nada.
Lo escrito desde entonces se queda en la base propia y se junta el día que las pongas otra vez.

## Quién entra

Cualquiera puede abrirse una cuenta en Recordatorios, así que tener una no
demuestra nada. Quién es el dueño solo lo dice el servidor, con esas variables.

- **Con contraseña.** La puerta es de Helen: primero mira su propia identidad
  y Recordatorios solo es integración de tareas. El hash (scrypt) del documento
  `identity` se siembra solo desde una prueba que ya es suya: una contraseña que
  Recordatorios acaba de aceptar (con código si lo pide), o una sesión de Helen
  ya abierta, en Ajustes → Cuenta → «Guardar mi contraseña de Helen». La puerta
  nunca siembra desde una contraseña sin verificar: con Recordatorios caído,
  eso dejaría que cualquiera la reclamara. Si aún no está sembrada y
  Recordatorios no responde, la puerta lo dice tal cual y manda a Ajustes,
  en vez de culpar a la contraseña.
- **Con la sesión de Recordatorios de otra app.** Vale cuando Recordatorios la da
  por buena. Si no contesta, no se abre nada.
- **Con un ordenador.** `helen conectar` entra por la misma puerta que la web, con
  el código de Control o con tu correo y contraseña (y el segundo paso, si la cuenta
  lo pide), y guarda una sesión de Helen que sigue valiendo con Recordatorios caído.
- **Con una clave de agente.** Vale la que esté en la lista de Helen. Una que no
  está se quitó, y no vuelve sola: ni con «Bloquéalo todo» levantado ni con la
  lista vacía. La única excepción es una base sin estrenar, donde entra la que
  nombre `HELEN_FIRST_KEY`, por 90 días y sin `finance:request`.
- **Los canales sin navegador** (Telegram, Echo, avisos, bóveda) usan la cuenta
  del servidor y siguen con la base propia si Recordatorios cae.

## Lo que había en Recordatorios

La primera vez que Recordatorios contesta, sus documentos ocultos se copian solos
a la base de Helen: gana la versión más alta y en el origen no se borra nada.
