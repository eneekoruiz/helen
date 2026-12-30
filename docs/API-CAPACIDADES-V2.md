# API de capacidades v2 (`/api/agent/v2`)

La pantalla sigue siendo el panel de control. Esta API es la superficie para que un
agente externo (Muse) lea y ejecute lo local sin pasar por el navegador. Muse no
la usa a pelo: entra por MCP (`POST /api/mcp`), que acaba en estas mismas rutas con
los mismos permisos. Cómo se conecta y qué gana, en [`MUSE.md`](MUSE.md).

## Todas las puertas

Todas cuelgan de `/api/agent/v2`.

| Puerta | Qué hace | Permiso | Riesgo |
|---|---|---|---|
| `POST /keys/renew` | Autorrenovar la propia clave de agente: mismos scopes o menos, sin ampliar presupuesto ni caducidad; la anterior se revoca al confirmar la nueva | `keys:renew` | lo hace |
| `GET /capabilities` | Ver capacidades y niveles de riesgo | `capabilities:read` | mira |
| `GET /health` | Salud de la API, adaptadores, cola y estado de conexión Echo (skill Custom) y Contras con el paso exacto (`conexiones`) | `capabilities:read` | mira |
| `GET /reminders` | Leer recordatorios con listas, secciones, ciclos y etiquetas | `reminders:read` | mira |
| `POST /reminders` | Crear un recordatorio (con etiqueta #lo_hace_helen si es para la IA) | `reminders:write` | lo hace |
| `PATCH /reminders/{id}` | Cambiar un recordatorio sin perder campos de la app | `reminders:write` | lo hace |
| `POST /reminders/{id}/complete` | Completar o reabrir un recordatorio | `reminders:write` | lo hace |
| `DELETE /reminders/{id}` | Borrar un recordatorio: solo se propone, lo aprueba Eneko | `reminders:write` | espera su sí |
| `GET /jobs` | Cola de trabajos #lo_hace_helen que vencen | `jobs:read` | mira |
| `POST /jobs/{id}/claim` | Reclamar un trabajo con lease e idempotencia | `jobs:write` | lo hace |
| `POST /jobs/{id}/complete` | Cerrar un trabajo escribiendo el resultado en el recordatorio | `jobs:write` | lo hace |
| `POST /jobs/{id}/fail` | Marcar un trabajo fallido sin fingir éxito | `jobs:write` | lo hace |
| `GET /failures` | Consultar el registro de fallos propios | `failures:read` | mira |
| `POST /failures` | Registrar un fallo propio sin botón, deduplicado | `failures:write` | lo hace |
| `GET home/devices` | Aparatos de casa y cómo está cada uno (Home Assistant y Meross) | `home:read` | mira |
| `POST home/actions` | Luces, persianas, ventiladores y parecidos: encender, abrir, nivel y color, leyendo después cómo quedan | `home:control` | lo hace |
| `POST home/actions` | Estufa/calefacción: directo, límites y apagado automático | `home:control` | lo hace |
| `POST home/actions` | Encender un enchufe o una escena, abrir una puerta, el garaje o un cierre | `home:control` | espera su sí |
| `POST home/timers/run` | Ejecutar apagados automáticos vencidos de estufa/calefacción | `home:control` | lo hace |
| `POST /finance/requests` | Pedir tarjetas o avisar de un pago (clave individual de una persona; queda como propuesta para Eneko) | `finance:request` | propone |
| `GET /finance/requests` | Ver los pedidos propios (Eneko ve todos; cada persona solo los suyos) | `finance:request` | mira |
| `POST /gallery/reviews` | Encargar la pasada mensual de Smart Gallery al agente local (idempotente por mes; Drive desactivado por defecto) | `gallery:review` | propone |
| `GET /gallery/reviews` | Listar encargos de Smart Gallery y su estado | `gallery:review` | mira |
| `GET /gallery/reviews/{id}` | Ver un encargo y su informe (conteos, correcciones, dudosas y propuestas; nunca fotos ni rutas completas) | `gallery:review` | mira |
| `POST /gallery/reviews/{id}/claim` | El agente local reclama el encargo con lease para cribar las fotos nuevas | `gallery:review` | lo hace |
| `POST /gallery/reviews/{id}/report` | El agente local devuelve el informe JSON; las limpiezas solo se proponen, ningún endpoint borra | `gallery:review` | lo hace |
| `POST /gallery/reviews/{id}/fail` | Marcar el encargo en error sin fingir éxito (se puede reclamar de nuevo) | `gallery:review` | lo hace |
| `POST /gallery/reviews/{id}/reconcile` | La Helen local confirma la reconciliación en el PC de un cribado hecho por Drive | `gallery:review` | lo hace |
| `POST home/actions` | Controlar luces/estufa vía Alexa | `home:control` | espera su sí |
| `GET /sessions` | Sus conversaciones con las IA en cada aparato: estado, última actividad y la pregunta exacta. Un aparato sin el programa consta como no observable | `sessions:monitor` | mira |
| `POST /sessions/{id}/respond` | Proponer una respuesta, que siga o un permiso para una de sus IA: sale solo si Eneko dice que sí, y queda registrado | `sessions:respond` | espera su sí |
| `POST /sessions` | Proponer una conversación nueva con una de sus IA en uno de sus ordenadores: empieza solo si Eneko dice que sí | `sessions:respond` | espera su sí |
| `POST /local/apple` | Espejo con los Recordatorios de Apple: contar lo que hay en el iPhone y recibir qué crear, cambiar, completar o borrar allí | `local:write` | lo hace |
| `GET /rules` | Avisos según dónde está (lavadora, levantarse, horario del gimnasio): quién los da, cómo van y qué ha cambiado cada asistente | `local:read` | mira |
| `POST /rules` | Decir que un aviso cambia, para que las dos hagan lo mismo | `local:write` | lo hace |
| `POST /rules/{id}` | Confirmar que un cambio de Helen ya se hace también en Muse, o que no le toca | `local:write` | lo hace |
| `POST /signals` | Contar que llega, que sale o que se mueve | `local:write` | lo hace |
| `GET /orders` | Todo lo que este agente ha pedido y cómo va cada cosa | `capabilities:read` | mira |
| `GET /orders/{id}` | Cómo va una petición; `?wait=` espera a que cambie y `?check=1` vuelve a mirar el aparato o la tarea | `capabilities:read` | mira |
| `DELETE /orders/{id}` | Retirar una petición que espera, o deshacerla si se puede | `capabilities:read` y, para deshacer, el permiso con que se hizo | lo hace |
| `GET /events` | Lo nuevo desde la última vez, una vez cada cosa; `?wait=` espera a que haya algo y `?repeat=1` lo repite | `capabilities:read` | mira |
| `GET /approvals` | Lo que este agente ha pedido a Eneko y cómo ha acabado cada cosa | `capabilities:read` | mira |
| `GET /approvals/{id}` | Cómo va una petición: pending, running, done, failed, denied o expired | `capabilities:read` | mira |
| `DELETE /approvals/{id}` | Retirar una petición propia que aún espera | `capabilities:read` | lo hace |
| `GET /local/state` | Estado local: equipo, dieta, búnker, heartbeat y espejo Apple | `local:read` | mira |
| `POST /local/clipboard` | Portapapeles compartido PC-móvil (caducidad 30 min, sin secretos) | `local:write` | lo hace |
| `POST /local/queue/answer` | Cerrar los encargos de la lista de Muse con su resultado o una pregunta | `jobs:write` | lo hace |
| `GET /local/clipboard` | Recoger el portapapeles compartido | `local:read` | mira |

Lo que espera su sí contesta `202 needs_approval` con el id de la petición; se
mira en `GET /orders/{id}`, que sirve también para lo que no espera un sí.
Aprobar solo se puede en Helen, con su toque.

`wait` admite hasta 25 segundos y 100 esperas al día por clave. Pasado ese cupo contesta en el
momento. La respuesta dice en `askAgainIn` cuántos segundos conviene esperar para volver a preguntar.

## Autenticación y scopes

- Sesión del propietario: todos los scopes, puede aprobar.
- La clave de agente, con caducidad, revocación y presupuesto diario de turnos
  de modelo (el presupuesto cuenta turnos de `ask`, no llamadas v2; v2 tiene su
  límite de 120 peticiones por minuto y clave). Los permisos son los de la
  columna «Permiso». `caller()` (`web/src/server/agentDoor.ts`) la comprueba en
  cada petición.
- Una clave antigua de dispositivo sin scopes se rechaza con
  `403 scope_required`. Nunca se trata como acceso total, y la clave de
  agente sigue sin valer en `/api/ask`.

## Capacidades y riesgo

`GET /capabilities` devuelve el registro con nivel de riesgo por capacidad:
`read`, `propose`, `execute` o `approval`. Borrar recordatorios y encender un
enchufe son `approval` para un agente externo; apagar cualquier cosa y encender
luces, estufa o clima son `execute` con verificación de estado. `GET /health`
informa de recordatorios, cola, adaptadores y temporizadores sin afirmar control
que no existe. Los errores llevan `errorCode` estable.

## Echo/Alexa y Contras: estado con paso exacto

`GET /capabilities` y `GET /health` llevan `conexiones` con dos estados que
también se ven por MCP (`altavoz` con `hacer: echo`, y `cuenta_verificada`
con `hacer: estado`):

- `alexa_custom`: la skill que existe es **Custom y de entrada** (hablar con
  Helen desde el Echo, invocación «asistente helen», endpoint `/api/alexa`).
  Estado `sin_skill_id`, `sin_canales` o `configurada_en_servidor`, con
  `paso_exacto` y `pasos_activacion` completos. Configurada en el servidor
  no es probada en el Echo: eso solo se sabe diciéndole «Alexa, abre
  asistente helen» y oyendo «Dime.». No es una Smart Home skill con account
  linking: no controla dispositivos de la cuenta de Amazon (el adaptador de
  casa sigue respondiendo `501 adapter_unavailable`) ni anuncia sin que
  Eneko hable primero.
- `contras`: `conectado`, `codigo_esperando`, `codigo_caducado` o
  `sin_conectar`, con paquetes esperando y `paso_exacto`. Nunca sale el
  código de conexión ni ninguna clave.

## Recordatorios y cola `#lo_hace_helen`

CRUD con listas, secciones, ciclos/repetición y etiquetas, creación idempotente
con `Idempotency-Key`. Los recordatorios etiquetados `lo_hace_helen` vencidos se
materializan como trabajos (`GET /jobs`) con estados `due/claimed/done/failed`,
lease, claim con conflicto si otro agente lo tiene, y cierre verificable:
`POST /jobs/{id}/complete` escribe el resultado en el propio recordatorio,
completa la ocurrencia y comprueba que quedó hecho o saltó a la siguiente
fecha; si no verifica, el trabajo vuelve a la cola y la respuesta es error.

## Casa: adaptadores y política de estufa

Frontera de adaptador Home Assistant / Meross / Alexa. Los dos primeros los
conecta él en Ajustes → Conexiones y se guardan cifrados; el entorno del
servidor queda como respaldo. Home Assistant trae aparatos de cualquier marca
(`docs/CASA-COMPRA-DESPENSA.md`) y Meross va directo a su nube con el protocolo
no oficial de su app (`docs/MEROSS.md`), con `entityId` de la forma
`meross:<uuid>:<canal>`.

`GET home/devices` pregunta a cada aparato cómo está y dice qué se le puede pedir
(`can`); si uno de los dos no contesta, `failures` lo cuenta y el otro sale igual.
Las acciones son `turn_on`, `turn_off`, `open`, `close`, `stop`, `set_level`
(`level`, 0-100), `set_color` (`color`: «rojo», «cálido» o `#rrggbb`),
`set_temperature` (`temperature`) y `schedule_off` (`minutes`). Con `minutes`,
cualquier encendido se apaga solo. Después de cada una se lee cómo ha quedado, y
`unknown` o `unavailable` nunca es éxito.
Alexa devuelve siempre `501 adapter_unavailable`: la skill actual es de entrada
(hablar con Helen desde el Echo), no una Smart Home skill con account linking,
así que no controla luces ni estufa de la cuenta Amazon.

Estufa/clima: directo cuando Eneko lo pide, máximo 120 minutos (45 por defecto),
temperatura 5-26 °C, temporizador de apagado y auditoría. Un enchufe espera su
sí, porque puede alimentar cualquier cosa. Si la idea sale de un correo o de una
página que Helen acaba de leer, no es que lo pida él: también lo pregunta. Los
apagados vencidos los ejecuta el latido de Helen (cada minuto con un ordenador
encendido; si no, cada 15 minutos), y también `POST home/timers/run`. Si un
aparato no obedece, se reintenta y se avisa.

## Fallos sin botón

Ya no hay botón «Ha fallado» en cada respuesta. Tu Helen deduce el fallo de la
conversación (`failureDetection.ts`): orden explícita («apúntalo, que no lo has
hecho bien», confianza 0,98), corrección implícita («no, no lo estás haciendo
bien», «no, eso es una cita») y nada si es broma, error de Eneko, un «no»
ambiguo o conversación normal. Se registra en el registro de fallos existente,
deduplicado entre corrección, orden explícita y entrada manual. La vía manual
discreta queda en Control > Fallos. Por API: `GET/POST /failures`.

## Pedidos individuales de tarjetas (`finance:request`)

Cada compañero habla en individual, nada de grupo. En Ajustes, Eneko crea
una **clave de pedidos** por persona (nombre como lo apunta en sus cuentas,
caduca en 180 días, se quita de la lista para revocarla). Esa clave lleva
solo el scope `finance:request` y está atada a esa persona: no puede llevar
ningún otro scope y sin nombre no se crea.

- `POST /finance/requests` con su clave: `{kind:'tarjetas', cards:[{value,count}], amount?, note?}`
  o `{kind:'pago', amount, note?}`, con `Idempotency-Key` opcional. La
  persona sale de la clave, nunca del cuerpo. Máximo 5 pedidos pendientes
  por persona.
- `GET /finance/requests`: cada persona ve solo los suyos; Eneko (sesión)
  ve todos. Nadie ve pedidos ni deudas de otro, ni el libro.
- Un pedido no mueve dinero: nace `pending` con un recordatorio etiquetado
  `salir-de-casa` y la propuesta de movimiento en sus notas.
- `POST /finance/requests/{id}/decide` `{ok}`: solo Eneko. Al aprobar, el
  mismo recordatorio gana la etiqueta `#lo_hace_helen` y las instrucciones
  completas para Helen/Muse: crear el recordatorio urgente en Apple
  Reminders con ubicación «al salir de casa» y apuntar el movimiento en la
  Sheet «Dinero» (MOVIMIENTOS), cerrando el trabajo con el resultado
  verificado. Al denegar, el
  recordatorio se cierra y no queda nada en la cola.

## Smart Gallery (`gallery:review`)

Delegación del cribado mensual de fotos nuevas; detalle completo en
`docs/SMART-GALLERY.md`. Vía principal `drive` (el PC puede estar apagado:
Helen/Muse criba desde la carpeta privada de Drive
`Espiritualismo/Galería/Entrada - cribado fotos` y la Helen local reconcilia en el PC cuando
despierte); vía `pc` cuando el PC está encendido y el agente local abre Smart
Gallery en su navegador. Scope único y acotado `gallery:review`, marcable al
crear la clave de agente en Ajustes.

- `POST /gallery/reviews` `{month?, note?, via?, entradaFolder?, cribadoFolder?, driveUpload?, confidenceThreshold?}`:
  encargo mensual idempotente por mes, nace `pendiente` con recordatorio
  `#smart-gallery`. `driveUpload` (subir imágenes nuevas a Drive desde el
  agente) viene desactivado por defecto.
- `GET /gallery/reviews` (`?status=`) y `GET /gallery/reviews/{id}`: estado
  e informe. El informe lleva conteos de fotos nuevas, clasificaciones,
  correcciones aplicadas (solo confianza ≥ umbral, registradas y
  reversibles), cola de dudosas para Eneko, duplicadas, ráfagas, espacio
  recuperable y propuestas de limpieza. Referencias relativas y hashes:
  nunca fotos ni rutas completas (esquema estricto).
- `POST /gallery/reviews/{id}/claim|report|fail`: reclamar con lease,
  devolver el informe (`hecho`) o marcar `error` reintentable.
- `POST /gallery/reviews/{id}/reconcile`: la Helen local confirma la
  reconciliación en el PC de un cribado hecho por Drive.
- Ningún endpoint borra fotos: las limpiezas solo se proponen y esperan el
  OK de Eneko.

## Autorrenovación de la clave (`keys:renew`)

`POST /keys/renew` con la clave vigente: emite clave y token de servicio
nuevos con los mismos scopes o menos (nunca más), caducidad y presupuesto no
mayores que los de la clave actual. La anterior se revoca al confirmar la
nueva con su primera llamada autenticada, con ventana de gracia de 7 días;
una nueva sin usar caduca sola. Máximo una renovación cada 7 días y 12 por
cadena, todo auditado. Las claves de pedidos no se autorrenuevan. Sin sesión
viva, `503`: hace falta la sesión de Eneko una vez en Ajustes. Detalle en
`docs/AGENT-API.md`.
