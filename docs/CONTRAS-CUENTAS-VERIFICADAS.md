# Cuentas verificadas camino de Contras

Herramienta MCP `cuenta_verificada` (también por `herramientas`/`usar`):

- `estado`: conexión con Contras en `conexion_contras` (`conectado`,
  `codigo_esperando`, `codigo_caducado` o `sin_conectar`, con el paso exacto
  que sigue y sin enseñar el código ni ninguna clave), paquetes esperando y
  cada cuenta registrada con su estado (`falta_contrasena` o `en_buzon`).
  El mismo estado sale en la API, en `conexiones.contras` de
  `GET /api/agent/v2/health` y de `GET /api/agent/v2/capabilities`.
- `registrar`: apunta la prueba de una o varias cuentas —`servicio`,
  `usuario`, `url` https, `comprobada_el`— con los mismos límites que Contras
  exige al abrir. Quedan `falta_contrasena`.
- `dejar_paquete`: deja en el buzón cifrado un paquete ya sellado con la
  clave pública de la bóveda (`sealVerifiedAccount` de Contras, o el
  equivalente `sealVerifiedAccount` de `web/src/server/verifiedAccounts.ts`)
  y marca la cuenta `en_buzon`. Nada se guarda en Contras sin que Eneko
  toque Guardar al recogerlo.

La contraseña en sí nunca pasa por MCP ni por el chat. Dos entradas seguras:

1. La tarjeta segura de la web de Helen: `contrasena` con `url` y
   `comprobada_el` sella en el navegador de Eneko con `url` y `verifiedAt`,
   sin recortar la contraseña, y va al buzón.
2. Un paquete ya sellado donde la contraseña entró por una vía segura.

Lo que esto no resuelve: ni Helen de Muse ni tu Helen local tienen la
contraseña de una cuenta probada en otro sitio, y Secure Vault no la deja
extraer. Sin esa entrada, la cuenta queda registrada como
`falta_contrasena`, dicho claro, sin fingir la inyección.
