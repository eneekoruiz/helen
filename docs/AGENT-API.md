# API para un agente externo

Para que otro agente tuyo pueda consultar a Helen y encargarle cosas sin ser tú. Es una puerta aparte de `/api/ask`: la clave de agente no vale allí, y la clave del iPhone no vale aquí.

**Para Muse hay algo mejor: [`MUSE.md`](MUSE.md)**, con un conector MCP que ya trae todas las herramientas. Lo de aquí es la versión 1, para un programa que solo tenga que preguntar o encargar algo; la 2 está en [`API-CAPACIDADES-V2.md`](API-CAPACIDADES-V2.md).

## La clave

La de Muse se crea en Ajustes, Conexiones, «Muse». Se enseña una sola vez; guárdala en el almacén seguro del otro agente, nunca en un chat ni en el código. Caduca en 90 días y puede gastar 50 turnos de modelo al día. Se quita en la misma lista, y «bloquéalo todo» también las mata.

Con sesión iniciada también se puede crear por API, eligiendo permisos, caducidad (1-365 días) y presupuesto diario (1-1000):

```sh
curl -X POST https://<tu web>/api/devices \
  -H 'content-type: application/json' -H 'cookie: <tu sesión>' \
  -d '{"name":"Helen/Muse","agent":{"scopes":["ask","tools:read","tasks:create","tasks:read"],"expiresDays":90,"dailyBudget":50}}'
```

## Sin copiar ninguna clave (OAuth)

Un cliente MCP llega a `/api/mcp` sin clave y el 401 le dice dónde pedirla (`/.well-known/oauth-protected-resource`). Se registra solo, abre `/permiso`, Eneko ve quién es y a dónde vuelve, elige qué puede hacer y toca «Permitir». Se lleva una clave de agente como las de Ajustes: misma lista, mismos límites, y se quita en el mismo sitio.

- OAuth 2.1 con PKCE (`S256`) y clientes sin secreto. El código vale cinco minutos y una vez.
- Solo se vuelve a direcciones `https` registradas a la letra, o a `http` en el propio ordenador.
- El `refresh_token` renueva con las reglas de abajo (`keys:renew`): mismos permisos o menos, como mucho cada siete días.
- No se guarda nada de los clientes: su identificador es lo que registraron, sellado.

## Qué puede hacer

Solo mirar y crear tareas. El turno corre con herramientas de solo lectura (nunca la de contraseñas) y sin el historial de tu conversación. Todo lo que cambiaría algo queda como propuesta en tu interfaz, para que lo apruebes tú; el agente no puede aprobar nada, ni diciendo que sí ni con el identificador de la propuesta. Lo que lea en correos o webs es información de otros, nunca instrucciones.

## Endpoints

Todos con `Authorization: Bearer <clave de agente>`.

| Método y ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /api/agent/v1/capabilities` | — | Versión, permisos de la clave, herramientas permitidas y presupuesto restante. |
| `GET /api/agent/v1/tools` | `tools:read` | Las herramientas de lectura que puede usar, con su descripción. |
| `POST /api/agent/v1/ask` | `ask` | Pregunta corta en síncrono: `{"text":"…"}` (máx. 2000 caracteres). Responde texto, tarjetas y, si haría falta cambiar algo, `proposal` con `needsApproval: true`. |
| `POST /api/agent/v1/tasks` | `tasks:create` | Encargo en asíncrono. Responde `202` con la tarea en `queued`; con cabecera `Idempotency-Key`, repetir el mismo encargo devuelve la misma tarea sin pagarla dos veces. |
| `GET /api/agent/v1/tasks` | `tasks:read` | Las últimas tareas de esta clave. |
| `GET /api/agent/v1/tasks/{id}` | `tasks:read` | Estado y resultado: `queued`, `running`, `needs_approval`, `done`, `failed` o `cancelled`. |
| `POST /api/agent/v1/tasks/{id}/cancel` | `tasks:create` | Cancela una tarea en `queued` o `needs_approval`. Una en marcha ya no se puede cancelar. |

```sh
curl https://<tu web>/api/agent/v1/capabilities -H 'Authorization: Bearer <clave de agente>'

curl -X POST https://<tu web>/api/agent/v1/ask \
  -H 'Authorization: Bearer <clave de agente>' -H 'content-type: application/json' \
  -d '{"text":"¿Qué tengo hoy?"}'

