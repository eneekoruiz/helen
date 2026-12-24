/** The switches of the small warnings, in the order the settings show them. */
import type { DetailId } from './contract.ts';

export const DETAIL_NAMES: Record<DetailId, string> = {
  umbrella: 'Paraguas si llueve a la vuelta',
  coat: 'Abrigo si mañana cambia el tiempo',
  laundry: 'Cuándo tender',
  run: 'A qué hora correr',
  leave: 'A qué hora salir',
  bag: 'Qué meter en la mochila',
  holiday: 'Víspera de festivo',
  bedtime: 'Hora de acostarte si madrugas',
  trash: 'Qué basura toca',
  chores: 'Plantas, sábanas y filtros',
  dinner: 'Qué cenar con lo que caduca',
  loans: 'Lo que has prestado',
  sizes: 'Tallas y modelos',
  pcoff: 'Ordenador encendido de noche',
};

export const DETAILS = Object.keys(DETAIL_NAMES) as [DetailId, ...DetailId[]];
