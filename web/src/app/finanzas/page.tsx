'use client';

import { useState } from 'react';

import History from '@/components/finanzas/History';
import Overview from '@/components/finanzas/Overview';
import Setup from '@/components/finanzas/Setup';
import { useData } from '@/components/HelenProvider';

const TABS = ['Cuentas', 'Historial', 'Ajustes'] as const;

export default function MoneyPage() {
  const { state } = useData();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Cuentas');
  /** Whose history was asked for from their debt. */
  const [who, setWho] = useState('');
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  const { money } = state;
  const go = (next: typeof tab, name = '') => {
    setWho(name);
    setTab(next);
  };
  return (
    <div className="page">
      <h1>Finanzas</h1>
      <div className="tabs" role="tablist" aria-label="Apartados de Finanzas">
        {TABS.map((name) => (
          <button key={name} type="button" role="tab" id={`tab-${name}`} aria-selected={name === tab} aria-controls="panel" onClick={() => go(name)}>
            {name}
          </button>
        ))}
      </div>
      <div id="panel" className="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Cuentas' && <Overview money={money} onHistory={(name) => go('Historial', name)} onSetup={() => go('Ajustes')} />}
        {tab === 'Historial' && <History key={who} money={money} first={who} />}
        {tab === 'Ajustes' && <Setup key={JSON.stringify([money.supplier, money.prices, money.usual, money.cap, money.aloud])} money={money} />}
      </div>
    </div>
  );
}
