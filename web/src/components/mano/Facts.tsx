'use client';

import { useCallback, useEffect, useState } from 'react';

import { Plus, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Fact, KnownView } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';
import { FactForm } from './forms';
import ImportMemory from './ImportMemory';

/** «Lo que Helen sabe de ti» whole (point 17): facts with author, date and history, lessons, procedures,
 * corrections with undo, contacts, accounts and notebooks. It only comes when he opens it. */
export default function Facts() {
  const { act, state } = useData();
  const now = useNow();
  const [known, setKnown] = useState<KnownView | null>(null);
  const [form, setForm] = useState<Fact | 'new' | null>(null);
  const load = useCallback(
    () =>
      void act({ action: 'known' }).then((done) => {
        if (done?.known) setKnown({ ...done.known, facts: done.known.facts.toReversed(), lessons: done.known.lessons.toReversed(), corrections: done.known.corrections.toReversed() });
      }),
    [act],
  );
  useEffect(load, [load]);
  const facts = known?.facts;
  const lessons = known?.lessons.filter(({ kind }) => kind !== 'procedimiento') ?? [];
  const procedures = known?.lessons.filter(({ kind }) => kind === 'procedimiento') ?? [];
  return (
    <section>
      <p className="empty">Toca lo que esté mal para corregirlo. Si dos personas dicen cosas distintas, pesa más tu nutricionista, luego tu madre y luego el resto.</p>
      {facts?.length === 0 && <p className="empty">Todavía nada. Cuéntamelo hablando, o añádelo aquí.</p>}
      <ul className="plain">
        {facts?.map((fact) => (
          <li key={fact.id}>
            <button type="button" className="plain__two plain__open" onClick={() => setForm(fact)}>
              {fact.text}
              <small>
                {ago(fact.at, now)}
                {fact.by ? ` · lo dijo ${fact.by}` : ''}
                {fact.history?.length ? ` · antes: ${fact.history.map((old) => `«${old.text}» (${old.at.slice(0, 10)}${old.by ? `, ${old.by}` : ''})`).join(', ')}` : ''}
              </small>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="chip chip--start" onClick={() => setForm('new')}>
        <Plus aria-hidden="true" /> Añadir
      </button>
      {form && <FactForm fact={form === 'new' ? undefined : form} onClose={() => setForm(null)} onSaved={load} />}
      {known && (
        <>
          <div className="learnt">
            <h2>Cómo te entiendo</h2>
            <p className="empty">Cuando no te entiendo a la primera, esa noche busco por qué y me quedo con lo que lo arregla.</p>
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
          {procedures.length > 0 && (
            <div className="learnt">
              <h2>Cómo hago lo que sale bien</h2>
              <ul className="plain" aria-label="Procedimientos que salieron bien">
                {procedures.map(({ id, text, at }) => (
                  <li key={id}>
                    <span className="plain__two">
                      {text}
                      <small>{ago(at, now)}</small>
                    </span>
                    <button type="button" className="icon" aria-label={`Olvidar: ${text}`} onClick={() => void act({ action: 'forgetLesson', id }).then(load)}>
                      <X aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {known.corrections.length > 0 && (
            <div className="learnt">
              <h2>Correcciones tuyas</h2>
              <p className="empty">Lo que aprendí de cada corrección se puede deshacer.</p>
              <ul className="plain" aria-label="Correcciones">
                {known.corrections.map((correction) => (
                  <li key={correction.id}>
                    <span className="plain__two">
                      «{correction.said}» → {correction.wanted}
                      <small>
                        {ago(correction.at, now)}
                        {correction.undone ? ' · aprendizaje deshecho' : ''}
                      </small>
                    </span>
                    {!correction.undone && (
                      <button type="button" className="chip" onClick={() => void act({ action: 'undoCorrection', id: correction.id }).then(load)}>
                        Deshacer
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="learnt">
            <h2>Contactos, cuentas y cuadernos</h2>
            <ul className="plain" aria-label="Contactos">
              {known.contacts.map((contact) => (
                <li key={contact.id}>
                  <span className="plain__two">
                    {contact.name}
                    <small>{[contact.role, contact.email, contact.phone].filter(Boolean).join(' · ') || 'sin datos de contacto'}</small>
                  </span>
                </li>
              ))}
              {known.accounts.map((account) => (
                <li key={account.email}>
                  <span className="plain__two">
                    {account.name ?? account.email}
                    <small>
                      cuenta {account.email}
                      {account.main ? ' · principal' : ''}
                    </small>
                  </span>
                </li>
              ))}
              {known.notebooks.map((book) => (
                <li key={book.id}>
                  <span className="plain__two">
                    Cuaderno: {book.name}
                    <small>
                      {book.entries} apuntes{book.fields.length ? ` · ${book.fields.join(', ')}` : ''}
                      {book.goal ? ` · meta ${book.goal}` : ''}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
            <p className="empty">Esto se corrige en su sitio. Aquí está para que sepas qué sé.</p>
          </div>
          {state?.ideas && <ImportMemory view={state.ideas} onSaved={load} />}
        </>
      )}
    </section>
  );
}
