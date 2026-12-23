# Contraseñas y papeles, a tu gestor

Le dices una contraseña como te salga y acaba en tu [gestor](https://passwordmanager-alpha.vercel.app), sin que Helen la lea ni se la quede.

## Conectarlo (una vez)

1. En Helen: **Ajustes → Gestor de contraseñas → Conectar**. Te da un código que dura quince minutos.
2. En el gestor, desbloqueado: **Ajustes → Conectar con Helen**. Pégalo y dale a Conectar.

Sin conectarlo también vale: la tarjeta la copia y te abre el gestor con lo demás ya escrito.

## Contraseñas

| Dices | Pasa |
|---|---|
| «La contraseña de Netflix es perro123» | Sale una tarjeta con ella puesta. Le das a guardar y va al gestor |
| «Apunta que la del wifi es casa1234, y compra leche» | La tarjeta y, aparte, la leche en la compra |
| «Ponme una contraseña nueva para Vinted» | La genera la tarjeta: 20 caracteres |
| «¿Cuál era la de Gmail?» | Te abre el gestor. Helen no puede mirarlo |

El gestor la recoge al desbloquearse y te pregunta dónde guardarla. Si es de una cuenta que ya tenías, la de antes pasa al historial.

**No las digas por Telegram, el Echo o Siri.** Helen no las guarda, pero ahí quedan en el historial de otros. Con la voz en directo y en las notas de voz, el audio pasa por Gemini: mejor escribirlas.

## Papeles

Mándale la foto de una garantía, una factura, el DNI, la ITV o un seguro, o cuéntaselo («el DNI me caduca el 3 de marzo de 2036»). Lo apunta en **Caducidades** de Recordatorios, con aviso un mes antes (quince días en las garantías), y te abre el gestor ya relleno para que guardes allí la foto.

- Una factura sin más datos cuenta con los tres años de garantía que marca la ley en España para lo nuevo.
- Si pone hasta cuándo se puede devolver, te lo recuerda ese día.
- Los números del documento no los apunta en ningún sitio.

## Qué ve cada uno

- **El navegador** tapa la contraseña antes de enviar o guardar nada: a Helen le llegan puntos. Al dar a guardar, la cifra con una clave pública que solo abre tu gestor (RSA-OAEP y AES-GCM).
- **El servidor** guarda el paquete cerrado hasta que el gestor lo recoge, y del código, solo su huella.
- **El gestor** hizo esa pareja de claves para esto. La privada va dentro de tu bóveda, en una nota cifrada.
- **El modelo** no recibe nunca una contraseña escrita, venga de donde venga: el servidor vuelve a mirar cada mensaje antes de pasárselo.

Si desconectas, lo que estuviera esperando se pierde.
