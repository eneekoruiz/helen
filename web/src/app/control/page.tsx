'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';

import Link from 'next/link';

import { Activity, Bot, CookingPot, Utensils, Bug, ChevronLeft, ChevronRight, GitBranch, GraduationCap, HandHelping, History as Clock, Lightbulb, ListChecks, Mail as Envelope, MapPin, Monitor, NotebookPen, Plane, Repeat, ShieldCheck, ShieldQuestion, UsersRound } from 'lucide-react';

import Approvals from '@/components/Approvals';
import Actividad from '@/components/control/Actividad';
import Altavoz from '@/components/control/Altavoz';
import Ideas from '@/components/control/Ideas';
import Casa from '@/components/control/Casa';
import Agents from '@/components/control/Agents';
import Automations from '@/components/control/Automations';
import Chores from '@/components/control/Chores';
import Cleanup from '@/components/control/Cleanup';
import Devices from '@/components/control/Devices';
import Failures from '@/components/control/Failures';
import History from '@/components/control/History';
import Inbox from '@/components/control/Inbox';
import Lugar from '@/components/control/Lugar';
import Repos from '@/components/control/Repos';
import Signups from '@/components/control/Signups';
import Team from '@/components/control/Team';
import Status from '@/components/control/Status';
import Supervisor from '@/components/control/Supervisor';
import Suggestions from '@/components/control/Suggestions';
import Trips from '@/components/control/Trips';
import University from '@/components/control/University';
import Notebooks from '@/components/cuadernos/Notebooks';
import { useData } from '@/components/HelenProvider';
import { useRecordatorios } from '@/components/Recordatorios';
import { useNow } from '@/hooks/useNow';
import type { HelenState } from '@/lib/contract';
import { lines, type Section } from '@/lib/control';

/** His whole mailbox first, and under it what it asks him to decide. */
const Mail = (props: Parameters<typeof Inbox>[0]) => (
  <>
    <Cleanup {...props} />
    <Signups />
    <Inbox {...props} />
  </>
);

/** Food management, secondary: the conversation is where it happens; this only opens the view. */
const Comida = () => (
  <section>
    <p>La comida se gestiona hablando con Helen: mándale en la conversación la foto de un plato o de tu dieta y lo hace ella. Esta vista es solo para mirarlo y tocarlo a mano.</p>
    <Link className="button button--main" href="/recipes">
      Abrir la gestión de comida
    </Link>
  </section>
);

type Item = { id: Section; label: string; Icon: typeof Bot; View: (props: { state: HelenState }) => ReactNode };
const GROUPS: Array<{ title: string; items: Item[] }> = [
  {
    title: 'Pendiente de ti',
    items: [
      { id: 'aprobar', label: 'Por aprobar', Icon: ShieldQuestion, View: Approvals },
      { id: 'gestiones', label: 'Gestiones', Icon: HandHelping, View: Chores },
      { id: 'correo', label: 'Correo', Icon: Envelope, View: Mail },
      { id: 'ideas', label: 'Ideas', Icon: Lightbulb, View: Ideas },
    ],
  },
  {
    title: 'Tu vida',
    items: [
      { id: 'lugar', label: 'Avisos por lugar', Icon: MapPin, View: Lugar },
      { id: 'casa', label: 'Casa', Icon: CookingPot, View: Casa },
      { id: 'comida', label: 'Comida', Icon: Utensils, View: Comida },
      { id: 'altavoz', label: 'Altavoz', Icon: Activity, View: Altavoz },
      { id: 'universidad', label: 'Universidad', Icon: GraduationCap, View: University },
      { id: 'viajes', label: 'Viajes', Icon: Plane, View: Trips },
      { id: 'cuadernos', label: 'Cuadernos', Icon: NotebookPen, View: Notebooks },
    ],
  },
  {
    title: 'Cómo trabaja Helen',
    items: [
      { id: 'actividad', label: 'Actividad', Icon: Activity, View: Actividad },
      { id: 'auto', label: 'Rutinas', Icon: Repeat, View: Automations },
      { id: 'equipo', label: 'Equipo', Icon: UsersRound, View: Team },
      { id: 'historial', label: 'Historial', Icon: Clock, View: History },
      { id: 'fallos', label: 'Fallos', Icon: Bug, View: Failures },
      { id: 'sugerencias', label: 'Sugerencias', Icon: Lightbulb, View: Suggestions },
      { id: 'estado', label: 'Estado', Icon: Activity, View: Status },
      { id: 'supervisor', label: 'Supervisor', Icon: ShieldCheck, View: Supervisor },
    ],
  },
  {
    title: 'Tus máquinas',
    items: [
      { id: 'equipos', label: 'Ordenadores', Icon: Monitor, View: Devices },
      { id: 'ia', label: 'IA', Icon: Bot, View: Agents },
      { id: 'repos', label: 'Repos', Icon: GitBranch, View: Repos },
    ],
  },
];
const ITEMS = GROUPS.flatMap(({ items }) => items);

/** The section goes in the address: the gesture to go back closes it, and a notice can open it. */
const MOVES = ['hashchange', 'popstate'];
function onMove(tell: () => void): () => void {
  // The router moves without telling anybody. Where there is no `navigation`, the other two are most of it.
  const { navigation } = window as { navigation?: EventTarget };
  navigation?.addEventListener('currententrychange', tell);
  for (const move of MOVES) window.addEventListener(move, tell);
  return () => {
    navigation?.removeEventListener('currententrychange', tell);
    for (const move of MOVES) window.removeEventListener(move, tell);
  };
}
const where = () => window.location.hash.slice(1);

export default function ControlPage() {
  const { state } = useData();
  const openApp = useRecordatorios();
  const now = useNow();
  const hash = useSyncExternalStore(onMove, where, () => '');
  const chosen = ITEMS.find(({ id }) => hash === id || hash.startsWith(`${id}=`) || (id === 'cuadernos' && hash.startsWith('cuaderno=')));
  useEffect(() => {
    document.querySelector('.view')?.scrollTo(0, 0);
  }, [chosen]);
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  // On a wide screen there is always one beside the list.
  const shown = chosen ?? ITEMS[0]!;
  const how = lines(state, now);
  return (
    <div className="page control" data-open={chosen ? '' : undefined}>
      <div className="control__index">
        <div className="headed">
          <h1>Control</h1>
          {openApp && (
            <button type="button" className="chip" onClick={() => openApp('hoy')}>
              <ListChecks aria-hidden="true" /> Recordatorios
            </button>
          )}
        </div>
        <nav aria-label="Apartados de Control">
          {GROUPS.map(({ title, items }) => (
            <section key={title}>
              <h2>{title}</h2>
              <ul>
                {items.map(({ id, label, Icon }) => (
                  <li key={id}>
                    <a href={`#${id}`} aria-current={id === chosen?.id ? 'true' : undefined} data-shown={id === shown.id || undefined}>
                      <Icon aria-hidden="true" />
                      <span>
                        {label}
                        <small>{how[id].text}</small>
                      </span>
                      {how[id].n ? (
                        <b>
                          {how[id].n}
                          <span className="sr"> por atender</span>
                        </b>
                      ) : null}
                      <ChevronRight aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </div>
      <div className="control__section">
        <a className="control__back" href="#">
          <ChevronLeft aria-hidden="true" /> <span className="sr">Volver a </span>Control
        </a>
        <h1 className="control__title">{shown.label}</h1>
        <div className="panel" key={shown.id}>
          <shown.View state={state} />
        </div>
      </div>
    </div>
  );
}
