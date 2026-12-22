'use client';

import { useEffect } from 'react';

import * as Sentry from '@sentry/nextjs';

import './globals.css';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="es">
      <body>
        <title>Helen</title>
        <main className="page">
          <h1>Helen se ha caído</h1>
          <p>Lo que tenías apuntado está a salvo. Prueba otra vez.</p>
          <button type="button" className="button button--main" onClick={reset}>
            Reintentar
          </button>
        </main>
      </body>
    </html>
  );
}
