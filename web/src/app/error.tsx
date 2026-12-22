'use client';

import { useEffect } from 'react';

import * as Sentry from '@sentry/nextjs';

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <div className="page">
      <h1>Esta página se ha roto</h1>
      <p>Lo que tenías apuntado está a salvo. Prueba otra vez.</p>
      <button type="button" className="button button--main" onClick={reset}>
        Reintentar
      </button>
    </div>
  );
}
