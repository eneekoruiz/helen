'use client';

import { useEffect, useState } from 'react';

import Agents from '@/components/control/Agents';
import Automations from '@/components/control/Automations';
import Chores from '@/components/control/Chores';
import Devices from '@/components/control/Devices';
import Repos from '@/components/control/Repos';
import Notebooks from '@/components/cuadernos/Notebooks';
import { useData } from '@/components/HelenProvider';

const TABS = [
  { id: 'gestiones', label: 'Gestiones', View: Chores },
  { id: 'cuadernos', label: 'Cuadernos', View: Notebooks },
  { id: 'auto', label: 'Rutinas', View: Automations },
  { id: 'equipos', label: 'Ordenadores', View: Devices },
  { id: 'ia', label: 'IA', View: Agents },
  { id: 'repos', label: 'Repos', View: Repos },
];

export default function ControlPage() {
  const { state } = useData();
  const [tab, setTab] = useState(TABS[0]!);
  useEffect(() => {
    // The link of a card opens a notebook. The address has already changed when this runs, and not before.
    if (window.location.hash.startsWith('#cuaderno=')) setTab(TABS.find(({ id }) => id === 'cuadernos')!);
  }, []);
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  return (
    <div className="page">
      <h1>Control</h1>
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
