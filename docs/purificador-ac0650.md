# Purificador Philips AC0650/10

Implementado de verdad en Helen: ver `docs/PHILIPS.md`.

- Conexión en Ajustes → Conexiones → Philips Air+: correo + código OTP que
  Philips manda a ese correo, OAuth PKCE, tokens sellados (`philips`).
- Control por MQTT WSS (Versuni/AWS IoT, custom authorizer) y NCP
  `D0310C`: gentle 1, sleep 17, turbo 18, con lectura de vuelta.
- `kind: purifier`, acción `set_mode`; geovalla casa → sueño, fuera → turbo,
  desconocida → nada.
- Sin credenciales en el repo ni en el chat: falta solo que Eneko conecte
  su cuenta en Conexiones para verificar el estado real de su purificador.
