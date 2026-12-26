/**
 * Ideas A by voice and chat (lote 7): subscriptions, triage and day plan,
 * comparator with reviews, style and look book, price drop watching, memory
 * import, personal panel and morning newspaper. Cancelling, buying and
 * claiming always ask first and end in Helen's queue or in his hands; Ellen
 * never pays, cancels or claims alone, and never invents a price or a review.
 */
import { euros } from '../../lib/ideas.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import {
  addGarment,
  addSource,
  cancelSubscription,
  claimDrop,
  closeWatch,
  compareAndSave,
  delegateComparison,
  delegatePriceCheck,
  delegatePurchase,
  ideasView,
  keepSubscription,
  markCancelled,
  markClaimed,
  outfitsOf,
  planOf,
  readIdeas,
  recordPrice,
  refreshMorning,
  saveOutfit,
  saveStyle,
  startMemoryImport,
  subscriptionsOf,
  undoMemoryImport,
  chooseMemoryImport,
  watchPrice,
} from '../ideas.ts';
import { ToolError, type HelenTool } from '../tool.ts';

const text = (max = 300) => ({ type: 'string', maxLength: max });
const money = { type: 'number', minimum: 0, maximum: 100_000 };

export const ideasTools: HelenTool[] = [
  {
    name: 'suscripciones',
    description:
      'Suscripciones olvidadas: ver detecta en el correo (renovaciones, pruebas, facturas) y en sus cuentas (fijos y cargos repetidos) qué paga, cuánto al año y señales de olvidada, sin afirmar que lo esté. queda: la marca como querida. cancelar: propone cancelarla y pide su sí; con el sí va a la cola de Helen (via helen) o queda propuesta con la página del servicio para que lo haga él (via yo). ya_cancelada: solo cuando él dice que ya la canceló. Nunca cancela sola ni entra con su contraseña.',
    status: 'Mirando tus suscripciones',
    when: (ctx) => mentions(ctx, /suscripcion|suscripciones|renueva|renovacion|prueba gratis|que estoy pagando|cancelar (?:netflix|spotify|la suscripcion|el plan)/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['ver', 'queda', 'cancelar', 'ya_cancelada'] }, cual: text(120), via: { type: 'string', enum: ['helen', 'yo'] } },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const list = subscriptionsOf(ctx);
        const year = list.filter(({ status }) => status !== 'cancelada_por_el').reduce((sum, one) => sum + (one.annualCents ?? 0), 0);
        return {
          result: { suscripciones: list, total_ano: euros(year), ojo: ctx.google !== 'connected' ? 'Google sin conectar: solo salen de tus cuentas, no del correo.' : undefined },
          done: list.length
            ? `Pagas ${list.length} suscripciones detectadas, ${euros(year)} al año: ${list.slice(0, 6).map((one) => `${one.who}${one.cents !== undefined ? ` ${euros(one.cents)}/${one.period}` : ''}${one.signals.length ? ` (${one.signals[0]})` : ''}`).join('; ')}. Dime cuál cancelamos y te pido el sí antes de nada.`
            : 'No detecto suscripciones en tu correo ni en tus cuentas. Si Google no está conectado, el correo no se lee.',
        };
      }
      const cual = String(args.cual ?? '');
      if (!cual) throw new ToolError('¿Cuál de ellas?');
      if (args.hacer === 'queda') {
        const one = await keepSubscription(ctx, cual);
        return { result: { suscripcion: one }, done: `${one.who} se queda. No te la vuelvo a proponer como olvidada.` };
      }
      if (args.hacer === 'ya_cancelada') {
        const one = await markCancelled(ctx, cual);
        return { result: { suscripcion: one }, done: `Apuntado: ${one.who} cancelada por ti. Ya no cuenta en el total del año.` };
      }
      const one = subscriptionsOf(ctx).find((item) => item.id === cual || item.who.toLowerCase().includes(cual.toLowerCase()));
      if (!one) throw new ToolError(`No encuentro la suscripción «${cual}» entre las detectadas.`);
      const via = args.via === 'yo' ? 'yo' : 'helen';
      return {
        result: { propuesta: one, falta_su_si: true },
        ask: {
          question: `¿Cancelo ${one.who}${one.annualCents ? ` y te ahorras ${euros(one.annualCents)} al año` : ''}?`,
          detail:
            via === 'helen'
              ? 'Se lo dejo a Helen en su cola. Si el servicio pide tu contraseña, un código o pagar, parará y te preguntará. No consta cancelada hasta confirmarlo.'
              : 'Te dejo la página del servicio para cancelarla tú con tu cuenta; yo no entro con tu contraseña.',
          confirm: 'Sí, cancélala',
          cancel: 'No, se queda',
          run: { tool: 'suscripciones_ok', args: { id: one.id, via } },
        },
      };
    },
  },
  {
    name: 'suscripciones_ok',
    description: 'Cancela la suscripción que él aprobó, delegando en Helen o dejándola propuesta para él. Nunca entra con su contraseña.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(120), via: { type: 'string', enum: ['helen', 'yo'] } }, required: ['id', 'via'] },
    async run({ id, via }: { id: string; via: 'helen' | 'yo' }, context) {
      const out = await cancelSubscription(own(context), id, via);
      return { result: { suscripcion: out.subscription }, done: out.done };
    },
  },
  {
    name: 'triaje_dia',
    description:
      'Triaje a solo el correo importante (con el porqué) y plan del día desde correo, calendario y tareas. No archiva ni borra: para decidir asuntos, bandeja.',
    status: 'Ordenando tu día',
    readOnly: true,
    when: (ctx) => mentions(ctx, /plan del dia|que tengo hoy|correo importante|solo lo importante|triaje|bandeja|como va el dia|resumen del dia/),
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['importante', 'plan'] } }, required: ['hacer'] },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      const view = await ideasView(ctx);
      if (args.hacer === 'importante') {
        const { important, waitingCount } = view.triage;
        return {
          result: { importante: important.map(({ matter, why }) => ({ quien: matter.who, que: matter.what, cuando: matter.due, porque: why })), puede_esperar: waitingCount },
          done: important.length
            ? `Solo esto importa del correo: ${important.slice(0, 5).map(({ matter, why }) => `${matter.who}: ${matter.what} (${why})`).join('; ')}. Lo demás, ${waitingCount}, puede esperar. No he archivado nada.`
            : `Del correo no hay nada importante sin decidir${waitingCount ? `; ${waitingCount} puede${waitingCount === 1 ? '' : 'n'} esperar` : ''}.`,
        };
      }
      const plan = await planOf(ctx);
      return { result: { plan: plan.blocks }, done: plan.text };
    },
  },
  {
    name: 'comparador',
    description:
      'Mejor versión al mejor precio con reseñas. buscar: encarga a Helen buscar ofertas con reseñas y su fuente (no compra). comparar: ofertas que ya tienes (tienda, precio, envío, tamaño, reseñas con fuente); ordena por total con envío, €/unidad y reseñas ponderadas, y nombra la más barata y la mejor relación calidad-precio. fuente: configura una tienda/fuente con su dirección pública de búsqueda con {q}, sin credenciales. comprar: propone comprar una oferta guardada y pide su sí; con el sí va a Helen parando antes de pagar si el total cambia. Nunca paga sola ni inventa precios o reseñas. Para el súper, especialista_compra.',
    status: 'Comparando precios y reseñas',
    when: (ctx) => mentions(ctx, /mejor precio|comparar|comparador|resenas|que (?:auriculares|movil|portatil|zapatillas|reloj)|comprar (?:unos|unas|un|una)|ofertas de/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['buscar', 'comparar', 'fuente', 'comprar', 'ver'] },
        que: text(200),
        presupuesto_euros: money,
        fuente: text(80),
        url_busqueda: text(600),
        comparacion: text(120),
        oferta: text(120),
        ofertas: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              que: text(160), marca: text(60), tienda: text(80), euros: money, envio_euros: money,
              cantidad: { type: 'number', minimum: 0, maximum: 100_000 }, unidad: text(20), url: text(1000),
              garantia_meses: { type: 'integer', minimum: 0, maximum: 120 }, devolucion_dias: { type: 'integer', minimum: 0, maximum: 365 },
              etiquetas: { type: 'array', items: text(40), maxItems: 12 },
              resenas: {
                type: 'array', maxItems: 10,
                items: {
                  type: 'object',
                  properties: { fuente: text(60), nota: { type: 'number', minimum: 0, maximum: 5 }, cuantas: { type: 'integer', minimum: 0, maximum: 10_000_000 }, url: text(1000), a_favor: { type: 'array', items: text(90), maxItems: 8 }, en_contra: { type: 'array', items: text(90), maxItems: 8 } },
                  required: ['fuente', 'nota', 'cuantas'],
                },
              },
            },
            required: ['tienda', 'euros'],
          },
        },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = await ideasView(ctx);
        return { result: { fuentes: view.sources, comparaciones: view.comparisons.map(({ id, what, at, ranked }) => ({ id, que: what, cuando: at, mejor: ranked[0] && { producto: ranked[0].what, tienda: ranked[0].shop, total: euros(ranked[0].totalCents), porque: ranked[0].why, resenas: ranked[0].review.text } })) } };
      }
      if (args.hacer === 'fuente') {
        const source = await addSource(ctx, { name: String(args.fuente ?? args.que ?? ''), searchUrl: args.url_busqueda });
        return { result: { fuente: source }, done: `Fuente guardada: ${source.name}${source.searchUrl ? ` (${source.searchUrl})` : ''}. La usaré al encargar comparaciones a Helen.` };
      }
      if (args.hacer === 'buscar') {
        const done = await delegateComparison(ctx, String(args.que ?? ''), args.presupuesto_euros);
        return { result: { hecho: done }, done };
      }
      if (args.hacer === 'comprar') {
        const comparisons = readIdeas(ctx).comparisons ?? [];
        const comparison = comparisons.find(({ id }) => id === args.comparacion) ?? comparisons.at(-1);
        if (!comparison) throw new ToolError('No hay ninguna comparación guardada. Primero busca o compara ofertas.');
        const offer = comparison.ranked.find(({ id }) => id === args.oferta) ?? comparison.ranked[0]!;
        return {
          result: { propuesta: offer, falta_su_si: true },
          ask: {
            question: `¿Compro ${offer.what}${offer.brand ? ` de ${offer.brand}` : ''} en ${offer.shop} por ${euros(offer.totalCents)} con envío?`,
            detail: `Se lo dejo a Helen en su cola. ${offer.review.text} Si el total cambia al pagar, parará y te pedirá el sí con el total exacto: nunca paga sola un total distinto.`,
            confirm: 'Sí, cómpralo',
            cancel: 'No',
            run: { tool: 'comparador_ok', args: { comparacion: comparison.id, oferta: offer.id } },
          },
        };
      }
      const offers = (args.ofertas ?? []).map((offer: any) => ({
        what: offer.que ?? args.que ?? '',
        brand: offer.marca,
        shop: offer.tienda,
        euros: Number(offer.euros),
        shippingEuros: offer.envio_euros,
        amount: offer.cantidad,
        unit: offer.unidad,
        url: offer.url,
        warrantyMonths: offer.garantia_meses,
        returnDays: offer.devolucion_dias,
        tags: offer.etiquetas,
        reviews: (offer.resenas ?? []).map((review: any) => ({ source: review.fuente, rating: Number(review.nota), count: Number(review.cuantas), url: review.url, pros: review.a_favor, cons: review.en_contra })),
      }));
      const { id, ranked } = await compareAndSave(ctx, String(args.que ?? offers[0]?.what ?? ''), offers);
      const best = ranked[0]!;
      const cheapest = [...ranked].sort((a, b) => a.totalCents - b.totalCents)[0]!;
      return {
        result: {
          comparacion: id,
          ordenadas: ranked.map((one) => ({ id: one.id, producto: one.what, marca: one.brand, tienda: one.shop, total: euros(one.totalCents), por_unidad: one.unitCents !== undefined ? `${euros(one.unitCents)}/${one.per}` : undefined, porque: one.why, resenas: one.review.text, url: one.url })),
        },
        done: `La mejor relación calidad-precio: ${best.what}${best.brand ? ` de ${best.brand}` : ''} en ${best.shop}, ${euros(best.totalCents)} con envío. ${best.review.text}${cheapest !== best ? ` La más barata es ${cheapest.what} en ${cheapest.shop} por ${euros(cheapest.totalCents)}.` : ''} No compro nada sin tu sí.`,
      };
    },
  },
  {
    name: 'comparador_ok',
    description: 'Compra la oferta que él aprobó delegando en Helen, parando antes de pagar si el total cambia.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { comparacion: text(120), oferta: text(120) }, required: ['comparacion'] },
    async run({ comparacion, oferta }: { comparacion: string; oferta?: string }, context) {
      const done = await delegatePurchase(own(context), comparacion, oferta);
      return { result: { hecho: done }, done };
    },
  },
  {
    name: 'estilo',
    description:
      'Perfil de estilo y look book. perfil: guarda tallas, colores, estilos y marcas que le gustan, lo que evitar y presupuesto. prenda: añade una prenda a su armario (tipo arriba/abajo/calzado/abrigo/accesorio/vestido, color, estilo, temporada, foto de Drive si la hay). conjuntos: propone conjuntos con lo que tiene, por ocasión y temporada. guardar_conjunto: guarda uno propuesto. ver: perfil, prendas y conjuntos. Las fotos van en su Drive si Google está conectado; aquí solo el enlace.',
    status: 'Con tu estilo',
    when: (ctx) => mentions(ctx, /estilo|look ?book|que me pongo|conjunto|armario|prenda|ropa|talla|outfit/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['perfil', 'prenda', 'conjuntos', 'guardar_conjunto', 'ver'] },
        colores: { type: 'array', items: text(40), maxItems: 20 },
        estilos: { type: 'array', items: text(40), maxItems: 20 },
        marcas: { type: 'array', items: text(40), maxItems: 20 },
        evitar: { type: 'array', items: text(40), maxItems: 20 },
        tallas: { type: 'object', additionalProperties: text(20) },
        presupuesto_euros: money,
        nota: text(300),
        prenda: text(120),
        tipo: { type: 'string', enum: ['arriba', 'abajo', 'calzado', 'abrigo', 'accesorio', 'vestido'] },
        color: text(40),
        estilo_prenda: text(40),
        temporada: { type: 'string', enum: ['verano', 'invierno', 'entretiempo', 'todo'] },
        foto_url: text(1000),
        ocasion: text(80),
        conjunto: text(160),
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = await ideasView(ctx);
        return {
          result: { perfil: view.style, prendas: view.garments, conjuntos: view.outfits, ojo: ctx.google !== 'connected' ? 'Google sin conectar: las fotos del look book no van a Drive todavía.' : undefined },
          done: `Tu estilo: ${[...view.style.colors, ...view.style.styles].join(', ') || 'sin definir todavía'}. Look book: ${view.garments.length} prendas y ${view.outfits.filter(({ saved }) => saved).length} conjuntos guardados.`,
        };
      }
      if (args.hacer === 'perfil') {
        const style = await saveStyle(ctx, {
          colors: args.colores,
          styles: args.estilos,
          brands: args.marcas,
          avoid: args.evitar,
          sizes: args.tallas,
          budgetCents: args.presupuesto_euros === undefined ? undefined : Math.round(Number(args.presupuesto_euros) * 100),
          note: args.nota,
        });
        return { result: { perfil: style }, done: `Perfil de estilo guardado: ${[...style.colors, ...style.styles].join(', ') || 'sin colores ni estilos todavía'}${style.avoid.length ? `; a evitar: ${style.avoid.join(', ')}` : ''}.` };
      }
      if (args.hacer === 'prenda') {
        if (!args.tipo) throw new ToolError('¿Qué tipo de prenda es: arriba, abajo, calzado, abrigo, accesorio o vestido?');
        const garment = await addGarment(ctx, { name: String(args.prenda ?? ''), kind: args.tipo, color: args.color, style: args.estilo_prenda, season: args.temporada, photoUrl: args.foto_url });
        return { result: { prenda: garment }, done: `Al look book: ${garment.name}${garment.color ? ` (${garment.color})` : ''}.${garment.photoUrl ? ' Con su foto de Drive.' : ctx.google !== 'connected' ? ' Sin foto: Google no está conectado para guardarla en Drive.' : ''}` };
      }
      if (args.hacer === 'guardar_conjunto') {
        const outfit = await saveOutfit(ctx, String(args.conjunto ?? ''), true);
        return { result: { conjunto: outfit }, done: `Conjunto guardado: ${outfit.name}.` };
      }
      const outfits = await outfitsOf(ctx, { occasion: args.ocasion, season: args.temporada });
      return {
        result: { conjuntos: outfits },
        done: outfits.length
          ? `Con lo que tienes${args.ocasion ? ` para ${args.ocasion}` : ''}: ${outfits.map((one) => `${one.name} (${one.why})`).join('; ')}. Dime cuál guardo.`
          : 'Con las prendas del look book aún no sale un conjunto: añade al menos una parte de arriba y una de abajo, o un vestido.',
      };
    },
  },
  {
    name: 'vigilancia_precios',
    description:
      'Vigilar bajadas de precio de compras ya hechas y proponer reclamar la diferencia. vigilar: apunta una compra (qué, tienda, cuánto pagó, cuándo, plazo de reclamación si se sabe). precio_ahora: apunta el precio actual que él o Helen han visto; Ellen no entra en tiendas con su cuenta. revisar: encarga a Helen revisar los precios vigilados. reclamar: propone reclamar la diferencia y pide su sí; con el sí va a Helen o le deja el texto para enviarlo él. ya_reclamada/cerrar: estado. Nunca reclama sola.',
    status: 'Vigilando precios',
    when: (ctx) => mentions(ctx, /bajado de precio|bajada de precio|reclamar|vigila.*precio|precio.*(?:bajo|bajado)|ajuste de precio/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['vigilar', 'precio_ahora', 'revisar', 'reclamar', 'ya_reclamada', 'cerrar', 'ver'] },
        que: text(160),
        tienda: text(80),
        pague_euros: money,
        ahora_euros: money,
        dia_compra: text(10),
        url: text(1000),
        plazo_dias: { type: 'integer', minimum: 1, maximum: 365 },
        via: { type: 'string', enum: ['helen', 'yo'] },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = await ideasView(ctx);
        return {
          result: { vigilados: view.priceWatches, bajadas: view.drops.map(({ watch, why, worth }) => ({ que: watch.what, tienda: watch.shop, porque: why, compensa: worth })) },
          done: view.priceWatches.length
            ? `Vigilo ${view.priceWatches.filter(({ status }) => status === 'vigilando' || status === 'bajada').length} precios.${view.drops.filter(({ worth }) => worth).length ? ` Bajadas reclamables: ${view.drops.filter(({ worth }) => worth).map(({ watch, why }) => `${watch.what} (${why})`).join('; ')}.` : ' Sin bajadas que compense reclamar.'}`
            : 'No vigilo ningún precio todavía. Dime qué compraste, dónde y por cuánto.',
        };
      }
      if (args.hacer === 'vigilar') {
        const watch = await watchPrice(ctx, { what: String(args.que ?? ''), shop: String(args.tienda ?? ''), paidEuros: Number(args.pague_euros), boughtDay: args.dia_compra, url: args.url, claimDays: args.plazo_dias });
        return { result: { vigilancia: watch }, done: `Vigilando ${watch.what} en ${watch.shop}: pagaste ${euros(watch.paidCents)} el ${watch.boughtDay}. Si baja dentro de ${watch.claimDays ?? 30} días, te propongo reclamar la diferencia.` };
      }
      if (args.hacer === 'revisar') {
        const done = await delegatePriceCheck(ctx);
        return { result: { hecho: done }, done };
      }
      const que = String(args.que ?? '');
      if (!que) throw new ToolError('¿De qué compra?');
      if (args.hacer === 'precio_ahora') {
        const { watch, claim } = await recordPrice(ctx, que, Number(args.ahora_euros));
        return {
          result: { vigilancia: watch, bajada: claim ? { porque: claim.why, compensa: claim.worth } : null },
          done: claim
            ? `${watch.what} bajó a ${euros(watch.currentCents!)}: ${claim.why}.${claim.worth ? ' Dime «reclama» y te pido el sí antes de nada.' : ''}`
            : `${watch.what} sigue a ${euros(watch.currentCents!)} o más: sin bajada que reclamar.`,
        };
      }
      if (args.hacer === 'ya_reclamada') {
        const watch = await markClaimed(ctx, que);
        return { result: { vigilancia: watch }, done: `Apuntado: diferencia de ${watch.what} reclamada por ti.` };
      }
      if (args.hacer === 'cerrar') {
        const watch = await closeWatch(ctx, que);
        return { result: { vigilancia: watch }, done: `Dejo de vigilar ${watch.what}.` };
      }
      const view = await ideasView(ctx);
      const claim = view.drops.find(({ watch }) => watch.id === que || watch.what.toLowerCase().includes(que.toLowerCase()));
      if (!claim) throw new ToolError(`«${que}» no tiene una bajada apuntada que reclamar. Primero apunta el precio de ahora o encarga la revisión a Helen.`);
      if (!claim.worth) throw new ToolError(`No compensa reclamar: ${claim.why}.`);
      const via = args.via === 'yo' ? 'yo' : 'helen';
      return {
        result: { propuesta: { que: claim.watch.what, diferencia: euros(claim.dropCents), porque: claim.why }, falta_su_si: true },
        ask: {
          question: `¿Reclamo a ${claim.watch.shop} los ${euros(claim.dropCents)} de diferencia de ${claim.watch.what}?`,
          detail: via === 'helen' ? 'Se lo dejo a Helen en su cola con el texto preparado. Si la tienda pide tu contraseña o datos que no tiene, parará y te preguntará.' : 'Te dejo el texto preparado para enviarlo tú a la tienda.',
          confirm: 'Sí, reclama',
          cancel: 'No',
          run: { tool: 'vigilancia_precios_ok', args: { id: claim.watch.id, via } },
        },
      };
    },
  },
  {
    name: 'vigilancia_precios_ok',
    description: 'Reclama la diferencia que él aprobó, delegando en Helen o dejándole el texto. Nunca reclama sin su sí.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(120), via: { type: 'string', enum: ['helen', 'yo'] } }, required: ['id', 'via'] },
    async run({ id, via }: { id: string; via: 'helen' | 'yo' }, context) {
      const out = await claimDrop(own(context), id, via);
      return { result: { vigilancia: out.watch, texto: out.draft }, done: out.done };
    },
  },
  {
    name: 'importar_memoria',
    description:
      'Importar memoria desde otra IA pegando su respuesta. pegar: él pega lo que la otra IA sabe de él (fuente: ChatGPT, Claude…); sale una lista de candidatos por temas, con lo sensible y lo ya guardado sin marcar, y las contraseñas o códigos fuera y solo contados. guardar: solo los ids que él haya marcado o dicho; pide su sí con cuántas cosas son, y quedan con autor «importado de X, elegido por Eneko» y fecha. deshacer: quita exactamente lo que guardó esa importación. ver: importaciones y candidatos esperando.',
    status: 'Leyendo lo que sabe la otra IA',
    when: (ctx) => mentions(ctx, /importar|otra ia|chatgpt|claude.*(?:sabe|recuerda)|pegar.*(?:memoria|respuesta)|lo que sabe de mi/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['pegar', 'guardar', 'deshacer', 'ver'] },
        fuente: text(60),
        texto: { type: 'string', maxLength: 60_000 },
        importacion: text(120),
        marcados: { type: 'array', items: text(20), maxItems: 200 },
      },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'ver') {
        const view = await ideasView(ctx);
        return { result: { importaciones: view.imports } };
      }
      if (args.hacer === 'pegar') {
        const imported = await startMemoryImport(ctx, String(args.fuente ?? 'otra IA'), String(args.texto ?? ''));
        const marked = imported.candidates.filter(({ selected }) => selected).length;
        return {
          result: { importacion: imported },
          done: `De ${imported.source} salen ${imported.candidates.length} cosas que recordar, ${marked} marcadas por defecto${imported.secretsLeftOut ? `; ${imported.secretsLeftOut} líneas con pinta de contraseña o código quedaron fuera y no se guardaron` : ''}. Míralas en Control, en Ideas, marca las que quieras y dime «guarda la memoria importada». Lo de salud o dinero y lo que ya tengo empieza sin marcar.`,
        };
      }
      if (args.hacer === 'deshacer') {
        return {
          result: { falta_su_si: true },
          ask: {
            question: '¿Deshago la última importación de memoria guardada?',
            detail: 'Quita exactamente los datos que guardó esa importación, con su autor y fecha. Lo demás que sé de ti no se toca.',
            confirm: 'Sí, deshazla',
            cancel: 'No',
            run: { tool: 'importar_memoria_ok', args: { hacer: 'deshacer', importacion: args.importacion } },
          },
        };
      }
      const view = await ideasView(ctx);
      const imported = view.imports.find(({ id }) => id === args.importacion) ?? view.imports.find(({ status }) => status === 'esperando_eleccion');
      if (!imported) throw new ToolError('No hay ninguna importación esperando tu elección. Pega primero la respuesta de la otra IA.');
      const marked: string[] = args.marcados?.length ? args.marcados : imported.candidates.filter(({ selected }) => selected).map(({ id }) => id);
      if (!marked.length) throw new ToolError('No has marcado nada que recordar.');
      return {
        result: { falta_su_si: true, cuantas: marked.length },
        ask: {
          question: `¿Guardo ${marked.length} cosas de ${imported.source} en tu memoria?`,
          detail: 'Quedan con autor y fecha («importado de ' + imported.source + ', elegido por Eneko») y se pueden deshacer enteras. Lo no marcado no se guarda.',
          confirm: 'Sí, guárdalas',
          cancel: 'No',
          run: { tool: 'importar_memoria_ok', args: { hacer: 'guardar', importacion: imported.id, marcados: marked } },
        },
      };
    },
  },
  {
    name: 'importar_memoria_ok',
    description: 'Guarda o deshace la importación de memoria que él aprobó.',
    approvedOnly: true,
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['guardar', 'deshacer'] }, importacion: text(120), marcados: { type: 'array', items: text(20), maxItems: 200 } },
      required: ['hacer'],
    },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      if (args.hacer === 'deshacer') {
        const undone = await undoMemoryImport(ctx, args.importacion);
        return { result: { importacion: undone }, done: `Importación de ${undone.source} deshecha: fuera los ${undone.factIds?.length ?? 0} datos que había guardado.` };
      }
      const saved = await chooseMemoryImport(ctx, args.importacion, args.marcados ?? []);
      return { result: { importacion: saved }, done: `Guardadas ${saved.factIds?.length ?? 0} cosas de ${saved.source} en tu memoria, con autor y fecha. Dime «deshaz la importación» si te arrepientes.` };
    },
  },
  {
    name: 'panel_dia',
    description:
      'Panel personal con todo lo que Ellen hace y periódico matutino imprimible. panel: correo, suscripciones, compras, estilo, memoria, casa y equipo/Helen en unas líneas, con lo que espera su sí; se refresca cada mañana y al pedirlo. periodico: calendario, entregas, plazos, tiempo y noticias de su perfil en texto listo para imprimir (en Control, en Ideas, con vista de impresión). Lo que no tiene datos se dice, no se inventa.',
    status: 'Preparando tu panel',
    when: (ctx) => mentions(ctx, /panel|periodico|resumen de (?:hoy|la manana)|todo lo que haces|imprimir.*(?:dia|periodico)/),
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['panel', 'periodico'] } }, required: ['hacer'] },
    async run(args: Record<string, any>, context) {
      const ctx = own(context);
      await refreshMorning(ctx);
      const view = await ideasView(ctx);
      if (args.hacer === 'periodico')
        return { result: { periodico: view.newspaper }, done: `${view.newspaper.text}\n\nImprimible en Control, en Ideas.` };
      return {
        result: { panel: view.panel, falta: view.missing },
        done: `Tu panel de hoy${view.panel.waitingTotal ? `, con ${view.panel.waitingTotal} cosas esperando tu sí` : ''}:\n${view.panel.text}`,
      };
    },
  },
];
