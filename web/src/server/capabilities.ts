/**
 * The capability registry for /api/agent/v2: what an outside agent (Helen/Muse)
 * may ask this Helen to do, at what risk, and with which scope.
 *
 * The GUI stays as the control panel; this is the contract between the two
 * Helens. Every capability names its risk up front so a caller can tell a read
 * from something that needs Eneko's yes, and so the supervisor can audit the
 * same names the API advertises. Scopes ride on the scoped agent key from
 * PR #126; a legacy device key without scopes gets a typed refusal here,
 * never silent full access.
 */
import { ApiError } from './http.ts';

/** read: nothing changes. propose: leaves a proposal. execute: low risk, reversible. approval: Eneko says yes first. */
export type RiskLevel = 'read' | 'propose' | 'execute' | 'approval';

export type CapabilityScope =
  | 'capabilities:read'
  | 'reminders:read'
  | 'reminders:write'
  | 'jobs:read'
  | 'jobs:write'
  | 'home:read'
  | 'home:control'
  | 'failures:read'
  | 'failures:write'
  | 'local:read'
  | 'local:write'
  | 'finance:request'
  | 'gallery:review'
  | 'keys:renew'
  | 'sessions:monitor'
  | 'sessions:respond'
  | 'tools:write'
  | 'devices:control';

export interface Capability {
  id: string;
  title: string;
  risk: RiskLevel;
  scope: CapabilityScope;
  method: string;
  path: string;
  /** False when the boundary exists but the outside account/device is not connected yet. */
  available: boolean;
  unavailableReason?: string;
}

