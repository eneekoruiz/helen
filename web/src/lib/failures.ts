/** What she keeps about each mistake of hers, and how it is told to whoever is going to mend it. */

export const STATUSES = ['abierto', 'en_ello', 'por_comprobar', 'arreglado', 'vuelto'] as const;
export type FailureStatus = (typeof STATUSES)[number];
export const STATUS: Record<FailureStatus, string> = { abierto: 'Abierto', en_ello: 'En ello', por_comprobar: 'Por comprobar', arreglado: 'Arreglado', vuelto: 'Ha vuelto' };

export type FailureKind = 'herramienta' | 'latido' | 'modelo' | 'vacio' | 'presume' | 'corregido' | 'deshecho' | 'lento' | 'voz' | 'pantalla' | 'dicho' | 'revision' | 'cambio';

/** One tool she used. `args`: its values, cut short. */
export interface Step {
  tool: string;
  hacer?: string;
  args: string;
  ok: boolean;
  error?: string;
}
/** A tool she should have asked for, with the values that cannot be missing. */
export interface Wanted {
  tool: string;
  hacer?: string;
  main: string[];
}

export interface Failure {
  id: string;
  /** F-12. */
  n: number;
  /** First time and last one. */
  at: string;
  last: string;
  count: number;
  kind: FailureKind;
  /** Two with the same one are the same mistake. */
  key: string;
  /** A sentence he understands. */
  what: string;
  status: FailureStatus;
  /** Since when it has that status. */
  since: string;
  /** The tool, screen, heartbeat or check it is about. */
  tool?: string;
  /** The last messages of that conversation. */
  convo: Array<{ role: 'user' | 'helen'; text: string }>;
  said?: string;
  did: Step[];
  /** What he expected, in his words. */
  wanted?: string;
  error?: { message: string; where?: string };
  channel?: string;
  device?: string;
  model?: string;
  version?: string;
  /** Milliseconds it took. */
  ms?: number;
  /** Why she thinks it happened. */
  why?: string;
  /** To try it again dry: with `said` she has to ask for `want`, or for anything when it is empty. */
  test?: { said: string; want: Wanted[] };
  /** The piece has worked again since this date. */
  used?: string;
  /** What he said right after explains what he wanted: still waiting for it. */
  awaits?: true;
  /** What the night shift knows of it, and how many nights it has really been handed to one of his AIs (point 47). */
  night?: { at: string; diagnosis: string; tries?: number };
}

export const code = ({ n }: Pick<Failure, 'n'>): string => `F-${n}`;
const when = (iso: string): string => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const step = ({ tool, hacer, args, ok, error }: Step): string => `- ${tool}${hacer ? ` (${hacer})` : ''}: ${args || 'sin datos'} → ${ok ? 'bien' : `mal${error ? `: ${error}` : ''}`}`;

/** Clean Markdown, to paste it anywhere. */
export function report(failure: Failure): string {
  const { kind, status, count, last, what, tool, channel, device, model, version, ms, convo, did, wanted, error, why, test, night } = failure;
  const about = [['Canal', channel], ['Dispositivo', device], ['Modelo', model], ['Versión', version], ['Tardó', ms === undefined ? undefined : `${Math.round(ms / 100) / 10} s`]].filter(([, value]) => value);
  return [
    `## ${code(failure)} · ${what}`,
    `Estado: ${STATUS[status]}. Tipo: ${kind}${tool ? ` (${tool})` : ''}. Visto ${count === 1 ? 'una vez' : `${count} veces`}; la última, ${when(last)}.`,
    about.map(([name, value]) => `${name}: ${value}`).join('. '),
    wanted && `### Qué esperaba\n${wanted}`,
    error && `### Error\n${error.message}${error.where ? `\nDónde: ${error.where}` : ''}`,
    why && `### Por qué cree ella que falló\n${why}`,
    night && `### Diagnóstico del turno de noche${night.tries ? ` (pasado ${night.tries === 1 ? 'una noche' : `${night.tries} noches`} a tus IA)` : ''}\n${night.diagnosis}`,
    did.length && `### Qué hizo\n${did.map(step).join('\n')}`,
    test && `### Frase para probar\n«${test.said}» → ${test.want.length ? test.want.map(({ tool, hacer, main }) => `${tool}(${[hacer, ...main].filter(Boolean).join(', ')})`).join(' + ') : 'alguna herramienta'}`,
    convo.length && `### Conversación\n${convo.map(({ role, text }) => `**${role === 'user' ? 'Él' : 'Helen'}:** ${text}`).join('\n\n')}`,
  ].filter(Boolean).join('\n\n');
}
