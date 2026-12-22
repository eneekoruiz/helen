'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { X } from 'lucide-react';

/** A sheet over the page. The browser keeps the focus inside, closes it with Escape and gives the focus back. */
export default function Over({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="over" aria-label={title} onClose={onClose} onClick={(event) => event.target === ref.current && onClose()}>
      <div className="over__head">
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Cerrar" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
