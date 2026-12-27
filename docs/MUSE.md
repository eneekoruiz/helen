# Muse y Helen: quién hace qué, y cómo se hablan

Muse es la asistente de fuera: lleva tus cuentas de internet y habla contigo casi siempre. Helen es la tuya: sabe lo que pasa en tus ordenadores, en tu casa y en tu día. **Muse no puede mirar tus ordenadores por su cuenta: se lo pregunta a Helen**, por una puerta (MCP) que solo se abre con una clave que tú creas y puedes quitar.

## Conectarla (una vez)

1. En Helen, Ajustes → Conexiones → Muse. Elige qué puede hacer además de mirar y toca «Conectar».
2. Pega en el chat de Muse el texto que sale. No lleva la clave.
3. Cuando Muse abra su casilla segura, pega ahí la clave. **Nunca en el chat.** Solo se enseña una vez y caduca a los 90 días; Muse la renueva sola cada mes sin poder ampliarla.
4. Pregúntale «¿qué tal está todo en Helen?».

Requisitos: `HELEN_SECRET` y `GEMINI_API_KEY` en Vercel. Quitar la clave, en la misma pantalla, la mata al momento.

## Qué gana Muse que sola no tiene

| Le pides a Muse | Lo saca de Helen |
|---|---|
| «¿Cómo van mis IA?» | Cada conversación de Claude, Codex y Antigravity en cada ordenador: pensando, esperando (con la pregunta exacta), terminada, a medias o con error |
| «Contéstale que sí», «empieza con esto en el PC de casa» | Se lo propone a Helen y sale con tu toque |
| «¿Dónde estoy, cuánto llevo sentado?» | Lo que cuentan la app del iPhone o ella misma |
| «Apunta la cena», «¿qué me toca en el gimnasio?», «¿cuánto me debe Ane?» | Comida, entreno, cuentas, cuadernos, estudio, casa |
| «Apaga el PC», «busca este archivo» | Tus ordenadores encendidos |
| Una pregunta que junta varias cosas tuyas | La contesta Helen con su equipo |

Son hasta 34 herramientas directas y, con `herramientas` y `usar`, todas las demás de Helen. La lista exacta la da la propia conexión.

## Qué sale solo y qué espera tu toque

- **Sale solo**: mirar, y apuntar lo tuyo si le diste ese permiso. Queda en el historial y se deshace.
- **Espera tu toque en Helen** (chat o Control → «Por decidir»): contestar o empezar una conversación con una IA, borrar, gastar, mandar algo a otra persona, apagar un ordenador, encender lo que calienta. Que le digas «sí» a Muse no lo aprueba.
- **No pasa nunca**: contraseñas, claves y códigos.

Cada intervención en tus IA queda escrita con fecha, aparato, conversación, quién la pidió y el texto enviado: Control → «IA».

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

- Es un cliente MCP cualquiera: Streamable HTTP en `https://<tu web>/api/mcp`, con `Authorization: Bearer <clave>`.
- Nada la despierta desde fuera: para avisarte de algo tiene que mirar cada 5 o 10 minutos. Lo que es urgente te lo manda Helen sola por Telegram.
- Lo que Helen contesta como `needs_approval` no está hecho.
