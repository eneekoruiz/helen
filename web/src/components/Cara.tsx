'use client';

/** How he wants her to look: a face for each moment, always the same one, and how many of them she makes. */
import { useState } from 'react';

import { ANIMAL_NAMES, ANIMALS, FACES, LOOK, MOMENTS, type Look, type Mood } from '@/lib/cara';

import Animal from './Animal';
import { useData } from './HelenProvider';

const MANY: Record<Look['faces'], string> = {
  muchas: 'Se alegra, se preocupa o se sorprende con lo que le cuentas, y se cansa si llevas dos horas sentado.',
  normal: 'Sonríe cuando algo sale bien y se preocupa si algo falla.',
  pocas: 'Solo se nota si escucha, piensa o habla.',
};
const TRY: ReadonlyArray<readonly [Mood, string]> = [
  ['idle', 'Tranquila'],
  ['thinking', 'Piensa'],
  ['speaking', 'Habla'],
  ['happy', 'Se alegra'],
  ['concerned', 'Se preocupa'],
  ['surprised', 'Se sorprende'],
];

export default function Cara() {
  const { state, act } = useData();
  const [mood, setMood] = useState<Mood>('idle');
  const look = state?.look ?? LOOK;
  const change = (next: Partial<Look>) => void act({ action: 'setLook', look: { ...look, ...next } }, (before) => ({ ...before, look: { ...look, ...next } }));
  const choices: Array<[Look['who'], string]> = [['momento', 'La que toque'], ...ANIMALS.map((who): [Look['who'], string] => [who, ANIMAL_NAMES[who]]), ['helen', 'Helen en 3D']];
  return (
    <>
      <section>
        <h2 id="cara-cual">Cuál</h2>
        <div className="faces" role="radiogroup" aria-labelledby="cara-cual">
          {choices.map(([who, name]) => (
            <label key={who} className="faces__one">
              <input type="radio" className="sr" name="cara" checked={look.who === who} onChange={() => change({ who })} />
              <span className="faces__photo">
                {who === 'helen' ? <img src="/helen/poster.webp" alt="" loading="lazy" decoding="async" /> : who === 'momento' ? <Animal who="pulpo" mood={mood} /> : <Animal who={who} mood={mood} still />}
              </span>
              {name}
            </label>
          ))}
        </div>
        {look.who !== 'helen' && (
          <div className="chips" role="group" aria-label="Ver sus caras">
            {TRY.map(([id, name]) => (
              <button key={id} type="button" className="chip" aria-pressed={mood === id} onClick={() => setMood(id)}>
                {name}
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 id="cara-cuantas">Cuántas caras pone</h2>
        <div className="seg" role="group" aria-labelledby="cara-cuantas">
          {FACES.map((faces) => (
            <button key={faces} type="button" aria-pressed={look.faces === faces} onClick={() => change({ faces })}>
              {faces}
            </button>
          ))}
        </div>
        <p className="empty">{MANY[look.faces]} De noche, un poco menos.</p>
      </section>
      {look.who === 'momento' && (
        <section>
          <h2>Cuándo cambia</h2>
          <ul className="plain">
            {MOMENTS.map(({ id, name, does, animal }) => (
              <li key={id}>
                <label className="switch">
                  {animal && <Animal who={animal} still className="faces__small" />}
                  <span className="auto__name">
                    {name}
                    <small>{does}</small>
                  </span>
                  <input type="checkbox" role="switch" checked={!look.off.includes(id)} onChange={(event) => change({ off: event.target.checked ? look.off.filter((other) => other !== id) : [...look.off, id] })} />
                </label>
              </li>
            ))}
          </ul>
          <p className="empty">Sabe dónde estás y cuándo te levantas por la app del iPhone o porque se lo dice Muse. Sin eso, se guía por la hora y por lo que habláis.</p>
        </section>
      )}
    </>
  );
}
