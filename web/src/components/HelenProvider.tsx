'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import { toast } from 'sonner';

import { api, ApiError, chat } from '@/lib/client/api';
import { Listener } from '@/lib/client/listener';
import { Speaker } from '@/lib/client/speaker';
import type { Entry } from '@/lib/client/vault';
import type { ActionRequest, Card, ChatRequest, HelenState, Proposal, Recap, SessionInfo, TaskItem, Turn } from '@/lib/contract';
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
}

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface Outgoing {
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
  queued?: boolean;
  recap?: Recap;
}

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
  /** Changes something from a button. The screen changes at once and goes back if the server says no: that is told at the top, or where `onError` puts it. */
  act(request: ActionRequest, preview?: (state: HelenState) => HelenState, onError?: (message: string) => void): Promise<Done | null>;
  complete(task: TaskItem): void;
  /** What he is writing in each password card. Only in the memory of this page: it is never stored, nor sent as it is. */
  secrets: RefObject<Map<string, Partial<Entry>>>;
}

interface Talk {
  live: Live | null;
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
const VOICE_KEY = 'helen:voice';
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

  const demo = useRef<unknown>(undefined);
  const running = useRef<AbortController | null>(null);
  const latest = useRef({ state, voice, live: false });
  const spoken = useRef<LiveSession | null>(null);
  const level = useRef(0);
  const viseme = useRef<Viseme>('sil');
  const speaker = useRef<Speaker | null>(null);
  const listener = useRef<Listener | null>(null);
  const secrets = useRef(new Map<string, Partial<Entry>>());
  /** The passwords he has just said, until the card for each one comes. */
  const given = useRef<string[]>([]);
  /** The last message was spoken: if she answers with a question, she listens again by herself. */
  const byVoice = useRef(false);

  useEffect(() => {
    latest.current = { state, voice, live: Boolean(session?.features.live) };
  });

  const show = useCallback((next: HelenState) => {
    setState(next);
    // The question may have been asked, or answered, from another device.
    if (!running.current && !spoken.current) setAsk(next.ask ?? null);
    store(STATE_KEY, next);
  }, []);

  const lost = useCallback((error: unknown): string => {
    if (error instanceof ApiError && error.status === 401) {
      store(STATE_KEY, null);
      setState(null);
      setSession((current) => current && { ...current, signedIn: false });
    }
    return error instanceof Error ? error.message : 'Algo ha fallado. Vuelve a probar.';
  }, []);

  const fresh = useRef(0);
  const refresh = useCallback(async () => {
    fresh.current = Date.now();
    try {
      show(await (demo.current === undefined ? api<HelenState>('/api/state') : api<HelenState>('/api/state', { demo: demo.current })));
      setOffline(null);
    } catch (error) {
      setOffline(lost(error));
    }
  }, [lost, show]);

  const wake = useCallback(() => {
    if (Date.now() - fresh.current > 90_000 && !running.current) void refresh();
  }, [refresh]);

