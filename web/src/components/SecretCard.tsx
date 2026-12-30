'use client';

import { useId, useState } from 'react';

import Link from 'next/link';

import { Copy, ExternalLink, Eye, EyeOff, KeyRound } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/client/api';
import { FITS, lock, makePassword, type Entry } from '@/lib/client/vault';
import { VAULT_APP, type Card } from '@/lib/contract';

import { useData } from './HelenProvider';

const NEW = { contraseña: 'Contraseña nueva', PIN: 'PIN nuevo', código: 'Código nuevo' } as const;

/** He writes it here and it leaves this browser locked for his manager. Helen only knows what it is about. */
export default function SecretCard({ card }: { card: Extract<Card, { kind: 'secret' }> }) {
  const { state, secrets, refresh } = useData();
  const { id, what, service = '', user = '', url, verifiedAt } = card;
  const [entry, setEntry] = useState<Entry>(() => ({ what, service, user, password: '', note: '', url, verifiedAt, ...secrets.current.get(id) }));
  const [seen, setSeen] = useState(false);
  const [step, setStep] = useState<'writing' | 'saving' | 'saved'>(card.saved ? 'saved' : 'writing');
  const field = useId();
  const vault = state?.vault;

  /** What he has half written is still there when the conversation moves on. */
  const write = (change: Partial<Entry>) => {
    const next = { ...entry, ...change };
    secrets.current.set(id, next);
    setEntry(next);
  };
  const copy = () => navigator.clipboard.writeText(entry.password).then(() => toast('Copiada'), () => toast.error('El navegador no deja copiar aquí. Dale al ojo y cópiala a mano.'));
  const save = async () => {
    if (!vault) return;
    setStep('saving');
    try {
      const [site, who] = [entry.service.trim(), entry.user.trim()];
      // Its address and its date are of the account that was tried, not of another one written over it.
      const tried = site === service && (!user || who === user);
      const sealed = await lock({ what, service: site, user: who, password: entry.password, note: entry.note.trim(), ...(tried && { url: entry.url, verifiedAt: entry.verifiedAt }) }, vault.key);
      await api('/api/vault', { card: id, since: vault.since, ...sealed });
      secrets.current.delete(id);
      setEntry({ ...entry, password: '', note: '' });
      setStep('saved');
    } catch (error) {
      setStep('writing');
      toast.error(error instanceof Error ? error.message : 'No se ha podido guardar. Prueba otra vez.');
    }
    void refresh();
  };

  if (step === 'saved' || card.saved)
    return (
      <div className="letter letter--sent">
        <KeyRound aria-hidden="true" />
        <p>
          {entry.service || NEW[what]}: va cifrada camino de tu gestor.{' '}
          <a className="link" href={VAULT_APP} target="_blank" rel="noreferrer">
            Ábrelo para recogerla
          </a>
        </p>
      </div>
    );

  const ready = Boolean(entry.service.trim() && entry.password.trim());
  const there = `${VAULT_APP}/#/nueva?${new URLSearchParams({ servicio: entry.service.trim(), usuario: entry.user.trim() })}`;
  return (
    <form
      className="letter"
      aria-label={`${NEW[what]}${service ? ` de ${service}` : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="letter__to">
        <KeyRound aria-hidden="true" /> <strong>{NEW[what]}</strong>
      </p>
      <div className="secret">
        <label className="field">
          De qué es
          <input value={entry.service} maxLength={FITS.service} autoComplete="off" onChange={(event) => write({ service: event.target.value })} required />
        </label>
        <label className="field">
          Usuario o correo
          <input value={entry.user} maxLength={FITS.user} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => write({ user: event.target.value })} />
        </label>
        <div className="field secret__wide">
          <div className="headed">
            <label htmlFor={field}>{what === 'contraseña' ? 'Contraseña' : what === 'PIN' ? 'PIN' : 'Código'}</label>
            {what === 'contraseña' && (
              <button type="button" className="link" onClick={() => [write({ password: makePassword(), verifiedAt: undefined }), setSeen(true)]}>
                Generar una
              </button>
            )}
          </div>
          <div className="secret__key">
            {/* one-time-code: the browser does not offer to keep it as if it were his password for this page. */}
            <input
              id={field}
              type={seen ? 'text' : 'password'}
              value={entry.password}
              maxLength={FITS.password}
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => write({ password: event.target.value })}
              required
            />
            <button type="button" className="icon" aria-label="Ver lo que pone" aria-pressed={seen} onClick={() => setSeen(!seen)}>
              {seen ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
            <button type="button" className="icon" aria-label="Copiar" disabled={!entry.password} onClick={() => void copy()}>
              <Copy aria-hidden="true" />
            </button>
          </div>
          {entry.password.trim() !== '' && entry.password !== entry.password.trim() && (
            <small role="status">
              Empieza o acaba con un espacio.{' '}
              <button type="button" className="link" onClick={() => write({ password: entry.password.trim() })}>
                Quitarlo
              </button>
            </small>
          )}
        </div>
        {vault && (
          <label className="field secret__wide">
            Nota, si quieres
            <textarea rows={1} value={entry.note} maxLength={FITS.note} onChange={(event) => write({ note: event.target.value })} />
          </label>
        )}
      </div>
      <div className="letter__foot">
        {vault ? (
          <button type="submit" className="button button--main" disabled={step === 'saving'}>
            {step === 'saving' ? 'Guardando…' : 'Guardar en mi gestor'}
          </button>
        ) : (
          <>
            <a className="button button--main" aria-disabled={!ready} href={ready ? there : undefined} target="_blank" rel="noreferrer" onClick={() => ready && void copy()}>
              <ExternalLink aria-hidden="true" /> Copiar y abrir mi gestor
            </a>
            <p>
              Allí solo tienes que pegarla. Si lo conectas una vez en <Link href="/settings">Ajustes</Link>, se guarda desde aquí.
            </p>
          </>
        )}
      </div>
    </form>
  );
}
