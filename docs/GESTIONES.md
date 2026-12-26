# Gestiones: citas, llamadas, compra y webs

Helen te deja los mensajes escritos y llama por ti, dentro de las horas que has aprobado. Nada sale sin tu sí; y por WhatsApp no envía ella: lo lleva Helen de Muse.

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
- Cuando te contestan, se lo cuentas a Helen: si la hora cabe en lo que habías aprobado, te deja preparada la aceptación, la apunta y te avisa. Si no, decides tú.
- Como mucho 3 llamadas al día. A los 5 días sin cerrar, la deja y te lo dice.
- De ti solo da tu nombre y para qué es la cita. Tu teléfono, solo si tú le dictas el mensaje.
- Nunca paga, envía formularios, publica ni borra en una web.

## WhatsApp

WhatsApp lo lleva Helen de Muse, no esta Helen: aquí no se vincula ningún ordenador, no se lee ni se envía nada por
WhatsApp. Lo que sí hace es dejarte el texto preparado, con tu sí al texto exacto, y un enlace `wa.me` para abrirlo ya
escrito; o se lo encargas a Helen de Muse por la cola, que lo manda de verdad. Cuando te contesten, le cuentas la
respuesta y cierra la gestión contigo.

«¿A quién tengo sin contestar?» o «¿qué me ha dicho Javi?» te lo responde igual de claro: eso se lo preguntas a Helen de
Muse, que es quien lo ve.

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
