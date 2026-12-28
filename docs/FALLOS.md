# Fallos de Helen

Helen apunta lo que hace mal y no lo da por arreglado hasta comprobarlo. Se ve en Control, «Fallos».

## Cómo se apunta

- **Sola:** una herramienta o un latido revienta (un `ToolError` no cuenta), el modelo no contesta o contesta vacío, da por hecho algo que no ha hecho, él la corrige en el mensaje siguiente o deshace en menos de 2 minutos, tarda más de 30 s, falla la voz en directo o falla la pantalla.
- **Porque él lo dice:** «has funcionado mal», «eso ha estado mal, guárdalo para Claude», «apunta este fallo», o en Control, «Fallos». También lo deduce ella de una corrección clara; una broma, un «no» suelto o un error de él no cuentan.
- **Repaso diario:** Google sin permiso, el webhook de Telegram, un ordenador «siempre encendido» que lleva días sin aparecer y el latido parado. Avisa una vez y se cierra solo cuando vuelve a ir.

«¿Qué has entendido?» y «¿por qué has hecho eso?» explican la última respuesta sin preguntar al modelo.

## Qué se guarda y dónde

En el documento oculto `failures` de su cuenta de Recordatorios, cifrado como los demás si tiene el cifrado puesto. De cada fallo: los últimos 6 mensajes, lo que pidió y con qué herramientas, lo que esperaba, el error, canal, dispositivo, modelo, versión, lo que tardó y por qué cree ella que pasó. Los iguales se juntan con un contador. Como mucho 100; los arreglados hace más de 60 días se van.

No se guardan contraseñas, secretos del servidor ni números de tarjeta o cuenta (`clean` en `server/failures.ts`). «Borrar la conversación» quita sus palabras de los fallos. El rastro de los últimos 20 turnos está en el documento `chat`.

## Cómo se comprueba

Abierto → En ello (pasado a una IA) → Por comprobar (hay versión nueva) → Arreglado, o Ha vuelto.

- Los que nacen de una frase la vuelven a probar en seco con cada versión y de noche: se mira qué herramienta pediría el modelo, sin ejecutar nada. Como mucho 10 llamadas cada vez.
- Los demás se dan por arreglados tras 7 días con versión nueva sin repetirse (los de una herramienta, además, si ha vuelto a funcionar).
- Con cada versión se prueban también frases que antes salían bien; si dos veces salen distinto, se abre un fallo.
- Mientras están abiertos, los que se parecen a lo que él acaba de decir le llegan a Helen como aviso (tres como mucho). Nunca cambian permisos.

## Para la IA que lo arregla

El encargo sale cuando él toca «Pasárselo a Claude», o de noche si lo ha permitido, al proyecto que elija en Ajustes, «Fallos». También puede copiar el informe.

1. **Lee el informe.** «Qué esperaba» es lo que tenía que pasar; «Qué hizo», las herramientas y sus valores; «Frase para probar», la entrada y lo que debía pedir.
2. **Reprodúcelo** con una prueba en `web/tests` (`World` de `tests/fakes.ts` finge Recordatorios y el modelo). Con datos inventados.
3. **Arréglalo, abre una PR y no la fusiones.**

El repositorio es público y el informe lleva su conversación: ni el informe, ni sus frases, ni sus nombres van al código, las pruebas, los commits, las incidencias o la PR. Nada lo sube a ningún sitio solo.

El fallo no lo cierras tú: al desplegarse pasa a «Por comprobar» y Helen lo comprueba como se explica arriba.

## Sugerencias

Las ideas de mejora, suyas y de Helen, van en otro registro (`suggestions`, herramienta `sugerencia`, Control, «Sugerencias»): cada una guarda de quién es (`eneko` o `helen`), su estado (pendiente, hecha o descartada) y cuántas veces se ha dicho. La misma idea repetida mientras está pendiente se junta con un contador en vez de duplicarse. Como mucho 100; al llenarse salen primero las hechas y descartadas más viejas y luego las de Helen. Una idea tuya pendiente no se va nunca sola. Se limpian igual que los fallos: nada de contraseñas ni números de tarjeta.

## Turno de noche (punto 47)

Entre las 3 y las 5, Helen escribe en cada fallo abierto (tres como mucho) lo que sabe de él: causa probable, dónde mirar y qué prueba lo demuestra. No usa el modelo y no toca Sugerencias.

En Ajustes, «Fallos», puedes encender «Que lo arregle de noche». Entonces le pasa el fallo que más se repite a la IA que tenga cupo de sobra, uno por noche y solo si hay un ordenador encendido. Es el mismo encargo que el del botón: una rama y una PR que nadie fusiona. Solo cuentan como intento las noches en que lo ha pasado de verdad, y a la tercera para y lo dice.

Se apaga en Control, Funciones, «Turno de noche».
