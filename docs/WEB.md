# Helen en la web: ordenadores, canales y avisos

La web funciona sola con `GEMINI_API_KEY` y `HELEN_SECRET`. Lo demás se enciende poniendo variables en Vercel (tu proyecto, Settings, Environment Variables, entorno Production) y volviendo a desplegar. La lista entera está en [`web/.env.example`](../web/.env.example). Con guía propia: [finanzas](FINANZAS.md), [dieta y comidas](DIETA.md), [nutricionista y coach](NUTRICION-Y-COACH.md), [la profesora](PROFESORA.md), [la iniciativa y las tareas periódicas](INICIATIVA.md), [información, casa, compra y despensa](CASA-COMPRA-DESPENSA.md), [altavoz y permisos](ALTAVOZ-Y-PERMISOS.md), [Ideas A: correo, compras, memoria y panel](IDEAS-A-CORREO-COMPRAS.md), [Ideas B: viajes, dinero y hábitos](IDEAS-B-VIAJES-DINERO-HABITOS.md), [Ideas C: ocio, creación, casa, web y local](IDEAS-C-OCIO-CREACION.md), [supervisor de seguridad y MCP dual](SUPERVISOR-Y-MCP.md), [cuadernos](CUADERNOS.md), [Recordatorios dentro de Helen](RECORDATORIOS.md), [contraseñas y papeles](GESTOR.md), [gestiones y llamadas](GESTIONES.md), [correo y calendario de Google](GOOGLE.md), [tu Drive](DRIVE.md), [voz en directo](VOZ.md), [extras](EXTRAS.md) y [la app del móvil](APP.md).

