'use client';

import { useState } from 'react';

import { ChevronDown, Plus } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Fact } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';
import { FactForm } from './forms';

/** What she has learnt about him, to correct it or to have it forgotten. It only comes when he opens it. */
export default function Facts() {
  const { act } = useData();
  const now = useNow();
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [form, setForm] = useState<Fact | 'new' | null>(null);
  const load = () => void act({ action: 'facts' }).then((done) => done?.facts && setFacts(done.facts.toReversed()));
  return (
    <section>
      <h2>Lo que sé de ti</h2>
      <details className="fold" onToggle={(event) => event.currentTarget.open && load()}>
        <summary>
          Verlo y corregirlo <ChevronDown aria-hidden="true" />
        </summary>
        {facts?.length === 0 && <p className="empty">Todavía nada. Cuéntamelo hablando, o añádelo aquí.</p>}
        <ul className="plain">
          {facts?.map((fact) => (
            <li key={fact.id}>
              <button type="button" className="plain__two plain__open" onClick={() => setForm(fact)}>
                {fact.text}
                <small>{ago(fact.at, now)}</small>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="chip chip--start" onClick={() => setForm('new')}>
          <Plus aria-hidden="true" /> Añadir
        </button>
        {form && <FactForm fact={form === 'new' ? undefined : form} onClose={() => setForm(null)} onSaved={load} />}
      </details>
    </section>
  );
}
