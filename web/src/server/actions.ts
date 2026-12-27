/** What the buttons do. The tap is his permission: nothing here asks again. */
import { NUDGES, type Nudge } from '../lib/nudges.ts';
import { moveLives, NO_LIVES } from './extras/lives.ts';
import { sayNormal, setNudge } from './nudges.ts';
import { z } from 'zod';
import type { ActionRequest, Draft, Fact, Found, KnownView, Lesson, Recap, TaskItem } from '../lib/contract.ts';
import { notToday, setBalance } from './balance.ts';
import { shut } from './access.ts';
import { DETAILS } from '../lib/details.ts';
import { CATEGORIES } from '../lib/money.ts';
import { switchBook } from './books.ts';
import * as cleanup from './cleanup.ts';
import { settle as settleSignups, startSweep, sweep } from './signups.ts';
import { deleteFact, deleteWhen, saveEvent, saveFact, saveTask, saveWhen } from './byHand.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { decideProposal, setPrefs, saveGuided, setWater, unwatchAllergen, watchAllergen } from './cuerpo.ts';
import { activateDiet, deleteDiet, deleteMeal, readFood, saveDiet, saveMeals } from './diet.ts';
import { NO_CHAT, NO_CONTACTS, NO_MEMORY } from './docs.ts';
import { setEmergency } from './emergency.ts';
import { forgetDetail, setDetails } from './extras/details.ts';
import { settleHouse } from './extras/house.ts';
import { removeWatch } from './extras/index.ts';
import { saveWatch } from './extras/watch.ts';
import { cancelErrand } from './gestiones/index.ts';
import { changeAccount } from './google/accounts.ts';
import { readdress, sendDraft } from './google/send.ts';
import { undoOne } from './history.ts';
import { clean, complain, forgetFailures, forgetTalk, hand, note, readFailures, setNights, setProject, setStatus, whyAnswer } from './failures.ts';
import { STATUSES, type Failure } from '../lib/failures.ts';
import { always, askAgain, lookAtMail, reopen, settle } from './inbox.ts';
import { forgetLesson, forgetWords, readCorrections, readLessons, undoCorrection } from './lessons.ts';
import { addGoal, dropGoal, setGoalDone, setLifeMode, setPersona, setProposal } from './equipo.ts';
import { accounts } from './google/accounts.ts';
import { deleteLog, MAX_FIELDS, readLogs, saveLog } from './logs.ts';
import { closeReminders, deleteFixed, deleteMovements, renamePerson, saveFixed, saveMovements, setGoal, setMoney } from './money.ts';
import { pairCode } from './pair.ts';
import { findPeople, importPeople, remember } from './people.ts';
import { recap, sawRecap } from './recap.ts';
import { answerSession } from './sessions.ts';
import { deleteAutomation, saveAutomation, setPolicy, startTimer, stopTimer } from './settings.ts';
import { answerTrip, deleteSpot, forgetCar, saveHere, saveSpot } from './spots.ts';
import { setMate, TEAM } from './team.ts';
import { forgetSuggestion, readSuggestions, setSuggestionStatus, suggest } from './suggestions.ts';
import { STATUSES as SUGGESTION_STATUSES, type Suggestion } from '../lib/suggestions.ts';
import { FEATURES, isOff, setFeature, type FeatureId } from './switches.ts';
import { setAppleMirror, syncAppleMirror } from './appleMirror.ts';
import { setQuiet } from './settings.ts';
import { makeBackup, readBackups, restoreBackup } from './backup.ts';
import { exportRelevo, importRelevo, listRelevo, relevoState, setRelevoFolder } from './relevo.ts';
import type { BackupMeta, RelevoPackage, RelevoState } from '../lib/contract.ts';
import { launchById } from './tick.ts';
import { wall } from './time.ts';
import { ToolError } from './tool.ts';
import { answerExam } from './exams.ts';
import { onThread } from './threads.ts';
import { deleteTrip, newTrip, pack } from './trips.ts';
import { deleteSubject, saveSubject, setUni } from './uni.ts';
import { addGuest, addPantry, hogarView, markHeard, newsQueue, revokeGuest, saveProduct, setHomeAssistantUrl, setNewsTopic, setPantryState, tapPantry } from './hogar.ts';
import { addNeverAsk, answerHelenQueue, decideFactProposal, revokeNeverAsk, setRecurring, setReusableTool, stopActivity } from './iniciativa.ts';
import { addStation, markHeard as markIntercomHeard, playStation, registerDevice, saveBookPosition, setMusicSource, setRainWatch, snoozeAlarm, stopAlarm } from './altavoz.ts';
import { handoffPending, pauseAll, resumeAll, setCap, setLevel } from './permisos.ts';
import { setAi, setSupervisorLimits } from './supervisor.ts';
import {
  addGarment,
  addSource,
  cancelSubscription,
  chooseMemoryImport,
  claimDrop,
  closeWatch,
  delegateComparison,
  delegatePriceCheck,
  delegatePurchase,
  featureGate,
  keepSubscription,
  markCancelled,
  markClaimed,
  outfitsOf,
  recordPrice,
  refreshMorning,
  saveOutfit,
  saveStyle,
  startMemoryImport,
  undoMemoryImport,
  watchPrice,
} from './ideas.ts';
import {
  addHabitPlan,
  addItineraryItem,
  addSaved,
  addSavingsGoal,
  addTravelSource,
  closeFlightWatch,
  decideCut,
  delegateBooking,
  delegateCarQuotes,
  delegateFlightCheck,
  delegateTariffSearch,
  delegateTravelSearch,
  discardComparison,
  markBooked,
  markCarSwitched,
  markHabitDay,
  markTariffSwitched,
  noteHabitMoment,
  proposeCarSwitch,
  proposeTariffSwitch,
  saveCarPolicy,
  saveInternetBill,
  saveItinerary,
  setGoalStatus,
  setHabitStatus,
  watchFlight,
} from './ideasB.ts';
import {
  addFurniture,
  addLocalSource,
  addPodcastShow,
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
  makeEpisode,
  markCreationPublished,
  markEpisodeListened,
  moveFurniture,
  revealCrossword,
  saveRoom,
  saveWebClone,
  saveYear,
  setLocalArea,
  setPodcastStatus,
  setTourStep,
} from './ideasC.ts';

const id = z.string().min(1).max(200);
const name = z.string().trim().min(1).max(80);
const device = z.enum(['open', 'volume', 'media', 'lock', 'screenshot', 'notify', 'sleep', 'shutdown', 'wake']);
/** "600 11 22 33" is a Spanish number; anything else needs its prefix. */
const phone = z
  .string()
  .transform((text) => text.replace(/[^\d+]/g, '').replace(/^00/, '+').replace(/^(?=[6789]\d{8}$)/, '+34'))
  .refine((text) => text === '' || /^\+[1-9]\d{7,14}$/.test(text), 'teléfono');
const optional = (max: number) => z.string().trim().max(max).optional();
/** Cents, up to a hundred thousand euros. */
const cents = z.int().min(0).max(10_000_000);
const brand = optional(30);
const moment = z.enum(['desayuno', 'media_manana', 'comida', 'merienda', 'cena', 'otro']);
/** What something to eat is, in a meal and in a diet. */
const food = { text: z.string().trim().min(1).max(300), kcal: z.int().min(0).max(10_000).optional(), protein: z.int().min(0).max(1000).optional() };

const draft = z.object({
  id,
  via: z.enum(['gmail', 'whatsapp']),
  to: z.string().trim().max(254),
  from: optional(254),
  toName: optional(120),
  subject: optional(300),
  body: z.string().min(1).max(10_000),
  thread: optional(200),
  direct: z.boolean(),
  link: z.string().max(12_000),
  status: z.enum(['draft', 'sent']),
});

const instant = z.iso.datetime({ offset: true });
const spotType = z.enum(['casa', 'estudio', 'deporte', 'clase', 'trabajo', 'otro']);

