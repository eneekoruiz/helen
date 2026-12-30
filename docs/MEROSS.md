# Meross directo (sin Home Assistant)

Helen puede controlar los aparatos Meross de la cuenta de Eneko directamente,
sin Home Assistant de por medio: es el tercer adaptador de casa
(`home_assistant`, `meross`, `alexa`) y pasa por la misma política que los
demás. Una estufa enchufada a un enchufe Meross se enciende cuando la pide, con
tiempo acotado (120 minutos como mucho, 45 por defecto) y apagado automático; un
enchufe cualquiera espera su sí; apagar siempre se puede; y un estado que no se
puede leer de vuelta consta `unknown`, nunca éxito.

## Conectar Meross (usuario normal, sin Vercel)

En Helen: **Ajustes → Conexiones → Meross**. Escribe el correo y la
contraseña de tu cuenta Meross (los de la app) y toca «Conectar Meross».
Helen entra una vez en Meross para comprobarlos, te enseña tus aparatos y
guarda la cuenta cifrada (AES-256-GCM) en su documento oculto `meross`,
igual que guarda el token de Google. La contraseña nunca vuelve al
navegador, nunca va por chat y no hay que tocar ningún servidor.
«Desconectar Meross» la olvida. Si la contraseña está mal, no se guarda
nada y Helen dice el error que devolvió Meross.

¿Por qué no un botón OAuth como Google? Meross solo da *account linking*
OAuth a plataformas grandes (Google Home, Alexa, SmartThings); no hay
registro público de desarrolladores para que una Helen cualquiera pida
permiso con un toque. Este formulario dentro de Helen es el equivalente:
conectar e iniciar sesión en segundo plano, sin claves en Vercel. Si algún
día Meross abre OAuth a terceros, el botón sustituirá al formulario y el
resto no cambia.

Ojo: la contraseña que vale es la de la cuenta de la **app** Meross. Si la
cuenta se creó con código por correo o con Google/Apple y no tiene
contraseña, hay que crearle una desde la app (perfil → seguridad) antes de
conectar aquí. Si la cuenta tiene verificación en dos pasos (MFA), el
inicio de sesión fallará y Helen lo dirá con el código que devuelva
Meross; este adaptador no pide códigos.

## Respaldo del que instala: variables en Vercel

Solo para quien instala Helen y prefiere no conectar la cuenta desde la
web. En el proyecto de Helen en Vercel, *Settings → Environment Variables*
(Production), y luego redesplegar para que entren:

| Variable | Valor |
| --- | --- |
| `HELEN_MEROSS_EMAIL` | El correo de la cuenta Meross (el de la app Meross). |
| `HELEN_MEROSS_PASSWORD` | La contraseña de esa cuenta. Solo ahí: nunca en el repo ni por chat. |
| `HELEN_MEROSS_API_BASE` | Opcional. Por defecto `https://iotx-eu.meross.com` (Europa). Solo se aceptan dominios `*.meross.com` por https. |

La cuenta conectada desde Helen manda sobre las variables. Sin ninguna de
las dos, el adaptador responde `ready: false` con el motivo y no intenta ni
iniciar sesión. Conectar no enciende nada: solo habilita listar, leer
estado y, cuando se le pida con la política de siempre, encender/apagar.

## Primera prueba real: listar y leer, nunca encender

Con Meross conectado (o las variables puestas y el despliegue hecho), la primera prueba es de solo
lectura, en este orden:

1. `GET /api/agent/v2/home/devices?adapter=meross` — lista los aparatos de la
   cuenta con su `entityId` (`meross:<uuid>:<canal>`), nombre y tipo. En la
   lista el estado es `unknown` si consta conectado y `unavailable` si no:
   listar no interroga a ningún aparato.
2. `GET /api/agent/v2/home/devices/state?adapter=meross&entityId=meross:<uuid>:<canal>`
   — lee el estado real de ese canal desde el propio aparato.

Solo cuando el nombre y el estado cuadran con lo que hay en casa tiene
sentido encender o apagar algo, y la primera vez que sea algo conocido y sin
riesgo (una lámpara), no la estufa. Si un nombre no cuadra con ningún aparato
conocido, no se toca: se revisa en la app Meross qué es.

En la conversación, la herramienta `casa_conectada` hace lo mismo: «estado»
dice qué falta de cada adaptador, «entidades» lista Home Assistant y Meross, y
encender/apagar por nombre busca en los dos.

## Cómo funciona (protocolo no oficial)

Meross no publica una API. Esto implementa, desde la especificación que la
comunidad ha documentado (binding de openHAB, notas del protocolo de
MerossIot), el mismo protocolo que usa la app de Meross. No se ha copiado
código de esos proyectos.

- **HTTP** contra `iotx-eu.meross.com`: `POST /v1/Auth/signIn` (la contraseña
  viaja como su MD5 dentro de los parámetros firmados, que es lo que el
  protocolo exige), `POST /v1/Device/devList` con el token, y
  `POST /v1/Auth/logout` siempre al terminar, también si la lista falla.
- **Control por MQTT sobre TLS** (puerto 443) al broker que Meross indica
  para la cuenta/aparato: estado con `Appliance.System.All`, encender/apagar
  por canal con `Appliance.Control.ToggleX`, y lectura de vuelta en la misma
  sesión antes de decir que está hecho. Sin dependencia nueva: el cliente
  MQTT 3.1.1 mínimo vive en `web/src/server/meross.ts`.
- **Canales**: un enchufe simple es el canal 0. En una regleta, cada toma es
  un aparato propio (canales 1..n, con el nombre que tenga en la app); el
  canal 0 de una regleta, que las conmuta todas, no se expone.
- **Tipos**: bombillas `msl*` cuentan como luz; el resto, como enchufe. Si el
  nombre dice estufa/calefacción/radiador, cuenta como estufa con toda su
  política, sea cual sea el aparato. Temperatura no: un Meross de los que se
  controlan aquí solo se enciende y se apaga.

## Límites y riesgos, dichos claros

- **No oficial**: Meross puede cambiar el protocolo o cerrarlo sin avisar.
  Si deja de funcionar, Helen lo dirá como error; no fingirá control.
- **Rate limit serio (error 1301)**: Meross cuenta los inicios de sesión sin
  cerrar; pasarse puede suspender la cuenta unas horas (la documentación de
  openHAB habla de 8–10 horas). Por eso cada login va con su logout, la lista
  se cachea 10 minutos en memoria del servidor, nada sondea en segundo plano
  y ante un 1301 no se reintenta: se espera. Aun así, muchos arranques en frío
  de Vercel en poco tiempo son muchos logins; si aparece el 1301, toca esperar
  y no insistir.
- **La contraseña guardada** es la de la cuenta entera: quien la tenga
  controla la casa. Por eso vive cifrada en el documento oculto de Helen
  (o en Vercel, si se usó el respaldo), no se registra en logs (la del
  entorno está en la lista de redacción) y el adaptador se niega a mandarla
  a un dominio que no sea de Meross. Desconectar en Ajustes la olvida.
- **Estado en la lista**: `unknown` no es «apagado». El estado de verdad se
  lee aparato a aparato, y si el aparato no contesta, consta desconocido.
- Aparatos que no sean enchufes/bombillas (puerta de garaje, sensores,
  termostatos Meross) saldrán en la lista si la cuenta los tiene, pero el
  control implementado es encender/apagar por canal; no des por hecho que un
  aparato raro responde a eso hasta leer su estado.
