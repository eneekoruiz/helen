# Smart Gallery: delegación `gallery:review`

Cribado completo de las fotos nuevas una vez al mes, sin depender de que el PC
esté encendido. Helen/Muse encarga la pasada por la API v2 con el scope
acotado `gallery:review`, se criba, y de vuelta llega un informe JSON con
conteos, clasificaciones, correcciones aplicadas, cola de dudosas y
propuestas de limpieza. **Nada se borra sin el OK de Eneko: ningún endpoint de
esta delegación borra fotos; el informe solo propone.**

## Las dos vías

- **`drive` (principal).** El PC puede estar apagado. Las fotos nuevas llegan
  sincronizadas a una carpeta privada de Drive y Helen/Muse criba desde
  Drive: verifica que cada foto nueva está en la carpeta que debe y pertenece
  a la persona que debe (agrupación facial existente), corrige solo lo de
  confianza alta y deja lo dudoso en cola para Eneko. Cuando el PC despierte,
  la Helen local / Smart Gallery reconcilia el resultado en local y lo
  confirma con `POST .../reconcile`.
- **`pc` (cuando el PC está despierto).** El agente local abre Smart Gallery
  en su navegador local, ejecuta los algoritmos allí y devuelve el mismo
  informe. No necesita reconciliación. Con el PC encendido, las fotos del
  iPhone llegan solas a Smart Gallery vía iCloud para Windows: su carpeta
  iCloud Photos (`apple_service`, `ICLOUD_PHOTOS_DIR` en
  `~/Pictures/iCloud Photos/Photos`) sincroniza el carrete, y Smart Gallery
  la vigila con `icloud_sync_service.py` (endpoints `/icloud/start`,
  `/icloud/stop`, `/icloud/status`; arranque automático con
  `SMART_GALLERY_AUTO_START_ICLOUD`). No usa pyicloud: es la carpeta local
  que mantiene iCloud para Windows. Con el PC apagado esa vía no existe y
  manda la de Drive.

Carpeta de Drive de la vía principal, ya creada y privada (sin compartir):
`Espiritualismo/Galería/Entrada - cribado fotos`. Ahí deja la sincronización
las fotos nuevas sin cribar, y ahí queda referenciado lo ya cribado y la cola
de dudosas. Es el valor por defecto del encargo (`entradaFolder` y
`cribadoFolder` apuntan a ella) y se puede cambiar al crearlo.

## Cómo llegan las fotos a Drive (todavía no está activo)

Las fotos nuevas viven en el iPhone 16 de Eneko. El iPhone está emparejado y
en línea con Helen/Muse, pero **no da acceso a su galería** (42 comandos
disponibles y ninguno de fotos, sin `photos.search`), así que Helen no puede
sacarlas del móvil directamente: tienen que llegar a Drive por
sincronización. **Esa sincronización no consta activa hoy**; la carpeta
destino sí existe ya y es privada.

Paso de activación para Eneko (una vez, en el iPhone):

1. Abrir la app **Google Drive** con su cuenta y entrar en
   `Espiritualismo > Galería > Entrada - cribado fotos` para comprobar que la
   ve.
2. Elegir cómo suben las fotos nuevas a esa carpeta:
   - **Subida a la carpeta** (la vía que alimenta el cribado tal cual):
     desde la app de Drive, «+» → Subir → Fotos y vídeos, eligiendo las
     nuevas; o un atajo de iOS que suba las fotos recientes a esa carpeta.
     Es manual o semiautomática, pero las fotos caen exactamente donde
     Helen/Muse criba.
   - **Copia de seguridad de la app de Google Drive** (Ajustes → Copia de
     seguridad): sube fotos y vídeos sola, pero a la copia de
     Drive/Google Fotos, **no a la carpeta de entrada**; serviría de
     respaldo, no alimenta el cribado sin un paso extra de moverlas.
   - Una app de sincronización de carpetas que copie el carrete a la carpeta
     de entrada, si Eneko prefiere automatizarlo del todo.
