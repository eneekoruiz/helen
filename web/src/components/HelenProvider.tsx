'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import { toast } from 'sonner';

import type { MirrorOp } from '@/lib/appleMirror';
import type { Failure } from '@/lib/failures';
import type { Suggestion } from '@/lib/suggestions';
import type { BackupMeta, RelevoPackage, RelevoState } from '@/lib/contract';
import { reportError } from '@/lib/client/report';
import { api, ApiError, chat } from '@/lib/client/api';
import { Listener } from '@/lib/client/listener';
import { Outbox, type Fate } from '@/lib/client/outbox';
import { leaveApp } from '@/lib/client/phone';
import { alone, drop, empty, keep, kept, type Waiting } from '@/lib/client/shelf';
import { Speaker } from '@/lib/client/speaker';
import type { Entry } from '@/lib/client/vault';
import type { ActionRequest, Card, ChatRequest, Draft, Fact, Found, HelenState, KnownView, Lesson, LockedWhy, Proposal, Recap, SessionInfo, TaskItem, Turn } from '@/lib/contract';
import { LiveSession } from '@/lib/live/session';
import { DOTS, secretSaid } from '@/lib/secret';
import type { Viseme } from '@/lib/speech';

/** The answer being written right now. */
export interface Live {
  said: string;
  files?: string[];
  status: string;
  text: string;
  cards: Card[];
  /** The specialist that is on it. */
  who?: Turn['who'];
}

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface Outgoing {
  /** The one it had the first time, when it is sent again. */
  id?: string;
  text?: string;
  audio?: ChatRequest['audio'];
  files?: ChatRequest['files'];
  confirm?: ChatRequest['confirm'];
}

export interface Problem {
  message: string;
  /** What to send again, when trying again makes sense. */
  retry?: Outgoing;
}

/** What a button did. queued: it is on its way, a computer has to do it. */
export interface Done {
  ops?: MirrorOp[];
  leave?: { left: boolean; url: string };
  queued?: boolean;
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
  code?: string;
  /** The line of the history that takes it back. */
  undo?: string;
  guestCode?: string;
  pantry?: { name: string; qty: number; unit: string; alert?: string; listed?: boolean };
}
/** What goes away with one tap says so, with the way back at hand. The forms that say it themselves are not here. */
const GONE: Partial<Record<ActionRequest['action'], string>> = {
  delete: 'Borrado',
  forgetContact: 'Contacto borrado',
  deleteEvent: 'Cita borrada',
  deleteFact: 'Olvidado',
  forgetLesson: 'Olvidada',
  deleteWhen: 'Borrado',
  deleteAutomation: 'Rutina borrada',
  unwatch: 'Ya no la vigilo',
  forgetMailRule: 'Te vuelvo a preguntar',
  deleteLogBook: 'Cuaderno borrado',
};

interface Data {
  /** Null while it is being checked. */
  session: SessionInfo | null;
  state: HelenState | null;
  offline: string | null;
  refresh(): Promise<void>;
  /** He is about to say something: has his data and the server awake by the time he sends it. */
  wake(): void;
  signIn(email: string, password: string, code?: string): Promise<'ok' | 'code'>;
  signOut(): Promise<void>;
  /** She has just been opened, or the way to open her has changed: looks at it again. */
  look(): Promise<void>;
  /** Changes something from a button. The screen changes at once and goes back if the server says no: that is told at the top, or where `onError` puts it. */
  act(request: ActionRequest, preview?: (state: HelenState) => HelenState, onError?: (message: string) => void): Promise<Done | null>;
  complete(task: TaskItem): void;
  /** What he is writing in each password card. Only in the memory of this page: it is never stored, nor sent as it is. */
  secrets: RefObject<Map<string, Partial<Entry>>>;
}

