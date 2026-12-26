/**
 * Ideas C by voice and chat (lote 9): daily crossword and personality quiz,
 * recurring topic podcast, selfie and Christmas games, generated videos, year
 * in Instagram, rearrangeable room, cloning a web he likes, local news with
 * sources, and the animated tour. Where Ellen has no model or account the flow
 * ends in an order in Helen's queue with his yes first; photos are never
 * uploaded to a third party, and publishing, building or spending never
 * happens by herself.
 */
import {
  CHRISTMAS_GAMES,
  localItemText,
  QUIZ_PROFILES,
  quizText,
  roomText,
  SELFIE_GAMES,
  TOUR_STEPS,
  VIDEO_TEMPLATES,
  yearProposal,
} from '../../lib/ideasC.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import {
  addEpisode,
  addFurniture,
  addLocalItems,
  addLocalSource,
  addPodcastShow,
  analyzeWeb,
  answerCrossword,
  answerQuiz,
  createOrder,
  delegateCreation,
  delegateLocalSearch,
  delegateRoomPhoto,
  delegateWebAnalysis,
  delegateWebBuild,
  delegateYearGather,
  delegateYearPublish,
  discardCreation,
  ideasCView,
  makeCrosswordView,
  makeEpisode,
  markCreationPublished,
  markEpisodeListened,
  moveFurniture,
  podcastRssOf,
  recordCreationResult,
  revealCrossword,
  saveRoom,
  saveWebClone,
  saveYear,
  setLocalArea,
  setPodcastStatus,
  setTourStep,
} from '../ideasC.ts';
import { ToolError, type HelenTool } from '../tool.ts';

const text = (max = 300) => ({ type: 'string', maxLength: max });
const listOf = (max = 120) => ({ type: 'array', items: text(max), maxItems: 20 });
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
      'Crucigrama diario temático generado por Ellen con su banco de palabras (cocina, espacio, música, naturaleza, deporte, tecnología). ver: el de hoy con sus pistas y cómo va (sin soluciones). responder: sus palabras por número y dirección, por ejemplo {"h1":"luna","v2":"sol"}; dice cuáles están bien y si lo ha terminado, con su racha. tema: otro tema para hoy. solucion: solo si la pide expresamente. Jugable también en Control, en Ideas.',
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
      'Pódcast recurrente de un tema, con guion desde noticias con fuente y leído con la voz de Ellen. crear: tema, cada cuántos días, minutos y fuentes si las nombra. episodio: prepara el guion de hoy desde sus noticias con fuente o desde piezas que traigas (titular, resumen, fuente, url, día); sin piezas con fuente se lo encarga a Helen, nunca se lo inventa. traer: un episodio que Helen o él trae, con guion y audio solo si es real. rss: su RSS propio. escuchado/pausar/reanudar/ver: estado. El audio es su voz en pantalla; no finge ficheros.',
    status: 'Preparando el pódcast',
    when: (ctx) => mentions(ctx, /podcast|pódcast/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'episodio', 'traer', 'rss', 'escuchado', 'pausar', 'reanudar', 'ver'] },
        tema: text(80),
        titulo: text(80),
        cada_dias: { type: 'integer', minimum: 1, maximum: 90 },
        minutos: { type: 'integer', minimum: 1, maximum: 60 },
        fuentes: listOf(120),
        piezas: piecesSchema,
        guion: listOf(600),
        audio_url: text(600),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'crear') {
        const show = await addPodcastShow(ctx, { topic: String(args.tema ?? ''), title: args.titulo, cadenceDays: args.cada_dias, minutes: args.minutos, sources: args.fuentes });
        return {
          result: { podcast: show },
          done: `Pódcast creado: «${show.title}», de ${show.topic}, cada ${show.cadenceDays} días y unos ${show.minutes} minutos. Pídeme el primer episodio y te preparo el guion con noticias con fuente.`,
        };
      }
      if (args.hacer === 'episodio') {
        const made = await makeEpisode(ctx, args.tema, piecesOf(args.piezas));
        if (!made.episode) return { result: { encargado: true }, done: made.delegated };
        return {
          result: { episodio: made.episode.title, fuentes: made.episode.sources, guion: made.episode.script },
          done: `Episodio listo: ${made.episode.title}, con ${made.episode.sources.length} piezas con fuente. Está en Control, en Ideas, para escucharlo con mi voz.`,
        };
      }
      if (args.hacer === 'traer') {
        const episode = await addEpisode(ctx, { show: args.tema, title: args.titulo, script: args.guion ?? [], sources: piecesOf(args.piezas), audioUrl: args.audio_url });
        return { result: { episodio: episode.id }, done: `Episodio guardado: ${episode.title}${episode.audioUrl ? ', con su audio' : ', en guion para mi voz'}.` };
      }
      if (args.hacer === 'rss') {
        const { show, rss } = podcastRssOf(ctx, args.tema);
        return { result: { rss }, done: `RSS de «${show.title}» generado con ${ideasCView(ctx).podcast.episodes.filter(({ showId }) => showId === show.id).length} episodios. Los que no tienen audio viajan en guion y lo dicen; no finjo ficheros.` };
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
          ? `Tus pódcasts: ${view.podcast.shows.map((show) => `«${show.title}» (${show.topic}, cada ${show.cadenceDays} días, ${show.status}, siguiente el ${show.nextDay})`).join('; ')}.`
          : 'Sin pódcast todavía. Dime un tema y cada cuánto lo quieres.',
      };
    },
  },
];

