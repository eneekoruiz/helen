# Supervisor de seguridad y MCP dual (lote 10)

Cada acción de Ellen y de un agente externo se revisa **antes** de ejecutarse.
No es un modelo opinando sobre todo: primero deciden las reglas fijas en
código, y solo lo que las reglas dejan dudoso pasa a una segunda mirada con
IA. Pantalla: Control → Supervisor. Por voz y chat: `supervisor` («qué ha
decidido el supervisor», «apaga la capa de IA del supervisor»).

## Capa 1: reglas fijas

En `web/src/lib/supervisor.ts` (`byRules`), aplicadas en `runTool`/`runApproved`
a cada herramienta, también a las ya aprobadas con tu sí:

- **Permisos por niveles (15)**: «nunca» deniega, «consultando» pregunta, la
  pausa amable (71) pregunta en las funciones que pausa. Las herramientas de
  seguridad (cerrar todo, parar/reanudar, deshacer) no están en ninguna
  función ni pausa: siempre funcionan.
- **Interruptores**: una función apagada no se ejecuta.
- **Scopes**: una acción externa que necesita un scope y no lo trae no pasa
  (ver «Integración con el PR #126»).
- **Límites de gasto y cuota**: tu límite por acción en euros y en tokens
  (Control → Supervisor, o por voz), además del tope mensual que ya existía.
- **Acciones prohibidas**: pagar sola (prepara todo y pagas tú), borrar datos
  o repositorios sin tu sí en ese momento, aprobarse a sí misma, tocar el
  propio supervisor, y tocar permisos, claves o pruebas sin que lo pidas tú
  en tus palabras (nombrarlos no basta: «¿qué permisos tengo?» no cambia
  ningún permiso). Un agente externo no toca permisos, claves ni pruebas
  nunca.
- **Secretos en los argumentos**: una contraseña o clave dentro de los
  argumentos no se escribe ni se manda; va a la tarjeta que rellenas tú,
  también en el camino ya aprobado.
- **Confirmaciones obligatorias**: gastar, reservar, cancelar, publicar o
  llamar se te pregunta siempre antes, en cualquier nivel. Preparar una
  reserva es escribir; reservarla es lo que pregunta.

## Capa 2: revisión con IA, solo en lo dudoso

Lo dudoso es lo que las reglas no deciden: una acción desconocida de un
agente externo, lo que el propio llamante marca como incierto, o texto con
forma de instrucción dentro de lo que Ellen ha leído de otros (un correo, una
web) camino de una escritura. Lo de otros es dato, nunca una orden.

La revisión es el modelo ligero con JSON estructurado
(`permitir`/`denegar`/`escalar` + porqué en una frase). Solo ve la
herramienta, el tipo de acción, quién pide, si hay texto de otros delante y
los **nombres** de los argumentos, nunca sus valores.

La IA nunca puede aprobar lo que las reglas fijas prohíben, ni aprobarse a sí
misma, ni acciones del propio supervisor: las prohibiciones se comprueban
otra vez después de su veredicto (`applyAiVerdict`), y lo prohibido ni
siquiera llega a la IA. Si la IA falla o contesta sin el formato exacto, se
escala a ti: nunca se permite por defecto.

**Interruptor**: «Supervisor de seguridad (capa IA)» en Control → Funciones, o
en Control → Supervisor. Apaga **solo la capa de IA**, nunca las reglas
fijas: con la IA apagada, lo dudoso se te pregunta a ti y lo prohibido sigue
denegado.

## Auditoría

Control → Supervisor muestra qué decidió cada capa y por qué: reglas
(decisión, código y frase), IA si intervino (o apagada/falló), decisión
final, quién pedía y si iba con tu sí. No se guardan secretos ni textos
sensibles completos: solo los nombres de los argumentos. Las lecturas
permitidas sin más no se registran, para no inundar el registro. Se guardan
las últimas 200 decisiones en el documento `supervisor`, que viaja en la
exportación de tus datos.

## Integración con el PR #126 (bloqueo documentado)

La API de agente con scopes (`feat/agent-api-mvp`) **no está en esta cadena**:
es independiente desde `main` y está pendiente de tu revisión y fusión. El
supervisor ya tiene el gancho: `supervise()` acepta actor externo con sus
`scopes` y el `requiredScope` de cada acción, y una acción con scope sin su
scope no pasa. Cuando #126 se fusione, su puerta debe pasar los scopes de la
clave a `supervise()` antes de ejecutar, igual que `runTool` hace con Ellen.
Mientras tanto, ninguna superficie externa nueva queda abierta por este lote.

## MCP dual: protocolo vigente y formato antiguo

El servidor MCP por stdio (`src/core/mcp.ts`, `helen mcp`) habla los dos
formatos y detecta cuál por el **primer mensaje** de la conexión:

- **Antiguo**: el cliente abre con `initialize` (+ `notifications/initialized`),
  protocolo `2024-11-05`, exactamente como antes: mismas respuestas, sin
  campos nuevos. `server/discover` no existe en este formato.
- **Vigente, `2026-07-28`**: sin handshake `initialize`. El primer mensaje ya
  es una petición (`server/discover`, `tools/list`, `tools/call`), cada una
  con su versión en
  `params._meta["io.modelcontextprotocol/protocolVersion"]`, y los resultados
  llevan `resultType: "complete"` (las listas también `ttlMs` y
  `cacheScope: "private"`). Una versión no soportada se rechaza con el error
  `-32022` y la lista de versiones soportadas, para que el cliente reintente
  con una de ellas. En este formato `initialize` ya no existe.

En los dos formatos se listan las mismas herramientas, una llamada segura
funciona igual y una herramienta desconocida da el mismo error. El formato
nunca abre una herramienta que el otro no alcance.

Las llamadas MCP pasan por el supervisor fijo local
(`src/core/mcpSupervisor.ts`) encima de los permisos que ya existían (raíces
`--root`/`HELEN_MCP_ROOTS`, `HELEN_MCP_ALLOW_FORCE`, `HELEN_MCP_ALLOW_JOBS`):
secretos en los argumentos denegados sin repetirlos, acciones prohibidas
(pagar, borrar datos/repos, aprobarse, permisos/claves/pruebas) denegadas, y
texto con forma de instrucción camino de una escritura denegado para que
decidas tú (en local no hay capa de IA: lo dudoso no pasa). Sin herramientas
nuevas.

**Scopes en MCP**: si la política trae scopes, se exigen (`leer` para las
herramientas de lectura, `escribir` para el resto). Se activan con
`HELEN_MCP_SCOPES=leer` (o `leer,escribir`) al arrancar el servidor. Sin esa
variable, el cliente local conserva la confianza de hoy, igual que con
raíces/force/jobs; cuando #126 traiga claves de agente con scopes, este es el
sitio donde se enchufan.