  // Session first, with the last known state on screen meanwhile.
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const info = await api<SessionInfo>('/api/session');
        if (gone) return;
        if (info.signedIn || info.demo) {
          if (!info.demo) setState(lastState());
          setSession(info);
          await refresh();
        } else {
          store(STATE_KEY, null);
          setSession(info);
        }
      } catch (error) {
        if (gone) return;
        setState(lastState());
        setOffline(error instanceof Error ? error.message : 'No hay conexión.');
      }
    })();
    return () => {
      gone = true;
    };
  }, [refresh]);

  // He may have talked to her from the Echo or Telegram meanwhile.
  const signedIn = Boolean(session?.signedIn);
  useEffect(() => {
    if (!signedIn) return;
    const onReturn = () => {
      if (document.visibilityState === 'visible' && !running.current) void refresh();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [signedIn, refresh]);

  /** Takes a password out of what he says before it goes anywhere: from here on there are only dots in its place. */
  const hide = useCallback((text: string) => {
    const found = secretSaid(text, latest.current.state?.turns ?? []);
    // With the dots already there it is the same message sent again: they are the ones from before.
    if (!found?.secrets.some(({ value }) => value === DOTS)) given.current = found?.secrets.map(({ value }) => value) ?? [];
    return found;
  }, []);
  /** Each one goes in its card, in the order he said them. */
  const fill = useCallback((card: Card) => {
    const password = card.kind === 'secret' && given.current.shift();
    if (card.kind === 'secret' && password) secrets.current.set(card.id, { ...secrets.current.get(card.id), password });
  }, []);

  const send = useCallback(
    async (message: Outgoing, quiet = false): Promise<Turn | null> => {
      const hidden = hide(message.confirm ? '' : (message.text ?? ''));
      if (hidden) message = { ...message, text: hidden.covered };
      const conversation = spoken.current;
      if (conversation && !message.files && !message.audio && !hidden) {
        if (message.confirm) await conversation.confirm(message.confirm.id, message.confirm.ok);
        else if (message.text) conversation.send(message.text);
        return null;
      }
      conversation?.close();
      running.current?.abort();
      const control = new AbortController();
      running.current = control;
      if (!quiet && latest.current.voice.on) speaker.current?.unlock();
      speaker.current?.stop();
      setProblem(null);
      setAsk(null);
      setHearing('');
      setPhase('thinking');
      const files = message.files?.map((file) => file.name);
      /** What goes out, and is sent again if it fails. */
      let words = message.text;
      let current: Live = { said: hidden?.kept ?? words ?? '', files, status: message.audio ? 'Escuchando lo que has dicho' : '', text: '', cards: [] };
      let finished: Turn | null = null;
      let failed: Problem | null = null;
      const update = (change: Partial<Live>) => {
        current = { ...current, ...change };
        setLive(current);
      };
      update({});
      const aloud = () => (latest.current.voice.on && !quiet ? speaker.current : null);

      try {
        for await (const event of chat({ ...message, timeZone: timeZone(), demo: demo.current }, control.signal)) {
          if (event.type === 'heard') {
            const heard = hide(event.text);
            words = heard?.covered ?? event.text;
            update({ said: heard?.kept ?? words, status: '' });
          } else if (event.type === 'status') update({ status: event.label });
          else if (event.type === 'text') {
            update({ text: current.text + event.delta, status: '' });
            aloud()?.say(event.delta);
          } else if (event.type === 'card') {
            fill(event.card);
            update({ cards: [...current.cards, event.card] });
          } else if (event.type === 'ask') setAsk(event.ask);
          else if (event.type === 'demo') demo.current = event.state;
          else if (event.type === 'done') finished = event.turn;
          else failed = { message: event.message, ...(event.retry ? { retry: { ...message, ...(words ? { text: words, audio: undefined } : {}) } } : {}) };
        }
      } catch (error) {
        if (control.signal.aborted) return null;
        failed = { message: lost(error), retry: message };
      }
      if (running.current !== control) return null;
      running.current = null;

      const at = new Date().toISOString();
      const added: Turn[] = [];
      if (current.said || files?.length) added.push({ id: crypto.randomUUID(), at, channel: 'web', role: 'user', text: current.said, ...(files?.length ? { files } : {}) });
      const answer = finished ?? (current.text ? { id: crypto.randomUUID(), at, channel: 'web' as const, role: 'helen' as const, text: current.text, cards: current.cards } : null);
      if (answer) added.push(answer);
      setState((before) => before && { ...before, turns: [...before.turns, ...added] });
      setLive(null);
      if (failed) setProblem(failed);
      aloud()?.end();
      setPhase((now) => (now === 'thinking' ? 'idle' : now));
      if (answer?.cards?.length) {
        setPleased(true);
        setTimeout(() => setPleased(false), 2600);
      }
      if (answer) void refresh();
      return answer;
    },
    [lost, refresh, hide, fill],
  );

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
    conversation.on('heard', (text) => show({ said: hide(text)?.kept ?? text }));
    conversation.on('said', (text) => {
      heardHer = true;
      show({ text, status: '' });
    });
    conversation.on('card', (card) => {
      fill(card);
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
    if (latest.current.live && latest.current.voice.natural && LiveSession.supported) return converse();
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
      onText: (text) => void sendRef.current({ text }),
      onAudio: (audio) => void sendRef.current({ audio }),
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

  const setVoice = useCallback((change: Partial<Talk['voice']>) => {
    if (change.on === false) speaker.current?.stop();
    setVoiceState((before) => {
      const next = { ...before, ...change };
      store(VOICE_KEY, next);
      return next;
    });
  }, []);
  useEffect(() => {
    const saved = stored<Talk['voice']>(VOICE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server cannot know it: it is read once, after hydration
    if (saved) setVoiceState((before) => ({ ...before, ...saved }));
  }, []);

  const act = useCallback(
    async (request: ActionRequest, preview?: (state: HelenState) => HelenState, onError: (message: string) => void = toast.error) => {
      const before = latest.current.state;
      if (preview && before) setState(preview(before));
      try {
        const reply = await api<Done & { ok: boolean; message?: string; demo?: unknown }>('/api/actions', demo.current === undefined ? request : { ...request, demo: demo.current });
        if (!reply.ok) throw new ApiError(200, reply.message ?? 'No se ha podido hacer.');
        if (reply.demo !== undefined) demo.current = reply.demo;
        void refresh();
        return { queued: reply.queued, recap: reply.recap };
      } catch (error) {
        if (preview && before) setState(before);
        onError(lost(error));
        return null;
      }
    },
    [lost, refresh],
  );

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
      setSession(reply);
      void refresh();
      return 'ok';
    },
    [refresh],
  );

  const signOut = useCallback(async () => {
    stop();
    await api('/api/session', undefined, 'DELETE');
    store(STATE_KEY, null);
    secrets.current.clear();
    demo.current = undefined;
    setState(null);
    setSession((current) => current && { ...current, signedIn: false });
  }, [stop]);

  const data = useMemo<Data>(
    () => ({ session, state, offline, refresh, wake, signIn, signOut, act, complete, secrets }),
    [session, state, offline, refresh, wake, signIn, signOut, act, complete],
  );
  const talk = useMemo<Talk>(
    () => ({ live, ask, problem, phase, pleased, hearing, open, voice, setVoice, level, viseme, send, stop, listen, listenDone, listenCancel }),
    [live, ask, problem, phase, pleased, hearing, open, voice, setVoice, send, stop, listen, listenDone, listenCancel],
  );
  return (
    <DataContext.Provider value={data}>
      <TalkContext.Provider value={talk}>{children}</TalkContext.Provider>
    </DataContext.Provider>
  );
}
