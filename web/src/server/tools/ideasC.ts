/**
 * Ideas C by voice and chat (lote 9): daily crossword and quiz, a podcast on a topic, a rearrangeable room, a web he likes
 * as his own version, local news with sources and the tour. No source, no news: nothing is invented.
 */
import { localItemText, QUIZ_PROFILES, quizText, roomText, scriptMinutes, TOUR_STEPS } from '../../lib/ideasC.ts';
import { listed } from '../../lib/money.ts';
import type { Card } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import {
  addFurniture,
  addLocalSource,
  addPodcastShow,
  analyzeWeb,
  answerCrossword,
  answerQuiz,
  ideasCView,
  makeCrosswordView,
  makeEpisode,
  markEpisodeListened,
  moveFurniture,
  revealCrossword,
  saveRoom,
  searchLocal,
  setPodcastStatus,
  setTourStep,
  webOrder,
} from '../ideasC.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { iaTools } from './ia.ts';

const text = (max = 300) => ({ type: 'string', maxLength: max });
const piecesSchema = {
  type: 'array',
  maxItems: 12,
  items: {
    type: 'object',
    properties: { titular: text(200), resumen: text(600), fuente: text(80), url: text(600), dia: text(10) },
    required: ['titular', 'fuente', 'dia'],
  },
};
const piecesOf = (raw: any[] | undefined) =>
  (raw ?? []).map((piece) => ({
    headline: String(piece.titular ?? ''),
    summary: String(piece.resumen ?? ''),
    source: String(piece.fuente ?? ''),
    url: piece.url,
    day: String(piece.dia ?? ''),
  }));

