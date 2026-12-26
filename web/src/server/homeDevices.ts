/**
 * Home devices behind one adapter boundary: Home Assistant today (his own
 * instance, token only in the environment), Alexa tomorrow (Smart Home skill
 * with account linking, not connected yet). The policy lives here, not in the
 * adapters: lights are low risk, a heater/stove is not.
 *
 * Heater rules, fixed in code: turning it on or setting a temperature needs
 * Eneko's approval, a bounded run time and a bounded temperature, and it
 * always leaves an auto-off timer. Turning anything off is always allowed.
 * A state that cannot be read back is `unknown`, never success.
 */
import { capError } from './capabilities.ts';
import { haService, haState, haStates, homeAssistantReady, type HaEntity } from './hogar.ts';
import type { Docs, ToolContext } from './tool.ts';

export type AdapterId = 'home_assistant' | 'alexa';
export type DeviceKind = 'light' | 'heater' | 'switch' | 'climate' | 'other';
export type HomeAction = 'turn_on' | 'turn_off' | 'set_temperature';

export interface HomeDevice {
  adapter: AdapterId;
  entityId: string;
  name: string;
  kind: DeviceKind;
  /** 'on' | 'off' | 'unknown' | whatever the adapter honestly reports. */
  state: string;
  temperature?: number;
}

export interface HomeApproval {
  id: string;
  adapter: AdapterId;
  entityId: string;
  action: HomeAction;
  temperature?: number;
  minutes: number;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  status: 'pending' | 'approved' | 'denied' | 'used' | 'expired';
  decidedAt?: string;
}

export interface HomeTimer {
  id: string;
  adapter: AdapterId;
  entityId: string;
  offAt: string;
  createdAt: string;
  status: 'pending' | 'done' | 'unknown' | 'failed';
  error?: string;
}

export interface HomeDevicesDoc {
  approvals: HomeApproval[];
  timers: HomeTimer[];
  audit: Array<{ at: string; actor: string; action: string; entityId?: string; ok: boolean; detail?: string }>;
}
export const NO_HOME_DEVICES: HomeDevicesDoc = { approvals: [], timers: [], audit: [] };

export const HEATER_MAX_MINUTES = 120;
export const HEATER_DEFAULT_MINUTES = 45;
export const HEATER_MAX_TEMPERATURE = 26;
export const HEATER_MIN_TEMPERATURE = 5;

const HEATER_WORDS = /estufa|calefac|heater|radiador|brasero|chimenea|pellet/;

export function kindOf(entityId: string, name = ''): DeviceKind {
  const domain = entityId.split('.')[0] ?? '';
  const words = `${entityId} ${name}`.toLowerCase();
  if (HEATER_WORDS.test(words)) return 'heater';
  if (domain === 'light') return 'light';
  if (domain === 'climate') return 'climate';
  if (domain === 'switch') return 'switch';
  return 'other';
}

export interface PolicyDecision {
  risk: 'execute' | 'approval';
  minutes: number;
  temperature?: number;
  why: string;
}

/** The fixed rules. A heater that is on without a timer is the failure this exists to prevent. */
export function policyFor(kind: DeviceKind, action: HomeAction, input: { minutes?: number; temperature?: number }): PolicyDecision {
  if (action === 'turn_off') return { risk: 'execute', minutes: 0, why: 'Apagar siempre se puede, sin aprobación.' };
  if (kind === 'light' && action === 'turn_on') return { risk: 'execute', minutes: 0, why: 'Una luz es bajo riesgo y reversible.' };
  if (kind === 'heater' || kind === 'climate') {
    const minutes = input.minutes ?? HEATER_DEFAULT_MINUTES;
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > HEATER_MAX_MINUTES)
      throw capError(400, 'limit_exceeded', `La estufa/calefacción se enciende como mucho ${HEATER_MAX_MINUTES} minutos seguidos, con apagado automático.`, { maxMinutes: HEATER_MAX_MINUTES });
    if (input.temperature !== undefined && (input.temperature < HEATER_MIN_TEMPERATURE || input.temperature > HEATER_MAX_TEMPERATURE))
      throw capError(400, 'limit_exceeded', `Temperatura fuera de límites (${HEATER_MIN_TEMPERATURE}–${HEATER_MAX_TEMPERATURE} °C).`, {
        minTemperature: HEATER_MIN_TEMPERATURE,
        maxTemperature: HEATER_MAX_TEMPERATURE,
      });
    return {
      risk: 'approval',
      minutes: Math.round(minutes),
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      why: 'Estufa/calefacción: necesita el sí de Eneko, tiempo acotado y apagado automático.',
    };
  }
  if (action === 'set_temperature') throw capError(400, 'validation_failed', 'Solo un termostato/estufa acepta temperatura.');
  return { risk: 'approval', minutes: 0, why: 'Un enchufe u otro aparato puede alimentar cualquier cosa: lo aprueba Eneko.' };
}

