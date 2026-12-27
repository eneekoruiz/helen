'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { CalendarClock, History as Clock, Monitor, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { toApprove } from '@/lib/ahora';
import type { HelenState } from '@/lib/contract';
import { yours } from '@/lib/sessions';

import Approvals from './Approvals';
import Agents from './control/Agents';
import Automations from './control/Automations';
import History from './control/History';
import Errands from './Errands';
import Over from './finanzas/Over';

type Tab = { id: string; label: string; Icon: LucideIcon; n?: number; view: ReactNode };

/** Everything there is behind her: what she is on, what waits for his yes, his AIs, what is to come and what has been done. */
export default function Behind({ state, onClose }: { state: HelenState; onClose(): void }) {
  const now = useNow();
  const approve = toApprove(state, now).length;
  const asks = state.devices.reduce((sum, { sessions }) => sum + sessions.filter(yours).length, 0);
  const [chosen, setChosen] = useState(approve ? 'aprobar' : asks ? 'ia' : 'ahora');
  const bar = useRef<HTMLDivElement>(null);
  const tabs: Tab[] = [
    { id: 'ahora', label: 'Ahora', Icon: Sparkles, view: <Errands state={state} brief /> },
    { id: 'aprobar', label: 'Por aprobar', Icon: ShieldCheck, n: approve, view: <Approvals state={state} /> },
    { id: 'ia', label: 'Tus IA', Icon: Monitor, n: asks, view: <Agents state={state} onSent={onClose} /> },
    { id: 'viene', label: 'Programado', Icon: CalendarClock, view: <Automations state={state} /> },
    { id: 'hecho', label: 'Hecho', Icon: Clock, view: <History state={state} /> },
  ];
  const at = Math.max(0, tabs.findIndex(({ id }) => id === chosen));
  const move = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = (at + step + tabs.length) % tabs.length;
    setChosen(tabs[next]!.id);
    bar.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  };
  return (
    <Over title="Helen" onClose={onClose}>
      <div ref={bar} className="behind__tabs" role="tablist" aria-label="Qué hay detrás de Helen" onKeyDown={move}>
        {tabs.map(({ id, label, Icon, n }, i) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={i === at} aria-controls="behind" tabIndex={i === at ? 0 : -1} className="behind__tab" onClick={() => setChosen(id)}>
            <Icon aria-hidden="true" />
            {label}
            {n ? <b>{n}</b> : null}
          </button>
        ))}
      </div>
      <div className="over__body panel" id="behind" role="tabpanel" aria-labelledby={`tab-${tabs[at]!.id}`} key={tabs[at]!.id}>
        {tabs[at]!.view}
      </div>
    </Over>
  );
}
