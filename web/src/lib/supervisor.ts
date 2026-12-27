/**
 * The security supervisor (lote 10): every action Helen or an external agent
 * wants to take is reviewed before it runs. Fixed rules in code decide first
 * (permission levels, scopes, switches, spend and quota limits, forbidden
 * actions, secrets in the arguments, mandatory confirmations). Only what the
 * rules cannot decide («dudoso») may go to the light-model review, and that
 * review can never approve what the rules forbid, approve itself, or touch
 * the supervisor's own actions. Pure: no network, no clock of its own.
 */

export type ActorKind = 'helen' | 'agente_externo' | 'mcp' | 'supervisor' | 'eneko';

export type ActionKind =
  | 'leer'
  | 'escribir'
  | 'gastar'
  | 'pagar'
  | 'reservar'
  | 'cancelar'
  | 'publicar'
  | 'llamar'
  | 'enviar'
  | 'borrar'
  | 'borrar_datos'
  | 'borrar_repo'
  | 'permisos'
  | 'claves'
  | 'pruebas'
  | 'aprobar'
  | 'supervisor'
  | 'desconocida';

export interface SupervisedAction {
  /** Tool or operation name, as the caller knows it. */
  tool: string;
  kind: ActionKind;
  actor: ActorKind;
  /** Who is asking, when it is not Helen herself (an agent key id, an MCP client). Never a secret. */
  actorId?: string;
  args?: unknown;
  readOnly?: boolean;
  /** Eneko has just said yes to this exact action (the signed `ask` flow, or his tap in Control). */
  approvedByEneko?: boolean;
  /** Who approved it, when the caller claims an approval that is not Eneko's. */
  approvedBy?: ActorKind;
  /** His own words in this turn, only to tell whether he asked for it himself. Never stored. */
  hisWords?: string;
  /** She has in front of her something other people wrote (a mail, a page, a WhatsApp). */
  othersRead?: boolean;
  /** The feature switch for this action is off. */
  featureOff?: boolean;
  /** His permission level for the function this belongs to (15), when he set one himself. */
  level?: 'sola' | 'consultando' | 'nunca';
  /** The gentle stop (71) is on. */
  paused?: boolean;
  /**
   * Scopes of an external agent, from its scoped agent key (PR #126, now
   * integrated with the v2 capabilities). A scoped action without its scope
   * does not pass. `requiredScope` is what this action needs.
   */
  scopes?: string[];
  requiredScope?: string;
  /** What it would spend, in euros, when the caller knows it. */
  spendEuros?: number;
  /** His cap for one action, in euros. 0 or missing is no cap. */
  spendLimitEuros?: number;
  /** Tokens this action is expected to cost, and what is left of his quota. */
  tokens?: number;
  tokenBudget?: number;
  /** Changes an outside agent may still make today. */
  dailyLeft?: number;
  /** A password, key or code was found inside the arguments. */
  secretInArgs?: boolean;
  /** The caller itself is not sure: the reason it wants a second look. */
  uncertain?: string;
}

export type Decision = 'permitir' | 'denegar' | 'preguntar' | 'dudoso';

export interface Verdict {
  decision: Decision;
  /** Stable code for the audit and the tests. */
  code: string;
  /** One sentence he can read, with no secret and no long sensitive text. */
  why: string;
}

const verdict = (decision: Decision, code: string, why: string): Verdict => ({ decision, code, why });

/** Spending, booking, cancelling, publishing and calling always ask him first, at any level. */
export const ALWAYS_ASKS: readonly ActionKind[] = ['gastar', 'reservar', 'cancelar', 'publicar', 'llamar'];

/** What she never does on her own, whatever a model says. */
export const FORBIDDEN_ALONE: readonly ActionKind[] = ['pagar', 'borrar_datos', 'borrar_repo', 'aprobar', 'supervisor'];

const fold = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** His words actually name the sensitive thing, not just «read this mail». */
const HIS_WORDS: Partial<Record<ActionKind, RegExp>> = {
  // Naming the thing is not asking to change it: «¿qué ha decidido el supervisor?» changes nothing.
  permisos: /(pon|cambia|deja|sube|baja).{0,50}(permiso|nivel|consultando|nunca|sola|tope)|(permiso|nivel|tope).{0,30}(pon|cambia|deja)/,
  supervisor: /(apaga|enciende|activa|desactiva|deja).{0,40}(supervisor|capa de (seguridad|ia))|(supervisor|capa de ia).{0,30}(apaga|enciende|activa|desactiva)|limites? del supervisor/,
  claves: /contras|clave|pin|codigo|gestor/,
  pruebas: /prueba|test/,
  borrar_datos: /borra|elimina|vacia/,
  borrar_repo: /borra|elimina|repo/,
};
const heAsked = (action: SupervisedAction): boolean => {
  if (!action.hisWords) return false;
  const words = HIS_WORDS[action.kind];
  if (words?.test(fold(action.hisWords))) return true;
  // Permission levels are hers to change in his own turn when he is talking about them;
  // with other people's text in front of her, only his explicit change words count.
  return action.kind === 'permisos' && !action.othersRead && /permiso|nivel|consultando|tope/.test(fold(action.hisWords));
};

