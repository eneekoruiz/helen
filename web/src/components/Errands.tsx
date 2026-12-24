'use client';

import { useState } from 'react';

import { Eye, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, Watch } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { pressing } from '@/lib/matters';
import { yours } from '@/lib/sessions';
import { forHim } from '@/lib/whatsapp';

import { ErrandCard } from './Cards';
import { AgentLine } from './DeviceCard';
import { useData } from './HelenProvider';
import { WatchForm } from './mano/forms';
import MatterCard from './MatterCard';
import SessionLine from './SessionLine';
import TalkCard from './TalkCard';
import WaitingCard from './WaitingCard';

/** What waits for him, what she is on and what she has just finished: errands, mails that cannot wait, watched pages and the AIs, together. */
export default function Errands({ state, brief = false }: { state: HelenState; brief?: boolean }) {
  const { act } = useData();
  const now = useNow();
  const [watch, setWatch] = useState<Watch | null>(null);
  const tasks = state.devices.flatMap((device) => device.tasks);
  const sessions = state.devices.flatMap((device) => device.sessions);
  const mine = {
    ...forHim(state, now),
    matters: (state.inbox?.matters ?? []).filter((matter) => pressing(matter, now)),
    errands: state.errands.filter((errand) => errand.status === 'needs_you'),
    tasks: tasks.filter((task) => task.status === 'blocked'),
    sessions: sessions.filter(yours),
  };
  const hers = {
    errands: state.errands.filter((errand) => errand.status === 'active' || errand.status === 'waiting'),
    tasks: tasks.filter((task) => task.status === 'running' || task.status === 'requested' || task.status === 'waiting'),
  };
  const over = brief ? [] : state.errands.filter((errand) => errand.status === 'done' || errand.status === 'failed');
  const waiting = mine.talks.length + mine.waiting.length + mine.matters.length + mine.errands.length + mine.tasks.length + mine.sessions.length > 0;
  const working = hers.errands.length + hers.tasks.length + state.watches.length > 0;

  return (
    <>
      {waiting && (
        <section>
          <h2>Te toca a ti</h2>
          {mine.talks.map((talk) => (
            <TalkCard key={talk.phone} talk={talk} />
          ))}
          {mine.waiting.slice(0, brief ? 3 : 8).map((item) => (
            <WaitingCard key={item.phone} item={item} />
          ))}
          {mine.matters.map((matter) => (
            <MatterCard key={matter.id} matter={matter} />
          ))}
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
      {watch && <WatchForm watch={watch} onClose={() => setWatch(null)} />}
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
                <button type="button" className="job__goal job__open" onClick={() => setWatch(watch)}>
                  {watch.what}
                </button>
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
