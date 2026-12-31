# Sitios y servicios habituales (genérico)

Funcionalidad preparada para todo lo que suele ser el mismo sitio: médico,
gimnasio, dentista, peluquería, taller, biblioteca, farmacia, veterinario,
academia… Categoría libre, máxima apertura.

## Modelo (`src/assistant/places.ts`)
- `HabitualPlace`: categoría, nombre, persona (varias por persona/categoría),
  dirección y coordenadas opcionales, horarios semanales + excepciones,
  vía de cita (web/teléfono/app/presencial/email/sin cita) y si Helen puede
  prepararla dejando solo el sí final.
- **Sin credenciales ni identificadores**: la vía declara qué pedirá
  (p. ej. identificador sanitario, apellido, fecha de nacimiento), nunca los
  valores. `assertNoSecrets` rechaza campos sensibles al aprender.
- **Aprendizaje**: cuando la persona dice «mi médico es…», `learnPlace`
  guarda/actualiza sin duplicar, con procedencia (`learnedFrom`).
- **Ubicación cambiada**: `resolvePlace` usa el habitual si está cerca
  (umbral configurable, 25 km); si queda lejos, el más cercano de la
  categoría con coordenadas, explicando el motivo.
- **Horarios**: `isOpenAt` con excepciones por fecha (festivos, horario
  especial) para avisar solo cuando no es el horario normal.

## Flujo de cita (sin pedirla de verdad en este experimento)
1. Resolver sitio por categoría/persona/ubicación.
2. Comprobar horario y vía; preparar todo lo preparable.
3. Identificadores solo por vía segura en el momento, nunca en memoria.
4. Confirmar solo con el sí de la persona a la cita concreta.

## Ejemplos
Médico (web, preparable), gimnasio (sin cita, horario especial en festivo),
dentista (teléfono), peluquería de otra persona (app): en `PLACE_EXAMPLES`.

## Pendiente para producción
Persistencia en la memoria/documentos de Helen, herramienta MCP
(`sitios`), geocodificación de direcciones, horarios desde fuente oficial
cuando exista, y adaptadores de cita por proveedor tras la vía genérica.

## Reservas genéricas (ampliación)
Cualquier cosa reservable/confirmable con web, categoría abierta: cine,
teatro, restaurante, tren, autobús, vuelo, hotel, eventos/conciertos,
clases, museo, escape room, pista deportiva, sala de biblioteca, taller/ITV,
peluquería, médico… y lo que venga.

Flujo: Helen prepara todo —opción, hora, butacas/mesa/asiento, precio
estimado, alternativas, política de cancelación, caducidad de la retención
y URL de checkout— y se para en el último paso. Estados: borrador →
preparada → (esperando-pago) → confirmada / cancelada / caducada.
**Sin sí explícito a esa reserva no se confirma, y el pago online lo hace
la persona**: `confirmReservation` sin sí lanza error, y con sí pero sin
pagar queda en `esperando-pago`. Nunca se guardan tarjetas ni credenciales.
Ejemplos de 16 sectores en `RESERVATION_EXAMPLES`.
