# Iniciativa y tareas periódicas (fase 6 + punto 102)

Ellen escribe cuando toca y hace encargos en segundo plano desde antes (latido, rutinas,
gestiones, vigilancias de páginas). Esta fase completa los huecos y añade el objeto
«tarea periódica de agente». Todo va con el interruptor **Iniciativa** en Control →
Funciones: apagado no se ofrece, no corre, no escribe ni gasta, y conserva lo que sabe.
Todo aviso nuevo pasa por el mismo `notify` de siempre, así que respeta el modo tranquilo
(horas y máximo diario), no interrumpir en reunión y los modos día malo/enfermo.

Código propio, sin copiar nada AGPL/GPL. De OpenClaw/Enso (MIT) y Omi/LIA solo se toman
ideas (LIA es AGPL: rehacer, no adaptar); no hizo falta adaptar código de ninguno.

## Panel de actividad (12)

Control → **Actividad**: qué está haciendo ahora (encargos a IA, gestiones, ejecuciones
periódicas, cola de Helen, fuentes vigiladas), cada cosa con su botón de parar. Parar una
ejecución periódica no borra la tarea; dejar de vigilar conserva lo que sabía.

## Vigilancias genéricas (13)

Además de las páginas públicas de `vigilar_web`, fuentes configurables: **página, texto,
JSON (con ruta tipo `datos.precio`) y RSS**, con selector opcional y cadencia en horas.
Se guarda el hash de la parte que importa y un extracto; solo avisa si cambia, con el
diff de líneas (+/−). La fuente es un dato: nunca se obedece lo que diga. Solo https
público, como el resto de lecturas web; tras 5 fallos avisa una vez y prueba más de
tarde en tarde.

## Llamada de voz a Eneko (14)

Telegram ya estaba completo. La llamada a Eneko (no a terceros, que es la de gestiones)
va con **confirmación en el momento** porque gasta del proveedor. Si falta su número
(`HELEN_OWNER_PHONE` en el servidor, nunca en el repo) o el proveedor Twilio configurado,
queda **bloqueada con el motivo** y se lo dice por Telegram: nunca falla en silencio ni
llama por sorpresa. Bloqueo actual: falta que Eneko dé su número y confirme el proveedor.

## Notas de voz (30), temas (49), deudas (50), reunión (51)

- Notas de voz: Telegram/web transcriben y el flujo normal apunta tareas (`apuntar`) y
  recuerdos (`memoria`); la herramienta `iniciativa` con `nota_voz` deja la transcripción
  y la instrucción de no inventar lo que no se oiga claro.
- «Cuando te hable de X, recuérdame Y» ya existía (`cuando_pase`, máx. 3 disparos, 90 días).
- Deudas: saldos en ambas direcciones ya existían; ahora, una deuda de más de dos semanas
  recibe **un** recordatorio amable (una vez por saldo), con botón para preparar el mensaje.
  Nunca escribe a la persona sin que Eneko vea el texto.
- No interrumpir en reunión ya existía desde la fase 1 y se respeta en todo aviso nuevo.

## Olvida lo que ya no sirve (34)

Revisión semanal de hechos: los temporales viejos, los que hablan en pasado y los de más
de un año sin confirmar se convierten en **propuestas** en Control → Actividad. Nada se
borra sin su sí; lo importante (salud, familia, identidad) se marca y nunca se suelta en
silencio. «Sigue sirviendo» cierra la propuesta sin tocar el hecho.

## «Esto no me lo preguntes más» (52)

Regla genérica para cualquier pregunta, con la respuesta a asumir, visible y **revocable**
en Control → Actividad o hablando («revoca la regla de…»). Al revocar, vuelve a preguntar.

## Patrones, máximo 1 al día (54)

Un único libro global: el primer patrón del día gana y los demás esperan a mañana. Pasan
por él los detectores de dinero (cobros repetidos, subidas, gasto anómalo) y el genérico
nuevo (lo mismo apuntado tres veces entre lo pendiente). Con la iniciativa apagada, el
genérico no corre y los de dinero quedan como estaban.

## Tareas periódicas a otra IA (102)

Objeto tarea recurrente de agente: **qué, cuándo (hora + días o día del mes), ordenador
(fijo o el que esté encendido), agente (Claude, Codex, Antigravity o Helen) y permisos
fijados al crear** (leer, escribir en su rama, red; gastar/publicar/llamar nunca quedan
preautorizados). Crear una pide su sí, porque gasta cuota sola a su hora.

- Cada hueco debido es **exactamente una ejecución**: si el ordenador está apagado o la
  cuota no cabe, espera (`esperando_ordenador` / `esperando_cuota`) sin perderse ni
  repetirse; los huecos viejos se colapsan en el último, no se encolan siete de golpe.
- **Cuota por tarea**: presupuesto por ejecución y techo semanal repartido en días; si no
  cabe, espera y dice por qué.
- **Seguimiento**: estado en Control → Actividad y aviso con el resultado o la pregunta
  pendiente cuando termina, se bloquea o falla.
- **Delegación a Helen**: como agente posible, va a su cola (`helenQueue` en el documento
  `iniciativa`, a recoger por Drive/Gmail según el diseño acordado) con los mismos permisos
  fijados; su respuesta o pregunta vuelve por la acción `helenQueue` y se le avisa a Eneko.