const view = (entity: HaEntity): HomeDevice => {
  const name = String(entity.attributes?.friendly_name ?? entity.entity_id);
  const temperature = Number(entity.attributes?.current_temperature ?? entity.attributes?.temperature);
  return {
    adapter: 'home_assistant',
    entityId: entity.entity_id,
    name,
    kind: kindOf(entity.entity_id, name),
    state: entity.state || 'unknown',
    ...(Number.isFinite(temperature) ? { temperature } : {}),
  };
};

export interface HomeAdapter {
  id: AdapterId;
  available(ctx: ToolContext): { ready: boolean; reason?: string };
  list(ctx: ToolContext): Promise<HomeDevice[]>;
  state(ctx: ToolContext, entityId: string): Promise<HomeDevice>;
  apply(ctx: ToolContext, entityId: string, action: HomeAction, temperature?: number): Promise<HomeDevice>;
}

const alexaUnavailable = (): never => {
  throw capError(
    501,
    'adapter_unavailable',
    'Alexa todavía no controla dispositivos desde aquí: la skill actual es de entrada (hablar con Helen desde el Echo). Falta una Smart Home skill con account linking, o Home Assistant con la integración de Alexa. No se ha tocado nada.',
    { adapter: 'alexa' },
  );
};

export const homeAdapters: Record<AdapterId, HomeAdapter> = {
  home_assistant: {
    id: 'home_assistant',
    available: (ctx) => {
      const ready = homeAssistantReady(ctx);
      return ready.ready ? { ready: true } : { ready: false, reason: ready.missing };
    },
    list: async (ctx) => (await haStates(ctx)).filter((entity) => /^(light|switch|climate)\./.test(entity.entity_id)).map(view),
    state: async (ctx, entityId) => view(await haState(ctx, entityId)),
    apply: async (ctx, entityId, action, temperature) => {
      const domain = entityId.split('.')[0]!;
      if (action === 'set_temperature') {
        // haService only carries entity_id; temperature needs the climate service with data.
        // Until hogar.ts grows that, say so instead of pretending the temperature was set.
        throw capError(501, 'adapter_unavailable', 'Fijar temperatura por Home Assistant aún no está conectado en este adaptador; encender/apagar sí, con aprobación y temporizador.', { adapter: 'home_assistant' });
      }
      await haService(ctx, domain, action, entityId);
      // Read back: a service call that "worked" while the device stayed off is unknown, not success.
      return view(await haState(ctx, entityId));
    },
  },
  alexa: {
    id: 'alexa',
    available: () => ({ ready: false, reason: 'Sin Smart Home skill con account linking; la skill actual solo recibe voz.' }),
    list: async () => alexaUnavailable(),
    state: async () => alexaUnavailable(),
    apply: async () => alexaUnavailable(),
  },
};

export const adapterOf = (id: string): HomeAdapter => {
  const adapter = homeAdapters[id as AdapterId];
  if (!adapter) throw capError(400, 'validation_failed', `Adaptador desconocido: ${id}. Hay home_assistant y alexa.`);
  return adapter;
};

/** Did the device end where the action wanted? Unknown state is never a yes. */
export function verified(device: HomeDevice, action: HomeAction): 'verified' | 'unknown' | 'mismatch' {
  const state = device.state.toLowerCase();
  if (!state || state === 'unknown' || state === 'unavailable') return 'unknown';
  if (action === 'turn_off') return state === 'off' ? 'verified' : 'mismatch';
  if (action === 'turn_on') return state !== 'off' ? 'verified' : 'mismatch';
  return 'unknown';
}

export async function auditHome(docs: Docs, actor: string, action: string, ok: boolean, now: Date, entityId?: string, detail?: string): Promise<void> {
  await docs
    .update('homedevices', NO_HOME_DEVICES, (current) => ({
      ...current,
      audit: [...(current.audit ?? []), { at: now.toISOString(), actor: actor.slice(0, 80), action, ...(entityId ? { entityId } : {}), ok, ...(detail ? { detail: detail.slice(0, 200) } : {}) }].slice(-200),
    }))
    .catch(() => undefined);
}
