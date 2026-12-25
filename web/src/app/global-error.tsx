'use client';

import { useEffect } from 'react';

import * as Sentry from '@sentry/nextjs';

import { reportError } from '@/lib/client/report';

import './globals.css';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
    reportError('pantalla', error);
  }, [error]);
  return (
    <html lang="es">
      <body>
        <title>Helen</title>
        <main className="page">
          <h1>Algo ha fallado, ya lo he apuntado</h1>
          <p>Lo que tenías apuntado está a salvo. Prueba otra vez.</p>
          <button type="button" className="button button--main" onClick={reset}>
            Reintentar
          </button>
          <button type="button" className="button" onClick={() => window.location.assign('/')}>
            Volver al principio
          </button>
        </main>
      </body>
    </html>
  );
}
