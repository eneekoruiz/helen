/** What can be decided about something of his mail, called the same on its buttons, in the notices and by voice. */
import type { MailRule, Matter, MatterDo, MatterKind } from './contract.ts';

export const KIND: Record<MatterKind, string> = {
  suscripcion: 'Suscripciones',
  invitacion: 'Invitaciones',
  factura: 'Facturas',
  plazo: 'Plazos',
  entrega: 'Paquetes',
  respuesta: 'Esperan respuesta',
};

/** "Archivar" is not what he would call leaving a plan as it is. */
const LEAVE: Partial<Record<MatterKind, string>> = { suscripcion: 'Que siga', invitacion: 'Ahora no' };
const LEFT: Partial<Record<MatterKind, string>> = { suscripcion: 'Se queda como está', invitacion: 'Sin aceptar' };

/** Its buttons, in order. */
export function choices({ kind, amount }: Pick<Matter, 'kind' | 'amount'>): Array<{ do: MatterDo; label: string }> {
  return [
    ...(amount ? [{ do: 'gasto' as const, label: 'Apuntar el gasto' }] : []),
    { do: 'recordar', label: 'Recordármelo' },
    kind === 'suscripcion' || kind === 'invitacion' || kind === 'factura' ? { do: 'archivar', label: LEAVE[kind] ?? 'Archivar' } : { do: 'hecho', label: 'Hecho' },
  ];
}

/** What stays written when it is left as it was. */
export const leftAs = (kind: MatterKind): string => LEFT[kind] ?? 'Archivado';

export const ALONE: Record<MailRule['do'], string> = { recordar: 'te lo recuerdo', gasto: 'lo apunto en tus gastos', archivar: 'lo archivo' };

/** "netflix.com" of "mail.account.netflix.com"; "algo.com.es" as it is. */
export const siteOf = (host: string): string => host.toLowerCase().split('.').slice(/\.(?:com?|org|net|edu|gob|gov|ac)\.[a-z]{2}$/i.test(host) ? -3 : -2).join('.');

const PERSONAL = /^(?:gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|proton|protonmail|msn)\./;
/** Whoever a rule is about: one person, or everything a company sends from any of its addresses. */
export function senderOf(address: string): string {
  const clean = address.trim().toLowerCase();
  const host = clean.includes('@') ? clean.split('@').at(-1)! : clean;
  return clean.includes('@') && !clean.startsWith('@') && PERSONAL.test(host) ? clean : `@${siteOf(host)}`;
}

/** The rule that decides for this one: the one of its kind before the one of everything that comes from there. */
export function ruleFor({ address, kind }: Pick<Matter, 'address' | 'kind'>, rules: MailRule[]): MailRule | undefined {
  const his = rules.filter(({ from }) => from === senderOf(address));
  return his.find((rule) => rule.kind === kind) ?? his.find((rule) => !rule.kind);
}

/** Only what cannot wait: with a date, and in three days at most. */
export function pressing({ outcome, due }: Matter, now: Date): boolean {
  return !outcome && due !== undefined && Date.parse(`${due}T00:00:00`) - now.getTime() < 3 * 86_400_000;
}
