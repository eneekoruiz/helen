'use client';

import { useRouter } from 'next/navigation';

import { Eye, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { ErrandCard } from './Cards';
import { AgentLine, SessionLine } from './DeviceCard';
import { useData, useTalk } from './HelenProvider';

/** Sends it as if he had said it, and goes where the answer is. */
export function useAsk() {
  const { send } = useTalk();
  const router = useRouter();
  return (text: string) => {
    router.push('/');
    void send({ text });
  };
}

/** What waits for him, what she is on and what she has just finished: errands, watched pages and the AIs, together. */
export default function Errands({ state, brief = false }: { state: HelenState; brief?: boolean }) {
  const { act } = useData();
  const now = useNow();
  const tasks = state.devices.flatMap((device) => device.tasks);
  const sessions = state.devices.flatMap((device) => device.sessions);
  const mine = {
    errands: state.errands.filter((errand) => errand.status === 'needs_you'),
    tasks: tasks.filter((task) => task.status === 'blocked'),
    sessions: sessions.filter((session) => session.state === 'waiting'),
  };
  const hers = {
    errands: state.errands.filter((errand) => errand.status === 'active' || errand.status === 'waiting'),
    tasks: tasks.filter((task) => task.status === 'running' || task.status === 'requested' || task.status === 'waiting'),
  };
  const over = brief ? [] : state.errands.filter((errand) => errand.status === 'done' || errand.status === 'failed');
  const waiting = mine.errands.length + mine.tasks.length + mine.sessions.length > 0;
  const working = hers.errands.length + hers.tasks.length + state.watches.length > 0;

  return (
    <>
      {waiting && (
        <section>
          <h2>Te toca a ti</h2>
          {mine.errands.map((errand) => (
            <ErrandCard key={errand.id} errand={errand} />
          ))}
          <ul className="jobs">
            {mine.tasks.map((task) => (
              <AgentLine key={task.id} task={task} />
            ))}
            {mine.sessions.map((session) => (
              <SessionLine key={session.id} session={session} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>En marcha</h2>
        {!working && <p className="empty">Ahora mismo no llevo nada tuyo.</p>}
        {hers.errands.map((errand) => (
          <ErrandCard key={errand.id} errand={errand} />
        ))}
        <ul className="jobs">
          {hers.tasks.map((task) => (
            <AgentLine key={task.id} task={task} />
          ))}
          {state.watches.map((watch) => (
            <li key={watch.id} className="job">
              <Eye className="job__mark" aria-hidden="true" />
              <div className="job__body">
                <p className="job__goal">{watch.what}</p>
                <p className="job__meta">
                  Miro <a href={watch.url}>la web</a> {watch.every === 'hour' ? 'cada hora' : 'cada día'}
                  {watch.status === 'failing' ? ', pero no carga' : watch.checkedAt ? `, la última vez ${ago(watch.checkedAt, now)}` : ''}
                </p>
              </div>
              <button type="button" className="icon" aria-label={`Dejar de vigilar: ${watch.what}`} onClick={() => void act({ action: 'unwatch', id: watch.id })}>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {over.length > 0 && (
        <section>
          <h2>Ya resuelto</h2>
          {over.map((errand) => (
            <ErrandCard key={errand.id} errand={errand} />
          ))}
        </section>
      )}
    </>
  );
}
