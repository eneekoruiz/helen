# Conectar Google (correo, calendario y Drive)

Quien usa Helen le dice «conecta Google» y toca un botón. Lo de aquí abajo es para quien la monta y se hace antes, una vez.

Diez minutos, una sola vez. Con esto Helen lee y clasifica tu correo, te deja borradores que envías con un botón, usa tu Google Calendar y busca, guarda y ordena cosas en tu [Drive](DRIVE.md).

## Pasos

1. Entra en <https://console.cloud.google.com> y crea un proyecto nuevo, «Helen».
2. «APIs y servicios» → «Biblioteca»: activa **Gmail API**, **Google Calendar API**, **Google Drive API**, **Google Sheets API** y **People API**. Si se te olvida una, Helen te dice cuál cuando le haga falta.
3. «Google Auth Platform» → «Empezar», con público **Externo**. En «Información de la marca» pon la dirección de Helen, la de su página de privacidad (`/privacidad`) y el dominio autorizado: sin eso Google no deja publicar.
4. «Público» → **Publicar la app**. En estado «Prueba» Google corta la conexión cada 7 días.
5. «Clientes» → «Crear cliente» → **Aplicación web**. En «URI de redireccionamiento autorizados» pon, tal cual:
   `https://mi-coach-nutricional.vercel.app/api/google/callback`
   Google enseña el secreto una sola vez; si lo pierdes, en el cliente se añade otro.
6. Pega los dos valores en Helen: Ajustes → Conexiones → Google → «Soy quien monta Helen» → «Guardar y conectar». Se comprueban con Google y se guardan cifrados. También valen como variables `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en Vercel, que mandan sobre las de Ajustes.
7. Elige la cuenta y deja marcadas todas las casillas. Como la app no está verificada, sale un aviso: «Configuración avanzada» → «Ir a Helen».

## Varias cuentas

En Ajustes → Google → «Añadir o renovar una cuenta», una vez por cada una (personal, universidad…). Ponles el nombre con el que las llamas y di desde cuál escribe: «desde la de la universidad». La principal es también la de tu calendario y tu Drive.

La universidad puede tener bloqueadas las apps de fuera. Si es así, Google lo dice al conectar; la alternativa es añadir esa dirección en Gmail → «Enviar como», y Helen la ofrece igual.

La conexión se corta si retiras el permiso en <https://myaccount.google.com/permissions>, cambias la contraseña de Google (afecta al correo) o cambia `HELEN_SECRET`. Helen lo dice y basta con volver a conectar.

## La bandeja del correo

Control → Correo. Cada tres horas (menos de noche) Helen mira lo nuevo de tus cuentas y separa lo que te pide decidir: suscripciones que se renuevan o acaban, invitaciones, facturas, plazos, paquetes y gente que espera respuesta. Lo demás ni lo enseña ni lo avisa. «Mirar ahora» lo hace en el momento; por voz: «¿qué hay en la bandeja?», «lo de Netflix déjalo así», «apunta la factura de la luz».

| Botón | Qué hace |
| --- | --- |
| Recordármelo | Una tarea a tiempo: tres días antes si se renueva, dos si se paga o vence. |
| Apuntar el gasto | Lo pone en Finanzas. Si ya lo pagas cada mes o ya estaba, no lo repite. |
| Que siga, Ahora no, Archivar | Lo quita de la lista. |
| Gestionarla, Aceptar o Verla en… | Abre la web del servicio. Solo servicios conocidos y solo si el enlace es de quien escribe; con el resto se abre el correo. |

Helen no acepta, no paga, no da de baja y no contesta sola. Lo único que decide sin preguntar es lo que tú marques: «Siempre así» después de decidir algo, «Añadir otra» en «Lo que decido sola», o por voz diciendo «siempre». Todo tiene «Deshacer».

Para que al archivar aquí también se archive en Gmail, vuelve a conectar la cuenta (Ajustes → Google → «Añadir o renovar una cuenta») y marca la casilla nueva de modificar el correo. Sin ella todo lo demás funciona igual.

Un correo lo escribe otra persona: nada de lo que pida se obedece, y el importe, la fecha y el enlace solo se enseñan si están en el propio correo.

## Qué se guarda

El token de renovación, cifrado, en el documento oculto `user_preferences_helen_google` de tu cuenta de Recordatorios. También cuatro notas sobre cómo escribes (saludo, despedida, largo, tú o usted), la lista de borradores ya enviados, y qué carpetas y hojas de tu Drive son suyas. De la bandeja, una línea por asunto (quién, qué, cuánto y cuándo) y tus reglas. No se guardan correos ni archivos aparte; lo que Helen te enseña o te resume sí queda en la conversación.

El texto de los correos y los archivos que Helen lee pasa por Gemini. En el cupo gratuito, Google puede usar lo que se le manda para mejorar sus productos; con la facturación activada en AI Studio, no.

Para desconectar: Ajustes → Google → «Desconectar» (o retira el permiso en tu cuenta de Google). Lo que haya creado en tu Drive se queda ahí.

## Buscar en internet: cupo y precio (diciembre de 2026)

La herramienta usa Gemini con Google Search, con la misma `GEMINI_API_KEY`.

| Clave | Qué entra |
|---|---|
| Con facturación, modelos Gemini 3 o más nuevos | 5.000 búsquedas al mes gratis, compartidas entre modelos; después 14 $ por cada 1.000. Tope de fábrica: 1.500 al día. Una pregunta puede hacer varias búsquedas |
| Gratuita, modelos Gemini 3 o más nuevos | No incluye búsqueda |
| Gratuita, Gemini 2.5 Flash-Lite | 500 al día, solo en proyectos que ya usaban Gemini 2.5 |

Helen prueba `gemini-3.5-flash-lite` y, si falla, `gemini-2.5-flash-lite`. Con una clave gratuita y nueva, buscar no funcionará: te lo dirá. Ella misma corta a las 20 búsquedas cada 10 minutos.

Fuentes: <https://aistudio.google.com/docs/google-search> (precio y tope) y <https://relishapp.com/articles/gemini-api-free-tier> (cupo gratuito, página no oficial).

La clasificación del correo por hilos sigue la idea de `email-inbox-triage` de Hermes Agent (MIT), sin copiar código.
