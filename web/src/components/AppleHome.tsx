'use client';

import { useCallback, useEffect, useState } from 'react';

import { appleHome, appleHomeSet } from '@/lib/appleNative';

/** What he has in the Home app of his iPhone, with its switches. Only inside her app, and only at home or with a hub. */
export default function AppleHome() {
  const [homes, setHomes] = useState<HelenHome[]>([]);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState('');
  const look = useCallback(
    () =>
      void appleHome().then((read) => {
        setHomes(read.available ? read.data.homes : []);
        setWhy(read.available ? '' : read.why);
      }),
    [],
  );
  useEffect(look, [look]);
  const turn = async (id: string, on: boolean) => {
    setBusy(id);
    const done = await appleHomeSet(id, on);
    setBusy('');
    setWhy(done.available ? '' : done.why);
    // What it says afterwards is what stays, not what he has tapped.
    look();
  };
  const things = homes.flatMap(({ accessories }) => accessories).filter(({ canSwitch }) => canSwitch);
  return (
    <section>
      <h2>Casa de Apple</h2>
      {why && (
        <p className="error" role="alert">
          {why}
        </p>
      )}
      {!why && things.length === 0 && <p className="empty">No veo nada que se pueda encender en la app Casa.</p>}
      <ul className="plain">
        {things.map(({ id, name, room, reachable, power }) => (
          <li key={id} className="switch">
            <span className="plain__two">
              {name}
              <small>{[room, reachable ? '' : 'no contesta'].filter(Boolean).join(', ')}</small>
            </span>
            <input type="checkbox" role="switch" aria-label={name} checked={Boolean(power)} disabled={!reachable || busy === id} onChange={(event) => void turn(id, event.target.checked)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
