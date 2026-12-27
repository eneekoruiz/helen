/**
 * Ideas A by voice and chat (lote 7): subscriptions, triage and day plan, comparator with reviews, style and look book,
 * price drops, memory import, personal panel and morning newspaper. Helen never pays, cancels or claims, and never invents
 * a price or a review.
 */
import { euros } from '../../lib/ideas.ts';
import { own } from '../context.ts';
import { link, mentions } from '../extras/shared.ts';
import {
  addGarment,
  cancelSubscription,
  claimDrop,
  closeWatch,
  compareAndSave,
  checkPrices,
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
      'Suscripciones olvidadas: ver detecta en el correo (renovaciones, pruebas, facturas) y en sus cuentas (fijos y cargos repetidos) qué paga, cuánto al año y señales de olvidada, sin afirmar que lo esté. queda: la marca como querida. cancelar: le das la página donde la cancela él. ya_cancelada: solo cuando él dice que ya la canceló. Tú no la cancelas ni entras con su contraseña.',
    status: 'Mirando tus suscripciones',
    when: (ctx) => mentions(ctx, /suscripcion|suscripciones|renueva|renovacion|prueba gratis|que estoy pagando|cancelar (?:netflix|spotify|la suscripcion|el plan)/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['ver', 'queda', 'cancelar', 'ya_cancelada'] }, cual: text(120) },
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
            ? `Pagas ${list.length} suscripciones detectadas, ${euros(year)} al año: ${list.slice(0, 6).map((one) => `${one.who}${one.cents !== undefined ? ` ${euros(one.cents)}/${one.period}` : ''}${one.signals.length ? ` (${one.signals[0]})` : ''}`).join('; ')}. Dime cuál quieres cancelar y te doy la página.`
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
      const out = await cancelSubscription(ctx, one.id);
      return { result: { suscripcion: out.subscription }, done: out.done, ...link(`Cancelar ${one.who}`, one.link) };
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
      'Mejor versión al mejor precio con reseñas. Primero busca ofertas de verdad con buscar_en_internet (tienda, precio, enlace, reseñas) o usa las que traiga él, y luego comparar: ordena por total con envío, €/unidad y reseñas ponderadas, y nombra la más barata y la mejor relación calidad-precio. Un precio sin fuente no entra. No compra. Para el súper, especialista_compra.',
    status: 'Comparando precios y reseñas',
    when: (ctx) => mentions(ctx, /mejor precio|comparar|comparador|resenas|que (?:auriculares|movil|portatil|zapatillas|reloj)|comprar (?:unos|unas|un|una)|ofertas de/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['comparar', 'ver'] },
        que: text(200),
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
        return { result: { comparaciones: view.comparisons.map(({ id, what, at, ranked }) => ({ id, que: what, cuando: at, mejor: ranked[0] && { producto: ranked[0].what, tienda: ranked[0].shop, total: euros(ranked[0].totalCents), porque: ranked[0].why, resenas: ranked[0].review.text } })) } };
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
        done: `La mejor relación calidad-precio: ${best.what}${best.brand ? ` de ${best.brand}` : ''} en ${best.shop}, ${euros(best.totalCents)} con envío. ${best.review.text}${cheapest !== best ? ` La más barata es ${cheapest.what} en ${cheapest.shop} por ${euros(cheapest.totalCents)}.` : ''} Comprar, lo haces tú en la tienda.`,
        ...link(`Ver en ${best.shop}`, best.url),
      };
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
      'Vigilar bajadas de precio de compras ya hechas y proponer reclamar la diferencia. vigilar: apunta una compra (qué, tienda, cuánto pagó, cuándo, plazo de reclamación si se sabe). Con el enlace del producto (url) miras el precio cada día tú sola; sin él, precio_ahora apunta el que diga. revisar: mira ahora los que tienen enlace. reclamar: le das el texto para mandarlo él. ya_reclamada/cerrar: estado.',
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
        return { result: { vigilancia: watch }, done: `Vigilando ${watch.what} en ${watch.shop}: pagaste ${euros(watch.paidCents)} el ${watch.boughtDay}. ${watch.url ? `Miro la página cada día y, si baja dentro de ${watch.claimDays ?? 30} días, te aviso para reclamar la diferencia.` : 'Pásame el enlace del producto y lo miro cada día; sin él, dime tú el precio cuando lo veas.'}` };
      }
      if (args.hacer === 'revisar') {
        const { seen, lost, noPage } = await checkPrices(ctx);
        if (!seen.length && !lost.length && !noPage.length) throw new ToolError('No hay precios vigilados que revisar.');
        const done = [
          ...seen.map((one) => `${one.what}: ${euros(one.currentCents!)}${one.currentCents! < one.paidCents ? `, ${euros(one.paidCents - one.currentCents!)} menos que lo que pagaste` : ''}.`),
          ...lost.map((one) => `${one.what}: ${one.problem}`),
          ...(noPage.length ? [`Sin enlace no puedo mirar ${noPage.map(({ what }) => what).join(', ')}: pásamelo o dime el precio.`] : []),
        ].join(' ');
        return { result: { vistos: seen, sin_leer: lost }, done };
      }
      const que = String(args.que ?? '');
      if (!que) throw new ToolError('¿De qué compra?');
      if (args.hacer === 'precio_ahora') {
        const { watch, claim } = await recordPrice(ctx, que, Number(args.ahora_euros));
        return {
          result: { vigilancia: watch, bajada: claim ? { porque: claim.why, compensa: claim.worth } : null },
          done: claim
            ? `${watch.what} bajó a ${euros(watch.currentCents!)}: ${claim.why}.${claim.worth ? ' Dime «reclama» y te preparo el texto.' : ''}`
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
      const out = await claimDrop(ctx, que);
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
      'Panel personal con todo lo que Helen hace y periódico matutino imprimible. panel: correo, suscripciones, compras, estilo, memoria, casa y equipo/Helen en unas líneas, con lo que espera su sí; se refresca cada mañana y al pedirlo. periodico: calendario, entregas, plazos, tiempo y noticias de su perfil en texto listo para imprimir (en Control, en Ideas, con vista de impresión). Lo que no tiene datos se dice, no se inventa.',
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
