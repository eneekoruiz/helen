'use client';

import { useEffect, useId, useState } from 'react';

import { Archive, ChevronDown, ExternalLink, MailOpen, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';

import type { CleanupDo, CleanupView, HelenState } from '@/lib/contract';

import { useData } from '../HelenProvider';

type Pile = CleanupView['piles'][number];
type Lot = CleanupView['lots'][number];

const n = (value: number) => value.toLocaleString('es-ES', { useGrouping: 'always' });
const DO: Record<CleanupDo, { label: string; said: string; Icon: typeof Trash2 }> = {
  trash: { label: 'Borrar', said: 'a la papelera', Icon: Trash2 },
  archive: { label: 'Archivar', said: 'archivar y marcar como leídos', Icon: Archive },
  read: { label: 'Marcar como leídos', said: 'solo marcar como leídos', Icon: MailOpen },
};
const PLAN: Record<CleanupDo, string> = { trash: 'A la papelera', archive: 'Archivar', read: 'Marcar como leído' };
const STATE: Record<Lot['state'], string> = { doing: 'Van', done: 'Hecho', undoing: 'Deshaciendo, quedan', undone: 'Deshecho', failed: 'Se ha parado' };

function did(lot: Lot): string {
  return [lot.did.trash && `${n(lot.did.trash)} a la papelera`, lot.did.archive && `${n(lot.did.archive)} archivados`, lot.did.read && `${n(lot.did.read)} leídos`].filter(Boolean).join(', ');
}

const Mails = ({ of }: { of: Pile['examples'] }) => (
  <ul className="pile__mail">
    {of.map((mail, i) => (
      <li key={i}>
        <b>{mail.from}</b> {mail.subject}
      </li>
    ))}
  </ul>
);

function PileCard({ pile, may, account }: { pile: Pile; may: boolean; account?: string }) {
  const { act } = useData();
  const [out, setOut] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const options = useId();
  const send = (request: Parameters<typeof act>[0]) => {
    setBusy(true);
    return act(request).finally(() => setBusy(false));
  };
  const run = (how: CleanupDo | 'keep') => void send({ action: 'cleanup', do: 'pile', id: pile.id, how, ...(out.length ? { without: out } : {}) });
  const leave = () =>
    void send({ action: 'cleanup', do: 'leave', id: pile.id }).then((ok) => {
      if (ok?.leave) toast(ok.leave.left ? `Dado de baja de ${pile.title}` : 'No me han dejado. Abre el enlace de baja.');
    });
  const spam = pile.key === 'spam';
  const proposed = DO[pile.do];
  return (
    <li className="pile" aria-label={pile.title}>
      <div className="pile__top">
        <h3>{pile.title}</h3>
        <strong>{n(pile.count)}</strong>
      </div>
      {account && <p className="pile__note">{account}</p>}
      {pile.good && (
        <div className="pile__good">
          <p>Parecen buenos, son de gente que conoces:</p>
          <Mails of={pile.good} />
          {may && (
            <button type="button" className="chip" disabled={busy} onClick={() => void send({ action: 'cleanup', do: 'rescue', id: pile.id })}>
              Sacarlos del spam
            </button>
          )}
        </div>
      )}
      <Mails of={pile.examples} />
      {out.length > 0 && <p className="pile__note">Se quedan los de {out.join(', ')}.</p>}
      {may && (
        <div className="pile__do">
          {pile.count > 0 && (
            <button type="button" className="chip pile__main" disabled={busy} onClick={() => run(pile.do)}>
              <proposed.Icon aria-hidden="true" /> {spam ? 'Vaciar a la papelera' : proposed.label}
            </button>
          )}
          <button type="button" className="pile__toggle" aria-expanded={more} aria-controls={options} onClick={() => setMore(!more)}>
            Otras opciones <ChevronDown aria-hidden="true" />
          </button>
        </div>
      )}
      {may && more && (
        <div className="pile__more" id={options}>
          {pile.senders.length > 1 && (
            <>
              <p className="pile__note">Toca a quien quieras dejar fuera:</p>
              <div className="chips chips--wrap" role="group" aria-label={`Quién pesa más en ${pile.title}. Toca para dejar fuera.`}>
                {pile.senders.map(({ address, name }) => (
                  <button key={address} type="button" className="chip" aria-pressed={out.includes(address)} title={address} onClick={() => setOut((all) => (all.includes(address) ? all.filter((one) => one !== address) : [...all, address]))}>
                    {name}
                    <X aria-hidden="true" />
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="chips chips--wrap">
            {!spam &&
              (['trash', 'archive', 'read'] as const)
                // What is left has not been told apart: it is not for deleting.
                .filter((how) => how !== pile.do && !(how === 'trash' && pile.key === 'rest'))
                .map((how) => (
                  <button key={how} type="button" className="chip" disabled={busy} onClick={() => run(how)}>
                    {how === 'read' ? 'Solo leídos' : DO[how].label}
                  </button>
                ))}
            <button type="button" className="chip" disabled={busy} onClick={() => run('keep')}>
              Dejar como está
            </button>
            {pile.leave &&
              !pile.leave.left &&
              (pile.leave.oneClick ? (
                <button type="button" className="chip" disabled={busy} onClick={leave}>
                  Darme de baja
                </button>
              ) : (
                <a className="chip" href={pile.leave.url} target="_blank" rel="noreferrer noopener">
                  Darme de baja <ExternalLink aria-hidden="true" />
                </a>
              ))}
          </div>
        </div>
      )}
      {pile.leave?.left && <p className="pile__note">Ya estás de baja.</p>}
    </li>
  );
}

function LotCard({ lot }: { lot: Lot }) {
  const { act } = useData();
  const running = lot.state === 'doing' || lot.state === 'undoing';
  const total = Math.max(lot.total, lot.done, 1);
  const names = lot.parts.map((part) => part.title).join(', ');
  return (
    <li className="pile" aria-label={`Lote: ${names}`}>
      <p className="pile__state" aria-live="polite">
        {STATE[lot.state]}
        {running ? ` ${n(lot.done)}${lot.state === 'doing' ? ` de ${n(total)}` : ''}` : lot.state === 'done' && did(lot) ? `: ${did(lot)}` : ''}
      </p>
      {running && (
        <div className="pile__bar" role="progressbar" aria-label={names} aria-valuemin={0} aria-valuemax={total} aria-valuenow={lot.done}>
          <span style={{ width: `${(lot.done / total) * 100}%` }} />
        </div>
      )}
      <p className="pile__note">{names}</p>
      {lot.error && <p className="pile__note">{lot.error}</p>}
      <div className="chips">
        {lot.state !== 'undone' && lot.state !== 'undoing' && (
          <button type="button" className="chip" onClick={() => void act({ action: 'cleanup', do: 'undo', id: lot.id })}>
            <Undo2 aria-hidden="true" /> Deshacer
          </button>
        )}
        {lot.state === 'done' &&
          lot.parts
            .filter((part) => !part.ruled)
            .map((part) => (
              <button key={part.key} type="button" className="chip" onClick={() => void act({ action: 'cleanup', do: 'always', id: lot.id, key: part.key }).then((ok) => ok && toast('Desde ahora lo hago sola'))}>
                Siempre así{lot.parts.length > 1 ? `: ${part.title}` : ''}
              </button>
            ))}
      </div>
    </li>
  );
}

/** His whole mailbox in piles, one tap each. */
export default function Cleanup({ state: { cleanup } }: { state: HelenState }) {
  const { act } = useData();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const working = Boolean(cleanup && !cleanup.slow && (cleanup.scanning || cleanup.lots.some((lot) => lot.state === 'doing' || lot.state === 'undoing')));
  const slow = Boolean(cleanup?.slow);
  // While it is on screen it goes on without waiting for the heartbeat.
  useEffect(() => {
    if (!working && !slow) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const go = () =>
      void act({ action: 'cleanup', do: 'more' }, undefined, () => {}).finally(() => {
        if (alive) timer = setTimeout(go, slow ? 60_000 : 1500);
      });
    timer = setTimeout(go, slow ? 60_000 : 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [working, slow, act]);
  if (!cleanup) return null;
  const { accounts, piles, lots, rules, scanning, at, unread, recent, error } = cleanup;
  const locked = accounts.filter((account) => !account.tidies);
  const may = (pile: Pile) => accounts.some((account) => account.email === pile.id.split('|')[0] && account.tidies);
  const doable = piles.filter((pile) => pile.count > 0 && may(pile));
  const all = doable.reduce((sum, pile) => sum + pile.count, 0);
  const send = (request: Parameters<typeof act>[0]) => {
    setBusy(true);
    void act(request).finally(() => setBusy(false));
  };
  const plan = (['trash', 'archive', 'read'] as const)
    .map((how) => {
      const its = doable.filter((pile) => (pile.key === 'spam' ? 'trash' : pile.do) === how);
      const names = its.map(({ title }) => title);
      // What the others leave: how many is only known at the end.
      if (how === 'read' && !its.some(({ key }) => key === 'rest')) names.push('Lo que quede sin leer de hace más de un mes');
      return { how, total: its.reduce((sum, pile) => sum + pile.count, 0), names: names.join('. ') };
    })
    .filter(({ names }) => names);
  const count = () => send({ action: 'cleanup', do: 'scan' });
  const ready = !scanning && all > 0;
  return (
    <section className="cleanup" aria-label="Poner el correo al día">
      <div className="cleanup__head">
        <p>
          {at || unread ? (
            <>
              <strong>{n(unread)}</strong> sin leer
              {recent > 0 && <small>{n(recent)} del último mes que pueden importar</small>}
            </>
          ) : (
            'Cuento tu correo entero y te lo pongo en montones.'
          )}
        </p>
        {!ready ? (
          <button type="button" className="button button--main" disabled={busy || Boolean(scanning)} onClick={count}>
            <Sparkles aria-hidden="true" /> {at ? 'Contar otra vez' : 'Ponme al día'}
          </button>
        ) : (
          !asking && (
            <button type="button" className="button button--main" onClick={() => setAsking(true)}>
              <Sparkles aria-hidden="true" /> Ponlo al día
            </button>
          )
        )}
      </div>
      {scanning && (
        <>
          <p className="pile__state">
            Contando: {scanning.done} de {scanning.total}
          </p>
          <div className="pile__bar" role="progressbar" aria-label="Contando el correo" aria-valuemin={0} aria-valuemax={scanning.total} aria-valuenow={scanning.done}>
            <span style={{ width: `${(scanning.done / Math.max(scanning.total, 1)) * 100}%` }} />
          </div>
          <p className="pile__note">Puedes cerrar la web, sigo sola.</p>
        </>
      )}
      {slow && <p className="pile__note">Google pide ir más despacio. Sigo en un minuto.</p>}
      {error && <p className="pile__note">{error}</p>}
      {locked.length > 0 && (
        <div className="pile">
          <p>Falta tu permiso para ordenar {locked.map((account) => account.email).join(', ')}. Conéctala otra vez y marca todas las casillas.</p>
          <a className="button" href="/api/google/connect">
            Conectar otra vez
          </a>
        </div>
      )}
      {lots.length > 0 && (
        <ul className="plain cleanup__list">
          {lots.map((lot) => (
            <LotCard key={lot.id} lot={lot} />
          ))}
        </ul>
      )}
      {ready && asking && (
        <div className="cleanup__all" role="group" aria-label="Lo que propongo">
          <ul className="plain">
            {plan.map(({ how, total, names }) => (
              <li key={how}>
                <span className="plain__two">
                  {PLAN[how]}
                  <small>{names}</small>
                </span>
                {total > 0 && <strong>{n(total)}</strong>}
              </li>
            ))}
          </ul>
          <p className="pile__note">Borrar es a la papelera. Todo se puede deshacer durante 30 días.</p>
          <div className="chips chips--wrap">
            <button
              type="button"
              className="button button--main"
              disabled={busy}
              onClick={() => {
                setAsking(false);
                send({ action: 'cleanup', do: 'all' });
              }}
            >
              Hacerlo con {n(all)}
            </button>
            <button type="button" className="chip" onClick={() => setAsking(false)}>
              Ahora no
            </button>
          </div>
        </div>
      )}
      {at && !scanning && piles.length === 0 && <p className="empty">No queda nada que limpiar.</p>}
      <ul className="plain cleanup__list">
        {piles.map((pile) => (
          <PileCard key={pile.id} pile={pile} may={may(pile)} account={accounts.length > 1 ? accounts.find((account) => account.email === pile.id.split('|')[0])?.name : undefined} />
        ))}
      </ul>
      {ready && (
        <button type="button" className="chip" disabled={busy} onClick={count}>
          Contar otra vez
        </button>
      )}
      {rules.length > 0 && (
        <>
          <h3>Lo que limpio sola</h3>
          <ul className="plain">
            {rules.map((rule) => (
              <li key={rule.id}>
                <span className="plain__two">
                  {rule.title}
                  <small>Una vez al día, {DO[rule.do].said}</small>
                </span>
                <button type="button" className="icon" aria-label={`Dejar de limpiar solo: ${rule.title}`} onClick={() => void act({ action: 'cleanup', do: 'forget', id: rule.id })}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
