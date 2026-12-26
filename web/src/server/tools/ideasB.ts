/**
 * Ideas B by voice and chat (lote 8): travel search and comparison, booking
 * as a proposal, saved itinerary, flight tracking, savings goal with
 * suggested cuts, internet bill and tariff, car insurance with the same
 * cover, and breaking a habit. Booking, switching and cancelling always ask
 * first and end in Helen's queue stopping before paying, or in his hands;
 * Ellen never pays, books, switches or cancels alone, and never invents a
 * price, a tariff, a premium or a flight state.
 */
import { euros, flightWatchText, itineraryText } from '../../lib/ideasB.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import {
  addHabitPlan,
  addItineraryItem,
  addSaved,
  addSavingsGoal,
  addTravelSource,
  closeFlightWatch,
  compareCarQuotesAndSave,
  compareTariffsAndSave,
  compareTravelAndSave,
  decideCut,
  delegateBooking,
  delegateCarQuotes,
  delegateFlightCheck,
  delegateTariffSearch,
  delegateTravelSearch,
  discardComparison,
  habitPatternOf,
  ideasBView,
  markBooked,
  markCarSwitched,
  markHabitDay,
  markTariffSwitched,
  noteHabitMoment,
  proposeCarSwitch,
  proposeTariffSwitch,
  recordFlightUpdate,
  saveCarPolicy,
  saveInternetBill,
  saveItinerary,
  setGoalStatus,
  setHabitStatus,
  setItineraryItem,
  travelProposal,
  watchFlight,
} from '../ideasB.ts';
import { ToolError, type HelenTool } from '../tool.ts';

const text = (max = 300) => ({ type: 'string', maxLength: max });
const money = { type: 'number', minimum: 0, maximum: 1_000_000 };
const dayText = text(10);
const coverageSchema = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: ['terceros', 'terceros_ampliado', 'todo_riesgo', 'desconocido'] },
    franquicia_euros: money,
    asistencia_viaje: { type: 'boolean' },
    km_asistencia: { type: ['number', 'string'] },
    vehiculo_sustitucion: { type: 'boolean' },
    lunas: { type: 'boolean' },
    robo: { type: 'boolean' },
    incendio: { type: 'boolean' },
    danos_propios: { type: 'boolean' },
    defensa_juridica: { type: 'boolean' },
    ocupantes_euros: money,
  },
};
const coverageOf = (raw: any) => ({
  tipo: raw?.tipo ?? 'desconocido',
  ...(raw?.franquicia_euros !== undefined ? { franquiciaCents: Math.round(Number(raw.franquicia_euros) * 100) } : {}),
  ...(raw?.asistencia_viaje !== undefined ? { asistenciaViaje: Boolean(raw.asistencia_viaje) } : {}),
  ...(raw?.km_asistencia !== undefined ? { kmAsistencia: raw.km_asistencia === 'ilimitado' ? ('ilimitado' as const) : Number(raw.km_asistencia) } : {}),
  ...(raw?.vehiculo_sustitucion !== undefined ? { vehiculoSustitucion: Boolean(raw.vehiculo_sustitucion) } : {}),
  ...(raw?.lunas !== undefined ? { lunas: Boolean(raw.lunas) } : {}),
  ...(raw?.robo !== undefined ? { robo: Boolean(raw.robo) } : {}),
  ...(raw?.incendio !== undefined ? { incendio: Boolean(raw.incendio) } : {}),
  ...(raw?.danos_propios !== undefined ? { danosPropios: Boolean(raw.danos_propios) } : {}),
  ...(raw?.defensa_juridica !== undefined ? { defensaJuridica: Boolean(raw.defensa_juridica) } : {}),
  ...(raw?.ocupantes_euros !== undefined ? { ocupantesCents: Math.round(Number(raw.ocupantes_euros) * 100) } : {}),
});

