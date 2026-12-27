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
import type { CapabilityStatus } from '../lib/routing.ts';
export type { CapabilityStatus };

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
  | 'keys:renew';

export interface Capability {
  id: string;
  title: string;
  risk: RiskLevel;
  scope: CapabilityScope;
  method: string;
  path: string;
  /** False when the boundary exists but the outside account/device is not connected yet. */
  available: boolean;
  /** Honest state for the matrix: real, paid-soon, delegated to Muse, or free fallback. Defaults to de_verdad. */
  status?: CapabilityStatus;
  unavailableReason?: string;
}

export const CAPABILITIES: readonly Capability[] = [
  { id: 'agent.key.renew', title: 'Autorrenovar la propia clave de agente: mismos scopes o menos, sin ampliar presupuesto ni caducidad; la anterior se revoca al confirmar la nueva', risk: 'execute', scope: 'keys:renew', method: 'POST', path: '/api/agent/v2/keys/renew', available: true },
  { id: 'capabilities.list', title: 'Ver capacidades y niveles de riesgo', risk: 'read', scope: 'capabilities:read', method: 'GET', path: '/api/agent/v2/capabilities', available: true },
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
  { id: 'home.devices', title: 'Dispositivos de casa por adaptador (Home Assistant / Alexa)', risk: 'read', scope: 'home:read', method: 'GET', path: '/api/agent/v2/home/devices', available: true },
  { id: 'home.action.light', title: 'Encender/apagar luces con verificación de estado', risk: 'execute', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/actions', available: true },
  { id: 'home.action.heater', title: 'Estufa/calefacción: aprobación, límites y apagado automático', risk: 'approval', scope: 'home:control', method: 'POST', path: '/api/agent/v2/home/actions', available: true },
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
  { id: 'finance.request.decide', title: 'Aprobar o denegar un pedido: solo Eneko; al aprobar entra en la cola #lo_hace_helen', risk: 'approval', scope: 'finance:request', method: 'POST', path: '/api/agent/v2/finance/requests/{id}/decide', available: true },
  {
    id: 'home.alexa.control',
    title: 'Controlar luces/estufa vía Alexa',
    risk: 'approval',
    scope: 'home:control',
    method: 'POST',
    path: '/api/agent/v2/home/actions',
    available: false,
    status: 'proximamente_pago',
    unavailableReason:
      'La skill de Alexa actual es de entrada (hablar con Helen desde el Echo), no una Smart Home skill con account linking: no puede encender dispositivos de la cuenta de Amazon. Hasta conectar eso, o Home Assistant con la integración de Alexa, este adaptador responde adapter_unavailable y no finge control.',
  },
  { id: 'local.state', title: 'Estado local: equipo, dieta, búnker, heartbeat y espejo Apple', risk: 'read', scope: 'local:read', method: 'GET', path: '/api/agent/v2/local/state', available: true },
  { id: 'local.clipboard', title: 'Portapapeles compartido PC-móvil (caducidad 30 min, sin secretos)', risk: 'execute', scope: 'local:write', method: 'POST', path: '/api/agent/v2/local/clipboard', available: true },
  { id: 'local.queue.answer', title: 'Cerrar encargos delegados a Helen de Muse con resultado o pregunta', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/queue/answer', available: true },
  { id: 'local.clipboard.pull', title: 'Recoger el portapapeles compartido', risk: 'read', scope: 'local:read', method: 'GET', path: '/api/agent/v2/local/clipboard', available: true },
  { id: 'local.delegate', title: 'Delegar un encargo a Helen de Muse por su cola real', risk: 'execute', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: true },
  { id: 'local.browser.read', title: 'Leer una web pública en la nube (fetch con guardia SSRF, sin JavaScript)', risk: 'read', scope: 'local:read', method: 'POST', path: '/api/agent/v2/local/browser', available: true, status: 'respaldo_gratuito' },
  {
    id: 'local.browser.click',
    title: 'Navegador con clics (goto/click/texto) en el runner, sin credenciales de Eneko',
    risk: 'execute',
    scope: 'local:write',
    method: 'POST',
    path: '/api/agent/v2/local/browser',
    available: false,
    status: 'proximamente_pago',
    unavailableReason:
      'Próximamente de pago: un navegador real exige el runner (VPS pequeño con Chromium, orientativo 4-8 €/mes) o el PC encendido. Sin HELEN_RUNNER_URL y HELEN_RUNNER_TOKEN en Vercel responde próximamente; leer webs sí funciona gratis con local.browser.read.',
  },
  {
    id: 'local.terminal',
    title: 'Terminal sandbox acotada en el runner (lista permitida, sin shell, timeout 10 s)',
    risk: 'execute',
    scope: 'local:write',
    method: 'POST',
    path: '/api/agent/v2/local/terminal',
    available: false,
    status: 'proximamente_pago',
    unavailableReason:
      'Próximamente de pago: ejecutar comandos exige el runner (VPS pequeño, orientativo 4-8 €/mes) o el PC encendido; en Vercel serverless no se ejecuta nada. Sin HELEN_RUNNER_URL y HELEN_RUNNER_TOKEN responde próximamente con el motivo.',
  },
  { id: 'whatsapp.send', title: 'Mandar WhatsApp: lo hace Helen de Muse, conectado de verdad', risk: 'approval', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: false, status: 'delega_claude', unavailableReason: 'Sin WhatsApp propio: la vía oficial es de pago y la casera exigía PC encendido. Se delega en Muse por la cola.' },
  { id: 'instagram.spotify', title: 'Instagram y Spotify: los lleva Helen de Muse con sus cuentas', risk: 'approval', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: false, status: 'delega_claude', unavailableReason: 'Sin conector propio; Muse tiene las cuentas conectadas.' },
  { id: 'calls.own', title: 'Llamadas telefónicas propias (próximamente)', risk: 'approval', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: false, status: 'proximamente_pago', unavailableReason: 'Próximamente: el proveedor es de pago y no merece la pena pagarlo cuando Muse puede gestionarlas.' },
  { id: 'gmail.send', title: 'Correo Google con el sí de Eneko (respaldo gratuito)', risk: 'approval', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: true, status: 'respaldo_gratuito' },
  { id: 'reservations.prepare', title: 'Preparar reservas y dejar enlace/borrador (respaldo gratuito)', risk: 'propose', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: true, status: 'respaldo_gratuito' },
  { id: 'shopping.cart', title: 'Lista y carro Mercadona con confirmación, pago bloqueado (respaldo gratuito)', risk: 'approval', scope: 'jobs:write', method: 'POST', path: '/api/agent/v2/local/delegate', available: true, status: 'respaldo_gratuito' },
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
  | 'renewal_not_allowed';

export const capError = (status: number, errorCode: CapabilityErrorCode, message: string, extra: Record<string, unknown> = {}): ApiError =>
  new ApiError(status, status === 401 ? 'signed_out' : 'internal', message, { retry: status >= 500, extra: { errorCode, ...extra } });
