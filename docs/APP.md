# La app del móvil

Es la misma Helen de la web, dentro de una app para iPhone y Android, con lo que una web no puede hacer. Lo que cambia en la web cambia también en la app sin instalar nada. Está en [`app/`](../app), hecha con Capacitor, y la compila GitHub.

La primera vez te pregunta la dirección de tu Helen. Lo demás se enciende en Ajustes, «App del móvil»: cada cosa tiene su interruptor, pide su permiso al encenderla y dice si lo tiene.

| | iPhone | Android |
|---|---|---|
| Abrirla con tu cara, tu huella o el código (Ajustes, «Seguridad») | Sí | Desde Android 11 |
| Saber cuándo llegas a tus sitios y cuándo te vas, con la app cerrada | Sí, los 20 más cercanos | Sí |
| Los pasos de cada día | Al abrirla y, con «Mis sitios» encendido, cuando te mueves | Al abrirla, desde Android 14 |
| Dónde dejas el coche | Con un atajo, abajo | Sola, al apagarse su Bluetooth |
| «Oye Siri, pregúntale a Helen» | Sí | No |
| Temporizadores que suenan sin conexión y con la app cerrada | Sí | No: te llegan por Telegram |

Los sitios son los que tienes en Ajustes, «Tus sitios», con ubicación. Lo que pasa sin cobertura se queda en el móvil y sale después, con la hora a la que pasó.

## Instalarla en Android

1. En GitHub, con tu cuenta abierta: Actions, «App», la última en verde. Abajo, en Artifacts, baja `Helen-Android` y descomprímelo.
2. Abre el `.apk` en el móvil. Te pide permiso para instalar apps de fuera de Google Play.
3. Al encender «Mis sitios», en Ubicación elige «Permitir siempre».

Cada compilación va firmada con una clave distinta, así que para cambiar de versión hay que quitar la anterior. Casi nunca hace falta: lo que cambia es la web.

## Instalarla en el iPhone

Apple no deja instalar una app de fuera de su tienda sin firmarla. Con tu cuenta de Apple de siempre es gratis, pero la firma dura siete días. Baja `Helen-iPhone` de la misma página y elige una de estas:

- **AltStore Classic.** Se instala desde un ordenador con AltServer. Abres el `.ipa` con AltStore y la renueva sola si ese ordenador está encendido en la misma wifi.
- **Sideloadly.** En el ordenador, arrastras el `.ipa`, conectas el iPhone y pones tu cuenta. Cada semana, otra vez.
- **Xcode.** En un Mac: `cd app && npm ci && npx cap sync ios`, abre `ios/App/App.xcodeproj`, elige tu equipo en Signing y dale a Run.

En el iPhone, la primera vez: Ajustes, General, VPN y gestión de dispositivos, confía en tu cuenta. Y en Privacidad y seguridad, activa el modo de desarrollador.

Si caduca, la app no se abre hasta que la firmas otra vez, y mientras tanto no cuenta nada; lo que tenías puesto sigue ahí. La cuenta de desarrollador de Apple (99 dólares al año) alarga la firma a un año.

## Lo que Apple no deja a una app

Se hace con la app Atajos, y con la de Helen instalada no hay que copiar direcciones ni claves:

- **El coche.** Automatización, «Bluetooth», elige el de tu coche, «Se desconecta» y «Ejecutar inmediatamente». Añade la acción «He aparcado» de Helen. Necesita «Mis sitios» encendido con el permiso «Siempre».
- **Minutos de ejercicio y entrenos.** Están en Salud, y con la firma gratuita no es seguro que se pueda leer desde la app. Van con el atajo de Ajustes, «Tus sitios», «Atajos del iPhone».
- **Compartir con ella** una foto o un enlace desde otra app. Con el atajo de Ajustes, «Siri en el iPhone».

## Lo que no hace

- **Avisos de Helen con la app cerrada.** En el iPhone hacen falta la cuenta de pago y un servidor de Apple. Te siguen llegando por Telegram o por Recordatorios.
- **Conectar Google.** No deja entrar desde dentro de una app: abre tu Helen en el navegador y conéctalo ahí. Luego funciona en todas partes.
- **Recordatorios de Apple, calendario y contactos del móvil.** No los lee. El calendario entra conectando Google, y los contactos, desde un archivo (Ajustes, «Contactos»).
- **Compartir en Android** y bajar el Excel de finanzas en Android. Para eso, la web en el navegador.
- **Abrirse sin conexión en el iPhone** si la habías cerrado del todo. Espera y se abre sola cuando vuelve.

## Tus datos

- La clave que abre a Helen se crea en el chip del móvil y no sale de él.
- La app tiene su propia clave para escribir en tu Helen. Está cifrada en el móvil y sale en Ajustes, «Siri en el iPhone», donde se quita.
- Salir de la cuenta o «Usar otra dirección» borra todo lo que había en la app. Si pierdes el móvil, «bloquéalo todo» anula también su clave.
- Solo habla con la dirección que le diste. Cualquier otro enlace se abre fuera.

## Compilarla

`.github/workflows/app.yml` la compila cuando cambia `app/`, y a mano desde Actions. Si pones la dirección de tu Helen en la variable `HELEN_URL` del repositorio (Settings, Secrets and variables, Actions, Variables), sale con ella puesta y no la pregunta.

| Dónde | Qué |
|---|---|
| `app/www/` | La primera pantalla y `helen-app.js`, que le da a la web `window.HelenApp` |
| `app/ios/App/Helen/` | La parte de iPhone, en Swift. `Core/` es lo que se prueba con `swift test` |
| `app/android/app/src/main/java/` | La de Android, en Kotlin |
| `web/src/lib/client/phone.ts`, `web/src/components/MobileApp.tsx` | Lo que hace la web cuando está dentro |

Los iconos salen de `node web/scripts/avatar/render.mjs app`.
