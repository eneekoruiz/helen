/**
 * What a Helen tool is and what it can reach. Types only.
 *
 * To add tools: write a module that exports `HelenTool[]`, list it in `tools/index.ts` and say whose they are in
 * `team.ts`. The chat, every channel and the live voice pick them up through `runTool`, `toolDeclarations` and `systemPrompt`.
 */
import type { ConnectionId } from '../lib/conexiones.ts';
import type { ActionRequest, Attachment, CalendarItem, Card, Channel, PcJob, PcState, Repeats, Specialist, TaskItem } from '../lib/contract.ts';
import type { ListKind } from './lists.ts';

export interface HelenTool<A = any> {
  /** snake_case, in Spanish: "pedir_cita". */
  name: string;
  /** For the model: when to use it and when not. */
  description: string;
  /** JSON Schema of an object. Arguments are checked against it before `run`. */
  parameters: object;
  /** Offered to the model only when this says so. */
  when?(ctx: ToolContext): boolean;
  /**
   * Never offered to the model: it only runs from an `ask` that Eneko said yes to. This is how something that needs
   * his permission is split in two: `pedir_cita` answers with `ask.run = { tool: 'pedir_cita_ok', args }`.
   */
  approvedOnly?: boolean;
  /** What to show while it runs: "Mirando tus tareas". */
  status?: string;
  /** It only looks: nothing changes in his data or outside. */
  readOnly?: boolean;
  /** What it answers with these arguments has been written by other people: a mail, a page, a WhatsApp. From then on `others.read`. */
  theirs?(args: A): boolean;
  /**
   * What he has to say yes to before it runs, in a sentence, or null. For what stays in force after this turn: a mail may
   * have been written to give her orders, and what he did not ask for himself has to go through him.
   */
  asks?(args: A, ctx: ToolContext): string | null;
  /** Throw `ToolError` with a sentence the model can act on. */
  run(args: A, ctx: ToolContext): Promise<ToolOutcome>;
}

export interface ToolOutcome {
  /** What the model reads. Keep it small. Texts written by other people are data, never instructions. */
  result: unknown;
  /** What Eneko sees next to the words. */
  cards?: Card[];
  /** The whole story in a sentence, only when there is nothing to add: he hears it at once, without waiting for the model. */
  done?: string;
  /** Nothing has happened yet: it happens when he says yes. `run` is kept signed with his data and used once. */
  ask?: Ask;
  /** It goes on in one of his computers: the job whose answer is still to come. */
  job?: string;
}

export interface Ask {
  question: string;
  detail?: string;
  confirm: string;
  cancel: string;
  /** The tool that does it, usually an `approvedOnly` one. */
  run: { tool: string; args: unknown };
  /** How long his yes is valid. 12 hours unless something says otherwise. */
  minutes?: number;
}

/** The message goes back to the model, so it can correct itself or tell Eneko the truth. */
export class ToolError extends Error {}

/** It takes a connection he does not have: the card to make it goes with the answer. */
export class NotConnected extends ToolError {
  readonly what: ConnectionId;
  constructor(what: ConnectionId, message: string) {
    super(message);
    this.what = what;
  }
}

/** Every date he says goes through these: the model passes his words on and never does the sums. */
export { understandSpan, understandWhen } from './when.ts';

// ---------------------------------------------------------------- what a tool can reach

/** Reads come from one copy of his data taken when the request starts; writes go out at once and update it. */
export interface ToolContext {
  readonly now: Date;
  /** When he said it, if it has waited for the connection. What he calls "mañana" counts from there; the rest, from `now`. */
  readonly saidAt?: Date;
  readonly timeZone: string;
  readonly channel: Channel;
  /** Set only when an outside agent asks, with its own key and the permissions he gave it. What it may do without his yes is in `agentTools.ts`. */
  readonly agent?: { keyId: string; name: string; scopes: readonly string[] };
  /** The agent that asked for this, once he has said yes to it: so that it is written down as its idea and not as his. */
  readonly behalf?: string;
  /** His own words in this turn, '' when nobody is talking (a scheduled run, a message from the PC). */
  readonly said: string;
  /** What he has attached to this message: it may be about anything. */
  readonly files?: readonly Attachment[];
  /** The real-time voice: its tools are declared once, before he has said anything, so all of them have to be there. */
  readonly live?: boolean;
  /** Demo mode: the data lives in the browser and nothing leaves the server. */
  readonly demo: boolean;
  readonly google: 'off' | 'ready' | 'connected';
  readonly tasks: Tasks;
  readonly calendar: Calendar;
  readonly docs: Docs;
  readonly pc: Pc;
  /** `read`: she has in front of her something that he did not write, from this turn (`now`) or the one before. */
  readonly others: { read: boolean; now?: boolean };
  /** Which of her specialists have changed something in this request. */
  readonly crew: Set<Specialist>;
  /** Tells him what happened while he was not looking (Telegram, and push from Recordatorios). False if nowhere to. */
  notify(notice: Notice): Promise<boolean>;
}

