'use client';

/** Where he is, asked to his phone, and where he left the car. */
import { useCallback, useEffect, useRef, useState } from 'react';

import { MapPin, Navigation } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { Card, Car } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from './HelenProvider';

const MINUTE = 60_000;

/** Walking there, in the maps of his phone. */
export const mapsTo = ({ lat, lon }: { lat: number; lon: number }): string => `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=w`;

export const position = (): Promise<{ lat: number; lon: number; accuracy: number }> =>
  new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Este navegador no sabe dónde estás.'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: Math.round(coords.accuracy) }),
      () => reject(new Error('No me ha llegado la ubicación. Deja que la web la use y prueba otra vez.')),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });

export function HereCard({ card }: { card: Extract<Card, { kind: 'here' }> }) {
  const { act } = useData();
  const { as, name, type, at, saved } = card;
  const now = useNow();
  const [step, setStep] = useState<'waiting' | 'asking' | 'done'>('waiting');
  const [problem, setProblem] = useState('');
  const asked = useRef(false);
  const ask = useCallback(async () => {
    asked.current = true;
    setStep('asking');
    setProblem('');
    try {
      const where = await position();
      const done = await act({ action: 'here', as, ...where, ...(name ? { name } : {}), ...(type ? { type } : {}) }, undefined, setProblem);
      setStep(done ? 'done' : 'waiting');
    } catch (error) {
      setStep('waiting');
      setProblem(error instanceof Error ? error.message : 'No ha podido ser.');
    }
  }, [act, as, name, type]);
  // Only what has just been said is where he is now: an old card must not move the car to wherever he reads it.
  useEffect(() => {
    if (!saved && !asked.current && Date.now() - Date.parse(at) < 2 * MINUTE) void ask();
  }, [saved, at, ask]);

  const what = as === 'coche' ? 'el coche' : (name ?? 'el sitio');
  const late = now.getTime() - Date.parse(at) > 15 * MINUTE;
  return (
    <div className="here" role="status">
      <MapPin aria-hidden="true" />
      {saved || step === 'done' ? (
        <p>Guardado dónde está {what}.</p>
      ) : late ? (
        <p>Se ha pasado el momento de guardar {what}. Dímelo otra vez cuando estés allí.</p>
      ) : (
        <>
          <p>{problem || (step === 'asking' ? 'Buscando dónde estás…' : `Necesito tu ubicación para guardar ${what}.`)}</p>
          <button type="button" className="button button--main" disabled={step === 'asking'} onClick={() => void ask()}>
            Usar mi ubicación
          </button>
        </>
      )}
    </div>
  );
}

export function CarCard({ car }: { car: Car }) {
  const now = useNow();
  return (
    <div className="here">
      <MapPin aria-hidden="true" />
      <p>
        El coche{car.note ? `: ${car.note}` : ''} <small>{ago(car.at, now)}</small>
      </p>
      {car.lat !== undefined && (
        <a className="button button--main" href={mapsTo({ lat: car.lat, lon: car.lon! })} target="_blank" rel="noreferrer">
          <Navigation aria-hidden="true" /> Llévame al coche
        </a>
      )}
    </div>
  );
}
