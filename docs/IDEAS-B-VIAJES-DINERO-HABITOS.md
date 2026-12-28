# Ideas B: viajes, dinero y hábitos (lote 8)

Capacidades de la sección Ideas de Muse traídas a Helen. Cada una tiene su
interruptor en Control → Funciones («Viajes: hoteles, vuelos y coche»,
«Seguimiento de vuelos», «Objetivo de ahorro», «Factura de internet»,
«Seguro de coche», «Romper un hábito»), su área del equipo (Calle, Dinero,
Cuerpo) y los niveles de permiso de la fase 1 (reservas/compra). Apagar no
borra lo que sabe. Pantalla: Control → Ideas, debajo de Ideas A. Por voz y
chat: `viajes_buscar`, `itinerario`, `vuelo_seguimiento`, `ahorro`,
`factura_internet`, `seguro_coche` y `romper_habito`.

Regla de todo el lote: reservar, gastar, contratar y cancelar preguntan
siempre antes, y pagar, reservar o cambiar nunca lo hace sola. Donde Helen
no tiene conector (una web de hoteles, una aerolínea, una aseguradora), las
ofertas vienen de ti, de Helen o de una fuente pública que configures, y el
flujo termina en propuesta para ti o en encargo en la cola de Helen parando
antes de pagar. Nunca se fingen precios, disponibilidad, tarifas, primas ni
el estado de un vuelo. Sin credenciales reales en ningún sitio; nada de
código AGPL/GPL copiado, todo escrito desde cero.

## Capacidad a capacidad

- **Hoteles con ofertas, vuelos y coche (Calle).** Fuentes configurables por
  tipo (hotel/vuelo/coche/todo) con su dirección pública de búsqueda con
  `{q}`, sin credenciales dentro. Comparar ordena por el total con tasas y
  cargos —nunca el precio base solo; si la fuente ya dio el total final no
  se le suman tasas otra vez—, con €/noche en hoteles, cancelación con su
  fecha y reembolso, reseñas ponderadas por número, escalas y duración en
  vuelos, y depósito (aparte, retenido en tu tarjeta, avisado y no metido
  en el total) y km en coches. Lo que pediste («desayuno», «maleta
  facturada»…) se marca como tenido o no consta. Nombra la oferta más
  barata y la mejor relación calidad-precio cuando difieren. Sin ofertas,
  «buscar» encarga a Helen traer al menos tres con total, cancelación y
  disponibilidad al mirarlas. **Bloqueo:** Helen no tiene conector de
  viajes; sin fuente configurada la búsqueda es de Helen, y una oferta
  puede agotarse entre la comparación y la reserva: por eso se para antes
  de pagar con el total exacto.
- **Reserva solo como propuesta (Calle).** Reservar pide tu sí enseñando el
  total con tasas, la cancelación y los avisos. Con el sí va a la cola de
  Helen con la orden de parar antes de pagar y pedirte el sí final si el
  total cambia o no hay disponibilidad, o queda propuesta con el enlace
  para que lo hagas tú. Solo consta «reservada» cuando tú o Helen lo
  confirmáis.
- **Itinerario guardado (Calle).** Días y apuntes ordenados por día y hora
  (vuelo, hotel, coche, actividad, traslado), con estado propuesto /
  reservado por ti / en la cola de Helen / cancelado, aviso si algo cae
  fuera de las fechas y enlace con tu viaje de «viaje» si coincide. Los
  modos que ya tenías se integran: dentro del viaje con modo viaje o
  vacaciones se dice que rachas y objetivos están en pausa; uno o dos días
  antes propone poner el modo viaje sin ponerlo sola; un modo puesto
  distinto se respeta.
- **Seguimiento de vuelos (Calle).** Código, día, ruta y horas previstas.
  Las lecturas vienen de ti, de Helen o de una fuente configurada, cada una
  con quién lo dice y guardada en el historial; un cambio importante
  (retraso de 15 min o más, puerta, terminal, cancelación, embarque) se te
  avisa una vez. El latido encarga a Helen revisar los vuelos de hoy y
  mañana como mucho cada 3 horas. **Bloqueo:** sin fuente de vuelos
  configurada Helen no sabe el estado por sí misma: lo mira Helen con sus
  conectores o se lo cuentas tú; nunca se inventa.
