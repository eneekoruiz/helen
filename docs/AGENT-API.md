# API para un agente externo

Para que otro agente tuyo, como Helen/Muse, pueda consultar a esta Helen y encargarle cosas sin ser tú. Es una puerta aparte de `/api/ask`: la clave de agente no vale allí, y la clave del iPhone no vale aquí.

## La clave

En Ajustes, «Siri en el iPhone», «Crear la clave de agente». Se enseña una sola vez; guárdala en el almacén seguro del otro agente, nunca en un chat ni en el código. Por defecto: permisos `ask`, `tools:read`, `tasks:create` y `tasks:read`, caduca en 90 días y puede gastar 50 turnos de modelo al día. Se quita en la misma lista de claves, y «bloquéalo todo» también las mata.

Con sesión iniciada también se puede crear por API, eligiendo permisos, caducidad (1-365 días) y presupuesto diario (1-1000):

```sh
curl -X POST https://<tu web>/api/devices \
  -H 'content-type: application/json' -H 'cookie: <tu sesión>' \
  -d '{"name":"Helen/Muse","agent":{"scopes":["ask","tools:read","tasks:create","tasks:read"],"expiresDays":90,"dailyBudget":50}}'
```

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
