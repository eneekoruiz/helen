# API de capacidades v2 (`/api/agent/v2`)

La GUI sigue siendo el panel de control. Esta API es la superficie para que un
agente externo (Helen/Muse) lea y ejecute lo local sin pasar por el navegador.

## Autenticación y scopes

- Sesión del propietario: todos los scopes, puede aprobar.
- La clave de agente del PR #126, firmada para la puerta de agente, con
  scopes v1 (`ask`, `tools:read`, `tasks:create/read`) y v2
  (`capabilities:read`, `reminders:read/write`, `jobs:read/write`,
  `home:read/control`, `failures:read/write`) en la misma clave, caducidad,
  revocación y presupuesto diario de turnos de modelo para v1. `caller()` de
  `web/src/server/agentV2.ts` la comprueba con `readAgentKey` +
  `agentKeyProblem`; el presupuesto cuenta turnos de modelo, no llamadas v2
  (v2 tiene su límite de 120 peticiones/minuto y clave).
- Una clave antigua de dispositivo sin scopes se rechaza con
  `403 scope_required`. Nunca se trata como acceso total, y la clave de
  agente sigue sin valer en `/api/ask`.

## Capacidades y riesgo

`GET /capabilities` devuelve el registro con nivel de riesgo por capacidad:
`read`, `propose`, `execute` o `approval`. Borrar recordatorios y encender
estufa/clima/enchufes son `approval` para un agente externo; apagar y encender
luces son `execute` con verificación de estado. `GET /health` informa de
recordatorios, cola, adaptadores y temporizadores sin afirmar control que no
existe. Los errores llevan `errorCode` estable.

## Recordatorios y cola `#lo_hace_helen`

CRUD con listas, secciones, ciclos/repetición y etiquetas, creación idempotente
con `Idempotency-Key`. Los recordatorios etiquetados `lo_hace_helen` vencidos se
materializan como trabajos (`GET /jobs`) con estados `due/claimed/done/failed`,
lease, claim con conflicto si otro agente lo tiene, y cierre verificable:
`POST /jobs/{id}/complete` escribe el resultado en el propio recordatorio,
completa la ocurrencia y comprueba que quedó hecho o saltó a la siguiente
fecha; si no verifica, el trabajo vuelve a la cola y la respuesta es error.

## Casa: adaptadores y política de estufa

Frontera de adaptador Home Assistant / Alexa. Home Assistant reutiliza el
adaptador existente (token solo en `HELEN_HOME_ASSISTANT_TOKEN`); encender y
apagar leen el estado después y `unknown`/`unavailable` nunca es éxito.
`set_temperature` por Home Assistant aún devuelve `501 adapter_unavailable`.
Alexa devuelve siempre `501 adapter_unavailable`: la skill actual es de entrada
(hablar con Helen desde el Echo), no una Smart Home skill con account linking,
así que no controla luces ni estufa de la cuenta Amazon.

Estufa/clima: aprobación del propietario para agente externo, máximo 120
minutos (45 por defecto), temperatura 5-26 °C, temporizador de apagado y
auditoría. Los apagados vencidos se ejecutan al llamar a
`POST /api/agent/v2/home/timers/run`; hace falta un disparador periódico (cron/daemon) que
lo invoque, la API sola no garantiza el apagado si nadie la llama.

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
  verificado. Esta Helen no accede a Apple Reminders. Al denegar, el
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
