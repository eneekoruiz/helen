'use client';

import { useEffect, useState } from 'react';

import { ExternalLink, KeyRound, Search } from 'lucide-react';

import { VAULT_APP, type SignupsView } from '@/lib/contract';

import { useData } from '../HelenProvider';
import SecretCard from '../SecretCard';

type Item = SignupsView['items'][number];

const ABOUT: Record<Item['kind'], string> = { new: 'Cuenta nueva', password: 'Has cambiado la contraseña', deleted: 'La has borrado, quítala de tu gestor', verified: 'Probada en su web, falta su contraseña' };

/** Accounts his mail says he has and his manager may not. `home`: only what has just arrived, over the conversation. */
export default function Signups({ home }: { home?: boolean }) {
  const { state, act, session } = useData();
  const signups = state?.signups;
  const mail = session?.features.google === 'connected' || session?.demo;
  // Kept apart: saving it takes it off the list, and what the card says then has to stay.
  const [opened, setOpened] = useState<Item[]>([]);
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);

  // The button of the notice opens the web with that one already open.
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get('cuenta');
    if (!key) return;
    setAsked(key);
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  }, []);
  const wanted = signups?.items.find((item) => item.key === asked);
  useEffect(() => {
    if (wanted) setOpened((all) => (all.some(({ key }) => key === wanted.key) ? all : [...all, wanted]));
  }, [wanted]);

  const going = !home && Boolean(signups?.sweeping);
  // While it is on screen it goes on without waiting for the heartbeat.
  useEffect(() => {
    if (!going) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const go = () =>
      void act({ action: 'signup', do: 'more' }, undefined, () => {}).finally(() => {
        if (alive) timer = setTimeout(go, 1500);
      });
    timer = setTimeout(go, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [going, act]);

  if (!signups) return null;
  const listed = signups.items.filter((item) => !home || item.fresh || item.key === asked);
  const items = [...listed, ...opened.filter((one) => !listed.some(({ key }) => key === one.key))];
  if (home && !items.length) return null;
  const review = () => {
    setBusy(true);
    void act({ action: 'signup', do: 'review' }).finally(() => setBusy(false));
  };
  const settle = (key: string, how: 'have' | 'ignore') => {
    setOpened((all) => all.filter((one) => one.key !== key));
    void act({ action: 'signup', do: how, keys: [key] });
  };
  return (
    <section className="signups" data-home={home || undefined} aria-label="Cuentas sin guardar">
      {!home && (
        <div className="headed">
          <h2>Cuentas sin guardar</h2>
          {mail && (
            <button type="button" className="chip" disabled={busy || signups.sweeping} onClick={review}>
              <Search aria-hidden="true" /> {signups.sweeping ? 'Mirando…' : 'Repasar mi correo'}
            </button>
          )}
        </div>
      )}
      {!home && !items.length && <p className="pile__note">{signups.swept ? 'No veo ninguna sin guardar.' : 'Busco en todo tu correo dónde te has registrado.'}</p>}
      {!home && items.length > 0 && signups.unsure && <p className="pile__note">No sé cuáles tienes ya. Conecta tu gestor en Ajustes y dile que sí a contarme en qué sitios tienes cuenta.</p>}
      <ul>
        {items.map((item) => {
          const { key, site, user, kind, url, verifiedAt } = item;
          const open = opened.some((one) => one.key === key);
          return (
            <li key={key} className="signups__one" aria-label={site}>
              <KeyRound aria-hidden="true" />
              <p>
                <strong>{site}</strong>
                <small>
                  {ABOUT[kind]}
                  {user && `, ${user}`}
                </small>
              </p>
              <div className="chips chips--wrap">
                {kind === 'deleted' ? (
                  <a className="chip" href={VAULT_APP} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden="true" /> Abrir mi gestor
                  </a>
                ) : (
                  !open && (
                    <button type="button" className="button button--main" onClick={() => setOpened((all) => [...all, item])}>
                      Guardar
                    </button>
                  )
                )}
                <button type="button" className="chip" onClick={() => settle(key, 'have')}>
                  {kind === 'deleted' ? 'Ya está' : 'Ya la tengo'}
                </button>
                {kind !== 'deleted' && (
                  <button type="button" className="chip" onClick={() => settle(key, 'ignore')}>
                    No me hace falta
                  </button>
                )}
              </div>
              {open && <SecretCard card={{ kind: 'secret', id: kind === 'verified' ? key : `signup-${key}`, what: 'contraseña', service: site, user, url, verifiedAt }} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
