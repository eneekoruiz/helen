# Ideas A: correo, compras, memoria y panel (lote 7)

Capacidades de la sección Ideas de Muse traídas a Ellen. Cada una tiene su
interruptor en Control → Funciones («Suscripciones olvidadas», «Triaje y plan
del día», «Comparador con reseñas», «Estilo y look book», «Vigilancia de
bajadas de precio», «Importar memoria de otra IA», «Panel y periódico
matutino»), su área del equipo y los niveles de permiso de la fase 1
(correo/compra/memoria). Apagar no borra lo que sabe. Pantalla: Control →
Ideas. Por voz y chat: `suscripciones`, `triaje_dia`, `comparador`, `estilo`,
`vigilancia_precios`, `importar_memoria` y `panel_dia`.

Regla de todo el lote: gastar, cancelar, comprar y reclamar preguntan
siempre antes, y pagar o cancelar nunca lo hace sola. Donde Ellen no tiene
conector (una tienda, una página de cancelación con tu cuenta), el flujo
termina en propuesta para ti o en encargo en la cola de Helen, nunca en una
capacidad fingida. Sin credenciales reales en ningún sitio; nada de código
AGPL/GPL copiado, todo escrito desde cero.

## Capacidad a capacidad

- **Suscripciones olvidadas (Dinero, con Correo).** Detecta desde lo que ya
  tiene: asuntos de correo (renovaciones, pruebas que pasan a cobrar,
  facturas), gastos fijos y cargos repetidos del mismo importe en tus
  cuentas. Cada una con importe, periodo (el que dice el correo o el que sale
  de los cargos), coste al año, próxima renovación, fuentes y señales de
  posible olvido (prueba, no está en tus fijos, tienes otro servicio del
  mismo tipo, el cargo subió, renueva en una semana). Señales, no veredicto:
  tú decides «se queda» o «cancelar». Cancelar pide tu sí y va a la cola de
  Helen (si el servicio pide tu contraseña, un código o pagar, para y
  pregunta) o queda propuesto con la página que traía tu correo para que lo
  hagas tú. Solo consta «cancelada» cuando tú o Helen lo confirmáis. El
  latido avisa una vez de las que renuevan en 3 días o hoy. **Bloqueo:** sin
  Google conectado el correo no se lee y solo salen de tus cuentas; no hay
  conector bancario, así que un cargo que no esté en tu correo ni apuntado
  en tus cuentas no se detecta.
- **Triaje y plan del día (Correo).** Solo lo importante de la bandeja, con
  el porqué de cada uno (una persona espera, vence hoy, son tantos euros), y
  lo demás contado como «puede esperar» sin archivar ni borrar nada. El plan
  junta correo importante, citas del calendario, tareas vencidas y de hoy,
  entregas y plazos de la semana.
- **Mejor versión al mejor precio con reseñas (Casa, especialista de
  compra).** Fuentes configurables (tienda y dirección pública de búsqueda
  con `{q}`, sin credenciales dentro). Comparar ordena por total con envío,
  €/unidad cuando los tamaños difieren y reseñas ponderadas por número
  (un 5/5 con 3 reseñas no gana a un 4,6 con 2.000), con garantía,
  devolución y tu estilo como desempate; nombra la más barata y la mejor
  relación calidad-precio cuando difieren, y resume las reseñas con su
  fuente. Sin reseñas no hay nota inventada. Sin ofertas, «buscar» encarga a
  Helen traerlas con sus conectores; comprar pide tu sí y va a Helen parando
  antes de pagar si el total cambia. **Bloqueo:** Ellen no tiene conector de
  tiendas propio; las ofertas las traes tú, una fuente configurada o Helen.
- **Perfil de estilo y look book (Casa).** Tallas, colores, estilos y marcas
  que te gustan, lo que evitar y presupuesto; prendas con tipo, color,
  estilo, temporada y foto (enlace a tu Drive si Google está conectado).
  Conjuntos propuestos con lo que tienes, por ocasión y temporada, guardables.
  **Bloqueo:** sin Google, las fotos no van a Drive y queda solo el enlace si
  lo pegas.
- **Bajadas de precio de compras hechas (Casa).** Vigilancia por compra
  (qué, tienda, cuánto pagaste, cuándo, plazo de reclamación de la tienda;
  30 días si no se sabe, dicho como suposición). El precio de ahora lo apuntas
  tú o lo revisa Helen por su cola (el latido delega la revisión cada 3 días
  mientras dure el plazo); Ellen no entra en tiendas con tu cuenta. Si bajó
  lo bastante dentro del plazo, la reclamación es propuesta con el texto
  preparado: tu sí primero, y va a Helen o la envías tú. Nunca reclama sola.
- **Importar memoria desde otra IA (Ellen).** Pegas la respuesta de ChatGPT,
  Claude o la que sea a «¿qué sabes de mí?» y sale una lista de candidatos
  por temas para marcar. Lo de salud o dinero y lo que ya tiene empieza sin
  marcar; las líneas con pinta de contraseña, código o tarjeta quedan fuera
  y solo se cuentan, nunca se guardan. Guardar pide tu sí y deja cada dato
  con autor («importado de X, elegido por Eneko») y fecha, con precedencia
  por debajo de tu palabra; deshacer quita exactamente lo que guardó esa
  importación.
- **Panel personal (Ellen).** Todo lo que hace en unas líneas por área
  (correo, suscripciones, compras, estilo, memoria, casa, equipo y cola de
  Helen) con lo que espera tu sí. Se refresca cada mañana desde las 7:00 en
  el latido y al pedirlo.
- **Periódico matutino imprimible (Ellen, con Calle y Correo).** Calendario,
  correo importante, tareas, entregas y plazos, suscripciones que se
  renuevan, bajadas reclamables, el tiempo de tu ciudad (Open-Meteo, sin
  clave; ciudad guardada en memoria) y noticias de tu perfil con su fuente.
  Vista de impresión en Control → Ideas: al imprimir sale el periódico, no
  la aplicación. Lo que no tiene datos (sin ciudad, cola de noticias vacía)
  se dice en el propio periódico.

## Datos y copias

Un documento oculto nuevo, `ideas`, incluido en copias y exportación como el
resto de documentos tuyos. Las decisiones sobre suscripciones, fuentes,
comparaciones, estilo, prendas, conjuntos, vigilancias e importaciones viven
ahí; la memoria importada vive en `memory` con su autor y fecha.
