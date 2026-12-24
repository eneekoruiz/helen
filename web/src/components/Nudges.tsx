'use client';

import { NUDGES, type Nudge } from '@/lib/nudges';

import { useData } from './HelenProvider';

/** One switch for each thing she says about money and people without being asked. */
export default function Nudges() {
  const { state, act } = useData();
  if (!state) return null;
  return (
    <section id="avisos-dinero">
      <h2>Avisos de dinero y gente</h2>
      <ul className="plain">
        {(Object.keys(NUDGES) as Nudge[]).map((id) => (
          <li key={id}>
            <label className="switch">
              <span>{NUDGES[id]}</span>
              <input type="checkbox" role="switch" checked={!state.nudgesOff?.includes(id)} onChange={(event) => void act({ action: 'nudge', id, on: event.target.checked })} />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
