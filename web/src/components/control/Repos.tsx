'use client';

import { useRouter } from 'next/navigation';

import { Check, GitPullRequest, LoaderCircle, TriangleAlert } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, RepoState } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useTalk } from '../HelenProvider';
import { Policy } from './Agents';

const CI = { ok: { Icon: Check, label: 'CI en verde' }, failing: { Icon: TriangleAlert, label: 'CI en rojo' }, running: { Icon: LoaderCircle, label: 'CI en marcha' }, none: { Icon: GitPullRequest, label: 'Sin CI' } } as const;
const count = (amount: number | undefined, one: string, many: string) => (amount ? `${amount} ${amount === 1 ? one : many}` : '');

function needs(repo: RepoState, now: Date): string {
  return [repo.ci === 'failing' ? `en rojo${repo.since ? ` ${ago(repo.since, now)}` : ''}` : '', count(repo.prs, 'PR abierta', 'PR abiertas'), count(repo.alerts, 'alerta', 'alertas')].filter(Boolean).join(', ');
}

export default function Repos({ state }: { state: HelenState }) {
  const { send } = useTalk();
  const router = useRouter();
  const now = useNow();
  const repos = [...new Map(state.devices.toReversed().flatMap((device) => device.repos.map((repo) => [repo.url, repo] as const))).values()].sort(
    (a, b) => Number(b.ci === 'failing') - Number(a.ci === 'failing') || (b.alerts ?? 0) - (a.alerts ?? 0),
  );
  const ask = (text: string) => {
    router.push('/');
    void send({ text });
  };
  if (repos.length === 0) return <p className="empty">Aún no veo tus repositorios. Hace falta un ordenador conectado donde hayas entrado en GitHub con «gh auth login».</p>;
  return (
    <>
      <section>
        <ul className="plain">
          {repos.map((repo) => {
            const { Icon, label } = CI[repo.ci];
            const pending = needs(repo, now);
            return (
              <li key={repo.url} data-ci={repo.ci}>
                <Icon aria-label={label} />
                <span className="plain__two">
                  <a href={repo.url} target="_blank" rel="noreferrer">
                    {repo.name}
                  </a>
                  <small>{pending || 'al día'}</small>
                </span>
                {pending && (
                  <button type="button" className="chip" onClick={() => ask(`Encárgate del mantenimiento de ${repo.name}: ${pending}`)}>
                    Arreglar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" className="button button--main" onClick={() => ask('Revisa mis repositorios y dime qué hay que arreglar y quién debería hacerlo')}>
          Revisarlos todos
        </button>
      </section>
      <section>
        <h2>Cómo lo hace</h2>
        <Policy policy={state.policy} />
      </section>
    </>
  );
}
