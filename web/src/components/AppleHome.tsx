'use client';

import { useCallback, useEffect, useState } from 'react';

import { toast } from 'sonner';

import { appleHome, appleHomeSet } from '@/lib/appleNative';

/** What he has in the Home app of his iPhone, with its switches. Only inside her app, and it only answers at home or through a hub. */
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
    if (!done.available) toast.error(done.why);
    // What it says afterwards is what stays, not what he has tapped.
    look();
  };
  const things = homes.flatMap(({ accessories }) => accessories).filter(({ canSwitch }) => canSwitch);
  return (
    <>
      {why && (
        <p className="error" role="alert">
          {why}
        </p>
      )}
      {!why && things.length === 0 && <p className="empty">No veo nada que se pueda encender en la app Casa.</p>}
      <ul className="plain">
        {things.map(({ id, name, room, reachable, power }) => (
          <li key={id}>
            <label className="switch">
              <span className="auto__name">
                {name}
                <small>{[room, reachable ? '' : 'no contesta'].filter(Boolean).join(', ')}</small>
              </span>
              <input type="checkbox" role="switch" checked={Boolean(power)} disabled={!reachable || busy === id} onChange={(event) => void turn(id, event.target.checked)} />
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}