| Para tener | Hace falta |
|---|---|
| Telegram, Alexa, Siri y avisos | `RECORDATORIOS_EMAIL` y `RECORDATORIOS_PASSWORD`. Además, la web solo deja entrar a esa cuenta |
| Que Helen siga aunque Recordatorios no conteste | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` y `HELEN_OWNER_EMAIL`: [su base propia](BASE-PROPIA.md) |
| Telegram | `TELEGRAM_BOT_TOKEN` y `TELEGRAM_OWNER_ID` |
| Alexa | `ALEXA_SKILL_ID` |

**¿Va lenta?** Con la sesión abierta, entra en `/api/doctor`: mide lo que tardan hoy tus datos y cada modelo de Gemini, sin hacer nada. Si añades `?di=` y una frase tuya, enseña qué entendería cada uno. Lo de cada día («qué tengo hoy», «quién me debe», «qué me falta por comprar») sale al momento, sin modelo ni gasto. Para lo demás, con una clave gratuita contestan primero los modelos ligeros, porque los grandes tardan demasiado; si algún día pagas la API, prueba `GEMINI_MODEL=gemini-helium`.

**Modelos y reserva (puntos 32 y 55).** Cada tarea va al modelo más barato que puede con ella (capacidad y coste relativos en `MODEL_INFO`, `web/src/server/gemini.ts`): lo pequeño a los ligeros, lo largo o con archivos al grande. Se pregunta a uno cada vez; si no da señales de vida en unos segundos se para antes de preguntar al siguiente, para no pagar varios a la vez, y el lento se reintenta el último. Si Gemini se agota, puede contestar un proveedor de reserva compatible con la API de chat de OpenAI que tú configures con `HELEN_FALLBACK_URL`, `HELEN_FALLBACK_KEY` y `HELEN_FALLBACK_MODEL` en Vercel; sin esas tres variables no hay reserva y el error de Gemini es la respuesta. La reserva contesta texto, no llama herramientas, así que es el último recurso.

**¿No sale lo último que has cambiado?** El plan gratuito de Vercel admite 100 despliegues al día entre todos tus proyectos. Por eso solo se despliega `main` (`web/vercel.json`): las ramas las comprueba GitHub. Si aun así llegas al tope, en GitHub sale «Deployment rate limited»; al día siguiente, en Vercel, abre el último despliegue y pulsa Redeploy.

Si tu cuenta de Recordatorios pide código de dos pasos, los canales sin navegador no pueden entrar: no hay nadie que lo escriba.

## Versiones

La página se cambia sola a la versión nueva: al abrirla, mientras está en segundo plano o si llevas un rato sin tocarla. Nunca con algo a medio escribir, un formulario abierto o hablando. Si por lo que sea vuelve la vieja, no insiste.

## A mano

Todo lo que Helen apunta hablando se puede crear, cambiar y borrar también con los dedos:

| Qué | Dónde |
| --- | --- |
| Tareas y citas | Toca la línea en la conversación → Editar. Las citas de Google Calendar también. |
| Contactos y webs que vigila | Control → Gestiones |
| Reglas del correo | Control → Correo |
| Cuadernos | Control → Cuadernos → A mano |
| Rutinas, temporizadores y «cuando pase algo» (llegar a un sitio, hablar de un tema, acabar una IA, que te escriban) | Control → Rutinas |
| Ordenadores | Control → Ordenadores |
| Un comando en la terminal de uno de ellos, y lo que contesta | Control → Terminal |
| Cuentas, fijos y metas; comidas y dietas | Finanzas y Comida |
| Lo que sabe de ti | Ajustes |

## Historial

Control → Historial guarda los últimos ochenta cambios: lo que le pides, lo que tocas y lo que hace sola. Cada uno tiene su «Deshacer», no solo el último, y deshacer también se puede deshacer. Si algo ha cambiado después, no se pisa: te lo dice. Por voz: «¿qué has hecho hoy?», «deshaz lo del dentista de ayer». Lo que ya salió (un correo) queda escrito, pero no se puede recoger; borrar una cita de Google pregunta antes.

## Equipo

Helen reparte el trabajo entre ocho especialistas y, si uno se rompe, los demás siguen. En Control, Equipo, se ve cómo está cada uno y se apaga el que no quieras; también hablando: «¿cómo va el equipo?», «apaga a Dinero». Quién lleva qué, en [EQUIPO.md](EQUIPO.md).

## Lo que aprende sola

Cuando no te entiende a la primera (la corriges, deshaces lo que ha hecho o se queda en blanco), esa noche, entre las 3 y las 5, busca por qué. Se le ocurre una frase sobre cómo hablas y la prueba en seco, sin hacer nada de verdad: con ella tiene que acertar lo que falló y hacer lo mismo que antes con otras ocho cosas que ya entendía. Si no, la tira.

- Se ven en Ajustes, «Lo que sé de ti», Cómo te entiendo, con la frase que las enseñó, y se quitan de una en una. Los buenos días te dicen si hay una nueva, con «Olvídala».
- Solo van de qué quieres decir. Una que hable de contraseñas, permisos, enviar, pagar, borrar o cerrar no pasa, y lo que necesita tu sí no depende de ellas.
- Como mucho mira tres fallos por noche, con unas veinte llamadas al modelo pequeño. Guarda hasta 30 lecciones y 40 frases tuyas de ejemplo; estas se van con «Borrar la conversación».

## El correo al día

En Control → Correo, «Ponme al día» cuenta todo el Gmail (por cuenta, con búsquedas, sin pasar por el modelo) y lo pone en montones con lo que propone: a la papelera, archivar o marcar como leído. Un toque por montón, o «Haz todo lo que propones». Se puede sacar a remitentes concretos antes, rescatar lo bueno del spam y darse de baja de las listas que lo permiten con un toque.

Hablando: «ponme al día el Gmail», «borra las promociones viejas», «borra todo lo de LinkedIn», «¿qué tengo sin leer que importe?», «mira si hay algo bueno en el spam», «date de baja de Zara», «deshaz lo del correo». Antes de borrar o archivar en bloque dice cuántos son, enseña ejemplos y espera el sí.

- Borrar es mandar a la papelera, nunca borrar del todo. Cada tanda queda etiquetada «Helen/fecha» y «Deshacer» la devuelve entera durante 30 días (lo que Gmail guarda la papelera). Si vacías la papelera, ya no vuelve.
- No entran en los montones de borrar: lo destacado, lo importante de personas, lo que tiene etiqueta tuya, lo que escribes tú, lo de tus contactos y la gente a la que escribes (mira los últimos 2.000 enviados), los dominios de tus cuentas de estudios o trabajo y los de Control → Universidad, lo que lleva un PDF, tus pedidos y compras, y los asuntos con factura, billete, reserva, matrícula, nómina, licencia, beca, banco, médico, cita y parecidos. Tampoco lo de los últimos 30 días, salvo redes (14) y códigos de verificación (2).
- Lo que nadie ha tocado y lleva más de un mes sin leer se marca como leído al final, sin moverlo: así el número de sin leer vuelve a decir algo.
- Las etiquetas de cada tanda se quitan solas al mes. Las de «Siempre así» no salen en tu lista de Gmail.
- Va por trozos: con la web cerrada sigue en el latido y avisa al acabar.
- «Siempre así» lo repite una vez al día; se ve y se quita en la misma pantalla.
- Hace falta el permiso `gmail.modify`. Si una cuenta no lo tiene, la pantalla lo dice y lleva a conectarla otra vez.

## Cuentas sin guardar

Con Google conectado, Helen mira en cada cuenta los correos de alta, de contraseña cambiada y de cuenta borrada (por el asunto, sin modelo) y avisa una vez, agrupando: «Guardarla» abre la web con la tarjeta ya rellena, «Ya la tengo» la cierra y «No me hace falta» no vuelve a preguntar por ese sitio. La primera vez mira 7 días atrás.

Para ponerse al día de años: «qué cuentas tengo sin guardar», o Control → Correo → «Repasar mi correo».

Para saber cuáles ya tienes, el gestor pregunta una vez si puede decírselo (se cambia en sus ajustes, «Conectar con Helen»). Solo manda huellas de los nombres (`PATCH /api/vault`); sin eso, Helen pregunta en vez de dar por hecho que falta. Al desconectar o decir que no, se borran.

## Ordenadores

Control → Ordenadores → Añadir un ordenador (o «conecta un ordenador» en el chat) te da una línea para pegar en él, con el código dentro: `helen conectar https://<tu web> --codigo ABCD-2345`. Con Helen instalada, no te pide contraseña. El código vale diez minutos y una sola vez. Sin código, `helen conectar` pide tu correo y tu contraseña. Después pregunta el nombre, qué le dejas hacer y lo deja en marcha. «Olvidar» lo quita de verdad: deja de informar hasta que lo conectes otra vez. Los permisos se explican en [ASSISTANT-CLOUD.md](ASSISTANT-CLOUD.md).