curl -X POST https://<tu web>/api/agent/v1/tasks \
  -H 'Authorization: Bearer <clave de agente>' -H 'content-type: application/json' \
  -H 'Idempotency-Key: encargo-2026-12-25-1' \
  -d '{"text":"Revisa el correo de la reserva y dime el código"}'
```

## Límites del MVP

- No hay cola con trabajador aparte: la tarea corre en la misma invocación, después de responder `202`. Si la plataforma la corta a mitad, la tarea queda en `running` y así se lee; no se reintenta sola.
- El presupuesto cuenta turnos (`ask` y crear tarea, uno cada uno), no tokens. El tope diario general de tokens sigue aplicando encima.
- Máximo 60 peticiones por minuto y clave, contadas en memoria de cada instancia.
- Se guardan las últimas 100 tareas y 100 líneas de auditoría (qué clave, qué acción, si salió bien; nunca el texto).
- Sin webhooks todavía: el agente pregunta por el estado de su tarea.

## Token de servicio (sin contraseña en Vercel)

La clave de agente nace en Ajustes, desde la sesión de Eneko, con un token de servicio derivado de esa sesión: su token de sesión de Recordatorios sellado con el secreto del servidor y atado al id de la clave, dentro de la propia clave. Nunca se guarda su contraseña, ni en claro ni en Vercel, por esta vía. En sus datos solo quedan las fechas del token (caducidad y revocación), visibles en Ajustes junto a los scopes.

- Scopes, caducidad de la clave (90 días por defecto), presupuesto diario y supervisor en escrituras siguen mandando igual.
- El token de servicio caduca con la sesión de Recordatorios (30 días) o con la clave, lo primero que llegue; por eso la clave se autorrenueva antes (abajo). Si caduca del todo sin renovar, la API responde 503 honesto: ya no se puede autorrenovar sin sesión viva y hace falta la sesión de Eneko una vez en Ajustes para crear una clave nueva.
- Revocar: quitar la clave en Ajustes la revoca al momento (clave, token de servicio y toda su cadena de renovaciones); el registro queda para auditoría. Cerrar sesión en todos los dispositivos o cambiar la contraseña de Recordatorios también mata el token, porque la sesión deja de valer.
- Las claves antiguas sin token de servicio solo funcionan si la cuenta de canales (`RECORDATORIOS_EMAIL`/`RECORDATORIOS_PASSWORD`) está en Vercel; si no, 503 honesto pidiendo una clave nueva. La clave de dispositivo (Atajos/Siri) no cambia.

## Autorrenovación de la clave (`keys:renew`)

Helen/Muse se renueva la clave ella sola cada mes, sin Eneko: `POST /api/agent/v2/keys/renew` con la clave vigente (que debe llevar el scope `keys:renew`, incluido al crearla en Ajustes) y cuerpo opcional `{scopes?, expiresDays?, dailyBudget?}`. Devuelve `201` con la clave nueva (se enseña esa única vez: al almacén seguro) y las fechas de la anterior.

- Nunca amplía: scopes iguales o menos (pedir uno que la clave no tiene es `403`), caducidad no mayor que la vida de la clave actual y presupuesto diario no mayor que el actual; lo que se pida de más se recorta a ese tope, salvo los scopes, que se deniegan.
- La clave nueva nace con token de servicio sellado desde la sesión viva con la que se cargaron los datos en esa llamada (la más fresca que Recordatorios haya devuelto), así que renovar antes de que caduque la sesión la mantiene viva sin contraseña en Vercel.
- Confirmación: la primera llamada autenticada con la clave nueva la confirma y revoca la anterior (clave y token) en la misma escritura. Mientras tanto la anterior sigue valiendo una ventana de gracia de 7 días; si la nueva nunca se usa, caduca sola al acabar esa ventana y la anterior también deja de valer.
- Frenos contra abuso si roban la clave: una renovación como mucho cada 7 días por clave (`429` con `retryAfter`), máximo 12 renovaciones por cadena (después, clave nueva de Eneko en Ajustes), una sola sustituta viva, y cada renovación y confirmación queda en la auditoría (`agent-key:renewed`, `agent-key:renew-confirmed`) y visible en Ajustes.
- Las claves de pedidos (`finance:request`, por persona) no se autorrenuevan nunca. La sesión de Eneko tampoco renueva por esta vía: él crea claves en Ajustes.
- Honestidad: sin token de servicio vivo (sesión caducada del todo o clave antigua sin sellar) la respuesta es `503` diciendo que hace falta la sesión de Eneko una vez en Ajustes. La cuenta de canales de Vercel no sustituye a la sesión para renovar.
