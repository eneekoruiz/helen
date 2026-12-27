'use client';

import { useEffect, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';

import Link from 'next/link';

import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';

export interface Part {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** The colour it is found by in the list. */
  tint: string;
  /** How it is, in one line, to know it without opening it. */
  text?: string;
  /** How many things wait for him. */
  n?: number;
  /** It has a page of its own. */
  href?: string;
  /** What else in the address opens it. */
  has?: readonly string[];
}

/** The part goes in the address: the gesture to go back closes it, and a notice can open it. */
const MOVES = ['hashchange', 'popstate'];
function onMove(tell: () => void): () => void {
  // The router moves without telling anybody. Where there is no `navigation`, the other two are most of it.
  const { navigation } = window as { navigation?: EventTarget };
  navigation?.addEventListener('currententrychange', tell);
  for (const move of MOVES) window.addEventListener(move, tell);
  return () => {
    navigation?.removeEventListener('currententrychange', tell);
    for (const move of MOVES) window.removeEventListener(move, tell);
  };
}
const where = () => window.location.hash.slice(1);

/** A list that already says how each part is, and the part he opens. On a wide screen, both at once. */
export default function Sections({ title, tools, groups, children }: { title: string; tools?: ReactNode; groups: ReadonlyArray<{ title: string; parts: Part[] }>; children(id: string): ReactNode }) {
  const hash = useSyncExternalStore(onMove, where, () => '');
  const parts = groups.flatMap((group) => group.parts).filter(({ href }) => !href);
  const name = hash.split('=')[0]!;
  const chosen = parts.find(({ id, has }) => id === name || has?.includes(name))?.id;
  const shown = parts.find(({ id }) => id === chosen) ?? parts[0]!;
  // To the start of the part, or to the line of it that was asked for, open.
  useEffect(() => {
    const line = chosen && hash !== chosen ? document.getElementById(hash) : null;
    line?.setAttribute('open', '');
    if (line) line.scrollIntoView();
    else document.querySelector('.view')?.scrollTo(0, 0);
  }, [chosen, hash]);

  return (
    <div className="page control" data-open={chosen ? '' : undefined}>
      <div className="control__index">
        <div className="headed">
          <h1>{title}</h1>
          {tools}
        </div>
        <nav aria-label={`Apartados de ${title}`}>
          {groups.map((group) => (
            <section key={group.title}>
              <h2>{group.title}</h2>
              <ul>
                {group.parts.map(({ id, label, Icon, tint, text, n, href }) => {
                  const To = href ? Link : 'a';
                  return (
                    <li key={id}>
                      <To href={href ?? `#${id}`} aria-current={id === chosen ? 'true' : undefined} data-shown={id === shown.id || undefined} style={{ '--tint': tint } as CSSProperties}>
                        <Icon aria-hidden="true" />
                        <span>
                          {label}
                          {text && <small>{text}</small>}
                        </span>
                        {n ? (
                          <b>
                            {n}
                            <span className="sr"> por atender</span>
                          </b>
                        ) : null}
                        <ChevronRight aria-hidden="true" />
                      </To>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>
      </div>
      <div className="control__section">
        <a className="control__back" href="#">
          <ChevronLeft aria-hidden="true" /> <span className="sr">Volver a </span>
          {title}
        </a>
        <h1 className="control__title">{shown.label}</h1>
        <div className="panel" key={shown.id}>
          {children(shown.id)}
        </div>
      </div>
    </div>
  );
}
