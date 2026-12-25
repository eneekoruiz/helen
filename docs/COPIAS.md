# Copias y exportación

Dos cosas distintas:

- **La exportación completa** (`GET /api/export`, botón «Descargar exportación completa» en el panel): un archivo
  `ellen-export-AAAA-MM-DD.json` con todo lo tuyo, legible. Es la copia que vive **fuera** de Recordatorios: guárdala
  donde guardas tus papeles importantes.
- **Las copias automáticas**: Ellen guarda una al día (y las que hagas a mano con «Hacer copia ahora»), las tres
  últimas, en el documento oculto `backup` de tu cuenta de Recordatorios, comprimidas. Si tienes el cifrado activado,
  ese documento va cifrado como los demás.

Las copias automáticas protegen de un borrado o de un documento que se estropea. **No** protegen de perder la cuenta
de Recordatorios, porque viven dentro de ella. Para eso está la exportación descargable.

## Qué lleva la exportación

- `documents`: los documentos ocultos de Ellen (memoria, comidas, dinero, contactos, cuadernos, ajustes, equipo,
  fallos, sugerencias…), **descifrados** si estaban cifrados.
- `recordatorios`: tus tareas, tus listas, las secciones, los ciclos y tus preferencias de la app.
- `journal`: las entradas del diario (peso, ánimo, conversaciones…), hasta 5000, las más recientes. Si hay más, el
  archivo lo dice con `journalTruncated: true`.

Si los datos comprimidos pasan de 3 MB, la copia automática no se guarda (pesaría en cada sincronización) y Ellen lo
dice; la exportación descargable sigue funcionando igual.

## Qué queda fuera, y por qué

El propio archivo lo lista en `excluded`. En resumen, nunca sale ninguna credencial:

- `access` (sesiones abiertas), `devices` (claves de tus aparatos), `google` (tokens de Google), `vault` (la llave
  del gestor de contraseñas) y la fila `helen_keys` (la llave del cifrado).
- Las copias automáticas (`backup`): la exportación ya es una copia.
- Las filas ocultas `user_preferences_*` tal cual: lo que valía de ellas va descifrado en `documents`.
- De las preferencias se quita cualquier clave que huela a credencial (`token`, `secret`, `password`…).

Tampoco es una copia de todo lo demás: no lleva tu correo ni tu Drive (eso sigue en Google), ni los archivos locales
de tus ordenadores. De los ordenadores solo va lo último que le contaron a Ellen, dentro del documento `pc`.

## Restaurar una copia

Desde el panel, «Restaurar» en la copia que quieras (pide tocar dos veces). Repone encima de lo de ahora:

- los documentos de la copia,
- sus tareas y sus listas (una tarea borrada después de la copia vuelve).

Lo que sea más nuevo que la copia y no esté en ella **no se borra**: restaurar nunca destruye datos nuevos. Si algo
cambió después de la copia y también estaba en ella, gana la copia: para eso se restaura.

No se pueden reponer desde aquí las secciones, los ciclos, las preferencias de la app ni el diario: la interfaz de
escritura de Recordatorios solo admite tareas y listas. Esas partes sí van en la exportación, para leerlas o
recuperarlas a mano si hiciera falta.
