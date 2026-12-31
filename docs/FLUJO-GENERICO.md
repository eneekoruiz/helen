# Helen como flujo genérico

Helen es un asistente personal configurable, no el asistente de una persona
concreta. Quien la despliegue pone su configuración; el código no lleva la
vida de nadie dentro.

## Qué se configura, y dónde

| Pieza | Variable / ajuste | Sin configurar |
| --- | --- | --- |
| Cómo te llama | `HELEN_USER_NAME` | «la persona usuaria» |
| Id interno de la persona dueña | `HELEN_OWNER_ID` | `owner` |
| Tu app de tareas (Recordatorios u otra compatible) | `RECORDATORIOS_URL` y `NEXT_PUBLIC_RECORDATORIOS_URL` | marcador `recordatorios.example.com` |
| Dirección de tu Helen web | `HELEN_URL` | marcador `tu-helen.example.com` en la CLI |
| Correo y contraseña de canales | `RECORDATORIOS_EMAIL` / `RECORDATORIOS_PASSWORD` | canales apagados |
| Casa, altavoces, Spotify, Google, Telegram, Echo | variables de `web/.env.example` | cada integración apagada hasta configurarla |

El resto de variables está en `web/.env.example`, comentado una a una.
Ningún valor personal va en el repo: ni nombres, ni dispositivos, ni rutas,
ni direcciones de despliegues concretos. Los ejemplos usan `example.com` y
nombres de ejemplo.

## Montar tu propio flujo

1. Despliega `web/` con tus variables (ver `docs/WEB.md`).
2. Pon `HELEN_USER_NAME` y, si ya tienes datos de una instalación anterior,
   `HELEN_OWNER_ID` con el id que esos datos ya usan: cambiarlo sin migrar
   deja los datos huérfanos.
3. Apunta `RECORDATORIOS_URL` a tu app de tareas, o trabaja solo con la base
   propia de Helen (`docs/BASE-PROPIA.md`).
4. Conecta un ordenador con `helen conectar` indicando la dirección de tu
   Helen; sin indicar, usa el marcador y te la pide.
5. Activa solo las integraciones que uses: casa, altavoz, correo, calendario.
   Cada una se enciende con sus variables y se apaga quitándolas.

## Regla para contribuir

Si un cambio necesita un dato de una persona concreta —nombre, dispositivo,
habitación, ruta, dirección de su despliegue—, va a configuración o a un
ejemplo genérico, nunca escrito en el código. Los tests usan nombres y
direcciones de ejemplo.