3. Dejar la carpeta privada, sin enlace compartido: el cribado por Drive
   significa que Helen/Muse ve las fotos que entren ahí, así que lo que
   suba a `Entrada - cribado fotos` es lo que Eneko decide exponer a ese
   cribado.

Con el PC encendido hay además la vía iCloud para Windows descrita arriba
(carpeta iCloud Photos + `icloud_sync_service.py`): las fotos del iPhone
llegan solas a Smart Gallery en local, sin pasar por Drive. Pero si el PC
pasa días apagado, esa sincronización no corre y la entrada de Drive se
queda vieja si nadie sube desde el móvil; por eso Drive es la vía principal
y el PC reconcilia al despertar. El informe que
vuelve por la API nunca lleva fotos ni rutas completas: referencias relativas
y hashes.

Subir imágenes nuevas a Drive **desde el agente** es otra cosa: la opción
`driveUpload` del encargo, **desactivada por defecto**. Solo si Eneko la activa
en un encargo puede el informe decir que se subieron imágenes; si está
desactivada y el informe dice haber subido algo, la API lo rechaza. Mover
fotos dentro de Drive durante el cribado no es una subida: es una corrección
registrada y reversible.

## Flujo mensual

1. Helen/Muse crea el encargo del mes: `POST /api/agent/v2/gallery/reviews`
   con `{month: "2027-01"}`. Es idempotente por mes (clave de idempotencia
   `gallery:YYYY-MM` salvo que se pase otra en `Idempotency-Key` para una
   repasada intencionada): crear dos veces devuelve el mismo encargo. Nace
   `pendiente`, vía `drive`, `driveUpload: false`, umbral de confianza 0,9, y
   deja un recordatorio etiquetado `#smart-gallery` visible en la app de
   Eneko (no entra en la cola `#lo_hace_helen`).
2. Quien criba reclama el encargo: `POST .../reviews/{id}/claim` con
   `{worker, leaseMinutes?}`. Pasa a `en_curso` con lease (240 min por
   defecto); el lease vivo de otro da `409 review_conflict`. La respuesta
   trae las instrucciones del encargo.
3. Cribado de las fotos nuevas desde la última pasada: carpeta correcta y
   persona correcta según la agrupación facial existente.
   - **Correcciones automáticas solo con confianza ≥ umbral** (0,9 por
     defecto, configurable 0,8-0,99 al crear el encargo), registrando cada
     cambio: qué foto (hash/ruta relativa), de dónde a dónde, confianza, y
     reversible siempre. La API rechaza un informe con correcciones por
     debajo del umbral.
   - **Lo dudoso no se toca**: va a la cola de dudosas del informe para que
     Eneko decida.
   - **Duplicadas, ráfagas y espacio recuperable se proponen**, no se
     ejecutan.
4. Devolución del informe: `POST .../reviews/{id}/report` con
   `{worker, report}` e `Idempotency-Key` opcional (reenviar con la misma
   clave devuelve lo mismo). El encargo pasa a `hecho`; si la vía era
   `drive`, queda `reconciliacion: pendiente`. El recordatorio se actualiza
   con el resumen y las dudosas que esperan decisión.
5. Si algo falla: `POST .../reviews/{id}/fail` con `{worker, error}` pasa a
   `error` y se puede reclamar de nuevo para reintentar.
6. Reconciliación en el PC (solo vía `drive`): cuando el PC esté encendido,
   la Helen local / Smart Gallery aplica en local lo cribado en Drive y
   confirma con `POST .../reviews/{id}/reconcile` `{worker}`. Idempotente.

Estados: `pendiente` → `en_curso` → `hecho` | `error` (y de `error` se vuelve
a reclamar). Consulta: `GET /api/agent/v2/gallery/reviews` (con
`?status=pendiente|en_curso|hecho|error`) y `GET .../reviews/{id}` con el
informe completo cuando está hecho.

## El informe

