# Extras de Helen

Se piden hablando, en cualquier canal.

| Para qué | Ejemplo | Notas |
| --- | --- | --- |
| Vigilar una web | «Avísame cuando salgan las notas en https://…» | Solo https y páginas públicas. Cada hora o cada día. Tras 5 fallos lo dice y mira 4 veces menos. Si la página pide entrar, propone hacerlo con el PC. |
| Plan de estudio | «Tengo Redes el 15 de enero, unas 20 horas» | Bloques de 50 minutos, de 10 a 14 y de 16 a 21 si no dices otra cosa, hasta 4 al día. Pregunta antes de apuntarlos. «Rehaz el plan» los recoloca sin duplicar. |
| Gastos | «He gastado 12 con 50 en el menú», o la foto del tique | Categorías, total del mes y tope mensual. |
| Cumpleaños | «El cumple de Ane es el 3 de marzo» | Avisa la víspera y el día, con la felicitación lista. |
| El tiempo | «¿Cojo paraguas?» | Open-Meteo, sin clave. La primera vez pregunta tu ciudad y la recuerda. |
| Al llegar | «Cuando llegue a casa, recuérdame la lavadora» | Necesita la automatización de abajo. |
| Cuando pase algo | «La próxima vez que hablemos del TFG…», «cuando conteste Javi…» | Coincide por palabras, caduca a los 90 días, como mucho 3 veces. «Cuando conteste» necesita un PC con WhatsApp. |

## Automatización del iPhone para «al llegar»

1. Atajos → Automatización → + → Llegada → elige el sitio (casa, uni…) → «Ejecutar inmediatamente».
2. Añade tu atajo de Helen (el de Siri), o una acción «Obtener contenido de URL» a `/api/ask` igual que la suya.
3. Como texto pon `he llegado a casa` (o el sitio, con el mismo nombre que usas al pedir el recordatorio).
4. Añade «Mostrar notificación» con la respuesta.

Se repite una vez por sitio.
