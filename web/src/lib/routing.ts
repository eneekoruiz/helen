/**
 * Who does what between the two Helens. Eneko's rule: cover the need between
 * both. Muse (Helen de Muse) first for connected/external work; this Helen
 * keeps a free fallback for when Muse is unavailable or low on quota, and
 * owns everything local. Paid connectors are not offered: they show as
 * «Próximamente» because Muse already does it without paying twice.
 */
export type CapabilityStatus = 'de_verdad' | 'proximamente_pago' | 'delega_claude' | 'respaldo_gratuito';
export type Route = 'claude' | 'local' | 'proximamente' | 'eneko';

export interface RouteInput {
  status: CapabilityStatus;
  /** Muse reachable with its connector right now. */
  claudeAvailable?: boolean;
  /** Muse quota low: prefer the local free fallback when there is one. */
  claudeQuotaLow?: boolean;
  /** Local requirement met (device on, account connected, adapter present). */
  localAvailable?: boolean;
}

export function decideRoute(input: RouteInput): { route: Route; why: string } {
  const { status, claudeAvailable = true, claudeQuotaLow = false, localAvailable = true } = input;
  if (status === 'proximamente_pago')
    return claudeAvailable
      ? { route: 'claude', why: 'El conector local es de pago y no merece la pena pagarlo: Muse ya lo hace.' }
      : { route: 'proximamente', why: 'Próximamente: el conector es de pago y Muse no está disponible ahora.' };
  if (status === 'delega_claude')
    return claudeAvailable
      ? { route: 'claude', why: 'Lo hace Helen de Muse, que tiene el conector de verdad.' }
      : { route: 'eneko', why: 'Helen de Muse no está disponible y aquí solo se prepara: el último paso es tuyo.' };
  if (status === 'respaldo_gratuito') {
    if (claudeAvailable && !claudeQuotaLow) return { route: 'claude', why: 'Más cómodo con Muse; el respaldo local queda listo.' };
    if (localAvailable) return { route: 'local', why: claudeQuotaLow ? 'Muse va justa de cuota: lo hace el respaldo gratuito local.' : 'Muse no está disponible: lo hace el respaldo gratuito local.' };
    return { route: 'eneko', why: 'Ni Muse ni el respaldo local están disponibles: el último paso es tuyo.' };
  }
  return localAvailable
    ? { route: 'local', why: 'Es de la casa: lo hace tu Helen local.' }
    : { route: 'eneko', why: 'Es local y su requisito no se cumple ahora (aparato apagado o sin conectar).' };
}

/** Shown in the UI so Eneko sees the option was contemplated, with the honest reason. */
export const PROXIMAMENTE: readonly { label: string; why: string }[] = [
  { label: 'Llamadas telefónicas propias', why: 'Próximamente: el proveedor (Twilio) es de pago; mientras tanto Helen de Muse prepara la llamada y el último paso es tuyo.' },
  { label: 'WhatsApp propio sin PC', why: 'Próximamente: la vía oficial es de pago; mientras tanto lo manda Helen de Muse, conectado de verdad.' },
  { label: 'Spotify propio', why: 'Próximamente: exige Premium y OAuth; Helen de Muse ya lo controla con tu cuenta.' },
  { label: 'Control de Alexa (luces y estufa)', why: 'Próximamente: falta la Smart Home skill con account linking; con Home Assistant sí se controla desde aquí.' },
];
