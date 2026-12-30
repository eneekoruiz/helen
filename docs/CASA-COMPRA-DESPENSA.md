# Información, casa, compra y despensa (fase 7 resto + fase 8)

La fase 7 ya estaba casi cerrada (documentos, correo, cara animada y resumen del año
existían); este lote completa sus huecos y hace la fase 8. Todo nuevo va con interruptor
en Control → Funciones: **Información y compañía**, **Despensa y cocina** y **Casa
conectada y familia**; el especialista de la compra va dentro del interruptor **Compra**
de siempre. Apagado no se ofrece, no corre, no escribe ni gasta, y conserva lo que sabe.

La compra sigue **encendida de inicio**, como se dejó en la fase 1 porque Eneko la usa a
diario; el plan la quería desactivada de inicio. No se ha cambiado ese defecto: se apaga
en Control → Funciones → Compra cuando quiera. Nada se paga sola: llenar el carro sigue
pidiendo su sí y nunca paga; comparar ofertas no compra nada.

Código propio, rehaciendo las ideas: de Grocy (MIT) no hizo falta adaptar código, así que
no hay nada que acreditar; de KitchenOwl y Mealie (AGPL) no se copió ni tradujo nada.
Home Assistant se **conecta** por su API REST, no se copia.

## Documentos propios (27)

«Indexa el contrato» busca en Drive, lee hasta cinco documentos y los deja indexados por
partes en el documento oculto `hogar`; también se puede indexar un texto pegado. Luego
«¿cuándo termina el contrato y qué dice de la fianza?» busca en **todos a la vez** y
contesta solo con los trozos encontrados, citando ««Contrato», parte 3». Sin trozos, lo
dice y no contesta de memoria. Olvidar quita del índice, nunca el archivo.

## Correo (28)

Ya clasificaba (urge/contestar/hacer/esperando/referencia/ruido) y preparaba borradores
en tarjeta con su estilo. Ahora cada correo clasificado lleva **su porqué, lo que sugiere
hacer y si merece borrador**. Además, `redactar_correo` con `en_gmail` deja el borrador
**de verdad en Borradores de Gmail**, tras su sí y sin enviarlo; eso exige el permiso de
ordenar la bandeja (`gmail.modify`), porque con solo `gmail.send` Google no deja crear
borradores: sin ese permiso lo dice claro y el borrador queda en la tarjeta.

## Noticias y radio (29)

Perfil de temas («de tecnología sí, de fútbol nunca», con «mucho» para lo primero). Las
noticias que busca se guardan en su orden, lo silenciado queda fuera, y el **modo radio**
las lee seguidas: por voz con el guion entero, o en Control → Casa con la voz del
dispositivo en cadena, con botón de parar. Lo oído se marca para que la próxima radio
traiga solo lo nuevo.

## Cara animada (33) y resumen del año (56)

Verificados: ya existían (visemas por letra sincronizados con la voz en `Helen3D`, y
`recap.ts` con semana/mes/año). Tests en `tests/avatar/` y `tests/recap.test.ts`, más
una comprobación en `tests/fase7-8.test.ts`.

## Especialista de la compra (18/20)

- **Cantidades según personas**, descontando la despensa, en paquetes enteros.
- **Marcas que gustaron** («el kétchup de X, ese sí»): la marca que gustó gana solo si
  cuesta como mucho un 10 % más por kilo/litro, y se dice la diferencia; si es mucho más
  cara, gana gastar menos. La que no gustó no se propone.
- **Comparar €/kg o €/litro** entre ofertas de distinto tamaño, con el porqué de cada una.
- **Historial de precios**, también desde la **foto de un ticket**: el modelo lee las
  líneas y se guardan producto a producto (los totales no son productos).
- **Objetivo: gastar lo menos posible**, sin romper la dieta: si el cambio toca lo que
  come, queda como **propuesta para la nutricionista** (la nutricionista valida antes de aplicar) y
  los **alérgenos vigilados bloquean** la oferta aunque sea la más barata.

