# Muse y Helen: quién hace qué, y cómo se hablan

Muse es la asistente de fuera: lleva tus cuentas de internet y habla contigo casi siempre. Helen es la tuya: sabe lo que pasa en tus ordenadores, en tu casa y en tu día. **Muse no puede mirar tus ordenadores por su cuenta: se lo pregunta a Helen**, por una puerta (MCP) que solo se abre con una clave que tú creas y puedes quitar.

## Conectarla (una vez)

1. Dile a Helen «conecta a Muse», o entra en Ajustes → Conexiones → Muse, y toca «Copiar el mensaje para Muse».
2. Pégaselo a Muse. Te abre una página de Helen: elige qué puede hacer además de mirar y toca «Permitir».
3. Pregúntale «¿qué tal está todo en Helen?».

No hay ninguna clave que copiar: Muse se lleva la suya al tocar «Permitir» y la renueva sola, sin poder ampliarla. Sale en la lista de esa pantalla; si la quitas, deja de valer al momento. Con Claude, ChatGPT u otra IA es igual: se añade un conector personalizado con la dirección `https://<tu web>/api/mcp`.

Si te pide una clave en vez de abrirte Helen, en la misma pantalla está «Me pide una clave»: se pega en su casilla segura, **nunca en el chat**.

Requisitos: `HELEN_SECRET` y `GEMINI_API_KEY` en Vercel.

## Qué gana Muse que sola no tiene

| Le pides a Muse | Lo saca de Helen |
|---|---|
| «¿Cómo van mis IA?» | Cada conversación de Claude, Codex y Antigravity en cada ordenador: pensando, esperando (con la pregunta exacta), terminada, a medias o con error |
| «Contéstale que sí», «empieza con esto en el PC de casa» | Se lo propone a Helen y sale con tu toque |
| «¿Dónde estoy, cuánto llevo sentado?» | Lo que cuentan la app del iPhone o ella misma |
| «Apunta la cena», «¿qué me toca en el gimnasio?», «¿cuánto me debe Ane?» | Comida, entreno, cuentas, cuadernos, estudio, casa |
| «¿Cómo está el PC?», «ponlo silencioso», «despiértalo», «apaga el PC», «busca este archivo» | Tus ordenadores, con la herramienta `ordenador`: `ver` dice cuáles hay, si están en línea o desconectados, el ritmo guardado y si se puede despertar cada uno y por quién; `ritmo` (pleno, equilibrado, silencioso o auto) queda guardado y se encarga a los que estén en línea y lo dejen; `encender` solo si otro ordenador en línea de tu red puede mandarle la señal. Si no hay ninguno conectado, `ver` lo dice tal cual: ninguno es observable y nada se da por aplicado |
| Una pregunta que junta varias cosas tuyas | La contesta Helen con su equipo |

Son hasta 34 herramientas directas y, con `herramientas` y `usar`, todas las demás de Helen. La lista exacta la da la propia conexión.

## Qué sale solo y qué espera tu toque

- **Sale solo**: mirar, y apuntar lo tuyo si le diste ese permiso. Queda en el historial y se deshace.
- **Espera tu toque en Helen** (chat o Control → «Por decidir»): contestar o empezar una conversación con una IA, borrar, gastar, mandar algo a otra persona, apagar un ordenador, encender lo que calienta. Que le digas «sí» a Muse no lo aprueba.
- **No pasa nunca**: contraseñas, claves y códigos.

Cada intervención en tus IA queda escrita con fecha, aparato, conversación, quién la pidió y el texto enviado: Control → «IA».

## Saber si lo que pidió está hecho

Todo lo que Muse pide deja un número de petición. Con él sabe cómo va, sin volver a pedirlo:

| Muse usa | Para |
|---|---|
| `mis_peticiones` | Ver qué ha pedido y cómo está cada cosa: en marcha, en la cola, espera tu sí, hecha, fallida, denegada, caducada, retirada o deshecha. Con `esperar` (hasta 25 segundos) se queda a ver cómo acaba. Con `comprobar` vuelve a mirar el aparato o la tarea en ese momento |
| `novedades` | Enterarse de lo nuevo desde la última vez, una vez cada cosa: cómo acabó una petición, una IA que pregunta, un encargo tuyo o una tarea con `#lo_hace_helen` a la que le ha llegado la hora. Con `repetir` se lo cuenta otra vez, por si se perdió la respuesta |
| `varias` | Hacer hasta diez cosas en una sola llamada. Se para en la primera que falla, salvo con `seguir` |
| `retirar_peticion` | Echarse atrás: la retira si aún espera o la deshace si se puede |

Tú lo ves en los dos sentidos en Control → «IA»: lo que te piden tus asistentes y lo que Helen le ha dejado a Muse, con si lo ha visto, si está con ello o si ya está.

## Ver las conversaciones en todos los aparatos

| Aparato | Qué se ve | Qué hace falta |
|---|---|---|
| Ordenador con Helen instalada y encendido | Claude, Codex y Antigravity, en directo. Contestar, seguir, dar un permiso o pasarla a otro ordenador o a otra IA | `helen conectar <tu web>` y contestar «Todo». Al actualizar el programa, repetirlo |
| Ordenador con Helen y apagado | Lo último que se supo, marcado como desconectado | Encenderlo. Desde otro de casa se puede despertar |
| Ordenador sin Helen | Nada: sale «no observable» | Instalarla |
| Lo que hagas en la app de Claude o ChatGPT del móvil o en su web | Nada: esas empresas no dan una puerta para leerlo | No la hay |
| iPhone, iPad, tablet | Aquí se ven y se contestan las de los ordenadores | Abrir Helen |

El programa del ordenador es gratis y sale a buscar los encargos: no abre puertos ni pasa por ningún servicio de pago. Un ordenador deja que se le conteste solo si al conectarlo dijiste «Todo» (`helen assistant cloud control todo` lo cambia después).

Si una se queda sin cupo, Control → «IA» → «Si una se queda sin cupo» decide si te pregunta o sigue sola cuando vuelva. Sola lo intenta dos veces y, si no entra, te lo dice.

## Avisos que comparten

La lavadora, lo que toca al llegar a casa, levantarte, el cierre del gimnasio y su horario tienen dueño: Helen o Muse, nunca las dos. Se elige en Control → «Avisos por lugar», y lo que cambia una lo recibe la otra para copiarlo. Con ellos va la cara que toca en cada momento, para que las dos pongan la misma.

## Lo que Muse tiene que saber

- Es un cliente MCP cualquiera: Streamable HTTP en `https://<tu web>/api/mcp`, con OAuth (lo encuentra sola) o con `Authorization: Bearer <clave>`.
- Nada la despierta desde fuera: para avisarte de algo tiene que mirar cada 5 o 10 minutos, y le basta con `novedades`. Lo que es urgente te lo manda Helen sola por Telegram.
- Lo que Helen contesta como `needs_approval` no está hecho.
