# Sin funciones falsas

Regla de Eneko: lo que no funcione de verdad no se ofrece. O sale en «Próximamente», con quién lo hace mientras tanto, o no sale. Y no hay botones bajo cada mensaje: los fallos se deducen de lo que él dice.

La lista que se ve en Control → «Gestiones» y la que usa Helen al hablar es una sola: [`web/src/lib/proximamente.ts`](../web/src/lib/proximamente.ts). Lo que hace cada una de las dos asistentes, en [`MATRIZ-CAPACIDADES.md`](MATRIZ-CAPACIDADES.md).

## En «Próximamente» porque Muse ya lo hace bien

Leer y mandar WhatsApp, llamar por teléfono, elegir la música en Spotify, Instagram, comprar y llenar el carro, reservar viajes y restaurantes, seguir un vuelo, trámites (cancelar, cambiar de tarifa), crear imágenes y vídeos, y entrar en webs con tu usuario. Si se lo pides a Helen, no lo intenta a medias: te dice que lo lleva Muse y qué puede hacer ella mientras (dejarte el mensaje escrito, comparar ofertas, llevar la lista).

## En «Próximamente» porque falta algo tuyo

Luces, enchufes y estufa (un Home Assistant en casa), la app del iPhone (instalarla) y saber quién habla por la voz (un altavoz que no mande tu voz fuera).

## Funciona, y su requisito se dice donde se usa

- Tus ordenadores y las conversaciones de tus IA: con el ordenador encendido y Helen instalada en él. Sin eso consta como «no observable», nunca con un estado inventado.
- «Oye Helen»: con la tablet o la web abierta, o en Windows. Con el móvil bloqueado, no.
- Alarmas: suenan por avisos y ordenadores. La que no puede fallar va en el reloj del móvil.
- Dónde estás y cuánto llevas sentado: con la app del iPhone o si lo cuenta Muse. Si no lo sabe nadie, Helen no lo adivina.