export const CAPABILITIES: readonly Capability[] = [
  { id: 'agent.key.renew', title: 'Autorrenovar la propia clave de agente: mismos scopes o menos, sin ampliar presupuesto ni caducidad; la anterior se revoca al confirmar la nueva', risk: 'execute', scope: 'keys:renew', method: 'POST', path: '/api/agent/v2/keys/renew', available: true },
  { id: 'capabilities.list', title: 'Ver capacidades y niveles de riesgo', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/capabilities', available: true },
  { id: 'alexa.custom.status', title: 'Estado de la skill Custom de Alexa (Echo de entrada, invocación «asistente helen»): configurada en servidor o qué falta, con el paso exacto de activación. No es Smart Home con account linking y no controla dispositivos de Amazon', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/health', available: true },
  { id: 'contras.connection.status', title: 'Estado de conexión con Contras (conectado, código esperando, código caducado o sin conectar) con el paso exacto que sigue, sin enseñar código ni clave', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/health', available: true },
  { id: 'health.read', title: 'Salud de la API, adaptadores y cola', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/health', available: true },
  { id: 'reminders.list', title: 'Leer recordatorios con listas, secciones, ciclos y etiquetas', risk: 'read', scope: 'reminders:read', method: 'GET', path: '/api/agent/v2/reminders', available: true },
  { id: 'reminders.create', title: 'Crear un recordatorio (con etiqueta #lo_hace_helen si es para la IA)', risk: 'execute', scope: 'reminders:write', method: 'POST', path: '/api/agent/v2/reminders', available: true },
  { id: 'reminders.update', title: 'Cambiar un recordatorio sin perder campos de la app', risk: 'execute', scope: 'reminders:write', method: 'PATCH', path: '/api/agent/v2/reminders/{id}', available: true },
  { id: 'reminders.complete', title: 'Completar o reabrir un recordatorio', risk: 'execute', scope: 'reminders:write', method: 'POST', path: '/api/agent/v2/reminders/{id}/complete', available: true },
  { id: 'reminders.delete', title: 'Borrar un recordatorio: solo se propone, lo aprueba Eneko', risk: 'approval', scope: 'reminders:write', method: 'DELETE', path: '/api/agent/v2/reminders/{id}', available: true },
  { id: 'jobs.list', title: 'Cola de trabajos #lo_hace_helen que vencen', risk: 'read', scope: 'jobs:read', method: 'GET', path: '/api/agent/v2/jobs', available: true },
  { id: 'jobs.claim', title: 'Reclamar un trabajo con lease e idempotencia', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/jobs/{id}/claim', available: true },
  { id: 'jobs.complete', title: 'Cerrar un trabajo escribiendo el resultado en el recordatorio', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/jobs/{id}/complete', available: true },
  { id: 'jobs.fail', title: 'Marcar un trabajo fallido sin fingir éxito', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/jobs/{id}/fail', available: true },
  { id: 'failures.list', title: 'Consultar el registro de fallos propios', risk: 'read', scope: 'failures:read', method: 'GET', path: '/api/agent/v2/failures', available: true },
  { id: 'failures.create', title: 'Registrar un fallo propio sin botón, deduplicado', risk: 'execute', scope: 'failures:write', method: 'POST', path: '/api/agent/v2/failures', available: true },
  { id: 'home.devices', title: 'Aparatos de casa y cómo está cada uno (Home Assistant y Meross)', risk: 'read', scope: 'home:read', method: 'GET', path: '/api/agent/v2/home/devices', available: true },
  { id: 'home.action.light', title: 'Luces, persianas, ventiladores y parecidos: encender, abrir, nivel y color, leyendo después cómo quedan', risk: 'execute', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/actions', available: true },
  { id: 'home.action.heater', title: 'Estufa/calefacción: directo, límites y apagado automático', risk: 'execute', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/actions', available: true },
  { id: 'home.action.guarded', title: 'Encender un enchufe o una escena, abrir una puerta, el garaje o un cierre', risk: 'approval', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/actions', available: true },
  { id: 'home.timers.run', title: 'Ejecutar apagados automáticos vencidos de estufa/calefacción', risk: 'execute', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/timers/run', available: true },
  { id: 'finance.request.create', title: 'Pedir tarjetas o avisar de un pago (clave individual de una persona; queda como propuesta para Eneko)', risk: 'propose', scope: 'finance:request', method: 'POST', path: '/api/agent/v2/finance/requests', available: true },
  { id: 'finance.request.list', title: 'Ver los pedidos propios (Eneko ve todos; cada persona solo los suyos)', risk: 'read', scope: 'finance:request', method: 'GET', path: '/api/agent/v2/finance/requests', available: true },
  { id: 'gallery.review.create', title: 'Encargar la pasada mensual de Smart Gallery al agente local (idempotente por mes; Drive desactivado por defecto)', risk: 'propose', scope: 'gallery:review', method: 'POST', path: '/api/agent/v2/gallery/reviews', available: true },
  { id: 'gallery.review.list', title: 'Listar encargos de Smart Gallery y su estado', risk: 'read', scope: 'gallery:review', method: 'GET', path: '/api/agent/v2/gallery/reviews', available: true },
  { id: 'gallery.review.get', title: 'Ver un encargo y su informe (conteos, correcciones, dudosas y propuestas; nunca fotos ni rutas completas)', risk: 'read', scope: 'gallery:review', method: 'GET', path: '/api/agent/v2/gallery/reviews/{id}', available: true },
  { id: 'gallery.review.claim', title: 'El agente local reclama el encargo con lease para cribar las fotos nuevas', risk: 'execute', scope: 'gallery:review', method: 'POST', path: '/api/agent/v2/gallery/reviews/{id}/claim', available: true },
  { id: 'gallery.review.report', title: 'El agente local devuelve el informe JSON; las limpiezas solo se proponen, ningún endpoint borra', risk: 'execute', scope: 'gallery:review', method: 'POST', path: '/api/agent/v2/gallery/reviews/{id}/report', available: true },
  { id: 'gallery.review.fail', title: 'Marcar el encargo en error sin fingir éxito (se puede reclamar de nuevo)', risk: 'execute', scope: 'gallery:review', method: 'POST', path: '/api/agent/v2/gallery/reviews/{id}/fail', available: true },
  { id: 'gallery.review.reconcile', title: 'La Helen local confirma la reconciliación en el PC de un cribado hecho por Drive', risk: 'execute', scope: 'gallery:review', method: 'POST', path: '/api/agent/v2/gallery/reviews/{id}/reconcile', available: true },
  {
    id: 'home.alexa.control',
    title: 'Controlar luces/estufa vía Alexa',
    risk: 'approval',
    scope: 'home:control',
    method: 'POST',
    path: '/api/agent/v2/home/actions',
    available: false,
    unavailableReason:
      'La skill de Alexa actual es de entrada (hablar con Helen desde el Echo), no una Smart Home skill con account linking: no puede encender dispositivos de la cuenta de Amazon. Hasta conectar eso, o Home Assistant con la integración de Alexa, este adaptador responde adapter_unavailable y no finge control.',
  },
  { id: 'sessions.list', title: 'Sus conversaciones con las IA en cada aparato: estado, última actividad y la pregunta exacta. Un aparato sin el programa consta como no observable', risk: 'read', scope: 'sessions:monitor', method: 'GET', path: '/api/agent/v2/sessions', available: true },
  { id: 'sessions.respond', title: 'Proponer una respuesta, que siga o un permiso para una de sus IA: sale solo si Eneko dice que sí, y queda registrado', risk: 'approval', scope: 'sessions:respond', method: 'POST', path: '/api/agent/v2/sessions/{id}/respond', available: true },
  { id: 'sessions.start', title: 'Proponer una conversación nueva con una de sus IA en uno de sus ordenadores: empieza solo si Eneko dice que sí', risk: 'approval', scope: 'sessions:respond', method: 'POST', path: '/api/agent/v2/sessions', available: true },
  { id: 'local.apple', title: 'Espejo con los Recordatorios de Apple: contar lo que hay en el iPhone y recibir qué crear, cambiar, completar o borrar allí', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/local/apple', available: true },
  { id: 'rules.list', title: 'Avisos según dónde está (lavadora, levantarse, horario del gimnasio): quién los da, cómo van y qué ha cambiado cada asistente', risk: 'read', scope: 'local:read', method: 'GET', path: '/api/agent/v2/rules', available: true },
  { id: 'rules.change', title: 'Decir que un aviso cambia, para que las dos hagan lo mismo', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/rules', available: true },
  { id: 'rules.answer', title: 'Confirmar que un cambio de Helen ya se hace también en Muse, o que no le toca', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/rules/{id}', available: true },
  { id: 'signals.send', title: 'Contar que llega, que sale o que se mueve', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/signals', available: true },
  { id: 'approvals.list', title: 'Lo que este agente ha pedido a Eneko y cómo ha acabado cada cosa', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/approvals', available: true },
  { id: 'approvals.get', title: 'Cómo va una petición: pending, running, done, failed, denied o expired', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/approvals/{id}', available: true },
  { id: 'approvals.withdraw', title: 'Retirar una petición propia que aún espera', risk: 'execute', scope: 'capabilities:read', method: 'DELETE', path: '/api/agent/v2/approvals/{id}', available: true },
  { id: 'orders.list', title: 'Todo lo que este agente ha pedido y cómo va cada cosa: running, queued, needs_approval, done, failed, denied, expired, cancelled o undone', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/orders', available: true },
  { id: 'orders.get', title: 'Cómo va una petición. wait: segundos que espera a que acabe, 25 como mucho. check=1: va a mirar ahora el aparato o sus tareas y dice si sigue así', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/orders/{id}', available: true },
  { id: 'orders.cancel', title: 'Retirar una petición propia que espera, o deshacer una hecha si se puede y la clave tiene el permiso con que se hizo', risk: 'execute', scope: 'capabilities:read', method: 'DELETE', path: '/api/agent/v2/orders/{id}', available: true },
  { id: 'events.list', title: 'Lo nuevo desde la última vez que preguntó, cada cosa una vez: peticiones que han acabado, sus IA, encargos y cambios de avisos. for: desde dónde pregunta. wait: segundos que espera. repeat=1: otra vez lo último', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/events', available: true },
  { id: 'local.state', title: 'Estado local: equipo, dieta, búnker, heartbeat y espejo Apple', risk: 'read', scope: 'local:read', method: 'GET', path: '/api/agent/v2/local/state', available: true },
  { id: 'local.clipboard', title: 'Portapapeles compartido PC-móvil (caducidad 30 min, sin secretos)', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/local/clipboard', available: true },
  { id: 'local.queue.answer', title: 'Coger un encargo de la lista de Muse, o cerrarlo con su resultado o una pregunta', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/queue/answer', available: true },
  { id: 'local.clipboard.pull', title: 'Recoger el portapapeles compartido', risk: 'read', scope: 'local:read', method: 'GET', path: '/api/agent/v2/local/clipboard', available: true },
] as const;

export const capability = (id: string): Capability | undefined => CAPABILITIES.find((one) => one.id === id);

/** Stable machine-readable codes for v2, carried in `errorCode` next to the house `code`. */
export type CapabilityErrorCode =
  | 'scope_required'
  | 'approval_required'
  | 'adapter_unavailable'
  | 'device_unknown'
  | 'device_state_unknown'
  | 'job_not_found'
  | 'job_conflict'
  | 'reminder_not_found'
  | 'validation_failed'
  | 'limit_exceeded'
  | 'request_not_found'
  | 'review_not_found'
  | 'review_conflict'
  | 'renewal_not_allowed'
  | 'feature_off'
  | 'secret_refused'
  | 'approval_not_found'
  | 'order_not_found'
  | 'order_closed'
  | 'session_not_found'
  | 'session_changed';

export const capError = (status: number, errorCode: CapabilityErrorCode, message: string, extra: Record<string, unknown> = {}): ApiError =>
  new ApiError(status, status === 401 ? 'signed_out' : 'internal', message, { retry: status >= 500, extra: { errorCode, ...extra } });
