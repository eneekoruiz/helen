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
  const [nights, setNights] = useState(false);
  const look = () =>
    void act({ action: 'failures' }).then((done) => {
      setSaved(done?.project ?? '');
      setProject(done?.project ?? '');
      setNights(Boolean(done?.nights));
    });
  return (
    <Connection name="Quién los arregla" on={Boolean(saved)} state={saved || 'Sin elegir'} onOpen={look}>
      <p>Cuando le pasas un fallo a Claude, lo arregla en este proyecto de tu ordenador.</p>
      <form
        className="spots__looks"
        onSubmit={(event) => {
          event.preventDefault();
          void act({ action: 'failure', do: 'proyecto', project, nights }).then((done) => {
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
        <label className="switch">
          <span className="auto__name">Que lo arregle de noche</span>
          <input type="checkbox" checked={nights} disabled={!project.trim()} onChange={(event) => setNights(event.target.checked)} />
        </label>
        <p>
          <small>Entre las 3 y las 5 le paso un fallo a la IA que tenga cupo de sobra, si hay un ordenador encendido. Deja una PR para que la mires: no fusiona nada. Tras tres noches con el mismo fallo, paro.</small>
        </p>
        <button type="submit" className="button">
          Guardar
        </button>
      </form>
    </Connection>
  );
}
