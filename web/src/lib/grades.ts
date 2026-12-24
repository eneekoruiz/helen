/** The sums of a subject. In hundredths, so that a 4,999999 is never a suspended 5. */
import type { GradePart, Subject } from './contract.ts';
import { listed } from './money.ts';

export interface Scale {
  max: number;
  pass: number;
}
export const SCALE: Scale = { max: 10, pass: 5 };

export const num = (value: number): string => String(Math.round(value * 100) / 100).replace('.', ',');
const cents = (value: number): number => Math.round(value * 100);
const weights = (parts: GradePart[]): number => parts.reduce((sum, { weight }) => sum + cents(weight), 0);

export type Need =
  | { kind: 'weights'; sum: number }
  /** A part is under its minimum: there is no average. */
  | { kind: 'min'; part: GradePart }
  | { kind: 'done'; final: number; reached: boolean }
  | { kind: 'impossible' }
  /** The same score in every part that is left, never under its minimum. 0: whatever he gets. */
  | { kind: 'need'; score: number; pending: GradePart[] };

export function need({ parts }: Pick<Subject, 'parts'>, target: number, max: number): Need {
  const total = weights(parts);
  if (Math.abs(total - 10_000) > 5) return { kind: 'weights', sum: total / 100 };
  const under = parts.find(({ score, min }) => score !== undefined && min !== undefined && score < min);
  if (under) return { kind: 'min', part: under };
  const pending = parts.filter(({ score }) => score === undefined);
  const got = parts.reduce((sum, { score, weight }) => sum + (score === undefined ? 0 : cents(score) * cents(weight)), 0);
  const wanted = cents(target) * total;
  if (!pending.length) return { kind: 'done', final: got / total / 100, reached: got >= wanted };
  const with_ = (x: number) => got + pending.reduce((sum, { weight, min = 0 }) => sum + cents(weight) * Math.max(x, cents(min)), 0);
  let [low, high] = [0, cents(max)];
  if (with_(high) < wanted) return { kind: 'impossible' };
  while (low < high) {
    const middle = (low + high) >> 1;
    if (with_(middle) >= wanted) high = middle;
    else low = middle + 1;
  }
  const only = pending.length === 1 ? cents(pending[0]!.min ?? 0) : 0;
  return { kind: 'need', score: Math.max(low, only) / 100, pending };
}

/** What he has so far, over what has already been marked. */
export function average({ parts }: Pick<Subject, 'parts'>): number | null {
  const marked = parts.filter(({ score }) => score !== undefined);
  const total = weights(marked);
  return total ? marked.reduce((sum, { score, weight }) => sum + score! * cents(weight), 0) / total : null;
}

/** "En el final necesitas un 4,25 para aprobar, y un 8,5 para el 7." */
export function verdict(subject: Subject, scale: Scale): string {
  const { name } = subject;
  const pass = need(subject, scale.pass, scale.max);
  if (pass.kind === 'weights') return `Los pesos de ${name} suman ${num(pass.sum)} %, no 100. Dime lo que falta y te hago la cuenta.`;
  if (pass.kind === 'min') return `Con un ${num(pass.part.score!)} en ${pass.part.name}, por debajo del mínimo de ${num(pass.part.min!)}, ${name} no hace media: así no se aprueba.`;
  if (pass.kind === 'done') return `${name}: ${pass.reached ? 'aprobada' : 'suspensa'}, con un ${num(pass.final)}.`;
  const left = subject.parts.filter(({ score }) => score === undefined);
  const where = left.length === 1 ? left[0]!.name : `cada una de estas: ${listed(left.map((part) => part.name))}`;
  if (pass.kind === 'impossible') return `${name}: ya no se puede aprobar, ni con un ${num(scale.max)} en ${where}.`;
  const floor = left.filter(({ min }) => min && pass.score < min);
  const lines = [
    pass.score === 0 && !floor.length
      ? `${name} ya está aprobada, saques lo que saques en ${where}`
      : `En ${name} necesitas un ${num(pass.score)} en ${where} para aprobar${floor.length ? ` (y al menos ${listed(floor.map((part) => `un ${num(part.min!)} en ${part.name}`))})` : ''}`,
  ];
  // The 7 and the 9 of a scale of 10.
  for (const mark of [0.7, 0.9].map((share) => share * scale.max).filter((mark) => mark > scale.pass)) {
    const more = need(subject, mark, scale.max);
    if (more.kind === 'need') lines.push(more.score === 0 ? `el ${num(mark)} ya lo tienes` : `para el ${num(mark)}, un ${num(more.score)}`);
    else if (more.kind === 'impossible') lines.push(`el ${num(mark)} ya no es posible`);
  }
  return `${lines.join('; ')}.`;
}
