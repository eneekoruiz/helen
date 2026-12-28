# Altavoz y permisos (fase 9 y resto de la fase 1)

Todo se apaga en Control → Funciones («Altavoz y música», «Reservas y compras
con confirmación», «Llamar o escribir a contactos») sin borrar lo que sabe.
Gastar, pagar, reservar y llamar preguntan siempre, en cualquier nivel, y
pagar nunca lo hace sola. Pantallas: Control → Altavoz y la tablet fija en
`/tablet`. Por voz: la herramienta `altavoz`, `reserva`, `contacto_voz`,
`permisos`, `parar_todo` y `reanudar_todo`.

## Fase 9, punto a punto

- **81 Música.** Poner, pausar, seguir, saltar, anterior, parar y volumen, por
  artista o ambiente, con la sesión guardada. Fuente: tu
  ordenador (teclas multimedia) o una emisora. **Elegir en Spotify sale en
  «Próximamente»: lo hace Muse con tu cuenta.** El código propio queda por si
  algún día pones tu aplicación. Va
  por su Web API oficial con tu propia aplicación y tu OAuth
  (`HELEN_SPOTIFY_CLIENT_ID` y `HELEN_SPOTIFY_ACCESS_TOKEN` en el entorno del
  servidor, nunca en documentos ni en el repo; scopes mínimos
  `user-read-playback-state` y `user-modify-playback-state`). No había base
  previa (ni flujo OAuth ni almacén de tokens), así que el token vive solo en
  el entorno. **Bloqueo exacto:** controlar la reproducción dentro de Spotify
  necesita Premium y un dispositivo activo; sin eso Spotify responde 403/404
  y Helen lo dice y ofrece el ordenador o dejarlo en la cola de Helen, que sí
  tiene conectores. Elegir artista dentro de otra aplicación del PC tampoco
  puede: las teclas multimedia solo dan play/siguiente/anterior.
- **82 Radio y pódcast.** Emisoras y pódcast configurables con su dirección
  pública (stream o RSS, sin credenciales dentro), reproductor en Control y
  en la tablet, último episodio del RSS. No vienen direcciones inventadas:
  las añades tú.
- **83 Tiempo con aviso de lluvia.** El latido mira la previsión de tu ciudad
  y avisa una vez cuando la probabilidad sube al 60 % o más en las próximas
  12 horas. Apagable en Control → Altavoz y con la función entera.
- **84 Temporizadores, alarmas y recordatorios.** Temporizadores con nombre
  (ya existían), alarmas con nombre, repetición y posponer (snooze) con
  botones en el aviso, y recordatorios por la vía general. **Límite:** una
  alarma que no puede fallar va en el reloj del móvil; estas suenan por
  avisos y ordenadores encendidos.
- **85 Despertarla diciendo «Helen».** La tablet en `/tablet` escucha la
  palabra con la página abierta (y pide wake lock), y el Windows de siempre
  sigue con su gramática cerrada. **Bloqueo exacto:** escucha continua solo
  con tablet/web abierta y enchufada; con el móvil bloqueado el navegador no
  puede escuchar, y eso está escrito en la propia pantalla.
- **86 Rutinas por voz.** Frase disparadora y orden, encendible y apagable;
  si una frase dispara dos rutinas, no adivina ninguna. Las rutinas por hora
  siguen como estaban.
- **87 Avisos en todos los dispositivos.** Difusión a Telegram/push,
  ordenadores encendidos y tablets registradas (buzón del intercomunicador).
- **88 Intercomunicador.** Mensaje de texto o nota de voz (transcrita) a un
  dispositivo registrado por habitación. **Bloqueo exacto:** sin un aparato
  registrado en la habitación no hay altavoz que suene; el hardware lo pones
  tú.
- **89 Respuestas rápidas.** Verificado lo que había (el modelo, con búsqueda
  si cambia) y añadido lo determinista sin modelo: cuentas, porcentajes y
  conversiones. Lo demás no se inventa: va al modelo.
- **90 Tablet fija y pasar música.** `/tablet` es el kiosco: reloj grande, lo
  que suena, alarmas con posponer, intercomunicador y escucha «Helen». Pasar
  la música a otra habitación traspasa la sesión con su posición al aparato
  registrado de esa habitación.
