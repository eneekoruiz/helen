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

## Qué cambia (rama `feat/helen-base-propia`, sin fusionar)

- `web/src/server/ownStore.ts`: tercera implementación de `Store`.
  - `OwnDb`: documentos ocultos + diario en Turso por HTTP (sin dependencia nueva).
    La versión más alta gana, igual que en Recordatorios.
  - `SplitStore`: tareas/listas reales en Recordatorios; documentos ocultos y
    diario en la base de Helen. Si Recordatorios cae, `load()` abre degradado
    (puerta, claves e interruptores vivos, tareas en espera) en vez de 503.
  - `migrateHiddenDocs()`: copia idempotente, no borra nada en el origen.
- Puerta de agente (`agentDoor.ts`) envuelta con `withOwnDb()` solo si están
  `HELEN_DB_URL` y `HELEN_DB_TOKEN`; sin ellas, comportamiento actual intacto.
- `agentStore`/`serviceStore` no exigen cargar Recordatorios cuando hay base
  propia: la carga degradada la hace `SplitStore`.

## Para fusionar y encender (con el sí de Eneko)

1. Crear base Turso `helen` (región EU) y token; poner `HELEN_DB_URL` y
   `HELEN_DB_TOKEN` en Vercel (proyecto `coach`), nunca en el repo ni en chat.
2. Fusionar la rama y desplegar.
3. Ejecutar la migración una vez con su sesión (`migrateHiddenDocs`) y verificar
   conteos: documentos ocultos y entradas de diario antes/después.
4. Comprobar la puerta MCP con Recordatorios caído o simulado: `estado` responde
   degradado, no 503.
5. Rollback: quitar `HELEN_DB_URL` en Vercel. Nada se borró en Recordatorios.

Queda fuera de esta rama, a propósito: identidad propia (entrar en Helen sin la
cuenta de Recordatorios) y mover el resto de canales (`session.ts`, Telegram,
Alexa, cron) a `withOwnDb()`. La puerta de agente es la que se cayó; el resto
sigue funcionando como hoy hasta que Eneko decida el siguiente paso.

## Desacople completo (identidad y claves propias)

- Identidad del dueño en Turso (`identity.ts`): hash scrypt en el documento
  oculto `identity`, sesión sellada por Helen (`helen-owner.…`). Entrar en
  Helen ya no es entrar en Recordatorios.
- Siembra sin inventar autenticación: primer login que coincide con el par
  del entorno del servidor, o primer login correcto en Recordatorios con la
  contraseña que acaba de probar, escribe el hash en Turso una sola vez.
- Puerta de agente sin token de servicio: con base propia, la clave firmada
  por este servidor basta; el token sellado de Recordatorios, si viene, es
  solo la integración de tareas. Renovación de clave sin sesión de
  Recordatorios.
- Claves sembradas: si Turso está vacío porque Neon cayó antes de migrar, la
  primera clave de agente firmada por Helen siembra su registro una vez
  (sin `finance:request`, 90 días, versión 1). Cuando Recordatorios responda,
  la migración sobrescribe con el registro real: permisos y revocaciones.
- Documentos propios bajo el id propio del dueño (`HELEN_OWNER_ID`, por
  defecto `eneko`), nunca bajo el id de cuenta de Recordatorios.
- Canales sin navegador (Telegram, Echo, cron, bóveda) abren degradados con
  la base propia si Neon cae; las tareas quedan en espera, Helen no se cierra.
- Recordatorios queda como integración de tareas/listas y su MCP de app.