Quién hace cada cosa:

- **Ordenador.** El que está encendido, tiene ese proyecto o ese permiso y menos trabajo. Lo largo va antes al que marcas como «siempre encendido». Si uno no puede con un encargo, pasa a otro. Si se apaga a medias, lo que quizá ya hizo (una web, apagar) no se repite: te lo dice.
- **IA.** Las que tienen más cuota libre que tu reserva (20 % de fábrica). Mantenimiento de repositorios: Codex o Antigravity, y Claude solo si no queda otra. Algo difícil: Claude, luego Codex. Se gasta antes la cuota que está a punto de renovarse. Si nadie llega a la reserva, el encargo espera a que vuelva. En Control puedes elegir tú quién mantiene los repositorios.
- **Antigravity** no se puede lanzar solo: el encargo queda en el portapapeles de ese ordenador.
- **OpenCode** trabaja en ese ordenador en cuanto le llega el encargo, sin cola. Lo que contesta vuelve a la conversación. Se para desde Control → «IA».

En Control → Terminal escribes un comando y lees lo que dice, si en ese ordenador contestaste «Todo». El que propone Helen o una IA espera siempre tu sí. Los detalles, en [`PC-CASA.md`](PC-CASA.md).

Encender un ordenador apagado lo hace otro de la misma red, y el apagado tiene que haberse conectado alguna vez.

### Las conversaciones de tus IA

Control → IA enseña cada conversación de Claude Code y Codex con lo que de verdad le pasa, y lo que te necesita sale también en la portada.

| Estado | Cómo se sabe | Qué puedes hacer desde aquí |
| --- | --- | --- |
| Trabajando | Está escribiendo | Esperar |
| Te pide permiso | Claude Code lo avisa; se ve la orden exacta | Permitir o decir que no |
| Te pregunta | Acaba preguntando, o te da opciones | Tocar una opción o contestar con tus palabras |
| Ha terminado | Cerró el turno sin nada pendiente | Cerrarla o pedirle más |
| Se quedó a medias | Le quedan pasos de su lista, o se cortó | Que siga |
| Sin cupo | Llegó a su límite | Que siga cuando vuelva |
| Ha fallado | Un error, con su mensaje | Que lo intente otra vez |

Contestar o seguir la reanuda en su carpeta, por la cola de ese ordenador; tarda como mucho un par de minutos. Por voz: «¿cómo van mis IA?», «dile a Claude que sí», «que siga Codex»; antes de mandarlo te enseña lo que va a decir.

Te avisa al móvil si lleva un rato esperándote y cuando acaba algo largo. Se cambia en Control → IA → Reparto → «Avisarme al móvil».