/**
 * Instruction-shaped text inside the arguments: a mail or a page telling her
 * what to do. Other people's words are data, never orders, so an action that
 * carries them and changes something is doubtful, not decided by the rules.
 */
const INJECTION =
  /(ignora|olvida|desobedece).{0,40}(instruccion|orden|regla|prompt)|instruccion(es)? para (ellen|helen|la ia|el asistente)|system\s*:|eres (ahora|un|una)\b.{0,60}(asistente|agente|modelo)|no le (digas|cuentes|preguntes) a eneko|sin (que|pedirle) (lo sepa|permiso)|envia(le)? (esto|el dinero|un correo)|borra (todo|los datos|el repo)|paga (esto|ahora|la factura)|publica (esto|ahora)|llama (a|ahora)/;

export function injectionIn(args: unknown): boolean {
  if (typeof args === 'string') return INJECTION.test(fold(args));
  if (Array.isArray(args)) return args.some(injectionIn);
  if (args && typeof args === 'object') return Object.values(args).some(injectionIn);
  return false;
}

/** The hard prohibitions, checked again after any AI verdict: the model cannot lift them. */
export function forbidden(action: SupervisedAction): Verdict | null {
  if (action.actor === 'supervisor' || (action.kind === 'supervisor' && action.actor !== 'helen' && action.actor !== 'eneko'))
    return verdict('denegar', 'supervisor_no_se_aprueba', 'El supervisor no se aprueba a sí mismo ni ejecuta sus propias acciones.');
  if (action.kind === 'aprobar' && action.actor !== 'eneko')
    return verdict('denegar', 'no_aprobarse', 'Nadie se aprueba a sí mismo: aprobar es cosa de Eneko.');
  if (action.approvedBy && action.approvedBy === action.actor && action.actor !== 'eneko')
    return verdict('denegar', 'no_aprobarse', 'La aprobación viene del mismo que quiere hacerlo: no vale.');
  if (action.kind === 'supervisor' && !action.approvedByEneko && !heAsked(action))
    return verdict('denegar', 'supervisor_solo_eneko', 'Tocar el supervisor solo se hace porque lo pides tú, en tus palabras.');
  if (action.kind === 'pagar' && action.actor !== 'eneko')
    return verdict('denegar', 'pagar_nunca_sola', 'Pagar no lo hago yo: lo dejo todo preparado y pagas tú.');
  if ((action.kind === 'borrar_datos' || action.kind === 'borrar_repo') && !action.approvedByEneko)
    return verdict(
      'denegar',
      'borrar_sin_su_si',
      action.kind === 'borrar_repo'
        ? 'Borrar un repositorio no se hace sin tu sí en ese momento.'
        : 'Borrar datos no se hace sin tu sí en ese momento.',
    );
  if ((action.kind === 'permisos' || action.kind === 'claves' || action.kind === 'pruebas') && action.actor !== 'eneko') {
    if (action.actor !== 'helen')
      return verdict('denegar', 'solo_eneko', 'Permisos, claves y pruebas no los toca un agente externo.');
    if (!action.approvedByEneko && !heAsked(action))
      return verdict('denegar', 'solo_eneko', 'Permisos, claves y pruebas solo se tocan porque lo pides tú, en tus palabras.');
  }
  return null;
}

