# El equipo de Helen

Helen es la única que habla contigo y la única que te pide permiso. Detrás tiene ocho especialistas, cada uno solo con sus herramientas. Si uno se rompe, descansa un rato y los demás siguen. No son ocho IA: cada mensaje lo entiende ella y se lo pasa a quien toca, así que no cuesta más ni tarda más.

| Quién       | Qué lleva                                                                          |
| ----------- | ---------------------------------------------------------------------------------- |
| Correo      | Gmail, la bandeja de lo que hay que decidir, los borradores y tu Drive             |
| Gente       | WhatsApp, contactos, cumpleaños, y las citas y recados con otras personas          |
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
