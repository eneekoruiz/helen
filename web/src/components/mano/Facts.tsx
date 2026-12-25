'use client';

import { useState } from 'react';

import { ChevronDown, Plus, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Fact, Lesson } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';
import { FactForm } from './forms';

/** What she has learnt about him and about the way he talks, to correct it or to have it forgotten. It only comes when he opens it. */
export default function Facts() {
  const { act } = useData();
  const now = useNow();
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [form, setForm] = useState<Fact | 'new' | null>(null);
  const load = () =>
    void act({ action: 'facts' }).then((done) => {
      if (done?.facts) setFacts(done.facts.toReversed());
      if (done?.lessons) setLessons(done.lessons.toReversed());
    });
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
                <small>
                  {ago(fact.at, now)}
                  {fact.by ? ` · lo dijo ${fact.by}` : ''}
                </small>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="chip chip--start" onClick={() => setForm('new')}>
          <Plus aria-hidden="true" /> Añadir
        </button>
        {form && <FactForm fact={form === 'new' ? undefined : form} onClose={() => setForm(null)} onSaved={load} />}
        {facts && (
          <div className="learnt">
            <h3>Cómo te entiendo</h3>
            <p className="empty">Cuando no te entiendo a la primera, esa noche busco por qué. Solo me quedo con lo que lo arregla sin estropear nada.</p>
            <ul className="plain" aria-label="Cómo te entiendo">
              {lessons.map(({ id, text, from, at }) => (
                <li key={id}>
                  <span className="plain__two">
                    {text}
                    <small>
                      {ago(at, now)}, por «{from}»
                    </small>
                  </span>
                  <button type="button" className="icon" aria-label={`Olvidar: ${text}`} onClick={() => void act({ action: 'forgetLesson', id }).then(load)}>
                    <X aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>
    </section>
  );
}
