/** His subjects by voice: weights, grades, what he needs to pass, and questions about his notes. The sums are done here. */
import type { Subject } from '../../lib/contract.ts';
import { average, num, verdict } from '../../lib/grades.ts';
import { listed } from '../../lib/money.ts';
import { mentions, notHis } from '../extras/shared.ts';
import type { Confidence } from '../../lib/profesor.ts';
import { recordEvent } from '../profesor.ts';
import { answer, keepForLater, quizOpen, quizStats, startQuiz, stopQuiz, type NewQuestion } from '../quiz.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { deleteSubject, readUni, saveSubject, setUni, subjectOf, type UniDoc } from '../uni.ts';

interface Args {
  hacer: 'asignatura' | 'nota' | 'ver' | 'quitar' | 'ajustes';
  asignatura?: string;
  partes?: Array<{ nombre: string; peso?: number; minimo?: number }>;
  parte?: string;
  nota?: number;
  llevar?: string[];
  maxima?: number;
  aprobado?: number;
  dominios?: string[];
  minutos_camino?: number;
  preguntar_tras_clase?: boolean;
}

const known = (doc: UniDoc, said = '') => {
  const subject = subjectOf(doc, said) ?? (!said && doc.subjects.length === 1 ? doc.subjects[0] : undefined);
  if (!subject) throw new ToolError(doc.subjects.length ? `¿De qué asignatura? Tiene ${listed(doc.subjects.map(({ name }) => name))}.` : 'No tiene ninguna asignatura. Pregúntale sus partes y cuánto vale cada una.');
  return subject;
};
const samePart = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase() || a.toLowerCase().startsWith(b.trim().toLowerCase()) || b.toLowerCase().startsWith(a.trim().toLowerCase());

function summary(ctx: ToolContext, doc: UniDoc, name: string): string {
  const subject = known(doc, name);
  const so = average(subject);
  const quiz = quizStats(ctx, subject.name);
  return [
    verdict(subject, doc),
    so !== null && subject.parts.some(({ score }) => score === undefined) ? `De media en lo que tienes: un ${num(so)}.` : '',
    quiz ? `En las preguntas llevas ${quiz.right} de ${quiz.asked}${quiz.to_review ? ` y ${quiz.to_review} por repasar` : ''}.` : '',
  ].filter(Boolean).join(' ');
}

const notes: HelenTool<Args> = {
  name: 'notas',
  description: 'Asignaturas y notas: partes con su peso y mínimo, apuntar una nota, «qué necesito en el final», «cómo voy». Ajustes: qué lleva, dominio de su uni, minutos a clase.',
  status: 'Haciendo la cuenta',
  when: (ctx) => mentions(ctx, /asignatura|\bnotas?\b|parcial|examen|aprob|suspen|\bfinal\b|practicas|como voy|\bmedia\b|universidad|\buni\b|facultad|clase/),
  asks: ({ hacer, dominios }, ctx) => (hacer === 'ajustes' && dominios && notHis(ctx, /dominio|universidad|\buni\b|facultad|fiate/) ? `Fiarme de los correos de ${listed(dominios)} para apuntar fechas sola.` : null),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['asignatura', 'nota', 'ver', 'quitar', 'ajustes'] },
      asignatura: { type: 'string', maxLength: 60 },
      partes: { type: 'array', maxItems: 12, items: { type: 'object', properties: { nombre: { type: 'string', maxLength: 40 }, peso: { type: 'number', minimum: 0, maximum: 100 }, minimo: { type: 'number', minimum: 0, maximum: 100 } }, required: ['nombre'] } },
      parte: { type: 'string', maxLength: 40 },
      nota: { type: 'number', minimum: 0, maximum: 100 },
      llevar: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 40 }, description: 'Qué lleva a sus exámenes' },
      maxima: { type: 'number', minimum: 1, maximum: 100 },
      aprobado: { type: 'number', minimum: 0, maximum: 100 },
      dominios: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 80 } },
      minutos_camino: { type: 'integer', minimum: 0, maximum: 600 },
      preguntar_tras_clase: { type: 'boolean' },
    },
    required: ['hacer'],
  },
  async run(args, ctx) {
    const { hacer, asignatura = '', partes, parte, nota, llevar } = args;
    const doc = readUni(ctx);
    if (hacer === 'ajustes') {
      if (llevar) await saveSubject(ctx, { ...known(doc, asignatura), bring: llevar });
      await setUni(ctx, { max: args.maxima, pass: args.aprobado, domains: args.dominios, travel: args.minutos_camino, classAsk: args.preguntar_tras_clase });
      return { result: { ok: true }, done: 'Hecho.' };
    }
    if (hacer === 'quitar') {
      const { id, name } = known(doc, asignatura);
      await deleteSubject(ctx, id);
      return { result: { quitada: name }, done: `He quitado ${name}.` };
    }
    if (hacer === 'ver') {
      if (asignatura || doc.subjects.length === 1) return { result: {}, done: summary(ctx, doc, asignatura) };
      if (!doc.subjects.length) known(doc);
      return { result: { asignaturas: doc.subjects.map((one) => summary(ctx, doc, one.name)) } };
    }
    if (hacer === 'asignatura') {
      if (!asignatura.trim() || !partes?.length) throw new ToolError('Falta la asignatura o sus partes con lo que vale cada una.');
      const old = subjectOf(doc, asignatura);
      const parts = partes.map(({ nombre, peso = 0, minimo }) => {
        const before = old?.parts.find((one) => samePart(one.name, nombre));
        return { name: nombre.trim(), weight: peso, ...(minimo ? { min: minimo } : {}), ...(before?.score !== undefined ? { score: before.score } : {}) };
      });
      const saved = await saveSubject(ctx, { ...old, name: old?.name ?? asignatura.trim(), parts });
      return { result: {}, done: `Apuntada ${saved.name}: ${listed(parts.map((one) => `${one.name} ${num(one.weight)} %`))}. ${verdict(saved, doc)}` };
    }
    if (nota === undefined || !parte?.trim()) throw new ToolError('Falta la nota o de qué parte es.');
    const old: Omit<Subject, 'id'> & { id?: string } = subjectOf(doc, asignatura) ?? (asignatura.trim() ? { name: asignatura.trim(), parts: [] } : known(doc));
    const part = old.parts.find((one) => samePart(one.name, parte)) ?? { name: parte.trim(), weight: 0 };
    const scored = { ...part, score: nota };
    const saved = await saveSubject(ctx, { ...old, parts: old.parts.includes(part) ? old.parts.map((one) => (one === part ? scored : one)) : [...old.parts, scored] });
    return { result: {}, done: `Apuntado: un ${num(nota)} en ${scored.name} de ${saved.name}. ${verdict(saved, doc)}` };
  },
};

