'use client';

import { useMemo, useState, type FormEvent } from 'react';

import { useRouter } from 'next/navigation';

import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { AgentPolicy, AgentQuota, HelenState, Intervention } from '@/lib/contract';
import { ago, when } from '@/lib/dates';
import { AGENTS } from '@/lib/sessions';

import prompts from '../../../data/helen_prompts.json';
import DeviceCard from '../DeviceCard';
import { useData, useTalk } from '../HelenProvider';
import Orders from './Orders';

const PHASES: Record<string, string> = {
  '01-start-project': 'Empezar',
  '02-building': 'Construir',
  '03-finish-features': 'Rematar funciones',
  '04-before-production': 'Antes de producción',
  '05-final-audit': 'Auditoría final',
  '06-release': 'Publicar',
  '07-client-handoff': 'Entregar al cliente',
  '08-maintenance': 'Mantener',
  '09-future-knowledge': 'Aprender para la próxima',
};
const LIBRARY = prompts.filter((prompt) => PHASES[prompt.phase]);
const readable = (name: string) => {
  const text = name.replace(/^\d+[-_]/, '').replaceAll(/[-_]/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function Quotas({ quotas }: { quotas: AgentQuota[] }) {
  const now = useNow();
  return (
    <ul className="quotas">
      {quotas.map((quota) => {
        const left = quota.usedPercent === null ? null : Math.max(0, 100 - quota.usedPercent);
        return (
          <li key={`${quota.agent} ${quota.window}`} data-low={(left !== null && left < 20) || undefined}>
            <span className="quotas__name">
              {AGENTS[quota.agent]} <small>{quota.window}</small>
            </span>
            <meter min={0} max={100} low={20} value={left ?? 0} aria-label={`Cuota libre de ${AGENTS[quota.agent]}, ${quota.window}`} />
            <span className="quotas__left">{left === null ? 'sin datos' : `queda el ${Math.round(left)} %`}</span>
            {quota.resetsAt && <small className="quotas__reset">Se renueva {when(quota.resetsAt, false, now)}</small>}
          </li>
        );
      })}
    </ul>
  );
}

function NewJob({ projects, onSent }: { projects: string[]; onSent?(): void }) {
  const { send } = useTalk();
  const router = useRouter();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const project = String(form.get('project') ?? '').trim();
    onSent?.();
    router.push('/');
    void send({ text: `Encarga esto a ${form.get('agent')}${project ? `, en el proyecto ${project}` : ''}, ${form.get('when')}: ${String(form.get('goal')).trim()}` });
  };
  return (
    <form className="newjob" onSubmit={submit}>
      <label className="field">
        Qué tiene que hacer
        <textarea name="goal" rows={2} placeholder="Arregla los tests que fallan y deja la rama lista" required />
      </label>
      <label className="field">
        Proyecto
        <input name="project" list="projects" placeholder="El que toque" />
        <datalist id="projects">
          {projects.map((project) => (
            <option key={project} value={project} />
          ))}
        </datalist>
      </label>
      <label className="field">
        Quién
        <select name="agent" defaultValue="la IA a la que le sobre más cuota">
          <option value="la IA a la que le sobre más cuota">La más libre</option>
          <option>Claude</option>
          <option>Codex</option>
          <option>Antigravity</option>
          <option>OpenCode</option>
        </select>
      </label>
      <label className="field">
        Cuándo
        <select name="when" defaultValue="ahora">
          <option value="ahora">Ahora</option>
          <option value="en cuanto se renueve la cuota">Al renovarse la cuota</option>
          <option value="esta noche a las tres">Esta noche</option>
        </select>
      </label>
      <button type="submit" className="button button--main">
        Encargar
      </button>
    </form>
  );
}

function Library() {
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState('');
  const found = useMemo(() => {
    const plain = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
    const words = plain(query).split(/\s+/).filter(Boolean);
    return LIBRARY.filter((prompt) => words.every((word) => plain(`${readable(prompt.name)} ${PHASES[prompt.phase]}`).includes(word)));
  }, [query]);
  const copy = async (name: string) => {
    const command = `helen prompts show ${name}`;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(name);
      toast(`Copiado: ${command}`);
    } catch {
      toast.error('El navegador no deja copiar aquí.');
    }
  };
  return (
    <details className="fold">
      <summary>
        <h2>Prompts de la CLI</h2> <span>{LIBRARY.length}</span>
      </summary>
      <input type="search" className="search" aria-label="Buscar prompts" placeholder="Seguridad, tests, lanzar…" value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="plain">
        {found.map((prompt) => (
          <li key={prompt.path}>
            <span>
              {readable(prompt.name)} <small>{PHASES[prompt.phase]}</small>
            </span>
            <button type="button" className="icon" aria-label={`Copiar el comando de ${readable(prompt.name)}`} onClick={() => void copy(prompt.name)}>
              {copied === prompt.name ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="empty">Ninguno con esas palabras.</p>}
    </details>
  );
}

/** Which AI does the chores and when she has to ask first. */
export function Policy({ policy }: { policy: AgentPolicy }) {
  const { act } = useData();
  const change = (part: Partial<AgentPolicy>) => {
    const next = { ...policy, ...part };
    void act({ action: 'setPolicy', policy: next }, (state) => ({ ...state, policy: next }));
  };
  return (
    <div className="plain options">
      <label>
        Quién hace el mantenimiento
        <select value={policy.maintenance} onChange={(event) => change({ maintenance: event.target.value as AgentPolicy['maintenance'] })}>
          <option value="auto">La que tenga más cuota libre</option>
          <option value="antigravity">Antigravity</option>
          <option value="codex">Codex</option>
          <option value="claude">Claude</option>
          <option value="opencode">OpenCode</option>
        </select>
      </label>
      <label>
        Si un repo se pone en rojo
        <select value={policy.repos} onChange={(event) => change({ repos: event.target.value as AgentPolicy['repos'] })}>
          <option value="preguntar">Preguntarme si lo arregla</option>
          <option value="solo">Mandarlo a arreglar sola</option>
          <option value="no">No hacer nada</option>
        </select>
      </label>
      <label>
        Avisarme al móvil
        <select value={policy.tell ?? 'todo'} onChange={(event) => change({ tell: event.target.value as AgentPolicy['tell'] })}>
          <option value="todo">Si me necesitan y cuando acaben</option>
          <option value="preguntas">Solo si piden permiso o preguntan</option>
          <option value="nada">Nunca</option>
        </select>
      </label>
      <label>
        Si una se queda sin cupo
        <select value={policy.quota ?? 'preguntar'} onChange={(event) => change({ quota: event.target.value as AgentPolicy['quota'] })}>
          <option value="preguntar">Preguntarme si sigue</option>
          <option value="sola">Que siga sola cuando vuelva</option>
        </select>
      </label>
      <label>
        Preguntarme antes si a una IA le queda menos del
        <select value={policy.reserve} onChange={(event) => change({ reserve: Number(event.target.value) })}>
          {[10, 20, 30, 50].map((percent) => (
            <option key={percent} value={percent}>
              {percent} %
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const SAID: Record<Intervention['do'], string> = { seguir: 'que siga', contestar: 'una respuesta', permitir: 'permiso', denegar: 'que no', cerrar: 'cerrar', mover: 'que siga aquí', empezar: 'algo nuevo' };
/** What has been said to them from outside their computer: when, whose idea it was and the exact words. */
function Told({ list }: { list: Intervention[] }) {
  const now = useNow();
  return (
    <details className="fold">
      <summary>
        <h2>Lo que se les ha dicho desde fuera</h2> <span>{list.length}</span>
      </summary>
      <ul className="plain">
        {list.map(({ id, at, by, device, agent, project, do: what, text }) => (
          <li key={id}>
            <span className="plain__two">
              {AGENTS[agent]}
              {project ? ` en ${project}` : ''}: {SAID[what]}
              {text && <small>«{text}»</small>}
              <small>
                {by === 'Tú' ? 'Tú' : `Idea de ${by}, con tu sí`}, {device}, {when(at, false, now)}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** How they all were the last time something changed, to paste it in whichever AI he goes on with, also on the phone. */
function Kept({ at, sessions, brief }: NonNullable<HelenState['bunker']>) {
  const now = useNow();
  const copy = () => void navigator.clipboard.writeText(brief).then(() => toast('Copiado. Pégalo en la IA con la que sigas.'), () => toast.error('El navegador no deja copiar aquí.'));
  return (
    <section>
      <h2>Para seguir en otro sitio</h2>
      <p>
        Guardado {ago(at, now)}, con {sessions === 1 ? 'una conversación' : `${sessions} conversaciones`}. Sirve aunque ese ordenador se apague.
      </p>
      <button type="button" className="button" onClick={copy}>
        <Copy aria-hidden="true" /> Copiar el resumen
      </button>
    </section>
  );
}

/** `onSent`: over the conversation, it has to get out of the way for him to see her answer. */
export default function Agents({ state, onSent }: { state: HelenState; onSent?(): void }) {
  const { devices } = state;
  // The same account reports the same quota from every computer: keep the freshest.
  const quotas = [...new Map(devices.toReversed().flatMap((device) => device.quotas.map((quota) => [`${quota.agent} ${quota.window}`, quota] as const))).values()];
  const projects = [...new Set(devices.flatMap((device) => device.projects))].sort((a, b) => a.localeCompare(b, 'es'));
  const busy = devices.filter((device) => device.tasks.length + device.sessions.length > 0);
  return (
    <>
      {busy.length > 0 && (
        <section>
          <h2>En qué están</h2>
          {busy.map((device) => (
            <DeviceCard key={device.id} device={device} />
          ))}
        </section>
      )}
      <Orders state={state} />
      {devices.length === 0 && <p className="empty">Para ver tus conversaciones de IA hace falta el programa de Helen en cada ordenador. Se añade en Control, en Ordenadores.</p>}
      {(state.blind?.length ?? 0) > 0 && (
        <section>
          <h2>Aquí no puedo mirar</h2>
          <ul className="plain">
            {state.blind!.map(({ id, name, why }) => (
              <li key={id}>
                <span className="plain__two">
                  {name}
                  <small>{why}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Encargar algo</h2>
        <NewJob projects={projects} onSent={onSent} />
      </section>
      {state.bunker && <Kept {...state.bunker} />}
      {quotas.length > 0 && (
        <section>
          <h2>Cuota</h2>
          <Quotas quotas={quotas} />
        </section>
      )}
      <section>
        <h2>Reparto</h2>
        <Policy policy={state.policy} />
      </section>
      {(state.interventions?.length ?? 0) > 0 && <Told list={state.interventions!} />}
      <Library />
    </>
  );
}
