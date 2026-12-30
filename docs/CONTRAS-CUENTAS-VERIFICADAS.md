# Cuentas verificadas camino de Contras

Herramienta MCP `cuenta_verificada` (también por `herramientas`/`usar`):

- `estado`: conexión con Contras en `conexion_contras` (`conectado`,
  `codigo_esperando`, `codigo_caducado` o `sin_conectar`, con el paso exacto
  que sigue y sin enseñar el código ni ninguna clave), paquetes esperando,
  la clave pública de la bóveda (`clave_publica`: solo sirve para cerrar un
  paquete) y cada cuenta registrada con su estado:

  | Estado             | Qué significa                                                                                     |
  | ------------------ | ------------------------------------------------------------------------------------------------- |
  | `falta_contrasena` | Probada, pero nadie ha escrito su contraseña. También si se desconectó Contras antes de recogerla |
  | `en_buzon`         | Va cifrada y espera a que Eneko abra Contras y toque Guardar                                      |
  | `recogida`         | Contras ya la ha sacado del buzón, o Eneko ha dicho que la tiene                                  |
  | `descartada`       | Eneko ha dicho que no le hace falta. No se le vuelve a pedir                                      |

  El mismo estado sale en la API, en `conexiones.contras` de
  `GET /api/agent/v2/health` y de `GET /api/agent/v2/capabilities`.
- `registrar`: apunta la prueba de una o varias cuentas —`servicio`,
  `usuario`, `url` https, `comprobada_el`— con los mismos límites que Contras
  exige al abrir. Quedan `falta_contrasena`, y a Eneko le llega un aviso al
  día con las que esperan. Cada cuenta se distingue por servicio y usuario: dos
  del mismo sitio no se pisan. Caben 300 sin resolver.
- `dejar_paquete`: deja en el buzón cifrado un paquete ya sellado con la
  `clave_publica` que da `estado` (`sealVerifiedAccount` de Contras, o el
  equivalente `sealVerifiedAccount` de `web/src/server/verifiedAccounts.ts`)
  y marca la cuenta `en_buzon`. Nada se guarda en Contras sin que Eneko
  toque Guardar al recogerlo.

La contraseña en sí nunca pasa por MCP ni por el chat. Dos entradas seguras:

1. La web de Helen, en Control → Correo → **Cuentas sin guardar**: cada cuenta
   probada sale con su botón «Guardar». Eneko escribe la contraseña, se sella en
   su navegador con `url` y `verifiedAt` y la cuenta se cierra sola. Pedirlo
   hablando («guarda la contraseña de Netflix») abre esa misma tarjeta. La
   contraseña va intacta: si empieza o acaba con un espacio, lo avisa. Una que
   genere la tarjeta va sin `verifiedAt`, porque nadie la ha probado todavía.
2. Un paquete ya sellado donde la contraseña entró por una vía segura.

Lo que esto no resuelve: ni Helen de Muse ni tu Helen local tienen la
contraseña de una cuenta probada en otro sitio, y Secure Vault no la deja
extraer. Sin esa entrada, la cuenta queda registrada como
`falta_contrasena`, dicho claro, sin fingir la inyección.
