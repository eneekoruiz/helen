/**
 * What the browser, the channels (Telegram, Alexa, terminal) and Eneko's PC exchange with Helen.
 * Types only: safe to import from client and server code.
 */

export const ASSISTANT_NAME = 'Helen';
/** His own app for tasks. Helen works on that data; she does not try to be that app. */
export const RECORDATORIOS_APP = 'https://recordatorios-delta.vercel.app';

export type Channel = 'web' | 'telegram' | 'alexa' | 'siri' | 'cli' | 'cron' | 'agent';

// ---------------------------------------------------------------- tasks and reminders (Recordatorios)

export type Repeats = 'day' | 'week' | 'month' | 'year';

export interface TaskItem {
  id: string;
  title: string;
  /** Name of the list as Eneko sees it, e.g. "Compra". */
  list: string;
  listId: string;
  /** ISO instant, or null when it has no date. */
  due: string | null;
  /** The date matters, the clock time does not. */
  allDay?: boolean;
  done: boolean;
  priority: 'high' | 'normal' | 'low';
  repeats?: Repeats | null;
  notes?: string;
  overdue?: boolean;
}

export interface CalendarItem {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay?: boolean;
  location?: string;
}

// ---------------------------------------------------------------- food

export type Moment = 'desayuno' | 'media_manana' | 'comida' | 'merienda' | 'cena' | 'otro';

export type MealState = 'segun_plan' | 'cambiada' | 'saltada';
export interface MealPart {
  name: string;
  /** As he would say it: "150 g", "una cucharada". */
  amount?: string;
  kcal: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}
export interface Meal {
  id: string;
  at: string;
  text: string;
  /** Without it, the hour says which one it was. */
  moment?: Moment;
  /** He wants them always, even if they are only close. */
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  /** Worked out by eye: not a figure he gave. It is always said as an estimate. */
  about?: true;
  /** It was what his diet had: the id of that `DietMeal`. */
  planned?: string;
  /** Against the plan: as planned, changed for something else, or skipped (point 99). */
  state?: MealState;
  /** How it was noted: a plate photo, a label photo, a menu, his words or his voice (101, 39, 76). */
  source?: 'foto' | 'etiqueta' | 'carta' | 'texto' | 'voz';
  /** The breakdown he confirmed before it was saved, for a plate photo (101). */
  parts?: MealPart[];
  /** Watched allergens found in it, by name (60). */
  allergens?: string[];
}

