'use client';

import { useEffect, useState } from 'react';

import { ListChecks } from 'lucide-react';

import Agents from '@/components/control/Agents';
import Automations from '@/components/control/Automations';
import Chores from '@/components/control/Chores';
import Cleanup from '@/components/control/Cleanup';
import Devices from '@/components/control/Devices';
import Failures from '@/components/control/Failures';
import History from '@/components/control/History';
import Inbox from '@/components/control/Inbox';
import Repos from '@/components/control/Repos';
import Signups from '@/components/control/Signups';
import Team from '@/components/control/Team';
import Trips from '@/components/control/Trips';
import University from '@/components/control/University';
import WhatsApp from '@/components/control/WhatsApp';
import Notebooks from '@/components/cuadernos/Notebooks';
import { useData } from '@/components/HelenProvider';
import { useRecordatorios } from '@/components/Recordatorios';

/** His whole mailbox first, and under it what it asks him to decide. */
const Mail = (props: Parameters<typeof Inbox>[0]) => (
  <>
    <Cleanup {...props} />
    <Signups />
    <Inbox {...props} />
  </>
);

const TABS = [
  { id: 'gestiones', label: 'Gestiones', View: Chores },
  { id: 'equipo', label: 'Equipo', View: Team },
  { id: 'correo', label: 'Correo', View: Mail },
  { id: 'whatsapp', label: 'WhatsApp', View: WhatsApp },
  { id: 'cuadernos', label: 'Cuadernos', View: Notebooks },
  { id: 'universidad', label: 'Universidad', View: University },
  { id: 'viajes', label: 'Viajes', View: Trips },
  { id: 'auto', label: 'Rutinas', View: Automations },
  { id: 'equipos', label: 'Ordenadores', View: Devices },
  { id: 'ia', label: 'IA', View: Agents },
  { id: 'repos', label: 'Repos', View: Repos },
  { id: 'historial', label: 'Historial', View: History },
  { id: 'fallos', label: 'Fallos', View: Failures },
];

export default function ControlPage() {
  const { state } = useData();
  const openApp = useRecordatorios();
  const [tab, setTab] = useState(TABS[0]!);
  useEffect(() => {
    // The link of a card or of a notice opens its place. The address has already changed when this runs, and not before.
    const { hash } = window.location;
    const there = TABS.find(({ id }) => hash === `#${id}` || (id === 'cuadernos' && hash.startsWith('#cuaderno=')) || hash.startsWith(`#${id}=`));
    if (there) setTab(there);
  }, []);
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  return (
    <div className="page">
      <div className="headed">
        <h1>Control</h1>
        {openApp && (
          <button type="button" className="chip" onClick={() => openApp('hoy')}>
            <ListChecks aria-hidden="true" /> Recordatorios
          </button>
        )}
      </div>
      <div className="tabs" role="tablist" aria-label="Apartados de Control">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" id={`tab-${item.id}`} aria-selected={item.id === tab.id} aria-controls="panel" onClick={() => setTab(item)}>
            {item.label}
          </button>
        ))}
      </div>
      <div id="panel" className="panel" role="tabpanel" aria-labelledby={`tab-${tab.id}`}>
        <tab.View state={state} />
      </div>
    </div>
  );
}
