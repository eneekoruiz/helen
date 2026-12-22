'use client';

import { Check, CircleDashed, CirclePause, Laptop, LoaderCircle, Monitor, TriangleAlert, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { AgentName, AgentTask, PcState } from '@/lib/contract';
import { ago, when } from '@/lib/dates';

import { useData } from './HelenProvider';

export const AGENTS: Record<AgentName, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };

const STATUS: Record<AgentTask['status'], { label: string; Icon: typeof Check }> = {
  requested: { label: 'Esperando a un ordenador', Icon: CircleDashed },
  waiting: { label: 'En cola', Icon: CircleDashed },
  blocked: { label: 'Te necesita', Icon: TriangleAlert },
  running: { label: 'En marcha', Icon: LoaderCircle },
  done: { label: 'Terminada', Icon: Check },
  failed: { label: 'Ha fallado', Icon: X },
};

function AgentLine({ task }: { task: AgentTask }) {
  const { act } = useData();
  const now = useNow();
  const { label, Icon } = STATUS[task.status];
  const pending = task.status === 'requested' || task.status === 'waiting' || task.status === 'blocked';
  return (
    <li className="job" data-status={task.status}>
      <Icon className="job__mark" aria-hidden="true" />
      <div className="job__body">
        <p className="job__goal">{task.goal}</p>
        <p className="job__meta">
          {label}
          {pending && task.runAt ? ` para ${when(task.runAt, false, now)}` : task.finishedAt ? ` ${ago(task.finishedAt, now)}` : ''}, {AGENTS[task.agent]} en {task.project}
        </p>
        {(task.reason || task.answer) && <p className="job__said">{task.reason ?? task.answer}</p>}
      </div>
      {pending && (
        <button type="button" className="icon" aria-label={`Cancelar: ${task.goal}`} onClick={() => void act({ action: 'cancelAgent', id: task.id })}>
          <X aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

/** One of his computers and what the AIs are doing on it. */
export default function DeviceCard({ device, brief = false }: { device: PcState; brief?: boolean }) {
  const now = useNow();
  const Icon = device.kind === 'portatil' ? Laptop : Monitor;
  const tasks = brief ? device.tasks.filter((task) => task.status !== 'done').slice(0, 4) : device.tasks;
  const sessions = brief ? device.sessions.filter((session) => session.state !== 'stopped').slice(0, 3) : device.sessions;
  const load = device.load;
  return (
    <section className="device" data-online={device.online} aria-label={device.name}>
      <header className="device__head">
        <Icon aria-hidden="true" />
        <h3>{device.name}</h3>
        <p>
          {device.online ? 'Encendido' : device.at ? `Apagado, visto ${ago(device.at, now)}` : 'Aún no se ha conectado'}
          {device.online && load ? `, CPU al ${Math.round(load.cpu)} %${load.battery && !load.battery.charging ? `, batería al ${load.battery.percent} %` : ''}` : ''}
        </p>
      </header>
      {tasks.length + sessions.length > 0 ? (
        <ul className="jobs">
          {tasks.map((task) => (
            <AgentLine key={task.id} task={task} />
          ))}
          {sessions.map((session) => (
            <li key={session.id} className="job" data-status={session.state}>
              {session.state === 'working' ? <LoaderCircle className="job__mark" aria-hidden="true" /> : session.state === 'waiting' ? <TriangleAlert className="job__mark" aria-hidden="true" /> : <CirclePause className="job__mark" aria-hidden="true" />}
              <div className="job__body">
                <p className="job__goal">{session.goal}</p>
                <p className="job__meta">
                  {session.state === 'working' ? 'Escribiendo' : session.state === 'waiting' ? 'Te toca a ti' : 'Se quedó a medias'}, {AGENTS[session.agent]} en {session.project}, {ago(session.updatedAt, now)}
                </p>
                {session.last && <p className="job__said">{session.last}</p>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="device__idle">{device.online ? 'Ninguna IA trabajando.' : 'Lo que le pidas se hará cuando se encienda, o en otro equipo que pueda.'}</p>
      )}
    </section>
  );
}