const creationParams = (templates: string[]) => ({
  type: 'object',
  properties: {
    hacer: { type: 'string', enum: ['plantillas', 'crear', 'galeria', 'resultado', 'descartar', 'publicado'] },
    plantilla: { type: 'string', enum: templates },
    titulo: text(120),
    que: text(600),
    entrada: text(500),
    encargo: text(120),
    resultado_url: text(600),
    resultado_nota: text(400),
  },
  required: ['hacer'],
});

async function creationRun(
  kind: 'juego_selfie' | 'juego_navidad' | 'video',
  okTool: string,
  args: Record<string, any>,
  context: Parameters<HelenTool['run']>[1],
) {
  const ctx = own(context);
  const templates = kind === 'video' ? VIDEO_TEMPLATES : kind === 'juego_navidad' ? CHRISTMAS_GAMES : SELFIE_GAMES;
  if (args.hacer === 'plantillas')
    return {
      result: { plantillas: templates.map(({ id, name, needs, note }) => ({ id, nombre: name, necesita: needs, nota: note })) },
      done: `Plantillas: ${templates.map(({ name }) => name).join(', ')}. Dime cuál y dónde está tu ${kind === 'video' ? 'foto o vídeo' : 'foto'}.`,
    };
  if (args.hacer === 'galeria') {
    const orders = ideasCView(ctx).creations.filter((order) => order.kind === kind || (kind !== 'video' && order.kind !== 'video' && order.kind !== 'instagram' && order.kind !== 'web' && order.kind !== 'habitacion_foto'));
    return {
      result: { galeria: orders.map(({ id, title, status, resultUrl, resultNote }) => ({ id, titulo: title, estado: status, url: resultUrl, nota: resultNote })) },
      done: orders.length
        ? `Tu galería: ${orders.slice(0, 6).map((order) => `«${order.title}» (${order.status})`).join('; ')}.`
        : 'Galería vacía todavía. Elige una plantilla y lo encargamos.',
    };
  }
  if (args.hacer === 'resultado') {
    const order = await recordCreationResult(ctx, args.encargo, { url: args.resultado_url, note: args.resultado_nota });
    return { result: { encargo: order.id, estado: order.status }, done: `«${order.title}» queda listo en tu galería.` };
  }
  if (args.hacer === 'descartar') {
    const order = await discardCreation(ctx, args.encargo);
    return { result: { encargo: order.id }, done: `«${order.title}» descartado.` };
  }
  if (args.hacer === 'publicado') {
    const order = await markCreationPublished(ctx, args.encargo);
    return { result: { encargo: order.id }, done: `Apuntado como publicado por ti: «${order.title}».` };
  }
  const order = await createOrder(ctx, {
    kind,
    template: args.plantilla,
    title: args.titulo,
    prompt: args.que,
    inputRef: args.entrada,
    inputKind: args.plantilla === 'tomas_falsas' || args.plantilla === 'rehacer' ? 'video' : 'foto',
  });
  return {
    result: { encargo: order.id, falta_su_si: true },
    ask: {
      question: `¿Encargo «${order.title}» a Helen${order.inputRef ? ' usando tu foto/vídeo solo para esto' : ''}?`,
      detail:
        'Ellen no tiene modelo para generarlo: lo hace Helen. Tu foto no se sube a ningún tercero sin tu sí expreso nombrando el servicio; si el generador lo exige o cuesta dinero, te lo dice antes. Nada se publica.',
      confirm: 'Sí, encarga',
      cancel: 'No',
      run: { tool: okTool, args: { encargo: order.id } },
    },
  };
}

