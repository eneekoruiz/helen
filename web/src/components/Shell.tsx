'use client';

import { useEffect, type ReactNode } from 'react';

import { usePathname } from 'next/navigation';

import { Toaster } from 'sonner';

import { useFreshPage } from '@/hooks/useFreshPage';
import { reportError } from '@/lib/client/report';

import Bell from './Bell';
import { HelenProvider, useData, useTalk } from './HelenProvider';
import Locked from './Locked';
import Login from './Login';
import { InStep } from './MobileApp';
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

/** What breaks here the server would never know. */
function useErrorReports() {
  useEffect(() => {
    const threw = (event: ErrorEvent) => reportError('pantalla', event.error ?? event.message);
    const rejected = (event: PromiseRejectionEvent) => reportError('pantalla', event.reason);
    window.addEventListener('error', threw);
    window.addEventListener('unhandledrejection', rejected);
    return () => {
      window.removeEventListener('error', threw);
      window.removeEventListener('unhandledrejection', rejected);
    };
  }, []);
}

function Frame({ children }: { children: ReactNode }) {
  const { session, state, offline, refresh, secrets } = useData();
  const { phase, open, files } = useTalk();
  const path = usePathname();
  useVisibleHeight();
  useErrorReports();
  useFreshPage(() => phase !== 'idle' || open || files.length > 0 || secrets.current.size > 0);
  // Google reads that page without a session.
  const inside = path !== '/privacidad';
  const out = inside && session !== null && !session.signedIn && !session.demo;
  const locked = inside && session?.signedIn ? session.locked : undefined;

  return (
    <div className="shell" data-out={out || Boolean(locked) || undefined}>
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
        {state?.away && !offline && !out && (
          <p className="notice" role="status">
            {state.away}
          </p>
        )}
        {out ? <Login /> : locked ? <Locked key={locked} why={locked} /> : children}
      </main>
      {!out && !locked && path !== '/tablet' && path !== '/permiso' && <Nav />}
      <Bell />
      <InStep blue={path === '/' || out || Boolean(locked)} />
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