Para contestar permisos, en ese ordenador: `helen conectar` y di que sí a «¿te aviso al móvil y contestas desde ahí?». Añade un gancho a `~/.claude/settings.json` (el resto lo deja como está) y solo funciona si has dejado que Helen lance tareas de IA. El aviso de siempre sigue saliendo en la pantalla: vale la primera respuesta. Con Codex y Antigravity el permiso se da en el ordenador.

## Tu repaso

Una página por cada cosa que ha dado de sí tu semana, tu mes o tu año: lo que has hecho y tu mejor día, lo que más tiempo llevaba esperando, tus cuentas, lo que has comido, el gimnasio y tus cuadernos. Se pasa con el dedo, con un toque a cada lado o con las flechas.

La semana se puede mirar desde el domingo a las seis de la tarde, el mes desde la tarde de su último día y el año desde mediados de diciembre. Cuando hay uno nuevo sale entre las ideas de la portada, y se quita en cuanto lo miras o a los pocos días: no te avisa de ninguna otra forma. Para ver el que quieras, díselo («hazme el repaso del mes», «mi resumen del año», «el repaso de noviembre») o entra en Control, Cuadernos.

## Telegram

1. En Telegram, habla con `@BotFather`, manda `/newbot` y copia el token en `TELEGRAM_BOT_TOKEN`. Vale el bot que ya usaras con Helen.
2. Escribe a `@userinfobot`: el número que te dé va en `TELEGRAM_OWNER_ID`. El bot no contesta a nadie más.
3. Despliega, entra en la web con tu cuenta y escribe a tu bot. La web lo conecta sola.

Entiende texto, audios, fotos y PDF de hasta 3 MB. Un bot solo puede tener un oyente: desde ese momento, el programa del ordenador deja de recibir sus mensajes y los contesta la web.

## Alexa

