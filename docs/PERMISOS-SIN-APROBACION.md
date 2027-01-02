# Sin needs_approval cuando Eneko ya lo ordenó

Regla de Eneko (2027-01-01 23:37 y 23:47): desde Muse y desde tu Helen nunca
`needs_approval` ni permisos constantes. Si él ya dio permiso autónomo o lo
ordenó/confirmó por chat, se hace directo; el trabajo no se queda a medias por
un botón sorpresa. «Por decidir» queda solo para lo que nazca dentro de tu
Helen sin orden suya por chat.

## Criterio aplicado

- Agente externo (MCP/API) con `tools:write` (`ordenador`: `devices:control`):
  todas las herramientas de escritura directas, también Drive, aparatos,
  enviar y finanzas. Sin ese permiso, protegido como antes.
- Chat propio de tu Helen en un turno que viene de sus palabras (`ctx.said`):
  directo, sin `asks` de herramienta ni supervisor-«preguntar».
- Trabajo autónomo sin orden suya (heartbeat, cron, sin `said`): criterio
  anterior, puede preguntar y va a «Por decidir».

## Frenos que se conservan

Solo los que él puso expresamente o que su confirmación por chat no puede
verificar: niveles de permiso «nunca»/«consultando» y pausa amable en el chat
propio, supervisor-«denegar», secretos (contraseñas/claves nunca por chat), y
las herramientas solo suyas (contrasena, permisos, por_aprobar, supervisor,
familia, cerrar/parar/reanudar todo, ajustes, deshacer, importar_memoria,
preferencias_ia, pasar_a_muse, fallo). Ver issue #206.