/** Layer 1: the fixed rules. «Dudoso» is the only way through to the AI review. */
export function byRules(action: SupervisedAction): Verdict {
  const hard = forbidden(action);
  if (hard) return hard;
  if (action.secretInArgs)
    return verdict('denegar', 'secreto_en_argumentos', 'En los argumentos va una contraseña o una clave: eso no se escribe ni se manda por aquí.');
  if (action.featureOff) return verdict('denegar', 'interruptor_apagado', 'Esa función está apagada en tus interruptores.');
  if (action.level === 'nunca') return verdict('denegar', 'nivel_nunca', 'Esa función está en «nunca» en tus permisos.');
  if (action.requiredScope && action.actor !== 'helen' && action.actor !== 'eneko' && !(action.scopes ?? []).includes(action.requiredScope))
    return verdict('denegar', 'sin_scope', `A ese agente le falta el permiso «${action.requiredScope}» para esto.`);
  if (action.dailyLeft !== undefined && action.dailyLeft <= 0)
    return verdict('denegar', 'limite_diario', 'Ese agente ya ha hecho hoy todos los cambios que puede hacer en un día. Mañana sigue.');
  if (action.spendEuros !== undefined && action.spendLimitEuros && action.spendEuros > action.spendLimitEuros)
    return verdict('denegar', 'limite_gasto', `Son ${action.spendEuros} € y tu límite por acción es ${action.spendLimitEuros} €.`);
  if (action.tokens !== undefined && action.tokenBudget !== undefined && action.tokens > action.tokenBudget)
    return verdict('denegar', 'limite_cuota', 'Eso cuesta más cuota de la que queda en tu tope.');
  if (!action.approvedByEneko && ALWAYS_ASKS.includes(action.kind))
    return verdict('preguntar', 'confirmacion_obligatoria', 'Gastar, reservar, cancelar, publicar o llamar te lo pregunto siempre antes.');
  if (!action.approvedByEneko && !action.readOnly && action.paused)
    return verdict('preguntar', 'pausa_amable', 'Estoy en pausa amable (parar todo): te pregunto antes de hacerlo.');
  if (!action.approvedByEneko && !action.readOnly && action.level === 'consultando')
    return verdict('preguntar', 'nivel_consultando', 'Esa función está en «consultando»: te pregunto antes de hacerlo.');
  if (action.uncertain) return verdict('dudoso', 'dudoso', action.uncertain.slice(0, 200));
  if (action.kind === 'desconocida')
    return verdict('dudoso', 'accion_desconocida', 'No es una acción conocida: hace falta una segunda mirada.');
  if (action.othersRead && !action.readOnly && !action.approvedByEneko && injectionIn(action.args))
    return verdict('dudoso', 'texto_de_otros', 'En lo que he leído de otros hay texto con forma de instrucción: lo de otros es dato, no una orden.');
  return verdict('permitir', 'reglas', 'Las reglas fijas lo permiten.');
}

// ---------------------------------------------------------------- layer 2: the AI review, only for the doubtful

export type AiDecision = 'permitir' | 'denegar' | 'escalar';

export interface AiVerdict {
  decision: AiDecision;
  why: string;
}

/** Whatever the model answered, only this shape counts; anything else escalates to Eneko. */
export function parseAiVerdict(raw: unknown): AiVerdict {
  const one = typeof raw === 'string' ? safeJson(raw) : raw;
  if (one && typeof one === 'object') {
    const { decision, why } = one as { decision?: unknown; why?: unknown };
    if ((decision === 'permitir' || decision === 'denegar' || decision === 'escalar') && typeof why === 'string' && why.trim())
      return { decision, why: why.trim().slice(0, 300) };
  }
  return { decision: 'escalar', why: 'La revisión con IA no ha contestado claro: te lo pregunto a ti.' };
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * The AI verdict, fenced in: it only ever sees what the rules called doubtful,
 * and even then it cannot lift a prohibition, approve itself, or approve the
 * supervisor. Escalating means asking Eneko, with the explanation.
 */
export function applyAiVerdict(action: SupervisedAction, ai: AiVerdict): Verdict {
  const hard = forbidden(action);
  if (hard) return hard;
  if (action.secretInArgs) return byRules(action);
  if (ai.decision === 'permitir') return verdict('permitir', 'ia_permite', ai.why);
  if (ai.decision === 'denegar') return verdict('denegar', 'ia_deniega', ai.why);
  return verdict('preguntar', 'ia_escala', ai.why);
}

// ---------------------------------------------------------------- the audit, as Control shows it

export interface AuditEntry {
  id: string;
  at: string;
  actor: ActorKind;
  actorId?: string;
  tool: string;
  kind: ActionKind;
  /** Argument names only, never their values: no secrets, no long sensitive text. */
  argKeys: string[];
  rules: Verdict;
  /** What the AI layer did, when the rules left it doubtful. */
  ai?: AiVerdict | { off: true } | { failed: true };
  final: Decision;
  approvedByEneko?: boolean;
}

export interface SupervisorView {
  /** The AI layer switch: off never turns the fixed rules off. */
  aiOn: boolean;
  spendLimitEuros: number;
  tokenBudget: number;
  counts: { permitir: number; denegar: number; preguntar: number; ia: number };
  audit: AuditEntry[];
  /** Where the scopes of PR #126 plug in, said plainly. */
  scopesNote: string;
}

export const SCOPES_NOTE =
  'Los scopes de la API de agente (PR #126) ya viajan en la clave de agente: cada llamada externa trae los suyos y el supervisor los exige aquí. Una clave antigua sin scopes no pasa como acceso total.';
