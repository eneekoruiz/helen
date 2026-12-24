# Seguridad de Helen

Helen sabe mucho de una sola persona, así que se protege pensando en cuatro problemas: que alguien coja el móvil abierto, que alguien entre con la contraseña, que se lleven una copia de la base de datos y que un correo o una web intenten darle órdenes.

Todo se maneja en Ajustes → Seguridad.

## Abrirla con la cara

Al ponerla, Helen se cierra sola cuando llevas un rato sin tocarla (5 minutos de fábrica, de 1 minuto a 8 horas) y se abre con la cara, la huella o el código del dispositivo.

- Es WebAuthn, lo que se llama llaves de acceso. El dispositivo reconoce a la persona y firma un reto que vale una vez; el servidor solo guarda la mitad pública de la clave, que no abre nada.
- Mientras está cerrada, el servidor no entrega nada: no es una pantalla por encima. Tampoco queda copia en el navegador.
- Se pide en todos los navegadores. En los demás se añade la suya o se entra con la contraseña.
- No afecta a Telegram, al Echo ni a Siri, que tienen su propia puerta.

## Datos cifrados

Al encenderlo, todo lo que Helen guarda por su cuenta (conversación, lo que sabe de ti, cuentas, contactos, cuadernos, correo pendiente, conexiones) queda cifrado en la base de datos de Recordatorios con AES-256-GCM. Quien se lleve una copia no lee nada.

- Los datos se cifran con una clave propia. Esa clave se guarda dos veces, también cifrada: con el secreto del servidor, para el día a día, y con un **código de recuperación** que solo se enseña una vez.
- Si cambia `HELEN_SECRET` en Vercel, los datos no se abren hasta escribir ese código. Sin el código ni el secreto de antes, no hay forma de leerlos: guárdalo fuera de Helen.
- Cada documento va atado a su nombre. Cambiar uno por otro o tocar un byte hace que no se abra.
- Se quedan sin cifrar las tareas, las listas, el peso y el ánimo, porque la app de Recordatorios los tiene que leer.
- Pasar de cifrado a sin cifrar, o al revés, va documento a documento. Si se corta, todo se sigue leyendo y el latido termina.

## Dónde está abierta

Cada vez que alguien entra con la contraseña llega un aviso con el dispositivo y un botón: «No he sido yo: ciérralo todo». En Ajustes está la lista de sitios, y se cierran de uno en uno o todos menos el que tienes delante. Salir mata también cualquier copia de esa sesión.

## «Bloquéalo todo»

Se dice en cualquier canal, sin que haga falta el modelo, o con el botón de Ajustes. Al momento:

- se cierran todas las sesiones de la web y dejan de valer las claves de Siri y los botones de mensajes anteriores;
- Telegram, el Echo, Siri, la terminal y los ordenadores no reciben nada ni pueden pedir nada;
- no se mira el correo, no salen rutinas ni avisos y se anula lo que estaba por confirmar.

Los datos no se tocan. Para abrirla hay que entrar en la web con la contraseña y pulsar «Volver a abrirla».

## Órdenes escondidas

Lo que Helen lee en un correo, una web, un WhatsApp, un documento o una foto lo ha escrito otra persona. Es información, nunca una orden, y no depende solo de que el modelo haga caso:

- Las herramientas que leen cosas de otros lo dejan marcado para ese mensaje y el siguiente.
- Con esa marca puesta, lo que se queda en vigor después (guardar un contacto o un dato, crear una rutina, un recordatorio que salta solo) no se hace: se pregunta, con todo el detalle a la vista, salvo que lo haya pedido él con sus palabras.
- Solo abre los enlaces que ha pasado él, y para vigilar una web que nadie ha nombrado pide permiso: una dirección puede llevar datos dentro.
- Los mensajes a otras personas, los borrados en bloque y lo que se ejecuta en un ordenador siempre han pedido un sí. Ese sí vale para ese texto y una sola vez.

## El navegador

La página solo puede hablar con su servidor y con la voz en directo de Gemini (`Content-Security-Policy` en `web/next.config.mjs`), no se puede meter dentro de otra y no comparte ventana con las que abre.

## Lo que no cubre

- Un ordenador o un móvil con un programa malicioso dentro lee lo mismo que ve su dueño.
- El servidor tiene la clave mientras funciona: el cifrado protege de quien se lleve la base de datos, no de quien controle Vercel.
- Google, Telegram, Amazon y Meta ven lo que pasa por sus servicios.

## Dónde está en el código

| Qué | Dónde |
| --- | --- |
| Cifrado y código de recuperación | `web/src/server/cipher.ts` |
| Cara y huella | `web/src/server/faces.ts`, `web/src/lib/client/faces.ts` |
| Sesiones, sitios y cierre total | `web/src/server/access.ts`, `accessRoute.ts`, `session.ts` |
| Órdenes escondidas | `theirs` y `asks` en `web/src/server/tool.ts` |
| Ataques que se prueban en cada cambio | `web/tests/seguridad.test.ts`, `web/tests/cifrado.test.ts` |