ideasCTools.push(
  {
    name: 'juego_selfie',
    description:
      'Juego con selfie y juego navideño, por encargo a Helen con su sí. plantillas: personaje, portada inventada, otra época, superpoder; navideños: postal, elfo, dentro del árbol, villancico. crear: plantilla, qué quiere y dónde está su foto (móvil, Drive o enlace suyo); pide su sí antes de encargarlo. galeria/resultado/descartar/publicado: estado y resultados. Su foto solo con su sí y nunca subida a terceros; Ellen no tiene modelo de imagen y no finge el resultado.',
    status: 'Preparando el juego',
    when: (ctx) => mentions(ctx, /selfie|juego.*foto|foto.*juego|postal navid|elfo|villancico|portada.*revista|superpoder/),
    parameters: creationParams([...SELFIE_GAMES, ...CHRISTMAS_GAMES].map(({ id }) => id)),
    run: (args, context) =>
      creationRun(
        CHRISTMAS_GAMES.some(({ id }) => id === args.plantilla) ? 'juego_navidad' : 'juego_selfie',
        'juego_selfie_ok',
        args,
        context,
      ),
  },
  {
    name: 'juego_selfie_ok',
    description: 'Encarga el juego con selfie que él aprobó a Helen, con su consentimiento para la foto.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { encargo: text(120) }, required: ['encargo'] },
    async run({ encargo }: { encargo: string }, context) {
      const out = await delegateCreation(own(context), encargo, true);
      return { result: { encargo: out.order.id, estado: out.order.status }, done: out.done };
    },
  },
  {
    name: 'video_generado',
    description:
      'Vídeos generados por encargo a Helen con su sí: baile, ventisca, película casera años 90, tomas falsas, ballet, regalo, rave y rehacer un vídeo. plantillas: la lista con qué necesita cada una. crear: plantilla, qué quiere y dónde está su foto o vídeo; pide su sí antes de encargarlo. galeria/resultado/descartar/publicado: estado. Solo vídeos suyos o con permiso, sin música ni coreografías con derechos; Ellen no tiene modelo de vídeo y no finge el resultado ni publica nada.',
    status: 'Preparando el vídeo',
    when: (ctx) => mentions(ctx, /video.*(?:bail|ventisca|ballet|rave|regalo|tomas falsas|anos 90|rehacer)|bailando en un video|pelicula casera/),
    parameters: creationParams(VIDEO_TEMPLATES.map(({ id }) => id)),
    run: (args, context) => creationRun('video', 'video_generado_ok', args, context),
  },
  {
    name: 'video_generado_ok',
    description: 'Encarga el vídeo generado que él aprobó a Helen, con su consentimiento para la foto o el vídeo.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { encargo: text(120) }, required: ['encargo'] },
    async run({ encargo }: { encargo: string }, context) {
      const out = await delegateCreation(own(context), encargo, true);
      return { result: { encargo: out.order.id, estado: out.order.status }, done: out.done };
    },
  },
  {
    name: 'resumen_instagram',
    description:
      'Resumen del año en Instagram. datos: lo que él aporta o Helen contó (año, cuenta, publicaciones, reels, historias, seguidores, momentos, temas, meses); solo datos contados, lo que falta se dice. reunir: encarga a Helen reunirlo con sus conectores. propuesta: diapositivas y texto listos, con lo que falta. publicar: pide su sí y solo entonces va a Helen con el texto exacto; Ellen nunca publica sola. publicado: apuntar que ya está.',
    status: 'Resumiendo tu año',
    when: (ctx) => mentions(ctx, /resumen.*instagram|instagram.*(?:ano|año)|mi ano en instagram/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['datos', 'reunir', 'propuesta', 'publicar', 'publicado'] },
        ano: { type: 'integer', minimum: 2000, maximum: 2100 },
        cuenta: text(60),
        publicaciones: { type: 'integer', minimum: 0 },
        reels: { type: 'integer', minimum: 0 },
        historias: { type: 'integer', minimum: 0 },
        seguidores_inicio: { type: 'integer', minimum: 0 },
        seguidores_fin: { type: 'integer', minimum: 0 },
        momentos: listOf(120),
        temas: listOf(60),
        de_helen: { type: 'boolean' },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'datos') {
        const summary = await saveYear(ctx, {
          year: args.ano,
          account: args.cuenta,
          posts: args.publicaciones,
          reels: args.reels,
          stories: args.historias,
          followersStart: args.seguidores_inicio,
          followersEnd: args.seguidores_fin,
          topMoments: args.momentos,
          themes: args.temas,
          from: args.de_helen ? 'helen' : 'el',
        });
        const proposal = yearProposal(summary);
        return {
          result: { resumen: summary, falta: proposal.missing },
          done: proposal.missing.length
            ? `Datos guardados. Para la propuesta falta: ${proposal.missing.join('; ')}.`
            : 'Datos guardados y propuesta lista. Pídemela y te la enseño antes de publicar nada.',
        };
      }
      if (args.hacer === 'reunir') return { result: { encargado: true }, done: await delegateYearGather(ctx, args.cuenta, args.ano) };
      if (args.hacer === 'publicado') {
        const order = ideasCView(ctx).creations.find(({ kind }) => kind === 'instagram');
        if (order) await markCreationPublished(ctx, order.id);
        return { result: { publicado: true }, done: 'Apuntado como publicado por ti.' };
      }
      const summary = ideasCView(ctx).year?.summary;
      if (!summary) throw new ToolError('Sin resumen todavía: tráeme los datos o se los encargo a Helen con «reunir».');
      const proposal = yearProposal(summary);
      if (args.hacer === 'propuesta')
        return {
          result: { diapositivas: proposal.slides, texto: proposal.caption, falta: proposal.missing },
          done: proposal.missing.length
            ? `Propuesta a medias: falta ${proposal.missing.join('; ')}. Lo que hay: ${proposal.slides.join(' · ')}`
            : `Propuesta lista. Diapositivas: ${proposal.slides.join(' · ')} Texto: ${proposal.caption} Publicar solo con tu sí.`,
        };
      if (proposal.missing.length) throw new ToolError(`Antes de publicar falta: ${proposal.missing.join('; ')}.`);
      return {
        result: { propuesta: proposal, falta_su_si: true },
        ask: {
          question: `¿Publico tu resumen de ${summary.year} en Instagram con este texto exacto?`,
          detail: `${proposal.caption}\nLo publica Helen con tu sí; Ellen nunca publica sola.`,
          confirm: 'Sí, publica',
          cancel: 'No',
          run: { tool: 'resumen_instagram_ok', args: {} },
        },
      };
    },
  },
  {
    name: 'resumen_instagram_ok',
    description: 'Publica el resumen de Instagram que él aprobó, delegando en Helen con el texto exacto.',
    approvedOnly: true,
    parameters: { type: 'object', properties: {} },
    async run(_args: Record<string, never>, context) {
      const out = await delegateYearPublish(own(context));
      return { result: { encargo: out.order.id }, done: out.done };
    },
  },
  {
    name: 'habitacion_3d',
    description:
      'Habitación reordenable: foto suya si la da, plano 2D y vista 3D simple en Control con muebles movibles. crear: nombre, ancho y fondo en metros, foto y su sí. anadir: mueble (cama, sofa, mesa, escritorio, silla, armario, estanteria, tv, lampara, planta, alfombra, comoda). mover/girar/quitar: por nombre o id, en metros. ver: plano en palabras y avisos de solape. foto: pide su sí y encarga a Helen la foto del nuevo diseño; su foto no se sube a terceros.',
    status: 'Midiendo la habitación',
    when: (ctx) => mentions(ctx, /habitacion.*(?:3d|reorden|muebles|foto)|reordenar.*habitacion|plano de mi (?:cuarto|habitacion|salon)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'anadir', 'mover', 'girar', 'quitar', 'ver', 'foto'] },
        habitacion: text(80),
        ancho_m: { type: 'number', minimum: 1, maximum: 30 },
        fondo_m: { type: 'number', minimum: 1, maximum: 30 },
        foto: text(500),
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
        const plan = await saveRoom(ctx, { name: String(args.habitacion ?? ''), widthM: Number(args.ancho_m), depthM: Number(args.fondo_m), photoRef: args.foto, consent: Boolean(args.foto) });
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
          ...(args.hacer === 'girar' ? { rot: 90 as const } : {}),
          ...(args.hacer === 'quitar' ? { remove: true } : {}),
        });
        return { result: { habitacion: plan.id, muebles: plan.furniture }, done: roomText(plan) };
      }
      if (args.hacer === 'foto') {
        const room = ideasCView(ctx).rooms.find(({ plan }) => !args.habitacion || plan.id === args.habitacion || plan.name.toLowerCase().includes(String(args.habitacion).toLowerCase()));
        if (!room) throw new ToolError('Sin habitación todavía. Dime el nombre y cuánto mide.');
        return {
          result: { habitacion: room.plan.id, falta_su_si: true },
          ask: {
            question: `¿Encargo a Helen la foto del nuevo diseño de «${room.plan.name}»?`,
            detail: `${room.text} Tu foto de la habitación solo se usa para esto y no se sube a terceros sin tu sí nombrando el servicio.`,
            confirm: 'Sí, encarga',
            cancel: 'No',
            run: { tool: 'habitacion_3d_ok', args: { habitacion: room.plan.id } },
          },
        };
      }
      const view = ideasCView(ctx);
      return {
        result: { habitaciones: view.rooms.map(({ plan, warnings, text: words }) => ({ id: plan.id, nombre: plan.name, avisos: warnings, plano: words })) },
        done: view.rooms.length ? view.rooms.map(({ text: words, warnings }) => `${words}${warnings.length ? ` Ojo: ${warnings.join(' ')}` : ''}`).join('\n') : 'Sin habitación todavía. Dime el nombre y cuánto mide.',
      };
    },
  },
  {
    name: 'habitacion_3d_ok',
    description: 'Encarga a Helen la foto del nuevo diseño que él aprobó.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { habitacion: text(120) }, required: ['habitacion'] },
    async run({ habitacion }: { habitacion: string }, context) {
      const out = await delegateRoomPhoto(own(context), habitacion, true);
      return { result: { encargo: out.order.id }, done: out.done };
    },
  },
);

