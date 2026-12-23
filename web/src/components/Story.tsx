'use client';

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';

import type { Recap, RecapPage } from '@/lib/contract';

import { useData } from './HelenProvider';

/** The three papers she writes on, one after another. */
const lookOf = (index: number) => ['pencil', 'ink', 'paper'][index % 3]!;

function Page({ page, look, now }: { page: RecapPage; look: string; now: boolean }) {
  const most = Math.max(...(page.bars ?? []).map(({ value }) => value), 1);
  const many = (page.bars?.length ?? 0) > 12;
  return (
    <section className="story__page" data-look={look} data-now={now || undefined}>
      <h2 style={{ '--chars': page.big.length } as CSSProperties}>
        <span className="story__big">
          {page.big}
          {/* What she would do with the pencil on seeing it. */}
          <svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true">
            <path d="M3 9C40 3 74 4 104 7s62 4 93-3" />
          </svg>
        </span>{' '}
        <span className="story__is">{page.is}</span>
      </h2>
      {page.text && <p>{page.text}</p>}
      {page.items && (
        <ul>
          {page.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {page.bars && (
        <ol className="story__bars" data-many={many || undefined}>
          {page.bars.map(({ name, value, says }, index) => (
            <li key={index} data-top={(value === most && value > 0) || undefined}>
              <span className="sr">{says}</span>
              <i style={{ '--tall': value / most } as CSSProperties} aria-hidden="true" />
              <span aria-hidden="true">{many && index % 7 ? '' : name}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** His recap, one thing per page: he turns them with his finger, with a tap on either side or with the arrows. */
export default function Story() {
  const { act, state, session } = useData();
  const router = useRouter();
  const id = useParams<{ id?: string[] }>().id?.[0] ?? String(new Date().getFullYear());
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [recap, setRecap] = useState<Recap | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const ready = Boolean(state && session);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // The arrows work from the start.
    strip.current?.focus();
  }, []);
  useEffect(() => {
    if (!ready) return;
    setFailed(false);
    void act({ action: 'recap', id }).then((done) => {
      strip.current?.scrollTo({ left: 0, behavior: 'instant' });
      if (done?.recap) setRecap(done.recap);
      else setFailed(true);
    });
  }, [ready, id, act]);

  const count = recap ? recap.pages.length + 2 : 1;
  const turn = (way: 1 | -1) => strip.current?.scrollTo({ left: Math.min(count - 1, Math.max(0, at + way)) * strip.current.clientWidth });
  const tap = ({ target, clientX }: MouseEvent) => {
    if (!(target as Element).closest('a, button')) turn(clientX < window.innerWidth / 3 ? -1 : 1);
  };
  const key = (event: KeyboardEvent) => {
    const way = { ArrowRight: 1, ' ': 1, ArrowLeft: -1 }[event.key];
    if (!way || (event.key === ' ' && (event.target as Element).closest('a, button'))) return;
    event.preventDefault();
    turn(way as 1 | -1);
  };
  const close = () => router.replace('/');

  return (
    <dialog ref={dialog} className="story" data-look={lookOf(at)} aria-label={recap?.title ?? 'Tu repaso'} onClose={close} onKeyDown={key}>
      <ol className="story__marks" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} data-on={index <= at || undefined} />
        ))}
      </ol>
      <button type="button" className="icon story__close" aria-label="Cerrar" onClick={() => dialog.current?.close()}>
        <X aria-hidden="true" />
      </button>
      <div ref={strip} className="story__strip" tabIndex={-1} onClick={tap} onScroll={({ currentTarget: box }) => setAt(Math.round(box.scrollLeft / box.clientWidth))}>
        <section className="story__page story__page--cover" data-look={lookOf(0)}>
          <h1>{recap?.title ?? (failed ? 'No se puede abrir' : 'Un momento')}</h1>
          <p>{recap ? recap.when : failed ? 'Prueba otra vez dentro de un rato.' : 'Estoy juntando lo que has hecho.'}</p>
          {recap && recap.pages.length > 0 && <p className="story__hint">Toca para pasar</p>}
          <img src="/helen/poster.webp" alt="" width={667} height={1564} />
        </section>
        {recap?.pages.map((page, index) => (
          <Page key={`${recap.id} ${index}`} page={page} look={lookOf(index + 1)} now={at === index + 1} />
        ))}
        {recap && (
          <section className="story__page story__page--end" data-look={lookOf(count - 1)}>
            <h2>{recap.pages.length ? 'Y eso es todo.' : 'Aquí no hay nada apuntado.'}</h2>
            <p>{recap.pages.length ? 'Cuando quieras otro, pídemelo.' : 'Ve contándome lo que haces y la próxima vez habrá qué contar.'}</p>
            {recap.others.map(({ id: other, title }) => (
              <Link key={other} className="button" href={`/repaso/${other}`} replace>
                {title}
              </Link>
            ))}
            <button type="button" className="button button--main" onClick={() => dialog.current?.close()}>
              Cerrar
            </button>
          </section>
        )}
      </div>
      {at > 0 && (
        <button type="button" className="icon story__turn" data-way="back" aria-label="Anterior" onClick={() => turn(-1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
      )}
      {at < count - 1 && (
        <button type="button" className="icon story__turn" data-way="on" aria-label="Siguiente" onClick={() => turn(1)}>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
    </dialog>
  );
}
