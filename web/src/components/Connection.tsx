'use client';

import { useState, type ReactNode } from 'react';

import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';

export function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('El navegador no deja copiar aquí. Mantén pulsado el texto para copiarlo.');
    }
  };
  return (
    <div className="copyline">
      <code>{text}</code>
      <button type="button" className="icon" aria-label="Copiar" onClick={() => void copy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
    </div>
  );
}

/** A line of the settings that opens into how it is done. */
export function Connection({ id, name, on, state, onOpen, children }: { id?: string; name: string; on: boolean; state?: string; /** For what is only brought when he looks. */ onOpen?(): void; children?: ReactNode }) {
  return (
    <details id={id} className="connection" data-on={on} onToggle={(event) => event.currentTarget.open && onOpen?.()}>
      <summary>
        <span className="connection__dot" aria-hidden="true" />
        <span className="connection__name">{name}</span>
        <span className="connection__state">{state ?? (on ? 'Funcionando' : 'Falta conectar')}</span>
      </summary>
      <div className="connection__how">{children}</div>
    </details>
  );
}