interface Talk {
  live: Live | null;
  /** What he has said or ticked without connection. It leaves by itself when there is one. */
  waiting: Waiting[];
  unsend(id: string): void;
  /** What he has attached and not sent yet: it goes with the next thing he says, written or spoken. */
  files: NonNullable<Outgoing['files']>;
  setFiles(files: NonNullable<Outgoing['files']>): void;
  ask: Proposal | null;
  problem: Problem | null;
  phase: Phase;
  /** Something has just gone well: she smiles for a moment. */
  pleased: boolean;
  /** What the dictation understands while he talks. */
  hearing: string;
  /** A spoken conversation is open: she hears him all the time and can be interrupted. */
  open: boolean;
  /** natural: talk with the live voice of the model. Otherwise dictate, and answer with the voice of the device. */
  voice: { on: boolean; name: string | null; rate: number; natural: boolean };
  setVoice(change: Partial<Talk['voice']>): void;
  level: RefObject<number>;
  viseme: RefObject<Viseme>;
  /** Answers her turn, or null when it failed. Quiet: from a field in another page, without reading it aloud. */
  send(message: Outgoing, quiet?: boolean): Promise<Turn | null>;
  stop(): void;
  listen(): void;
  listenDone(): void;
  listenCancel(): void;
}

const DataContext = createContext<Data | null>(null);
const TalkContext = createContext<Talk | null>(null);

export function useData(): Data {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData needs HelenProvider');
  return value;
}

export function useTalk(): Talk {
  const value = useContext(TalkContext);
  if (!value) throw new Error('useTalk needs HelenProvider');
  return value;
}

const STATE_KEY = 'helen:state';
const SESSION_KEY = 'helen:session';
const VOICE_KEY = 'helen:voice';
const UNSEEN = 'Sin conexión: ves lo de la última vez. Lo que digas o marques sale solo en cuanto vuelva.';
/** Without connection these wait: doing them later, or twice, comes to the same. */
const CAN_WAIT: ReadonlySet<ActionRequest['action']> = new Set<ActionRequest['action']>(['complete', 'reopen', 'delete', 'restore', 'move', 'water', 'guided', 'mealState', 'saveMeal', 'bodyProposal', 'allergen', 'bodyPrefs']);
/** While something waits, or what he sees is old, it is tried again this often. */
const AGAIN_MS = 20_000;
/** While a command of his is running, what it says is on screen as soon as it is known. */
const RUNNING_MS = 4_000;
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function stored<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function store(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or a full disk: it only means the next visit starts from the server.
  }
}

/** What was on screen last time, unless it is from a version that knew less. */
function lastState(): HelenState | null {
  const last = stored<HelenState>(STATE_KEY);
  return last?.money?.fixed && last.diets && last.logs ? last : null;
}

/** Where the phone can (Android), what waits also leaves with the page closed. */
function leaveLater(): void {
  type Syncs = ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
  void navigator.serviceWorker?.ready.then((worker) => (worker as Syncs).sync?.register('outbox')).catch(() => undefined);
}

/** Applies a change to a task wherever it is shown. */
function withTask(state: HelenState, id: string, change: (task: TaskItem) => TaskItem): HelenState {
  const apply = (list: TaskItem[]) => list.map((task) => (task.id === id ? change(task) : task));
  return {
    ...state,
    overdue: apply(state.overdue),
    today: apply(state.today),
    upcoming: apply(state.upcoming),
    undated: apply(state.undated),
    shopping: apply(state.shopping),
    emergency: state.emergency && { ...state.emergency, essentials: apply(state.emergency.essentials) },
    turns: state.turns.map((turn) =>
      turn.cards ? { ...turn, cards: turn.cards.map((card) => (card.kind === 'tasks' ? { ...card, items: apply(card.items) } : card)) } : turn,
    ),
  };
}