export const ideasCTools: HelenTool[] = [
  {
    name: 'crucigrama_diario',
    description:
      'Crucigrama diario temático generado por Helen con su banco de palabras (cocina, espacio, música, naturaleza, deporte, tecnología). ver: el de hoy con sus pistas y cómo va (sin soluciones). responder: sus palabras por número y dirección, por ejemplo {"h1":"luna","v2":"sol"}; dice cuáles están bien y si lo ha terminado, con su racha. tema: otro tema para hoy. solucion: solo si la pide expresamente. Jugable también en Control, en Ideas.',
    status: 'Sacando el crucigrama',
    when: (ctx) => mentions(ctx, /crucigrama/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'responder', 'solucion'] },
        tema: { type: 'string', enum: ['cocina', 'espacio', 'musica', 'naturaleza', 'deporte', 'tecnologia'] },
        respuestas: { type: 'object', additionalProperties: text(24) },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'responder') {
        const out = await answerCrossword(ctx, args.respuestas ?? {}, args.tema);
        return {
          result: out,
          done: out.done
            ? `Crucigrama terminado: ${out.total} de ${out.total}. Racha de ${out.streak} ${out.streak === 1 ? 'día' : 'días'}. Mañana, otro tema.`
            : `Bien ${out.right.length} de ${out.total}${out.wrong.length ? `; a revisar: ${out.wrong.join(', ')}` : ''}. Sigue en Control, en Ideas, o dime más palabras.`,
        };
      }
      if (args.hacer === 'solucion') {
        const puzzle = await revealCrossword(ctx, args.tema);
        return {
          result: { soluciones: puzzle.entries.map(({ id, answer, clue }) => ({ id, respuesta: answer, pista: clue })) },
          done: `Soluciones del crucigrama de ${puzzle.themeName}: ${puzzle.entries.map(({ id, answer }) => `${id} ${answer}`).join(', ')}.`,
        };
      }
      const view = makeCrosswordView(ctx, args.tema);
      const clues = view.puzzle.entries.map(({ id, length, clue }) => `${id} (${length}): ${clue}`);
      return {
        result: { tema: view.puzzle.themeName, pistas: clues, hechas: view.progress?.solved ?? [], racha: view.streak },
        done: `Crucigrama de hoy, tema ${view.puzzle.themeName}, ${view.puzzle.entries.length} palabras. ${clues.slice(0, 6).join(' · ')}${clues.length > 6 ? ' … y más en Control, en Ideas, donde se juega en pantalla.' : ''} Racha: ${view.streak} días.`,
      };
    },
  },
  {
    name: 'quiz_personalidad',
    description:
      'Quiz de personalidad diario: cinco preguntas propias y un resultado con historial. ver: las preguntas de hoy con sus opciones (cada opción lleva su perfil interno; preséntalas sin decir el perfil). responder: sus elecciones por id de pregunta con el perfil elegido. historial: cómo han ido sus resultados. Es un juego de gustos, nunca un diagnóstico ni una etiqueta.',
    status: 'Sacando el quiz',
    when: (ctx) => mentions(ctx, /quiz|test de personalidad|que personalidad/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'responder', 'historial'] },
        respuestas: { type: 'object', additionalProperties: { type: 'string', enum: ['explorador', 'creador', 'organizador', 'conector'] } },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      const view = ideasCView(ctx);
      if (args.hacer === 'responder') {
        const result = await answerQuiz(ctx, args.respuestas ?? {});
        return { result: { perfil: QUIZ_PROFILES[result.profile].name, puntos: result.scores }, done: quizText(result) };
      }
      if (args.hacer === 'historial')
        return {
          result: { historial: view.quiz.history.map(({ day, profile }) => ({ dia: day, perfil: QUIZ_PROFILES[profile].name })) },
          done: view.quiz.historyText,
        };
      if (view.quiz.result)
        return { result: { hecho: true, perfil: QUIZ_PROFILES[view.quiz.result.profile].name }, done: `El quiz de hoy ya está hecho. ${quizText(view.quiz.result)}` };
      return {
        result: {
          preguntas: view.quiz.today.questions.map(({ id, ask, options }) => ({
            id,
            pregunta: ask,
            opciones: options.map(({ text: option, profile }) => ({ texto: option, perfil: profile })),
          })),
        },
        done: `Quiz de hoy, cinco preguntas. Primera: ${view.quiz.today.questions[0]!.ask} ${view.quiz.today.questions[0]!.options.map(({ text: option }) => option).join(' / ')}. También está en Control, en Ideas.`,
      };
    },
  },
  {
    name: 'podcast_tema',
    description:
      'Pódcast recurrente de un tema, leído con tu voz: titulares recientes con su resumen, su fuente y su fecha. crear: tema y cada cuántos días. episodio: el de hoy, con lo nuevo que encuentres tú sola o con piezas que ya tengas (titular, resumen, fuente, url, día); sin nada con fuente no hay episodio. leer: el último, para decírselo en voz alta. escuchado/pausar/reanudar/ver: estado.',
    status: 'Preparando el pódcast',
    theirs: () => true,
    when: (ctx) => mentions(ctx, /podcast|episodio/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'episodio', 'leer', 'escuchado', 'pausar', 'reanudar', 'ver'] },
        tema: text(80),
        titulo: text(80),
        cada_dias: { type: 'integer', minimum: 1, maximum: 90 },
        piezas: piecesSchema,
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'crear') {
        const show = await addPodcastShow(ctx, { topic: String(args.tema ?? ''), title: args.titulo, cadenceDays: args.cada_dias });
        return { result: { podcast: show }, done: `Hecho: un pódcast de ${show.topic} cada ${show.cadenceDays} ${show.cadenceDays === 1 ? 'día' : 'días'}. Te aviso con cada episodio, o pídeme el de hoy.` };
      }
      if (args.hacer === 'episodio') {
        const episode = await makeEpisode(ctx, args.tema, piecesOf(args.piezas));
        return { result: { episodio: episode.title, fuentes: episode.sources }, done: `Episodio listo: ${episode.sources.length} ${episode.sources.length === 1 ? 'pieza' : 'piezas'} con su fuente, unos ${scriptMinutes(episode.script)} minutos. ¿Te lo leo?` };
      }
      if (args.hacer === 'leer') {
        const episode = ideasCView(ctx).podcast.episodes[0];
        if (!episode) throw new ToolError('Todavía no hay ningún episodio.');
        await markEpisodeListened(ctx, episode.id);
        return { result: { episodio: episode.title }, done: episode.script.join('\n') };
      }
      if (args.hacer === 'escuchado') {
        const episode = await markEpisodeListened(ctx);
        return { result: { episodio: episode.id }, done: `Apuntado como escuchado: ${episode.title}.` };
      }
      if (args.hacer === 'pausar' || args.hacer === 'reanudar') {
        const show = await setPodcastStatus(ctx, args.tema, args.hacer === 'pausar' ? 'pausado' : 'activo');
        return { result: { podcast: show.id, estado: show.status }, done: `«${show.title}» queda ${show.status}.` };
      }
      const view = ideasCView(ctx);
      return {
        result: { podcasts: view.podcast.shows, episodios: view.podcast.episodes.map(({ title, day, status }) => ({ titulo: title, dia: day, estado: status })) },
        done: view.podcast.shows.length
          ? `Tus pódcasts: ${view.podcast.shows.map((show) => `«${show.title}» (cada ${show.cadenceDays} días, ${show.status}, siguiente el ${show.nextDay})`).join('; ')}.`
          : 'Sin pódcast todavía. Dime un tema y cada cuánto lo quieres.',
      };
    },
  },
  {
    name: 'habitacion_3d',
    description:
      'Habitación reordenable: plano 2D y vista 3D simple en Control con muebles movibles. crear: nombre, ancho y fondo en metros, que te los diga él. anadir: mueble (cama, sofa, mesa, escritorio, silla, armario, estanteria, tv, lampara, planta, alfombra, comoda). mover/girar/quitar: por nombre o id, en metros. ver: plano en palabras y avisos de solape.',
    status: 'Midiendo la habitación',
    when: (ctx) => mentions(ctx, /habitacion.*(?:3d|reorden|muebles)|reordenar.*habitacion|plano de mi (?:cuarto|habitacion|salon)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'anadir', 'mover', 'girar', 'quitar', 'ver'] },
        habitacion: text(80),
        ancho_m: { type: 'number', minimum: 1, maximum: 30 },
        fondo_m: { type: 'number', minimum: 1, maximum: 30 },
        mueble: text(60),
        tipo: text(30),
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'crear') {
        const plan = await saveRoom(ctx, { name: String(args.habitacion ?? ''), widthM: Number(args.ancho_m), depthM: Number(args.fondo_m) });
        return { result: { habitacion: plan }, done: `Plano creado: ${roomText(plan)} Añade muebles y muévelos en Control, en Ideas, en 2D o en la vista 3D.` };
      }
      if (args.hacer === 'anadir') {
        const plan = await addFurniture(ctx, args.habitacion, { kind: String(args.tipo ?? args.mueble ?? ''), name: args.mueble, x: args.x, y: args.y });
        return { result: { habitacion: plan.id, muebles: plan.furniture }, done: roomText(plan) };
      }
      if (args.hacer === 'mover' || args.hacer === 'girar' || args.hacer === 'quitar') {
        const plan = await moveFurniture(ctx, args.habitacion, String(args.mueble ?? ''), {
          x: args.x,
          y: args.y,
          ...(args.hacer === 'girar' ? { turn: true } : {}),
          ...(args.hacer === 'quitar' ? { remove: true } : {}),
        });
        return { result: { habitacion: plan.id, muebles: plan.furniture }, done: roomText(plan) };
      }
      const view = ideasCView(ctx);
      return {
        result: { habitaciones: view.rooms.map(({ plan, warnings, text: words }) => ({ id: plan.id, nombre: plan.name, avisos: warnings, plano: words })) },
        done: view.rooms.length ? view.rooms.map(({ text: words, warnings }) => `${words}${warnings.length ? ` Ojo: ${warnings.join(' ')}` : ''}`).join('\n') : 'Sin habitación todavía. Dime el nombre y cuánto mide.',
      };
    },
  },
  {
    name: 'clonar_web',
    description:
      'Una web que le gusta, hecha a su manera. mirar: abre la dirección pública y saca su estructura, sus colores y sus tipografías, y con eso propone una versión propia. construir: se lo encarga a su IA en su ordenador, con su sí. ver: las que ya ha mirado. Nunca se copian código, textos, imágenes ni marcas, ni se publica nada.',
    status: 'Mirando esa web',
    theirs: () => true,
    when: (ctx) => mentions(ctx, /clonar.*web|web que me gusta|una web como|version (?:propia|mia) de|mi version de|hazme una web/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['mirar', 'construir', 'ver'] }, url: text(1000), para_que: text(160) },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'mirar') {
        const { analysis, proposal } = await analyzeWeb(ctx, { url: String(args.url ?? ''), goal: args.para_que });
        return {
          result: { analisis: analysis, propuesta: proposal },
          done: `Tiene ${listed(analysis!.structure) || 'una estructura muy simple'}${analysis!.colors.length ? `, colores ${analysis!.colors.slice(0, 4).join(', ')}` : ''}${analysis!.fonts.length ? ` y letra ${analysis!.fonts[0]}` : ''}. La tuya tendría: ${proposal!.sections.join('; ')}. ¿Se la encargo a tu IA para que la construya?`,
        };
      }
      if (args.hacer === 'construir') return iaTools.find(({ name }) => name === 'encargar_ia')!.run({ encargo: webOrder(ctx, args.url) }, context);
      const { webs } = ideasCView(ctx);
      return { result: { webs: webs.map(({ url, goal }) => ({ url, para: goal })) }, done: webs.length ? `Webs miradas: ${webs.map(({ url }) => url).join(', ')}.` : 'Todavía no hemos mirado ninguna. Pásame la dirección de una que te guste.' };
    },
  },
  {
    name: 'novedades_locales',
    description:
      'Novedades cerca de él, cada una con su fuente y su fecha: cortes, avisos, planes gratis y sitios nuevos para comer. zona: de dónde las quiere; desde entonces las miras tú sola cada día. buscar: ahora mismo. fuente: añade el RSS de un sitio que él lea (nombre y dirección). ver: las últimas, lo urgente primero.',
    status: 'Mirando tu barrio',
    theirs: () => true,
    when: (ctx) => mentions(ctx, /novedades.*(?:cerca|barrio|local)|que hay cerca|planes gratis|restaurantes nuevos|cortes.*(?:calle|agua|luz)|que pasa en mi/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['zona', 'buscar', 'fuente', 'ver'] }, zona: text(80), fuente: text(80), url: text(600) },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'fuente') {
        const source = await addLocalSource(ctx, { name: String(args.fuente ?? ''), url: String(args.url ?? '') });
        return { result: { fuente: source.name }, done: `${source.name} añadida: la miro cada día.` };
      }
      if (args.hacer !== 'ver') await searchLocal(ctx, args.zona);
      const { items, area } = ideasCView(ctx).local;
      return {
        result: { zona: area, novedades: items.slice(0, 12).map((item) => ({ tipo: item.kind, titulo: item.title, fuente: item.source, dia: item.day, url: item.url })) },
        cards: items.slice(0, 5).flatMap(({ title, source, url }): Card[] => (url ? [{ kind: 'link', label: title, href: url, hint: source }] : [])),
        done: items.length ? items.slice(0, 5).map(localItemText).join('\n') : area ? `Nada nuevo por ${area} con su fuente.` : 'Dime tu pueblo o tu barrio y miro cada día qué hay de nuevo.',
      };
    },
  },
  {
    name: 'tour_capacidades',
    description:
      'Tour animado de capacidades: recorrido por lo que Helen sabe hacer, con su cara y su voz en Control. empezar: desde el principio. siguiente/anterior: mueve el paso y dice lo que toca. ver: en qué paso va. El recorrido se ve en Control, en Ideas, con la cara animada y la voz de siempre.',
    status: 'Empezando el tour',
    when: (ctx) => mentions(ctx, /tour|que sabes hacer|ensename.*(?:puedes|capacidades)|recorrido/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['empezar', 'siguiente', 'anterior', 'ver'] } },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      const before = ideasCView(ctx).tour.progress?.step ?? 0;
      const step = args.hacer === 'empezar' ? 0 : args.hacer === 'siguiente' ? before + 1 : args.hacer === 'anterior' ? before - 1 : before;
      const progress = args.hacer === 'ver' ? { step: before } : await setTourStep(ctx, step);
      const current = TOUR_STEPS[progress.step]!;
      return {
        result: { paso: progress.step + 1, de: TOUR_STEPS.length, titulo: current.title, cara: current.face, seccion: current.section },
        done: `${current.say} Paso ${progress.step + 1} de ${TOUR_STEPS.length}: ${current.title}. El recorrido animado está en Control, en Ideas.`,
      };
    },
  },
];
