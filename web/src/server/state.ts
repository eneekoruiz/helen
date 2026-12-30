/** Everything the screens show, in one go. */
import type { Card, HelenState, LogBook, TaskItem } from '../lib/contract.ts';
import { readApprovals } from './approvals.ts';
import { bookStates } from './books.ts';
import type { Context } from './context.ts';
import { alive, view } from './chat.ts';
import { readFood } from './diet.ts';
import { NO_CHAT, NO_CONTACTS } from './docs.ts';
import { emergencyPlan, modeOf } from './emergency.ts';
import { equipoView, lifeMode } from './equipo.ts';
import { cuerpoView } from './cuerpo.ts';
import { profesorView, recentMoods } from './profesor.ts';
import { hogarView } from './hogar.ts';
import { altavozView } from './altavoz.ts';
import { permisosView } from './permisos.ts';
import { ideasView } from './ideas.ts';
import { ideasBView } from './ideasB.ts';
import { ideasCView } from './ideasC.ts';
import { supervisorView } from './supervisor.ts';
import { appleMirrorView } from './appleMirror.ts';
import { iniciativaView } from './iniciativa.ts';
import { detailsView } from './extras/details.ts';
import { publicWatches } from './extras/index.ts';
import { errandCard, isOpen, readErrands } from './gestiones/store.ts';
import { accounts } from './google/accounts.ts';
import { NO_GOOGLE } from './google/auth.ts';
import { readWhens } from './byHand.ts';
import { openOnes, readFailures } from './failures.ts';
import { readHistory } from './history.ts';
import { readInbox } from './inbox.ts';
import { readInterventions } from './interventions.ts';
import { readRuns } from './terminal.ts';
import { readCleanup } from './cleanup.ts';
import { readLogs } from './logs.ts';
import { readMoney } from './money.ts';
import { readLives } from './extras/lives.ts';
import { nudgesOff } from './nudges.ts';
import { NO_PEOPLE } from './people.ts';
import { newRecap } from './recap.ts';
import { FACTORY, readLater, readQuiet, readSettings } from './settings.ts';
import { balanceOf } from './balance.ts';
import { often } from './frecuentes.ts';
import { publicPlaces, readSpots } from './spots.ts';
import { readTeam } from './team.ts';
import { addDays, DAY, dayOf, startOfDay } from './time.ts';
import { hourThere, readTrips, spentOn } from './trips.ts';
import { uniState } from './uni.ts';
import { bunkerView, pullClips } from './bunker.ts';
import { devicesView } from './monitor.ts';
import { museLink } from './muse.ts';
import { readOrders } from './orders.ts';
import { perfNow } from './potencia.ts';
import { reglasView } from './reglas.ts';
import { readSignups } from './signups.ts';
import { readThreads } from './threads.ts';
import { vaultState } from './vault.ts';
import { verifiedItems } from './verifiedAccounts.ts';
import { pendingCount, readSuggestions } from './suggestions.ts';
import { readFeatures } from './switches.ts';
import { quietSent } from './notices.ts';
import { buildStatus } from './status.ts';
import { readBackups } from './backup.ts';
import { awayNotice } from './meantime.ts';
import { relevoState } from './relevo.ts';

const URGENCY = { high: 0, normal: 1, low: 2 };
const RHYTHM = { day: 1, week: 2, month: 3, year: 4 };

