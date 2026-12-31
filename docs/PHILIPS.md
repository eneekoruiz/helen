# Philips Air+ directo (purificador AC0650/10)

Helen controla el purificador Philips por la nube de Philips, sin Home
Assistant: es el cuarto adaptador de casa (`home_assistant`, `meross`,
`philips`, `alexa`) y pasa por la misma política que los demás. El AC0650/10
es cloud-only (FUSION/MUJI): no hay CoAP local que prometer.

## Conectarlo (sin tocar Vercel)

Ajustes → Conexiones → Philips Air+: Eneko escribe el correo de su cuenta
Air+, Philips le manda un código a ese correo, lo escribe en Helen y ella lo
cambia una vez por tokens que guarda cifrados (AES-256-GCM, propósito
`philips`) en su documento oculto `philips`, igual que Meross. No se pide
contraseña, y ni el código ni los tokens pasan por el chat ni por el repo.
Sin conectar, el adaptador lo dice y no toca nada.

Por dentro: OTP de Gigya CDC (`accounts.auth.otp.email.sendCode` / `login`),
OAuth2 authorization-code + PKCE con `prompt=none` (cliente público de la app
Air+, sin secreto; si el purificador se emparejó en HomeID, se prueba también
ese cliente con la misma sesión), refresh con el refresh token y re-sellado,
descubrimiento en `prod.eu-da.iot.versuni.com/api/da/user/self/device`,
`user/self/get-id` + `user/self/signature` para el MQTT, y MQTT 3.1.1 sobre
WSS a `ats.prod.eu-da.iot.versuni.com/mqtt` con el custom authorizer de AWS
IoT (cabeceras en el upgrade, sin Origin, client id `<userId>_<uuid>`).

Es el protocolo no oficial de la app Air+, documentado por las integraciones
abiertas de Philips e implementado desde esa especificación, no copiado de
ninguna. Philips puede cambiarlo o limitarlo cuando quiera; si la conexión
caduca, Helen lo dice y se reconecta con otro código.

## Qué hace

- `kind: purifier`, acción `set_mode` con `gentle` (suave), `sleep` (sueño) y
  `turbo`, además de encender y apagar. En el AC0650 el modo es la propiedad
  NCP `D0310C` del puerto Control: gentle 1, sleep 17, turbo 18. Encender y
  apagar es el shadow de AWS (`powerOn`); un modo escrito con el purificador
  apagado se ignora, así que primero se enciende.
- Todo se lee de vuelta en la misma sesión (shadow + puerto Status,
  `D0310C`/`D0310D`): un modo que no se comprueba consta desconocido, nunca
  hecho. Nada sondea: solo se habla con Philips cuando Eneko lo pide o salta
  la geovalla, y la lista de aparatos se cachea en memoria 10 minutos.
- Geovalla: llegada a casa confirmada → sueño; salida confirmada → turbo;
  ubicación desconocida → nada. Solo salta con una llegada/salida fresca por
  `/api/aqui` y con Philips conectado; si falla, se avisa, no se finge.

## Límites

Sin API oficial; el firmware o la nube pueden romperlo. Hace falta que el
purificador esté en la app Air+ (o HomeID) con ese correo. Sin Home
Assistant, por decisión de Eneko.
