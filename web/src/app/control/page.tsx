'use client';

import type { ReactNode } from 'react';

import {
  Activity,
  Bot,
  Bug,
  GitBranch,
  GraduationCap,
  HandHelping,
  HeartPulse,
  History as Clock,
  House,
  Lightbulb,
  ListChecks,
  Mail as Envelope,
  MapPin,
  MessageSquarePlus,
  Monitor,
  NotebookPen,
  Plane,
  Repeat,
  ShieldCheck,
  ShieldQuestion,
  Speaker,
  SquareTerminal,
  UsersRound,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

import Approvals from '@/components/Approvals';
import Actividad from '@/components/control/Actividad';
import Agents from '@/components/control/Agents';
import Altavoz from '@/components/control/Altavoz';
import Automations from '@/components/control/Automations';
import Casa from '@/components/control/Casa';
import Chores from '@/components/control/Chores';
import Cleanup from '@/components/control/Cleanup';
import Devices from '@/components/control/Devices';
import Failures from '@/components/control/Failures';
import History from '@/components/control/History';
import Ideas from '@/components/control/Ideas';
import Inbox from '@/components/control/Inbox';
import Lugar from '@/components/control/Lugar';
import Repos from '@/components/control/Repos';
import Signups from '@/components/control/Signups';
import Status from '@/components/control/Status';
import Suggestions from '@/components/control/Suggestions';
import Supervisor from '@/components/control/Supervisor';
import Team from '@/components/control/Team';
import Terminal from '@/components/control/Terminal';
import Trips from '@/components/control/Trips';
import University from '@/components/control/University';
import Notebooks from '@/components/cuadernos/Notebooks';
import { useData } from '@/components/HelenProvider';
import { useRecordatorios } from '@/components/Recordatorios';
import Sections from '@/components/Sections';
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

/** Without a view it is a page of its own. */
type Item = { id: Section; label: string; Icon: LucideIcon; tint: string; has?: string[] } & ({ View(props: { state: HelenState }): ReactNode } | { href: string });

/** What is his has a colour for each thing. How she works is hers, and the machines are grey. */
const HERS = '#3b55d9';
const MACHINES = '#5a6175';
const GROUPS: Array<{ title: string; items: Item[] }> = [
  {
    title: 'Pendiente de ti',
    items: [
      { id: 'aprobar', label: 'Por decidir', Icon: ShieldQuestion, tint: '#c2410c', View: Approvals },
      { id: 'gestiones', label: 'Gestiones', Icon: HandHelping, tint: '#d9650a', View: Chores },
      { id: 'correo', label: 'Correo', Icon: Envelope, tint: '#2f6fed', View: Mail },
      { id: 'ideas', label: 'Ideas', Icon: Lightbulb, tint: '#a87000', View: Ideas },
    ],
  },
  {
    title: 'Tu vida',
    items: [
      { id: 'lugar', label: 'Avisos por lugar', Icon: MapPin, tint: '#c43d3d', View: Lugar },
      { id: 'casa', label: 'Casa', Icon: House, tint: '#0d8793', View: Casa },
      { id: 'comida', label: 'Comida', Icon: Utensils, tint: '#268a45', href: '/recipes' },
      { id: 'altavoz', label: 'Altavoz', Icon: Speaker, tint: '#cf3d78', View: Altavoz },
      { id: 'universidad', label: 'Universidad', Icon: GraduationCap, tint: '#7c4dd6', View: University },
      { id: 'viajes', label: 'Viajes', Icon: Plane, tint: '#0a7fc2', View: Trips },
      { id: 'cuadernos', label: 'Cuadernos', Icon: NotebookPen, tint: '#97633a', has: ['cuaderno'], View: Notebooks },
    ],
  },
  {
    title: 'Cómo trabaja Helen',
    items: [
      { id: 'actividad', label: 'Actividad', Icon: Activity, tint: HERS, View: Actividad },
      { id: 'auto', label: 'Rutinas', Icon: Repeat, tint: HERS, View: Automations },
      { id: 'equipo', label: 'Equipo', Icon: UsersRound, tint: HERS, View: Team },
      { id: 'historial', label: 'Historial', Icon: Clock, tint: HERS, View: History },
      { id: 'fallos', label: 'Fallos', Icon: Bug, tint: HERS, View: Failures },
      { id: 'sugerencias', label: 'Sugerencias', Icon: MessageSquarePlus, tint: HERS, View: Suggestions },
      { id: 'estado', label: 'Estado', Icon: HeartPulse, tint: HERS, View: Status },
      { id: 'supervisor', label: 'Supervisor', Icon: ShieldCheck, tint: HERS, View: Supervisor },
    ],
  },
  {
    title: 'Tus máquinas',
    items: [
      { id: 'equipos', label: 'Ordenadores', Icon: Monitor, tint: MACHINES, View: Devices },
      { id: 'terminal', label: 'Terminal', Icon: SquareTerminal, tint: MACHINES, View: Terminal },
      { id: 'ia', label: 'IA', Icon: Bot, tint: MACHINES, View: Agents },
      { id: 'repos', label: 'Repos', Icon: GitBranch, tint: MACHINES, View: Repos },
    ],
  },
];
const ITEMS = GROUPS.flatMap(({ items }) => items);

export default function ControlPage() {
  const { state } = useData();
  const openApp = useRecordatorios();
  const now = useNow();
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  const how = lines(state, now);
  return (
    <Sections
      title="Control"
      tools={
        openApp && (
          <button type="button" className="chip" onClick={() => openApp('hoy')}>
            <ListChecks aria-hidden="true" /> Recordatorios
          </button>
        )
      }
      groups={GROUPS.map(({ title, items }) => ({ title, parts: items.map((item) => ({ ...item, ...how[item.id] })) }))}
    >
      {(id) => {
        const item = ITEMS.find((one) => one.id === id)!;
        return 'View' in item ? <item.View state={state} /> : null;
      }}
    </Sections>
  );
}