1. En la [consola de Alexa](https://developer.amazon.com/alexa/console/ask), con la cuenta de Amazon de tu Echo, crea una skill: español (ES), «Custom» y «Provision your own».
2. Build, JSON Editor: pega [`web/data/alexa-es.json`](../web/data/alexa-es.json), guarda y pulsa Build.
3. Build, Endpoint: HTTPS, `https://<tu web>/api/alexa`, y de certificado «sub-domain of a domain that has a wildcard certificate».
4. Copia el Skill ID en `ALEXA_SKILL_ID` y despliega.
5. En Test elige Development. En el Echo: «Alexa, abre asistente helen». Escucha hasta que digas «nada más».

De una vez también vale: «Alexa, pídele a asistente helen que me recuerde mañana a las nueve llamar a mamá». Alexa espera ocho segundos; si algo tarda más, sigue con ello y te llega por Telegram.

Es una skill Custom de entrada: tú le hablas al Echo y Helen contesta. No es una Smart Home skill con account linking, así que no controla luces ni estufa de tu cuenta de Amazon ni puede anunciar por el Echo sin que hables primero. Cómo está (sin Skill ID, sin canales o configurada en el servidor, con el paso exacto) se ve en Ajustes → Conexiones, por MCP con `altavoz` (`hacer: echo`) y en la API (`conexiones.alexa_custom` de `GET /api/agent/v2/health`). Configurada en el servidor no es probada en el Echo: se prueba diciéndole «Alexa, abre asistente helen».

## Siri y terminal

- **iPhone.** En Ajustes de la web, «Crear la clave para el iPhone». Te da los pasos del atajo. La clave se enseña una vez y se quita ahí mismo.
- **Terminal.** `helen ask` pregunta a la web sin hacer nada más. WhatsApp no es un canal de esta Helen: lo lleva Helen de Muse.

Es la misma conversación en todas partes: lo que te pregunta en el Echo lo puedes contestar en el móvil.

- **Muse, u otro agente tuyo.** Se conecta en Ajustes, Conexiones, «Muse», con una clave limitada y con caducidad. Mira tus cosas, apunta si le dejas y te propone lo demás: [`MUSE.md`](MUSE.md).

## App del móvil

Para iPhone y Android, con [su guía](APP.md) para instalarla. Se abre con tu cara, sabe cuándo llegas a tus sitios y cuánto andas, y en el iPhone contesta a «Oye Siri, pregúntale a Helen». Cada cosa se enciende en Ajustes, «App del móvil», que solo sale dentro de ella.

## Sin cobertura

Helen se abre igual, con lo que había la última vez. Lo que le escribes, le dictas o marcas se queda en el teléfono y sale solo en cuanto vuelve la conexión, en el orden en que lo hiciste; mientras tanto se ve encima de la conversación, con «Quitar» por si te arrepientes. En Android sale aunque hayas cerrado la app.

- «Mañana» y «luego» cuentan desde que lo dijiste, no desde que llega. Si algo ya ha pasado, te lo dice.
- Si se corta a medias, lo vuelve a pedir sin hacer nada dos veces.
- El micrófono graba la nota y ella la escucha después. La voz en directo necesita conexión.
- Los sí y los no a sus preguntas no se guardan: puede que luego ya no quieras. Tampoco lo que se rellena en un formulario.
- Al salir de la cuenta se borra todo del teléfono.

## Compartir con ella

Desde otra app, dale a compartir y elige Helen: un enlace, una foto, un PDF o un texto. Se queda en la caja de escribir con tres ideas («Resúmemelo», «Guárdamelo para luego»…); también puedes decirle con el micrófono qué hacer con eso. De los enlaces lee la página y te la resume, si se puede leer sin entrar con una cuenta.

- **Android.** Instala Helen desde el navegador («Añadir a pantalla de inicio») y ya sale en el menú de compartir.
- **iPhone.** Apple no deja a las webs salir ahí, así que se hace con un atajo: los pasos están en Ajustes, «Siri en el iPhone», al crear la clave.

## Detalles

Cosas cortas que dice sin que se las pidas, cada una una sola vez y con su interruptor en Ajustes, «Detalles», donde también se cambian la hora de la basura, las horas de sueño y los festivos propios, y se ve y se borra lo apuntado de casa.

- Tiempo: paraguas si llueve a la vuelta (buenos días), abrigo si mañana cambia de verdad (cierre), «¿cuándo tiendo?», «¿a qué hora salgo a correr?».
- Salir: «tardo 20 minutos a la uni» (hora de salir y aviso), «los martes llevo la raqueta», «a las prácticas, el portátil» (cierre), víspera de festivo, hora de acostarte si madrugas.
- Casa: «he regado las plantas», «las sábanas cada 15 días», «orgánico lunes y jueves», «le he dejado el taladro a Mikel», «me lo ha devuelto», «el tóner es el TN-2420», «¿qué ceno?».
- Ordenadores: a las 22:00, si uno está encendido sin trabajo y no está marcado como siempre encendido, pregunta si lo apaga.

Los avisos salen del reloj de siempre; los festivos nacionales de España se calculan aquí y los locales se añaden a mano.

## Avisos

Con un ordenador encendido o la web abierta, las cosas salen a su hora. Con todo apagado, Vercel la despierta cada cuarto de hora (`web/vercel.json`); solo necesita tu cuenta de Recordatorios en las variables. En el plan gratuito puede llegar hasta quince minutos tarde. Se ve en Vercel, Observability, Schedules.

- Avisa por Telegram y, si no lo tienes, con las notificaciones de Recordatorios.
- De 23:00 a 8:00 no molesta, salvo un temporizador, algo a lo que tú le pusiste hora o una rutina tuya a esa hora. El resto te llega junto por la mañana.
- Cada aviso sale una vez. Una rutina que nadie pudo lanzar en tres horas se salta.
- De fábrica: buenos días (cuando te despiertas), cierre del día (22:00), ronda de repositorios (lunes, 10:00), insistir con la limpieza (19:00) y, apagado, el repaso semanal (domingo, 19:00). Se cambian en Control o hablando.

## Universidad y viajes

**Notas.** «En Redes el parcial vale 40, prácticas 20 y el final 40, y con menos de un 4 en el final no se hace media», «he sacado un 6,5 en el parcial», «¿qué necesito en el final?», «¿cómo voy en Redes?». Se ven y se cambian en Control › Universidad. Escala de 0 a 10 y aprobado en 5, configurables. Las cuentas las hace `lib/grades.ts`, nunca el modelo.

**Fechas por correo.** Si escribe un dominio de su universidad (se pone en Control › Universidad) o el correo habla de una asignatura suya, el examen o la revisión van al calendario y la entrega a tareas, con «Deshacer». De cualquier otro, pregunta. Un cambio de fecha mueve lo apuntado.

**Apuntes.** «Hazme preguntas de los apuntes de Redes», con un PDF, una foto, un documento de Drive o un cuaderno. De una en una; las falladas vuelven a los 1, 3, 7 y 16 días («repasa conmigo Redes»). «Quiero aprenderme que…» lo guarda para el repaso sin preguntar en ese momento.

**Clase.** Al acabar la última clase del día (un evento con «clase» o el nombre de una asignatura) pregunta si le han mandado algo; se apaga en Control. La víspera de un examen y una hora antes de salir dice aula, qué llevar y, si sabe lo que tarda, a qué hora salir.

**Viajes.** «Me voy a Lisboa del 3 al 6 de abril», «busca las reservas en mi correo», «añade el bañador a la maleta», «el vuelo: salgo de casa a las 7:30». Lo gastado es lo que apunte esos días con «del viaje». Avisa una semana antes, la víspera, el día y al volver. El tiempo es de Open-Meteo, que llega a 16 días. Se ve en Control › Viajes. De su correo solo lee: no reserva ni paga. Si está lejos de casa y dice que va de viaje, se abre uno sin nombre que dura hasta que vuelve.
## Dinero, gente y tu día

Se le puede decir: «¿cuánto puedo gastar?», «a Ane le gustó aquel libro», «Javi tiene examen el jueves», «le he dicho a Mikel que le paso los apuntes», «dame tres huecos para quedar con Ane», «tengo 40 minutos», «¿qué hago ahora?». Repartir una cuenta ya se hacía: «la cena, 64 € entre Ane, Mikel y yo, he pagado yo».

- En Finanzas, una línea con lo que puedes gastar al día hasta fin de mes: lo que ha entrado, menos lo gastado, los fijos que faltan y lo que toca apartar para las metas con fecha.
- Lo que cuentas de otros queda en la ficha de cada contacto (Control, Gestiones), donde se ve y se borra.
- Avisos, cada uno con su interruptor en Ajustes, «Avisos de dinero y gente»: cobro repetido, gasto fijo que cambia, gasto por encima de lo normal (20 € y 25 % sobre los tres meses anteriores), promesa pendiente, preguntar por lo que te contaron, ideas de regalo antes de un cumpleaños, lo pendiente antes de quedar y descanso tras 90 minutos de estudio. Salen una vez, entre las 10 y las 22, y nunca escriben a nadie solos. La salud y lo íntimo no aparecen en el texto del aviso.
## Tus sitios, el coche y el equilibrio del día

**Qué se le dice:** «guarda este sitio como la biblioteca», «¿cuánto llevo en la biblioteca hoy?», «he dejado el coche aquí, planta 2», «¿dónde he dejado el coche?», «¿cómo llevo el día?».

**Qué hace sola:** a las 19:00, si algo está a cero (estudio, cuerpo, bienestar, casa o gente), propone lo mínimo, como mucho una vez al día. Si llevas 3 horas a más de 60 km de casa, pregunta una vez si vas de viaje.

**Dónde se ve y se configura:** Ajustes, «Tus sitios y tu equilibrio»: qué mira, objetivos, hora, lista de sitios y cómo montar los Atajos del iPhone.

**Entrada:** `POST /api/aqui` con la clave de Siri (`server/hereRoute.ts`). Los lugares van al documento `spots`; `away` guarda el viaje.


## Sus fallos

**Qué se le dice:** «has funcionado mal», «eso ha estado mal, guárdalo para Claude», «¿qué has entendido?». No hay botón en cada respuesta: también lo deduce de una corrección.

**Dónde se ve:** Control › Fallos, con el informe de cada uno, su estado, «Pasárselo a Claude» y «Copiar informe». El proyecto en el que los arregla Claude se pone en Ajustes, «Fallos». Cómo se apuntan y se comprueban: `docs/FALLOS.md`.

## Cabos sueltos

Relaciona lo que confirman sus correos, lo que apunta en gastos, la biblioteca, Correos, la farmacia o el taller, y lo que tacha, con sus tareas, asuntos del correo y promesas.

- Lo que ha hecho él (un gasto, un mensaje suyo, un tachón) se cierra solo y se deshace en el historial.
- Lo que viene de otros solo se propone, bajo la tarea: «Parece hecho», con «Tacharla» y «No tiene que ver». Tras tres «Tacharla» con el mismo remitente ofrece «Siempre así», que se quita en Control → Correo.
- Un cambio de fecha se pregunta siempre.
- Tras una compra o una cita confirmada hace una sola pregunta: apuntar el gasto y avisar de la devolución, o ponerla en el calendario.
- «¿Qué tengo a medias?» o «cabos sueltos». En pantalla, Control → Gestiones.

Primero relaciona en código; al modelo ligero solo llega lo que tiene candidato, como mucho 15 veces al día.
