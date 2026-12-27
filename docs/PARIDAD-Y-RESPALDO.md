# Paridad con Muse y modo respaldo (2026-12-26)

Pregunta de Eneko: que esta Helen sea lo más parecida posible a Helen de Muse
para el día que se quede sin cuota. Respuesta corta: en la nube iguala lo de
datos, memoria, especialistas, Gmail y lectura de webs; el navegador con
clics y la terminal Linux corren en el runner de su PC encendido, vía por
defecto decidida por Eneko el 2026-12-26 sin pagar al mes, con ejecución de
código activada en el sandbox; un VPS queda como opción futura; Apple Reminders/HealthKit/HomeKit exigen la app iOS nativa, ni web
ni PC pueden tocarlos.

Matriz viva en `web/src/lib/respaldo.ts` (`PARITY`), con estados: nube gratis,
app iOS, PC encendido, pago, no puede.

## Implementado ya (gratis)

- Lector web en la nube de verdad (`web/src/server/sandbox.ts`, `readWeb`):
  fetch con guardia SSRF (`safeWebUrl`), respuestas DNS comprobadas contra
  direcciones privadas, cada redirección revalidada, timeout 10 s, cuerpo
  capado a 512 KB y texto extraído sin ejecutar el JavaScript de la página.
  Capacidad `local.browser.read` (`respaldo_gratuito`, scope `local:read`) en
  `POST /api/agent/v2/local/browser` con `{"action":"leer","url":...}`, y
  herramienta interna `navegador` para el modo sin cuota.
- Política de sandbox terminal: lista de comandos permitidos, sin
  metacaracteres, sin secretos, sin salir del cwd temporal (`..`, `~` y
  rutas absolutas disfrazadas en flags rechazados), timeout 10 s.
- Modo respaldo: si Muse cae o va justa de cuota, enruta aquí y declara qué
  degrada (WhatsApp/Instagram/Spotify a preparación, navegador/terminal a
  próximamente o PC, espejo Apple en espera) y qué sigue igual (conversación,
  memoria, especialistas, recordatorios, dieta, Gmail, casa/PC encendidos).

## Implementado, esperando el runner en su PC (sin pagar)

Terminal y navegador con clics ya tienen código completo en los dos lados,
pero **no están activos** hasta dejar el runner corriendo en su PC
(AntiGravity con el prompt preparado) y poner las variables en Vercel. Sin eso responden «próximamente» (HTTP 501,
`adapter_unavailable`) con el coste, nunca un resultado fingido.

- Ejecutor terminal acotado (`execSandboxLocal`): `execFile` sin shell,
  solo la lista permitida, cwd temporal nuevo bajo `/tmp` por ejecución,
  entorno mínimo sin secretos (`PATH`, `HOME=/tmp`, `LANG`), timeout 10 s,
  salida capada a 20 000 caracteres. Solo corre con `HELEN_SANDBOX=runner`
  en la máquina que ejecuta (runner o PC), y nunca dentro de Vercel aunque
  el flag se ponga allí por error.
- `node`/`python3` son ejecutar código, no un sandbox de verdad: un proceso
  suelto no está aislado de la red ni del disco del runner. Eneko aprobó `HELEN_SANDBOX_CODE=1` activado en su PC (2026-12-26),
dentro de allowlist, timeout y entorno sin secretos. El resto de comandos de la lista no tienen capacidad de red.
- Delegación: con `HELEN_RUNNER_URL` (HTTPS) y `HELEN_RUNNER_TOKEN` en
  Vercel, Helen delega `POST /terminal` y `POST /browser` al runner con
  Bearer. Rutas `POST /api/agent/v2/local/terminal` (scope `local:write`) y
  `POST /api/agent/v2/local/browser` con `goto`/`click`/`texto` (scope
  `local:write`; `leer` va con `local:read`), cada ejecución pasando por el
  supervisor y con auditoría. Capacidades `local.terminal` y
  `local.browser.click` en `proximamente_pago`, que pasan a disponibles en
  `/capabilities` solo cuando el runner está realmente configurado.
  Herramientas internas `terminal_sandbox` y `navegador` para que su Helen
  las use igual en modo sin cuota (se ofrecen cuando el turno habla de
  terminal/web, por el presupuesto de herramientas siempre presentes).
- El runner vive en `runner/` (raíz del repo): servidor Node sin
  dependencias (`server.mjs`), `Dockerfile` con Chromium y `README.md` con
  despliegue y seguridad. El navegador conduce Chromium por CDP
  (goto/click/texto, dominios públicos, selectores de contraseña rechazados,
  nunca credenciales de Eneko); si la máquina no tiene Chromium, responde
  «próximamente» en vez de fingir. No se ha probado contra un Chromium real
  todavía: hay que verificarlo al desplegar.