const mark = z.number().min(0).max(100);
export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('saveSubject'), subject: z.object({ id: id.optional(), name, parts: z.array(z.object({ name, weight: mark, min: mark.optional(), score: mark.optional() })).max(12), bring: z.array(z.string().trim().min(1).max(40)).max(8).optional() }) }),
  z.object({ action: z.enum(['deleteSubject', 'deleteTrip']), id }),
  z.object({ action: z.literal('uniPrefs'), prefs: z.object({ max: z.number().min(1).max(100).optional(), pass: mark.optional(), domains: z.array(z.string().trim().min(3).max(80)).max(8).optional(), travel: z.int().min(0).max(600).optional(), classAsk: z.boolean().optional() }) }),
  z.object({ action: z.literal('exam'), id, do: z.enum(['apuntar', 'deshacer', 'no']) }),
  z.object({ action: z.literal('saveTrip'), trip: z.object({ place: z.string().trim().min(2).max(60), from: z.iso.date(), to: z.iso.date(), leave: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional() }) }),
  z.object({ action: z.literal('packing'), id, item: id.optional(), text: z.string().trim().min(1).max(60).optional(), done: z.boolean().optional(), remove: z.boolean().optional() }),
  z.object({ action: z.enum(['complete', 'reopen', 'delete', 'restore', 'undo']), id }),
  z.object({ action: z.literal('move'), id, due: z.iso.datetime({ offset: true }).nullable() }),
  z.object({ action: z.literal('emergency'), listId: id, active: z.boolean() }),
  z.object({ action: z.enum(['cancelAgent', 'cancelErrand', 'unwatch', 'forgetDevice', 'forgetContact', 'deleteAutomation', 'runAutomation', 'stopTimer', 'forgetMailRule', 'deleteEvent', 'deleteFact', 'deleteWhen', 'forgetLesson']), id }),
  z.object({ action: z.literal('matter'), id, do: z.enum(['recordar', 'gasto', 'archivar', 'hecho', 'reabrir']) }),
  z.object({ action: z.literal('thread'), id: z.string().min(1).max(200), do: z.enum(['tachar', 'no', 'siempre', 'preguntar', 'dos', 'gasto', 'avisar', 'poner', 'nada']) }),
  z.object({ action: z.literal('signup'), do: z.enum(['review', 'more', 'have', 'ignore']), keys: z.array(z.string().max(30)).max(600).optional() }),
  z.object({
    action: z.literal('cleanup'),
    do: z.enum(['scan', 'more', 'all', 'pile', 'rescue', 'undo', 'always', 'forget', 'leave']),
    id: z.string().max(400).optional(),
    key: z.string().max(200).optional(),
    how: z.enum(['trash', 'archive', 'read', 'keep']).optional(),
    without: z.array(z.string().max(254)).max(20).optional(),
  }),
  z.object({ action: z.literal('mailRule'), rule: z.object({ from: z.string().trim().min(3).max(200), who: z.string().trim().max(60), kind: z.enum(['suscripcion', 'invitacion', 'factura', 'plazo', 'entrega', 'respuesta']).optional(), do: z.enum(['recordar', 'gasto', 'archivar']) }) }),
  z.object({ action: z.enum(['lookAtMail', 'facts', 'pairDevice', 'shut']) }),
  z.object({
    action: z.literal('saveTask'),
    task: z.object({ id: id.optional(), title: z.string().trim().min(1).max(300).optional(), list: id.optional(), due: instant.nullable().optional(), allDay: z.boolean().optional(), repeats: z.enum(['day', 'week', 'month', 'year']).nullable().optional(), priority: z.enum(['high', 'normal', 'low']).optional(), notes: optional(2000) }),
  }),
  z.object({ action: z.literal('saveEvent'), event: z.object({ id: id.optional(), title: z.string().trim().min(1).max(300), start: instant, end: instant.optional(), allDay: z.boolean().optional(), location: optional(200) }) }),
  z.object({ action: z.literal('saveWatch'), watch: z.object({ id: id.optional(), what: z.string().trim().min(2).max(200), url: z.string().trim().min(4).max(1000), every: z.enum(['hour', 'day']), below: z.number().min(0).max(1e6).optional() }) }),
  z.object({ action: z.literal('saveFact'), fact: z.object({ id: id.optional(), text: z.string().trim().min(2).max(200), by: z.string().trim().max(60).optional() }) }),
  z.object({ action: z.literal('saveWhen'), when: z.object({ id: id.optional(), on: z.enum(['sitio', 'tema', 'ia', 'mensaje']), about: z.string().trim().min(1).max(60), what: z.string().trim().min(1).max(300), always: z.literal(true).optional() }) }),
  z.object({ action: z.literal('session'), id, do: z.enum(['seguir', 'contestar', 'permitir', 'denegar', 'cerrar']), text: z.string().trim().max(1800).optional(), turn: z.string().max(200).optional() }),
  z.object({ action: z.literal('setDevice'), id, name: name.optional(), always: z.boolean().optional() }),
  z.object({ action: z.literal('device'), id, do: device, arg: z.string().max(300).optional() }),
  z.object({
    action: z.literal('saveAutomation'),
    automation: z.object({
      id: id.optional(),
      kind: z.enum(['manana', 'noche', 'repos', 'insistir', 'equilibrio', 'orden']),
      name,
      what: z.string().trim().min(1).max(500),
      on: z.boolean(),
      at: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      days: z.array(z.int().min(1).max(7)).max(7),
      monthDay: z.int().min(1).max(31).optional(),
    }),
  }),
  z.object({ action: z.literal('here'), as: z.enum(['coche', 'sitio']), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1_000_000).optional(), name: z.string().trim().min(1).max(80).optional(), type: spotType.optional() }),
  z.object({ action: z.literal('saveSpot'), spot: z.object({ id: id.optional(), name: z.string().trim().min(1).max(40), type: spotType, lat: z.number().min(-90).max(90).optional(), lon: z.number().min(-180).max(180).optional(), radius: z.int().min(30).max(2000) }) }),
  z.object({ action: z.literal('setBalance'), balance: z.object({ things: z.array(z.enum(['estudio', 'cuerpo', 'bienestar', 'casa', 'gente'])).max(5), steps: z.int().min(500).max(100_000), hours: z.int().min(1).max(14) }) }),
  z.object({ action: z.enum(['forgetCar', 'notToday']) }),
  z.object({ action: z.literal('deleteSpot'), id }),
  z.object({ action: z.literal('trip'), yes: z.boolean() }),
  z.object({ action: z.literal('startTimer'), minutes: z.number().min(1).max(1440), label: name }),
  z.object({
    action: z.literal('setPolicy'),
    policy: z.object({ maintenance: z.enum(['auto', 'claude', 'codex', 'antigravity']), reserve: z.int().min(0).max(90), repos: z.enum(['preguntar', 'solo', 'no']), tell: z.enum(['todo', 'preguntas', 'nada']).optional() }),
  }),
  z.object({
    action: z.literal('saveContact'),
    contact: z.object({ id: id.optional(), name, role: optional(60), phone: phone.optional(), whatsapp: z.boolean().optional(), email: z.email().max(200).or(z.literal('')).optional(), notes: optional(500), birthday: z.string().regex(/^(?:(?:\d{4}-)?\d{2}-\d{2})?$/).optional() }),
  }),
  z.object({ action: z.literal('send'), draft: draft.extend({ to: z.string().trim().min(3).max(254) }) }),
  z.object({
    action: z.literal('saveMovements'),
    movements: z
      .array(
        z.object({
          id: id.optional(),
          at: z.iso.datetime({ offset: true }),
          kind: z.enum(['venta', 'compra', 'cobro', 'pago', 'me_deben', 'debo', 'presto', 'me_prestan', 'gasto', 'ingreso', 'traspaso', 'ajuste']),
          total: z.int().min(-10_000_000).max(10_000_000),
          paid: cents.optional(),
          cost: cents.optional(),
          who: optional(60),
          cards: z.array(z.object({ value: cents.min(1), count: z.int().min(-999).max(999), brand })).max(12).optional(),
          account: optional(40),
          to: optional(40),
          what: optional(120),
          category: z.enum(CATEGORIES).optional(),
        }),
      )
      .min(1)
      .max(5000),
  }),
  z.object({ action: z.literal('deleteMovements'), ids: z.array(id).min(1).max(5000) }),
  z.object({
    action: z.literal('setMoney'),
    settings: z.object({
      usual: z.string().trim().min(1).max(40),
      accounts: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
      supplier: z.string().trim().min(1).max(60),
      prices: z.array(z.object({ value: cents.min(1), brand, cost: cents.optional(), price: cents.optional() })).max(60),
      cap: cents.optional(),
      aloud: z.boolean().optional(),
    }),
  }),
  z.object({
    action: z.literal('saveFixed'),
    fixed: z.object({
      id: id.optional(),
      kind: z.enum(['cobro', 'pago', 'me_deben', 'debo', 'presto', 'me_prestan', 'gasto', 'ingreso', 'traspaso']),
      total: cents.min(1),
      who: optional(60),
      account: optional(40),
      to: optional(40),
      what: optional(120),
      category: z.enum(CATEGORIES).optional(),
      every: z.enum(['day', 'week', 'month', 'year']),
      from: z.iso.date(),
      times: z.int().min(0).max(100_000).optional(),
    }),
  }),
  z.object({ action: z.literal('deleteFixed'), id }),
  z.object({ action: z.literal('setGoal'), goal: z.object({ name: z.string().trim().min(1).max(40), total: cents, by: z.iso.date().optional() }) }),
  z.object({
    action: z.literal('saveMeal'),
    meal: z.object({
      id: id.optional(), at: z.iso.datetime({ offset: true }), moment: moment.optional(), ...food,
      carbs: z.int().min(0).max(1000).optional(), fat: z.int().min(0).max(1000).optional(), fiber: z.int().min(0).max(200).optional(),
      about: z.literal(true).optional(), planned: id.optional(),
      state: z.enum(['segun_plan', 'cambiada', 'saltada']).optional(),
      source: z.enum(['foto', 'etiqueta', 'carta', 'texto', 'voz']).optional(),
      parts: z.array(z.object({ name: z.string().trim().min(1).max(120), amount: z.string().max(60).optional(), kcal: z.int().min(0).max(5000), protein: z.int().min(0).max(500).optional(), carbs: z.int().min(0).max(1000).optional(), fat: z.int().min(0).max(500).optional() })).max(20).optional(),
      allergens: z.array(z.string().max(60)).max(14).optional(),
    }),
  }),
  z.object({
    action: z.literal('saveDiet'),
    diet: z.object({
      id: id.optional(),
      name,
      from: z.iso.date(),
      until: z.iso.date().optional(),
      kcal: food.kcal,
      protein: food.protein,
      meals: z.array(z.object({ id, days: z.array(z.int().min(1).max(7)).max(7), moment, ...food })).max(200),
      notes: optional(1000),
      file: z.object({ id, url: z.url({ protocol: /^https$/ }).max(500) }).optional(),
      author: optional(80),
      authorKind: z.enum(['nutricionista', 'madre', 'otra', 'propia', 'nerea']).optional(),
      savedAt: instant.optional(),
      source: z.enum(['foto', 'pdf', 'dictada', 'propia']).optional(),
      active: z.literal(true).optional(),
      illegible: z.array(z.string().max(160)).max(20).optional(),
    }),
  }),
  z.object({ action: z.enum(['deleteMeal', 'deleteDiet']), id }),
  z.object({ action: z.literal('renamePerson'), from: z.string().min(1).max(60), to: z.string().trim().min(1).max(60) }),
  z.object({ action: z.literal('keepBook'), folder: name, name: z.string().min(1).max(120), on: z.boolean() }),
  z.object({ action: z.literal('address'), draft, to: z.string().max(254).optional(), name: z.string().trim().max(120).optional(), from: z.string().max(254).optional() }),
  z.object({ action: z.literal('people'), q: z.string().trim().max(80), via: z.enum(['gmail', 'whatsapp']) }),
  z.object({ action: z.literal('importPeople'), people: z.array(z.object({ name: z.string().max(300), phones: z.array(z.string().max(60)).max(20).optional(), emails: z.array(z.string().max(254)).max(20).optional() })).min(1).max(10_000) }),
  z.object({ action: z.literal('mailAccount'), email: z.string().max(254), name: z.string().trim().min(1).max(40).optional(), main: z.boolean().optional() }),
  z.object({ action: z.literal('recap'), id: z.string().regex(/^(?:semanal|mensual|anual|20\d\d(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?)$/) }),
  z.object({
    action: z.literal('saveEntry'),
    book: id,
    entry: z.object({
      id: id.optional(),
      at: z.iso.datetime({ offset: true }),
      allDay: z.literal(true).optional(),
      values: z.record(z.string().max(40), z.union([z.number(), z.string().max(200), z.boolean()])),
      note: optional(200),
    }),
  }),
  z.object({ action: z.literal('deleteEntry'), book: id, id }),
  z.object({
    action: z.literal('saveLogBook'),
    book: z.object({
      id: id.optional(),
      name: z.string().trim().min(1).max(60),
      fields: z.array(z.object({ key: z.string().regex(/^[a-z0-9_]{1,40}$/), name: z.string().trim().min(1).max(40), type: z.enum(['numero', 'euros', 'minutos', 'texto', 'si_no']), unit: optional(12), sum: z.literal(false).optional() })).max(MAX_FIELDS),
      goal: z.object({ field: z.string().max(40).optional(), amount: z.number().positive().max(1e6), per: z.enum(['day', 'week', 'month']), way: z.enum(['al_menos', 'como_mucho']) }).optional(),
    }),
  }),
  z.object({ action: z.literal('deleteLogBook'), id }),
  z.object({ action: z.literal('team'), id: z.enum(TEAM.map(({ id }) => id)), do: z.enum(['apagar', 'encender', 'probar']) }),
  z.object({ action: z.literal('life'), id, do: z.enum(['hecho', 'borrar']) }),
  z.object({ action: z.literal('nudge'), id: z.enum(Object.keys(NUDGES) as [Nudge, ...Nudge[]]), on: z.boolean() }),
  z.object({ action: z.literal('normal'), key: z.string().min(1).max(200) }),
  z.object({ action: z.literal('forgetChat') }),
  z.object({ action: z.literal('persona'), id, off: z.boolean().optional(), name: z.string().trim().min(1).max(40).optional() }),
  z.object({ action: z.literal('quarterGoal'), do: z.enum(['apuntar', 'hecho', 'reabrir', 'borrar']), id: id.optional(), text: z.string().trim().min(3).max(200).optional() }),
  z.object({ action: z.literal('lifeMode'), kind: z.enum(['normal', 'viaje', 'examenes', 'enfermo', 'vacaciones', 'dia_malo']), until: instant.optional() }),
  z.object({ action: z.literal('proposal'), id, status: z.enum(['aceptada', 'descartada']) }),
  z.object({ action: z.literal('why'), turn: id }),
  z.object({ action: z.literal('known') }),
  z.object({ action: z.literal('undoCorrection'), id }),
  z.object({ action: z.literal('failures') }),
  z.object({ action: z.literal('suggestions') }),
  z.object({ action: z.literal('suggestion'), do: z.enum(['apuntar', 'estado', 'borrar']), id: id.optional(), text: z.string().trim().min(2).max(400).optional(), status: z.enum(SUGGESTION_STATUSES).optional() }),
  z.object({ action: z.literal('feature'), id: z.enum(FEATURES.map(({ id }) => id)), on: z.boolean() }),
  z.object({ action: z.literal('setQuiet'), quiet: z.object({ from: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), to: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), max: z.int().min(0).max(500).optional() }) }),
  z.object({ action: z.literal('backup'), do: z.enum(['hacer', 'restaurar']), id: id.optional() }),
  z.object({ action: z.literal('relevo'), do: z.enum(['configurar', 'exportar', 'listar', 'importar']), folderId: z.string().trim().max(200).optional(), id: id.optional(), confirm: z.boolean().optional() }),
  z.object({ action: z.literal('failure'), do: z.enum(['apuntar', 'estado', 'borrar', 'pasar', 'proyecto']), id: id.optional(), turn: id.optional(), note: z.string().trim().max(300).optional(), status: z.enum(STATUSES).optional(), project: z.string().trim().max(260).optional(), nights: z.boolean().optional() }),
  z.object({ action: z.enum(['settleHouse', 'forgetDetail']), id }),
  z.object({ action: z.literal('water'), day: z.iso.date(), ml: z.int().min(0).max(10_000) }),
  z.object({ action: z.literal('bodyProposal'), id, do: z.enum(['aceptar', 'descartar']) }),
  z.object({ action: z.literal('allergen'), do: z.enum(['apuntar', 'quitar']), name: optional(60), id: id.optional() }),
  z.object({
    action: z.literal('guided'),
    session: z.object({
      id, day: z.iso.date(), name: z.string().trim().min(1).max(120),
      exercises: z.array(z.object({
        name: z.string().trim().min(1).max(120),
        sets: z.array(z.object({ kilos: z.number().min(0).max(1000).optional(), reps: z.int().min(0).max(1000).optional(), done: z.literal(true).optional() })).max(10),
        restSeconds: z.int().min(0).max(600),
        alternative: optional(120),
      })).max(30),
      at: z.object({ exercise: z.int().min(0).max(30), set: z.int().min(0).max(10) }),
      restUntil: instant.optional(),
      done: z.literal(true).optional(),
      updatedAt: instant,
    }),
  }),
  z.object({
    action: z.literal('bodyPrefs'),
    prefs: z.object({
      spoonG: z.number().min(1).max(100).optional(), teaspoonG: z.number().min(1).max(50).optional(),
      glassMl: z.number().min(50).max(1000).optional(), handfulG: z.number().min(5).max(200).optional(),
      goal: z.enum(['mantener', 'perder', 'ganar']).optional(),
      restSeconds: z.int().min(15).max(600).optional(), waterMl: z.int().min(500).max(6000).optional(),
    }),
  }),
  z.object({ action: z.literal('mealState'), day: z.iso.date(), moment, state: z.enum(['segun_plan', 'cambiada', 'saltada']) }),
  z.object({ action: z.literal('activateDiet'), id }),
  z.object({ action: z.literal('stopActivity'), id }),
  z.object({ action: z.literal('factProposal'), id, do: z.enum(['aceptada', 'descartada', 'sigue']) }),
  z.object({ action: z.literal('neverAsk'), topic: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal('revokeNeverAsk'), id }),
  z.object({ action: z.literal('recurring'), id, on: z.boolean() }),
  z.object({ action: z.literal('reusableTool'), id, on: z.boolean() }),
  z.object({ action: z.literal('helenQueue'), id, result: optional(1000), question: optional(500) }),
  z.object({ action: z.literal('pantryTap'), id, do: z.enum(['gastado', 'repuesto']) }),
  z.object({ action: z.literal('pantryState'), id, state: z.enum(['cerrado', 'abierto', 'congelado']) }),
  z.object({ action: z.literal('pantryAdd'), name, qty: z.number().min(0).max(1000).optional(), unit: optional(20), expires: z.iso.date().optional(), barcode: optional(20) }),
  z.object({ action: z.literal('productSave'), barcode: z.string().trim().min(8).max(20), name, brand: optional(60) }),
  z.object({ action: z.literal('newsTopic'), topic: name, weight: z.int().min(-1).max(2) }),
  z.object({ action: z.literal('newsHeard') }),
  z.object({ action: z.literal('guestAdd'), name }),
  z.object({ action: z.literal('guestRevoke'), id }),
  z.object({ action: z.literal('homeAssistantUrl'), url: z.string().trim().max(300) }),
  z.object({ action: z.enum(['alarmSnooze', 'alarmStop', 'alarmDrop']), id }),
  z.object({ action: z.literal('stationAdd'), name, kind: z.enum(['radio', 'podcast']), url: z.string().trim().min(8).max(600) }),
  z.object({ action: z.literal('stationPlay'), name }),
  z.object({ action: z.literal('deviceRegister'), name, room: name, kind: z.enum(['pc', 'tablet', 'movil', 'altavoz']), kiosk: z.boolean().optional() }),
  z.object({ action: z.literal('intercomHeard'), deviceId: id }),
  z.object({ action: z.literal('musicSource'), source: z.enum(['pc', 'spotify', 'helen', 'radio']) }),
  z.object({ action: z.literal('rainWatch'), on: z.boolean() }),
  z.object({ action: z.literal('bookPosition'), id, positionSec: z.number().min(0).max(10_000_000) }),
  z.object({ action: z.literal('level'), id: z.string().trim().min(1).max(60), level: z.enum(['sola', 'consultando', 'nunca']) }),
  z.object({ action: z.literal('spendCap'), capTokens: z.int().min(0).max(1_000_000_000), eurosPerMillion: z.number().min(0).max(10_000).optional() }),
  z.object({ action: z.enum(['pauseAll', 'resumeAll', 'handoffPending']) }),
  z.object({ action: z.literal('ideasSubscription'), id, do: z.enum(['queda', 'cancelar_helen', 'cancelar_yo', 'ya_cancelada']) }),
  z.object({ action: z.literal('ideasSource'), name, searchUrl: z.string().trim().max(600).optional() }),
  z.object({ action: z.literal('ideasSearch'), what: z.string().trim().min(2).max(200), budgetEuros: z.number().min(0).max(100_000).optional() }),
  z.object({ action: z.literal('ideasBuy'), comparison: id, offer: id.optional() }),
  z.object({
    action: z.literal('ideasStyle'),
    colors: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    styles: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    brands: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    avoid: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    budgetEuros: z.number().min(0).max(100_000).optional(),
    note: optional(300),
  }),
  z.object({
    action: z.literal('ideasGarment'),
    name,
    kind: z.enum(['arriba', 'abajo', 'calzado', 'abrigo', 'accesorio', 'vestido']),
    color: optional(40),
    style: optional(40),
    season: z.enum(['verano', 'invierno', 'entretiempo', 'todo']).optional(),
    photoUrl: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal('ideasOutfits'), occasion: optional(80), season: z.enum(['verano', 'invierno', 'entretiempo', 'todo']).optional() }),
  z.object({ action: z.literal('ideasOutfitSave'), id: z.string().min(1).max(200) }),
  z.object({
    action: z.literal('ideasWatch'),
    what: z.string().trim().min(2).max(160),
    shop: z.string().trim().min(1).max(80),
    paidEuros: z.number().positive().max(100_000),
    boughtDay: z.iso.date().optional(),
    url: z.string().trim().max(1000).optional(),
    claimDays: z.int().min(1).max(365).optional(),
  }),
  z.object({
    action: z.literal('ideasWatchDo'),
    id,
    do: z.enum(['revisar', 'precio_ahora', 'reclamar_helen', 'reclamar_yo', 'ya_reclamada', 'cerrar']),
    currentEuros: z.number().positive().max(100_000).optional(),
  }),
  z.object({ action: z.literal('ideasImport'), source: z.string().trim().min(1).max(60), text: z.string().min(8).max(60_000) }),
  z.object({ action: z.literal('ideasImportChoose'), id, marked: z.array(z.string().min(1).max(20)).max(200) }),
  z.object({ action: z.literal('ideasImportUndo'), id }),
  z.object({ action: z.literal('ideasRefresh') }),
  z.object({
    action: z.literal('ideasBTravelSearch'),
    kind: z.enum(['hotel', 'vuelo', 'coche']),
    from: optional(80),
    to: z.string().trim().min(1).max(80),
    checkIn: z.iso.date(),
    checkOut: z.iso.date().optional(),
    guests: z.int().min(1).max(20).optional(),
    budgetEuros: z.number().min(0).max(1_000_000).optional(),
    needs: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  }),
  z.object({ action: z.literal('ideasBTravelSource'), name, kind: z.enum(['hotel', 'vuelo', 'coche', 'todo']).optional(), searchUrl: z.string().trim().max(600).optional() }),
  z.object({ action: z.literal('ideasBBook'), comparison: id, offer: id.optional(), do: z.enum(['helen', 'yo', 'ya_reservada', 'descartar']) }),
  z.object({ action: z.literal('ideasBItinerary'), name, fromDay: z.iso.date(), toDay: z.iso.date() }),
  z.object({
    action: z.literal('ideasBItineraryItem'),
    itinerary: id.optional(),
    day: z.iso.date(),
    time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
    kind: z.enum(['vuelo', 'hotel', 'coche', 'actividad', 'traslado', 'otro']),
    title: z.string().trim().min(1).max(160),
    detail: optional(240),
    place: optional(120),
  }),
  z.object({ action: z.literal('ideasBFlight'), code: z.string().trim().min(2).max(20), day: z.iso.date(), from: optional(40), to: optional(40), scheduledDepart: optional(40), scheduledArrive: optional(40) }),
  z.object({ action: z.literal('ideasBFlightDo'), code: optional(20), do: z.enum(['revisar', 'cerrar']) }),
  z.object({ action: z.literal('ideasBSavings'), name, targetEuros: z.number().positive().max(1_000_000), savedEuros: z.number().min(0).max(1_000_000).optional(), byDay: z.iso.date().optional() }),
  z.object({ action: z.literal('ideasBSavingsDo'), goal: id.optional(), do: z.enum(['aportar', 'pausar', 'reanudar']), euros: z.number().positive().max(1_000_000).optional() }),
  z.object({ action: z.literal('ideasBCut'), cut: z.string().min(1).max(80), do: z.enum(['aceptada', 'descartada']) }),
  z.object({
    action: z.literal('ideasBInternet'),
    provider: optional(60),
    monthlyEuros: z.number().positive().max(100_000).optional(),
    speedMbps: z.number().min(0).max(100_000).optional(),
    includesMobile: z.boolean().optional(),
    mobileGb: z.number().min(0).max(10_000).optional(),
    permanenceUntil: z.iso.date().optional(),
    text: z.string().min(8).max(20_000).optional(),
  }),
  z.object({ action: z.literal('ideasBInternetDo'), do: z.enum(['buscar', 'cambiar_helen', 'cambiar_yo', 'ya_cambiada']), offer: id.optional() }),
  z.object({ action: z.literal('ideasBCar'), insurer: optional(60), annualEuros: z.number().positive().max(100_000).optional(), renewalDay: z.iso.date().optional(), text: z.string().min(8).max(20_000).optional() }),
  z.object({ action: z.literal('ideasBCarDo'), do: z.enum(['buscar', 'cambiar_helen', 'cambiar_yo', 'ya_cambiado']), quote: id.optional() }),
  z.object({
    action: z.literal('ideasBHabit'),
    habit: z.string().trim().min(1).max(120),
    triggerTimes: z.array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)).max(8).optional(),
    triggerContexts: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
    ifThen: optional(300),
    replacement: optional(160),
    leadMinutes: z.int().min(1).max(180).optional(),
  }),
  z.object({ action: z.literal('ideasBHabitDo'), habit: id.optional(), do: z.enum(['resistio', 'recaida', 'pica', 'pausar', 'reanudar', 'cerrar']), context: optional(80) }),
  z.object({ action: z.literal('ideasCCrossword'), guesses: z.record(z.string().max(8), z.string().trim().max(24)), theme: optional(30) }),
  z.object({ action: z.literal('ideasCCrosswordReveal'), theme: optional(30) }),
  z.object({ action: z.literal('ideasCQuiz'), answers: z.record(z.string().max(30), z.enum(['explorador', 'creador', 'organizador', 'conector'])) }),
  z.object({ action: z.literal('ideasCPodcast'), topic: z.string().trim().min(2).max(80), title: optional(80), cadenceDays: z.int().min(1).max(90).optional(), minutes: z.int().min(1).max(60).optional() }),
  z.object({ action: z.literal('ideasCPodcastDo'), show: id.optional(), do: z.enum(['episodio', 'escuchado', 'pausar', 'reanudar']) }),
  z.object({
    action: z.literal('ideasCCreation'),
    kind: z.enum(['juego_selfie', 'juego_navidad', 'video']),
    template: optional(40),
    title: optional(120),
    prompt: optional(600),
    inputRef: optional(500),
    consent: z.boolean().optional(),
  }),
  z.object({ action: z.literal('ideasCCreationDo'), id, do: z.enum(['encargar', 'descartar', 'publicado']) }),
  z.object({
    action: z.literal('ideasCYear'),
    year: z.int().min(2000).max(2100).optional(),
    account: optional(60),
    posts: z.int().min(0).max(100000).optional(),
    stories: z.int().min(0).max(100000).optional(),
    reels: z.int().min(0).max(100000).optional(),
    topMoments: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
    themes: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  }),
  z.object({ action: z.literal('ideasCYearDo'), do: z.enum(['reunir', 'publicar']) }),
  z.object({ action: z.literal('ideasCRoom'), name, widthM: z.number().min(1).max(30), depthM: z.number().min(1).max(30), photoRef: optional(500), consent: z.boolean().optional() }),
  z.object({ action: z.literal('ideasCRoomPiece'), room: id.optional(), kind: z.string().trim().min(2).max(30), name: optional(60) }),
  z.object({
    action: z.literal('ideasCRoomMove'),
    room: id.optional(),
    piece: z.string().trim().min(1).max(80),
    x: z.number().min(-5).max(35).optional(),
    y: z.number().min(-5).max(35).optional(),
    rot: z.union([z.literal(0), z.literal(90)]).optional(),
    remove: z.boolean().optional(),
  }),
  z.object({ action: z.literal('ideasCRoomPhoto'), room: id.optional() }),
  z.object({ action: z.literal('ideasCWeb'), url: z.string().trim().min(8).max(1000), goal: optional(160) }),
  z.object({ action: z.literal('ideasCWebDo'), id: id.optional(), do: z.enum(['analizar_helen', 'construir']) }),
  z.object({ action: z.literal('ideasCLocal'), area: z.string().trim().min(2).max(80) }),
  z.object({ action: z.literal('ideasCLocalSource'), name, url: z.string().trim().max(600).optional() }),
  z.object({ action: z.literal('ideasCLocalDo'), do: z.literal('buscar') }),
  z.object({ action: z.literal('ideasCTour'), step: z.int().min(0).max(50) }),
  z.object({ action: z.literal('supervisor'), ai: z.boolean().optional(), spendLimitEuros: z.number().min(0).max(100000).optional(), tokenBudget: z.int().min(0).max(100000000).optional() }),
  z.object({
    action: z.literal('setDetails'),
    toggle: z.object({ id: z.enum(DETAILS), on: z.boolean() }).optional(),
    trashAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
    sleepHours: z.int().min(4).max(12).optional(),
    holiday: z.object({ day: z.string().regex(/^(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/), what: z.string().trim().min(1).max(60) }).optional(),
  }),
]);

