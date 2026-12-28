# La app del móvil

Es la misma Helen de la web, dentro de una app para iPhone y Android, con lo que una web no puede hacer. Lo que cambia en la web cambia también en la app sin instalar nada. Está en [`app/`](../app), hecha con Capacitor, y la compila GitHub.

La primera vez te pregunta la dirección de tu Helen. Lo demás se enciende en Ajustes, «App del móvil»: cada cosa tiene su interruptor, pide su permiso al encenderla y dice si lo tiene.

| | iPhone | Android |
|---|---|---|
| Abrirla con tu cara, tu huella o el código (Ajustes, «Seguridad») | Sí | Desde Android 11 |
| Saber cuándo llegas a tus sitios y cuándo te vas, con la app cerrada | Sí, los 20 más cercanos | Sí |
| Avisarte de que te levantes tras una hora sin moverte, estés donde estés | Sí, «Si me muevo». Suena aunque no haya cobertura | No |
| Los sitios donde pasas un rato una y otra vez, para proponerte guardarlos | Sí, con «Mis sitios» encendido | No |
| Recordatorios de Apple, en los dos sentidos | Sí, al abrirla | No |
| Salud: pasos, sueño, pulso y peso | Sí, si la firma lo deja | No |
| Casa de Apple: luces, enchufes | Sí, en la red de casa y si la firma lo deja | No |
| Los pasos de cada día | Al abrirla y, con «Mis sitios» encendido, cuando te mueves | Al abrirla, desde Android 14 |
| Dónde dejas el coche | Con un atajo, abajo | Sola, al apagarse su Bluetooth |
| «Oye Siri, pregúntale a Helen» | Sí | No |
| Temporizadores que suenan sin conexión y con la app cerrada | Sí | No: te llegan por Telegram |

**En qué punto está lo nuevo del iPhone.** Levantarse, los sitios que repites, Recordatorios, Salud y Casa están escritos, se compilan en GitHub y su lógica tiene pruebas, pero **nadie los ha probado todavía en un iPhone de verdad**. Si algo no va, díselo a Helen.

- **Si me muevo.** Mira los sensores de movimiento, no la cámara ni el micrófono, y cuenta cualquier paseo, aunque sea de un minuto. Pide «Movimiento y forma física» y la ubicación «siempre», que es lo que mantiene la app despierta. Gasta algo más de batería: usa la ubicación de baja precisión.
- **Recordatorios.** Solo toca tu lista por defecto y una que se llama «Helen»; las demás, que pueden ser compartidas, ni las cambia. Lo que tachas en un lado se tacha en el otro. Si cambias lo mismo en los dos, gana Helen. La primera vez no se trae nada: solo empareja.
- **Salud.** Solo lee. Apple no dice qué has permitido: lo que falte, falta, y no sale un cero.

Los sitios son los que tienes en Ajustes, «Tus sitios», con ubicación. Lo que pasa sin cobertura se queda en el móvil y sale después, con la hora a la que pasó.

## Bajar el archivo

Se baja de GitHub, desde el ordenador y con tu cuenta de GitHub abierta (sin entrar no deja):