Variables de entorno:

| Variable | Dónde | Para qué |
| --- | --- | --- |
| `HELEN_RUNNER_URL` | Vercel | URL HTTPS del runner (`https://runner.…`) |
| `HELEN_RUNNER_TOKEN` | Vercel y runner | Token Bearer compartido, largo y aleatorio |
| `HELEN_SANDBOX=runner` | Solo runner/PC, nunca Vercel | Permite ejecutar la terminal en esa máquina |
| `HELEN_SANDBOX_CODE=1` | Solo runner/PC | Opt-in para `node`/`python3`, sin aislamiento real |
| `HELEN_CHROMIUM_BIN` | Runner | Ruta de Chromium si no está en el PATH |
| `HELEN_CHROMIUM_NO_SANDBOX=1` | Runner en contenedor | Solo si el contenedor lo exige (el Dockerfile lo pone) |

## Qué exige PC (nada de pagar por defecto)

- Runner: el PC de casa encendido en modo silencioso, corriendo `runner/`
  con túnel HTTPS saliente gratuito. Un VPS (orientativo 4-8 €/mes, no
  verificado) queda como opción futura si un día quiere, no requisito.
- El nivel gratuito serverless no sostiene un proceso persistente ni un
  navegador real: por eso terminal/clics no corren en Vercel ni con flags.
- Conectores WhatsApp oficial, Twilio, Spotify Premium: de pago, próximamente.
- Queda en el PC: AntiGravity instala el runner y el túnel, Eneko pega
  `HELEN_RUNNER_URL`/`HELEN_RUNNER_TOKEN` en Vercel sin pasar el token por
  chat, y se verifica el navegador contra Chromium real.

## Plan iOS (sin depender del PC)

Puentes nativos implementados en código (2026-12-26), **sin compilar ni
instalar todavía**: no están en el iPhone de Eneko y nadie los ha probado en
hardware. Cada uno tras su interruptor (`reminders`/`health`/`home` en
`status()`/`turn()`, apagados al olvidar la cuenta), con permiso pedido al
encenderlo y estado visible; sin puente, la web lo dice
(`web/src/lib/appleNative.ts` devuelve `{available:false, why}`).

1. Recordatorios (`app/ios/App/Helen/Reminders.swift`, EventKit): listar
   listas y pendientes, crear (con hora suena a esa hora), completar y
   borrar. Permiso completo en iOS 17+ (`requestFullAccessToReminders`),
   con el antiguo de reserva; el estado `part` es solo-escritura.
2. Salud (`Health.swift`, HealthKit, **solo lectura**): pasos de hoy y de 7
   días, sueño de anoche, última frecuencia cardiaca y último peso. Permiso
   por tipo; iOS no revela qué concedió, así que lo no compartido falta, no
   sale a cero. El sueño suma iPhone y reloj si ambos graban: puede contar
   doble.
3. Casa (`Home.swift`, HomeKit): casas, accesorios y servicios, encender y
   apagar por `powerState`. Solo responde en la red de casa o con
   concentrador; fuera, falla y se dice, no se encola. iOS tampoco revela
   si dio permiso: sin permiso la lista sale vacía, como si no hubiera
   casas.
4. Entitlements en `app/ios/App/App/Helen.entitlements` (HealthKit y
   HomeKit), ya referenciados con `CODE_SIGN_ENTITLEMENTS` en Debug y
   Release del `project.pbxproj`; textos de permiso en español en el
   `Info.plist` (Recordatorios, Salud, Casa y red local).

### Qué falta para que exista en su iPhone

1. Un Mac con Xcode: abrir `app/ios/App/App.xcodeproj`,
   elegir equipo de firma y compilar. Aquí (Linux) el Swift no se ha
   compilado: la primera compilación puede sacar errores que corregir.
2. Firma gratuita, decidida por Eneko (2026-12-26), sin cuenta de pago:
   caduca a los 7 días y se renueva repitiendo la instalación (Sideloadly)
   o sola con AltStore si el PC está encendido en la misma wifi. Si el
   equipo personal gratuito se niega a aprovisionar HealthKit/HomeKit, se
   compila con `Helen-free.entitlements` (sin esas claves): los
   interruptores de Salud/Casa quedan preparados y apagados, y
   Recordatorios funciona igual. La cuenta de pago (99 USD/año) queda
   como opción futura, no requisito.
3. En el iPhone: instalar, encender cada interruptor en Control y aceptar
   los permisos que pida iOS (Recordatorios, Salud por tipo, Casa y red
   local). Hasta entonces, todo esto es código, no una función.
