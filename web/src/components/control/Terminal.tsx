'use client';

import { useState, type FormEvent, type KeyboardEvent } from 'react';

import { CornerDownLeft } from 'lucide-react';

import type { HelenState } from '@/lib/contract';

import { useData } from '../HelenProvider';
import RunLine from '../RunLine';

/** The terminals of his computers, from wherever he is: he writes a command and reads what it says. */
export default function Terminal({ state: { devices, terminal: runs = [] } }: { state: HelenState }) {
  const { act } = useData();
  const able = devices.filter(({ can }) => can.includes('terminal'));
  const [chosen, setChosen] = useState('');
  const [command, setCommand] = useState('');
  const where = able.find(({ id }) => id === chosen) ?? able[0];
  const run = (event: FormEvent) => {
    event.preventDefault();
    const said = command.trim();
    if (!where || !said) return;
    // It stays written until it is on its way.
    void act({ action: 'terminal', id: where.id, command: said }).then((done) => done && setCommand(''));
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    run(event);
  };
  return (
    <>
      <section>
        <h2>Ejecutar algo</h2>
        {where ? (
          <form className="newjob" onSubmit={run}>
            {able.length > 1 && (
              <label className="field">
                En qué ordenador
                <select value={where.id} onChange={(event) => setChosen(event.target.value)}>
                  {able.map(({ id, name, online }) => (
                    <option key={id} value={id}>
                      {name}
                      {online ? '' : ', apagado'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="quick quick--code">
              <textarea
                rows={Math.min(8, command.split('\n').length)}
                aria-label={`Comando para ${where.name}`}
                placeholder="git status"
                maxLength={2000}
                value={command}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                enterKeyHint="go"
                onChange={(event) => setCommand(event.target.value)}
                onKeyDown={keys}
              />
              <button type="submit" className="icon icon--send" aria-label="Ejecutar" disabled={!command.trim()}>
                <CornerDownLeft aria-hidden="true" />
              </button>
            </div>
            <p className="empty">
              {where.online
                ? `Se ejecuta en ${where.name} en cuanto lo recoja, en un minuto como mucho. A los dos minutos lo para.`
                : `${where.name} está apagado: lo hará si se enciende en las próximas doce horas.`}
            </p>
          </form>
        ) : (
          <p className="empty">
            {devices.length ? 'Ninguno de tus ordenadores me deja usar su terminal. En el que quieras, escribe ' : 'Conecta antes un ordenador, en Ordenadores. Luego escribe en él '}
            <code>helen assistant cloud control todo</code>.
          </p>
        )}
      </section>
      {runs.length > 0 && (
        <section>
          <h2>Lo que se ha ejecutado</h2>
          <ul className="jobs">
            {runs.map((one) => (
              <RunLine key={one.id} run={one} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