1. Abre [las compilaciones de la app](https://github.com/eneekoruiz/helen/actions/workflows/app.yml).
2. Toca la primera de la lista que tenga la marca verde y ponga `main`.
3. Baja hasta el final, a «Artifacts». `Helen-iPhone` es la del iPhone y `Helen-Android`, la de Android.
4. Lo que se baja es un `.zip`: ábrelo y saca lo de dentro, `Helen.ipa` o `Helen.apk`.

GitHub los borra a los 90 días. Si ya no están, arriba a la derecha dale a «Run workflow», espera unos cinco minutos y sale otra.

## Instalarla en el iPhone, sin pagar

Vale para cualquier iPhone con iOS 16 o más, como el 16. Apple no deja instalar una app de fuera de su tienda sin firmarla. Firmarla con una cuenta de Apple normal es gratis, pero dura siete días: luego hay que repetir los pasos 4 a 6. No se pierde nada de lo que tenías puesto.

Lo hace un programa del ordenador, [Sideloadly](https://sideloadly.io), que no es de Apple y te pide la contraseña de la cuenta con la que firma. Créate una cuenta de Apple solo para esto en [account.apple.com](https://account.apple.com) y no uses la tuya de siempre. En el iPhone no hay que cambiar de cuenta.

1. En Windows, instala iTunes y iCloud bajándolos de la web de Apple, no de la tienda de Microsoft: Sideloadly no ve el móvil con los de la tienda. En un Mac no hace falta.
2. Instala Sideloadly y ábrelo.
3. Conecta el iPhone con el cable, desbloquéalo y toca «Confiar» cuando pregunte por este ordenador.
4. Arrastra `Helen.ipa` a la ventana de Sideloadly. Comprueba que arriba sale tu iPhone.
5. En «Apple ID» escribe el correo de la cuenta que has creado y dale a Start. Te pide la contraseña y el código que llega a esa cuenta.
6. Espera a que ponga «Done». Helen ya está en la pantalla del iPhone, pero todavía no se abre.
7. En el iPhone: Ajustes, General, «VPN y gestión de dispositivos». Toca esa cuenta y luego «Confiar». Solo la primera vez.
8. En el iPhone: Ajustes, «Privacidad y seguridad», abajo del todo, «Modo de desarrollador». Actívalo, deja que se reinicie y di que sí al volver. También solo la primera vez, y no sale en la lista hasta que hay una app así instalada.

Con una cuenta gratuita caben tres apps instaladas de esta forma a la vez.

**Firma gratuita, la vía elegida.** Eneko decidió el 2026-12-26 no pagar la cuenta de Apple: firma gratuita de 7 días, renovada repitiendo los pasos 4 a 6 o sola con AltStore si el PC está encendido en la misma wifi. Si el equipo gratuito se niega a aprovisionar Salud/Casa (HealthKit/HomeKit), se compila con `Helen-free.entitlements`: esos interruptores quedan preparados y apagados, y Recordatorios funciona igual. La cuenta de pago queda como opción futura.

**Para no repetirlo cada semana.** [AltStore Classic](https://altstore.io) la renueva sola si el ordenador está encendido en la misma wifi que el iPhone. Se instala parecido: AltServer en el ordenador, desde él AltStore en el iPhone y, dentro de AltStore, «My Apps», el «+» y `Helen.ipa`, que antes tienes que pasar al móvil. Con la cuenta de desarrollador de Apple (99 dólares al año), la firma dura un año.

**Con un Mac y Xcode.** `cd app && npm ci && npx cap sync ios`, abre `ios/App/App.xcodeproj`, elige tu cuenta en «Signing & Capabilities» y dale a Run con el iPhone conectado. Hace falta Node 24. También dura siete días.

Mientras está caducada no se abre ni cuenta nada. La web sigue igual.

## Instalarla en Android

1. Pasa `Helen.apk` al móvil: por cable, por Drive o mandándotelo a ti por Telegram.
2. Tócalo en el móvil. Dirá que no puede instalar apps de esa procedencia: toca «Ajustes», activa «Permitir de esta fuente» y vuelve atrás.
3. Toca «Instalar». Si Play Protect avisa de que no conoce al desarrollador, «Más detalles» e «Instalar de todas formas»: es verdad, la has compilado tú.

No caduca. Cada compilación va firmada con una clave distinta, así que para poner otra más nueva hay que quitar antes la que hay. Casi nunca hace falta, porque lo que cambia es la web.

## La primera vez que la abres

1. Escribe la dirección de tu Helen, la misma que abres en el navegador, y toca «Abrir».
2. Entra con tu correo y tu contraseña de siempre.
3. Ajustes, «Seguridad», «Abrirla con tu cara»: toca «Poner mi cara o mi huella», o «Añadir la de este dispositivo» si ya la tenías en otro.
4. Ajustes, «App del móvil»: enciende lo que quieras.
   - **Mis sitios, en el iPhone.** Pregunta dos veces. Primero «Permitir al usar la app» y después «Cambiar a Permitir siempre». Deja puesta «Ubicación exacta».
   - **Mis sitios, en Android.** Primero «Mientras se usa la app» y después, en la pantalla que se abre, «Permitir siempre».
   - **Dónde dejo el coche, en Android.** Al encenderlo sale la lista de tus Bluetooth: elige el del coche.
5. Para que sepa que llegas a un sitio tiene que saber dónde está: en Ajustes, «Tus sitios», añádelo estando allí y marca «Está donde estoy ahora».

Para comprobar que funciona, sal de uno de tus sitios, aléjate unas calles y vuelve. En «Tus sitios», debajo del nombre, pone cuándo has llegado.

Debajo de cada interruptor pone si tiene permiso. Si dijiste que no sin querer, «Abrir los ajustes del móvil» te lleva a donde se cambia.

## Lo que Apple no deja a una app

Se hace con la app Atajos, y con la de Helen instalada no hay que copiar direcciones ni claves:

- **El coche.** En Atajos, pestaña «Automatización», toca el «+» y elige «Bluetooth». Elige el de tu coche, «Se desconecta» y «Ejecutar inmediatamente». En la lista de acciones busca «Helen» y toca «He aparcado». Necesita «Mis sitios» encendido y con permiso siempre.
- **Minutos de ejercicio y entrenos.** No los lee la app. Van con el atajo de Ajustes, «Tus sitios», «Atajos del iPhone».
- **Compartir con ella** una foto o un enlace desde otra app. Con el atajo de Ajustes, «Siri en el iPhone».

## Lo que no hace

- **Avisos de Helen con la app cerrada.** En el iPhone hace falta la cuenta de pago de Apple y, en Android, un servicio de Google. Te siguen llegando por Telegram o por Recordatorios.
- **Conectar Google.** No deja entrar desde dentro de una app: abre tu Helen en el navegador y conéctalo ahí. Luego funciona en todas partes.
- **Calendario y contactos del móvil.** No los lee. El calendario entra conectando Google, y los contactos, desde un archivo (Ajustes, «Contactos»).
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
