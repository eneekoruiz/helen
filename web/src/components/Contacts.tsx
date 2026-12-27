'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { readVcard } from '@/lib/client/vcard';
import { ago } from '@/lib/dates';

import { useData } from './HelenProvider';

/** The address book of his phone, so that she knows who is who without asking him. */
export default function Contacts() {
  const { state, act } = useData();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const { count = 0, at } = state?.people ?? {};
  const bring = async (file: File | undefined) => {
    if (!file) return;
    const people = readVcard(await file.text());
    if (!people.length) return void toast.error('En ese archivo no hay contactos. Tiene que ser el que sale al exportarlos, acabado en .vcf.');
    setBusy(true);
    const done = await act({ action: 'importPeople', people });
    setBusy(false);
    if (done) toast(`Ya conozco a ${done.count} personas de tu móvil.`);
  };
  return (
    <section id="contactos">
      <p className="empty">
        {count > 0 ? `Tengo ${count} de tu móvil, de ${ago(at!, now)}. Cuando añadas gente, tráelos otra vez.` : 'Con los contactos de tu móvil sé el número y el correo de cualquiera, y no te los pregunto.'}
      </p>
      <details className="connection connection--plain">
        <summary>
          <span className="connection__name">Cómo sacarlos del iPhone</span>
        </summary>
        <div className="connection__how">
          <ol>
            <li>Abre Contactos y toca «Listas», arriba a la izquierda.</li>
            <li>Mantén pulsado «Todos los contactos» y elige «Exportar».</li>
            <li>Guárdalo en Archivos, vuelve aquí y elígelo.</li>
          </ol>
          <p>Desde un ordenador también vale: en iCloud.com, Contactos, seleccionar todos y «Exportar vCard».</p>
        </div>
      </details>
      <div className="chips">
        <label className="button" aria-disabled={busy}>
          {busy ? 'Leyéndolos…' : count > 0 ? 'Traerlos otra vez' : 'Elegir el archivo'}
          <input
            type="file"
            className="sr"
            accept=".vcf,text/vcard,text/x-vcard"
            disabled={busy}
            onChange={(event) => {
              void bring(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </label>
      </div>
    </section>
  );
}
