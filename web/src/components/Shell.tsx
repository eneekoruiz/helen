'use client';

import { useEffect, type ReactNode } from 'react';

import { usePathname } from 'next/navigation';

import { Toaster } from 'sonner';

import Bell from './Bell';
import { HelenProvider, useData } from './HelenProvider';
import Login from './Login';
import Nav from './Nav';
import Recordatorios from './Recordatorios';

/** The iPhone does not shrink the page when the keyboard opens: follow the part that is really visible. */
function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const fit = () => {
      if (view.scale > 1.05) return; // he is zooming in, not typing
      root.style.setProperty('--visible', `${view.height}px`);
      root.toggleAttribute('data-keyboard', window.innerHeight - view.height > 120);
      window.scrollTo(0, 0);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);
}

function Frame({ children }: { children: ReactNode }) {
  const { session, state, offline, refresh } = useData();
  const path = usePathname();
  useVisibleHeight();
  // Google reads that page without a session.
  const out = session !== null && !session.signedIn && !session.demo && path !== '/privacidad';

  return (
    <div className="shell" data-out={out || undefined}>
      <main className="view" data-page={path.slice(1) || 'helen'}>
        {session?.demo && <p className="notice">Modo de prueba, con datos inventados.</p>}
        {offline && state && !out && (
          <p className="notice" role="status">
            {offline}{' '}
            <button type="button" className="link" onClick={() => void refresh()}>
              Reintentar
            </button>
          </p>
        )}
        {out ? <Login /> : children}
      </main>
      {!out && <Nav />}
      <Bell />
    </div>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <HelenProvider>
      <Recordatorios>
        <Frame>{children}</Frame>
      </Recordatorios>
      <Toaster position="top-center" theme="system" toastOptions={{ className: 'toast' }} />
    </HelenProvider>
  );
}