/** Something to eat on some days at one moment. Several for the same day and moment are alternatives: "opción 1, opción 2". */
export interface DietMeal {
  id: string;
  /** 1 Monday to 7 Sunday. Empty: every day. */
  days: number[];
  moment: Moment;
  text: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

/** What he is meant to eat. The one in force is the last that has begun; the ones before are kept, to compare each month with its own. */
export type DietAuthorKind = 'nutricionista' | 'madre' | 'otra' | 'propia' | 'especialista';
export interface Diet {
  id: string;
  name: string;
  /** First and last day, "2026-12-23". */
  from: string;
  until?: string;
  /** For the whole day, when it says so. */
  kcal?: number;
  protein?: number;
  meals: DietMeal[];
  notes?: string;
  /** The photo or the PDF it came from, in his Drive. */
  file?: { id: string; url: string };
  /** Who gave it, and when it was saved: a real person outranks la nutricionista (9, 6). */
  author?: string;
  authorKind?: DietAuthorKind;
  savedAt?: string;
  /** How it arrived: her own folder in Drive keeps the originals (9). */
  source?: 'foto' | 'pdf' | 'dictada' | 'propia';
  /** Explicitly the one in force, even if a newer one exists. Only one at a time. */
  active?: true;
  /** Amounts that could not be read: she asks instead of guessing them (9). */
  illegible?: string[];
}

export interface RecipeSummary {
  id: string;
  name: string;
  category: string;
  kcal: number;
  protein: number;
  carbs: number;
  fats: number;
  ingredients: Array<{ name: string; amount: number; unit: string }>;
  instructions: string;
  tags: string[];
  /** Saved from a link he passed on, with where it came from (40). */
  sourceUrl?: string;
  savedAt?: string;
  servings?: number;
  /** Watched allergens in it, by name (60). */
  allergens?: string[];
}

// ---------------------------------------------------------------- nutritionist and coach (phase 4)

/** An allergen he wants watched in diets, recipes, meals and menus (60). */
export interface WatchedAllergen {
  id: string;
  name: string;
  /** Who said it and when: a real person's word, kept as it was said. */
  by?: string;
  at: string;
}

/** A proposal from la nutricionista or el coach. Nothing changes until he accepts it: the real plan rules. */
export interface BodyProposal {
  id: string;
  kind: 'kcal' | 'progresion' | 'sustitucion' | 'menu' | 'dieta' | 'compra' | 'otro';
  /** Who proposes it: "la nutricionista" or "el coach" as he has them named. */
  who: string;
  text: string;
  detail?: string;
  at: string;
  status: 'pendiente' | 'aceptada' | 'descartada';
  /** What accepting it would set, when it is a figure: the day's kcal, or an exercise weight. */
  kcal?: number;
  protein?: number;
  exercise?: string;
  kilos?: number;
  /** A diet of la nutricionista's own, waiting to be made the one in force. */
  dietId?: string;
  /** A checked substitution waiting for his yes: what goes, what comes and its figures. */
  swap?: { dietId: string; from: string; to: string; kcal?: number; protein?: number };
}

/** A progress photo. Private: only the Drive reference is kept, never shared (37). */
export interface ProgressPhoto {
  id: string;
  at: string;
  pose?: string;
  weightKg?: number;
  note?: string;
  file?: { id: string; url: string };
}

/** A dish he eats often, learnt from what he confirms, so it can be noted in one tap (101). */
export interface UsualDish {
  id: string;
  name: string;
  kcal: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  times: number;
  lastAt: string;
}

export interface GuidedSet {
  kilos?: number;
  reps?: number;
  done?: true;
}
export interface GuidedExercise {
  name: string;
  sets: GuidedSet[];
  restSeconds: number;
  /** What to do instead when the machine is busy (57). */
  alternative?: string;
}
/** A workout guided exercise by exercise. It lives on the phone too, so it works offline (36, 70). */
export interface GuidedSession {
  id: string;
  day: string;
  name: string;
  exercises: GuidedExercise[];
  /** Where he is: exercise and set. */
  at: { exercise: number; set: number };
  /** Resting until then (ISO), or done. */
  restUntil?: string;
  done?: true;
  updatedAt: string;
}

/** One exercise of the gym through the days: the best of each one, the oldest first. */
export interface Lift {
  name: string;
  days: Array<{ day: string; kilos: number; reps?: number }>;
}

/** One day of what his watch or phone counted (38). */
export interface HealthDay {
  day: string;
  steps?: number;
  minutes?: number;
  sleepMinutes?: number;
  heartRate?: number;
  restingHeartRate?: number;
  weightKg?: number;
  source?: string;
}

export interface BodyPrefs {
  /** What a spoon, a glass or a handful weighs for him, in grams: adjustable (96). */
  spoonG?: number;
  teaspoonG?: number;
  glassMl?: number;
  handfulG?: number;
  /** What he is after, for calorie proposals: maintaining is the safe default (39). */
  goal?: 'mantener' | 'perder' | 'ganar';
  /** Rest between sets in the guided workout, seconds (36). */
  restSeconds?: number;
  /** Water he aims for a day, ml (99). */
  waterMl?: number;
  /** Only to work out where to start when nobody has given him a figure. */
  heightCm?: number;
  born?: number;
  sex?: 'hombre' | 'mujer';
  activity?: 'poca' | 'ligera' | 'media' | 'alta';
}

/** Everything phase 4 keeps, as the screens see it. */
export interface CuerpoView {
  allergens: WatchedAllergen[];
  proposals: BodyProposal[];
  recipes: RecipeSummary[];
  photos: ProgressPhoto[];
  usual: UsualDish[];
  water: Array<{ day: string; ml: number }>;
  guided?: GuidedSession;
  health: HealthDay[];
  /** How each exercise of the gym goes. */
  lifts?: Lift[];
  prefs: BodyPrefs;
  /** Latest body measures from his journal, for the diet screen (99). */
  measures?: Array<{ name: string; value: number; unit: string; day: string }>;
  /** The weekly menu already put in his calendar, so it is not put twice (41). */
  menuSync?: { dietId: string; week: string; events: string[]; at: string };
}

// ---------------------------------------------------------------- AI agents running on the PC

export type AgentName = 'claude' | 'codex' | 'antigravity' | 'opencode';

export interface AgentTask {
  id: string;
  agent: AgentName;
  goal: string;
  project: string;
  /** requested: asked from here, the PC has not picked it up yet. blocked: needs Eneko (sign in, unsupported). */
  status: 'requested' | 'waiting' | 'blocked' | 'running' | 'done' | 'failed';
  runAt: string | null;
  /** Why it waits or failed, in plain Spanish. */
  reason?: string;
  /** Beginning of what the agent answered. */
  answer?: string;
  finishedAt?: string;
  /** Device doing it. Empty while it waits for one that is on and can. */
  device?: string;
}

/**
 * permission: it wants to do something and needs his yes. question: it asks him. done: it finished. half: it stopped
 * with things to do. quota: its limit is over. failed: an error. stopped: he stopped it.
 */
export type SessionWhy = 'permission' | 'question' | 'done' | 'half' | 'quota' | 'failed' | 'stopped' | 'disconnected' | 'unclear';

export type SessionDo = 'seguir' | 'contestar' | 'permitir' | 'denegar' | 'cerrar' | 'mover';

export interface AgentSession {
  id: string;
  agent: AgentName;
  project: string;
  /** What Eneko asked last. */
  goal: string;
  /** working: writing right now. waiting: finished its turn, it is Eneko's move. stopped: cut half way. */
  state: 'working' | 'waiting' | 'stopped';
  /** What there is behind it. A computer with an older program does not say. */
  why?: SessionWhy;
  /** What it asks him, or what went wrong. */
  ask?: string;
  options?: string[];
  /** Its own list of things to do. */
  left?: { done: number; total: number; next?: string };
  /** With `quota`: when it can go on. */
  resetsAt?: string;
  /** With `permission`: the question that can be answered from here. Without it, only at the computer. */
  permission?: string;
  /** When he answered from here, until the conversation goes on. */
  sent?: string;
  /** Working, and what it has been on for a while: a long command, or a permission its computer does not tell about. */
  doing?: string;
  /** Beginning of the last answer. */
  last: string;
  updatedAt: string;
}

export interface AgentQuota {
  agent: AgentName;
  /** "5 horas", "semana"… */
  window: string;
  usedPercent: number | null;
  resetsAt: string | null;
}

/** Who a computer is. The id is created once on the device and never changes. */
export interface Device {
  id: string;
  /** "Portátil", "PC de casa"… */
  name: string;
  kind: 'sobremesa' | 'portatil';
  /** Eneko leaves it on all day: first choice for anything long. */
  always?: boolean;
}

export interface DeviceLoad {
  /** 0-100. */
  cpu: number;
  memory: number;
  battery?: { percent: number; charging: boolean };
}

/** One of his repositories, seen from a device where `gh` is signed in. */
export interface RepoState {
  name: string;
  url: string;
  ci: 'ok' | 'failing' | 'running' | 'none';
  /** Since when it fails. */
  since?: string;
  prs: number;
  /** Security alerts open. */
  alerts?: number;
  /** Local folder, when it is cloned on that device. */
  project?: string;
}

/** One computer. Helen sees all of them and gives each job to one. */
// ---------------------------------------------------------------- what an outside agent asks of him

/** Something an outside agent, like Muse, wants done and only he can allow. */
export interface Approval {
  id: string;
  at: string;
  /** The name he gave to its key. */
  by: string;
  question: string;
  /** Exactly what would be sent or done. */
  detail?: string;
  confirm: string;
  cancel: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'denied' | 'expired';
  /** After this his yes is worth nothing. */
  until: string;
  decidedAt?: string;
  /** When it was last heard of: asked, answered or over. */
  changedAt?: string;
  /** Whoever asked no longer wants it. */
  withdrawn?: true;
  /** How it ended, in her words. */
  result?: string;
}

/** Something an outside agent has asked Helen for, and how it is. */
export interface Order {
  id: string;
  /** The name he gave to its key. */
  by: string;
  at: string;
  changedAt: string;
  what: string;
  status: 'running' | 'queued' | 'needs_approval' | 'done' | 'failed' | 'denied' | 'expired' | 'cancelled' | 'undone';
  /** The same in words, with what is missing when it is not done. */
  says: string;
  /** How it ended, or why it could not be. */
  result?: string;
  /** After this his yes is worth nothing. */
  until?: string;
  /** It can be taken back. */
  undo?: true;
}

/** Something said to one of his AI conversations, or a new one begun, from outside that computer. */
export interface Intervention {
  id: string;
  at: string;
  /** «Tú», or the agent that asked for it and he said yes to. */
  by: string;
  device: string;
  agent: AgentName;
  project: string;
  /** Missing when it begins a new one. */
  session?: string;
  do: SessionDo | 'empezar';
  /** The words that went out, as they went out. */
  text?: string;
}

/** A command in the terminal of one of his computers. */
export interface TerminalRun {
  id: string;
  at: string;
  /** «Tú», or the agent that asked for it and he said yes to. */
  by: string;
  /** The name of the computer. */
  where: string;
  command: string;
  /** waiting: that computer has not taken it yet. lost: it went off half way, and nobody knows. gone: so long ago that what it said is no longer kept. */
  status: 'waiting' | 'running' | 'done' | 'failed' | 'lost' | 'gone';
  output?: string;
  endedAt?: string;
}

/** The pace a computer read back from itself: the receipt that it really applied it. */
export interface PcPower {
  /** Most of the processor Windows may use, as the computer itself reports it. */
  cpuMax: number;
  mode?: 'pleno' | 'equilibrado' | 'silencioso';
}

export interface PcState extends Device {
  /** Last time it reported. */
  at: string | null;
  online: boolean;
  load?: DeviceLoad;
  repos: RepoState[];
  tasks: AgentTask[];
  sessions: AgentSession[];
  quotas: AgentQuota[];
  projects: string[];
  /** What this PC lets Helen do on it. */
  can: PcAction[];
  /** Last pace it read back from itself. Missing: an older program, or it cannot read it. */
  power?: PcPower;
  /** The permissions Claude Code asks for there reach him. Missing in an older program. */
  asks?: boolean;
}

/** Closed list: free text never becomes a command. sleep and shutdown always ask first. wake turns on another device of the same network. */
export type PcAction = 'open' | 'volume' | 'media' | 'lock' | 'screenshot' | 'notify' | 'sleep' | 'shutdown' | 'wake' | 'power' | 'terminal';

/** PC -> cloud, POST /api/pc (Authorization: Bearer <Helen's own session token; a Recordatorios one only as the old way in>). */
export interface PcReport {
  device: Device;
  /** The first one after he connects it: if he had removed it, it is back. */
  hello?: true;
  version: string;
  load?: DeviceLoad;
  repos?: RepoState[];
  /** Id of its shared folder (Syncthing), so the others can add it. */
  share?: string;
  /** To be woken up by another device of the same network. */
  lan?: { mac: string; broadcast: string };
  tasks?: AgentTask[];
  sessions?: AgentSession[];
  quotas?: AgentQuota[];
  projects?: string[];
  can?: PcAction[];
  asks?: boolean;
  /** The pace read back from the machine itself, so «told» is never taken for «applied». */
  power?: PcPower;
  /** `output`: all that a command or an AI has said, with its lines. `message` is the short one. */
  results?: Array<{ job: string; ok: boolean; taskId?: string; message?: string; output?: string }>;
}

export type PcJob =
  | { id: string; kind: 'queue'; agent: AgentName; goal: string; project?: string; /** ISO instant, or "quota": as soon as the quota returns. */ runAt: string; /** Session id to continue. */ resume?: string }
  | { id: string; kind: 'cancel'; taskId: string }
  /** His answer to an agent that asks for permission on that computer. */
  | { id: string; kind: 'permission'; request: string; allow: boolean }
  /** open: program name or https URL. volume: "0".."100", "sube", "baja", "silencio". media: "play", "siguiente", "anterior". notify: the text. power: "pleno", "equilibrado", "silencioso". */
  | { id: string; kind: 'do'; action: PcAction; arg?: string }
  /** Finds a file by what he calls it and sends it to his phone (Telegram) or leaves it in the shared folder. */
  | { id: string; kind: 'file'; query: string; to: 'telegram' | 'shared' }
  /** Remote terminal over the outbound link: no tunnel, no open port. Only a computer that answered «Todo». */
  | { id: string; kind: 'terminal'; command: string; project?: string };

export interface PcReply {
  ok: true;
  jobs: PcJob[];
  /** Seconds until the next report. */
  next: number;
  /** His other computers, to share the folder with. */
  peers?: Array<{ name: string; share: string }>;
  /** He has removed it from the web: it has to stop reporting. */
  leave?: true;
}

// ---------------------------------------------------------------- people and errands

/** Someone Helen can write to or call for Eneko. */
export interface Contact {
  id: string;
  name: string;
  /** What they are for him: "peluquero", "dentista"… */
  role?: string;
  /** E.164, e.g. +34600111222. */
  phone?: string;
  whatsapp?: boolean;
  email?: string;
  /** "MM-DD", or "YYYY-MM-DD" when the year is known. */
  birthday?: string;
  notes?: string;
}

/** A stretch of time, both ISO instants. */
export interface Slot {
  start: string;
  end: string;
}

/** Something Helen sorts out for him with someone else. */
export interface Errand {
  id: string;
  kind: 'cita' | 'mensaje';
  title: string;
  via: 'whatsapp' | 'llamada';
  contact?: Contact;
  /** active: she is on it. waiting: for the other side. needs_you: the decision is Eneko's. */
  status: 'active' | 'waiting' | 'needs_you' | 'done' | 'failed' | 'cancelled';
  /** Where it stands, in one plain sentence. */
  detail: string;
  /** What he approved: she closes anything inside these, nothing outside. */
  slots?: Slot[];
  /** Appointment agreed. */
  at?: string;
  link?: string;
  createdAt: string;
  updatedAt: string;
}

/** A message he can retouch and send with one tap. What he sees is exactly what is sent. */
/** Somebody of the address book of his phone. */
export interface Person {
  name: string;
  phones?: string[];
  emails?: string[];
}
/** Somebody it can go to, with the address or the number it would go to. */
export interface Found {
  name: string;
  to: string;
  /** What they are for him, or which of his accounts knows them. */
  note?: string;
}

/** One of his mail accounts. */
export interface MailAccount {
  email: string;
  /** What he calls it: "universidad". */
  name: string;
  /** The one she uses when he does not say which, and the one with his calendar and his Drive. */
  main: boolean;
  /** Other addresses it can sign with. */
  aliases?: string[];
}

/** What a mail may ask him to decide. */
export type MatterKind = 'suscripcion' | 'invitacion' | 'factura' | 'plazo' | 'entrega' | 'respuesta';
/** What can be done about it from here. Paying, accepting and cancelling are always his. */
export type MatterDo = 'recordar' | 'gasto' | 'archivar' | 'hecho';

/** Something in his mail that waits for him. */
export interface Matter {
  /** The conversation in Gmail. */
  id: string;
  /** The account of his it came to. */
  account: string;
  kind: MatterKind;
  /** Who it is from: "Netflix". */
  who: string;
  address: string;
  /** "Se renueva tu plan Estándar". */
  what: string;
  /** Cents. */
  amount?: number;
  /** YYYY-MM-DD: when it is renewed, has to be paid, runs out or arrives. */
  due?: string;
  /** Where it is accepted or cancelled. Only pages of services she knows. */
  link?: string;
  /** When the mail came. */
  at: string;
  /** What has been done about it: "Te lo recuerdo el 31 de diciembre". Without it, it waits. */
  outcome?: string;
  doneAt?: string;
  /** She did it by herself, because he had said so for that sender. */
  alone?: true;
}

/** What he has told her to do always with something of a sender, without asking. */
export interface MailRule {
  id: string;
  /** An address, or "@netflix.com" for everything that comes from there. */
  from: string;
  who: string;
  /** Only with these. Without it, with anything from there. */
  kind?: MatterKind;
  do: Exclude<MatterDo, 'hecho'>;
}

/** Something of one sender and kind that he has told her to tick off without asking. */
export interface ThreadRule {
  id: string;
  key: string;
  who: string;
}
/** What he has half done. */
export interface LooseEnds {
  /** Looks done, or has another day (`move`): it waits for him. `task`: the one it goes under. */
  done: Array<{ id: string; task?: string; title: string; said: string; move?: true }>;
  /** What is missing after a purchase or an appointment. */
  asks: Array<{ id: string; text: string; buttons: Array<{ label: string; do: 'dos' | 'gasto' | 'avisar' | 'poner' | 'nada' }> }>;
  /** Lines: what waits for him, what he waits for, what he keeps putting off and old debts. */
  decide: string[];
  others: string[];
  late: string[];
  loans: string[];
  rules: ThreadRule[];
  /** Three times in a row with the same: whether to do it always. */
  offer?: { id: string; who: string };
}

export interface Draft {
  id: string;
  /** whatsapp: a text she leaves written for him to open and send. She never sends it herself. */
  via: 'gmail' | 'whatsapp';
  /** E-mail address or E.164 number. Empty when it is not known: he chooses who on the card. */
  to: string;
  toName?: string;
  /** Who it can be, when it is not clear. */
  options?: Found[];
  /** Which of his addresses it goes out from. */
  from?: string;
  subject?: string;
  body: string;
  /** Answer inside this Gmail thread. */
  thread?: string;
  /** Helen can send it herself (mail only). Otherwise the button opens `link`, with everything written. */
  direct: boolean;
  link: string;
  status: 'draft' | 'sent';
}

/** "Avísame cuando…": a page she looks at from time to time. */
export interface Watch {
  id: string;
  /** What he is waiting for, in his words. */
  what: string;
  url: string;
  every: 'hour' | 'day';
  checkedAt: string | null;
  /** What it said last time, in one line. */
  last?: string;
  /** He waits for a price below this, in euros. */
  below?: number;
  status: 'watching' | 'changed' | 'failing';
}

// ---------------------------------------------------------------- money

/** What happened, with the words he uses. `lib/money.ts` knows what each one does to the money, the debts and the cards. */
export type MovementKind =
  /** Cards or anything else, paid then or later. */
  | 'venta'
  | 'compra'
  /** What was owed is paid: to him, and by him. */
  | 'cobro'
  | 'pago'
  /** A debt without money changing hands now. */
  | 'me_deben'
  | 'debo'
  | 'presto'
  | 'me_prestan'
  | 'gasto'
  | 'ingreso'
  | 'traspaso'
  /** What it takes for an account, a debt or the cards left to be what he says. */
  | 'ajuste';

/** Gift cards of one value: "dos de 20". */
export interface GiftCards {
  /** Cents, like every amount here. */
  value: number;
  count: number;
  brand?: string;
}

/** One line of his history. No balance is kept anywhere: they all come from adding the lines up. */
export interface Movement {
  id: string;
  at: string;
  kind: MovementKind;
  /** What it was worth, in cents. Below zero only in `ajuste`. */
  total: number;
  /** In a sale or a purchase, what was paid then. The rest is owed. Without it, everything was paid. */
  paid?: number;
  /** In a sale, what it had cost him, when he says it. */
  cost?: number;
  who?: string;
  cards?: GiftCards[];
  /** Where the money came in or went out. */
  account?: string;
  /** Where a `traspaso` goes. */
  to?: string;
  what?: string;
  category?: string;
}

/** What a card costs him and what he sells it for, when it is not its value. */
export interface CardPrice {
  value: number;
  brand?: string;
  cost?: number;
  price?: number;
}

export interface MoneySettings {
  /** Where the money goes when he does not say. */
  usual: string;
  accounts: string[];
  /** Who sells him the cards. */
  supplier: string;
  prices: CardPrice[];
  /** Cents a month he does not want to spend beyond. */
  cap?: number;
  /** The Echo may say amounts out loud. */
  aloud?: boolean;
}

/** Something that repeats: a subscription, the rent, his pay. Helen notes it by herself each time its day comes. */
export interface Fixed extends Pick<Movement, 'id' | 'total' | 'who' | 'account' | 'to' | 'what' | 'category'> {
  /** Sales and purchases are different every time. */
  kind: Exclude<MovementKind, 'venta' | 'compra' | 'ajuste'>;
  every: Repeats;
  /** Its first day, "2027-01-31". The rest are worked out from it: here, the last day of each month. */
  from: string;
  /** How many times it has been noted. */
  times: number;
}

/** What he wants to have in an account. */
export interface Goal {
  id: string;
  /** The account. */
  name: string;
  total: number;
  /** Day he wants it by, "2027-07-01". */
  by?: string;
}

export interface Money extends MoneySettings {
  /** In the order he noted them. */
  movements: Movement[];
  fixed: Fixed[];
  goals: Goal[];
}

// ---------------------------------------------------------------- notebooks

/** A column of a notebook. The key stays when he gives it another name. */
export interface LogField {
  key: string;
  /** "Litros", "Asignatura". */
  name: string;
  type: 'numero' | 'euros' | 'minutos' | 'texto' | 'si_no';
  /** Of a number: "km", "l", "kg". */
  unit?: string;
  /** It goes up and down, so adding it up means nothing: a price per litre, a temperature, a mark. */
  sum?: false;
}

/** Something that has happened, with what he has said about it. */
export interface LogEntry {
  id: string;
  at: string;
  /** He named the day and not the hour. */
  allDay?: true;
  /** By the key of each column: euros with their decimals, times in minutes. What he has not said is not there. */
  values: Record<string, number | string | boolean>;
  note?: string;
}

/** "Al menos diez horas a la semana", "como mucho tres al día". */
export interface LogGoal {
  /** Key of the column that is added up. Without it, how many times. */
  field?: string;
  amount: number;
  per: 'day' | 'week' | 'month';
  way: 'al_menos' | 'como_mucho';
}

/** Whatever he wants to keep track of: the fuel, the hours he studies, how he sleeps. */
export interface LogBook {
  id: string;
  name: string;
  fields: LogField[];
  goal?: LogGoal;
  /** In the order he noted them. */
  entries: LogEntry[];
}

// ---------------------------------------------------------------- his places and his day

export type SpotType = 'casa' | 'estudio' | 'deporte' | 'clase' | 'trabajo' | 'otro';

/** Somewhere he goes: home, the library, the gym. */
export interface Spot {
  id: string;
  /** As he calls it: "la biblioteca". */
  name: string;
  type: SpotType;
  /** Without them only its name is known, which is enough for his iPhone to say that he has got there. */
  lat?: number;
  lon?: number;
  /** Metres around that still are that place. */
  radius: number;
  /** The last time he got there. */
  last?: string;
}

/** Somewhere he goes again and again that is not one of his places yet. `type`: what it looks like. */
export interface Often {
  /** Where it is, more or less: that is how it is called when he answers. */
  id: string;
  lat: number;
  lon: number;
  days: number;
  /** Each time, on average. */
  minutes: number;
  last: string;
  type: SpotType;
}

/** Where he left the car. */
export interface Car {
  at: string;
  lat?: number;
  lon?: number;
  /** "Planta 2, plaza 14". */
  note?: string;
}

/** What a good day has a bit of. */
export type Thing = 'estudio' | 'cuerpo' | 'bienestar' | 'casa' | 'gente';

export interface Balance {
  /** What she looks at. */
  things: Thing[];
  /** What he wants of a day: steps, and hours of study. */
  steps: number;
  hours: number;
}

// ---------------------------------------------------------------- what she does by herself, and its controls

/** Something Helen does at a time without being asked. */
export interface Automation {
  id: string;
  /** Built in ones have code behind; "orden" sends `what` to Helen as if he had said it, and tells him the answer. */
  kind: 'manana' | 'noche' | 'repos' | 'insistir' | 'equilibrio' | 'orden';
  name: string;
  /** What she does, in his words. */
  what: string;
  on: boolean;
  /** Local time, "08:00". */
  at: string;
  /** Not at that hour but when he wakes up: with the first sign of life of the morning. */
  wake?: boolean;
  /** 1 Monday to 7 Sunday. Empty: every day. */
  days: number[];
  /** Day of the month instead of days of the week. */
  monthDay?: number;
  nextAt: string | null;
  lastAt: string | null;
  /** How it went last time, in one line. */
  last?: string;
}

export interface Timer {
  id: string;
  label: string;
  minutes: number;
  endsAt: string;
}

/** Who gets the work and how far Helen can go without asking. */
export interface AgentPolicy {
  /** Who does the maintenance of the repositories. auto: whoever has more quota to spare, Claude last. */
  maintenance: AgentName | 'auto';
  /** Below this free quota (%) she asks before using an agent. */
  reserve: number;
  /** preguntar: proposes and waits. solo: sends it to the queue by herself. no: only when he asks. */
  repos: 'preguntar' | 'solo' | 'no';
  /** What he hears of their conversations. todo: also when one finishes. preguntas: only when it needs him. */
  tell?: 'todo' | 'preguntas' | 'nada';
  /** When one runs out of quota. sola: it goes on when it comes back, without asking him each time. */
  quota?: 'preguntar' | 'sola';
}

// ---------------------------------------------------------------- his Google Drive

/** One of the spreadsheets she can keep up to date there: "Finanzas", "Cuentas". */
export interface BookState {
  folder: string;
  name: string;
  on: boolean;
  /** Where it is and when it last went up. Neither until the first time. */
  url?: string;
  at?: string;
  /** Why the last time did not work. */
  problem?: string;
}

// ---------------------------------------------------------------- his password manager

/** His own app too. Helen leaves things in it and never sees what is inside. */
export const VAULT_APP = 'https://passwordmanager-alpha.vercel.app';

/** The public half of a key: what it locks, only his manager opens. */
export interface VaultKey {
  kty: 'RSA';
  n: string;
  e: string;
}

/** A password locked in the browser, all in base64. */
export interface Sealed {
  /** The key of `data`, locked with his manager's. */
  key: string;
  iv: string;
  data: string;
}

/** One waiting for his manager to come for it. */
export interface Packet extends Sealed {
  id: string;
  at: string;
}

// ---------------------------------------------------------------- insistence (cleaning, emergency plan)

export interface EmergencyPlan {
  listId: string;
  list: string;
  active: boolean;
  /** 0 nothing to say, 1-3 increasingly urgent, 4 plan active, 5 month saved. Same scale as Recordatorios. */
  stage: 0 | 1 | 2 | 3 | 4 | 5;
  daysLeft: number;
  daysSinceLast: number | null;
  essentials: TaskItem[];
  pending: number;
}

// ---------------------------------------------------------------- what Helen shows next to her words

/** One thing of his week, his month or his year, to be read at a glance. */
export interface RecapPage {
  /** What is read from far away: "23", "84 €". */
  big: string;
  /** What that is: "cosas hechas". */
  is: string;
  text?: string;
  bars?: Array<{ name: string; value: number; says: string }>;
  items?: string[];
  /** The same inside a sentence: "has hecho 23 cosas". */
  says?: string;
}
export interface Recap {
  /** "2026-12-14" is the week that begins there; "2026-12", the month; "2026", the year. */
  id: string;
  title: string;
  /** "Del 14 al 20 de diciembre". */
  when: string;
  pages: RecapPage[];
  /** The last ones of the other two lengths. */
  others: Array<Pick<Recap, 'id' | 'title'>>;
}

export type Card =
  | { kind: 'tasks'; title: string; action: 'created' | 'completed' | 'updated' | 'deleted' | 'found'; items: TaskItem[] }
  | { kind: 'events'; title: string; action: 'created' | 'found'; items: CalendarItem[] }
  | { kind: 'recipe'; recipe: RecipeSummary }
  | { kind: 'meals'; title: string; items: Meal[] }
  /** One day of his diet next to what he ate, or only one moment of it, or how a stretch of days went. It is drawn from the state, so it is always up to date. */
  | { kind: 'diet'; title: string; from: string; to: string; moment?: Moment }
  | { kind: 'agents'; devices: PcState[] }
  /** What it says comes by itself when it ends. */
  | { kind: 'terminal'; run: TerminalRun }
  | { kind: 'emergency'; plan: EmergencyPlan }
  | { kind: 'errand'; errand: Errand }
  | { kind: 'draft'; draft: Draft }
  /** What his mail asks him to decide. It is drawn as it is now, not as it was when she said it. */
  | { kind: 'matters'; title: string; items: Matter[] }
  | { kind: 'watch'; watch: Watch }
  | { kind: 'timer'; timer: Timer }
  | { kind: 'automation'; automation: Automation }
  /** Lines of his accounts, or names with what each one owes, has or has left. `gone`: ids that are no longer there and can come back. */
  | { kind: 'money'; title: string; movements?: Movement[]; gone?: string[]; lines?: Array<{ name: string; amount?: number; note?: string }> }
  /** What has just been noted in a notebook, or what was found there. `gone`: ids that are no longer there and can come back. */
  | { kind: 'log'; title: string; book: Omit<LogBook, 'entries'>; entries: LogEntry[]; gone?: string[] }
  | { kind: 'weather'; place: string; days: Array<{ date: string; min: number; max: number; rain: number; sky: 'sol' | 'nubes' | 'lluvia' | 'tormenta' | 'nieve' | 'niebla' }> }
  | { kind: 'recap'; recap: Pick<Recap, 'id' | 'title' | 'when'> }
  /** Names and what there is to know of each one: the exercises of a day, how much he weighed. `place`: where that is in Recordatorios. */
  | { kind: 'lines'; title: string; lines: Array<{ name: string; note?: string; value?: string }>; place?: string }
  /** What she has found in his Drive. `note`: which folder it is in and since when. */
  | { kind: 'files'; title: string; items: Array<{ id: string; name: string; note: string; url: string }> }
  /** A password for his manager: he writes it here and it never goes with the card. `saved`: it is on its way. */
  | { kind: 'secret'; id: string; what: 'contraseña' | 'PIN' | 'código'; service?: string; user?: string; url?: string; verifiedAt?: string; saved?: true }
  /** Only his phone knows where he is: the card asks it and answers with `here`. `at`: when he said it. `saved`: it is done. */
  | { kind: 'here'; as: 'coche' | 'sitio'; at: string; name?: string; type?: SpotType; saved?: true }
  | { kind: 'car'; car: Car }
  /** Something Eneko finishes with one tap: WhatsApp with the text written, a Gmail draft, a calendar file. */
  | { kind: 'link'; label: string; href: string; hint?: string }
  /** How a connection is, and the button that makes it or changes it. */
  | { kind: 'connect'; what: import('./conexiones.ts').ConnectionId }
  /** Her voice in the device he is talking from. It is kept there, so the page does it as it arrives. */
  | { kind: 'voice'; on: boolean; rate?: number };

/** Something Helen will not do until Eneko says yes. */
export interface Proposal {
  id: string;
  question: string;
  detail?: string;
  confirm: string;
  cancel: string;
}

export interface Turn {
  id: string;
  at: string;
  channel: Channel;
  role: 'user' | 'helen';
  text: string;
  cards?: Card[];
  /** Names of what he attached. The content is not kept. */
  files?: string[];
  /** To answer it she read something that other people had written. */
  theirs?: true;
  /** The specialist that has answered, if it was one of them. */
  who?: import('./equipo.ts').PersonaId;
}

// ---------------------------------------------------------------- HTTP

/** A photo (JPEG, already shrunk by the browser) or a PDF. `data` in base64. */
export interface Attachment {
  name: string;
  mime: string;
  data: string;
}

/** POST /api/chat. The answer is an event stream of ChatEvent, one JSON per "data:" line. */
export interface ChatRequest {
  /** His own for this message. If it comes twice, the second time it only gets the answer it had. */
  id?: string;
  /** When he said it, if it has waited for the connection: what he calls "mañana" counts from there. */
  at?: string;
  text?: string;
  /** Base64 without the data: prefix. Transcribed before answering. */
  audio?: { data: string; mime: string };
  /** 3 MB altogether. */
  files?: Attachment[];
  /** Answer to a Proposal. */
  confirm?: { id: string; ok: boolean };
  timeZone: string;
  /** Only in demo mode: the browser carries the whole state. */
  demo?: unknown;
}

export type ChatEvent =
  | { type: 'heard'; text: string }
  /** What she is doing, to show while there are no words yet: "Mirando tus tareas". */
  | { type: 'status'; label: string; who?: import('./equipo.ts').PersonaId }
  | { type: 'text'; delta: string }
  | { type: 'card'; card: Card }
  | { type: 'ask'; ask: Proposal }
  | { type: 'done'; turn: Turn }
  /** Demo mode only: the state after this turn. */
  | { type: 'demo'; state: unknown }
  | { type: 'error'; code: 'signed_out' | 'locked' | 'no_model' | 'busy' | 'quota' | 'recordatorios' | 'internal'; message: string; retry: boolean };

/** POST /api/session {email, password, code?} signs in; DELETE signs out; GET answers this. */
export interface SessionInfo {
  signedIn: boolean;
  email?: string;
  /** First name to greet him with. */
  name: string;
  demo: boolean;
  /** He is signed in and still sees nothing. */
  locked?: LockedWhy;
  /** Minutes without using her after which she asks for his face again. Nothing of his is left in the browser then. */
  lock?: number;
  /** Which connections are configured on the server. Never values. */
  features: {
    model: string | null;
    recordatorios: boolean;
    channels: boolean;
    telegram: boolean;
    alexa: boolean;
    google: 'off' | 'ready' | 'connected';
    /** Meross connected, from his account in Helen or the installer's environment. */
    meross: boolean;
    /** The same with his Home Assistant. */
    homeAssistant: boolean;
    /** She can phone someone. */
    calls: boolean;
    /** Real-time conversation with her natural voice. */
    live: boolean;
  };
}

/** cara: his face, his fingerprint or the code of the phone. todo: he closed everything. llave: his data are locked and this server has lost the key. */
export type LockedWhy = 'cara' | 'todo' | 'llave';

/** Somewhere she is open: a browser he signed in with. */
export interface Place {
  id: string;
  /** "iPhone con Safari". */
  name: string;
  at: string;
  /** Last day it was used. */
  seen: string;
  /** This one. */
  here?: true;
}

/** GET /api/access: who can come in, and how. */
export interface AccessInfo {
  places: Place[];
  /** What she can be opened with. Without any, she does not ask. */
  faces: Array<{ id: string; name: string; at: string }>;
  /** Minutes. */
  after: number;
  /** Since when his data are locked in the database. */
  sealed?: string;
  /** When he closed everything. */
  shut?: string;
}

/** What the browser needs to ask for his face. */
export interface FaceChallenge {
  challenge: string;
  /** The host. */
  rp: string;
  user: { id: string; name: string };
  /** The ones there are already. */
  ids: string[];
}

/** POST /api/access. All in base64url. */
export type AccessRequest =
  /** Answers {challenge}. */
  | { do: 'reto'; para: 'poner' | 'abrir' }
  | { do: 'poner'; id: string; key: string; client: string; auth: string }
  | { do: 'abrir'; id: string; client: string; auth: string; signature: string }
  | { do: 'minutos'; after: number }
  | { do: 'quitar'; id: string }
  | { do: 'cerrar'; id: string }
  | { do: 'cerrar_las_demas' | 'cerrar_todo' | 'reabrir' }
  /** Both answer {code}, seen once. */
  | { do: 'cifrar' | 'otro_codigo' }
  | { do: 'descifrar' }
  | { do: 'recuperar'; code: string };

/** GET /api/state: everything the panels need, in one request. In demo mode, POST {demo} answers the view of that state. */
/** Something she says when it happens. */
export interface When {
  id: string;
  /** sitio: he gets to a place. tema: he talks about it. ia: one of his AIs ends. mensaje: somebody writes to him. */
  on: 'sitio' | 'tema' | 'ia' | 'mensaje';
  about: string;
  what: string;
  /** Not only the next time. */
  always?: true;
}
/** Something she knows about him. */
export interface Fact {
  id: string;
  text: string;
  at: string;
  /** Who said it, when it was not him: a real person's advice outranks hers. */
  by?: string;
  /** How it was before, oldest first: the past is kept, not overwritten (point 25). */
  history?: Array<{ text: string; at: string; by?: string }>;
}

/** What the forms save. With `id`, something that was already there. */
export interface ByHand {
  /** What is not there does not change. */
  task: { id?: string; title?: string; list?: string; due?: string | null; allDay?: boolean; repeats?: Repeats | null; priority?: TaskItem['priority']; notes?: string };
  event: { id?: string; title: string; start: string; end?: string; allDay?: boolean; location?: string };
  watch: { id?: string; what: string; url: string; every: Watch['every']; below?: number };
  fact: { id?: string; text: string; by?: string };
  when: Omit<When, 'id'> & { id?: string };
  spot: Omit<Spot, 'id' | 'last'> & { id?: string };
}

/** Something she has changed of his. */
/** Something she has learnt about the way he talks. */
export interface Lesson {
  id: string;
  /** Said to him: "Cuando dices «lo de siempre», quieres leche y pan". */
  text: string;
  /** What he had said when she did not understand him. */
  from: string;
  at: string;
  /** frase: how to understand him. procedimiento: how something that went well is done (point 24). correccion: learnt from a correction (48). */
  kind?: 'frase' | 'procedimiento' | 'correccion';
  /** The steps, for a procedure: tools in order. */
  steps?: string[];
}

export interface CorrectionView {
  id: string;
  at: string;
  said: string;
  was: string[];
  wanted: string;
  undone?: true;
}
/** «Lo que Helen sabe de ti» whole (point 17): facts, lessons, procedures, corrections, contacts, accounts and notebooks. */
export interface KnownView {
  facts: Fact[];
  lessons: Lesson[];
  corrections: CorrectionView[];
  contacts: Contact[];
  accounts: Array<{ email: string; name?: string; main?: boolean }>;
  notebooks: Array<{ id: string; name: string; fields: string[]; entries: number; goal?: string }>;
}
export interface HistoryLine {
  id: string;
  at: string;
  /** voz: he said it. boton: he touched it. sola: a routine or a rule of his. agente: an outside agent, by itself. */
  by: 'voz' | 'boton' | 'sola' | 'agente';
  /** "Apuntado: leche y huevos." */
  what: string;
  /** His words. */
  said?: string;
  /** Which of her specialists did it, when it is known. */
  who?: Specialist[];
  /** It can be taken back. */
  can?: true;
  undone?: true;
}

/** The specialists who work for Helen. */
/** The small things she says without being asked; each one can be turned off. */
export type DetailId = 'umbrella' | 'laundry' | 'coat' | 'run' | 'leave' | 'bag' | 'holiday' | 'bedtime' | 'chores' | 'dinner' | 'trash' | 'loans' | 'sizes' | 'pcoff';
export interface DetailsView {
  off: DetailId[];
  trashAt: string;
  sleepHours: number;
  holidays: Array<{ id: string; day: string; what: string }>;
  /** What he has told her of his home, a line each. */
  house: Array<{ id: string; text: string }>;
}
export type Specialist = 'correo' | 'gente' | 'casa' | 'cuerpo' | 'dinero' | 'estudio' | 'calle' | 'ordenadores';
export interface Teammate {
  id: Specialist;
  name: string;
  does: string;
  /** He has turned it off. */
  off?: true;
  /** It has broken too many times: it rests until then. */
  until?: string;
  /** The last time it broke. */
  fail?: { at: string; why: string };
}

/** A part of a subject: what it weighs, over 100, the least it asks for and what he got. */
export interface GradePart {
  name: string;
  weight: number;
  min?: number;
  score?: number;
}
export interface Subject {
  id: string;
  name: string;
  parts: GradePart[];
  /** What he takes to its exams. */
  bring?: string[];
}
export interface ExamDate {
  day: string;
  time?: string;
  room?: string;
}
/** An exam, a hand-in or a review that a mail told of. */
export interface MailExam extends ExamDate {
  id: string;
  subject: string;
  type: 'examen' | 'entrega' | 'revision';
  /** "parcial", "práctica 2". */
  what?: string;
  bring: string[];
  /** What she made of it, in his calendar or in his tasks. */
  ref?: string;
  /** Where it was before the last change of date. */
  before?: ExamDate;
  /** She is not sure: it waits for his yes. */
  ask?: ExamDate;
  no?: true;
}
export interface Uni {
  max: number;
  pass: number;
  subjects: Subject[];
  exams: MailExam[];
  /** Whoever writes from here is his university. */
  domains: string[];
  suggested?: string;
  /** Minutes to get to class. */
  travel?: number;
  classAsk: boolean;
}
export interface Trip {
  id: string;
  /** Where to. */
  name: string;
  /** One she opened because he said so while far from home: it lasts until he is back. */
  away?: true;
  from: string;
  to: string;
  /** Time zone there. */
  zone?: string;
  /** When he has to leave home, "07:30". */
  leave?: string;
  packing: Array<{ id: string; name: string; done?: true }>;
  bookings: Array<{ id: string; name: string; url: string }>;
  /** The forecast the last time she looked, only the days of the trip that it reaches. */
  sky: Array<{ date: string; min: number; max: number; rain: number }>;
}

/** Something he has told her about somebody: a present they would like, what is going on with them or what he promised them. */
export interface Life {
  id: string;
  who: string;
  kind: 'regalo' | 'suyo' | 'promesa';
  text: string;
  /** Day it happens, or by which he promised it. */
  date?: string;
  at: string;
  done?: true;
  /** She has already reminded him. */
  told?: true;
}

/** archive: out of the inbox and read. read: only marked as read. trash: to the bin of Gmail, never deleted for good. */
export type CleanupDo = 'trash' | 'archive' | 'read';
export interface CleanupMail {
  from: string;
  subject: string;
}
export interface CleanupView {
  accounts: Array<{ email: string; name: string; tidies: boolean }>;
  /** When the piles were counted. */
  at?: string;
  scanning?: { done: number; total: number };
  /** Google has asked to go slower: it goes on in a minute. */
  slow?: true;
  error?: string;
  unread: number;
  /** Unread from the last month that is not offers or networks: what may matter. */
  recent: number;
  piles: Array<{
    id: string;
    account: string;
    key: string;
    title: string;
    count: number;
    /** What she proposes. */
    do: CleanupDo;
    examples: CleanupMail[];
    senders: Array<{ address: string; name: string; count: number }>;
    /** In the spam: what comes from somebody he knows. */
    good?: CleanupMail[];
    leave?: { url: string; oneClick?: true; left?: true };
  }>;
  /** What has been done in the last month, to see how it goes and take it back. The newest first. */
  lots: Array<{
    id: string;
    account: string;
    at: string;
    state: 'doing' | 'done' | 'undoing' | 'undone' | 'failed';
    done: number;
    total: number;
    did: Record<CleanupDo, number>;
    parts: Array<{ key: string; title: string; ruled?: true }>;
    error?: string;
  }>;
  rules: Array<{ id: string; title: string; do: CleanupDo; account: string }>;
}

/** `verified`: an assistant of his has tried it in its official site, and only its password is missing. */
export type SignupKind = 'new' | 'password' | 'deleted' | 'verified';
export interface SignupsView {
  /** `fresh`: it has just arrived. */
  items: Array<{ key: string; site: string; user: string; kind: SignupKind; fresh?: true; url?: string; verifiedAt?: string }>;
  /** His manager has not said what it has, so nothing is claimed to be missing. */
  unsure?: true;
  sweeping?: true;
  swept?: string;
}

export interface FeatureState {
  id: 'compra' | 'tareas' | 'memoria' | 'rutinas' | 'sugerencias' | 'avisos' | 'copias' | 'noche' | 'equipo' | 'modos' | 'aprendizaje' | 'nutricion' | 'profesora' | 'iniciativa' | 'informacion' | 'despensa' | 'casa_conectada' | 'altavoz' | 'llamadas_contacto' | 'suscripciones' | 'triaje' | 'comparador' | 'estilo' | 'vigilancia_precios' | 'importar_memoria' | 'panel' | 'viajes_buscar' | 'ahorro' | 'factura_internet' | 'seguro_coche' | 'habitos' | 'crucigramas' | 'quiz_personalidad' | 'podcast_tema' | 'habitacion_3d' | 'clonar_web' | 'novedades_locales' | 'tour_capacidades' | 'supervisor_ia' | 'apple_espejo';
  name: string;
  does: string;
  off?: boolean;
}
export interface QuietConfig {
  from: string;
  to: string;
  /** Notices a day at most; 0 or absent, no limit. */
  max?: number;
}
export interface StatusLine {
  id: string;
  label: string;
  how: 'bien' | 'mal' | 'apagado' | 'sin_datos';
  detail: string;
  since?: string;
}
export interface BackupMeta {
  id: string;
  at: string;
  bytes: number;
  why: 'auto' | 'manual';
  /** Made while his tasks could not be seen: only what is hers. */
  partial?: true;
}

/** El relevo entre ordenadores por su carpeta privada de Drive. Apagado hasta configurarla. */
export interface RelevoState {
  configured: boolean;
  source?: 'entorno' | 'ajustes';
  folderId?: string;
  drive: boolean;
}
export interface RelevoPackage {
  id: string;
  name: string;
  at: string;
  bytes: number;
}

export interface HelenState {
  /** Grades and what goes with them. */
  uni?: Uni;
  /** `spent`: cents, what he noted as of the trip on those days. `hour`: how the clock is there, if it differs. */
  trips?: Array<Trip & { spent: number; hour: string }>;
  /** What he has told her about others, and the notices about money and people he has turned off. */
  lives?: Life[];
  nudgesOff?: string[];
  turns: Turn[];
  overdue: TaskItem[];
  today: TaskItem[];
  upcoming: TaskItem[];
  /** Pending without a date, the most relevant first. */
  undated: TaskItem[];
  shopping: TaskItem[];
  doneToday: number;
  events: CalendarItem[];
  meals: Meal[];
  diets: Diet[];
  /** Nutritionist and coach: allergens, proposals, saved recipes, progress photos, water, guided workout (phase 4). */
  cuerpo?: CuerpoView;
  /** la profesora: gaps, game, missions, level, lessons, habits, correlations (phase 5). */
  profesor?: import('./profesor.ts').ProfesorView;
  /** Initiative and recurring agent tasks (phase 6 + 102). */
  iniciativa?: import('./iniciativa.ts').IniciativaView;
  /** Home, shopping and pantry, news and own documents (phases 7 rest + 8). */
  hogar?: import('./hogar.ts').HogarView;
  /** Speaker, music, alarms and intercom (phase 9). */
  altavoz?: import('./altavoz.ts').AltavozView;
  /** Permission levels, today's cost and cap, gentle pause and pending (rest of phase 1). */
  permisos?: import('./permisos.ts').PermisosView;
  /** Ideas A: subscriptions, triage, comparator, style, price drops, memory import, panel and newspaper (lote 7). */
  ideas?: import('./ideas.ts').IdeasView;
  /** Ideas B: travel, itinerary, savings, internet bill, car insurance and habits (lote 8). */
  ideasB?: import('./ideasB.ts').IdeasBView;
  /** Ideas C: crossword, quiz, podcast, room, web, local news and tour (lote 9). */
  ideasC?: import('./ideasC.ts').IdeasCView;
  /** Security supervisor: fixed rules first, AI only for the doubtful, audit per layer (lote 10). */
  supervisor?: import('./supervisor.ts').SupervisorView;
  /** Apple mirror: Helen is the source of truth, Apple only rings (recordatorios híbrido). */
  appleMirror?: import('./appleMirror.ts').AppleMirrorView;
  money: Money;
  logs: LogBook[];
  emergency: EmergencyPlan | null;
  /** Open ones and those finished in the last days, newest first. */
  errands: Errand[];
  contacts: Contact[];
  watches: Watch[];
  automations: Automation[];
  timers: Timer[];
  policy: AgentPolicy;
  /** His computers, the ones that are on first. */
  devices: PcState[];
  /** The ones she knows about and cannot look into, with the reason. */
  blind?: Array<{ id: string; name: string; why: string }>;
  /** How hard they may work now and why. */
  perf?: { manual: import('./bunker.ts').PerfSwitch; mode: import('./bunker.ts').PerfMode; why: string };
  /** How his AI conversations were the last time something changed, ready to paste wherever he goes on. */
  bunker?: { at: string; sessions: number; brief: string };
  /** What he has left for later, and until when it does not count as waiting. */
  later?: Record<string, string>;
  /** What he, or Muse, has just left to take from another device. */
  clips?: import('./bunker.ts').ClipItem[];
  /** Whether Muse comes with her key, and when she last did. */
  muse?: { on: boolean; seen?: string };
  /** The notices that depend on where he is, shared with Muse. */
  reglas?: import('./reglas.ts').ReglasView;
  /** What outside agents have asked of him, the newest first. */
  approvals?: Approval[];
  /** Everything they have asked of Helen and how it is, what has changed last first. */
  orders?: Order[];
  /** What has been said to his AI conversations from outside their computer, the newest first. */
  interventions?: Intervention[];
  /** The last commands in the terminals of his computers, the newest first. */
  terminal?: TerminalRun[];
  mode: { mode: import('./equipo.ts').LifeModeKind; until?: string };
  /** The personas, quarterly goals, life mode, meeting, debates and proposals (phase 3). */
  equipo?: import('./equipo.ts').EquipoView;
  /** There is a new one and he has not looked at it. */
  recap?: Pick<Recap, 'id' | 'title'>;
  /** His mail accounts, when Google is connected. */
  mail?: MailAccount[];
  /** What his mail asks him to decide, what is already decided and what she decides alone. Only when Google is connected. */
  inbox?: { matters: Matter[]; rules: MailRule[]; at?: string };
  threads?: LooseEnds;
  /** His whole mailbox in piles. Only when Google is connected. */
  cleanup?: CleanupView;
  /** Accounts his mail says he has opened, changed or closed, still to be dealt with in his password manager. */
  signups?: SignupsView;
  /** What she has changed of his, the newest first. */
  history: HistoryLine[];
  /** Who works for her and how each one is. */
  team?: Teammate[];
  details?: DetailsView;
  /** What she will say when something happens. */
  whens: When[];
  /** His lists in Recordatorios, to choose one. */
  lists: Array<{ id: string; name: string }>;
  /** How many people there are from his phone. */
  people?: { count: number; at?: string };
  /** Her folder in his Drive and what she keeps there. Only when Google is connected. */
  drive?: { folder?: string; books: BookState[] };
  /** His password manager, once it is connected. `waiting`: what it has not come for yet. */
  vault?: { key: VaultKey; since: string; waiting: number };
  /** Where he goes, where he left the car and the last day his iPhone has told about. */
  places?: { spots: Spot[]; often?: Often[]; car?: Car; health?: HealthDay };
  /** What she looks at to see whether his day has a bit of everything. When she says it is one more routine. */
  balance?: Balance;
  /** Mistakes of hers that are not mended yet. */
  failures?: number;
  /** Suggestions still pending. */
  suggestions?: number;
  /** Her own functions and whether he has turned any off. */
  features?: FeatureState[];
  quiet?: QuietConfig;
  quietSent?: number;
  /** Which face she has, if he has chosen one. */
  look?: import('./cara.ts').Look;
  status?: StatusLine[];
  backups?: BackupMeta[];
  relevo?: RelevoState;
  /** What she has just asked and he has not answered, to show it again after a reload. */
  ask?: Proposal;
  /** Recordatorios does not answer: of when his tasks are, in words. */
  away?: string;
}

/**
 * POST /api/actions: what the buttons on the cards do. Answers {ok, items?, queued?} or {ok:false, message}.
 * In demo mode the body also carries `demo` and the answer brings the new one.
 */
export type ActionRequest =
  | { action: 'saveSubject'; subject: Omit<Subject, 'id'> & { id?: string } }
  | { action: 'deleteSubject' | 'deleteTrip'; id: string }
  | { action: 'uniPrefs'; prefs: { max?: number; pass?: number; domains?: string[]; travel?: number; classAsk?: boolean } }
  | { action: 'saveTrip'; trip: { place: string; from: string; to: string; leave?: string } }
  | { action: 'exam'; id: string; do: 'apuntar' | 'deshacer' | 'no' }
  /** Ticks, adds (`text`) or removes something of the suitcase. */
  | { action: 'packing'; id: string; item?: string; text?: string; done?: boolean; remove?: boolean }
  | { action: 'life'; id: string; do: 'hecho' | 'borrar' }
  /** Her own mistakes: they are only brought when he looks at them. */
  | { action: 'failures' }
  | { action: 'suggestions' }
  | { action: 'suggestion'; do: 'apuntar' | 'estado' | 'borrar'; id?: string; text?: string; status?: import('./suggestions.ts').SuggestionStatus }
  | { action: 'feature'; id: 'compra' | 'tareas' | 'memoria' | 'rutinas' | 'sugerencias' | 'avisos' | 'copias' | 'noche' | 'equipo' | 'modos' | 'aprendizaje' | 'nutricion' | 'profesora' | 'iniciativa' | 'informacion' | 'despensa' | 'casa_conectada' | 'altavoz' | 'llamadas_contacto' | 'suscripciones' | 'triaje' | 'comparador' | 'estilo' | 'vigilancia_precios' | 'importar_memoria' | 'panel' | 'viajes_buscar' | 'ahorro' | 'factura_internet' | 'seguro_coche' | 'habitos' | 'crucigramas' | 'quiz_personalidad' | 'podcast_tema' | 'habitacion_3d' | 'clonar_web' | 'novedades_locales' | 'tour_capacidades' | 'supervisor_ia' | 'apple_espejo'; on: boolean }
  | { action: 'setLook'; look: import('./cara.ts').Look }
  | { action: 'setQuiet'; quiet: QuietConfig }
  | { action: 'backup'; do: 'hacer' | 'restaurar'; id?: string }
  | { action: 'relevo'; do: 'configurar' | 'exportar' | 'listar' | 'importar'; folderId?: string; id?: string; confirm?: boolean }
  | { action: 'failure'; do: 'apuntar' | 'estado' | 'borrar' | 'pasar' | 'proyecto'; id?: string; turn?: string; note?: string; status?: import('./failures.ts').FailureStatus; project?: string; /** With `proyecto`: one of his AIs may mend one of them each night. */ nights?: boolean }
  | { action: 'nudge'; id: import('./nudges.ts').Nudge; on: boolean }
  | { action: 'normal'; key: string }
  | { action: 'complete' | 'reopen' | 'delete' | 'restore'; id: string }
  | { action: 'move'; id: string; due: string | null }
  | { action: 'saveTask'; task: ByHand['task'] }
  | { action: 'saveEvent'; event: ByHand['event'] }
  | { action: 'saveWatch'; watch: ByHand['watch'] }
  | { action: 'saveFact'; fact: ByHand['fact'] }
  | { action: 'saveWhen'; when: ByHand['when'] }
  | { action: 'deleteEvent' | 'deleteFact' | 'deleteWhen'; id: string }
  /** All that she knows about him, and how she has learnt to understand him: it is only brought when he looks at it. */
  | { action: 'facts' }
  | { action: 'forgetLesson'; id: string }
  | { action: 'persona'; id: string; off?: boolean; name?: string }
  | { action: 'quarterGoal'; do: 'apuntar' | 'hecho' | 'reabrir' | 'borrar'; id?: string; text?: string }
  | { action: 'lifeMode'; kind: import('./equipo.ts').LifeModeKind; until?: string }
  | { action: 'proposal'; id: string; status: 'aceptada' | 'descartada' }
  | { action: 'why'; turn: string }
  | { action: 'known' }
  | { action: 'undoCorrection'; id: string }
  /** A code for a computer to join with. It lasts ten minutes and works once. */
  | { action: 'pairDevice' }
  /** Closes her everywhere, at once: the web, Telegram, the Echo, Siri and his computers. Only his password opens her again. */
  | { action: 'shut' }
  /** Takes back something of the history. */
  | { action: 'undo'; id: string }
  | { action: 'emergency'; listId: string; active: boolean }
  | { action: 'cancelAgent'; id: string }
  /** A conversation of his with an AI: to go on, to answer it, to give permission or to put it away. */
  /** `turn`: what he was looking at (`turnOf`). Without it, or with another one, nothing is answered. */
  | { action: 'session'; id: string; do: SessionDo; text?: string; turn?: string; /** With `mover`: where it goes on, and with which one. */ to?: { device?: string; agent?: AgentName } }
  /** A round with Apple's Reminders of his iPhone: what there is in them, or how what was asked for has gone. */
  | { action: 'apple'; seen?: import('./appleMirror.ts').AppleSeen[]; results?: Array<{ opId: string; appleId?: string; error?: string }> }
  /** How hard his computers may work: `auto` leaves it to where he is and the hour. */
  | { action: 'perf'; mode: import('./bunker.ts').PerfSwitch }
  /** One of the things that wait for him: not now. Without `until`, it waits again. */
  | { action: 'later'; id: string; until?: string }
  /** The clipboard that all his devices share: what to leave in it, or which one to take out. */
  | { action: 'clip'; text: string }
  | { action: 'dropClip'; id: string }
  /** The washing machine: in, and how long it takes, or already hung. */
  | { action: 'laundry'; do: 'puesta' | 'tendida'; minutes?: number }
  /** The notices that depend on where he is: whether they are on, who gives them and their numbers. */
  | { action: 'rule'; id: import('./reglas.ts').RuleId; on?: boolean; by?: import('./reglas.ts').Who; params?: Record<string, number> }
  /** What Muse does in another way, once it is done here too, or when it is not for here. */
  | { action: 'ruleChange'; id: string; status: 'aplicado' | 'no_aplica' }
  | { action: 'placeHours'; do: 'quitar' | 'mirar'; id: string }
  /** His answer to what an outside agent has asked for. The tap is the permission. */
  | { action: 'approval'; id: string; ok: boolean }
  | { action: 'cancelErrand'; id: string }
  /** Something of his mail: what he has decided, or «reabrir» to think again. */
  | { action: 'matter'; id: string; do: MatterDo | 'reabrir' }
  /** From now on, always that with what that sender sends of that kind. */
  | { action: 'mailRule'; rule: Omit<MailRule, 'id'> }
  | { action: 'forgetMailRule'; id: string }
  | { action: 'lookAtMail' }
  /** `tachar` and `no` answer a proposal; `siempre` and `preguntar` make and remove a rule; the rest answer a question. */
  | { action: 'thread'; id: string; do: 'tachar' | 'no' | 'siempre' | 'preguntar' | 'dos' | 'gasto' | 'avisar' | 'poner' | 'nada' }
  /**
   * His whole mailbox. scan: count the piles. more: go on with what is half done. all: what she proposes for each pile.
   * pile: one, `how` or as proposed, `without` some senders. leave: answers {leave}. The tap is his permission.
   */
  | { action: 'cleanup'; do: 'scan' | 'more' | 'all' | 'pile' | 'rescue' | 'undo' | 'always' | 'forget' | 'leave'; id?: string; key?: string; how?: CleanupDo | 'keep'; without?: string[] }
  /** Accounts not saved. review: go through all his mail. more: go on with it. have: it is in his manager. ignore: never ask about that site again. */
  | { action: 'signup'; do: 'review' | 'more' | 'have' | 'ignore'; keys?: string[] }
  /** The tap on the button is the permission. */
  | { action: 'send'; draft: Draft }
  | { action: 'unwatch'; id: string }
  | { action: 'forgetDevice'; id: string }
  | { action: 'setDevice'; id: string; name?: string; always?: boolean }
  /** One of the things that device lets her do. The button is the permission; the interface asks twice for sleep and shutdown. */
  | { action: 'device'; id: string; do: PcAction; arg?: string }
  /** A command that he has written himself, for the computer that he has chosen. */
  | { action: 'terminal'; id: string; command: string }
  | { action: 'stopRun'; id: string }
  | { action: 'saveAutomation'; automation: Pick<Automation, 'kind' | 'name' | 'what' | 'on' | 'at' | 'wake' | 'days' | 'monthDay'> & { id?: string } }
  | { action: 'deleteAutomation' | 'runAutomation'; id: string }
  | { action: 'startTimer'; minutes: number; label: string }
  | { action: 'stopTimer'; id: string }
  | { action: 'setPolicy'; policy: AgentPolicy }
  | { action: 'saveContact'; contact: Omit<Contact, 'id'> & { id?: string } }
  | { action: 'forgetContact'; id: string }
  /** With an id, it changes that line. */
  | { action: 'saveMovements'; movements: Array<Omit<Movement, 'id'> & { id?: string }> }
  | { action: 'deleteMovements'; ids: string[] }
  | { action: 'setMoney'; settings: MoneySettings }
  | { action: 'saveFixed'; fixed: Omit<Fixed, 'id' | 'times'> & { id?: string; times?: number } }
  | { action: 'deleteFixed'; id: string }
  /** `total` 0 takes it away. */
  | { action: 'setGoal'; goal: Omit<Goal, 'id'> }
  | { action: 'renamePerson'; from: string; to: string }
  /** Whether that spreadsheet is kept up to date in his Drive. */
  | { action: 'keepBook'; folder: string; name: string; on: boolean }
  /** With an id, it changes that one. */
  | { action: 'saveMeal'; meal: Omit<Meal, 'id'> & { id?: string } }
  | { action: 'saveDiet'; diet: Omit<Diet, 'id'> & { id?: string } }
  | { action: 'deleteMeal' | 'deleteDiet' | 'deleteRecipe'; id: string }
  /** Who a message goes to, or from where: answers {draft}, ready to be sent. */
  | { action: 'address'; draft: Draft; to?: string; name?: string; from?: string }
  /** Answers {people}: who it can be. */
  | { action: 'people'; q: string; via: Draft['via'] }
  /** The address book of his phone. Answers {count}. */
  | { action: 'importPeople'; people: Person[] }
  | { action: 'mailAccount'; email: string; name?: string; main?: boolean }
  /** Answers {recap}, and from then on she does not say that it is there. "semanal", "mensual" and "anual" are the last ones. */
  | { action: 'recap'; id: string }
  /** With the id of another, it changes that one. */
  | { action: 'saveEntry'; book: string; entry: Omit<LogEntry, 'id'> & { id?: string } }
  | { action: 'deleteEntry'; book: string; id: string }
  /** Its name, columns and goal. What was noted stays, except in the columns that are no longer there. */
  | { action: 'saveLogBook'; book: Omit<LogBook, 'id' | 'entries'> & { id?: string } }
  | { action: 'deleteLogBook'; id: string }
  /** One of her specialists. probar: the one that rests does not wait for its hour. */
  | { action: 'team'; id: Specialist; do: 'apagar' | 'encender' | 'probar' }
  /** Where he is right now, for the card that has asked. `accuracy`, in metres. */
  | { action: 'here'; as: 'coche' | 'sitio'; lat: number; lon: number; accuracy?: number; name?: string; type?: SpotType }
  | { action: 'saveSpot'; spot: ByHand['spot'] }
  | { action: 'deleteSpot'; id: string }
  | { action: 'forgetCar' }
  | { action: 'setBalance'; balance: Balance }
  /** «Hoy no»: not another word about how his day goes until tomorrow. */
  | { action: 'notToday' }
  /** What he answers to «¿vas de viaje?». */
  | { action: 'trip'; yes: boolean }
  /** A place that repeats: what it is or, without a type, that she leaves it alone. */
  | { action: 'often'; id: string; type?: SpotType }
  | { action: 'forgetChat' }
  /** A chore done today, or something lent that has come back. */
  | { action: 'settleHouse'; id: string }
  /** A thing of `house`, or a holiday he added. */
  | { action: 'forgetDetail'; id: string }
  /** Phase 4 buttons: water, a proposal answered, allergens, the guided workout, his preferences. */
  | { action: 'water'; day: string; ml: number }
  | { action: 'bodyProposal'; id: string; do: 'aceptar' | 'descartar' }
  | { action: 'allergen'; do: 'apuntar' | 'quitar'; name?: string; id?: string }
  | { action: 'guided'; session: GuidedSession }
  | { action: 'bodyPrefs'; prefs: BodyPrefs }
  | { action: 'mealState'; day: string; moment: Moment; state: MealState }
  | { action: 'activateDiet'; id: string }
  /** The switches and values of the small warnings. `holiday.day` is "MM-DD". */
  /** Phase 6 buttons: stop activity, decide a fact proposal, revoke a rule, recurring on/off, Helen queue answer. */
  | { action: 'stopActivity'; id: string }
  | { action: 'factProposal'; id: string; do: 'aceptada' | 'descartada' | 'sigue' }
  | { action: 'neverAsk'; topic: string }
  | { action: 'revokeNeverAsk'; id: string }
  | { action: 'recurring'; id: string; on: boolean }
  | { action: 'helenQueue'; id: string; result?: string; question?: string }
  /** Phase 8 buttons: the tablet taps, pantry state, news topics, guests, Home Assistant address. */
  | { action: 'pantryTap'; id: string; do: 'gastado' | 'repuesto' }
  | { action: 'pantryState'; id: string; state: 'cerrado' | 'abierto' | 'congelado' }
  | { action: 'pantryAdd'; name: string; qty?: number; unit?: string; expires?: string; barcode?: string }
  | { action: 'productSave'; barcode: string; name: string; brand?: string }
  | { action: 'newsTopic'; topic: string; weight: number }
  | { action: 'newsHeard' }
  | { action: 'guestAdd'; name: string }
  | { action: 'guestRevoke'; id: string }
  /** Phase 9 + rest of phase 1 buttons: speaker, alarms, devices, levels, cap, pause, pending. */
  | { action: 'alarmSnooze' | 'alarmStop' | 'alarmDrop'; id: string }
  | { action: 'stationAdd'; name: string; kind: 'radio' | 'podcast'; url: string }
  | { action: 'stationPlay'; name: string }
  | { action: 'deviceRegister'; id?: string; name: string; room: string; kind: 'pc' | 'tablet' | 'movil' | 'altavoz'; kiosk?: boolean }
  | { action: 'intercomHeard'; deviceId: string }
  | { action: 'rainWatch'; on: boolean }
  | { action: 'bookPosition'; id: string; positionSec: number }
  | { action: 'level'; id: string; level: 'sola' | 'consultando' | 'nunca' }
  | { action: 'spendCap'; capTokens: number; eurosPerMillion?: number }
  | { action: 'pauseAll' | 'resumeAll' }
  /** Ideas A buttons (lote 7). */
  | { action: 'ideasSubscription'; id: string; do: 'queda' | 'cancelar' | 'ya_cancelada' }
  | { action: 'ideasStyle'; colors?: string[]; styles?: string[]; brands?: string[]; avoid?: string[]; budgetEuros?: number; note?: string }
  | { action: 'ideasGarment'; name: string; kind: 'arriba' | 'abajo' | 'calzado' | 'abrigo' | 'accesorio' | 'vestido'; color?: string; style?: string; season?: 'verano' | 'invierno' | 'entretiempo' | 'todo'; photoUrl?: string }
  | { action: 'ideasOutfits'; occasion?: string; season?: 'verano' | 'invierno' | 'entretiempo' | 'todo' }
  | { action: 'ideasOutfitSave'; id: string }
  | { action: 'ideasWatch'; what: string; shop: string; paidEuros: number; boughtDay?: string; url?: string; claimDays?: number }
  | { action: 'ideasWatchDo'; id: string; do: 'revisar' | 'precio_ahora' | 'ya_reclamada' | 'cerrar'; currentEuros?: number }
  | { action: 'ideasImport'; source: string; text: string }
  | { action: 'ideasImportChoose'; id: string; marked: string[] }
  | { action: 'ideasImportUndo'; id: string }
  | { action: 'ideasRefresh' }
  /** Ideas B buttons (lote 8). */
  | { action: 'ideasBBook'; comparison: string; offer?: string; do: 'elegida' | 'ya_reservada' | 'descartar' }
  | { action: 'ideasBItinerary'; name: string; fromDay: string; toDay: string }
  | { action: 'ideasBItineraryItem'; itinerary?: string; day: string; time?: string; kind: 'vuelo' | 'hotel' | 'coche' | 'actividad' | 'traslado' | 'otro'; title: string; detail?: string; place?: string }
  | { action: 'ideasBSavings'; name: string; targetEuros: number; savedEuros?: number; byDay?: string }
  | { action: 'ideasBSavingsDo'; goal?: string; do: 'aportar' | 'pausar' | 'reanudar'; euros?: number }
  | { action: 'ideasBCut'; cut: string; do: 'aceptada' | 'descartada' }
  | { action: 'ideasBInternet'; provider?: string; monthlyEuros?: number; speedMbps?: number; includesMobile?: boolean; mobileGb?: number; permanenceUntil?: string; text?: string }
  | { action: 'ideasBInternetDo'; do: 'cambiar' | 'ya_cambiada'; offer?: string }
  | { action: 'ideasBCar'; insurer?: string; annualEuros?: number; renewalDay?: string; text?: string }
  | { action: 'ideasBCarDo'; do: 'cambiar' | 'ya_cambiado'; quote?: string }
  | { action: 'ideasBHabit'; habit: string; triggerTimes?: string[]; triggerContexts?: string[]; ifThen?: string; replacement?: string; leadMinutes?: number }
  | { action: 'ideasBHabitDo'; habit?: string; do: 'resistio' | 'recaida' | 'pica' | 'pausar' | 'reanudar' | 'cerrar'; context?: string }
  /** Ideas C buttons (lote 9). */
  | { action: 'ideasCCrossword'; guesses: Record<string, string>; theme?: string }
  | { action: 'ideasCCrosswordReveal'; theme?: string }
  | { action: 'ideasCQuiz'; answers: Record<string, 'explorador' | 'creador' | 'organizador' | 'conector'> }
  | { action: 'ideasCPodcast'; topic: string; title?: string; cadenceDays?: number }
  | { action: 'ideasCPodcastDo'; show?: string; do: 'episodio' | 'escuchado' | 'pausar' | 'reanudar' }
  | { action: 'ideasCRoom'; name: string; widthM: number; depthM: number }
  | { action: 'ideasCRoomPiece'; room?: string; kind: string; name?: string }
  | { action: 'ideasCRoomMove'; room?: string; piece: string; x?: number; y?: number; rot?: 0 | 90; remove?: boolean }
  | { action: 'ideasCWeb'; url: string; goal?: string }
  | { action: 'ideasCLocal'; area: string }
  | { action: 'ideasCLocalSource'; name: string; url: string }
  | { action: 'ideasCLocalDo'; do: 'buscar' }
  | { action: 'ideasCTour'; step: number }
  /** The supervisor's AI layer switch and his per-action limits. The fixed rules have no switch. */
  | { action: 'supervisor'; ai?: boolean; spendLimitEuros?: number; tokenBudget?: number }
  | { action: 'setDetails'; toggle?: { id: DetailId; on: boolean }; trashAt?: string; sleepHours?: number; holiday?: { day: string; what: string } };

/** POST /api/recordatorios {ir}: the address of his app, at that place and already signed in. Not `inside`: it can only go in a tab. */
export interface AppAddress {
  url: string;
  inside: boolean;
}

// ---------------------------------------------------------------- real-time voice

/** POST /api/live: what the browser needs to talk to the model directly, without ever seeing the key. */
export interface LiveTicketRequest {
  timeZone: string;
  demo?: unknown;
  /** To go on with a conversation that was cut: the last handle the model gave. */
  resume?: string;
  /** The ticket that this one replaces, so its unused minutes are given back. */
  replaces?: string;
}

export interface LiveTicket {
  /** Full WebSocket URL with the single-use token in it. */
  url: string;
  /** First message to send. */
  setup: unknown;
  expiresAt: string;
  id?: string;
  demo?: unknown;
}

/** POST /api/live/tool: runs one tool the model asked for, with the same rules as the chat. */
export interface LiveToolRequest {
  name: string;
  args: unknown;
  timeZone: string;
  demo?: unknown;
  /** The last thing he said, as transcribed. A spoken yes is only taken from here. */
  said?: string;
  /** He tapped one of the buttons of a question. */
  confirm?: { id: string; ok: boolean };
}

export interface LiveToolReply {
  result: unknown;
  cards?: Card[];
  ask?: Proposal;
  demo?: unknown;
}

/** POST /api/live/turns: keeps what was said in the shared conversation and, with `done`, closes the ticket. */
export interface LiveTurnsRequest {
  turns: Array<{ role: 'user' | 'helen'; text: string }>;
  timeZone: string;
  demo?: unknown;
  ticket?: string;
  done?: boolean;
}
