# Matriz honesta de capacidades (2026-12-26)

Estados: **de verdad** (lo ejecuta y verifica), **próximamente de pago** (contemplado, no ofrecido: el conector es de pago y no merece la pena pagarlo cuando Muse ya lo hace), **delega en Muse** (lo hace Helen de Muse con sus conectores), **respaldo gratuito** (queda implementado aquí por si Muse no está disponible o va justa de cuota).

Enrutado (`web/src/lib/routing.ts`): Muse primero en lo conectado; respaldo local si Muse cae o va justa de cuota; lo local, siempre aquí con su requisito honesto.

| Función | Estado | Quién lo hace de verdad | Requisito/residual |
|---|---|---|---|
| WhatsApp mandar/leer | delega en Muse (propio: próximamente de pago) | Muse, conectado sin PC | Respaldo: enlace wa.me con texto escrito. Casero con PC/comando: retirado |
| Llamadas telefónicas | próximamente de pago | Nadie aún: Muse prepara guion y número | De verdad solo con Twilio configurado y pagado; respaldo botón tel: |
| Instagram / Spotify | delega en Muse (Spotify propio: próximamente, Premium) | Muse con sus cuentas | Respaldo música: teclas del PC encendido, radio/RSS |
| Reservas restaurante/hotel/vuelos | delega en Muse | Muse busca, compara y reserva con el sí de Eneko | Local solo prepara/compara; «confirmada» local no confirma fuera |
| Gmail leer/enviar/limpiar | respaldo gratuito / de verdad si conecta su OAuth | Muse (3 cuentas) o esta Helen con su Google conectado | Borradores exigen gmail.modify; sin conectar, tarjeta/mailto |
| Compra productos | delega en Muse | Muse con precios y compra con su sí | Comparar ofertas aportadas: de verdad local |
| Compra súper Mercadona | respaldo gratuito condicionado | Muse; local llena carro con PC encendido | Nunca paga sola; sin PC, lista + enlace |
| Casa luces/estufa Home Assistant | de verdad condicional | Esta Helen si hay instancia + token | Sin instancia: no disponible, dicho claro; estufa con aprobación |
| Casa vía Alexa | próximamente (falta Smart Home skill) | Nadie aún | Echo como entrada sí; control no. Vía gratuita: HA + integración Alexa |
| Alarmas | respaldo gratuito | Avisos/push/Telegram; la fiable, reloj del móvil | No es despertador garantizado |
| Escucha «Oye Helen» | respaldo gratuito local | Tablet/web abierta o Windows | Móvil bloqueado: no |
| Imagen/vídeo | delega en Muse | Muse genera/edita | Plano 2D/3D local de verdad; decir qué Helen genera y dónde va la foto |
| Viajes y seguimiento de vuelos | delega en Muse | Muse (Duffel/FlightAware) | Comparar/itinerario/maleta locales de verdad |
| Cancelar suscripciones, contratar, seguro, factura | delega en Muse | Muse con el sí de Eneko | Detectar/comparar con datos aportados: local |
| Espejo Apple Reminders | delega en Muse | Muse desde el iPhone | Local decide qué espejar |
| Recordatorios, dieta, entreno, equipo, datos | de verdad | Esta Helen: es su casa | Expuesto a Muse en API v2 `local/state` con scope |
| Búnker, heartbeat, portapapeles | de verdad | Esta Helen | Portapapeles 30 min, sin secretos; API v2 |
| Cola de delegación a Muse | de verdad | Transporte real: `local/state` lista pendientes y `local/queue/answer` cierra con resultado/pregunta | Antes solo quedaba apuntado dentro; ya no |

Sin botones bajo cada mensaje: el porqué se pregunta en conversación y el fallo se deduce de la corrección o se apunta cuando Eneko lo dice.

Con qué quedarse: Muse para lo externo y conectado; tu Helen para tu vida local, datos y equipo; lo de pago, próximamente visible con su motivo; lo gratuito, de respaldo listo.
