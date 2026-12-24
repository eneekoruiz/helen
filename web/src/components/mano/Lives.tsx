'use client';

import { Check, Trash } from 'lucide-react';

import type { Life } from '@/lib/contract';

import { useData } from '../HelenProvider';

const KINDS: Record<Life['kind'], string> = { promesa: 'Le prometiste', regalo: 'Idea de regalo', suyo: 'Suyo' };
const plain = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** What he has told her about this person, to see it and take it away by hand. */
export default function Lives({ who }: { who: string }) {
  const { state, act } = useData();
  const items = (state?.lives ?? []).filter((item) => plain(item.who) === plain(who));
  if (!items.length) return null;
  return (
    <section aria-label={`Lo que me has contado de ${who}`}>
      <h3>Lo que me has contado</h3>
      <ul className="plain">
        {items.map((item) => (
          <li key={item.id}>
            <span className="plain__two">
              {item.text}
              <small>{[KINDS[item.kind], item.date?.split('-').reverse().join('/'), item.done && 'hecho'].filter(Boolean).join(', ')}</small>
            </span>
            {!item.done && item.kind === 'promesa' && (
              <button type="button" className="icon" aria-label={`Hecho: ${item.text}`} onClick={() => void act({ action: 'life', id: item.id, do: 'hecho' })}>
                <Check aria-hidden="true" />
              </button>
            )}
            <button type="button" className="icon" aria-label={`Borrar: ${item.text}`} onClick={() => void act({ action: 'life', id: item.id, do: 'borrar' })}>
              <Trash aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
