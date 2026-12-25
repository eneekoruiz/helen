'use client';

import { useState } from 'react';

import { ChevronDown, Plus, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Fact, KnownView } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';
import { FactForm } from './forms';

/** «Lo que Ellen sabe de ti» whole (point 17): facts with author, date and history, lessons, procedures,
 * corrections with undo, contacts, accounts and notebooks. It only comes when he opens it. */
export default function Facts() {
  const { act } = useData();
  const now = useNow();
  const [known, setKnown] = useState<KnownView | null>(null);
  const [form, setForm] = useState<Fact | 'new' | null>(null);
  const load = () =>
    void act({ action: 'known' }).then((done) => {
      if (done?.known) setKnown({ ...done.known, facts: done.known.facts.toReversed(), lessons: done.known.lessons.toReversed(), corrections: done.known.corrections.toReversed() });
    });
  const facts = known?.facts;
  const lessons = known?.lessons.filter(({ kind }) => kind !== 'procedimiento') ?? [];
  const procedures = known?.lessons.filter(({ kind }) => kind === 'procedimiento') ?? [];
  return (
    <section>
      <h2>Lo que sé de ti</h2>
      <details className="fold" onToggle={(event) => event.currentTarget.open && load()}>
        <summary>
          Verlo y corregirlo <ChevronDown aria-hidden="true" />
        </summary>
        <p className="empty">Lo que diga una persona real manda, solo en lo que haya dicho: nutricionista, tu madre y después los demás. Cada dato guarda quién lo dijo, cuándo y cómo era antes.</p>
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
            {procedures.length > 0 && (
              <div className="learnt">
                <h3>Cómo hago lo que sale bien</h3>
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
                <h3>Correcciones tuyas</h3>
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
              <h3>Contactos, cuentas y cuadernos</h3>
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
              <p className="empty">Contactos, cuentas y cuadernos se corrigen en su sitio; aquí se ven para que sepas qué sé.</p>
            </div>
          </>
        )}
      </details>
    </section>
  );
}
