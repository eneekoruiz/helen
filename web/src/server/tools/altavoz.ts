/**
 * Phase 9 and the rest of phase 1 by voice: the speaker (81–91, 93), bookings
 * that never pay (92), calling or writing to a contact with a draft and his
 * yes (94), permission levels, today's cost and cap (15/53), pending handed
 * to Helen and generated tests (2/26). Quick answers (89) are worked out
 * here without a model. Spending, paying, booking and calling always ask.
 */
import { quickAnswer } from '../../lib/altavoz.ts';
import type { Card } from '../../lib/contract.ts';
import { listed } from '../../lib/money.ts';
import { FUNCTIONS } from '../../lib/permisos.ts';
import {
  addAlarm,
  addBook,
  addStation,
  addVoiceProfile,
  addVoiceRoutine,
  altavozView,
  broadcast,
  draftContact,
  forgetVoiceProfile,
  identifySpeaker,
  intercom,
  movePlayback,
  music,
  playBook,
  playSleepSound,
  playStation,
  proposeBooking,
  registerDevice,
  setMusicSource,
  setRainWatch,
  setVoiceRoutine,
  settleDraft,
  snoozeAlarm,
  stepBooking,
  stopAlarm,
  triggerRoutine,
} from '../altavoz.ts';
import { own } from '../context.ts';
import { NO_CONTACTS } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { callsEnabled, placeCall } from '../gestiones/calls.ts';
import { callable, findContact, isMobile } from '../gestiones/contacts.ts';
import { addErrand, newErrand } from '../gestiones/store.ts';
import { makeDraft, sendDraft } from '../google/send.ts';
import { handoffPending, pendingItems, permisosView, setCap, setLevel, testForFailure, todayReport } from '../permisos.ts';
import { clock, sayWhen } from '../time.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { understandWhen } from '../when.ts';
import { moment } from './tareas.ts';
import { DAYS } from './vida.ts';

const text = (max = 300) => ({ type: 'string', maxLength: max });
const euros = (cents?: number) => (cents === undefined ? '' : `, ${String(cents / 100).replace('.', ',')} €`);