export type Action = z.infer<typeof actionSchema>;
// The browser and this file have to agree on what an action is.
const _same: (request: ActionRequest) => z.input<typeof actionSchema> = (request) => request;
void _same;

export interface Done {
  items?: TaskItem[];
  /** On its way, but a computer still has to do it. */
  queued?: true;
  recap?: Recap;
  draft?: Draft;
  people?: Found[];
  count?: number;
  facts?: Fact[];
  lessons?: Lesson[];
  known?: KnownView;
  why?: string;
  failures?: Failure[];
  suggestions?: Suggestion[];
  backups?: BackupMeta[];
  relevo?: RelevoState;
  relevoPackages?: RelevoPackage[];
  project?: string;
  nights?: boolean;
  /** To write in the computer that joins. */
  code?: string;
  /** Out of a mailing list, or where he has to do it himself. */
  leave?: { left: boolean; url: string };
  /** A family guest code, shown once to him. */
  guestCode?: string;
  /** What a pantry tap left, and whether it went to the shopping list. */
  pantry?: { name: string; qty: number; unit: string; alert?: string; listed?: boolean };
}

const undidAtOnce = (ctx: Context, said: string) =>
  note(ctx, { kind: 'deshecho', what: `Deshiciste lo que hice con «${clean(said, 80)}».`, key: said, said, did: ctx.docs.read('chat', NO_CHAT).trace?.findLast((one) => one.said === clean(said, 300))?.steps });

