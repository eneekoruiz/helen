'use client';

import { useEffect } from 'react';

import * as Sentry from '@sentry/nextjs';

import { reportError } from '@/lib/client/report';
import { isStale } from '@/lib/client/version';

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Nothing is broken: this page is from before the last update. Once a minute at most, in case it is something else.
    if (isStale(error) && Date.now() - Number(sessionStorage.getItem('helen:stale')) > 60_000) {
      sessionStorage.setItem('helen:stale', String(Date.now()));
      window.location.reload();
      return;
    }
    Sentry.captureException(error);
    reportError('pantalla', error);
  }, [error]);
  return (
    <div className="page">
      <h1>Algo ha fallado, ya lo he apuntado</h1>
      <p>Lo que tenías apuntado está a salvo. Prueba otra vez.</p>
      <button type="button" className="button button--main" onClick={reset}>
        Reintentar
      </button>
      <button type="button" className="button" onClick={() => window.location.assign('/')}>
        Volver al principio
      </button>
    </div>
  );
}