export const ideasBTools: HelenTool[] = [
  {
    name: 'viajes_buscar',
    description:
      'Viajes: buscar hoteles con ofertas, vuelos y coche de alquiler, compararlos y proponer la reserva. buscar: encarga a Helen buscar ofertas con total con tasas, cancelación y disponibilidad al mirarlas (no reserva). comparar: ofertas que ya tienes (nombre, proveedor, precio, tasas, cargos, si el precio ya es final, cancelación, qué incluye, reseñas con fuente, escalas, depósito y km); ordena por total real y nombra el más barato y la mejor relación calidad-precio. fuente: configura una fuente de viajes con su dirección pública de búsqueda con {q}, sin credenciales. reservar: propone reservar una oferta guardada y pide su sí; con el sí va a Helen parando antes de pagar con el total exacto, o queda propuesta con el enlace para él (via yo). ya_reservada/descartar/ver: estado. Nunca paga ni reserva sola ni inventa precios o disponibilidad. Para crear el viaje y la maleta, viaje.',
    status: 'Buscando el viaje',
    when: (ctx) => mentions(ctx, /hotel|vuelo|alquiler de coche|coche de alquiler|ofertas de viaje|buscar.*(?:hotel|vuelo|coche)|reservar (?:un|el) (?:hotel|vuelo|coche)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['buscar', 'comparar', 'fuente', 'reservar', 'ya_reservada', 'descartar', 'ver'] },
        tipo: { type: 'string', enum: ['hotel', 'vuelo', 'coche', 'todo'] },
        desde: text(80),
        donde: text(80),
        entrada: dayText,
        salida: dayText,
        personas: { type: 'integer', minimum: 1, maximum: 20 },
        presupuesto_euros: money,
        necesita: { type: 'array', items: text(60), maxItems: 12 },
        fuente: text(80),
        url_busqueda: text(600),
        comparacion: text(120),
        oferta: text(120),
        via: { type: 'string', enum: ['helen', 'yo'] },
        ofertas: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              nombre: text(160), proveedor: text(80), euros: money, tasas_euros: money, cargos_euros: money,
              total_final: { type: 'boolean' },
              cancelacion: { type: 'string', enum: ['gratis', 'parcial', 'sin', 'desconocida'] },
              cancelar_hasta: dayText, reembolso: text(160),
              incluye: { type: 'array', items: text(60), maxItems: 12 },
              escalas: { type: 'integer', minimum: 0, maximum: 5 },
              duracion_min: { type: 'integer', minimum: 0, maximum: 3000 },
              sale: text(40), llega: text(40), deposito_euros: money,
              km: { type: ['number', 'string'] }, url: text(1000), disponible: { type: 'boolean' }, nota: text(200),
              resenas: {
                type: 'array', maxItems: 10,
                items: {
                  type: 'object',
                  properties: { fuente: text(60), nota: { type: 'number', minimum: 0, maximum: 5 }, cuantas: { type: 'integer', minimum: 0, maximum: 10_000_000 }, url: text(1000) },
                  required: ['fuente', 'nota', 'cuantas'],
                },
              },
            },
            required: ['nombre', 'proveedor', 'euros'],
          },
        },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = ideasBView(ctx);
        return {
          result: {
            fuentes: view.sources,
            comparaciones: view.comparisons.map(({ id, kind, to, checkIn, checkOut, status, ranked }) => ({
              id, tipo: kind, donde: to, entrada: checkIn, salida: checkOut, estado: status,
              mejor: ranked[0] && { nombre: ranked[0].name, proveedor: ranked[0].provider, total: euros(ranked[0].totalCents), porque: ranked[0].why, avisos: ranked[0].warnings },
            })),
            falta: view.missing,
          },
          done: view.comparisons.length
            ? `Comparaciones de viaje: ${view.comparisons.slice(0, 4).map((one) => `${one.kind} en ${one.to} (${one.status})${one.ranked[0] ? `, mejor ${one.ranked[0].name} por ${euros(one.ranked[0].totalCents)} con tasas` : ', esperando ofertas de Helen'}`).join('; ')}.`
            : 'Sin búsquedas de viaje todavía. Dime hotel, vuelo o coche, dónde y qué días, y se lo encargo a Helen o comparamos ofertas que tengas.',
        };
      }
      if (args.hacer === 'fuente') {
        const source = await addTravelSource(ctx, { name: String(args.fuente ?? args.donde ?? ''), kind: args.tipo ?? 'todo', searchUrl: args.url_busqueda });
        return { result: { fuente: source }, done: `Fuente de viajes guardada: ${source.name} (${source.kind})${source.searchUrl ? `, ${source.searchUrl}` : ''}. La usaré al encargar búsquedas a Helen.` };
      }
      if (args.hacer === 'ya_reservada' || args.hacer === 'descartar') {
        const comparison = args.hacer === 'ya_reservada' ? await markBooked(ctx, args.comparacion) : await discardComparison(ctx, args.comparacion);
        return {
          result: { comparacion: comparison.id, estado: comparison.status },
          done: args.hacer === 'ya_reservada' ? 'Apuntado como reservado por ti. Si me das los datos, lo meto en el itinerario.' : 'Comparación descartada.',
        };
      }
      if (args.hacer === 'reservar') {
        const { comparison, offer, text: proposal } = travelProposal(ctx, args.comparacion, args.oferta);
        const via = args.via === 'yo' ? 'yo' : 'helen';
        return {
          result: { propuesta: proposal, falta_su_si: true },
          ask: {
            question: `¿Reservo ${offer.name} con ${offer.provider} por ${euros(offer.totalCents)} en total con tasas?`,
            detail: `${proposal} ${via === 'helen' ? 'Se lo dejo a Helen en su cola y para antes de pagar.' : 'Te dejo el enlace para reservarlo tú con tu cuenta.'}`,
            confirm: 'Sí, reserva',
            cancel: 'No',
            run: { tool: 'viajes_buscar_ok', args: { comparacion: comparison.id, oferta: offer.id, via } },
          },
        };
      }
      const input = {
        kind: (args.tipo === 'todo' ? 'hotel' : args.tipo) ?? 'hotel',
        from: args.desde,
        to: String(args.donde ?? ''),
        checkIn: String(args.entrada ?? ''),
        checkOut: args.salida,
        guests: args.personas,
        budgetEuros: args.presupuesto_euros,
        needs: args.necesita,
      };
      if (args.hacer === 'buscar') {
        const { comparison, done } = await delegateTravelSearch(ctx, input);
        return { result: { busqueda: comparison.id, hecho: done }, done };
      }
      const offers = (args.ofertas ?? []).map((offer: any) => ({
        name: offer.nombre,
        provider: offer.proveedor,
        euros: Number(offer.euros),
        taxesEuros: offer.tasas_euros,
        feesEuros: offer.cargos_euros,
        totalIsFinal: offer.total_final,
        cancellation: offer.cancelacion,
        cancelUntil: offer.cancelar_hasta,
        refundNote: offer.reembolso,
        perks: offer.incluye,
        stops: offer.escalas,
        durationMin: offer.duracion_min,
        departAt: offer.sale,
        arriveAt: offer.llega,
        depositEuros: offer.deposito_euros,
        mileageKm: offer.km === 'ilimitado' ? ('ilimitado' as const) : offer.km !== undefined ? Number(offer.km) : undefined,
        url: offer.url,
        available: offer.disponible,
        note: offer.nota,
        reviews: (offer.resenas ?? []).map((review: any) => ({ source: review.fuente, rating: Number(review.nota), count: Number(review.cuantas), url: review.url })),
      }));
      const comparison = await compareTravelAndSave(ctx, input, offers);
      const best = comparison.ranked[0]!;
      const cheapest = [...comparison.ranked].sort((a, b) => a.totalCents - b.totalCents)[0]!;
      return {
        result: {
          comparacion: comparison.id,
          ordenadas: comparison.ranked.map((one) => ({ id: one.id, nombre: one.name, proveedor: one.provider, total: euros(one.totalCents), porque: one.why, avisos: one.warnings, url: one.url })),
        },
        done: `La mejor opción: ${best.name} con ${best.provider}, ${euros(best.totalCents)} en total con tasas. ${best.why}.${cheapest !== best ? ` La más barata es ${cheapest.name} por ${euros(cheapest.totalCents)}.` : ''}${best.warnings.length ? ` Ojo: ${best.warnings.join('; ')}.` : ''} No reservo nada sin tu sí.`,
      };
    },
  },
  {
    name: 'viajes_buscar_ok',
    description: 'Reserva la oferta que él aprobó delegando en Helen, parando antes de pagar, o la deja propuesta para él. Nunca paga.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { comparacion: text(120), oferta: text(120), via: { type: 'string', enum: ['helen', 'yo'] } }, required: ['comparacion', 'via'] },
    async run({ comparacion, oferta, via }: { comparacion: string; oferta?: string; via: 'helen' | 'yo' }, context) {
      const out = await delegateBooking(own(context), comparacion, oferta, via);
      return { result: { comparacion: out.comparison.id, estado: out.comparison.status }, done: out.done };
    },
  },
  {
    name: 'itinerario',
    description:
      'Itinerario guardado del viaje, ordenado por día y hora, integrado con el viaje y con los modos viaje/vacaciones que ya tiene. crear: nombre y días (se enlaza con su viaje si coincide). anadir: vuelo, hotel, coche, actividad o traslado con día, hora, sitio y referencia si la da. estado: propuesto, reservado_por_el, delegado_helen, cancelado o borrar. ver: el itinerario entero y cómo va el modo viaje. No reserva nada: para reservar, viajes_buscar con su sí.',
    status: 'Ordenando el itinerario',
    when: (ctx) => mentions(ctx, /itinerario|plan del viaje|que hacemos en el viaje|ordenar el viaje/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'ver', 'anadir', 'estado'] },
        viaje: text(80),
        desde: dayText,
        hasta: dayText,
        dia: dayText,
        hora: text(5),
        tipo: { type: 'string', enum: ['vuelo', 'hotel', 'coche', 'actividad', 'traslado', 'otro'] },
        que: text(160),
        detalle: text(240),
        sitio: text(120),
        referencia: text(60),
        url: text(1000),
        estado: { type: 'string', enum: ['propuesto', 'reservado_por_el', 'delegado_helen', 'cancelado', 'borrar'] },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'crear') {
        const itinerary = await saveItinerary(ctx, { name: String(args.viaje ?? args.que ?? ''), fromDay: String(args.desde ?? args.dia ?? ''), toDay: String(args.hasta ?? '') });
        const view = ideasBView(ctx);
        return { result: { itinerario: itinerary, modo: view.modeNote }, done: `Itinerario de ${itinerary.name} guardado, del ${itinerary.fromDay} al ${itinerary.toDay}. ${view.modeNote}` };
      }
      if (args.hacer === 'anadir') {
        const { itinerary, item } = await addItineraryItem(ctx, args.viaje, {
          day: String(args.dia ?? ''),
          time: args.hora,
          kind: args.tipo ?? 'otro',
          title: String(args.que ?? ''),
          detail: args.detalle,
          place: args.sitio,
          ref: args.referencia,
          url: args.url,
          status: args.estado && args.estado !== 'borrar' ? args.estado : undefined,
        });
        return { result: { itinerario: itinerary.id, apunte: item }, done: `Al itinerario de ${itinerary.name}: ${item.day}${item.time ? ` ${item.time}` : ''} · ${item.title}${item.status === 'propuesto' ? ' (propuesto, sin reservar)' : ''}.` };
      }
      if (args.hacer === 'estado') {
        if (!args.estado) throw new ToolError('¿Qué estado: propuesto, reservado_por_el, delegado_helen, cancelado o borrar?');
        const itinerary = await setItineraryItem(ctx, args.viaje, String(args.que ?? ''), args.estado);
        return { result: { itinerario: itinerary.id }, done: itineraryText(itinerary).text };
      }
      const view = ideasBView(ctx);
      const found = args.viaje
        ? view.itineraries.find(({ itinerary }) => itinerary.id === args.viaje || itinerary.name.toLowerCase().includes(String(args.viaje).toLowerCase()))
        : view.itineraries.find(({ itinerary }) => itinerary.toDay >= new Date().toISOString().slice(0, 10)) ?? view.itineraries.at(-1);
      if (!found) return { result: { itinerarios: [] }, done: 'Sin itinerario guardado todavía. Dime el viaje y los días y lo creo.' };
      return {
        result: { itinerario: found.itinerary, avisos: found.warnings, modo: view.modeNote },
        done: `${found.text}\n${view.modeNote}${found.warnings.length ? `\nOjo: ${found.warnings.join('; ')}.` : ''}`,
      };
    },
  },
  {
    name: 'vuelo_seguimiento',
    description:
      'Seguimiento de vuelos con aviso de cambios. vigilar: código, día, ruta y horas previstas. actualizar: una lectura que él, Helen o una fuente configurada han visto (estado, salida, llegada, terminal, puerta, quién lo dice); si cambia algo importante y no lo ha dicho él, se le avisa. revisar: encarga a Helen revisar los vuelos de hoy y mañana con sus conectores. ver/cerrar: estado. Ellen no inventa el estado de un vuelo sin fuente.',
    status: 'Mirando tu vuelo',
    when: (ctx) => mentions(ctx, /seguimiento de vuelo|estado del vuelo|mi vuelo|vuelo.*(?:retras|cancel|puerta|terminal)|vigila.*vuelo/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['vigilar', 'ver', 'actualizar', 'revisar', 'cerrar'] },
        codigo: text(20),
        dia: dayText,
        desde: text(40),
        hasta: text(40),
        salida_prevista: text(40),
        llegada_prevista: text(40),
        estado: { type: 'string', enum: ['programado', 'retrasado', 'embarcando', 'en_vuelo', 'aterrizado', 'cancelado', 'desviado', 'desconocido'] },
        salida: text(40),
        llegada: text(40),
        puerta: text(20),
        terminal: text(20),
        nota: text(240),
        fuente: text(60),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'vigilar') {
        const watch = await watchFlight(ctx, {
          code: String(args.codigo ?? ''),
          day: String(args.dia ?? ''),
          from: args.desde,
          to: args.hasta,
          scheduledDepart: args.salida_prevista,
          scheduledArrive: args.llegada_prevista,
        });
        return { result: { vuelo: watch }, done: `Vigilando ${flightWatchText(watch)}. Te aviso si cambia la hora, la puerta o se cancela; la revisión la hace Helen con sus conectores o me la cuentas tú.` };
      }
      if (args.hacer === 'revisar') {
        const done = await delegateFlightCheck(ctx, args.codigo);
        return { result: { hecho: done }, done };
      }
      if (args.hacer === 'actualizar') {
        if (!args.estado) throw new ToolError('¿Qué estado dice la fuente: programado, retrasado, embarcando, en_vuelo, aterrizado, cancelado o desviado?');
        const { watch, change } = await recordFlightUpdate(ctx, args.codigo, {
          status: args.estado,
          depart: args.salida,
          arrive: args.llegada,
          gate: args.puerta,
          terminal: args.terminal,
          note: args.nota,
          source: args.fuente ?? 'tú',
        });
        return { result: { vuelo: watch, cambio: change }, done: change.text };
      }
      if (args.hacer === 'cerrar') {
        const watch = await closeFlightWatch(ctx, args.codigo);
        return { result: { vuelo: watch }, done: `Dejo de vigilar el vuelo ${watch.code}.` };
      }
      const view = ideasBView(ctx);
      const active = view.flightWatches.filter(({ done }) => !done);
      return {
        result: { vuelos: active },
        done: active.length ? active.map(flightWatchText).join('\n') : 'No vigilo ningún vuelo. Dime el código y el día y lo sigo.',
      };
    },
  },
  {
    name: 'ahorro',
    description:
      'Objetivo de ahorro con recortes sugeridos desde su gasto real. objetivo: nombre, cuánto en total, cuánto lleva y para cuándo. ver: cuánto falta, cuánto al mes, su ritmo real de 90 días y recortes propuestos desde categorías y gastos fijos que de verdad paga. aportar: apunta lo que ha apartado él (Ellen no mueve dinero, no hay conector bancario). aceptar_recorte/descartar_recorte: solo marca la propuesta; cancelar o bajar algo nunca lo hace sola. pausar/reanudar: el objetivo.',
    status: 'Con tu ahorro',
    when: (ctx) => mentions(ctx, /ahorr|objetivo de ahorro|recortes|gastar menos|apartar dinero/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['objetivo', 'ver', 'aportar', 'aceptar_recorte', 'descartar_recorte', 'pausar', 'reanudar'] },
        nombre: text(80),
        total_euros: money,
        llevo_euros: money,
        para_cuando: dayText,
        aporto_euros: money,
        recorte: text(80),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'objetivo') {
        const goal = await addSavingsGoal(ctx, { name: String(args.nombre ?? ''), targetEuros: Number(args.total_euros), savedEuros: args.llevo_euros, byDay: args.para_cuando });
        const plan = ideasBView(ctx).savings.find(({ goal: one }) => one.id === goal.id)!;
        return { result: { objetivo: goal, plan }, done: `${plan.verdict}${plan.cuts.length ? ` Recortes propuestos: ${plan.cuts.map((cut) => `${cut.label} (${euros(cut.cutCents)}/mes)`).join(', ')}.` : ''}` };
      }
      if (args.hacer === 'aportar') {
        const goal = await addSaved(ctx, args.nombre, Number(args.aporto_euros ?? args.llevo_euros));
        return { result: { objetivo: goal }, done: goal.status === 'lograda' ? `Objetivo logrado: ${euros(goal.savedCents)} para «${goal.name}».` : `Apartado: llevas ${euros(goal.savedCents)} de ${euros(goal.targetCents)} para «${goal.name}».` };
      }
      if (args.hacer === 'aceptar_recorte' || args.hacer === 'descartar_recorte') {
        if (!args.recorte) throw new ToolError('¿Qué recorte?');
        await decideCut(ctx, String(args.recorte), args.hacer === 'aceptar_recorte' ? 'aceptada' : 'descartada');
        return {
          result: { recorte: args.recorte },
          done: args.hacer === 'aceptar_recorte'
            ? 'Recorte aceptado como propuesta. No cancelo ni bajo nada sola: si es un fijo que quieres cancelar, dime «cancela…» y te pido el sí.'
            : 'Recorte descartado, no te lo vuelvo a proponer.',
        };
      }
      if (args.hacer === 'pausar' || args.hacer === 'reanudar') {
        const goal = await setGoalStatus(ctx, args.nombre, args.hacer === 'pausar' ? 'pausada' : 'activa');
        return { result: { objetivo: goal }, done: `Objetivo «${goal.name}» ${goal.status}.` };
      }
      const view = ideasBView(ctx);
      if (!view.savings.length) return { result: { objetivos: [] }, done: 'Sin objetivo de ahorro todavía. Dime para qué, cuánto y para cuándo, y lo contrasto con tu gasto real.' };
      return {
        result: { planes: view.savings },
        done: view.savings
          .map((plan) => `${plan.verdict}${plan.cuts.length ? ` Recortes: ${plan.cuts.map((cut) => `${cut.label} ${euros(cut.cutCents)}/mes (${cut.status})`).join(', ')}.` : ''}${plan.missing.length ? ` Falta: ${plan.missing.join('; ')}.` : ''}`)
          .join('\n'),
      };
    },
  },
  {
    name: 'factura_internet',
    description:
      'Factura de internet y buscar mejor tarifa. guardar: sus datos actuales (compañía, €/mes, velocidad, móvil y GB, permanencia). pegar: lee la factura pegada y guarda solo lo que dice, nombrando lo que falta. comparar: ofertas que ya tienes (compañía, €/mes, velocidad, móvil, permanencia, instalación, promo); primer y segundo año y si es igual o mejor de verdad. buscar: encarga a Helen buscar tarifas con su factura como referencia. cambiar: propone el cambio y pide su sí; con el sí va a Helen parando antes de contratar, o queda propuesto para él (via yo). ya_cambiada/ver: estado. Nunca contrata sola ni inventa tarifas.',
    status: 'Con tu factura de internet',
    when: (ctx) => mentions(ctx, /factura de internet|tarifa de internet|fibra|compania de internet|cambiar de internet|internet.*(?:caro|barato|tarifa)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'pegar', 'ver', 'comparar', 'buscar', 'cambiar', 'ya_cambiada'] },
        compania: text(60),
        euros_mes: money,
        velocidad_mb: { type: 'number', minimum: 0, maximum: 100_000 },
        subida_mb: { type: 'number', minimum: 0, maximum: 100_000 },
        movil: { type: 'boolean' },
        gb_movil: { type: 'number', minimum: 0, maximum: 10_000 },
        permanencia_hasta: dayText,
        texto_factura: text(20_000),
        oferta: text(120),
        via: { type: 'string', enum: ['helen', 'yo'] },
        ofertas: {
          type: 'array', maxItems: 20,
          items: {
            type: 'object',
            properties: {
              compania: text(60), euros_mes: money, velocidad_mb: { type: 'number', minimum: 0, maximum: 100_000 },
              subida_mb: { type: 'number', minimum: 0, maximum: 100_000 }, movil: { type: 'boolean' },
              gb_movil: { type: 'number', minimum: 0, maximum: 10_000 },
              permanencia_meses: { type: 'integer', minimum: 0, maximum: 36 },
              instalacion_euros: money, promo_meses: { type: 'integer', minimum: 0, maximum: 24 }, promo_euros_mes: money, url: text(1000),
            },
            required: ['compania', 'euros_mes'],
          },
        },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'guardar' || args.hacer === 'pegar') {
        const { bill, missing } = await saveInternetBill(ctx, {
          text: args.hacer === 'pegar' ? String(args.texto_factura ?? '') : undefined,
          provider: args.compania,
          monthlyEuros: args.euros_mes,
          speedMbps: args.velocidad_mb,
          uploadMbps: args.subida_mb,
          includesMobile: args.movil,
          mobileGb: args.gb_movil,
          permanenceUntil: args.permanencia_hasta,
        });
        return {
          result: { factura: bill, falta: missing },
          done: `Internet apuntado: ${bill.provider}, ${euros(bill.monthlyCents)}/mes${bill.speedMbps ? `, ${bill.speedMbps} Mb` : ''}${bill.includesMobile ? `, con móvil${bill.mobileGb ? ` de ${bill.mobileGb} GB` : ''}` : ''}${bill.permanenceUntil ? `, permanencia hasta el ${bill.permanenceUntil}` : ''}.${missing.length ? ` No consta: ${missing.join(', ')}.` : ''} Dime «busca mejor tarifa» y se lo encargo a Helen.`,
        };
      }
      if (args.hacer === 'buscar') {
        const done = await delegateTariffSearch(ctx);
        return { result: { hecho: done }, done };
      }
      if (args.hacer === 'comparar') {
        const ranked = await compareTariffsAndSave(
          ctx,
          (args.ofertas ?? []).map((offer: any) => ({
            provider: offer.compania,
            monthlyEuros: Number(offer.euros_mes),
            speedMbps: offer.velocidad_mb,
            uploadMbps: offer.subida_mb,
            includesMobile: offer.movil,
            mobileGb: offer.gb_movil,
            permanenceMonths: offer.permanencia_meses,
            installEuros: offer.instalacion_euros,
            promoMonths: offer.promo_meses,
            promoMonthlyEuros: offer.promo_euros_mes,
            url: offer.url,
          })),
        );
        const best = ranked[0]!;
        return {
          result: { ordenadas: ranked.map((one) => ({ id: one.id, compania: one.provider, porque: one.why, avisos: one.warnings, igual_o_mejor: one.sameOrBetter })) },
          done: `La mejor: ${best.provider}, ${best.why}.${best.warnings.length ? ` Ojo: ${best.warnings.join('; ')}.` : ''} No cambio nada sin tu sí.`,
        };
      }
      if (args.hacer === 'cambiar') {
        const view = ideasBView(ctx);
        const offer = view.internet.ranked.find(({ id }) => id === args.oferta) ?? view.internet.ranked[0];
        if (!offer) throw new ToolError('No hay ninguna tarifa comparada. Primero compara o encarga la búsqueda a Helen.');
        const via = args.via === 'yo' ? 'yo' : 'helen';
        return {
          result: { propuesta: offer, falta_su_si: true },
          ask: {
            question: `¿Cambio tu internet a ${offer.provider} por ${euros(offer.monthlyCents)}/mes?`,
            detail: `${offer.why}.${offer.warnings.length ? ` Ojo: ${offer.warnings.join('; ')}.` : ''} ${via === 'helen' ? 'Se lo dejo a Helen y para antes de contratar.' : 'Te dejo el enlace para contratarlo tú.'}`,
            confirm: 'Sí, cambia',
            cancel: 'No',
            run: { tool: 'factura_internet_ok', args: { oferta: offer.id, via } },
          },
        };
      }
      if (args.hacer === 'ya_cambiada') {
        const bill = await markTariffSwitched(ctx, args.oferta);
        return { result: { factura: bill }, done: `Apuntado: ahora estás con ${bill.provider}, ${euros(bill.monthlyCents)}/mes.` };
      }
      const view = ideasBView(ctx);
      if (!view.internet.bill) return { result: {}, done: 'Sin factura de internet guardada. Pégamela o dime compañía y cuánto pagas.' };
      return {
        result: { factura: view.internet.bill, tarifas: view.internet.ranked, estado: view.internet.status },
        done: `Pagas ${euros(view.internet.bill.monthlyCents)}/mes con ${view.internet.bill.provider}${view.internet.bill.permanenceUntil ? `, permanencia hasta el ${view.internet.bill.permanenceUntil}` : ''}.${view.internet.ranked.length ? ` Mejor tarifa comparada: ${view.internet.ranked[0]!.provider}, ${view.internet.ranked[0]!.why}.` : ' Sin tarifas comparadas todavía.'}`,
      };
    },
  },
  {
    name: 'factura_internet_ok',
    description: 'Cambia la tarifa que él aprobó delegando en Helen, parando antes de contratar, o la deja propuesta para él. Nunca contrata sola.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { oferta: text(120), via: { type: 'string', enum: ['helen', 'yo'] } }, required: ['via'] },
    async run({ oferta, via }: { oferta?: string; via: 'helen' | 'yo' }, context) {
      const out = await proposeTariffSwitch(own(context), oferta, via);
      return { result: { oferta: out.offer.id }, done: out.done };
    },
  },
  {
    name: 'seguro_coche',
    description:
      'Seguro de coche: misma cobertura por menos, comparada campo a campo. guardar: su póliza actual (aseguradora, prima anual, renovación, coberturas). pegar: lee la póliza pegada y guarda solo lo que dice. comparar: presupuestos que ya tienes con sus coberturas; «misma cobertura» solo si cada campo consta igual o mejor, «sin dato» no cuenta como igual. buscar: encarga a Helen presupuestos con su cobertura campo a campo. cambiar: propone el cambio y pide su sí; con el sí va a Helen parando antes de contratar o cancelar, o queda propuesto para él (via yo). ya_cambiado/ver: estado. Nunca contrata ni cancela sola ni inventa primas.',
    status: 'Con tu seguro de coche',
    when: (ctx) => mentions(ctx, /seguro de coche|seguro del coche|poliza|prima del seguro|cambiar de seguro/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'pegar', 'ver', 'comparar', 'buscar', 'cambiar', 'ya_cambiado'] },
        aseguradora: text(60),
        prima_anual_euros: money,
        renueva: dayText,
        coche: text(80),
        texto_poliza: text(20_000),
        coberturas: coverageSchema,
        presupuesto: text(120),
        via: { type: 'string', enum: ['helen', 'yo'] },
        presupuestos: {
          type: 'array', maxItems: 20,
          items: {
            type: 'object',
            properties: { aseguradora: text(60), prima_anual_euros: money, coberturas: coverageSchema, url: text(1000), nota: text(200) },
            required: ['aseguradora', 'prima_anual_euros'],
          },
        },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'guardar' || args.hacer === 'pegar') {
        const { policy, missing } = await saveCarPolicy(ctx, {
          text: args.hacer === 'pegar' ? String(args.texto_poliza ?? '') : undefined,
          insurer: args.aseguradora,
          annualEuros: args.prima_anual_euros,
          renewalDay: args.renueva,
          car: args.coche,
          coverage: args.coberturas ? coverageOf(args.coberturas) : undefined,
        });
        return {
          result: { poliza: policy, falta: missing },
          done: `Seguro apuntado: ${policy.insurer}, ${euros(policy.annualCents)}/año${policy.renewalDay ? `, renueva el ${policy.renewalDay}` : ''}.${missing.length ? ` No consta: ${missing.join(', ')}.` : ''} Dime «busca la misma cobertura por menos» y se lo encargo a Helen.`,
        };
      }
      if (args.hacer === 'buscar') {
        const done = await delegateCarQuotes(ctx);
        return { result: { hecho: done }, done };
      }
      if (args.hacer === 'comparar') {
        const ranked = await compareCarQuotesAndSave(
          ctx,
          (args.presupuestos ?? []).map((quote: any) => ({
            insurer: quote.aseguradora,
            annualEuros: Number(quote.prima_anual_euros),
            coverage: coverageOf(quote.coberturas),
            url: quote.url,
            note: quote.nota,
          })),
        );
        const best = ranked[0]!;
        return {
          result: { ordenados: ranked.map((one) => ({ id: one.id, aseguradora: one.insurer, porque: one.why, misma_cobertura: one.sameCover, campos: one.rows })) },
          done: `El mejor: ${best.insurer}, ${best.why}. No cambio nada sin tu sí.`,
        };
      }
      if (args.hacer === 'cambiar') {
        const view = ideasBView(ctx);
        const quote = view.car.ranked.find(({ id }) => id === args.presupuesto) ?? view.car.ranked[0];
        if (!quote) throw new ToolError('No hay ningún presupuesto comparado. Primero compara o encarga la búsqueda a Helen.');
        const via = args.via === 'yo' ? 'yo' : 'helen';
        return {
          result: { propuesta: quote, falta_su_si: true },
          ask: {
            question: `¿Cambio tu seguro de coche a ${quote.insurer} por ${euros(quote.annualCents)}/año?`,
            detail: `${quote.why}. ${via === 'helen' ? 'Se lo dejo a Helen y para antes de contratar o cancelar el actual, sin dejarte ni un día sin seguro.' : 'Te dejo el enlace para contratarlo tú, ojo con no quedarte sin seguro entre uno y otro.'}`,
            confirm: 'Sí, cambia',
            cancel: 'No',
            run: { tool: 'seguro_coche_ok', args: { presupuesto: quote.id, via } },
          },
        };
      }
      if (args.hacer === 'ya_cambiado') {
        const policy = await markCarSwitched(ctx, args.presupuesto);
        return { result: { poliza: policy }, done: `Apuntado: ahora estás con ${policy.insurer}, ${euros(policy.annualCents)}/año.` };
      }
      const view = ideasBView(ctx);
      if (!view.car.policy) return { result: {}, done: 'Sin póliza de coche guardada. Pégamela o dime aseguradora, prima y coberturas.' };
      return {
        result: { poliza: view.car.policy, presupuestos: view.car.ranked, estado: view.car.status },
        done: `Pagas ${euros(view.car.policy.annualCents)}/año con ${view.car.policy.insurer}${view.car.policy.renewalDay ? `, renueva el ${view.car.policy.renewalDay}` : ''}.${view.car.ranked.length ? ` Mejor presupuesto: ${view.car.ranked[0]!.insurer}, ${view.car.ranked[0]!.why}.` : ' Sin presupuestos comparados todavía.'}`,
      };
    },
  },
  {
    name: 'seguro_coche_ok',
    description: 'Cambia el seguro que él aprobó delegando en Helen, parando antes de contratar o cancelar, o lo deja propuesto para él. Nunca contrata ni cancela sola.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { presupuesto: text(120), via: { type: 'string', enum: ['helen', 'yo'] } }, required: ['via'] },
    async run({ presupuesto, via }: { presupuesto?: string; via: 'helen' | 'yo' }, context) {
      const out = await proposeCarSwitch(own(context), presupuesto, via);
      return { result: { presupuesto: out.quote.id }, done: out.done };
    },
  },
  {
    name: 'romper_habito',
    description:
      'Romper un hábito con avisos antes del desencadenante, sin juicio. crear: hábito, horas y contextos en los que pica, plan si-entonces y sustituto; avisa unos minutos antes. pica: apunta un momento en que pica y el patrón (horas y contextos) sale contando. patron: el patrón y la racha. resistio/recaida: marca el día; una recaída es un dato, sin castigo y sin borrar lo ganado, y la fuerza del hábito nuevo es la de la profesora (lote 3). ver/pausar/reanudar/cerrar. Si hay dependencia o síntomas, se dice claro y se manda a un profesional.',
    status: 'Con tu hábito',
    when: (ctx) => mentions(ctx, /romper.*habito|dejar de|recaida|resisti|me pica|desencadenante|habito que quiero/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'ver', 'pica', 'patron', 'resistio', 'recaida', 'pausar', 'reanudar', 'cerrar'] },
        habito: text(120),
        horas: { type: 'array', items: text(5), maxItems: 8 },
        contextos: { type: 'array', items: text(80), maxItems: 8 },
        plan_si_entonces: text(300),
        sustituto: text(160),
        avisar_minutos_antes: { type: 'integer', minimum: 1, maximum: 180 },
        contexto: text(80),
        dia: dayText,
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'crear') {
        const { plan, referral } = await addHabitPlan(ctx, {
          habit: String(args.habito ?? ''),
          triggerTimes: args.horas,
          triggerContexts: args.contextos,
          ifThen: args.plan_si_entonces,
          replacement: args.sustituto,
          leadMinutes: args.avisar_minutos_antes,
        });
        const view = ideasBView(ctx).habits.find(({ plan: one }) => one.id === plan.id)!;
        return { result: { habito: plan, vista: view }, done: `${view.text}${referral ? ` ${referral}` : ''}` };
      }
      if (args.hacer === 'pica') {
        const { plan, pattern } = await noteHabitMoment(ctx, args.habito, args.contexto);
        return { result: { habito: plan.id, patron: pattern }, done: `Apuntado. ${pattern.text} Tu plan: ${plan.ifThen}` };
      }
      if (args.hacer === 'patron') {
        const { plan, pattern } = habitPatternOf(ctx, args.habito);
        const view = ideasBView(ctx).habits.find(({ plan: one }) => one.id === plan.id)!;
        return { result: { patron: pattern, vista: view }, done: `${pattern.text} ${view.text}` };
      }
      if (args.hacer === 'resistio' || args.hacer === 'recaida') {
        const { plan, done } = await markHabitDay(ctx, args.habito, args.hacer === 'resistio' ? 'resistio' : 'recaida', args.dia);
        return { result: { habito: plan.id }, done };
      }
      if (args.hacer === 'pausar' || args.hacer === 'reanudar' || args.hacer === 'cerrar') {
        const plan = await setHabitStatus(ctx, args.habito, args.hacer === 'pausar' ? 'pausado' : args.hacer === 'reanudar' ? 'activo' : 'cerrado');
        return { result: { habito: plan }, done: `Hábito «${plan.habit}» ${plan.status}: ${plan.status === 'activo' ? 'vuelvo a avisar antes del desencadenante' : 'no aviso ni cuento días, y lo ganado queda guardado'}.` };
      }
      const view = ideasBView(ctx);
      if (!view.habits.length) return { result: { habitos: [] }, done: 'Sin hábito que romper todavía. Dime cuál, cuándo pica y qué harás en vez de eso.' };
      return {
        result: { habitos: view.habits },
        done: view.habits.map((one) => `${one.text}${one.referral ? ` ${one.referral}` : ''}`).join('\n'),
      };
    },
  },
];
