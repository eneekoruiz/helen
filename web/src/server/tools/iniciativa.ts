/** Phase 6 tools: initiative (10–14, 30, 34, 49–52, 54) and recurring tasks for another AI (102). */
import { own } from '../context.ts';
import {
  activityOf,
  addNeverAsk,
  addRecurring,
  addSourceWatch,
  decideFactProposal,
  iniciativaView,
  ownerCallReady,
  readIniciativa,
  requestOwnerCall,
  reviewFacts,
  revokeNeverAsk,
  setRecurring,
  silenced,
  stopActivity,
} from '../iniciativa.ts';
import { permissionsWords } from '../../lib/iniciativa.ts';
import { ToolError, type HelenTool } from '../tool.ts';

interface Args {
  hacer:
    | 'actividad'
    | 'parar'
    | 'vigilar_fuente'
    | 'ver_fuentes'
    | 'no_preguntes'
    | 'ver_reglas'
    | 'revocar_regla'
    | 'revisar_hechos'
    | 'decidir_hecho'
    | 'llamarme'
    | 'nota_voz';
  cual?: string;
  nombre?: string;
  url?: string;
  tipo_fuente?: 'pagina' | 'texto' | 'json' | 'rss';
  selector?: string;
  cada_horas?: number;
  tema?: string;
  respuesta?: string;
  decision?: 'aceptada' | 'descartada' | 'sigue';
  motivo?: string;
  texto?: string;
}

