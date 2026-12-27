'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { Connection } from './Connection';
import { useData } from './HelenProvider';

/** Where on his computer Claude mends what she gets wrong. */
export default function FailureSettings() {
  const { act } = useData();
  const [saved, setSaved] = useState('');
  const [project, setProject] = useState('');
  const look = () =>
    void act({ action: 'failures' }).then((done) => {
      setSaved(done?.project ?? '');
      setProject(done?.project ?? '');
    });
  return (
    <Connection name="Quién los arregla" on={Boolean(saved)} state={saved || 'Sin elegir'} onOpen={look}>
      <p>Cuando le pasas un fallo a Claude, lo arregla en este proyecto de tu ordenador.</p>
      <form
        className="spots__looks"
        onSubmit={(event) => {
          event.preventDefault();
          void act({ action: 'failure', do: 'proyecto', project }).then((done) => {
            if (!done) return;
            setSaved(done.project ?? '');
            toast('Guardado');
          });
        }}
      >
        <label className="field">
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