Esquema estricto (`galleryReportSchema` en `web/src/server/galleryReviews.ts`):
un campo extra, una URL o una ruta absoluta hacen fallar la validación en vez
de colarse. Contenido:

```json
{
  "summary": "Cribadas las fotos nuevas; nada borrado.",
  "newPhotos": { "count": 42, "since": "2026-12-01", "classified": 40, "unclassified": 2 },
  "classifications": [{ "label": "Familia", "count": 25 }],
  "totals": { "photos": 1200, "videos": 30, "totalBytes": 5000000000 },
  "duplicates": { "groups": 3, "files": 7, "recoverableBytes": 20000000,
                  "examples": [{ "hash": "abcdef0123456789", "relativePath": "Familia/IMG_0001.jpg" }] },
  "bursts": { "groups": 2, "photos": 18, "recoverableBytes": 30000000 },
  "recoverableBytes": 50000000,
  "corrections": [
    { "action": "mover_carpeta",
      "ref": { "hash": "0123456789abcdef", "relativePath": "entrada/IMG_0002.jpg" },
      "from": "entrada", "to": "Familia", "confidence": 0.97 }
  ],
  "doubtful": [
    { "ref": { "hash": "aaaa1111bbbb2222", "relativePath": "entrada/IMG_0003.jpg" },
      "reason": "Cara parecida a dos personas de la agrupación",
      "suggestedPerson": "Familia", "confidence": 0.62 }
  ],
  "proposals": [
    { "kind": "duplicadas", "title": "Borrar duplicadas exactas",
      "files": 4, "recoverableBytes": 20000000 }
  ]
}
```

El servidor impone `reversible: true` en cada corrección y
`requiresApproval: true` en cada propuesta. Listas con tope (1000
correcciones, 500 dudosas) y `correctionsTotal` / `doubtfulTotal` para decir
el total real si la lista viene recortada.

## Activación

1. Fusionar y desplegar esta rama (va sobre `feat/sin-whatsapp-experimental`,
   PR #144; no fusionar antes que su base).
2. En Ajustes, crear la clave de agente marcando también Smart Gallery
   (scope `gallery:review`), o una clave solo con ese scope para el agente
   local. Guardarla en el almacén seguro del agente que la use, nunca en un
   chat ni en el código.
3. La carpeta privada `Espiritualismo/Galería/Entrada - cribado fotos` ya
   está creada; comprobar que sigue sin compartir.
4. Activar en el iPhone la sincronización/subida de fotos nuevas a esa
   carpeta (paso a paso arriba; el iPhone emparejado no da acceso a su
   galería). Hasta entonces la vía `drive` cribará lo que haya en la
   carpeta, que puede ser nada.
5. Programar el encargo mensual en Helen/Muse (crear el encargo el día que
   Eneko elija, cribar desde Drive, presentar informe y dudosas) y, en la
   Helen local, la reconciliación cuando el PC despierte.

## Límites

- La API no borra ni decide dudosas: la cola de dudosas vive en el informe y
  Eneko decide en conversación; aplicar su decisión es trabajo del siguiente
  cribado o de Smart Gallery en local, no de un endpoint.
- Sin sincronización iPhone → Drive activa no hay fotos nuevas que cribar por
  la vía principal: el iPhone emparejado no expone su galería a Helen. La
  alternativa iCloud para Windows solo funciona con el PC encendido.
- La calidad del cribado depende de la agrupación facial y los algoritmos de
  Smart Gallery / Drive; la API solo transporta el encargo y el informe y
  hace cumplir umbral, privacidad del informe y `driveUpload`.
- Un solo scope `gallery:review` para crear, reclamar, informar y
  reconciliar: quien tenga la clave puede hacer las cuatro cosas. Si se
  quiere separar (Helen/Muse crea y lee; el agente local reclama e informa),
  harían falta dos scopes; hoy se separa por clave y por `worker`, y todo
  queda auditado.
- Máximo 3 encargos abiertos a la vez.