const mistakes = ({ docs }: Context): Done => {
  const { list, project, nights } = readFailures(docs);
  return { failures: list.toSorted((a, b) => b.last.localeCompare(a.last)), ...(project ? { project } : {}), ...(nights ? { nights } : {}) };
};

/** The buttons of her mistakes. They answer how they are left. */
async function onFailure(ctx: Context, { do: what, id, turn, note: wanted, status, project, nights }: Extract<Action, { action: 'failure' }>): Promise<Done> {
  let count: number | undefined;
  if (what === 'apuntar') await complain(ctx, { turn, note: wanted });
  else if (what === 'estado' && id && status) await setStatus(ctx, [id], status);
  else if (what === 'borrar') await forgetFailures(ctx.docs, id);
  else if (what === 'proyecto') {
    await setProject(ctx.docs, project ?? '');
    await setNights(ctx.docs, Boolean(project && nights));
  }
  else if (what === 'pasar') count = await hand(ctx, id);
  return { ...mistakes(ctx), ...(count ? { count, queued: true as const } : {}) };
}

/** His mail up to date. What takes long is left half done and goes on with `more` or with the heartbeat. */
async function cleanUp(ctx: Context, { do: what, id = '', key = '', how, without }: Extract<Action, { action: 'cleanup' }>): Promise<Done | void> {
  if (what === 'scan') await cleanup.startScan(ctx);
  else if (what === 'all') await cleanup.resolve(ctx, cleanup.readCleanup(ctx).piles.map((pile) => pile.id), undefined, { all: true });
  else if (what === 'pile') await cleanup.resolve(ctx, [id], how, { out: without });
  else if (what === 'rescue') return { count: await cleanup.rescue(ctx, id) };
  else if (what === 'undo') await cleanup.undo(ctx, id);
  else if (what === 'always') return cleanup.always(ctx, id, key);
  else if (what === 'forget') return cleanup.forget(ctx, id);
  else if (what === 'leave') return { leave: await cleanup.unsubscribe(ctx, id) };
  // Short, so that the screen moves: it asks again while there is something left.
  await cleanup.work(ctx, 5000);
}

