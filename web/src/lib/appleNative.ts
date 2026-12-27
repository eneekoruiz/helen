/**
 * The bridges only her iPhone app has: Apple Reminders, Health and HomeKit.
 * The page is newer than the app on his phone, and most of the time there is
 * no app at all, so every call answers honestly: the data, or why not.
 * Nothing here invents an empty list when the bridge is missing.
 */

export type AppleNative<T> = { available: true; data: T } | { available: false; why: string; /** What the phone said, when it was the phone. */ code?: string };

const NO_APP = 'Esto solo lo puede hacer la app de Helen en tu iPhone, y aquí no está: ni la web ni el PC pueden tocar Recordatorios, Salud o Casa de Apple.';
const OLD_APP = 'La app de Helen de tu iPhone es anterior a este puente: hay que compilarla e instalarla de nuevo para que lo traiga.';

type Group = 'reminders' | 'health' | 'home';
type Method = { reminders: 'list' | 'save' | 'complete' | 'remove'; health: 'summary'; home: 'list' | 'set' };

/** The native call itself, or the reason there is none to make. */
function bridge<G extends Group>(group: G, method: Method[G]): ((...args: never[]) => Promise<unknown>) | { why: string } {
  if (typeof window === 'undefined' || !window.HelenApp) return { why: NO_APP };
  if (window.HelenApp.phone !== 'ios') return { why: 'Esto es de Apple y estás en la app de Android: hace falta la del iPhone.' };
  const fn = (window.HelenApp[group] as Record<string, unknown> | undefined)?.[method];
  if (typeof fn !== 'function') return { why: OLD_APP };
  return fn as (...args: never[]) => Promise<unknown>;
}

const codeOf = (error: unknown): string | undefined => (error as { code?: string } | null)?.code ?? (error as { message?: string } | null)?.message;

/** What the phone said when it could not: its code, in her words. */
function refusal(group: Group, code?: string): string {
  const what = { reminders: 'los Recordatorios de Apple', health: 'Salud', home: 'Casa' }[group];
  if (code === 'off') return `El interruptor de ${what} está apagado en la app del iPhone: enciéndelo en Ajustes, App del móvil, y te lo pide iOS ahí mismo.`;
  if (code === 'denied') return `iOS no ha dado permiso para ${what}: se cambia en Ajustes del iPhone, en la app de Helen.`;
  if (code === 'missing') return 'Eso ya no está en tu iPhone: puede que lo hayas borrado o completado desde Recordatorios o Casa.';
  if (group === 'home') return 'Casa no ha respondido: HomeKit solo contesta en tu red de casa o a través de un concentrador, y fuera de casa puede fallar.';
  return `El iPhone no ha podido con ${what} esta vez.`;
}

async function call<T>(group: Group, method: Method[Group], ...args: unknown[]): Promise<AppleNative<T>> {
  const fn = bridge(group, method as never);
  if ('why' in fn) return { available: false, why: fn.why };
  try {
    return { available: true, data: (await (fn as (...a: unknown[]) => Promise<unknown>)(...args)) as T };
  } catch (error) {
    const code = codeOf(error);
    return { available: false, why: refusal(group, code), ...(code ? { code } : {}) };
  }
}

/** His Apple lists and everything still pending in them. */
export const appleReminders = () =>
  call<{ lists: HelenReminderList[]; reminders: HelenReminder[]; done?: HelenReminder[] }>('reminders', 'list');

/** `due`: milliseconds. With an hour it also rings at that hour. With the `id` of one that is there it changes it. */
export const appleReminderSave = (what: { id?: string; title: string; list?: string; due?: number; allDay?: boolean; notes?: string; priority?: number }) =>
  call<HelenReminder>('reminders', 'save', what);

export const appleReminderComplete = (id: string) => call<HelenReminder>('reminders', 'complete', id);

export const appleReminderDelete = (id: string) => call<{ id: string; deleted: boolean }>('reminders', 'remove', id);

/** Steps, sleep, heart rate and weight from Health. Read only; what he did not share is missing. */
export const appleHealthSummary = () => call<HelenHealthSummary>('health', 'summary');

/** His houses and accessories. An empty list can mean no houses, or that he said no to HomeKit. */
export const appleHome = () => call<{ homes: HelenHome[] }>('home', 'list');

/** Turns one accessory on or off. Off his network this fails and says so; nothing is queued. */
export const appleHomeSet = (id: string, on: boolean) =>
  call<{ id: string; name: string; power: boolean }>('home', 'set', id, on);
