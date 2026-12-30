# Meross directo (sin Home Assistant)

Helen maneja los aparatos de tu cuenta Meross directamente, sin Home Assistant
de por medio. Es uno de sus adaptadores de casa y pasa por la misma política
que los demás: lo que calienta se enciende cuando lo pides, con tiempo acotado
(45 minutos si no dices nada, 120 como mucho) y se apaga solo; un enchufe
cualquiera, una puerta o el garaje esperan tu sí; apagar siempre se puede; y lo
que no se puede leer de vuelta nunca cuenta como hecho.

## Conectar Meross

En Helen: **Ajustes → Conexiones → Tu casa → Meross**. Escribe el correo y la
contraseña de tu cuenta, los de la app, y toca «Conectar Meross». Si tienes
verificación en dos pasos, te pide el código en ese momento; solo se usa esa
vez. Helen entra una vez para comprobarlo, te enseña tus aparatos y guarda la
cuenta cifrada (AES-256-GCM) en su documento oculto `meross`. La contraseña no
vuelve al navegador ni va por el chat. «Desconectar Meross» la olvida. Si algo
está mal no se guarda nada, y te dice qué.

No hay un botón como el de Google porque Meross solo da ese permiso a Google
Home, Alexa y SmartThings: no existe un registro donde una Helen cualquiera
pueda pedirlo. Este formulario es lo equivalente.

La contraseña que vale es la de la app Meross. Si entras en ella con Google o
con Apple y no tienes ninguna, créala antes en la app (perfil, seguridad).

## Qué sabe hacer con cada aparato

| Aparato | Ejemplos | Qué puede |
| --- | --- | --- |
| Enchufes y regletas, cada toma por separado | mss110, mss310, mss425 | Encender, apagar, y cuánto gasta si lo mide |
| Bombillas, tiras y lámparas | msl120, msl320, msl450 | Encender, apagar, brillo, color y tono de blanco |
| Garaje | msg100, msg200 | Abrir y cerrar, con lo que dice su sensor |
| Persianas | mrs100 | Abrir, cerrar, parar y dejarla a un tanto por ciento |
| Termostatos de pared | mts200, mts960 | Encender, apagar y poner temperatura |
| Válvulas de radiador, por la central | mts100, mts150 | Lo mismo |
| Sensores, por la central | ms100, ms200, ms400 | Temperatura, humedad, puerta, agua |
| Ventiladores | mfc100 | Encender, apagar y velocidad |

Lo que no está en la tabla sale en tu lista y se enciende y se apaga si lleva un
interruptor. Si el nombre dice estufa, calefacción o radiador, cuenta como
estufa con toda su política, sea cual sea el aparato.

En Control → Casa → «Luces y aparatos» están todos con sus mandos. Hablando:
«pon la luz del pasillo al 30», «baja la persiana del cuarto», «apaga las luces»
o «pon la estufa media hora».

## Se apaga aunque se vaya Internet

Al encender algo con tiempo, Helen hace dos cosas: apunta la hora y le deja al
propio enchufe o bombilla una cuenta atrás («encendido una vez, apagado a los
N minutos»), la misma que usa la app de Meross. Después la relee: solo si el
aparato confirma que la tiene dice «aunque se vaya Internet». Los que no saben
guardarla dependen de la hora de Helen, que se mira con cada visita y cada aviso
de tus ordenadores, y si no hay nada de eso, cada cuarto de hora.

Si a su hora no consigue comprobar que está apagado, te avisa y lo sigue
intentando. Apagarlo desde Helen o decirle otra hora borra la cuenta atrás de
dentro; si lo apagas con su botón, la borra Helen cuando llega su hora.

## Primera prueba real: mirar, no encender

1. `GET /api/agent/v2/home/devices?adapter=meross`: lo que hay en la cuenta, con
   su `entityId` (`meross:<uuid>:<canal>`, o `meross:<uuid>:<id>` si cuelga de
   una central), qué es y qué se le puede pedir.
2. `GET /api/agent/v2/home/devices/state?adapter=meross&entityId=…`: cómo está,
   preguntado al propio aparato.

Cuando el nombre y el estado cuadren con lo que hay en casa, empieza por algo
sin riesgo, como una lámpara. La estufa, después.

## Cómo funciona (protocolo no oficial)

Meross no publica una API. Esto es el protocolo de su app, a partir de lo que la
comunidad ha documentado (openHAB, MerossIot, meross_lan) y de respuestas reales
publicadas. No se ha copiado código de esos proyectos.

- **HTTP** contra `iotx-eu.meross.com`: `POST /v1/Auth/signIn` (la contraseña
  viaja como su MD5 dentro de los parámetros firmados, que es lo que exige el
  protocolo; `mfaCode` si hay segundo paso), `POST /v1/Device/devList`,
  `POST /v1/Hub/getSubDevices` para lo que cuelga de una central, y
  `POST /v1/Profile/logout` siempre al terminar, también si algo falla.
- **MQTT sobre TLS** (puerto 443) al servidor que Meross indica para cada
  aparato. Una conversación corta por orden: preguntar cómo está, decirle lo que
  toca y volver a preguntar. Cada respuesta se casa con su pregunta por su
  identificador. El cliente MQTT 3.1.1 mínimo está en `web/src/server/meross.ts`
  y lo que se dice a cada familia, en `web/src/server/merossDevices.ts`.
- **Canales**: un enchufe simple es el canal 0. En una regleta cada toma es un
  aparato (1..n, con el nombre de la app); el canal 0, que las lleva todas, no
  se enseña.

## Límites y riesgos

- **No oficial**: Meross puede cambiarlo sin avisar. Si deja de funcionar, Helen
  lo dirá como error.
- **Meross cuenta los inicios de sesión** que se quedan abiertos, y con
  demasiados cierra la cuenta unas horas (código 1301). Por eso Helen entra una
  vez, sale en cuanto tiene la lista y guarda cifrada la clave con la que se
  habla con los aparatos: no vuelve a entrar mientras sirva. Solo entra otra vez
  si cambias la contraseña, si Meross cambia esa clave o si nombras un aparato
  que no conoce y la lista tiene más de diez minutos. Ante un 1301 espera una
  hora y sigue con lo que ya sabía.
- **Tu contraseña abre la casa entera**. Vive cifrada, no sale en los registros y
  no se manda a ningún dominio que no sea de Meross.
- Un aparato que no contesta en tres segundos y medio consta «sin conexión»:
  desenchufado o sin wifi. No se da por apagado.

## Para quien instala: variables en Vercel

Es un respaldo para no conectar la cuenta desde la web. En *Settings →
Environment Variables* (Production), y luego redesplegar:

| Variable | Valor |
| --- | --- |
| `HELEN_MEROSS_EMAIL` | El correo de la cuenta de la app Meross |
| `HELEN_MEROSS_PASSWORD` | Su contraseña. Solo ahí: nunca en el repo ni por chat |
| `HELEN_MEROSS_API_BASE` | Opcional. Por defecto `https://iotx-eu.meross.com` (Europa). Solo `*.meross.com` por https |

La cuenta conectada desde Helen manda sobre estas. Sin ninguna, el adaptador
dice qué falta y no intenta entrar.