export async function act(request: Action, ctx: Context): Promise<Done | void> {
  const { tasks, docs, pc, now, timeZone } = ctx;
  switch (request.action) {
    case 'complete':
    case 'reopen':
      return { items: await tasks.setDone([request.id], request.action === 'complete') };
    case 'delete':
      return { items: await tasks.remove([request.id]) };
    case 'restore':
      return { items: await tasks.restore([request.id]) };
    case 'move': {
      const at = request.due ? wall(new Date(request.due), timeZone) : null;
      return { items: [await tasks.change(request.id, { due: request.due, allDay: at?.hh === 0 && at.mm === 0 })] };
    }
    case 'emergency':
      if (!(await setEmergency(ctx.store, request.listId, request.active, now, timeZone))) throw new ToolError('Esa lista ya no existe.');
      return;
    case 'cancelAgent':
      return void (await pc.cancel(request.id));
    case 'cancelErrand':
      return void (await cancelErrand(ctx, request.id));
    case 'saveTask':
      return saveTask(ctx, request.task);
    case 'saveEvent':
      return saveEvent(ctx, request.event);
    case 'deleteEvent':
      return ctx.calendar.remove(request.id);
    case 'saveWatch':
      return saveWatch(ctx, request.watch);
    case 'saveFact':
      return saveFact(ctx, request.fact);
    case 'deleteFact':
      return deleteFact(ctx, request.id);
    case 'facts':
      return { facts: docs.read('memory', NO_MEMORY).facts, lessons: readLessons(docs) };
    case 'forgetLesson':
      return forgetLesson(ctx, request.id);
    case 'pairDevice':
      return { code: await pairCode(ctx) };
    case 'shut':
      return shut(ctx);
    case 'saveWhen':
      return saveWhen(ctx, request.when);
    case 'deleteWhen':
      return deleteWhen(ctx, request.id);
    case 'undo': {
      const { entry } = await undoOne(ctx, request.id);
      // Taken back straight away: she got it wrong.
      if (entry.by === 'voz' && now.getTime() - Date.parse(entry.at) < 2 * 60_000) await undidAtOnce(ctx, entry.said ?? entry.what);
      return;
    }
    case 'failures':
      return mistakes(ctx);
    case 'failure':
      return onFailure(ctx, request);
    case 'suggestions':
      return { suggestions: readSuggestions(docs).list.toSorted((a, b) => b.last.localeCompare(a.last)) };
    case 'suggestion': {
      if (request.do === 'apuntar') {
        if (isOff(ctx, 'sugerencias')) throw new ToolError('Las sugerencias están apagadas. Puedes encenderlas en Control, en Funciones.');
        if (!request.text) throw new ToolError('Falta la sugerencia.');
        await suggest(ctx, { text: request.text, from: 'eneko' });
      } else if (request.do === 'estado' && request.id && request.status) await setSuggestionStatus(ctx, request.id, request.status);
      else if (request.do === 'borrar') await forgetSuggestion(docs, request.id);
      return { suggestions: readSuggestions(docs).list.toSorted((a, b) => b.last.localeCompare(a.last)) };
    }
    case 'feature':
      if (request.id === 'apple_espejo') { await setAppleMirror(ctx, request.on); if (request.on) await syncAppleMirror(ctx); return; }
      return setFeature(ctx, request.id as FeatureId, request.on);
    case 'setQuiet':
      return void (await setQuiet(docs, request.quiet));
    case 'backup': {
      if (request.do === 'hacer') await makeBackup(ctx, 'manual');
      else {
        if (!request.id) throw new ToolError('Falta qué copia restaurar.');
        await restoreBackup(ctx, request.id);
      }
      return { backups: readBackups(docs) };
    }
    case 'relevo': {
      if (request.do === 'configurar') await setRelevoFolder(docs, request.folderId ?? '');
      else if (request.do === 'exportar') return { relevo: relevoState(ctx), relevoPackages: [await exportRelevo(ctx)] };
      else if (request.do === 'listar') return { relevo: relevoState(ctx), relevoPackages: await listRelevo(ctx) };
      else {
        if (!request.id) throw new ToolError('Falta qué paquete de relevo restaurar.');
        await importRelevo(ctx, request.id, request.confirm === true);
      }
      return { relevo: relevoState(ctx) };
    }
    case 'matter':
      return void (request.do === 'reabrir' ? await reopen(ctx, request.id) : await settle(ctx, [request.id], request.do));
    case 'thread':
      return onThread(ctx, request);
    case 'mailRule':
      return { count: (await always(ctx, request.rule)).done.length };
    case 'cleanup':
      return cleanUp(ctx, request);
    case 'signup':
      if (request.do === 'have' || request.do === 'ignore') return settleSignups(ctx, request.keys ?? [], request.do);
      if (request.do === 'review') await startSweep(ctx);
      // Short, so that the screen moves: it asks again while there is something left.
      return sweep(ctx, 5000);
    case 'forgetMailRule':
      return askAgain(ctx, request.id);
    case 'session':
      return void (await answerSession(ctx, request.id, request.do, request.text, request.turn));
    case 'lookAtMail':
      return { count: (await lookAtMail(ctx, true))?.fresh.length ?? 0 };
    case 'unwatch':
      return removeWatch(docs, request.id);
    case 'setDevice':
      return pc.set(request.id, { ...(request.name ? { name: request.name } : {}), ...(request.always === undefined ? {} : { always: request.always }) });
    case 'forgetDevice':
      return pc.set(request.id, null);
    case 'device':
      return pc.control(request.id, request.do, request.arg);
    case 'saveAutomation':
      return void (await saveAutomation(docs, request.automation, now, timeZone));
    case 'deleteAutomation':
      return deleteAutomation(docs, request.id);
    case 'runAutomation':
      return launchById(ctx, request.id);
    case 'here':
      return saveHere(ctx, request);
    case 'saveSpot':
      return saveSpot(ctx, request.spot);
    case 'deleteSpot':
      return deleteSpot(ctx, request.id);
    case 'forgetCar':
      return forgetCar(ctx);
    case 'setBalance':
      return setBalance(ctx, request.balance);
    case 'notToday':
      return notToday(ctx);
    case 'trip':
      return answerTrip(ctx, request.yes);
    case 'startTimer':
      return void (await startTimer(docs, request.minutes, request.label, now));
    case 'stopTimer':
      return stopTimer(docs, request.id);
    case 'setPolicy':
      return setPolicy(docs, request.policy);
    case 'saveContact': {
      const was = docs.read('contacts', NO_CONTACTS).contacts.find(({ id }) => id === request.contact.id);
      if (was && was.name !== request.contact.name) await moveLives(docs, was.name, request.contact.name);
      const contact = Object.fromEntries(Object.entries(request.contact).filter(([, value]) => value !== '')) as typeof request.contact;
      return void (await docs.update('contacts', NO_CONTACTS, ({ contacts }) => {
        // Whoever saves it without saying anything about the birthday must not lose it. An empty one takes it away.
        const { birthday } = contacts.find((item) => item.id === contact.id) ?? {};
        const saved = { ...(birthday && request.contact.birthday === undefined ? { birthday } : {}), ...contact, id: contact.id ?? newId() };
        if (!contact.id && contacts.length >= 200) throw new ToolError('Ya hay 200 contactos.');
        return { contacts: contacts.some((item) => item.id === saved.id) ? contacts.map((item) => (item.id === saved.id ? saved : item)) : [...contacts, saved] };
      }));
    }
    case 'saveMovements':
      return closeReminders(ctx, await saveMovements(ctx, request.movements));
    case 'deleteMovements':
      return deleteMovements(ctx, request.ids);
    case 'setMoney':
      return setMoney(ctx, request.settings);
    case 'saveFixed':
      return void (await saveFixed(ctx, [request.fixed]));
    case 'deleteFixed':
      return deleteFixed(ctx, request.id);
    case 'setGoal':
      return void (await setGoal(ctx, request.goal));
    case 'saveMeal':
      return void (await saveMeals(docs, [request.meal], now));
    case 'water':
      return setWater(ctx, request.day, request.ml);
    case 'allergen':
      if (request.do === 'apuntar') {
        if (!request.name) throw new ToolError('Falta qué alérgeno vigilar.');
        await watchAllergen(ctx, request.name);
        return;
      }
      if (!request.id) throw new ToolError('Falta cuál dejar de vigilar.');
      return unwatchAllergen(ctx, request.id);
    case 'guided':
      return saveGuided(ctx, request.session);
    case 'bodyPrefs':
      return setPrefs(ctx, request.prefs);
    case 'activateDiet':
      return void (await activateDiet(docs, request.id));
    case 'mealState': {
      // Skipped or changed, said with a tap: a zero-kcal note for that moment, so the day reads right.
      const food = readFood(docs);
      const diet = food.diets.filter(({ from, until }) => from <= request.day && (!until || request.day <= until)).sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || b.from.localeCompare(a.from))[0];
      const planned = diet?.meals.find((meal) => meal.moment === request.moment && (!meal.days.length || meal.days.includes(((new Date(`${request.day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1)));
      const at = new Date(`${request.day}T12:00:00.000Z`).toISOString();
      return void (await saveMeals(docs, [{ id: `estado-${request.day}-${request.moment}`, at, moment: request.moment, text: planned?.text ?? 'Sin comer', kcal: 0, protein: 0, about: true, ...(planned ? { planned: planned.id } : {}), state: request.state }], now));
    }
    case 'bodyProposal': {
      const proposal = await decideProposal(ctx, request.id, request.do === 'aceptar');
      if (request.do === 'descartar') return;
      // His yes is what applies it: until then the real plan ruled.
      if (proposal.kind === 'kcal' && proposal.kcal) {
        const diet = readFood(docs).diets.filter(({ active }) => active)[0] ?? readFood(docs).diets.at(-1);
        if (diet) await saveDiet(docs, { ...diet, kcal: proposal.kcal });
      } else if (proposal.kind === 'dieta' && proposal.dietId) await activateDiet(docs, proposal.dietId);
      else if (proposal.kind === 'sustitucion' && proposal.swap) {
        const diet = readFood(docs).diets.find(({ id }) => id === proposal.swap!.dietId);
        if (diet)
          await saveDiet(docs, {
            ...diet,
            meals: diet.meals.map((meal) => (meal.text === proposal.swap!.from ? { ...meal, text: proposal.swap!.to, kcal: proposal.swap!.kcal ?? meal.kcal, protein: proposal.swap!.protein ?? meal.protein } : meal)),
          });
      }
      return;
    }
    case 'saveDiet':
      return void (await saveDiet(docs, request.diet));
    case 'deleteMeal':
      return deleteMeal(docs, request.id);
    case 'deleteDiet':
      return deleteDiet(docs, request.id);
    case 'renamePerson':
      return void (await renamePerson(ctx, request.from, request.to));
    case 'keepBook':
      return switchBook(docs, request, request.on);
    case 'address': {
      const made = await readdress(ctx, request.draft, request);
      if (request.to && made.toName) await remember(docs, { name: made.toName, [made.via === 'gmail' ? 'email' : 'phone']: made.to });
      return { draft: made };
    }
    case 'people':
      return { people: await findPeople(ctx, request.q, request.via) };
    case 'importPeople':
      return { count: await importPeople(docs, request.people, now) };
    case 'mailAccount':
      return changeAccount(docs, request);
    case 'recap': {
      const seen = recap(ctx, request.id);
      await sawRecap(docs, seen.id);
      return { recap: seen };
    }
    case 'saveEntry':
      return void (await saveLog(docs, now, request.book, { entries: [request.entry] }));
    case 'deleteEntry':
      return void (await saveLog(docs, now, request.book, { drop: [request.id] }));
    case 'saveLogBook':
      return void (await saveLog(docs, now, request.book.id ?? null, { shape: request.book }));
    case 'deleteLogBook':
      return void (await deleteLog(docs, request.id));
    case 'forgetContact':
    {
      const gone = docs.read('contacts', NO_CONTACTS).contacts.find(({ id }) => id === request.id);
      if (gone) await moveLives(docs, gone.name);
      return void (await docs.update('contacts', NO_CONTACTS, (doc) => ({ contacts: doc.contacts.filter((contact) => contact.id !== request.id) })));
    }
    case 'send':
      // Mail only: a WhatsApp draft is refused by sendDraft, with the way to commission it instead.
      await sendDraft(request.draft, ctx);
      return {};
    case 'saveSubject':
      return void (await saveSubject(ctx, request.subject));
    case 'deleteSubject':
      return void (await deleteSubject(ctx, request.id));
    case 'uniPrefs':
      return setUni(ctx, request.prefs);
    case 'exam':
      return answerExam(ctx, request.id, request.do);
    case 'deleteTrip':
      return deleteTrip(ctx, request.id);
    case 'saveTrip':
      return void (await newTrip(ctx, request.trip.place, request.trip, request.trip.leave));
    case 'packing':
      return pack(ctx, request.id, request);
    case 'team':
      return setMate(ctx, request.id, request.do);
    case 'life':
      return void (await docs.update('lives', NO_LIVES, ({ items }) => ({ items: request.do === 'borrar' ? items.filter(({ id }) => id !== request.id) : items.map((item) => (item.id === request.id ? { ...item, done: true as const } : item)) })));
    case 'nudge':
      return setNudge(ctx, request.id, request.on);
    case 'normal':
      return sayNormal(ctx, request.key);
    case 'settleHouse':
      return settleHouse(ctx, request.id);
    case 'forgetDetail':
      return forgetDetail(ctx, request.id);
    case 'stopActivity':
      return void (await stopActivity(ctx, request.id));
    case 'factProposal':
      return void (await decideFactProposal(ctx, request.id, request.do));
    case 'neverAsk':
      return void (await addNeverAsk(ctx, request.topic));
    case 'revokeNeverAsk':
      return void (await revokeNeverAsk(ctx, request.id));
    case 'recurring':
      return void (await setRecurring(ctx, request.id, { on: request.on }));
    case 'reusableTool':
      return void (await setReusableTool(ctx, request.id, request.on));
    case 'helenQueue':
      return void (await answerHelenQueue(ctx, request.id, request));
    case 'pantryTap': {
      const tapped = await tapPantry(ctx, request.id, request.do);
      return { pantry: { name: tapped.item.name, qty: tapped.item.qty, unit: tapped.item.unit, ...(tapped.alert ? { alert: tapped.alert } : {}), ...(tapped.listed ? { listed: true } : {}) } };
    }
    case 'pantryState': {
      const item = hogarView(ctx).pantry.find((one) => one.id === request.id);
      if (!item) throw new ToolError('Eso ya no está en la despensa.');
      return void (await setPantryState(ctx, item.name, request.state));
    }
    case 'pantryAdd':
      return void (await addPantry(ctx, { name: request.name, qty: request.qty, unit: request.unit, expires: request.expires, barcode: request.barcode }));
    case 'productSave':
      return void (await saveProduct(ctx, { barcode: request.barcode, name: request.name, brand: request.brand }));
    case 'newsTopic':
      return void (await setNewsTopic(ctx, request.topic, request.weight));
    case 'newsHeard':
      return void (await markHeard(ctx, newsQueue(ctx).map(({ id: newsId }) => newsId)));
    case 'guestAdd': {
      const made = await addGuest(ctx, request.name);
      return { guestCode: made.code };
    }
    case 'guestRevoke':
      return void (await revokeGuest(ctx, request.id));
    case 'homeAssistantUrl':
      return void (await setHomeAssistantUrl(ctx, request.url));
    case 'alarmSnooze':
      return void (await snoozeAlarm(ctx, request.id));
    case 'alarmStop':
    case 'alarmDrop':
      return void (await stopAlarm(ctx, request.id, request.action === 'alarmDrop'));
    case 'stationAdd':
      return void (await addStation(ctx, request));
    case 'stationPlay':
      return void (await playStation(ctx, request.name));
    case 'deviceRegister':
      return void (await registerDevice(ctx, request));
    case 'intercomHeard':
      return void (await markIntercomHeard(ctx, request.deviceId));
    case 'musicSource':
      return void (await setMusicSource(ctx, request.source));
    case 'rainWatch':
      return void (await setRainWatch(ctx, request.on));
    case 'bookPosition':
      return void (await saveBookPosition(ctx, request.id, request.positionSec));
    case 'level':
      return void (await setLevel(ctx, request.id, request.level));
    case 'spendCap':
      return void (await setCap(ctx, request.capTokens, request.eurosPerMillion));
    case 'pauseAll':
      return void (await pauseAll(ctx));
    case 'resumeAll':
      return void (await resumeAll(ctx));
    case 'handoffPending':
      return void (await handoffPending(ctx));
    case 'ideasSubscription': {
      featureGate(ctx, 'suscripciones');
      if (request.do === 'queda') await keepSubscription(ctx, request.id);
      else if (request.do === 'ya_cancelada') await markCancelled(ctx, request.id);
      else await cancelSubscription(ctx, request.id, request.do === 'cancelar_yo' ? 'yo' : 'helen');
      return;
    }
    case 'ideasSource':
      featureGate(ctx, 'comparador');
      return void (await addSource(ctx, { name: request.name, searchUrl: request.searchUrl }));
    case 'ideasSearch':
      featureGate(ctx, 'comparador');
      return void (await delegateComparison(ctx, request.what, request.budgetEuros));
    case 'ideasBuy':
      featureGate(ctx, 'comparador');
      return void (await delegatePurchase(ctx, request.comparison, request.offer));
    case 'ideasStyle':
      featureGate(ctx, 'estilo');
      return void (await saveStyle(ctx, {
        colors: request.colors,
        styles: request.styles,
        brands: request.brands,
        avoid: request.avoid,
        budgetCents: request.budgetEuros === undefined ? undefined : Math.round(request.budgetEuros * 100),
        note: request.note,
      }));
    case 'ideasGarment':
      featureGate(ctx, 'estilo');
      return void (await addGarment(ctx, request));
    case 'ideasOutfits':
      featureGate(ctx, 'estilo');
      return void (await outfitsOf(ctx, { occasion: request.occasion, season: request.season }));
    case 'ideasOutfitSave':
      featureGate(ctx, 'estilo');
      return void (await saveOutfit(ctx, request.id, true));
    case 'ideasWatch':
      featureGate(ctx, 'vigilancia_precios');
      return void (await watchPrice(ctx, request));
    case 'ideasWatchDo': {
      featureGate(ctx, 'vigilancia_precios');
      if (request.do === 'revisar') await delegatePriceCheck(ctx);
      else if (request.do === 'precio_ahora') await recordPrice(ctx, request.id, request.currentEuros ?? 0);
      else if (request.do === 'ya_reclamada') await markClaimed(ctx, request.id);
      else if (request.do === 'cerrar') await closeWatch(ctx, request.id);
      else await claimDrop(ctx, request.id, request.do === 'reclamar_yo' ? 'yo' : 'helen');
      return;
    }
    case 'ideasImport':
      featureGate(ctx, 'importar_memoria');
      return void (await startMemoryImport(ctx, request.source, request.text));
    case 'ideasImportChoose':
      featureGate(ctx, 'importar_memoria');
      return void (await chooseMemoryImport(ctx, request.id, request.marked));
    case 'ideasImportUndo':
      featureGate(ctx, 'importar_memoria');
      return void (await undoMemoryImport(ctx, request.id));
    case 'ideasRefresh':
      featureGate(ctx, 'panel');
      return void (await refreshMorning(ctx));
    case 'ideasBTravelSearch':
      featureGate(ctx, 'viajes_buscar');
      return void (await delegateTravelSearch(ctx, request));
    case 'ideasBTravelSource':
      featureGate(ctx, 'viajes_buscar');
      return void (await addTravelSource(ctx, request));
    case 'ideasBBook': {
      featureGate(ctx, 'viajes_buscar');
      if (request.do === 'ya_reservada') await markBooked(ctx, request.comparison);
      else if (request.do === 'descartar') await discardComparison(ctx, request.comparison);
      else await delegateBooking(ctx, request.comparison, request.offer, request.do);
      return;
    }
    case 'ideasBItinerary':
      featureGate(ctx, 'viajes_buscar');
      return void (await saveItinerary(ctx, request));
    case 'ideasBItineraryItem':
      featureGate(ctx, 'viajes_buscar');
      return void (await addItineraryItem(ctx, request.itinerary, request));
    case 'ideasBFlight':
      featureGate(ctx, 'seguimiento_vuelos');
      return void (await watchFlight(ctx, request));
    case 'ideasBFlightDo': {
      featureGate(ctx, 'seguimiento_vuelos');
      if (request.do === 'revisar') await delegateFlightCheck(ctx, request.code);
      else await closeFlightWatch(ctx, request.code);
      return;
    }
    case 'ideasBSavings':
      featureGate(ctx, 'ahorro');
      return void (await addSavingsGoal(ctx, request));
    case 'ideasBSavingsDo': {
      featureGate(ctx, 'ahorro');
      if (request.do === 'aportar') await addSaved(ctx, request.goal, request.euros ?? 0);
      else await setGoalStatus(ctx, request.goal, request.do === 'pausar' ? 'pausada' : 'activa');
      return;
    }
    case 'ideasBCut':
      featureGate(ctx, 'ahorro');
      return void (await decideCut(ctx, request.cut, request.do));
    case 'ideasBInternet':
      featureGate(ctx, 'factura_internet');
      return void (await saveInternetBill(ctx, request));
    case 'ideasBInternetDo': {
      featureGate(ctx, 'factura_internet');
      if (request.do === 'buscar') await delegateTariffSearch(ctx);
      else if (request.do === 'ya_cambiada') await markTariffSwitched(ctx, request.offer);
      else await proposeTariffSwitch(ctx, request.offer, request.do === 'cambiar_yo' ? 'yo' : 'helen');
      return;
    }
    case 'ideasBCar':
      featureGate(ctx, 'seguro_coche');
      return void (await saveCarPolicy(ctx, request));
    case 'ideasBCarDo': {
      featureGate(ctx, 'seguro_coche');
      if (request.do === 'buscar') await delegateCarQuotes(ctx);
      else if (request.do === 'ya_cambiado') await markCarSwitched(ctx, request.quote);
      else await proposeCarSwitch(ctx, request.quote, request.do === 'cambiar_yo' ? 'yo' : 'helen');
      return;
    }
    case 'ideasBHabit':
      featureGate(ctx, 'habitos');
      return void (await addHabitPlan(ctx, request));
    case 'ideasBHabitDo': {
      featureGate(ctx, 'habitos');
      if (request.do === 'resistio' || request.do === 'recaida') await markHabitDay(ctx, request.habit, request.do);
      else if (request.do === 'pica') await noteHabitMoment(ctx, request.habit, request.context);
      else await setHabitStatus(ctx, request.habit, request.do === 'pausar' ? 'pausado' : request.do === 'reanudar' ? 'activo' : 'cerrado');
      return;
    }
    case 'ideasCCrossword':
      featureGate(ctx, 'crucigramas');
      return void (await answerCrossword(ctx, request.guesses, request.theme));
    case 'ideasCCrosswordReveal':
      featureGate(ctx, 'crucigramas');
      return void (await revealCrossword(ctx, request.theme));
    case 'ideasCQuiz':
      featureGate(ctx, 'quiz_personalidad');
      return void (await answerQuiz(ctx, request.answers));
    case 'ideasCPodcast':
      featureGate(ctx, 'podcast_tema');
      return void (await addPodcastShow(ctx, request));
    case 'ideasCPodcastDo': {
      featureGate(ctx, 'podcast_tema');
      if (request.do === 'episodio') await makeEpisode(ctx, request.show);
      else if (request.do === 'escuchado') await markEpisodeListened(ctx);
      else await setPodcastStatus(ctx, request.show, request.do === 'pausar' ? 'pausado' : 'activo');
      return;
    }
    case 'ideasCCreation': {
      featureGate(ctx, request.kind === 'video' ? 'videos_generados' : 'juegos_selfie');
      const order = await createOrder(ctx, request);
      // The button says «encargar»: with consent it goes to Helen, without it stays a draft.
      if (request.consent) await delegateCreation(ctx, order.id, true);
      return;
    }
    case 'ideasCCreationDo': {
      // The tap is his yes for delegating with the photo he referenced.
      if (request.do === 'encargar') await delegateCreation(ctx, request.id, true);
      else if (request.do === 'descartar') await discardCreation(ctx, request.id);
      else await markCreationPublished(ctx, request.id);
      return;
    }
    case 'ideasCYear':
      featureGate(ctx, 'resumen_instagram');
      return void (await saveYear(ctx, request));
    case 'ideasCYearDo': {
      featureGate(ctx, 'resumen_instagram');
      if (request.do === 'reunir') await delegateYearGather(ctx);
      else await delegateYearPublish(ctx);
      return;
    }
    case 'ideasCRoom':
      featureGate(ctx, 'habitacion_3d');
      return void (await saveRoom(ctx, request));
    case 'ideasCRoomPiece':
      featureGate(ctx, 'habitacion_3d');
      return void (await addFurniture(ctx, request.room, request));
    case 'ideasCRoomMove':
      featureGate(ctx, 'habitacion_3d');
      return void (await moveFurniture(ctx, request.room, request.piece, request));
    case 'ideasCRoomPhoto':
      featureGate(ctx, 'habitacion_3d');
      return void (await delegateRoomPhoto(ctx, request.room, true));
    case 'ideasCWeb':
      featureGate(ctx, 'clonar_web');
      return void (await saveWebClone(ctx, request));
    case 'ideasCWebDo': {
      featureGate(ctx, 'clonar_web');
      if (request.do === 'analizar_helen') await delegateWebAnalysis(ctx, request.id);
      else await delegateWebBuild(ctx, request.id);
      return;
    }
    case 'ideasCLocal':
      featureGate(ctx, 'novedades_locales');
      return void (await setLocalArea(ctx, request.area));
    case 'ideasCLocalSource':
      featureGate(ctx, 'novedades_locales');
      return void (await addLocalSource(ctx, request));
    case 'ideasCLocalDo':
      featureGate(ctx, 'novedades_locales');
      return void (await delegateLocalSearch(ctx));
    case 'ideasCTour':
      featureGate(ctx, 'tour_capacidades');
      return void (await setTourStep(ctx, request.step));
    case 'supervisor': {
      if (request.ai !== undefined) await setAi(ctx, request.ai);
      if (request.spendLimitEuros !== undefined || request.tokenBudget !== undefined)
        await setSupervisorLimits(ctx, { spendLimitEuros: request.spendLimitEuros, tokenBudget: request.tokenBudget });
      return;
    }
    case 'setDetails':
      return setDetails(ctx, request);
    case 'persona':
      return void (await setPersona(ctx, request.id, { off: request.off, name: request.name }));
    case 'quarterGoal': {
      if (request.do === 'apuntar') await addGoal(ctx, request.text ?? '');
      else if (request.id && request.do === 'borrar') await dropGoal(ctx, request.id);
      else if (request.id) await setGoalDone(ctx, request.id, request.do === 'hecho');
      return;
    }
    case 'lifeMode':
      return void (await setLifeMode(ctx, request.kind, request.until ? new Date(request.until) : undefined));
    case 'proposal':
      return void (await setProposal(ctx, request.id, request.status));
    case 'why':
      return { why: whyAnswer(ctx, request.turn) };
    case 'known':
      return {
        known: {
          facts: docs.read('memory', NO_MEMORY).facts,
          lessons: readLessons(docs),
          corrections: readCorrections(docs),
          contacts: docs.read('contacts', NO_CONTACTS).contacts,
          accounts: ctx.google === 'connected' && !ctx.demo ? accounts(docs) : [],
          notebooks: readLogs(docs).map((book) => ({ id: book.id, name: book.name, fields: book.fields.map(({ name }) => name), entries: book.entries.length, ...(book.goal ? { goal: `${book.goal.amount} por ${book.goal.per}` } : {}) })),
        },
      };
    case 'undoCorrection':
      return undoCorrection(ctx, request.id);
    case 'forgetChat':
      await forgetWords(docs);
      await forgetTalk(docs);
      return void (await docs.update('chat', NO_CHAT, (doc) => ({ turns: [], usage: doc.usage })));
  }
}