- **91 Dormir, cuentos y audiolibros.** Sonidos para dormir generados en el
  cliente con WebAudio (lluvia, mar, viento, ruido rosa, fogata; sin
  archivos ni red), biblioteca de audiolibros y cuentos con tu archivo o su
  dirección y posición guardada, y cuento con su voz cuando no hay archivo.
- **92 Compras y reservas.** Flujo completo como propuesta: qué, dónde,
  cuándo, para cuántos y precio; tu sí confirma y se delega en Helen o queda
  confirmada; si hay pago, para antes de pagar y te pide el sí con el total
  exacto. Nunca paga sola, en ningún nivel de permiso.
- **93 Reconocer quién habla.** Perfiles opt-in con consentimiento y fecha;
  la puntuación la hace el aparato en local y solo gana un vencedor claro
  (≥0,85 y margen ≥0,15); si no, «no claro» y pregunta. **Bloqueo exacto:**
  sin una base segura de biometría en el servidor no se guarda ninguna huella
  de voz allí: solo nombre y consentimiento.
- **94 Llamar o escribir a un contacto.** Borrador entero con tu sí y el texto
  exacto; el correo sale por Gmail, el de WhatsApp queda preparado sin
  enviar (lo manda Helen de Muse si se lo encargas, o lo abres tú), y la
  llamada va por el proveedor existente (Twilio) solo tras tu sí y solo a
  números españoles, entregando tu mensaje tal cual y trayendo la
  respuesta. Sin Twilio configurado lo dice y te deja el texto.

## Resto de la fase 1

- **15 Permisos por niveles.** Cada función en «sola», «consultando» o
  «nunca», configurable por voz y en Control → Altavoz. Lo que pongas en
  «nunca» no se hace; en «consultando» pregunta antes. Gastar, pagar,
  reservar y llamar preguntan siempre, también en «sola». La seguridad
  (cerrar todo, parar todo, contraseñas, deshacer) no está en ninguna
  función y no se puede poner en «nunca».
- **53 Qué has hecho hoy y cuánto ha costado.** Historial del día y libro de
  tokens por día y mes, con tope mensual configurable: al alcanzarlo pasa al
  modelo barato y avisa una vez. Los euros solo salen si pones tu precio por
  millón de tokens; sin precio no se inventan.
- **71 Parar todo.** Además del cierre de seguridad: pausa amable y
  reversible («para todo» / «reanuda todo», botón en Control) que para
  avisos por iniciativa, rutinas, encargos y altavoz, sin contraseña para
  volver. Temporizadores y alarmas siguen sonando.
- **95 Gestor de conversaciones.** Estados nuevos «desconectado» (el
  ordenador dejó de contar a mitad) y «no claro» (señales que se contradicen
  o ninguna), con tests de casos difíciles. Nunca adivina un permiso, una
  pregunta ni una reanudación: en esos estados solo se puede cerrar y lo
  dice claro.
- **100 Repo Coach.** Buscado en tu GitHub solo lectura: `eneekoruiz/coach`
  existe, está **archivado** y su último cambio (2026-11-10) lo transformó en
  el panel de Helen purgando 81 archivos legados de Coach y desacoplando
  Supabase. Inventario de lo integrado en Helen: dieta y comidas, entreno y
  coach (el coach), hábitos y panel web viven ya en este repo. No se borra nada;
  si queda algo que rescatar de Coach, lo decides tú con el repo delante.
- **2 Aplicar pendientes.** Fallos y sugerencias pendientes se le dejan a
  Helen en su cola con tu sí, con las reglas dentro (rama apilada, prueba por
  fallo, sin fusionar ni subir sin tu sí). Helen no aplica código sola.
- **26 Prueba por fallo corregido.** Generador de la prueba de regresión para
  cada fallo (frase en seco y herramienta esperada, datos inventados), lista
  para revisar antes de guardarla en `web/tests/`; no la escribe en el repo
  ella sola.

## Bloqueos que quedan, exactos

1. Spotify Premium y tu aplicación/OAuth para reproducir dentro de Helen;
   mientras, ordenador o cola de Helen.
2. Tablet real enchufada y abierta para escucha continua y kiosco; móvil
   bloqueado no escucha.
3. Alarma garantizada: reloj del móvil.
4. Aparato por habitación para intercomunicador y traspaso de música.
5. Huella de voz solo en el aparato; sin base segura no hay biometría en el
   servidor.
6. Twilio configurado para llamadas; sin él, texto preparado y llamas tú.
7. Coach: archivado e integrado; rescatar o borrar algo es decisión tuya.
