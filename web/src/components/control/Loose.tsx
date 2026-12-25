'use client';

import type { LooseEnds } from '@/lib/contract';

import { useData } from '../HelenProvider';

/** The two answers to something that looks done, or that has another day. */
export function Proposal({ one }: { one: LooseEnds['done'][number] }) {
  const { act } = useData();
  return (
    <div className="chips">
      <button type="button" className="chip" onClick={() => void act({ action: 'thread', id: one.id, do: 'tachar' })}>
        {one.move ? 'Cambiarla' : 'Tacharla'}
      </button>
      <button type="button" className="chip" onClick={() => void act({ action: 'thread', id: one.id, do: 'no' })}>
        No tiene que ver
      </button>
    </div>
  );
}

const LINES = [
  ['decide', 'Esperan que decidas'],
  ['others', 'Esperas de otros'],
  ['late', 'Se te resisten'],
  ['loans', 'De hace tiempo'],
] as const;

/** What he has half done. With nothing, nothing. */
export default function Loose({ found }: { found?: LooseEnds }) {
  const { act } = useData();
  // The rules alone are seen where the ones of the mail are.
  if (!found || !(found.done.length || found.asks.length || found.offer || LINES.some(([key]) => found[key].length))) return null;
  const { done, asks, offer } = found;
  return (
    <section aria-label="Cabos sueltos">
      <h2>Cabos sueltos</h2>
      <ul className="plain">
        {done.map((one) => (
          <li key={one.id} className="cabo">
            <span className="plain__two">
              {one.title}
              <small>{one.said}</small>
            </span>
            <Proposal one={one} />
          </li>
        ))}
        {asks.map(({ id, text, buttons }) => (
          <li key={id} className="cabo">
            <span>{text}</span>
            <div className="chips">
              {buttons.map((button) => (
                <button key={button.do} type="button" className="chip" onClick={() => void act({ action: 'thread', id, do: button.do })}>
                  {button.label}
                </button>
              ))}
            </div>
          </li>
        ))}
        {offer && (
          <li className="cabo">
            <span>Van tres seguidas con {offer.who}. ¿Las tacho yo a partir de ahora?</span>
            <div className="chips">
              <button type="button" className="chip" onClick={() => void act({ action: 'thread', id: offer.id, do: 'siempre' })}>
                Siempre así
              </button>
            </div>
          </li>
        )}
      </ul>
      {LINES.map(([key, title]) =>
        found[key].length ? (
          <div key={key} className="cabo__group">
            <h3>{title}</h3>
            <ul>
              {found[key].map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
    </section>
  );
}