- **Objetivo de ahorro con recortes (Dinero).** Objetivo con nombre, total,
  lo que llevas y fecha; contra tu gasto real de los últimos 90 días en tus
  cuentas (ingresos, gasto y lo que sobra al mes). Los recortes salen de
  las categorías y gastos fijos que de verdad pagas: un 20% de las
  categorías no esenciales y solo «revisar» un 10% de las esenciales (casa,
  salud, estudios, transporte), sin contar dos veces un fijo que también
  está en su categoría. Aceptar un recorte solo marca la propuesta:
  cancelar o bajar algo es tuyo, o de Helen con tu sí. Apartar lo apuntas
  tú; Helen no mueve dinero. **Bloqueo:** sin conector bancario, si tu
  gasto no está apuntado en tus cuentas no hay recortes que proponer y se
  dice así. El latido avisa una vez cuando faltan 7 días para la fecha.
- **Factura de internet y mejor tarifa (Dinero).** Pegar la factura la lee
  tal cual: compañía, €/mes, velocidad, móvil y GB, permanencia y promo;
  lo que no dice se nombra como que falta, no se adivina. Comparar tarifas
  enseña el primer año con promo e instalación, el segundo a precio
  entero, el ahorro frente a lo que pagas y si es igual o mejor de verdad
  (velocidad, móvil, GB): una tarifa barata sin tu móvil o con la mitad de
  fibra se nombra como peor en eso, no como «lo mismo por menos». Avisa de
  la permanencia nueva y de la tuya si aún dura. Sin ofertas, «buscar» se
  lo encarga a Helen con tu factura como referencia. Cambiar pide tu sí y
  va a Helen parando antes de contratar, o queda propuesto para ti; solo
  consta cambiado cuando lo dices tú. El latido avisa una vez 30 días
  antes de que termine tu permanencia.
- **Seguro de coche, misma cobertura por menos (Dinero).** Pegar la póliza
  guarda solo lo que dice. Cada presupuesto se compara campo a campo
  (tipo, franquicia, asistencia y km, vehículo de sustitución, lunas,
  robo, incendio, daños propios, defensa jurídica, ocupantes) con
  veredicto igual/mejor/peor/sin dato por campo. «Misma cobertura por
  menos» solo cuando cada campo que tienes consta igual o mejor; un campo
  sin dato no cuenta como igual, y uno peor se nombra. Sin presupuestos,
  «buscar» se lo encarga a Helen con tu cobertura campo a campo; si piden
  datos personales que no tiene (matrícula, DNI, fecha de carné), para y
  pregunta. Cambiar pide tu sí y va a Helen parando antes de contratar o
  cancelar el actual, sin dejarte ni un día sin seguro. El latido avisa
  una vez 30 días antes de la renovación.
- **Romper un hábito (Cuerpo, con la fuerza del lote 3).** Hábito, horas y
  contextos en los que pica, plan si-entonces en tus palabras y sustituto;
  avisa unos minutos antes del desencadenante (15 por defecto) una vez por
  hora y día, y no insiste en modos de pausa (viaje, exámenes, enfermo,
  vacaciones, día malo). Apuntar los momentos en que pica saca el patrón
  contando horas (las tuyas) y contextos. **Los días sin recaídas se cuentan
  solos**, desde que empezaste o desde la última: no marcar un día no te quita
  nada. Al llegar a una marca (un día, tres, una semana, dos, un mes… hasta
  dos años) lo dice una vez, y siempre como «apuntadas», porque solo sabe lo
  que le cuentas. La fuerza del hábito nuevo es la de la profesora: resistir
  construye más rápido de lo que una recaída erosiona. Una recaída es un dato,
  sin castigo y sin borrar tu mejor marca; se pregunta qué lo provocó (con un
  toque en la pantalla) y eso alimenta el patrón. **Límite de salud:**
  sin juicio, pero si hay dependencia o síntomas (abstinencia, mono,
  temblores, no poder parar…) se dice claro y se manda a un profesional
  —médico de cabecera o servicio de adicciones, 112 si se encuentra muy
  mal—; con una sustancia sin más se nombra esa ayuda sin sermón. Helen
  acompaña con avisos y plan, no sustituye esa ayuda.

## Bloqueos que quedan

- Sin conector de viajes, aerolíneas, compañías de internet ni
  aseguradoras en Helen: buscar ofertas, revisar vuelos y preparar
  reservas o cambios es de Helen por su cola (o tuyo con el enlace), y el
  último paso con el total exacto es siempre tuyo. Configurar fuentes
  públicas de búsqueda acorta el encargo, pero no convierte a Helen en
  quien reserva.
- Sin conector bancario: el ahorro y los recortes salen de lo apuntado en
  tus cuentas, y apartar dinero lo apuntas tú.
- Los avisos de hábito y de vuelo llegan por los canales que ya tienes
  (web/Telegram); con el móvil bloqueado y sin canal, el aviso espera, como
  el resto de avisos.
