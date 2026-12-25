'use client';

import { useState, type FormEvent } from 'react';

import Link from 'next/link';

import { ChevronDown, RefreshCw, Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { HelenState, MailRule, MatterKind, ThreadRule } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { KIND } from '@/lib/matters';

import { useData } from '../HelenProvider';
import MatterCard from '../MatterCard';

const DOES: Record<MailRule['do'], string> = { archivar: 'Archivarlo', recordar: 'Recordármelo', gasto: 'Apuntar el gasto' };

function Does({ kind, ...select }: { kind?: MatterKind } & React.ComponentProps<'select'>) {
  return (
    <select {...select}>
      {Object.entries(DOES)
        .filter(([value]) => value !== 'gasto' || !kind || kind === 'factura' || kind === 'suscripcion')
        .map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
    </select>
  );
}

/** What she decides without asking. It is only what is in this list, and he writes it. */
function Rules({ rules, ticks }: { rules: MailRule[]; ticks: ThreadRule[] }) {
  const { act } = useData();
  const [open, setOpen] = useState(false);
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [from, kind] = [String(form.get('from')).trim(), String(form.get('kind')) as MatterKind | ''];
    void act({ action: 'mailRule', rule: { from, who: '', ...(kind ? { kind } : {}), do: String(form.get('do')) as MailRule['do'] } }).then((ok) => {
      if (!ok) return;
      setOpen(false);
      toast('Guardado');
    });
  };
  return (
    <section>
      <h2>Lo que decido sola</h2>
      {rules.length === 0 && ticks.length === 0 && <p className="empty">Nada: te pregunto siempre. Cuando decidas algo, pulsa «Siempre así» y con los próximos lo hago yo.</p>}
      <ul className="plain">
        {rules.map((rule) => (
          <li key={rule.id}>
            <span className="plain__two">
              {rule.who}
              <small>{rule.kind ? KIND[rule.kind] : 'Todo lo que mande'}</small>
            </span>
            <Does kind={rule.kind} className="rule__does" aria-label={`Qué hago con lo de ${rule.who}`} value={rule.do} onChange={({ target }) => void act({ action: 'mailRule', rule: { from: rule.from, who: rule.who, ...(rule.kind ? { kind: rule.kind } : {}), do: target.value as MailRule['do'] } })} />
            <button type="button" className="icon" aria-label={`Volver a preguntarme por lo de ${rule.who}`} onClick={() => void act({ action: 'forgetMailRule', id: rule.id })}>
              <Trash aria-hidden="true" />
            </button>
          </li>
        ))}
        {ticks.map((rule) => (
          <li key={rule.id}>
            <span className="plain__two">
              {rule.who}
              <small>Tacho sola lo que cierran sus avisos</small>
            </span>
            <button type="button" className="icon" aria-label={`Volver a preguntarme antes de tachar lo de ${rule.who}`} onClick={() => void act({ action: 'thread', id: rule.id, do: 'preguntar' })}>
              <Trash aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <details className="fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          Añadir otra <ChevronDown aria-hidden="true" />
        </summary>
        <form className="auto__form" onSubmit={add}>
          <label className="field">
            De quién
            <input name="from" placeholder="netflix.com o ane@ejemplo.es" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} required />
          </label>
          <label className="field">
            Qué
            <select name="kind" defaultValue="">
              <option value="">Todo lo que mande</option>
              {Object.entries(KIND).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Qué hago
            <Does name="do" />
          </label>
          <button type="submit" className="button">
            Guardar
          </button>
        </form>
      </details>
    </section>
  );
}

/** What his mail asks him to decide. */
export default function Inbox({ state: { inbox, threads } }: { state: HelenState }) {
  const { act } = useData();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  if (!inbox)
    return (
      <p className="empty">
        Conecta Google en <Link href="/settings">Ajustes</Link> y miraré tu correo cada pocas horas: suscripciones que se renuevan, invitaciones, facturas y plazos. Lo decides tú desde aquí.
      </p>
    );
  const [open, done] = [inbox.matters.filter(({ outcome }) => !outcome), inbox.matters.filter(({ outcome }) => outcome)];
  const look = () => {
    setBusy(true);
    void act({ action: 'lookAtMail' }).then((ok) => {
      setBusy(false);
      if (ok) toast(ok.count ? `${ok.count === 1 ? 'Una cosa nueva' : `${ok.count} cosas nuevas`}` : 'No hay nada nuevo.');
    });
  };
  return (
    <>
      <section>
        <div className="headed">
          <h2>Por decidir</h2>
          <button type="button" className="chip" onClick={look} disabled={busy} aria-busy={busy}>
            <RefreshCw aria-hidden="true" /> {busy ? 'Mirando' : 'Mirar ahora'}
          </button>
        </div>
        {open.length === 0 && <p className="empty">{inbox.at ? `Nada. Lo miré ${ago(inbox.at, now)}.` : 'Todavía no lo he mirado.'}</p>}
        {open.map((matter) => (
          <MatterCard key={matter.id} matter={matter} />
        ))}
      </section>
      <Rules rules={inbox.rules} ticks={threads?.rules ?? []} />
      {done.length > 0 && (
        <details className="fold">
          <summary>
            Ya decidido ({done.length}) <ChevronDown aria-hidden="true" />
          </summary>
          {done.map((matter) => (
            <MatterCard key={matter.id} matter={matter} />
          ))}
        </details>
      )}
    </>
  );
}