export async function buildState(ctx: Context): Promise<HelenState> {
  const { store, tasks, docs, now, timeZone } = ctx;
  const today = dayOf(now, timeZone);
  const from = startOfDay(today, timeZone);
  const tomorrow = startOfDay(addDays(today, 1), timeZone);
  const emergency = emergencyPlan(store, tasks, now, timeZone);
  // Asked now and read at the end: his app answers while the rest is put together.
  const moods = recentMoods(ctx);
  const devices = ctx.pc.state();
  const bunker = bunkerView(docs);
  const clips = pullClips(docs, now);
  const later = readLater(docs, now);

  const open = tasks.all().filter((task) => !task.done);
  const toDo = open.filter((task) => ['plain', 'expiry', 'goals'].includes(tasks.kind(task.listId)));
  const byDate = (a: TaskItem, b: TaskItem) => a.due!.localeCompare(b.due!) || URGENCY[a.priority] - URGENCY[b.priority];
  const dated = toDo.filter((task) => task.due).sort(byDate);
  const undated = toDo
    // Goals of the year and the steps of something bigger are not a loose thing to do.
    .filter((task) => !task.due && tasks.kind(task.listId) !== 'goals' && !tasks.raw(task.id)?.parentId)
    .sort((a, b) => URGENCY[a.priority] - URGENCY[b.priority] || (a.repeats ? RHYTHM[a.repeats] : 0) - (b.repeats ? RHYTHM[b.repeats] : 0));

  const errands = readErrands(docs)
    .filter((errand) => isOpen(errand) || now.getTime() - Date.parse(errand.updatedAt) < 7 * DAY)
    .map((errand) => errandCard(errand).errand);
  const { automations, timers, policy } = readSettings(docs, now, timeZone);
  const current = new Map(tasks.all().map((task) => [task.id, task]));
  const money = readMoney(ctx);
  const lines = new Map(money.movements.map((m) => [m.id, m]));
  const logs = readLogs(docs);
  const spots = readSpots(ctx);
  const places = publicPlaces(ctx, often(ctx));
  /** Cards from before, with today's data: what he ticked since then is ticked. */
  const refresh = (card: Card): Card => {
    if (card.kind === 'tasks') return { ...card, items: card.items.map((item) => current.get(item.id) ?? item) };
    if (card.kind === 'money' && card.movements) return { ...card, movements: card.movements.map((m) => lines.get(m.id) ?? m), gone: card.movements.filter(({ id }) => !lines.has(id)).map(({ id }) => id) };
    if (card.kind === 'log') {
      const { entries, ...book }: LogBook = logs.find(({ id }) => id === card.book.id) ?? { ...card.book, entries: [] };
      const there = new Map(entries.map((entry) => [entry.id, entry]));
      return { ...card, book, entries: card.entries.map((entry) => there.get(entry.id) ?? entry), gone: card.entries.filter(({ id }) => !there.has(id)).map(({ id }) => id) };
    }
    if (card.kind === 'agents') return { ...card, devices };
    if (card.kind === 'terminal') return { ...card, run: runs.find(({ id }) => id === card.run.id) ?? { ...card.run, status: card.run.endedAt ? card.run.status : 'gone' } };
    if (card.kind === 'emergency') return emergency?.listId === card.plan.listId ? { ...card, plan: emergency } : card;
    // A card that has its position does not ask for it again.
    if (card.kind === 'here') return spots.car && card.as === 'coche' && spots.car.lat !== undefined && spots.car.at >= card.at ? { ...card, saved: true } : card.as === 'sitio' && spots.spots.some(({ name, last }) => name === card.name && last && last >= card.at) ? { ...card, saved: true } : card;
    if (card.kind === 'errand') return { ...card, errand: errands.find(({ id }) => id === card.errand.id) ?? card.errand };
    return card;
  };

  const runs = readRuns(docs);
  const chat = docs.read('chat', NO_CHAT);
  const ask = alive(chat, ctx).find((item) => item.turn === chat.turns.at(-1)?.id);

  const folder = docs.read('google', NO_GOOGLE).folders?.[''];
  const vault = vaultState(docs);
  const news = newRecap(ctx);
  const { people, at: broughtAt } = docs.read('people', NO_PEOPLE);
  const out = awayNotice(ctx);

  return {
    ...(ask ? { ask: view(ask) } : {}),
    ...(out ? { away: out } : {}),
    ...(ctx.google === 'connected' && !ctx.demo ? { drive: { ...(folder ? { folder: `https://drive.google.com/drive/folders/${folder}` } : {}), books: bookStates(ctx) } } : {}),
    ...(vault ? { vault } : {}),
    // Cards of the retired WhatsApp view are not shown again; the words of the turn stay.
    turns: chat.turns.map((turn) =>
      turn.cards ? { ...turn, cards: turn.cards.filter((card) => !['talk', 'unanswered'].includes(card.kind)).map(refresh) } : turn,
    ),
    overdue: dated.filter((task) => new Date(task.due!) < from),
    today: dated.filter((task) => new Date(task.due!) >= from && new Date(task.due!) < tomorrow),
    upcoming: dated.filter((task) => new Date(task.due!) >= tomorrow).slice(0, 100),
    undated: undated.slice(0, 60),
    shopping: tasks.newest(open.filter((task) => tasks.kind(task.listId) === 'shopping')),
    doneToday: tasks.finished(from, tomorrow).filter((task) => tasks.kind(task.listId) !== 'gym').length,
    events: await ctx.calendar.between(from, startOfDay(addDays(today, 60), timeZone)),
    ...readFood(docs),
    money,
    lives: readLives(ctx),
    nudgesOff: nudgesOff(ctx),
    logs,
    emergency,
    errands: errands.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    contacts: docs.read('contacts', NO_CONTACTS).contacts,
    watches: publicWatches(docs),
    devices,
    blind: devicesView(ctx).flatMap(({ id, name, observable, why = '' }) => (observable ? [] : [{ id, name, why }])),
    perf: perfNow(ctx),
    ...(bunker ? { bunker } : {}),
    ...(clips.length ? { clips } : {}),
    ...(Object.keys(later).length ? { later } : {}),
    muse: museLink(ctx),
    reglas: reglasView(ctx),
    approvals: readApprovals(ctx).slice(0, 30),
    orders: readOrders(ctx).slice(0, 30),
    interventions: readInterventions(docs).slice(0, 30),
    ...(runs.length ? { terminal: runs } : {}),
    automations,
    timers,
    policy,
    mode: (() => { const life = lifeMode(ctx); return life ? { mode: life.kind, ...(life.until ? { until: life.until } : {}) } : modeOf(store, now); })(),
    equipo: equipoView(ctx),
    profesor: profesorView(ctx, await moods),
    iniciativa: iniciativaView(ctx),
    hogar: hogarView(ctx),
    altavoz: altavozView(ctx),
    permisos: permisosView(ctx),
    ideas: await ideasView(ctx, await ctx.calendar.between(from, tomorrow).catch(() => [])),
    ideasB: ideasBView(ctx),
    ideasC: ideasCView(ctx),
    supervisor: supervisorView(ctx),
    appleMirror: appleMirrorView(ctx),
    cuerpo: await (async () => {
      const view = cuerpoView(ctx);
      try {
        const entries = await ctx.store.journal.search({ kind: 'body', limit: 100 });
        const fields: Array<[string, string, string]> = [['weight', 'Peso', 'kg'], ['waist', 'Cintura', 'cm'], ['chest', 'Pecho', 'cm'], ['arm', 'Brazo', 'cm'], ['hip', 'Cadera', 'cm'], ['thigh', 'Muslo', 'cm'], ['bodyFat', 'Grasa', '%'], ['muscleMass', 'Masa muscular', 'kg']];
        const measures = fields.flatMap(([field, name, unit]) => {
          const last = entries.filter(({ data }) => data.date && data[field] > 0).sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)))[0];
          return last ? [{ name, value: last.data[field] as number, unit, day: last.data.date as string }] : [];
        });
        return measures.length ? { ...view, measures } : view;
      } catch {
        return view;
      }
    })(),
    ...(news ? { recap: news } : {}),
    ...(ctx.google === 'connected' && !ctx.demo ? { mail: accounts(docs) } : {}),
    history: readHistory(ctx),
    team: readTeam(ctx),
    uni: uniState(ctx),
    trips: readTrips(ctx).map((trip) => ({ ...trip, spent: spentOn(money, trip, timeZone), hour: hourThere(trip, timeZone, now) })),
    ...(places ? { places } : {}),
    balance: balanceOf(ctx),
    details: detailsView(ctx),
    whens: readWhens(ctx),
    lists: ctx.tasks.lists().map(({ id, name }) => ({ id, name })),
    failures: openOnes(readFailures(docs).list).length,
    suggestions: pendingCount(readSuggestions(docs)),
    features: readFeatures(ctx),
    quiet: readQuiet(docs),
    quietSent: quietSent(ctx),
    ...((look) => (look ? { look } : {}))(docs.read('settings', FACTORY).look),
    status: await buildStatus(ctx),
    backups: readBackups(docs),
    relevo: relevoState(ctx),
    ...(ctx.google === 'connected' || ctx.demo ? { inbox: readInbox(ctx), cleanup: readCleanup(ctx), signups: readSignups(ctx) } : verifiedItems(docs).length ? { signups: readSignups(ctx) } : {}),
    ...((found) => (found ? { threads: found } : {}))(readThreads(ctx)),
    people: { count: people.length, ...(broughtAt ? { at: broughtAt } : {}) },
  };
}
