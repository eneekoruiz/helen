'use client';

import { useEffect, useState } from 'react';

import { toast } from 'sonner';

import { Connection } from './Connection';
import { useData } from './HelenProvider';

/** Where on his computer Claude mends what she gets wrong. */
export default function FailureSettings() {
  const { act } = useData();
  const [saved, setSaved] = useState('');
  const [project, setProject] = useState('');
  useEffect(() => {
    void act({ action: 'failures' }).then((done) => {
      setSaved(done?.project ?? '');
      setProject(done?.project ?? '');
    });
  }, [act]);
  return (
    <Connection id="fallos" name="Fallos" on={Boolean(saved)} state={saved || 'Falta el proyecto'}>
      <p>Cuando le pasas un fallo mío a Claude, lo arregla en este proyecto de tu ordenador. Los fallos se ven en Control.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void act({ action: 'failure', do: 'proyecto', project }).then((done) => {
            if (!done) return;
            setSaved(done.project ?? '');
            toast('Guardado');
          });
        }}
      >
        <label>
          Carpeta o nombre del proyecto
          <input value={project} maxLength={260} onChange={(event) => setProject(event.target.value)} />
        </label>
        <button type="submit" className="button">
          Guardar
        </button>
      </form>
    </Connection>
  );
}