## Despensa y tablet (21), caducidad (61), códigos (23)

Inventario con cantidad, unidad, mínimo, sitio y caducidad. Control → Casa es la pantalla
de la tablet: botones grandes **Gastado/Repuesto** de un toque; si queda poco avisa y lo
apunta en la compra. **Bloqueo de hardware**: Eneko aún no tiene la tablet vieja; el
software está listo para cualquier navegador en esa pantalla.

Al **abrir** empieza la cuenta corta (4 días por defecto, configurable por producto) y al
**congelar** la larga (90); si se abre y luego se congela manda la que acabe antes. El
latido avisa una vez por estado cuando caduca pronto o queda poco, de día y respetando el
modo tranquilo.

Escáner con `BarcodeDetector` si el navegador lo tiene y **entrada manual** siempre; el
dígito de control caza lecturas mal hechas. Catálogo propio: lo que aprende una vez lo
reconoce la próxima, con marca, tamaño y alérgenos si se le dicen.

## Home Assistant (31)

Conector opcional a **su** instancia, y con él los aparatos de cualquier marca que
Home Assistant conozca: luces, enchufes, termostatos, persianas, garaje, cerraduras,
ventiladores, humidificadores, teles, aspiradores, escenas y sensores. Se conecta en
Ajustes → Conexiones con su dirección y un token de larga duración (en Home Assistant:
perfil → Seguridad). Helen lo comprueba leyendo una vez lo que hay y solo entonces lo
guarda, dirección y token cifrados juntos. `HELEN_HOME_ASSISTANT_URL` y
`HELEN_HOME_ASSISTANT_TOKEN` quedan como respaldo para quien instala.

La dirección tiene que ser la de fuera de casa, con https (Nabu Casa o un dominio
propio): Helen está en Internet y una `192.168…` solo existe dentro. Si no llega, lo
explica así. Qué va directo y qué espera su sí, en
[`API-CAPACIDADES-V2.md`](API-CAPACIDADES-V2.md). En los tests contesta una instancia
falsa con los atributos de las reales; ninguna de verdad se toca.

## Gastos compartidos (42), tareas de casa (63), ahorro (75)

42 y 63 ya existían (reparto `entre` que genera deudas; tareas cada N días, basura y
préstamos con botones) y quedan verificados con tests. El 75 es nuevo: `finanzas` con
`que: ahorro` dice **cuánto ahorró cada mes** con el histórico (entró, salió, quedó y lo
apartado a ahorros aparte, sin contar dos veces los traspasos entre sus cuentas), y el
panel Casa lo enseña.

## Recorrido del súper (62)

Aprende el orden en que tacha en cada súper (media por producto y viaje) y ordena la
lista como camina; lo no aprendido va al final. Cada súper, su recorrido.

## Familia (73)

Acceso limitado con código: **ver el menú y apuntar en la compra, nada más**, en
`/familia`. El código se enseña una vez a Eneko para que lo dé él; solo se guarda su
hash, los intentos van limitados y revocar corta al momento. Correo, dinero, salud y
ajustes no salen por esa puerta ni con código. Necesita la cuenta de canales configurada
en el servidor (como Telegram); sin ella, la ruta lo dice y no abre nada.

## Modo cocina (74)

La receta en **pasos grandes**, ingredientes escalados a las personas, temporizadores
sacados del propio paso («deja 10 minutos») y manos libres: en pantalla escucha
«siguiente / atrás / repite / temporizador» si el navegador sabe escuchar, y por voz la
herramienta `cocina` entiende lo mismo. Avisa de alérgenos vigilados al empezar.

## Datos

Todo vive en el documento oculto `hogar` (índice, perfil y cola de noticias, despensa,
catálogo, precios, marcas, recorridos, invitados con hash, la conexión con Home Assistant
cifrada y la receta en marcha). Entra en copias y exportación como el resto; el token de
Home Assistant y los códigos de invitados no están ahí en claro.