export const iniciativaTools: HelenTool[] = [
  {
    name: 'iniciativa',
    description:
      'Lo que Ellen hace por iniciativa propia: qué está haciendo ahora y pararlo (12), vigilar fuentes genéricas —página, texto, JSON o RSS— avisando solo si cambian (13), «esto no me lo preguntes más» revocable (52), revisar hechos que quizá ya no sirven, solo como propuesta (34), llamarle por voz con su sí y bloqueo claro si falta número o proveedor (14), y notas de voz convertidas en tareas o recuerdos (30). Los recordatorios por tema van en cuando_pase (49) y las deudas en finanzas (50), con recordatorio amable automático.',
    status: 'Mirando mi iniciativa',
    when: (ctx) =>
      /actividad|que estas haciendo|qué estás haciendo|para eso|vigila|fuente|rss|json|no me preguntes|preguntes mas|preguntes más|revoca|olvid|ya no sirve|llamame|llámame|nota de voz|patron|patrón/i.test(ctx.said) ||
      readIniciativa(ctx.docs).proposals.some((p) => p.status === 'pendiente'),
    parameters: {
      type: 'object',
      properties: {
        hacer: {
          type: 'string',
          enum: ['actividad', 'parar', 'vigilar_fuente', 'ver_fuentes', 'no_preguntes', 'ver_reglas', 'revocar_regla', 'revisar_hechos', 'decidir_hecho', 'llamarme', 'nota_voz'],
        },
        cual: { type: 'string', description: 'Id o nombre de lo que parar, revocar o decidir' },
        nombre: { type: 'string', maxLength: 120 },
        url: { type: 'string', maxLength: 1000 },
        tipo_fuente: { type: 'string', enum: ['pagina', 'texto', 'json', 'rss'] },
        selector: { type: 'string', maxLength: 200, description: 'Líneas con esto, o ruta JSON tipo datos.precio' },
        cada_horas: { type: 'integer', minimum: 1, maximum: 168 },
        tema: { type: 'string', maxLength: 200, description: 'La pregunta o tema que no se pregunta más' },
        respuesta: { type: 'string', maxLength: 200, description: 'Lo que debe asumir en vez de preguntar' },
        decision: { type: 'string', enum: ['aceptada', 'descartada', 'sigue'] },
        motivo: { type: 'string', maxLength: 300, description: 'Para qué llamarle' },
        texto: { type: 'string', maxLength: 2000, description: 'Transcripción de la nota de voz' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      switch (args.hacer) {
        case 'actividad':
          return { result: { haciendo_ahora: activityOf(ctx) } };
        case 'parar': {
          if (!args.cual) throw new ToolError('Falta qué parar: mira antes la actividad.');
          const item = activityOf(ctx).find((one) => one.id === args.cual || one.title.toLowerCase().includes(args.cual!.toLowerCase()));
          if (!item) throw new ToolError('Eso ya no está en marcha.');
          return { result: { parado: await stopActivity(ctx, item.id) } };
        }
        case 'vigilar_fuente': {
          if (!args.url) throw new ToolError('Hace falta el enlace de la fuente: no lo inventes.');
          const watch = await addSourceWatch(ctx, {
            name: args.nombre ?? args.url,
            kind: args.tipo_fuente ?? 'pagina',
            url: args.url,
            selector: args.selector,
            everyHours: args.cada_horas,
          });
          return { result: { vigilando: watch.name, tipo: watch.kind, cada_horas: watch.everyHours, ahora: watch.last ?? 'sin leer todavía', aviso: 'solo si cambia' } };
        }
        case 'ver_fuentes':
          return { result: { fuentes: readIniciativa(ctx.docs).watches.map((w) => ({ nombre: w.name, tipo: w.kind, encendida: w.on, ultimo: w.last ?? 'sin mirar', cambio: w.changedAt })) } };
        case 'no_preguntes': {
          const rule = await addNeverAsk(ctx, args.tema ?? args.cual ?? '', args.respuesta);
          return { result: { regla: rule.topic, asume: rule.answer ?? 'no preguntar', revocable: true } };
        }
        case 'ver_reglas':
          return { result: { reglas: iniciativaView(ctx).neverAsk.map((r) => ({ tema: r.topic, asume: r.answer })) } };
        case 'revocar_regla': {
          const rule = await revokeNeverAsk(ctx, args.cual ?? args.tema ?? '');
          return { result: { revocada: rule.topic, nota: 'vuelvo a preguntártelo cuando toque' } };
        }
        case 'revisar_hechos': {
          const proposals = await reviewFacts(ctx, true);
          return {
            result: {
              propuestas: proposals.map((p) => ({ id: p.id, hecho: p.text, por_que: p.reason, importante: p.important })),
              nota: 'Nada se borra sin tu sí; lo importante, menos todavía.',
            },
          };
        }
        case 'decidir_hecho': {
          if (!args.cual || !args.decision) throw new ToolError('Falta cuál y si se olvida, se descarta la propuesta o sigue.');
          const proposal = await decideFactProposal(ctx, args.cual, args.decision);
          return { result: { hecho: proposal.text, decision: proposal.status } };
        }
        case 'llamarme': {
          const ready = ownerCallReady();
          const reason = args.motivo ?? args.texto ?? 'lo que me has pedido';
          if (!ready.ready) {
            const call = await requestOwnerCall(ctx, reason, true);
            return { result: { llamada: 'bloqueada', falta: call.blocked, alternativa: 'te lo digo por Telegram' } };
          }
          return {
            result: { falta_su_si: 'llamarle por voz' },
            ask: {
              question: '¿Te llamo por voz ahora?',
              detail: `Motivo: ${reason}. La llamada gasta del proveedor, así que va con tu sí de este momento.`,
              confirm: 'Sí, llámame',
              cancel: 'No, por escrito',
              run: { tool: 'iniciativa_ok', args: { hacer: 'llamarme', motivo: reason } },
              minutes: 30,
            },
          };
        }
        case 'nota_voz': {
          // Point 30: the transcript becomes tasks/memories through the normal tools, never silently.
          const text = (args.texto ?? ctx.said).trim();
          if (!text) throw new ToolError('No he oído la nota: mándala otra vez.');
          const silencedRule = silenced(ctx, text);
          return {
            result: {
              transcripcion: text.slice(0, 1000),
              siguiente: 'Apunta con apuntar lo que sea tarea y guarda con memoria lo que sea recuerdo; si algo no está claro, pregúntaselo en vez de inventarlo.',
              ...(silencedRule ? { regla_no_preguntar: silencedRule.topic } : {}),
            },
          };
        }
      }
    },
  },
  {
    name: 'iniciativa_ok',
    description: 'La llamada a Eneko que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['llamarme'] }, motivo: { type: 'string' } }, required: ['hacer'] },
    async run({ motivo }: { motivo?: string }, context) {
      const call = await requestOwnerCall(own(context), motivo ?? 'lo confirmado', true);
      return { result: { llamada: call.status, ...(call.blocked ? { falta: call.blocked } : {}) } };
    },
  },
  {
    name: 'tarea_periodica',
    description:
      'Tareas periódicas encargadas a otra IA (102): qué, cuándo, en qué ordenador, a qué agente (claude, codex, antigravity o helen por su cola) y con qué permisos fijados al crear. Si el ordenador está apagado o no cabe la cuota, la ejecución espera sin perderse ni repetirse. Crear una necesita su sí, porque gasta cuota sola a su hora.',
    status: 'Preparando la tarea periódica',
    when: (ctx) => /periodic|periódica|cada (dia|día|semana|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo)|tarea.*(claude|codex|helen|ia)|encarg.*periodic/i.test(ctx.said) || readIniciativa(ctx.docs).recurring.length > 0,
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'ver', 'apagar', 'encender'] },
        cual: { type: 'string' },
        nombre: { type: 'string', maxLength: 120 },
        que: { type: 'string', maxLength: 1900 },
        agente: { type: 'string', enum: ['claude', 'codex', 'antigravity', 'helen'] },
        equipo: { type: 'string', description: 'Ordenador fijo, solo si lo nombra' },
        proyecto: { type: 'string' },
        hora: { type: 'string', description: 'HH:MM local' },
        dias: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 }, description: '1 lunes … 7 domingo; vacío, cada día' },
        dia_mes: { type: 'integer', minimum: 1, maximum: 31 },
        leer: { type: 'boolean' },
        escribir: { type: 'boolean' },
        red: { type: 'boolean' },
        cuota_vez: { type: 'integer', minimum: 1, maximum: 90, description: '% de la ventana por ejecución' },
        cuota_semana: { type: 'integer', minimum: 1, maximum: 100, description: '% semanal máximo, repartido en días' },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = iniciativaView(ctx);
        return {
          result: {
            tareas: view.recurring.map((t) => ({
              id: t.id,
              nombre: t.name,
              agente: t.agent,
              ordenador: t.deviceName ?? (t.agent === 'helen' ? 'cola de Helen' : 'el que esté encendido'),
              cuando: `${t.at}${t.days.length ? ` días ${t.days.join(',')}` : t.monthDay ? ` día ${t.monthDay}` : ' cada día'}`,
              permisos: permissionsWords(t.permissions),
              cuota: `${t.quotaPerRun} % por vez, ${t.quotaPerWeek} % a la semana`,
              encendida: t.on,
              ultimo: t.last,
            })),
            ejecuciones: view.runs.slice(0, 10).map((r) => ({ estado: r.status, hueco: r.slot, resultado: r.result, pregunta: r.question })),
            cola_helen: view.helenQueue.filter((q) => q.status === 'pendiente').length,
          },
        };
      }
      if (args.hacer === 'apagar' || args.hacer === 'encender') {
        const task = readIniciativa(ctx.docs).recurring.find((t) => t.id === args.cual || t.name.toLowerCase().includes(String(args.cual ?? '').toLowerCase()));
        if (!task) throw new ToolError('Esa tarea periódica no existe.');
        const saved = await setRecurring(ctx, task.id, { on: args.hacer === 'encender' });
        return { result: { tarea: saved.name, encendida: saved.on } };
      }
      if (!args.que || !args.hora) throw new ToolError('Faltan qué tiene que hacer y a qué hora.');
      const input = {
        name: args.nombre ?? String(args.que).slice(0, 60),
        what: args.que,
        agent: args.agente ?? 'claude',
        device: args.equipo,
        project: args.proyecto,
        at: args.hora,
        days: args.dias,
        monthDay: args.dia_mes,
        permissions: { leer: args.leer ?? true, escribir: args.escribir ?? false, red: args.red ?? false },
        quotaPerRun: args.cuota_vez,
        quotaPerWeek: args.cuota_semana,
      };
      return {
        result: { falta_su_si: 'crear la tarea periódica' },
        ask: {
          question: `¿Creo la tarea periódica «${input.name}»?`,
          detail: `«${input.what}» a las ${input.at}, para ${input.agent}${input.device ? ` en ${input.device}` : ''}. Permisos fijados: ${permissionsWords({ ...input.permissions, gastarPublicarLlamar: false })}. Cuota: ${input.quotaPerRun ?? 20} % por vez, ${input.quotaPerWeek ?? 60} % a la semana. Si el ordenador está apagado, espera sin perderse.`,
          confirm: 'Sí, créala',
          cancel: 'No',
          run: { tool: 'tarea_periodica_ok', args: input },
        },
      };
    },
  },
  {
    name: 'tarea_periodica_ok',
    description: 'Crea la tarea periódica que él ha confirmado, con los permisos tal cual se fijaron.',
    approvedOnly: true,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        what: { type: 'string' },
        agent: { type: 'string', enum: ['claude', 'codex', 'antigravity', 'helen'] },
        device: { type: 'string' },
        project: { type: 'string' },
        at: { type: 'string' },
        days: { type: 'array', items: { type: 'integer' } },
        monthDay: { type: 'integer' },
        permissions: { type: 'object', properties: { leer: { type: 'boolean' }, escribir: { type: 'boolean' }, red: { type: 'boolean' } } },
        quotaPerRun: { type: 'integer' },
        quotaPerWeek: { type: 'integer' },
      },
      required: ['name', 'what', 'agent', 'at'],
    },
    async run(input: Parameters<typeof addRecurring>[1], context) {
      const task = await addRecurring(own(context), input);
      return { result: { creada: task.name, agente: task.agent, cuando: task.at, permisos: permissionsWords(task.permissions) } };
    },
  },
];