ideasCTools.push(
  {
    name: 'clonar_web',
    description:
      'Clonar una web que le gusta como versión propia. guardar: dirección pública https y para qué la quiere. analizar: con el HTML que traiga él o Helen (estructura, paleta, tipografías; Ellen no descarga webs ajenas sola). analizar_helen: encarga el análisis a Helen. propuesta: su versión propia, sin copiar código, textos, imágenes ni marcas. construir: pide su sí y lo deja como encargo en rama para Helen; nunca despliega ni publica sola.',
    status: 'Mirando esa web',
    when: (ctx) => mentions(ctx, /clonar.*web|web que me gusta|una web como|version propia de.*web|hazme una web/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'analizar', 'analizar_helen', 'propuesta', 'construir', 'ver'] },
        url: text(1000),
        para_que: text(160),
        html: text(200000),
        web: text(120),
        de_helen: { type: 'boolean' },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'guardar') {
        const clone = await saveWebClone(ctx, { url: String(args.url ?? ''), goal: args.para_que });
        return {
          result: { web: clone.id, url: clone.url },
          done: `Web guardada: ${clone.url}. Puedo analizar el HTML que me pegues o encargárselo a Helen; la versión será propia, sin copiar código, textos ni marcas.`,
        };
      }
      if (args.hacer === 'analizar') {
        const clone = await analyzeWeb(ctx, args.web, String(args.html ?? ''), args.de_helen ? 'helen' : 'el');
        return {
          result: { analisis: clone.analysis, propuesta: clone.proposal },
          done: `Análisis: estructura ${clone.analysis!.structure.join(', ') || 'sin marcas claras'}; colores ${clone.analysis!.colors.join(', ') || 'sin colores claros'}; tipografías ${clone.analysis!.fonts.join(', ') || 'sin decir'}. Propuesta propia: ${clone.proposal!.sections.join('; ')}.`,
        };
      }
      if (args.hacer === 'analizar_helen') {
        const clone = await delegateWebAnalysis(ctx, args.web);
        return { result: { web: clone.id, estado: clone.status }, done: `Análisis de ${clone.url} encargado a Helen: estructura y estilo, sin copiar nada. Volverá como propuesta.` };
      }
      const view = ideasCView(ctx);
      const clone = args.web ? view.webs.find(({ id }) => id === args.web) : view.webs[0];
      if (!clone) throw new ToolError('Sin web guardada todavía. Pégame la dirección que te gusta.');
      if (args.hacer === 'propuesta')
        return {
          result: { propuesta: clone.proposal, analisis: clone.analysis },
          done: clone.proposal
            ? `Tu versión propia: ${clone.proposal.name}. Secciones: ${clone.proposal.sections.join('; ')}. Paleta: ${clone.proposal.palette.join(', ')}. ${clone.proposal.notes.join(' ')}`
            : 'Sin propuesta todavía: analiza el HTML o se lo encargo a Helen.',
        };
      if (args.hacer === 'construir')
        return {
          result: { web: clone.id, falta_su_si: true },
          ask: {
            question: `¿Encargo a Helen construir tu versión propia inspirada en ${clone.url}, en una rama para que la revises?`,
            detail: 'Sin copiar código, textos, imágenes ni marcas de la original. No se despliega ni se publica sin tu sí.',
            confirm: 'Sí, construye',
            cancel: 'No',
            run: { tool: 'clonar_web_ok', args: { web: clone.id } },
          },
        };
      return {
        result: { webs: view.webs.map(({ id, url, status }) => ({ id, url, estado: status })) },
        done: view.webs.length ? `Webs guardadas: ${view.webs.map((one) => `${one.url} (${one.status})`).join('; ')}.` : 'Sin webs guardadas todavía.',
      };
    },
  },
  {
    name: 'clonar_web_ok',
    description: 'Encarga a Helen construir la versión propia que él aprobó, en una rama.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { web: text(120) }, required: ['web'] },
    async run({ web }: { web: string }, context) {
      const clone = await delegateWebBuild(own(context), web);
      return { result: { web: clone.id, estado: clone.status }, done: 'Versión propia encargada a Helen en una rama para que la revises. Nada se despliega sin tu sí.' };
    },
  },
  {
    name: 'novedades_locales',
    description:
      'Novedades cerca de ti con fuentes: restaurantes, planes gratis, cortes y alertas. zona: de dónde quiere novedades. fuente: configura una fuente con su dirección pública, sin credenciales. buscar: encarga a Helen buscar en sus fuentes o en fuentes públicas. traer: novedades que él o Helen trae, cada una con título, detalle, fuente, enlace, fecha y fecha del plan o corte; sin fuente y fecha no se apunta. ver: lo último, alertas y cortes primero, cada novedad con su fuente y su fecha.',
    status: 'Mirando tu barrio',
    when: (ctx) => mentions(ctx, /novedades.*(?:cerca|barrio|local)|que hay cerca|planes gratis|restaurantes nuevos|cortes.*(?:calle|agua|luz)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['zona', 'fuente', 'buscar', 'traer', 'ver'] },
        zona: text(80),
        fuente: text(80),
        url: text(600),
        tipo: { type: 'string', enum: ['restaurante', 'plan_gratis', 'corte', 'alerta', 'otro', 'todo'] },
        novedades: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              tipo: { type: 'string', enum: ['restaurante', 'plan_gratis', 'corte', 'alerta', 'otro'] },
              titulo: text(160),
              detalle: text(400),
              fuente: text(80),
              url: text(600),
              dia: text(10),
              dia_plan: text(10),
              zona: text(80),
            },
            required: ['titulo', 'fuente', 'dia'],
          },
        },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'zona') {
        const area = await setLocalArea(ctx, String(args.zona ?? ''));
        return { result: { zona: area }, done: `Novedades de ${area}. Pídeme buscar y se lo encargo a Helen con tus fuentes.` };
      }
      if (args.hacer === 'fuente') {
        const source = await addLocalSource(ctx, { name: String(args.fuente ?? ''), kind: args.tipo ?? 'todo', url: args.url, area: args.zona });
        return { result: { fuente: source }, done: `Fuente local guardada: ${source.name}. La usaré al encargar novedades a Helen.` };
      }
      if (args.hacer === 'buscar')
        return { result: { encargado: true }, done: await delegateLocalSearch(ctx, args.zona, args.tipo && args.tipo !== 'todo' ? [args.tipo] : undefined) };
      if (args.hacer === 'traer') {
        const items = await addLocalItems(
          ctx,
          (args.novedades ?? []).map((item: any) => ({
            kind: item.tipo,
            title: item.titulo,
            detail: item.detalle,
            source: item.fuente,
            url: item.url,
            day: item.dia,
            eventDay: item.dia_plan,
            area: item.zona,
          })),
          'helen',
        );
        return {
          result: { novedades: items.map((item) => ({ titulo: item.title, fuente: item.source, dia: item.day })) },
          done: items.length ? items.slice(0, 5).map(localItemText).join('\n') : 'Sin novedades vigentes con fuente y fecha.',
        };
      }
      const view = ideasCView(ctx);
      return {
        result: {
          zona: view.local.area,
          fuentes: view.local.sources,
          novedades: view.local.items.map((item) => ({ tipo: item.kind, titulo: item.title, fuente: item.source, dia: item.day, url: item.url })),
        },
        done: view.local.items.length
          ? view.local.items.slice(0, 6).map(localItemText).join('\n')
          : `Sin novedades con fuente todavía${view.local.area ? ` de ${view.local.area}` : ''}. Dime tu zona o una fuente y se lo encargo a Helen.`,
      };
    },
  },
  {
    name: 'tour_capacidades',
    description:
      'Tour animado de capacidades: recorrido por lo que Ellen sabe hacer, con su cara y su voz en Control. empezar: desde el principio. siguiente/anterior: mueve el paso y dice lo que toca. ver: en qué paso va. El recorrido se ve en Control, en Ideas, con la cara animada y la voz de siempre.',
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
);
