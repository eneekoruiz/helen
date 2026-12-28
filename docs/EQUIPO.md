# El equipo de Helen

Se llama Helen, como la Helen de Muse; cuando hace falta distinguir, la de fuera es «Helen de Muse» y esta es la tuya. Por compatibilidad se conservan claves internas antiguas (marcador `ellen:<id>` en Apple Reminders, alias de dictado «Ellen» y claves de almacenamiento), que no se ven y no cambian datos.

Helen es la única que habla contigo y la única que te pide permiso. Detrás tiene ocho especialistas, cada uno solo con sus herramientas. Si uno se rompe, descansa un rato y los demás siguen. No son ocho IA: cada mensaje lo entiende ella y se lo pasa a quien toca, así que no cuesta más ni tarda más.

| Quién       | Qué lleva                                                                          |
| ----------- | ---------------------------------------------------------------------------------- |
| Correo      | Gmail, la bandeja de lo que hay que decidir, los borradores y tu Drive             |
| Gente       | Contactos, cumpleaños, y las citas y recados con otras personas (por WhatsApp, Muse) |
| Casa        | La limpieza, los papeles (garantías, DNI, contratos) y el carro del súper          |
| Cuerpo      | Comidas, dieta, recetas, gimnasio, peso y ánimo                                    |
| Dinero      | Tus cuentas: ventas, deudas, gastos y ahorros                                      |
| Estudio     | El plan de estudio, los cuadernos y la biblioteca (series, películas, libros)      |
| Calle       | El tiempo y lo que quieres recordar al llegar a un sitio                           |
| Ordenadores | Tus ordenadores, tus IA, los repositorios, y las webs que vigila o donde hace algo |

Las tareas, las citas, la compra, los temporizadores, las rutinas, la memoria, buscar, deshacer y cerrarlo todo son de Helen: van directas, sin pasar por ningún especialista. «Apunta leche» no pasa por nadie.

## Interruptores de funciones

En Control, Equipo, «Funciones»: compra, tareas y citas, memoria, rutinas, sugerencias, avisos y copias de seguridad se pueden apagar enteras. Todo viene encendido, la compra también. Apagada una función, sus herramientas ni se ofrecen ni se ejecutan, y no se borra nada de lo tuyo: al encenderla vuelve tal cual. Con los avisos apagados, los que no son urgentes se descartan; los temporizadores siguen sonando. La contraseña, cerrar todo, el equipo, los fallos y deshacer no se pueden apagar nunca.

## Modo tranquilo

En Ajustes, «Modo tranquilo»: las horas en que no quieres avisos (de serie, de 23:00 a 08:00) y cuántos avisos como mucho al día (0 es sin límite). En esas horas, mientras estás en una cita y pasado el máximo del día, los avisos que no son urgentes esperan y llegan juntos después, contando como uno. Los temporizadores y lo que tiene hora suenan igual.

## Dónde se ve

En Control, Equipo: cómo está cada uno, lo último que ha hecho, qué le ha fallado, un interruptor y «Probar ya». Hablando: «¿cómo va el equipo?», «apaga a Dinero», «enciende a Correo», «prueba otra vez a Correo».

Con uno apagado no se ofrece nada suyo ni hace nada por su cuenta. Si le pides algo de eso, te dice que lo tienes apagado.

## Cuando uno falla

- Cuenta como fallo que se rompa de verdad, que no conteste el servicio que usa o que pase de 25 segundos. «No encuentro ese correo» es una respuesta, no un fallo. Si lo que no va es Recordatorios o el modelo, tampoco es culpa suya.
- Con tres fallos en media hora se aparta 30 minutos y te llega un aviso, uno solo. De noche no te despierta.
- Al volver está a prueba: si lo primero que hace sale bien, se olvida; si falla, descansa el doble, hasta 6 horas.
- En un mensaje con varias cosas, en los buenos días y en lo que hace sola a sus horas, lo de los demás se termina igual.

## Añadir algo

Todo está en [`web/src/server/team.ts`](../web/src/server/team.ts).

