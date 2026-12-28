# La profesora (fase 5)

La profesora trabaja sobre el área Estudio, con su interruptor de persona en Control → Equipo y la función
entera («la profesora») en Control → Funciones. Apagada no se ofrece, no corre, no escribe
ni gasta IA, y conserva lo que sabe. Lo suyo se ve en Control → Universidad, debajo de las notas.
Habla Helen; la profesora es el papel, sin nombre propio, como el resto del equipo: solo el rol.

Todo lo de esta fase es código propio. No se ha copiado nada de Loop (GPL) ni de DeepTutor: el
repaso espaciado y la fuerza del hábito son fórmulas nuestras a partir de la idea pública de
repetir con intervalos crecientes. El banco de cultura general, las lecciones y los escenarios de
práctica están escritos para Helen.

## Lagunas (7) y aciertos de suerte (64)

- Cada pregunta de `apuntes` lleva **tema** y **temas relacionados**. Al fallar o acertar dudando,
  el tema entra en el registro de lagunas con fallos, dudadas, aciertos y prioridad (calculada, o
  fijada por Eneko: «subnetting es prioridad alta»).
- Los temas relacionados que nunca se han preguntado quedan como **sospechas**, no como hechos:
  «comprueba mis lagunas» hace una pregunta de cada uno. Si acierta seguro, la sospecha desaparece;
  si falla, se convierte en laguna de verdad.
- **Un acierto de suerte no cuenta como sabido.** Al contestar dice si va seguro o dudando.
  Acertar dudando (o sin decirlo) devuelve la tarjeta a mañana, igual que fallar, aunque cuente
  como acierto en la ronda. Acertar seguro la primera vez también vuelve mañana, para confirmarla.
  Solo los aciertos seguros en rondas posteriores avanzan por los intervalos de 1, 3, 7 y 16 días,
  y la tarjeta se da por aprendida tras el último con al menos dos confirmaciones seguras. Un
  fallo pone las confirmaciones a cero.
- Lo que toca repasar sale ordenado por la laguna que más aprieta, y los buenos días dicen cuántas
  preguntas hay.
- **Guardar algo para aprenderlo:** «quiero aprenderme que…» lo convierte en una o varias preguntas
  y no pregunta en ese momento: entra en el repaso desde mañana, con los mismos intervalos.

## Cultura general (8)

Banco propio de 48 preguntas en seis categorías (Historia, Geografía, Ciencia, Arte y letras,
Deporte, Lengua y mundo), con explicación de cada respuesta. Rondas de cinco, sin repetir dentro
de la ronda; las que no ha visto salen antes y las categorías flojas pesan más. Se guarda el
historial: aciertos y fallos por categoría y el **punto de mejora** (categoría con al menos tres
preguntas y menos del 70 % de aciertos). La corrección es local, sin gastar IA, y perdona acentos,
artículos y palabras de más.

## Explicaciones visuales (43)

Desde los apuntes, una explicación puede venir como **datos que se dibujan**, nunca como imagen
externa: tabla (columnas y filas), diagrama (nodos y flechas), línea de pasos o comparación de dos
lados. Lo que propone el modelo se valida y se acota antes de guardarlo; lo que no se sostiene se
rechaza. Se puede adjuntar a una pregunta del repaso y se lee en voz alta como texto en los
canales sin pantalla. La última explicación queda en Control → Universidad.

## Idiomas y conversaciones difíciles (65)

Escenas de role-play con objetivo, papel para la profesora y foco de corrección: cafetería, entrevista y
hotel en inglés; mercado en francés y en euskera; y conversaciones difíciles en español (decir que
no, pedir un aumento, reclamar un cobro, poner un límite, pedir perdón). La escena se habla en el
chat o en voz en directo —con una práctica en marcha, la voz en directo habla el idioma de la
escena dentro de ella— y cada turno se registra con su corrección, una cosa cada vez. Al terminar,
resumen con lo que pulir, y los errores repetidos quedan como laguna de ese idioma o de
conversaciones, para que vuelvan en los repasos.

## Misiones y niveles (44)

Hasta tres misiones al día, hechas de lo que hay pendiente de verdad: repasar lo que toca, atacar
la laguna más urgente, la siguiente lección, una ronda de cultura general (con la categoría floja
en el punto de mira) o cinco minutos de práctica. Completarlas da XP; también dan XP las rondas,
las lecciones y las prácticas. Cada nivel pide cien XP más que el anterior.

## Fuerza del hábito (45)

Por cuaderno, una fuerza de 0 a 100 con decaimiento gradual: cumplir construye más rápido de lo
que fallar erosiona, así que un mal día tras semanas apenas la mueve y una semana mala la baja sin
tirarla a cero. Hoy, si aún no está cumplido, no cuenta en contra. En modo viaje, exámenes,
enfermo, vacaciones o día malo el hábito se pausa: esos días no decaen. La racha de siempre sigue
existiendo en los cuadernos; esto es la lectura amable.

## Qué influye en qué (46)

Entre su ánimo, lo que duerme, los pasos, el agua, las kcal, la proteína, los días de gimnasio y
los cuadernos (la columna principal sumada por día, o las veces que lo apuntó) se buscan relaciones
de Pearson el mismo día y con un día de retraso, en los últimos noventa. De la comida solo cuentan
los días apuntados enteros. Dos cosas que van juntas de por sí (kcal y proteína) no se comparan.
Hacen falta al menos doce días con datos en ambas, una relación de 0,3 o más y que esté a tres
errores típicos del azar: al mirar decenas de parejas, con menos saldría siempre alguna. Con doce
días eso pide una relación de 0,7; con noventa, de 0,3. Se dice siempre cuántos días lo sostienen y que **ir juntos no dice que uno cause el otro**: puede haber una tercera cosa
detrás. Sin datos bastantes, lo dice y no inventa.

## Lecciones de 2 minutos (97)

Cuatro rutas propias (Ciencia cotidiana, Historia en breve, Palabras e idiomas, Tecnología sin
humo) de tres lecciones cada una, para leer o escuchar: unos dos minutos de texto, dos preguntas
al acabar y una vía para profundizar. La ruta tiene orden y se recuerda por dónde va; suspender
las preguntas deja la lección pendiente para otro día, sin prisa ni castigo.

## Datos

Dos documentos ocultos: `quiz` (tarjetas, registro de lagunas y estadísticas por asignatura) y
`profesor` (historial del juego, lecciones hechas, misiones, XP, práctica en marcha y última
explicación visual). Ambos entran en las copias de seguridad y en la exportación. Nada se borra al
apagar a la profesora.
