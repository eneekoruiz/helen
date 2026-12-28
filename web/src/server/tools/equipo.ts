/** Her specialists as people, by voice: who they are, turning one off and on, the weekly meeting, a debate, quarterly goals and proposals. */
import type { PersonaId } from '../../lib/equipo.ts';
import { listed } from '../../lib/money.ts';
import { addGoal, currentGoals, equipoView, PERSONAS, readPersonas, setPersona, setProposal } from '../equipo.ts';
import { mentions, notHis } from '../extras/shared.ts';
import { runDebate, runMeeting, sayMeeting } from '../reunion.ts';
import { away, nameOf, readTeam, setMate, TEAM } from '../team.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';

const NAMES = TEAM.map(({ name }) => name);
const PEOPLE = PERSONAS.flatMap(({ name, role }) => [name, role]);
/** Their names count only next to the verb: «leo», «clara», «foco» and «brillo» are also everyday words. */
const SPOKEN = new RegExp(
  `\\bequipo\\b|especialista|reunion|debate|objetivos? del trimestre|\\b(?:apag|encien|encend|activ|desactiv|prueb|proba)[a-z]*\\b.{0,24}\\b(?:${[...NAMES, ...PEOPLE].map(fold).join('|')})\\b|\\b(?:${PERSONAS.map(({ role }) => fold(role).split(' ')[0]).join('|')})\\b`,
);

/** "Correo está apartado… y Dinero está apagado. Los demás, bien." plus the personas. */
function tell(ctx: ToolContext): string {
  const out = TEAM.flatMap(({ id, name }) => (away(ctx, id) ? [`${name} está ${away(ctx, id)}`] : []));
  const people = readPersonas(ctx).map(({ name, off }) => `${name}${off ? ' (apagado)' : ''}`);
  return `${out.length ? `${listed(out)}. ` : 'Las áreas están bien. '}Tu equipo: ${listed(people)}.`;
}

interface Args {
  hacer: 'ver' | 'apagar' | 'encender' | 'probar' | 'reunion' | 'debate' | 'objetivos' | 'apuntar_objetivo' | 'propuestas' | 'aceptar_propuesta' | 'descartar_propuesta';
  quien?: string;
  tema?: string;
  texto?: string;
}

export const equipoTools: HelenTool<Args>[] = [
  {
    name: 'equipo',
    description:
      'Tu equipo de especialistas, cada uno con su nombre y su papel: cómo va, apagar/encender/probar, reunión semanal, debate entre dos, objetivos trimestrales y propuestas. No es un ordenador.',
    status: 'Mirando el equipo',
    when: (ctx) => mentions(ctx, SPOKEN),
    asks: ({ hacer, quien }, ctx) => (['apagar', 'encender', 'probar'].includes(hacer) && notHis(ctx, SPOKEN) ? `En el equipo, ${hacer} a ${quien}.` : null),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'apagar', 'encender', 'probar', 'reunion', 'debate', 'objetivos', 'apuntar_objetivo', 'propuestas', 'aceptar_propuesta', 'descartar_propuesta'] },
        quien: { type: 'string', description: 'Área o persona: «Iván», «informático», «la nutricionista»' },
        tema: { type: 'string', description: 'Para el debate: de qué no coinciden' },
        texto: { type: 'string', description: 'El objetivo trimestral, o el tema de la propuesta' },
      },
      required: ['hacer'],
    },
    async run({ hacer, quien, tema, texto }, ctx) {
      const view = () => equipoView(ctx);
      if (hacer === 'reunion') {
        const meeting = await runMeeting(ctx as never);
        return { result: { resumen: meeting.summary, lineas: meeting.lines }, done: sayMeeting(meeting) };
      }
      if (hacer === 'debate') {
        const debate = await runDebate(ctx as never, tema ?? texto ?? '');
        const done = `Debate sobre ${debate.topic}: ${debate.positions.map(({ name, role, stance }) => `${name}: ${stance}`).join(' ')} Acuerdo: ${debate.agreement} Decisión por ahora: ${debate.decision}`;
        return { result: { debate }, done };
      }
      if (hacer === 'objetivos') return { result: { trimestre: view().quarter, objetivos: currentGoals(ctx).map(({ text }) => text) } };
      if (hacer === 'apuntar_objetivo') {
        const goal = await addGoal(ctx, texto ?? tema ?? '');
        return { result: { objetivo: goal.text, trimestre: goal.quarter }, done: `Objetivo del trimestre apuntado: ${goal.text}. Guiará al equipo.` };
      }
      if (hacer === 'propuestas') return { result: { propuestas: view().proposals.map(({ topic, count }) => ({ tema: topic, veces: count })) } };
      if (hacer === 'aceptar_propuesta' || hacer === 'descartar_propuesta') {
        const proposal = view().proposals.find(({ topic }) => !texto || fold(topic).includes(fold(texto)));
        if (!proposal) throw new ToolError('No hay ninguna propuesta así pendiente.');
        const made = await setProposal(ctx, proposal.id, hacer === 'aceptar_propuesta' ? 'aceptada' : 'descartada');
        return {
          result: { propuesta: proposal.topic, estado: hacer },
          done:
            made
              ? `Ya está: el especialista en ${proposal.topic} tiene su cuaderno. Lo que me cuentes de eso lo apunto ahí y lo miro antes de contestarte.`
              : `Descartado lo de un especialista en ${proposal.topic}. No te lo propongo otra vez.`,
        };
      }
      const mate = TEAM.find(({ name }) => name === quien);
      const persona = mate && quien === mate.name ? undefined : readPersonas(ctx).find(({ name, role, id }) => quien && [fold(name), fold(role), id].includes(fold(quien).replace(/^(la|el) /, '')));
      if (hacer !== 'ver') {
        if (persona && hacer !== 'probar') {
          const changed = await setPersona(ctx, persona.id as PersonaId, { off: hacer === 'apagar' });
          return { result: { quien: changed.name, papel: changed.role, apagada: Boolean(changed.off) }, done: hacer === 'apagar' ? `${changed.name} queda apagado: no opina ni gasta, y conserva lo que sabe.` : `${changed.name} vuelve al equipo.` };
        }
        if (!mate) throw new ToolError(`Falta a quién. Áreas: ${listed(NAMES)}. Especialistas: ${listed(readPersonas(ctx).map(({ name }) => name))}.`);
        await setMate(ctx, mate.id, hacer);
      }
      const done = !mate || hacer === 'ver' ? tell(ctx) : { apagar: `${mate.name} queda apagado: ${mate.does.charAt(0).toLowerCase()}${mate.does.slice(1)}. Para que vuelva, dime «enciende a ${mate.name}».`, encender: `${mate.name} vuelve a estar.`, probar: `Vuelvo a contar con ${mate.name}. Si falla otra vez, te lo digo.` }[hacer];
      return { result: { equipo: readTeam(ctx).map(({ id, does }) => ({ quien: nameOf(id), lleva: does, esta: away(ctx, id) ?? 'bien' })), personas: readPersonas(ctx).map(({ name, role, area, off }) => ({ nombre: name, papel: role, area, apagada: Boolean(off) })) }, done };
    },
  },
];
