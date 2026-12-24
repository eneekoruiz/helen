# Gestiones: citas, llamadas, compra y webs

Helen escribe o llama por ti, dentro de las horas que has aprobado. Nada sale sin tu sí.

## Qué le puedes decir

- «Guarda a mi peluquero, Iker, 600 11 22 33.»
- «Pídeme cita con el dentista para una limpieza, por las tardes.»
- «¿Cuándo tengo hueco la semana que viene?»
- «Coge el lunes a las diez.» / «Ya la he cerrado yo.» / «Cancela lo del peluquero.»
- «Lléname el carro de Mercadona.»

## Cómo decide

- Huecos: lunes a viernes de 9:30 a 14:00 y de 16:30 a 20:00, sábados de 10:00 a 14:00. Sin domingos ni festivos nacionales (los
  autonómicos y locales no los sabe). Deja 30 minutos antes y después de lo que ya tienes, incluidas las tareas con hora y los
  horarios que recuerda («los martes por la tarde tiene prácticas»).
- Si la hora que ofrecen cabe entera en lo aprobado y sigue libre, confirma, la apunta y te avisa. Si no, te pregunta.
- Como mucho 6 mensajes por gestión y 3 llamadas al día. A los 5 días sin cerrar, la deja y te lo dice.
- De ti solo da tu nombre y para qué es la cita. Tu teléfono, solo si tú le dictas el mensaje.
- Nunca paga, envía formularios, publica ni borra en una web.

## WhatsApp

Lo manda un ordenador tuyo con Helen y WhatsApp vinculado. Sin ninguno, te da un enlace `wa.me` con el texto ya escrito y le
cuentas tú la respuesta.

En Control → WhatsApp ves a quién has dejado sin contestar y las conversaciones que has abierto desde Helen, con lo que te
responden. «¿A quién tengo sin contestar?», «¿qué me ha dicho Javi?» o «a Leire no hace falta contestarle» también sirven, y
no pasan por ningún modelo de IA. Si dices tres veces que a alguien no hace falta contestarle, deja de avisarte de esa
persona. Qué se mira y qué sale del ordenador: [WhatsApp](ASSISTANT-WHATSAPP.md).

## Llamadas (Twilio)

Sin esto, Helen te da el botón para llamar y qué decir.

### Coste (tarifas de Twilio para España, consultadas el 22-12-2026, en dólares)

| Concepto | Precio |
|---|---|
| Minuto a un fijo | 0,0178 |
| Minuto a un móvil (con número de origen europeo) | 0,0486 |
| Minuto a un móvil (con número de origen de fuera de Europa) | 0,18 |
| Reconocer lo que dicen, por turno | 0,02 |
| Voz neuronal, por cada 100 caracteres | 0,0032 |
| Detectar contestador, por llamada | 0,0075 |
| Número español local, al mes | 5,50 |

Fuente: <https://www.twilio.com/en-us/voice/pricing/es>. Una llamada de dos minutos con seis turnos sale por unos 0,20 $ a un fijo
y 0,25 $ a un móvil (estimación). Aparte va lo que gaste el modelo.

### Qué número usar para llamar

La guía de Twilio para España pide usar un número de Twilio en las llamadas nacionales, y no permite móviles españoles como
identificador en llamadas de atención o comerciales: <https://www.twilio.com/en-us/guidelines/es/voice>. Compra un número local
español. Para tenerlo piden DNI o NIE y una dirección en la provincia del prefijo:
<https://www.twilio.com/en-us/guidelines/es/regulatory>.

### Activarlo

1. Crea la cuenta en Twilio y pásala de prueba a pago (la de prueba solo llama a números que verifiques).
2. Compra un número local español con voz y manda la documentación que pida.
3. En Vercel, en el entorno de producción, pon `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_FROM` (el número, `+34…`).
4. Comprueba que están `RECORDATORIOS_EMAIL` y `RECORDATORIOS_PASSWORD`: las llamadas entran sin navegador.
5. Si la web no usa el dominio de producción de Vercel, pon `HELEN_URL` con la dirección exacta (`https://…`). Twilio tiene que
   poder llegar a ella sin contraseña: una preview protegida no sirve.

### Cómo va una llamada

La primera frase dice que es Helen, la asistente virtual de Eneko, y para qué llama. Escucha por turnos, voz `Polly.Lucia-Neural`,
sin grabar, 5 minutos como mucho. Si salta el contestador, cuelga y te avisa. Si piden hablar contigo, ofrece que llames tú. Solo
marca fijos y móviles españoles (nada de 80x, 90x, 118, números cortos ni extranjeros).

`POST /api/llamadas/[id]` y `/estado` comprueban la firma `X-Twilio-Signature` y que el id vaya firmado por el servidor.

## Demo

No sale nada. La otra parte «contesta» en el siguiente mensaje, con datos inventados.
