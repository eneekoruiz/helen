# Conectar Google (correo, calendario y Drive)

Diez minutos, una sola vez. Con esto Helen lee y clasifica tu correo, te deja borradores que envías con un botón, usa tu Google Calendar y busca, guarda y ordena cosas en tu [Drive](DRIVE.md).

## Pasos

1. Entra en <https://console.cloud.google.com> **con la misma cuenta de Google que quieres conectar** y crea un proyecto nuevo, «Helen».
2. «APIs y servicios» → «Biblioteca»: activa estas cuatro: **Gmail API**, **Google Calendar API**, **Google Drive API** y **Google Sheets API**. Si se te olvida una, Helen te dice cuál cuando le haga falta.
3. «Google Auth Platform» → «Empezar». En tipo de usuario elige **Personal** (modo personal). Si no lo ves, mira «Quick setup for personal use» en <https://support.google.com/cloud/answer/15544987>. Solo se puede elegir al configurar el proyecto, por eso conviene uno nuevo.
4. «Clientes» → «Crear cliente» → **Aplicación web**. En «URI de redireccionamiento autorizados» pon, tal cual:
   `https://mi-coach-nutricional.vercel.app/api/google/callback`
5. En Vercel → Settings → Environment Variables, añade `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` con los dos valores del cliente, y vuelve a desplegar.
6. En Helen → Ajustes → «Conectar Google». Deja marcadas las cuatro casillas: calendario, leer correo, enviarlo y Drive.

## Que no caduque a los 7 días

- **Modo personal** (paso 3): sin caducidad de 7 días, sin verificación y sin el aviso de «app no verificada». Solo sirve para la cuenta que creó el proyecto.
- Si tienes que usar el tipo **Externo**: en «Público» (Audience) pulsa **Publicar la app** (estado «En producción») y conecta después. En estado «Prueba» Google corta la conexión cada 7 días. Publicada sin verificar y para tu uso propio, te saldrá un aviso: «Configuración avanzada» → «Ir a Helen».

La conexión también se corta si retiras el permiso en <https://myaccount.google.com/permissions>, cambias la contraseña de Google (afecta al correo) o cambia `HELEN_SECRET`. Helen lo dice y basta con volver a conectar.

## Qué se guarda

El token de renovación, cifrado, en el documento oculto `user_preferences_helen_google` de tu cuenta de Recordatorios. También cuatro notas sobre cómo escribes (saludo, despedida, largo, tú o usted), la lista de borradores ya enviados, y qué carpetas y hojas de tu Drive son suyas. No se guardan correos ni archivos aparte; lo que Helen te enseña o te resume sí queda en la conversación.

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
