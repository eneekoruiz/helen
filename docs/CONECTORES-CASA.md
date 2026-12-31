# Registro genérico de conectores de casa

Un solo modelo declarado para todas las vías de llegar a un aparato, para que
la política —aprobación por riesgo, lectura de vuelta, temporizadores y
auditoría— se decida una vez en `src/assistant/homeConnectors.ts` y no dentro
de cada adaptador. Este módulo **no conecta ninguna cuenta**: los adaptadores
se inyectan como funciones y los ejemplos vienen solo declarados.

## Qué declara cada conector

| Campo | Valores | Para qué |
|---|---|---|
| `provider` | Meross, Philips, Home Assistant… | Quién es |
| `capabilities` | `power.on`, `mode.turbo`, `filter.status`… | Qué sabe hacer, cada una con su riesgo |
| `transport` | `local` / `cloud` | Si depende de internet o de la red de casa |
| `official` | sí / no | No = protocolo no oficial (el de la app, sin API pública): puede romperse o limitarse sin aviso |
| `direction` | ver abajo | Quién manda a quién |
| `auth` | `none` / `oauth` / `account_linking` / `credentials_env` | Solo el flujo o el **nombre** de la variable de entorno; un valor secreto en el registro se rechaza al registrar |
| `status` | `declared` / `connected` / `model_unverified` | Declarado no es conectado, y sin modelo exacto verificado no se confía ninguna capacidad |

## Dueño único

Cada aparato tiene **un solo conector que lo manda** (`ownerConnectorId`).
Otro conector puede observarlo (`observedBy`), nunca comandarlo: registrar un
segundo dueño es un error. Así dos adaptadores no se pelean por la estufa.

## Política por capacidad

- **Aprobación por riesgo**: `none`, `confirm`, `always_ask`, `never_auto`.
  Lo crítico (una cerradura) es `never_auto`: sin un sí explícito no se ejecuta.
- **Lectura de vuelta**: si una capacidad la exige y la comprobación no
  confirma el estado nuevo, el resultado es `unverified` y **no se cuenta
  como hecho**. Nunca decir encendido/apagado sin haberlo comprobado por la API.
- **Temporizadores**: encender la estufa arma siempre su apagado automático
  (90 min por defecto, techo 180); sin temporizador, el plan se rechaza.
  `dueTimers()` dice qué toca apagar y el apagado pasa por el mismo
  `execute()` auditado.
- **Auditoría**: cada decisión deja entrada (`planned` no se guarda; sí
  `refused`, `needs_approval`, `verified`, `unverified`, `failed`) con actor,
  aparato, capacidad y motivo. Sin secretos en la entrada.

## Ejemplos declarados (`exampleHomeRegistry()`)

- **Meross → estufa** (`connected`, nube, **no oficial**): es el dueño único
  de la estufa. Encender es riesgo alto pero con temporizador obligatorio y
  lectura de vuelta es la instrucción permanente del dueño, sin aprobación
  por uso; apagar es riesgo bajo y directo.
- **Alexa son tres direcciones, no un conector genérico**:
  1. *Custom skill* (`platform_calls_helen`): la voz entra, el Echo pregunta a
     HELEN. No puede comandar aparatos por sí sola, y el registro le prohíbe
     ser dueña de un aparato.
  2. *Smart Home* (`helen_exposes_to_platform`): HELEN publicaría aparatos
     para que Alexa los mande. Necesita account linking; no implementado.
  3. *Devices API* (`helen_controls_device`, solo `declared`): no hay API
     pública genérica para comandar aparatos ajenos de Alexa; queda declarado
     para registrar el límite, no como vía que funciona.
- **Purificador Philips** (`model_unverified`, nube, app propia): modo turbo
  y avisos de limpieza/filtro declarados, pero **bloqueado hasta verificar el
  modelo exacto** del aparato físico. No asumir un modelo sin wifi ni un
  enchufe inteligente: eso es la estufa, no el purificador. Cuando conste el
  modelo, toca además recordarle la limpieza/filtro según su aviso.
- **Luces vía Home Assistant** (`declared`, local): el hub local guarda los
  protocolos de los aparatos y HELEN guarda cerebro y políticas. Declarado
  no es conectado: el plan lo rechaza hasta que exista de verdad.

## Qué falta para producción (no hecho aquí)

Persistencia del registro y de la auditoría, adaptadores reales conectados a
este registro (hoy Meross vive en `web/src/server/meross.ts` con su propia
política), el latido que ejecuta `dueTimers()`, y la superficie MCP para que
Helen de Muse pregunte y mande por aquí. Nada de eso se finge en esta rama.
