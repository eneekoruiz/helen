# Matriz honesta de capacidades (2026-12-27)

Qué hace cada una de las dos asistentes de verdad. Estados:

- **de verdad**: lo ejecuta y comprueba.
- **con requisito**: hecho y probado aquí, pero necesita algo tuyo encendido o instalado.
- **sin probar en tu iPhone**: escrito, compilado y con sus pruebas; falta instalarlo.
- **Muse**: lo hace ella; en Helen sale en «Próximamente».
- **en parte**: lo que hay y lo que falta, dichos en la fila.

Reparto (`web/src/lib/proximamente.ts`): Muse, lo conectado a internet; Helen, tu vida, tus datos y tus ordenadores.

| Función | Estado | Quién lo hace | Requisito o lo que falta |
|---|---|---|---|
| WhatsApp, llamadas, Instagram, Spotify | Muse | Muse con tus cuentas | Helen deja el mensaje escrito y el botón para llamar tú |
| Reservar, comprar, trámites, imágenes y vídeo | Muse | Muse, con tu sí | Helen compara, lleva la lista y el itinerario |
| Gmail, calendario y Drive | con requisito | Helen con tu Google conectado, o Muse | Nada sale sin tu sí |
| Recordatorios, compra, comida, entreno, cuentas, cuadernos, estudio | de verdad | Helen | Muse los usa por su conector |
| Conversaciones de tus IA en todos los ordenadores | con requisito | Helen | El programa en cada ordenador. Las de la app o la web de Claude y ChatGPT no se pueden leer |
| Contestar, empezar o pasar una conversación | con requisito | Helen, con tu toque | Haber contestado «Todo» en `helen conectar` |
| Un comando en la terminal de tus ordenadores, y leer lo que contesta | con requisito | Helen; si no lo escribes tú, con tu sí | Haber contestado «Todo» en `helen conectar`: [`PC-CASA.md`](PC-CASA.md) |
| Que una IA sin cupo siga sola al volver | con requisito | Helen | Encenderlo en Control → «IA». Dos intentos y te avisa |
| Que Muse mire y proponga todo lo anterior | con requisito | Muse por MCP | Conectarla una vez: [`MUSE.md`](MUSE.md) |
| Lavadora: aviso según dónde estás | con requisito | Helen o Muse, una de las dos | Que alguien diga dónde estás: la app del iPhone o Muse |
| Levantarte tras una hora quieto | sin probar en tu iPhone | La app, con sensores de movimiento | Sin la app, lo cuenta Muse con la ubicación, peor |
| Al salir del gimnasio: tiempo, ejercicios, en qué has subido | con requisito | Helen | Que alguien diga cuándo sales. Lo que no apuntas lo pregunta |
| Horario del gimnasio y festivos | de verdad | Helen, leyendo su web oficial | Decirle una vez cuál es y su web |
| Sitios que repites, propuestos solos | sin probar en tu iPhone | La app cuenta las estancias, Helen las junta | Tres días distintos en el mismo sitio |
| La cara que toca en cada momento | de verdad | Helen; Muse recibe cuál toca | Sin ubicación, se guía por la hora y por lo que habláis |
| Recordatorios de Apple, en los dos sentidos | sin probar en tu iPhone | La app del iPhone, o Muse | Solo tu lista por defecto y «Helen»; las compartidas no se tocan |
| Salud (pasos, sueño, pulso, peso) | sin probar en tu iPhone | La app | Con firma gratuita, Apple puede no dejar leerla |
| Casa de Apple (HomeKit) | sin probar en tu iPhone | La app, en la red de casa | Lo mismo con la firma |
| Aparatos Meross (enchufes, luces, garaje, persianas, termostatos, sensores) | sin probar con los tuyos | Helen | Tu cuenta de la app, en Ajustes → Conexiones. Protocolo no oficial. La estufa se apaga sola, también desde el propio enchufe |
| Aparatos de otras marcas | sin probar con los tuyos | Helen, por Home Assistant | Una instancia tuya que se vea desde fuera, con https |
| Casa por Alexa | no | Nadie | Haría falta otra skill. El Echo sirve para hablarle |
| Alarmas | con requisito | Helen, por avisos y ordenadores | La que no puede fallar, en el reloj del móvil |
| «Oye Helen» | con requisito | Tablet o web abierta, o Windows | Con el móvil bloqueado, no |
| Decidir de una vez lo que espera | de verdad | Helen: «Por decidir» junta permisos, preguntas de tus IA, gestiones y correos | De cinco en cinco, lo que caduca primero. «Luego» lo deja para las ocho de la mañana |
| Modos por contexto (examen, casa, calle, noche, rescate) | en parte | Helen: exámenes, viaje, enfermo, silencio de noche, avisos por lugar, pasar una IA parada a otra. Al llegar a casa, un solo aviso con la lavadora, lo de casa que toca y la limpieza | No hay un modo «calle» que junte recados cercanos, ni un bloque guiado paso a paso |
| Ritmo del ordenador según estés o no | con requisito | Helen | El programa actualizado en ese ordenador |

## Lo que un iPhone deja, y lo que no

Para no prometer lo que Apple no permite:

| | Web en la pantalla de inicio | App de Helen | Nadie |
|---|---|---|---|
| Saber que te has movido con todo cerrado | No | Sí, con ubicación «siempre» | |
| Llegar y salir de un sitio | No (solo con un Atajo) | Sí | |
| Primer movimiento de la mañana | No | Sí: así sale el despertador | |
| Cuándo te duermes, al momento | No | No. Salud lo cuenta por la mañana, si llevas reloj o tienes horario de sueño | |
| Cuándo desbloqueas el móvil o qué apps abres | No | No | Apple no se lo da a una app como esta |
| Avisar con todo cerrado | No: los avisos de Helen llegan por Recordatorios o por Telegram | Los suyos, sí (levantarte, temporizadores). Los demás, igual que en la web | |

Sin botones bajo cada mensaje: el porqué se pregunta en conversación y el fallo se deduce de la corrección o se apunta cuando Eneko lo dice.

Con qué quedarse: Muse para lo de fuera, Helen para lo tuyo.