interface QuizArgs {
  hacer: 'empezar' | 'guardar' | 'responder' | 'parar';
  asignatura?: string;
  preguntas?: NewQuestion[];
  confianza?: Confidence;
}

const quiz: HelenTool<QuizArgs> = {
  name: 'apuntes',
  description: 'Preguntas de sus apuntes, de una en una. empezar: escríbelas tú de lo adjunto, su Drive o un cuaderno, sin enseñar respuestas, cada una con su tema, temas relacionados y, si ayuda, una explicación visual como datos (tabla, diagrama, línea o comparación). guardar: algo que quiere aprenderse (un dato, una palabra, una norma), en una o varias preguntas, para otro día y sin preguntarle ahora. Si contesta a una pregunta abierta: responder, con su confianza según cómo suene (seguro si lo afirma, dudando si titubea; un acierto de suerte no cuenta como sabido).',
  status: 'Con tus apuntes',
  when: (ctx) => quizOpen(ctx) || mentions(ctx, /pregunt|apuntes|repasa|examina|\btest\b|aprend|memori[cz]|que no se me olvide/),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['empezar', 'guardar', 'responder', 'parar'] },
      asignatura: { type: 'string', maxLength: 60 },
      preguntas: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          properties: {
            pregunta: { type: 'string', maxLength: 400 },
            respuesta: { type: 'string', maxLength: 600 },
            tema: { type: 'string', maxLength: 80 },
            relacionados: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 80 } },
            visual: { type: 'object', description: 'Diagrama o tabla como datos, igual que en profesora visual' },
          },
          required: ['pregunta', 'respuesta'],
        },
      },
      confianza: { type: 'string', enum: ['seguro', 'dudando', 'sin_decir'] },
    },
    required: ['hacer'],
  },
  async run({ hacer, asignatura = '', preguntas = [], confianza }, ctx) {
    if (hacer === 'parar') {
      await stopQuiz(ctx);
      return { result: {}, done: 'Vale, lo dejamos aquí.' };
    }
    // His words as he said them, not as the model would tidy them up.
    if (hacer === 'responder') {
      const answered = await answer(ctx, ctx.said, confianza ?? 'sin_decir');
      if (answered.finished) {
        await recordEvent(ctx, 'repaso', 10 + answered.asked, `Ronda de repaso de ${answered.asked} preguntas`);
        if (answered.missed || answered.again) await recordEvent(ctx, 'laguna', 5, `Lagunas trabajadas: ${answered.gapTopic ?? ''}`);
      }
      return { result: {}, done: answered.text };
    }
    const subject = subjectOf(readUni(ctx), asignatura)?.name ?? asignatura.trim();
    if (hacer === 'guardar') {
      if (!preguntas.length) throw new ToolError('Falta qué quiere aprenderse: escribe tú la pregunta y la respuesta.');
      return { result: {}, done: await keepForLater(ctx, subject || 'Para aprender', preguntas) };
    }
    if (preguntas.length && !subject) throw new ToolError('¿De qué asignatura son?');
    return { result: {}, done: await startQuiz(ctx, subject, preguntas) };
  },
};

export const notasTools: HelenTool[] = [notes, quiz];
