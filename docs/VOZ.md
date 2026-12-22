# Voz en directo

Hablas con Helen y contesta con voz natural, al momento. La puedes cortar hablando encima, puedes escribirle en medio y usa las mismas herramientas y la misma conversación que el chat. Funciona con la API Live de Gemini.

## Cómo va

1. El navegador pide `POST /api/live`. El servidor devuelve un token de un solo uso y vida corta (10 minutos como mucho) con las instrucciones, las herramientas y la voz bloqueadas dentro. La clave nunca sale del servidor.
2. El audio va directo del navegador a Google. Las herramientas se ejecutan en `/api/live/tool` y lo hablado se guarda con `/api/live/turns`.
3. Lo que necesita un sí (borrar varias cosas, mandar algo…) solo se hace con el botón o con un «sí» claro justo después de la pregunta. El servidor lo comprueba con la transcripción.
4. Se cierra sola tras 45 segundos de silencio. Si se corta la conexión, sigue donde estaba.

## Coste

| Modelo `gemini-4-live` | Precio |
|---|---|
| Capa gratuita | 0 €, con límites por proyecto. Google puede usar lo que se envía para mejorar sus productos. |
| Capa de pago, escuchar | unos 0,005 $ por minuto de audio |
| Capa de pago, hablar | unos 0,018 $ por minuto de audio |

En la de pago, cada respuesta vuelve a cobrar el contexto acumulado de la conversación, así que una charla larga sale más cara que la suma de esos minutos. Fuentes, consultadas el 22 dic 2026: [precios de Gemini 4 Live](https://straitly.ai/news/gemini-4-live) (3 dic, cita la página de precios de Google) y [cómo cobra la API Live](https://www.cekura.ai/blogs/gemini-live-api-pricing). Comprueba los límites de tu clave en AI Studio.

Para no gastar de más hay un tope diario en el servidor: 30 minutos por defecto. La demo sin cuenta se queda en 2 minutos por conversación y 5 conversaciones por hora.

## Variables

| Variable | Para qué | Por defecto |
|---|---|---|
| `GEMINI_API_KEY` | Obligatoria | |
| `GEMINI_LIVE_MODEL` | Cambiar de modelo (`gemini-live-1` es de pago) | `gemini-4-live`, y si tu clave no lo tiene, `gemini-3.8-live` |
| `GEMINI_LIVE_VOICE` | Voz | `Aoede` |
| `HELEN_LIVE_MINUTES` | Minutos al día | `30` |

## Probado y sin probar

Probado con una API Live simulada (`web/tests/live/`) y en Chrome con micrófono falso. Sin probar con Google ni en un iPhone de verdad.