export function HelenProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [state, setState] = useState<HelenState | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [ask, setAsk] = useState<Proposal | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [pleased, setPleased] = useState(false);
  const [hearing, setHearing] = useState('');
  const [open, setOpen] = useState(false);
  const [voice, setVoiceState] = useState<Talk['voice']>({ on: true, name: null, rate: 1.05, natural: true });
  const [files, setFiles] = useState<Talk['files']>([]);
  const [queue, setQueue] = useState<Waiting[]>([]);
  /** The one that is on its way: it is already on screen as what is happening now. */
  const [leaving, setLeaving] = useState<string | null>(null);

  const demo = useRef<unknown>(undefined);
  const running = useRef<AbortController | null>(null);
  const deliver = useRef<(item: Waiting) => Promise<Fate>>(async () => 'later');
  const [outbox] = useState(() => new Outbox({ kept: () => kept('outbox'), keep: (item) => keep('outbox', item), drop: (id) => drop('outbox', id), empty: () => empty('outbox'), alone }, (item) => deliver.current(item), setQueue));
  /** Until then nothing that waits is tried again: she is there, but she cannot attend it. */
  const patience = useRef(0);
  const latest = useRef({ state, voice, files, live: false, who: null as string | null, locked: false });
  /** She asks for his face: then nothing of his is written in this browser. */
  const guarded = useRef(false);
  const spoken = useRef<LiveSession | null>(null);
  const level = useRef(0);
  const viseme = useRef<Viseme>('sil');
  const speaker = useRef<Speaker | null>(null);
  const listener = useRef<Listener | null>(null);
  const secrets = useRef(new Map<string, Partial<Entry>>());
  /** The passwords in each message he has just said, until the card for each one comes. Never outside the memory of this page. */
  const given = useRef(new Map<string, string[]>());
  /** The last message was spoken: if she answers with a question, she listens again by herself. */
  const byVoice = useRef(false);

  useEffect(() => {
    latest.current = { state, voice, files, live: Boolean(session?.features.live), who: session?.signedIn ? (session.email ?? '') : null, locked: Boolean(session?.locked) };
  });

  const show = useCallback((next: HelenState) => {
    setState(next);
    // The question may have been asked, or answered, from another device.
    if (!running.current && !spoken.current) setAsk(next.ask ?? null);
    store(STATE_KEY, guarded.current ? null : next);
  }, []);

  /** Nothing of his stays on screen, nor in the memory of the page. */
  const shut = useCallback((why: LockedWhy) => {
    store(STATE_KEY, null);
    spoken.current?.close();
    speaker.current?.stop();
    secrets.current.clear();
    given.current.clear();
    setState(null);
    setLive(null);
    setAsk(null);
    setPhase('idle');
    setSession((current) => current && { ...current, locked: why });
  }, []);

  const lost = useCallback((error: unknown): string => {
    if (error instanceof ApiError && error.status === 423) shut(error.why ?? 'cara');
    if (error instanceof ApiError && error.status === 401) {
      store(STATE_KEY, null);
      store(SESSION_KEY, null);
      setState(null);
      setSession((current) => current && { ...current, signedIn: false });
    }
    return error instanceof Error ? error.message : 'Algo ha fallado. Vuelve a probar.';
  }, [shut]);

  const fresh = useRef(0);
  const refresh = useCallback(async () => {
    fresh.current = Date.now();
    try {
      show(await (demo.current === undefined ? api<HelenState>('/api/state') : api<HelenState>('/api/state', { demo: demo.current })));
      setOffline(null);
    } catch (error) {
      setOffline(error instanceof ApiError && error.status === 0 ? UNSEEN : lost(error));
    }
  }, [lost, show]);

  const wake = useCallback(() => {
    if (Date.now() - fresh.current > 90_000 && !running.current) void refresh();
  }, [refresh]);

  const learn = useCallback((info: SessionInfo) => {
    guarded.current = Boolean(info.lock);
    setSession(info);
    store(SESSION_KEY, info.signedIn ? { ...info, locked: undefined } : null);
    if (!info.signedIn || info.lock) store(STATE_KEY, null);
    if (info.locked) setState(null);
  }, []);

  /** Who he is. If this phone already knew him, what he had on screen is back at once and is brought up to date meanwhile. */
  const met = useRef(false);
  const meet = useCallback(async () => {
    const known = stored<SessionInfo>(SESSION_KEY);
    if (known && !met.current) {
      guarded.current = Boolean(known.lock);
      setSession(known);
      setState((now) => now ?? lastState());
    }
    try {
      const [info] = await Promise.all([api<SessionInfo>('/api/session'), known ? refresh() : undefined]);
      met.current = true;
      learn(info);
      if (((info.signedIn && !known) || info.demo) && !info.locked) await refresh();
      if (info.signedIn) await outbox.load(info.email ?? '');
    } catch (error) {
      setState((now) => now ?? lastState());
      setOffline(known ? UNSEEN : error instanceof Error ? error.message : 'No hay conexión.');
      if (known) await outbox.load(known.email ?? '');
    }
  }, [learn, outbox, refresh]);

  /** What waited goes out, and then he sees how everything is. */
  const catchUp = useCallback(async () => {
    if (running.current || spoken.current || latest.current.locked || !navigator.onLine) return;
    if (!met.current) await meet();
    if (outbox.size && latest.current.who !== null && Date.now() > patience.current) await outbox.flush();
    if (met.current && !running.current && !outbox.size) await refresh();
  }, [meet, outbox, refresh]);

  useEffect(() => {
    // Not in this very render: what this phone knew is drawn once the page is.
    void Promise.resolve().then(meet).then(() => (outbox.size ? catchUp() : undefined));
  }, [meet, catchUp, outbox]);

  // He may have talked to her from the Echo or Telegram meanwhile.
  const signedIn = Boolean(session?.signedIn);
  useEffect(() => {
    if (!signedIn) return;
    const onReturn = () => {
      if (document.visibilityState === 'visible') void catchUp();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, [signedIn, catchUp]);
  const locked = Boolean(session?.locked);
  const look = useCallback(async () => {
    learn(await api<SessionInfo>('/api/session'));
    patience.current = 0;
    await refresh();
  }, [learn, refresh]);
  /** After so many minutes without touching her she closes, here too: what was on screen goes with him. While he is there, the server hears of it. */
  const minutes = signedIn && !locked ? session?.lock : undefined;
  useEffect(() => {
    if (!minutes) return;
    let last = Date.now();
    const gone = (): boolean => {
      if (running.current || spoken.current) last = Date.now();
      const away = Date.now() - last > minutes * 60_000;
      if (away) shut('cara');
      return away;
    };
    const here = () => {
      if (gone()) return;
      last = Date.now();
      if (last - fresh.current > minutes * 15_000) void refresh();
    };
    const back = () => void (document.visibilityState === 'visible' && gone());
    const clock = setInterval(gone, 10_000);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pointerdown', here);
    window.addEventListener('keydown', here);
    return () => {
      clearInterval(clock);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pointerdown', here);
      window.removeEventListener('keydown', here);
    };
  }, [minutes, refresh, shut]);
  const behind = signedIn && !locked && (queue.length > 0 || offline !== null);
  const going = signedIn && !locked && Boolean(state?.terminal?.some(({ status, where }) => (status === 'waiting' || status === 'running') && state.devices.some(({ name, online }) => online && name === where)));
  const every = behind ? AGAIN_MS : going ? RUNNING_MS : 0;
  useEffect(() => {
    if (!every) return;
    const again = setInterval(() => document.visibilityState === 'visible' && void catchUp(), every);
    return () => clearInterval(again);
  }, [every, catchUp]);

  const setVoice = useCallback((change: Partial<Talk['voice']>) => {
    if (change.on === false) speaker.current?.stop();
    setVoiceState((before) => {
      const next = { ...before, ...change };
      store(VOICE_KEY, next);
      return next;
    });
  }, []);

  /** Takes a password out of what he says before it goes anywhere, this phone included: from here on there are only dots in its place. */
  const hide = useCallback((text: string, id: string) => {
    const found = secretSaid(text, latest.current.state?.turns ?? []);
    // With the dots already there it is the same message on its way again: they are the ones from before.
    if (found && !found.secrets.some(({ value }) => value === DOTS)) given.current.set(id, found.secrets.map(({ value }) => value));
    return found;
  }, []);
  /** Each one goes in its card, in the order he said them. */
  const fill = useCallback((card: Card, id: string) => {
    const password = card.kind === 'secret' && given.current.get(id)?.shift();
    if (card.kind === 'secret' && password) secrets.current.set(card.id, { ...secrets.current.get(card.id), password });
  }, []);

  /** One message, from leaving to its answer. `lost`: it may not have got there, and sending it again does no harm. */
  const transmit = useCallback(
    async (message: Outgoing & { id: string; at?: string }, quiet: boolean): Promise<{ turn: Turn | null; problem: Problem | null; lost?: boolean }> => {
      running.current?.abort();
      const control = new AbortController();
      running.current = control;
      if (!quiet && latest.current.voice.on) speaker.current?.unlock();
      speaker.current?.stop();
      setProblem(null);
      setAsk(null);
      setHearing('');
      setLeaving(message.id);
      setPhase('thinking');
      const names = message.files?.map((file) => file.name);
      /** What goes out, and is sent again if it fails. */
      let words = message.text;
      let current: Live = { said: hide(words ?? '', message.id)?.kept ?? words ?? '', files: names, status: message.audio ? 'Escuchando lo que has dicho' : '', text: '', cards: [] };
      let finished: Turn | null = null;
      let failed: Problem | null = null;
      let lostIt = false;
      const update = (change: Partial<Live>) => {
        current = { ...current, ...change };
        setLive(current);
      };
      update({});
      const aloud = () => (latest.current.voice.on && !quiet ? speaker.current : null);

      try {
        for await (const event of chat({ ...message, timeZone: timeZone(), demo: demo.current }, control.signal)) {
          if (event.type === 'heard') {
            const heard = hide(event.text, message.id);
            words = heard?.covered ?? event.text;
            update({ said: heard?.kept ?? words, status: '' });
          } else if (event.type === 'status') update({ status: event.label, ...(event.who ? { who: event.who } : {}) });
          else if (event.type === 'text') {
            update({ text: current.text + event.delta, status: '' });
            aloud()?.say(event.delta);
          } else if (event.type === 'card') {
            fill(event.card, message.id);
            if (event.card.kind === 'voice') setVoice({ on: event.card.on, ...(event.card.rate ? { rate: event.card.rate } : {}) });
            update({ cards: [...current.cards, event.card] });
          } else if (event.type === 'ask') setAsk(event.ask);
          else if (event.type === 'demo') demo.current = event.state;
          else if (event.type === 'done') finished = event.turn;
          else failed = { message: event.message, ...(event.retry ? { retry: { ...message, ...(words ? { text: words, audio: undefined } : {}) } } : {}) };
        }
      } catch (error) {
        if (control.signal.aborted) return { turn: null, problem: null };
        lostIt = error instanceof ApiError && error.status === 0;
        failed = { message: lost(error), retry: message };
      }
      if (running.current !== control) return { turn: null, problem: null };
      running.current = null;
      setLeaving(null);
      if (finished) given.current.delete(message.id);

      const at = new Date().toISOString();
      const added: Turn[] = [];
      // What did not get there is still among what waits.
      if (!lostIt && (current.said || names?.length)) added.push({ id: message.id, at: message.at ?? at, channel: 'web', role: 'user', text: current.said, ...(names?.length ? { files: names } : {}) });
      const answer = lostIt ? null : (finished ?? (current.text ? { id: crypto.randomUUID(), at, channel: 'web' as const, role: 'helen' as const, text: current.text, cards: current.cards } : null));
      if (answer) added.push(answer);
      setState((before) => before && { ...before, turns: [...before.turns.filter(({ id }) => !added.some((turn) => turn.id === id)), ...added] });
      setLive(null);
      aloud()?.end();
      setPhase((now) => (now === 'thinking' ? 'idle' : now));
      if (answer?.cards?.length) {
        setPleased(true);
        setTimeout(() => setPleased(false), 2600);
      }
      if (answer) void refresh();
      return { turn: answer, problem: failed, lost: lostIt };
    },
    [lost, refresh, hide, fill, setVoice],
  );

  const send = useCallback(
    async (message: Outgoing, quiet = false): Promise<Turn | null> => {
      const id = message.id ?? crypto.randomUUID();
      const hidden = message.confirm ? null : hide(message.text ?? '', id);
      if (hidden) message = { ...message, text: hidden.covered };
      const conversation = spoken.current;
      // The live voice goes straight to the model: a password never does.
      if (conversation && !message.files && !message.audio && !hidden) {
        if (message.confirm) await conversation.confirm(message.confirm.id, message.confirm.ok);
        else if (message.text) conversation.send(message.text);
        return null;
      }
      conversation?.close();
      const { who } = latest.current;
      // His yes to something is for now: later it may not be what he wants.
      const item: Waiting | null = who === null || message.confirm ? null : { id, at: new Date().toISOString(), who, say: { text: message.text, audio: message.audio, files: message.files } };
      const wait = async () => {
        await outbox.add(item!);
        leaveLater();
        if (quiet) toast('Sin conexión: se lo digo en cuanto vuelva.');
      };
      // Behind what was already waiting, so that it gets there in the order he said it.
      if (item && (outbox.size || !navigator.onLine)) {
        await wait();
        setPhase((now) => (now === 'thinking' ? 'idle' : now));
        void catchUp();
        return null;
      }
      const { turn, problem, lost: lostIt } = await transmit({ ...message, id }, quiet);
      if (lostIt && item) await wait();
      else if (problem) setProblem(problem);
      return turn;
    },
    [catchUp, hide, outbox, transmit],
  );

  useEffect(() => {
    deliver.current = async ({ id, at, say, act: request }) => {
      if (request) {
        try {
          await api('/api/actions', { ...request, at });
          return 'sent';
        } catch (error) {
          const message = lost(error);
          const { status } = error instanceof ApiError ? error : { status: 400 };
          if (status >= 400 && status < 500 && ![401, 408, 423, 429].includes(status)) {
            toast.error(message);
            return 'refused';
          }
          if (status) patience.current = Date.now() + 60_000;
          return 'later';
        }
      }
      // Of what he said a good while ago he only wants to see the answer.
      const { problem, lost: lostIt } = await transmit({ ...say, id, at }, Date.now() - Date.parse(at) > 60_000);
      if (lostIt) return 'later';
      if (problem) setProblem(problem.retry ? { message: problem.message } : problem);
      if (problem?.retry) patience.current = Date.now() + 60_000;
      return problem?.retry ? 'later' : problem ? 'refused' : 'sent';
    };
  }, [lost, transmit]);
  const unsend = useCallback((id: string) => void outbox.remove(id), [outbox]);

  /** The conversation in real time. It shows on screen like any other, and is kept like any other. */
  const converse = useCallback(() => {
    const conversation = new LiveSession({ timeZone: timeZone(), demo: demo.current });
    spoken.current = conversation;
    let heardHer = false;
    let failed = false;
    let his: Turn | null = null;
    let now: Live | null = null;
    const show = (change: Partial<Live>) => {
      now = { said: '', status: '', text: '', cards: [], ...now, ...change };
      setLive(now);
    };
    const keep = (turns: Turn[]) => setState((before) => before && { ...before, turns: [...before.turns, ...turns] });

    conversation.on('state', (state) => {
      if (state !== 'closed') return setPhase(state === 'connecting' ? 'thinking' : state);
      if (spoken.current === conversation) spoken.current = null;
      if (his) keep([his]);
      setOpen(false);
      setLive(null);
      setPhase('idle');
      if (heardHer) void refresh();
      // The live voice is not available here: from now on, the way that always works.
      else if (failed) latest.current.live = false;
    });
    conversation.on('heard', (text) => show({ said: hide(text, 'live')?.kept ?? text }));
    conversation.on('said', (text) => {
      heardHer = true;
      show({ text, status: '' });
    });
    conversation.on('card', (card) => {
      fill(card, 'live');
      show({ cards: [...(now?.cards ?? []), card] });
    });
    conversation.on('turn', (turn) => {
      if (turn.role === 'user') return void (his = { ...turn, text: secretSaid(turn.text, [])?.kept ?? turn.text });
      keep([...(his ? [his] : []), { ...turn, ...(now?.cards.length ? { cards: now.cards } : {}) }]);
      if (now?.cards.length) {
        setPleased(true);
        setTimeout(() => setPleased(false), 2600);
        void refresh();
      }
      his = now = null;
      setLive(null);
    });
    conversation.on('ask', setAsk);
    conversation.on('answered', (id) => setAsk((current) => (current?.id === id ? null : current)));
    conversation.on('demo', (state) => {
      demo.current = state;
    });
    conversation.on('error', ({ message, code }) => {
      failed = code !== 'mic';
      if (failed && code !== 'locked') reportError('voz', message);
      // Closed meanwhile: looking at his data says why.
      if (code === 'locked') return void refresh();
      setProblem({ message: failed && !heardHer ? `${message} Vuelve a tocar el micrófono y te escucho de la otra forma.` : message });
    });
    setOpen(true);
    void conversation.start();
  }, [refresh, hide, fill]);

  const listen = useCallback(() => {
    speaker.current?.unlock();
    speaker.current?.stop();
    setProblem(null);
    setHearing('');
    // What he has attached goes with his words, and the live voice cannot see it.
    if (latest.current.live && latest.current.voice.natural && LiveSession.supported && navigator.onLine && !latest.current.files.length) return converse();
    setPhase('listening');
    byVoice.current = true;
    listener.current?.start();
  }, [converse]);

  // The voice lives outside React: it is created once and talks back through these.
  const sendRef = useRef(send);
  const listenRef = useRef(listen);
  const askRef = useRef(ask);
  useEffect(() => {
    sendRef.current = send;
    listenRef.current = listen;
    askRef.current = ask;
  });
  useEffect(() => {
    const held = () => {
      const { files } = latest.current;
      if (files.length) setFiles([]);
      return files.length ? { files } : {};
    };
    const voiceOut = new Speaker(
      () => ({ voice: latest.current.voice.name, rate: latest.current.voice.rate }),
      (speaking) => {
        if (speaking) return setPhase('speaking');
        setPhase((now) => (now === 'speaking' ? 'idle' : now));
        const last = latest.current.state?.turns.at(-1);
        const question = askRef.current !== null || (last?.role === 'helen' && /\?\s*$/.test(last.text));
        if (byVoice.current && question && !running.current && document.visibilityState === 'visible') listenRef.current();
      },
    );
    const voiceIn = new Listener({
      onHearing: setHearing,
      onText: (text) => void sendRef.current({ text, ...held() }),
      onAudio: (audio) => void sendRef.current({ audio, ...held() }),
      onNothing: (reason) => {
        setPhase('idle');
        setHearing('');
        byVoice.current = false;
        if (reason === 'denied') setProblem({ message: 'No tengo permiso para usar el micrófono. Actívalo en los ajustes del navegador para esta página y vuelve a tocarlo.' });
        if (reason === 'unsupported') setProblem({ message: 'Aquí no puedo escucharte: este navegador no da acceso al micrófono. Escríbeme.' });
      },
    });
    speaker.current = voiceOut;
    listener.current = voiceIn;
    // One loop feeds the avatar with whichever is sounding, without rendering React.
    let frame = requestAnimationFrame(function follow() {
      const conversation = spoken.current;
      if (conversation) {
        level.current = conversation.state === 'speaking' ? conversation.level.current : conversation.hearing.current;
        viseme.current = conversation.viseme.current;
      } else {
        level.current = voiceIn.active ? voiceIn.level.current : voiceOut.level.current;
        viseme.current = voiceOut.viseme.current;
      }
      frame = requestAnimationFrame(follow);
    });
    return () => {
      cancelAnimationFrame(frame);
      voiceIn.cancel();
      voiceOut.stop();
      spoken.current?.close();
    };
  }, []);

  const stop = useCallback(() => {
    byVoice.current = false;
    spoken.current?.close();
    running.current?.abort();
    running.current = null;
    speaker.current?.stop();
    setLive(null);
    setPhase('idle');
  }, []);
  const listenDone = useCallback(() => listener.current?.finish(), []);
  const listenCancel = useCallback(() => {
    spoken.current?.close();
    listener.current?.cancel();
  }, []);

  useEffect(() => {
    const saved = stored<Talk['voice']>(VOICE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server cannot know it: it is read once, after hydration
    if (saved) setVoiceState((before) => ({ ...before, ...saved }));
  }, []);

  /** So that what it leaves on screen can call it again. */
  const again = useRef<Data['act']>(async () => null);
  const act = useCallback(
    async (request: ActionRequest, preview?: (state: HelenState) => HelenState, onError: (message: string) => void = toast.error) => {
      const before = latest.current.state;
      const after = preview && before ? preview(before) : null;
      if (after) setState(after);
      const { who } = latest.current;
      const wait = async () => {
        if (after) store(STATE_KEY, after);
        await outbox.add({ id: crypto.randomUUID(), at: new Date().toISOString(), who: who!, act: request });
        leaveLater();
        void catchUp();
        return {};
      };
      const canWait = who !== null && CAN_WAIT.has(request.action);
      if (canWait && (outbox.size || !navigator.onLine)) return wait();
      try {
        const reply = await api<Done & { ok: boolean; message?: string; demo?: unknown }>('/api/actions', demo.current === undefined ? request : { ...request, demo: demo.current });
        if (!reply.ok) throw new ApiError(200, reply.message ?? 'No se ha podido hacer.');
        if (reply.demo !== undefined) demo.current = reply.demo;
        // Looking somebody up changes nothing.
        if (!['people', 'facts', 'known', 'why', 'pairDevice', 'failures', 'failure', 'suggestions', 'suggestion'].includes(request.action)) void refresh();
        const { queued, recap, draft, people, count, facts, lessons, known, why, failures, suggestions, backups, relevo, relevoPackages, project, code, leave, undo } = reply;
        const gone = GONE[request.action];
        if (gone) toast(gone, undo ? { action: { label: 'Deshacer', onClick: () => void again.current({ action: 'undo', id: undo }) } } : undefined);
        return { queued, recap, draft, people, count, facts, lessons, known, why, failures, suggestions, backups, relevo, relevoPackages, project, code, leave, undo };
      } catch (error) {
        if (canWait && error instanceof ApiError && error.status === 0) return wait();
        if (after) setState(before);
        onError(lost(error));
        return null;
      }
    },
    [catchUp, lost, outbox, refresh],
  );
  useEffect(() => {
    again.current = act;
  }, [act]);

  const complete = useCallback(
    (task: TaskItem) => {
      const done = !task.done;
      const flip = (value: boolean) => (current: HelenState) => withTask(current, task.id, (item) => ({ ...item, done: value }));
      void act({ action: done ? 'complete' : 'reopen', id: task.id }, flip(done)).then((ok) => {
        if (ok && done) toast(`Hecho: ${task.title}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'reopen', id: task.id }, flip(false)) } });
      });
    },
    [act],
  );

  const signIn = useCallback(
    async (email: string, password: string, code?: string) => {
      const reply = await api<SessionInfo | { needsCode: true }>('/api/session', { email, password, ...(code ? { code } : {}) });
      if ('needsCode' in reply) return 'code';
      met.current = true;
      learn(reply);
      if (!reply.locked) void refresh();
      void outbox.load(reply.email ?? '');
      return 'ok';
    },
    [learn, outbox, refresh],
  );

  const signOut = useCallback(async () => {
    stop();
    if (window.HelenApp) await leaveApp(window.HelenApp).catch(() => undefined);
    await api('/api/session', undefined, 'DELETE');
    store(STATE_KEY, null);
    store(SESSION_KEY, null);
    await outbox.clear();
    await empty('shared').catch(() => undefined);
    demo.current = undefined;
    setState(null);
    setSession((current) => current && { ...current, signedIn: false, locked: undefined });
  }, [outbox, stop]);

  const data = useMemo<Data>(
    () => ({ session, state, offline, refresh, wake, signIn, signOut, look, act, complete, secrets }),
    [session, state, offline, refresh, wake, signIn, signOut, look, act, complete],
  );
  const waiting = useMemo(() => queue.filter(({ id }) => id !== leaving), [queue, leaving]);
  const talk = useMemo<Talk>(
    () => ({ live, waiting, unsend, files, setFiles, ask, problem, phase, pleased, hearing, open, voice, setVoice, level, viseme, send, stop, listen, listenDone, listenCancel }),
    [live, waiting, unsend, files, ask, problem, phase, pleased, hearing, open, voice, setVoice, send, stop, listen, listenDone, listenCancel],
  );
  return (
    <DataContext.Provider value={data}>
      <TalkContext.Provider value={talk}>{children}</TalkContext.Provider>
    </DataContext.Provider>
  );
}