export const altavozTools: HelenTool[] = [
  {
    name: 'altavoz',
    description:
      'Todo lo que hace Alexa (81–91, 93). musica: poner/pausar/seguir/saltar/anterior/parar/volumen/ver, por artista o ambiente, fuente pc/spotify/helen; Spotify necesita Premium y su OAuth, si no va por el ordenador o a la cola de Helen. radio/podcast: poner una emisora o pódcast configurado, o añadirlo con su dirección pública. alarma: poner con nombre, hora y días si se repite; posponer (snooze), parar (la que suena), quitar (para siempre), ver; recordatorio va en apuntar. rutina_voz: crear/encender/apagar una rutina con frase disparadora, o dispararla. aviso_todos: aviso en todos los dispositivos. intercomunicador: mensaje de texto o voz a una habitación registrada. dispositivo: registrar tablet/PC/móvil por habitación (kiosco: pantalla fija). pasar_musica: traspasar lo que suena a otra habitación. dormir: sonido para dormir generado en el aparato, cuento o audiolibro de su biblioteca, añadir audiolibro. lluvia: aviso autónomo si va a llover, encender/apagar. voz_quien: perfiles de voz opt-in con consentimiento y quién habla según puntuaciones del aparato; sin huella en el servidor. respuesta_rapida: cuentas, porcentajes y conversiones sin modelo. Despertarla diciendo Helen: tablet o web abierta y enchufada, o el Windows de siempre; con el móvil bloqueado no puede.',
    status: 'Con el altavoz',
    when: (ctx) =>
      mentions(
        ctx,
        /musica|spotify|radio|podcast|alarma|despertador|pospon|snooze|rutina|intercomunicador|habitacion|tablet|kiosco|sonido para dormir|cuento|audiolibro|quien (?:ha|esta) habla|reconoce.*voz|avisa a todos|pasa la musica|lluvia|paraguas|cuanto es|por ciento|en millas|en libras|fahrenheit/,
      ),
    parameters: {
      type: 'object',
      properties: {
        hacer: {
          type: 'string',
          enum: ['musica', 'radio', 'podcast', 'anadir_emisora', 'alarma', 'rutina_voz', 'aviso_todos', 'intercomunicador', 'dispositivo', 'pasar_musica', 'dormir', 'lluvia', 'voz_quien', 'respuesta_rapida', 'ver'],
        },
        que: text(200),
        artista: text(120),
        ambiente: text(60),
        fuente: { type: 'string', enum: ['pc', 'spotify', 'helen', 'radio'] },
        habitacion: text(80),
        volumen: { type: 'integer', minimum: 0, maximum: 100 },
        nombre: text(120),
        url: text(600),
        cuando: text(120),
        dias: { type: 'array', items: { type: 'string', enum: DAYS }, description: 'Con alarma: los días que se repite. Sin esto suena una vez' },
        minutos: { type: 'integer', minimum: 1, maximum: 1440 },
        frase: text(120),
        orden: text(500),
        texto: text(600),
        tipo: { type: 'string', enum: ['pc', 'tablet', 'movil', 'altavoz', 'radio', 'podcast', 'audiolibro', 'cuento', 'texto', 'voz'] },
        encender: { type: 'boolean' },
        consentimiento: { type: 'boolean' },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      const view = () => altavozView(ctx);
      switch (args.hacer) {
        case 'ver': {
          const v = view();
          return {
            result: {
              fuente: v.source,
              spotify: v.spotify,
              suena: v.playback,
              emisoras: v.stations.map(({ name, kind }) => ({ name, kind })),
              alarmas: v.alarms,
              rutinas_voz: v.routines,
              dispositivos: v.devices,
              limites: v.limits,
            },
            done: v.playback ? `Suena ${v.playback.title}${v.playback.room ? ` en ${v.playback.room}` : ''}.` : 'No suena nada. Pídeme música, radio o un sonido para dormir.',
          };
        }
        case 'respuesta_rapida': {
          const answer = quickAnswer(args.que ?? args.texto ?? ctx.said);
          if (!answer) throw new ToolError('Eso no es una cuenta ni una conversión que sepa hacer sin pensar: contéstalo tú y busca si cambia.');
          return { result: { respuesta: answer }, done: answer };
        }
        case 'musica': {
          if (args.fuente) await setMusicSource(ctx, args.fuente);
          const what = (args.que ?? 'poner') as string;
          const map: Record<string, string> = { pon: 'poner', poner: 'poner', pausa: 'pausar', pausar: 'pausar', sigue: 'seguir', seguir: 'seguir', salta: 'saltar', saltar: 'saltar', siguiente: 'saltar', anterior: 'anterior', para: 'parar', parar: 'parar', volumen: 'volumen', ver: 'ver' };
          const out = await music(ctx, {
            do: (map[what] ?? 'poner') as never,
            title: args.nombre,
            artist: args.artista,
            mood: args.ambiente,
            room: args.habitacion,
            volume: args.volumen,
            source: args.fuente,
          });
          return { result: { suena: out.playback, ...(out.delegated ? { delegado_a_helen: true } : {}) }, done: out.done };
        }
        case 'anadir_emisora': {
          const station = await addStation(ctx, { name: args.nombre ?? args.que ?? '', kind: args.tipo === 'podcast' ? 'podcast' : 'radio', url: args.url ?? '' });
          return { result: { anadida: station.name, tipo: station.kind }, done: `${station.kind === 'podcast' ? 'Pódcast' : 'Emisora'} guardada: ${station.name}.` };
        }
        case 'radio':
        case 'podcast': {
          const out = await playStation(ctx, args.nombre ?? args.que ?? '');
          return { result: { suena: out.playback }, done: out.done };
        }
        case 'alarma': {
          const what = args.que ?? 'poner';
          if (what === 'ver') {
            const alarms = view().alarms;
            return { result: { alarmas: alarms }, done: alarms.length ? `Alarmas: ${alarms.map((a) => `${a.label} a las ${clock(new Date(a.snoozedUntil ?? a.at), ctx.timeZone)}`).join(', ')}.` : 'No tienes alarmas puestas. La que no puede fallar, en el reloj del móvil.' };
          }
          if (what === 'posponer' || what === 'snooze') {
            const alarm = await snoozeAlarm(ctx, args.nombre ?? '', args.minutos);
            return { result: { pospuesta: alarm.label, hasta: alarm.snoozedUntil }, done: `Pospuesta ${alarm.snoozeMinutes} minutos: ${alarm.label} suena a las ${clock(new Date(alarm.snoozedUntil!), ctx.timeZone)}.` };
          }
          if (what === 'parar' || what === 'quitar') {
            const alarm = await stopAlarm(ctx, args.nombre ?? '', what === 'quitar');
            return { result: { parada: alarm.label }, done: alarm.state === 'hecha' ? `Alarma quitada: ${alarm.label}.` : `Alarma parada: ${alarm.label}. Vuelve a sonar ${sayWhen(alarm.at, false, ctx.now, ctx.timeZone)}.` };
          }
          if (!args.cuando) throw new ToolError('¿A qué hora? «Alarma a las 7 para entrenar».');
          const when = moment(args.cuando, ctx);
          const alarm = await addAlarm(ctx, { label: args.nombre ?? 'Alarma', at: when.at.toISOString(), days: args.dias?.map((day: string) => DAYS.indexOf(day) + 1), snoozeMinutes: args.minutos });
          return {
            result: { alarma: alarm },
            done: `Alarma «${alarm.label}» ${sayWhen(alarm.at, false, ctx.now, ctx.timeZone)}${alarm.days.length ? ` y luego ${alarm.days.length === 7 ? 'cada día' : `cada ${listed(alarm.days.map((day) => DAYS[day - 1]!))}`}` : ''}, con posponer de ${alarm.snoozeMinutes} minutos. Suena por avisos y ordenadores; la que no puede fallar va en el reloj del móvil.`,
          };
        }
        case 'rutina_voz': {
          const what = args.que ?? 'crear';
          if (what === 'crear') {
            const routine = await addVoiceRoutine(ctx, { phrase: args.frase ?? args.nombre ?? '', order: args.orden ?? args.texto ?? '' });
            return { result: { rutina: routine }, done: `Cuando digas «${routine.phrase}» haré: ${routine.order}` };
          }
          if (what === 'encender' || what === 'apagar') {
            const routine = await setVoiceRoutine(ctx, args.frase ?? args.nombre ?? '', what === 'encender');
            return { result: { rutina: routine }, done: `Rutina «${routine.phrase}» ${routine.on ? 'encendida' : 'apagada'}.` };
          }
          if (what === 'ver') return { result: { rutinas: view().routines } };
          const found = await triggerRoutine(ctx, args.frase ?? args.texto ?? ctx.said);
          if (!found) throw new ToolError('Ninguna rutina de voz se dispara con esa frase.');
          if ('unclear' in found) throw new ToolError(`Esa frase dispara más de una rutina (${found.unclear.join(', ')}): no adivino cuál.`);
          return { result: { orden_a_hacer: found.order, frase: found.phrase, nota: 'Haz ahora esa orden con tus herramientas, como si te la hubiera pedido él.' } };
        }
        case 'aviso_todos': {
          const channels = await broadcast(ctx, args.nombre ?? 'Aviso', args.texto ?? args.que ?? '');
          return { result: { canales: channels }, done: channels.length ? `Aviso mandado a: ${channels.join(', ')}.` : 'No había ningún dispositivo al que avisar.' };
        }
        case 'intercomunicador': {
          const out = await intercom(ctx, { to: args.habitacion ?? args.nombre ?? '', text: args.texto ?? args.que ?? '', kind: args.tipo === 'voz' ? 'voz' : 'texto' });
          return { result: { destino: out.device }, done: `Dicho en ${out.device.room} (${out.device.name}).` };
        }
        case 'dispositivo': {
          const device = await registerDevice(ctx, {
            name: args.nombre ?? '',
            room: args.habitacion ?? '',
            kind: (['pc', 'tablet', 'movil', 'altavoz'].includes(args.tipo) ? args.tipo : 'tablet') as never,
            kiosk: args.encender,
          });
          return { result: { dispositivo: device }, done: `Registrado ${device.name} en ${device.room}${device.kiosk ? ', como pantalla fija' : ''}.` };
        }
        case 'pasar_musica': {
          const playback = await movePlayback(ctx, args.habitacion ?? args.nombre ?? '');
          return { result: { suena: playback }, done: `«${playback.title}» sigue en ${playback.room}.` };
        }
        case 'dormir': {
          const what = args.que ?? 'sonido';
          if (what === 'anadir') {
            const book = await addBook(ctx, { title: args.nombre ?? '', kind: args.tipo === 'cuento' ? 'cuento' : 'audiolibro', url: args.url, fileName: args.texto });
            return { result: { guardado: book.title, tipo: book.kind }, done: `Guardado en tu biblioteca: ${book.title}.` };
          }
          if (what === 'audiolibro' || what === 'cuento') {
            const out = await playBook(ctx, args.nombre ?? args.texto ?? '');
            return {
              result: { suena: out.playback, desde_segundo: out.book.positionSec, ...(out.book.url ? {} : { nota: 'Sin dirección de audio: cuéntalo tú con tu voz o pide el archivo.' }) },
              done: out.book.url ? `Suena ${out.book.title} desde donde lo dejaste.` : `Te cuento «${out.book.title}» con mi voz; no tengo su archivo de audio.`,
            };
          }
          const playback = await playSleepSound(ctx, args.nombre ?? args.texto ?? 'lluvia');
          return { result: { suena: playback }, done: `Sonido para dormir: ${playback.title}. Se genera en el aparato, sin archivos ni red; lo tienes en la tablet y en Control.` };
        }
        case 'lluvia': {
          const on = args.encender !== false;
          await setRainWatch(ctx, on);
          return { result: { aviso_lluvia: on }, done: on ? 'Te aviso yo si la probabilidad de lluvia sube en las próximas horas.' : 'Aviso de lluvia apagado.' };
        }
        case 'voz_quien': {
          const what = args.que ?? 'ver';
          if (what === 'anadir' || what === 'registrar') {
            const profile = await addVoiceProfile(ctx, { name: args.nombre ?? '', consent: Boolean(args.consentimiento) });
            return { result: { perfil: profile }, done: `Perfil de voz de ${profile.name} guardado con su consentimiento. La huella no sale del aparato; en el servidor no guardo ninguna.` };
          }
          if (what === 'olvidar' || what === 'borrar') {
            const gone = await forgetVoiceProfile(ctx, args.nombre ?? '');
            return { result: { olvidado: gone }, done: gone ? 'Perfil de voz olvidado.' : 'No tenía ese perfil de voz.' };
          }
          return {
            result: { perfiles: view().voiceProfiles, nota: 'Quién habla lo puntúa el aparato en local; si no está claro, pregunto y no adivino.' },
            done: view().voiceProfiles.length ? `Perfiles de voz: ${view().voiceProfiles.map(({ name }) => name).join(', ')}.` : 'Sin perfiles de voz: es opt-in, con consentimiento, y la huella no sale del aparato.',
          };
        }
        default:
          throw new ToolError('No sé hacer eso con el altavoz.');
      }
    },
  },
  {
    name: 'reserva',
    description:
      'Compras y reservas con confirmación antes de pagar (92). proponer: prepara la reserva o compra con qué, dónde, cuándo, para cuántos y precio si se sabe; no reserva ni paga nada. confirmar/delegar: solo tras su sí, delega en Helen o la deja confirmada para hacerla; pagar nunca sola, el último paso con el total exacto es suyo. ver/cancelar/hecha: el estado. Para la compra del súper, llenar_carro; para cita con alguien, pedir_cita.',
    status: 'Preparando la reserva',
    when: (ctx) => mentions(ctx, /reserva|reservar|comprar|compra.*(?:entrada|billete|hotel)|hotel|vuelo|entradas/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['proponer', 'confirmar', 'delegar', 'ver', 'cancelar', 'hecha'] },
        que: text(200),
        donde: text(160),
        cuando: text(120),
        dias: { type: 'array', items: { type: 'string', enum: DAYS }, description: 'Con alarma: los días que se repite. Sin esto suena una vez' },
        personas: { type: 'integer', minimum: 1, maximum: 50 },
        precio_euros: { type: 'number', minimum: 0 },
        id: text(80),
        nota: text(300),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const bookings = altavozView(ctx).bookings;
        return { result: { reservas: bookings }, done: bookings.length ? `Reservas: ${bookings.map((b) => `${b.what} (${b.status})`).join(', ')}.` : 'No tienes reservas preparadas.' };
      }
      if (args.hacer === 'proponer') {
        const booking = await proposeBooking(ctx, {
          what: args.que ?? '',
          where: args.donde,
          when: args.cuando,
          people: args.personas,
          priceCents: args.precio_euros === undefined ? undefined : Math.round(args.precio_euros * 100),
          note: args.nota,
        });
        return {
          result: { propuesta: booking, falta_su_si: true },
          ask: {
            question: `¿Confirmo ${booking.what}${booking.where ? ` en ${booking.where}` : ''}${booking.when ? `, ${booking.when}` : ''}${euros(booking.priceCents)}?`,
            detail: 'Se la dejo a Helen para hacerla con sus conectores. Si hay que pagar, para antes de pagar y te pide el sí con el total exacto: nunca paga sola.',
            confirm: 'Sí, hazla',
            cancel: 'No',
            run: { tool: 'reserva_ok', args: { id: booking.id, paso: 'delegar' } },
          },
        };
      }
      const bookings = altavozView(ctx).bookings;
      const booking = bookings.find((one) => one.id === args.id) ?? bookings.filter((one) => one.status === 'propuesta' || one.status === 'confirmada').at(0);
      if (!booking) throw new ToolError('No hay ninguna reserva a medias.');
      if (args.hacer === 'confirmar' || args.hacer === 'delegar')
        return {
          result: { falta_su_si: true, reserva: booking },
          ask: {
            question: `¿Hago la reserva de ${booking.what}${euros(booking.priceCents)}?`,
            detail: 'Confirmar no es pagar: si hay pago, el último paso con el total exacto es tuyo.',
            confirm: 'Sí, hazla',
            cancel: 'No',
            run: { tool: 'reserva_ok', args: { id: booking.id, paso: args.hacer === 'delegar' ? 'delegar' : 'confirmar' } },
          },
        };
      const done = await stepBooking(ctx, booking.id, args.hacer === 'cancelar' ? 'cancelar' : 'hecha');
      return { result: { reserva: done }, done: args.hacer === 'cancelar' ? `Reserva cancelada: ${done.what}.` : `Reserva hecha: ${done.what}.` };
    },
  },
  {
    name: 'reserva_ok',
    description: 'Confirma o delega la reserva que él aprobó. Nunca paga.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(80), paso: { type: 'string', enum: ['confirmar', 'delegar'] } }, required: ['id', 'paso'] },
    async run({ id, paso }: { id: string; paso: 'confirmar' | 'delegar' }, context) {
      const booking = await stepBooking(own(context), id, paso);
      return {
        result: { reserva: booking },
        done:
          paso === 'delegar'
            ? `Reserva de ${booking.what} en la cola de Helen. Si hay que pagar, te pedirá el sí con el total exacto antes.`
            : `Reserva confirmada: ${booking.what}. Pagar, si toca, lo haces tú con el total delante.`,
      };
    },
  },
  {
    name: 'contacto_voz',
    description:
      'Llamar o escribir a un contacto por voz (94). Prepara el borrador entero y le pide su sí con el texto exacto; no envía ni llama todavía. via: whatsapp (queda preparado para Helen de Muse o para abrirlo él; ella no lo envía), correo o llamada. La llamada va por el proveedor existente solo tras su sí, y solo a números españoles.',
    status: 'Preparando el mensaje',
    when: (ctx) => mentions(ctx, /llama a|llamar a|escribe a|escribir a|manda.*(?:whatsapp|mensaje|correo) a|dile a/),
    parameters: {
      type: 'object',
      properties: {
        contacto: text(80),
        via: { type: 'string', enum: ['whatsapp', 'correo', 'llamada'] },
        texto: text(1000),
      },
      required: ['contacto', 'texto'],
    },
    async run({ contacto, via, texto }: { contacto: string; via?: 'whatsapp' | 'correo' | 'llamada'; texto: string }, context) {
      const ctx = own(context);
      const contact = findContact(ctx.docs.read('contacts', NO_CONTACTS).contacts, contacto);
      if (!contact) throw new ToolError(`No tengo a «${contacto}» en tus contactos. Dame su teléfono o correo y lo guardo primero.`);
      const how = via ?? (contact.phone && isMobile(contact.phone) ? 'whatsapp' : contact.email ? 'correo' : 'llamada');
      if (how === 'whatsapp' && !contact.phone) throw new ToolError(`No tengo el teléfono de ${contact.name}.`);
      if (how === 'correo' && !contact.email) throw new ToolError(`No tengo el correo de ${contact.name}.`);
      if (how === 'llamada' && !callable(contact.phone)) throw new ToolError(`Solo llamo a fijos y móviles españoles, y el de ${contact.name} no lo es o no lo tengo.`);
      if (how === 'llamada' && !ctx.demo && !callsEnabled())
        return { result: { no_puedo_llamar: 'Las llamadas no están configuradas (Twilio). Que llame él.', que_decir: texto }, done: `Las llamadas no están configuradas, así que no puedo llamar a ${contact.name}. Te dejo el texto preparado: «${texto}»` };
      const draft = await draftContact(ctx, { contactName: contact.name, via: how, text: texto });
      return {
        result: { borrador: draft, falta_su_si: true },
        ask: {
          question:
            how === 'llamada'
              ? `¿Llamo a ${contact.name} y le digo esto?`
              : how === 'whatsapp'
                ? `¿Te dejo esto preparado para ${contact.name} por WhatsApp? Lo lleva Helen de Muse: yo no lo envío desde aquí.`
                : `¿Le mando esto a ${contact.name} por ${how}?`,
          detail: `«${texto}»`,
          confirm: how === 'llamada' ? 'Sí, llama' : how === 'whatsapp' ? 'Sí, prepáralo' : 'Sí, envíalo',
          cancel: 'No',
          run: { tool: 'contacto_voz_ok', args: { id: draft.id, contacto: contact.name } },
        },
      };
    },
  },
  {
    name: 'contacto_voz_ok',
    description: 'Envía el correo o llama con el borrador que él aprobó, tal cual. El de WhatsApp queda preparado sin enviar.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(80), contacto: text(80) }, required: ['id', 'contacto'] },
    async run({ id, contacto }: { id: string; contacto: string }, context) {
      const ctx = own(context);
      const draft = altavozView(ctx).drafts.find((one) => one.id === id);
      if (!draft || draft.status !== 'borrador') throw new ToolError('Ese borrador ya no está pendiente.');
      const contact = findContact(ctx.docs.read('contacts', NO_CONTACTS).contacts, contacto);
      if (!contact) throw new ToolError(`Ya no tengo a ${contacto} en tus contactos.`);
      await settleDraft(ctx, id, 'confirmado');
      if (draft.via === 'llamada') {
        const errand = await addErrand(
          ctx.docs,
          newErrand(
            {
              kind: 'mensaje',
              title: `Llamada a ${contact.name}`,
              via: 'llamada',
              detail: 'Llamando con su mensaje.',
              contact: { id: contact.id, name: contact.name, ...(contact.phone ? { phone: contact.phone } : {}) },
              reason: draft.text,
              duration: 5,
              slots: [{ start: ctx.now.toISOString(), end: new Date(ctx.now.getTime() + 30 * 60_000).toISOString() }],
            },
            ctx.now,
          ),
        );
        await placeCall(ctx, errand.id);
        await settleDraft(ctx, id, 'enviado');
        return { result: { llamando: contact.name }, done: `Llamando a ${contact.name} con tu mensaje. Te cuento lo que responda.` };
      }
      const made = makeDraft(ctx, {
        via: draft.via === 'correo' ? 'gmail' : 'whatsapp',
        to: draft.via === 'correo' ? contact.email! : contact.phone!,
        toName: contact.name,
        body: draft.text,
      });
      // WhatsApp is Helen de Muse's, never sent from here: his yes leaves the draft ready to open or commission.
      if (draft.via === 'whatsapp')
        return {
          result: { borrador: 'SIN ENVIAR', delegado: 'helen-de-muse', para: contact.name, via: draft.via },
          cards: [{ kind: 'draft', draft: made } satisfies Card],
          done: `Preparado para ${contact.name} por WhatsApp, sin enviar: lo abres ya escrito o se lo encargas a Helen de Muse. Yo no lo envío desde aquí.`,
        };
      await sendDraft(made, ctx);
      await settleDraft(ctx, id, 'enviado');
      return { result: { enviado: contact.name, via: draft.via }, done: `Mandado a ${contact.name} por ${draft.via}, tal cual lo aprobaste.` };
    },
  },
  {
    name: 'permisos',
    description:
      'Permisos por niveles y gasto (15, 53, 2, 26, 100). ver: niveles de cada función (sola/consultando/nunca), qué has hecho hoy y cuánto ha costado, tope mensual y pendientes. nivel: cambiar una función. tope: tope mensual en tokens y precio por millón si lo da. hoy: qué has hecho hoy y cuánto ha costado. pendientes: fallos y sugerencias sin aplicar. pasar_a_helen: dejarlos en la cola de Helen, solo tras su sí, sin aplicar nada sola. prueba: la prueba automática generada para un fallo, para revisar. coach: el inventario del repo Coach. Gastar, pagar, reservar y llamar preguntan siempre, en cualquier nivel.',
    status: 'Mirando permisos y gasto',
    when: (ctx) => mentions(ctx, /permiso|nivel|consultando|nunca|sola|tope|cuanto ha costado|que has hecho hoy|pendientes|fallos.*sugerencias|prueba.*fallo|coach/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'nivel', 'tope', 'hoy', 'pendientes', 'pasar_a_helen', 'prueba', 'coach'] },
        funcion: text(60),
        nivel: { type: 'string', enum: ['sola', 'consultando', 'nunca'] },
        tope_tokens: { type: 'integer', minimum: 0 },
        euros_por_millon: { type: 'number', minimum: 0 },
        codigo: text(20),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      switch (args.hacer) {
        case 'hoy': {
          const report = todayReport(ctx);
          return { result: { hecho_hoy: report.done, gasto: report.spend }, done: report.text };
        }
        case 'nivel': {
          const rule = FUNCTIONS.find((one) => one.id === args.funcion || one.name.toLowerCase() === String(args.funcion ?? '').toLowerCase());
          if (!rule || !args.nivel) throw new ToolError(`¿Qué función y a qué nivel? Hay: ${FUNCTIONS.map(({ name }) => name).join(', ')}. Niveles: sola, consultando, nunca.`);
          await setLevel(ctx, rule.id, args.nivel);
          return { result: { funcion: rule.name, nivel: args.nivel }, done: `${rule.name} queda en «${args.nivel}».${rule.alwaysAsks ? ' Gastar, pagar, reservar y llamar preguntan siempre, también en «sola».' : ''}` };
        }
        case 'tope': {
          if (args.tope_tokens === undefined) throw new ToolError('¿Qué tope mensual en tokens? 0 es sin tope.');
          await setCap(ctx, args.tope_tokens, args.euros_por_millon);
          return { result: { tope_tokens: args.tope_tokens }, done: args.tope_tokens ? `Tope mensual: ${Number(args.tope_tokens).toLocaleString('es-ES')} tokens. Al alcanzarlo paso al modelo barato y te aviso.` : 'Sin tope mensual de gasto.' };
        }
        case 'pendientes': {
          const items = pendingItems(ctx);
          return { result: { pendientes: items }, done: items.length ? `Pendientes: ${items.map((one) => `${one.code} ${one.text}`).join('; ')}.` : 'No hay fallos ni sugerencias pendientes.' };
        }
        case 'pasar_a_helen': {
          const items = pendingItems(ctx);
          if (!items.length) return { result: { pendientes: [] }, done: 'No hay nada pendiente que pasarle a Helen.' };
          return {
            result: { falta_su_si: true, pendientes: items.map(({ code }) => code) },
            ask: {
              question: `¿Le dejo a Helen los ${items.length} pendientes (${items.map(({ code }) => code).join(', ')})?`,
              detail: 'Prepara rama apilada y una prueba por fallo; nada se aplica, se sube ni se fusiona sin tu sí.',
              confirm: 'Sí, pásaselos',
              cancel: 'No',
              run: { tool: 'permisos_ok', args: {} },
            },
          };
        }
        case 'prueba': {
          const made = testForFailure(ctx, args.codigo ?? '');
          return { result: { codigo: made.code, prueba: made.test }, done: `Prueba para ${made.code}. Falta una frase inventada que signifique lo mismo: el repositorio es público y tus palabras no van ahí. No la escribo en el repo yo sola.` };
        }
        case 'coach': {
          const view = permisosView(ctx);
          return { result: { coach: view.coach }, done: view.coach.note };
        }
        default: {
          const view = permisosView(ctx);
          return {
            result: { funciones: view.functions, gasto: view.spend, hecho_hoy: view.today, pausa: view.paused, pendientes: view.pending.length },
            done: `Niveles: ${view.functions.map((one) => `${one.name} ${one.level}`).join(', ')}. ${todayReport(ctx).text}`,
          };
        }
      }
    },
  },
  {
    name: 'permisos_ok',
    description: 'Deja los pendientes en la cola de Helen, como él aprobó.',
    approvedOnly: true,
    parameters: { type: 'object', properties: {} },
    async run(_args: Record<string, never>, context) {
      const handoff = await handoffPending(own(context));
      return { result: { pasado: handoff.items }, done: `Pendientes en la cola de Helen: ${handoff.items.join(', ')}. Nada se aplica sin tu sí.` };
    },
  },
];