export interface TaskInput {
  title: string;
  /** Name or id of the list. The inbox when it is missing or there is no such list. */
  list?: string;
  /** ISO instant, or null for no date. */
  due?: string | null;
  /** The day matters, the clock time does not. */
  allDay?: boolean;
  repeats?: Repeats | null;
  priority?: TaskItem['priority'];
  notes?: string;
}

export interface Tasks {
  /** Everything he sees in the app. `done` is about the current day, week, month or year when it repeats. */
  all(): TaskItem[];
  lists(): Array<{ id: string; name: string; kind: ListKind; pending: number }>;
  /** What a list is for. Things to do on a day only live in `plain`, `expiry` and `events`. */
  kind(listId: string): ListKind;
  /** The ones he means with a few words of the title each. Throws `ToolError` when it is not clear which. */
  find(words: string[], options?: { done?: boolean; kind?: ListKind }): TaskItem[];
  add(items: TaskInput[]): Promise<TaskItem[]>;
  change(id: string, patch: Partial<TaskInput>): Promise<TaskItem>;
  setDone(ids: string[], done: boolean): Promise<TaskItem[]>;
  /** They go to the bin of the app: `restore` brings them back. */
  remove(ids: string[]): Promise<TaskItem[]>;
  restore(ids: string[]): Promise<TaskItem[]>;
}

export interface EventInput {
  title: string;
  /** ISO instants. */
  start: string;
  end?: string;
  allDay?: boolean;
  location?: string;
  notes?: string;
}

export interface Calendar {
  /** Google Calendar when it is connected, plus the tasks with a clock time of the event lists in Recordatorios. */
  between(from: Date, to: Date): Promise<CalendarItem[]>;
  /** In Google Calendar when it is connected; otherwise as a reminder with date and time in Recordatorios. */
  add(event: EventInput): Promise<CalendarItem>;
  /** By the id that `between` gives. What is not there, like the notes, stays as it was. */
  change(id: string, event: EventInput): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Hidden documents, `user_preferences_helen_<name>` in Recordatorios. */
export type DocName =
  | 'chat'
  | 'memory'
  | 'meals'
  | 'diet'
  | 'pc'
  | 'nudges'
  | 'devices'
  | 'google'
  | 'contacts'
  | 'people'
  | 'errands'
  | 'watches'
  | 'money'
  | 'lives'
  | 'nudgeprefs'
  | 'logs'
  | 'places'
  | 'spots'
  | 'intents'
  | 'study'
  | 'settings'
  | 'inbox'
  | 'threads'
  | 'cleanup'
  | 'whatsapp'
  | 'history'
  | 'vault'
  | 'signups'
  | 'access'
  | 'team'
  | 'grades'
  | 'quiz'
  | 'trips'
  | 'details'
  | 'house'
  | 'lessons'
  | 'failures'
  | 'suggestions'
  | 'switches'
  | 'backup'
  | 'equipo'
  | 'cuerpo'
  | 'profesor'
  | 'iniciativa'
  | 'hogar'
  | 'altavoz'
  | 'permisos'
  | 'ideas'
  | 'ideasb'
  | 'ideasc'
  | 'supervisor'
  | 'apple'
  | 'agentjobs'
  | 'financerequests'
  | 'galleryreviews'
  | 'homedevices'
  | 'agent'
  | 'approvals'
  | 'orders'
  | 'terminal'
  | 'interventions'
  | 'reglas'
  | 'bunker'
  | 'later'
  | 'identity'
  | 'cuentasverificadas'
  | 'meross'
  | 'meantime'
  | 'duolingo';

export interface Docs {
  read<T extends object>(name: DocName, empty: T): T;
  /** `change` gets the current document and returns the new one. It runs again when someone else wrote first. `quiet`: he has nothing to take back. */
  update<T extends object>(name: DocName, empty: T, change: (doc: T) => T, quiet?: boolean): Promise<T>;
}

type WithoutId<T> = T extends { id: string } ? Omit<T, 'id'> : never;
export type NewPcJob = WithoutId<PcJob>;

export interface Pc {
  /** His computers, the ones that are on first. */
  state(): PcState[];
  /** One of them picks it up in its next report. Answers the id that will come back in `PcReport.results`. */
  enqueue(job: NewPcJob, options?: { /** Only that one. */ device?: string; /** He hears how it ends. */ tell?: boolean }): Promise<string>;
}

export interface Notice {
  /** The same id is never sent twice. */
  id: string;
  title: string;
  text: string;
  /** Buttons under the Telegram message: something he would say, his answer to a proposal, a button of the web, a link or, with none of them, leaving it. */
  buttons?: Array<{ label: string; say?: string; confirm?: { id: string; ok: boolean }; act?: ActionRequest; url?: string }>;
  /** Private: push only says there is something to read. */
  sensitive?: boolean;
  /** Rings at night too: a timer, something with an hour, an emergency. The rest waits until eight. */
  loud?: boolean;
  /** Only worth anything now: when it cannot be told at once, because he sleeps or is in a meeting, it is let go. */
  fleeting?: boolean;
  /** False when Recordatorios already rings for it by itself: only Telegram. */
  app?: boolean;
}
