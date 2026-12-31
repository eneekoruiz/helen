# Auditoría — experimento sitios habituales (no final, no fusionar sin auditoría)

Claude: audita exigentemente. No es versión final.

## Qué cambia
Modelo genérico lugar/servicio/proveedor en `src/assistant/places.ts`:
categoría libre, múltiples sitios por categoría y persona, horarios +
excepciones, vía de cita sin guardar credenciales/TIS, aprendizaje al
decirlo la persona, resolución por cercanía si la ubicación cambia.
Tests en `tests/assistantPlaces.test.ts`, diseño en
`docs/sitios-habituales.md`. Cero cambios en producción, ninguna cita real.

## A juzgar
1. ¿El modelo abarca de verdad cualquier servicio automatizable o falta algo
   (recurrencia, profesional concreto, sede, idioma, accesibilidad)?
2. ¿La frontera de secretos es suficiente? ¿Qué más no debe guardarse nunca?
3. Umbral de cercanía y desempates: ¿25 km y preferido es lo correcto?
4. Persistencia y MCP: dónde debe vivir y con qué permisos.
5. Valor frente a guardar esto en memoria libre: ¿aporta estructura real?

## Veredicto pedido
Fusionar / seguir probando / archivar / borrar, con mejoras concretas y
criterio de cierre verificable.

## Ampliación: reservas genéricas
Añadida capa de reservas sobre el mismo modelo: categoría abierta, estados
borrador/preparada/esperando-pago/confirmada/cancelada/caducada, modos de
pago, retención con caducidad, cancelación y checkout preparado.
A juzgar además: ¿la frontera sí/pago es suficiente en todos los sectores?
¿Faltan acompañantes, accesibilidad, idioma, reembolsos parciales, lista de
espera? ¿Cómo se verifica que una reserva quedó confirmada de verdad?
Ninguna reserva ni pago real en el experimento.
