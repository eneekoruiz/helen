/** Her specialists, by voice: how each one is, turning one off and on, and trying again the one that rests. */
import { listed } from '../../lib/money.ts';
import { mentions, notHis } from '../extras/shared.ts';
import { away, nameOf, readTeam, setMate, TEAM } from '../team.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';

const NAMES = TEAM.map(({ name }) => name);
const SPOKEN = new RegExp(`\\bequipo\\b|especialista|\\b(?:apag|encien|encend|activ|desactiv|prueb|proba)[a-z]*\\b.{0,24}\\b(?:${NAMES.map(fold).join('|')})\\b`);

/** "Correo está apartado hasta las 12:40 (…) y Dinero está apagado. Los otros seis, bien." */
function tell(ctx: ToolContext): string {
  const out = TEAM.flatMap(({ id, name }) => (away(ctx, id) ? [`${name} está ${away(ctx, id)}`] : []));
  return out.length ? `${listed(out)}. ${out.length === TEAM.length ? '' : 'Los demás, bien.'}`.trim() : `Están todos bien: ${listed(NAMES)}.`;
}

interface Args {
  hacer: 'ver' | 'apagar' | 'encender' | 'probar';
  quien?: string;
}

export const equipoTools: HelenTool<Args>[] = [
  {
    name: 'equipo',
    description: 'Quienes trabajan para ti: cómo va cada uno, apagar o encender a uno, o probar otra vez al que está apartado. No es para apagar un ordenador ni una luz.',
    status: 'Mirando el equipo',
    when: (ctx) => mentions(ctx, SPOKEN),
    asks: ({ hacer, quien }, ctx) => (hacer !== 'ver' && notHis(ctx, SPOKEN) ? `En el equipo, ${hacer} a ${quien}.` : null),
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['ver', 'apagar', 'encender', 'probar'] }, quien: { type: 'string', enum: NAMES, description: 'Salvo al ver' } }, required: ['hacer'] },
    async run({ hacer, quien }, ctx) {
      const mate = TEAM.find(({ name }) => name === quien);
      if (hacer !== 'ver') {
        if (!mate) throw new ToolError(`Falta a quién. Están ${listed(NAMES)}.`);
        await setMate(ctx, mate.id, hacer);
      }
      const done = !mate || hacer === 'ver' ? tell(ctx) : { apagar: `${mate.name} queda apagado: ${mate.does.charAt(0).toLowerCase()}${mate.does.slice(1)}. Para que vuelva, dime «enciende a ${mate.name}».`, encender: `${mate.name} vuelve a estar.`, probar: `Vuelvo a contar con ${mate.name}. Si falla otra vez, te lo digo.` }[hacer];
      return { result: { equipo: readTeam(ctx).map(({ id, does }) => ({ quien: nameOf(id), lleva: does, esta: away(ctx, id) ?? 'bien' })) }, done };
    },
  },
];
