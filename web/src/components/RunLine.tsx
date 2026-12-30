'use client';

import { Check, CircleDashed, Copy, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { TerminalRun } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from './HelenProvider';

const STATUS: Record<TerminalRun['status'], { label: string; Icon: typeof Check }> = {
  waiting: { label: 'Esperando a que lo recoja', Icon: CircleDashed },
  running: { label: 'En marcha', Icon: LoaderCircle },
  done: { label: 'Hecho', Icon: Check },
  failed: { label: 'No ha salido', Icon: X },
  lost: { label: 'Se fue a medias y no sé cómo acabó', Icon: TriangleAlert },
  gone: { label: 'Ya no guardo lo que contestó', Icon: CircleDashed },
};

/** A command as it was run, where, and what it has said. */
export default function RunLine({ run: { id, at, by, where, command, status, output, endedAt } }: { run: TerminalRun }) {
  const { act } = useData();
  const now = useNow();
  const { label, Icon } = STATUS[status];
  const open = status === 'waiting' || status === 'running';
  const copy = () => void navigator.clipboard.writeText(output!).then(() => toast('Copiado'), () => toast.error('El navegador no deja copiar aquí.'));
  return (
    <li className="job" data-status={status}>
      <Icon className="job__mark" aria-hidden="true" />
      <div className="job__body">
        <code className="job__command">{command}</code>
        <p className="job__meta" role="status">
          {label}, {ago(endedAt ?? at, now)}, {where}
          {by !== 'Tú' && `. Lo pidió ${by}, con tu sí`}
        </p>
        {output && (
          // It scrolls, so it has to be reachable with the keyboard too.
          <pre className="job__asks" tabIndex={0} aria-label="Lo que ha contestado">
            {output}
          </pre>
        )}
      </div>
      {open ? (
        <button type="button" className="icon" aria-label={`Parar: ${command}`} onClick={() => void act({ action: 'stopRun', id })}>
          <X aria-hidden="true" />
        </button>
      ) : (
        output && (
          <button type="button" className="icon" aria-label={`Copiar lo que ha contestado: ${command}`} onClick={copy}>
            <Copy aria-hidden="true" />
          </button>
        )
      )}
    </li>
  );
}
