import type { ReactNode } from 'react';

import { ChevronDown } from 'lucide-react';

/** Things of the same kind, one line each. */
export function Topics({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="topics">{children}</div>
    </section>
  );
}

/** One of them: how it is, how much of it waits for him, and what can be done once it is opened. */
export default function Topic({ title, text, n, mark, children }: { title: string; text?: string; n?: number; mark?: ReactNode; children: ReactNode }) {
  return (
    <details className="topic">
      <summary>
        <span>
          {title}
          {text && <small>{text}</small>}
        </span>
        {n ? (
          <b className="count">
            {n}
            <span className="sr"> por decidir</span>
          </b>
        ) : null}
        {mark}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="topic__body">{children}</div>
    </details>
  );
}
