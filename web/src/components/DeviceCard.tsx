'use client';

import type { ReactNode } from 'react';

import { Check, CircleDashed, Laptop, LoaderCircle, Monitor, TriangleAlert, X } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { AgentTask, PcState } from '@/lib/contract';
import { ago, when } from '@/lib/dates';
import { AGENTS, inTurn } from '@/lib/sessions';

import { useData } from './HelenProvider';
import SessionLine from './SessionLine';

const STATUS: Record<AgentTask['status'], { label: string; Icon: typeof Check }> = {
  requested: { label: 'Esperando a un ordenador', Icon: CircleDashed },
  waiting: { label: 'En cola', Icon: CircleDashed },
  blocked: { label: 'Te necesita', Icon: TriangleAlert },
  running: { label: 'En marcha', Icon: LoaderCircle },
  done: { label: 'Terminada', Icon: Check },
  failed: { label: 'Ha fallado', Icon: X },
};

export function AgentLine({ task }: { task: AgentTask }) {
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
      {(pending || (task.status === 'running' && task.agent === 'opencode')) && (
        <button type="button" className="icon" aria-label={`Cancelar: ${task.goal}`} onClick={() => void act({ action: 'cancelAgent', id: task.id })}>
          <X aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

/** One of his computers and what the AIs are doing on it. */
export default function DeviceCard({ device, brief = false, children }: { device: PcState; brief?: boolean; children?: ReactNode }) {
  const now = useNow();
  const Icon = device.kind === 'portatil' ? Laptop : Monitor;
  const tasks = brief ? device.tasks.filter((task) => task.status !== 'done').slice(0, 4) : device.tasks;
  const sessions = inTurn(device.sessions)
    .filter((session) => !brief || (session.state !== 'stopped' && session.why !== 'done'))
    .slice(0, brief ? 3 : 20);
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
            <SessionLine key={session.id} session={session} />
          ))}
        </ul>
      ) : (
        <p className="device__idle">{device.online ? 'Ninguna IA trabajando.' : 'Lo que le pidas se hará cuando se encienda, o en otro equipo que pueda.'}</p>
      )}
      {children}
    </section>
  );
}