- **Una herramienta**: su nombre va en `tools` de quien la lleve o, si no es de nadie, en `HERS`. Si se te olvida, falla una prueba.
- **Algo que haga sola**: una línea en `BEATS`, en `web/src/server/tick.ts`, al lado de su dueño (`null` si es de Helen).
- **Una frase para los buenos días o el cierre**: en `theirs`, dentro de `web/src/server/routines.ts`, también con su dueño.
- **Un especialista**: su `id` en `Specialist` (`web/src/lib/contract.ts`), su línea en `TEAM` y su icono en `web/src/components/control/Team.tsx`. Si falta algo de eso, no compila.
- Para que un servicio caído cuente como fallo, lanza `ApiError` con 500 o más; `ToolError` es para lo que tiene que saber él.

## Las personas (fases 2 y 3)

Sobre las ocho áreas viven nueve especialistas, con el mismo nombre que en Muse ([`roles.json`](config-helen/roles.json)): Vera, la nutricionista, y Foco, el coach, comparten Cuerpo; Sabia, la profesora, lleva Estudio; Clara, el correo; Leo, la gente; Brillo, la casa; Iván, el gerente, las cuentas y las compras; Lúa, la calle; y Pixel, el informático, los ordenadores. No son IA separadas: un solo modelo y un contexto compartido, y habla Helen. Apagar a una persona hace que no opine ni se la cite; apagar su área sigue cortando sus herramientas.

- **Reunión semanal**: la rutina «Reunión semanal del equipo» (domingos 19:00, apagada de serie) te da un resumen con la línea de cada especialista debajo. Cada línea sale de tus datos; quien no tiene nada que contar no habla. Si el gimnasio, las comidas o la limpieza están en blanco, no lo da por no hecho: te pregunta si lo hiciste y no lo apuntaste, salvo en vacaciones, enfermo o exámenes. También por voz: «haz la reunión del equipo». La última queda en Control, Equipo.
- **Debate**: «que debatan sobre…» enfrenta a dos especialistas (nutricionista y coach por defecto en comida/entreno) sobre el mismo contexto; quedan sus posturas, el acuerdo y la decisión prudente, que tú puedes cambiar. Se ven en Control, Equipo.
- **Objetivos trimestrales**: en Control, Equipo, o por voz («objetivo del trimestre: …»). Guían al equipo en cada mensaje y en la reunión.
- **Especialista nuevo**: si un tema se repite cinco veces y nadie lo cubre, Helen lo propone en Control, Equipo. Aceptarlo le crea su cuaderno: apunta en él lo que le cuentas y lo mira antes de contestarte. Se apaga como los demás.
- **Modos de vida**: día malo (solo hoy: baja el ritmo de todo el equipo, una cosa pequeña, avisos no urgentes retenidos), viaje, exámenes, enfermo y vacaciones pausan rachas y objetivos sin romperlos y paran la insistencia. Por voz («pon modo viaje», «hoy es un día malo») o en Control, Equipo.
- **Personas reales**: lo que diga una persona real manda, solo en lo que haya dicho, con orden nutricionista real, madre y demás. Cada dato guarda autor, fecha y cómo era antes («antes: …»); el pasado no se borra al sustituirlo. Nutricionista y coach proponen ajustes, pero el plan base de la persona real manda. Con enfermedad, medicación, alergias, lesiones o síntomas, Helen lo dice claro y manda al médico.
- **«Lo que sé de ti»** (Ajustes) enseña hechos con autor/fecha/historial, lecciones, procedimientos que salieron bien, correcciones con deshacer, contactos, cuentas y cuadernos.
- **Por qué ha dicho algo**: se lo preguntas («¿por qué me dices eso?») y explica qué entendió, qué usó y en qué datos se basó, sin gastar modelo. No hay botones bajo cada mensaje.
- **Su cara**: cuando contesta uno de ellos sale su nombre y su animal. Se elige en Ajustes, «Su cara»: una para cada momento, siempre la misma o Helen en 3D, y cuántas caras pone.
- Interruptores nuevos en Control, Funciones: turno de noche, equipo de especialistas, modos de vida y aprender de ti. Apagados no escriben ni gastan IA y conservan lo que saben.
