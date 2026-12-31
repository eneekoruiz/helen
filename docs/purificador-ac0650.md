# Purificador Philips AC0650/10

## Compatibilidad
- Listas CoAP incluyen AC0650/10, pero propietarios reportan cloud-only y proyectos Air+ lo tratan como FUSION MQTT cloud. Prueba local obligatoria antes de prometer.
- Modos: Gentle/Sleep/Turbo (Auto según perfil). PM2.5 y filtro en cloud.

## Prueba IP/MAC
1. Router DHCP: MAC e4:bc:96:19:9a:3f -> IP, reservar fija.
2. PC misma red: `pip install aioairctrl`, `aioairctrl -H <IP> status --json`.
3. Responde: cliente CoAP local en runner. No responde: cliente Air+ cloud MQTT no oficial con login seguro, o Alexa rutinas.

## Geovalla
Entrada casa confirmada permanencia -> sueño. Salida confirmada -> turbo. Desconocida: nada. Lectura de vuelta siempre.

## Límites
Sin API oficial; firmware puede cerrar local; PC encendido para CoAP; cloud puede romperse; no Home Assistant por decisión Eneko.

## Auditoría para Claude
Auditar exigentemente, no versión final, buscar mejoras y valor real.

## Vía cloud activada en código (2026-12-31)
Eneko acepta pasar por Philips. Cliente `src/assistant/philipsCloud.ts`: OAuth PKCE/email+código, tokens cifrados en almacén seguro, refresh, descubrimiento dispositivos, MQTT WSS AWS IoT Versuni, shadow update sueño/turbo y lectura de vuelta con reintentos acotados. Geovalla: casa confirmada sueño, salida turbo, desconocida nada.
Falta solo login de Eneko en Helen Ajustes -> Conexiones -> Philips Air+ (formulario seguro, nunca chat): email Air+, código email o redirect OAuth pegado en formulario. Sin eso no hay tokens ni thingName y no se puede verificar estado real.
Límites: protocolo no oficial puede romperse; no Home Assistant.
Auditoría: no versión final, auditar exigentemente, buscar mejoras y valor real.
