# MCP eficiente: sin interfaz visual

Especificación (Eneko, 2027-01-01): una IA no necesita interfaz visual ni clics
de navegador, que gastan tokens. Lo suyo es MCP/API para extraer, editar y
añadir datos en un viaje, en lote y sin duplicar al reintentar.

## Auditoría previa

Ya existía lote en `apuntar` (20), `completar_tareas` (30), `compra`,
`comidas`, `entreno`, `finanzas` y `cuadernos`, y deduplicación al apuntar la
misma tarea (misma lista, título y fecha). Faltaba:

- Saber si algo se creó o ya estaba: la respuesta no lo distinguía, y el
  repetido dentro del mismo lote sí duplicaba.
- Referencias exactas: las respuestas no traían id ni ref, así que editar o
  completar obligaba a buscar por título, con ambigüedad.
- Paginación: `ver_tareas` cortaba a 20 y decía cuántas más había, sin forma
  de seguir.
- Cambios distintos por tarea: `cambiar_tareas` aplicaba el mismo cambio a
  todas; N cambios distintos eran N llamadas.
- Descubrimiento: editar, borrar y crear eventos no salían en `tools/list`;
  había que llamar a `herramientas` y luego a `usar` (dos viajes extra).

## Lo implementado

- `apuntar`: lote idempotente también dentro del lote; respuesta con
  `apuntado` y `ya_estaba`, cada tarea con su `ref` (#…).
- `ver_tareas`: `limite` (1–100), `desde` con `siguiente_desde` en la
  respuesta, `total`, y `breve: true` (solo ref, título y cuándo).
- `cambiar_tareas`: `cambios: [{cual, …}]`, un cambio distinto por tarea,
  hasta 30 en una llamada; el que falla vuelve en `sin_cambiar` con el motivo
  y los demás se aplican. `cual` acepta la ref.
- `completar_tareas` y `borrar_tareas`: devuelven ref + título.
- MCP `tools/list`: `cambiar_tareas`, `borrar_tareas` y `crear_evento` salen
  directas. Borrar sigue esperando el sí de Eneko (`needs_approval`); nada se
  aprueba por la IA.
- Instrucciones del MCP: lote, idempotencia, refs y paginación, sin pantalla.

## Ejemplo

Antes, meter 7 recordatorios que faltaban y corregir 3: descubrir la
herramienta de edición (2 llamadas), 1 lote de alta sin saber qué ya estaba,
una lectura de comprobación por título y 3 llamadas de edición: ~7 viajes y
riesgo de duplicar si algo se corta.

Ahora: 1 `apuntar` con las 7 (la respuesta separa creadas de `ya_estaba` y da
las refs) y 1 `cambiar_tareas` con `cambios` para las 3: 2 viajes, y
reintentar cualquiera de las dos no duplica.

## Queda

- Salud/analíticas (Osakidetza) no tiene API pública: sigue necesitando
  sesión con su identificación; no se simula con clics.
- Otras lecturas grandes (`buscar_en_todo`, historial) aún no paginan; se
  hará cuando un caso real lo pida, no por especular.
