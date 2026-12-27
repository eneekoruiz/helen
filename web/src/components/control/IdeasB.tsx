'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { useAsk } from '@/hooks/useAsk';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { euros } from '@/lib/ideasB';

import { useData } from '../HelenProvider';

/**
 * Ideas B in Control (lote 8): trips compared with the total with taxes, saved itinerary, savings goal with suggested cuts,
 * internet bill and tariffs, car insurance field by field, and breaking a habit.
 */
export default function IdeasB({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const ask = useAsk();
  const view = state.ideasB;
  const [kind, setKind] = useState<'hotel' | 'vuelo' | 'coche'>('hotel');
  const [to, setTo] = useState('');
  const [from, setFrom] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [tripName, setTripName] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemDay, setItemDay] = useState('');
  const [itemTime, setItemTime] = useState('');
  const [goalName, setGoalName] = useState('');
  const [goalTotal, setGoalTotal] = useState('');
  const [goalBy, setGoalBy] = useState('');
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [billText, setBillText] = useState('');
  const [policyText, setPolicyText] = useState('');
  const [habit, setHabit] = useState('');
  const [habitTimes, setHabitTimes] = useState('');
  const [habitContexts, setHabitContexts] = useState('');
  const [habitReplacement, setHabitReplacement] = useState('');

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };
  const split = (text: string) => text.split(',').map((one) => one.trim()).filter(Boolean);
  const number = (text: string) => Number(text.replace(',', '.'));
  const big = { minHeight: 52, fontSize: '1.02rem', padding: '0.65rem 1rem' } as const;

  if (!view) return null;
  return (
    <>
      <h2>Viajes: hoteles, vuelos y coche</h2>
      <p>
        <select aria-label="Qué buscar" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="hotel">Hotel</option>
          <option value="vuelo">Vuelo</option>
          <option value="coche">Coche de alquiler</option>
        </select>{' '}
        {kind === 'vuelo' ? <input aria-label="Desde dónde" placeholder="Desde" value={from} onChange={(event) => setFrom(event.target.value)} /> : null}{' '}
        <input aria-label="Dónde" placeholder="Dónde" value={to} onChange={(event) => setTo(event.target.value)} />{' '}
        <input aria-label="Día de ida o entrada" type="date" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} />{' '}
        <input aria-label="Día de vuelta o salida" type="date" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() =>
            to.trim() &&
            checkIn &&
            ask(
              `Búscame ${{ hotel: 'hotel en', vuelo: `vuelo${from.trim() ? ` desde ${from.trim()}` : ''} a`, coche: 'coche de alquiler en' }[kind]} ${to.trim()} ${checkOut ? `del ${checkIn} al ${checkOut}` : `el ${checkIn}`}: mira ofertas con su precio y su enlace, y compáramelas`,
            )
          }
        >
          Buscar y comparar
        </button>
      </p>
      {view.comparisons.map((comparison) => (
        <div key={comparison.id}>
          <h3>
            {comparison.kind} en {comparison.to}, {comparison.checkIn}
            {comparison.checkOut ? ` a ${comparison.checkOut}` : ''} · {comparison.status}
          </h3>
          {comparison.ranked.length ? (
            <ul className="failures">
              {comparison.ranked.map((offer) => (
                <li key={offer.id}>
                  <strong>{offer.name}</strong> con {offer.provider}: {offer.why}.
                  {offer.warnings.length ? <> Ojo: {offer.warnings.join('; ')}.</> : null}{' '}
                  {offer.url ? (
                    <a className="chip" style={big} href={offer.url} target="_blank" rel="noreferrer">
                      Ver la oferta
                    </a>
                  ) : null}{' '}
                  <button type="button" className="chip" onClick={() => void send({ action: 'ideasBBook', comparison: comparison.id, offer: offer.id, do: 'ya_reservada' }, 'Apuntado como reservado por ti.')}>
                    Ya reservé
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}

      <h2>Itinerario</h2>
      <p>{view.modeNote}</p>
      <p>
        <input aria-label="Nombre del viaje" placeholder="Lisboa" value={tripName} onChange={(event) => setTripName(event.target.value)} />{' '}
        <input aria-label="Primer día" type="date" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} />{' '}
        <input aria-label="Último día" type="date" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} />{' '}
        <button type="button" className="chip" onClick={() => tripName.trim() && checkIn && checkOut && void send({ action: 'ideasBItinerary', name: tripName.trim(), fromDay: checkIn, toDay: checkOut }, 'Itinerario guardado.')}>
          Crear itinerario
        </button>
      </p>
      {view.itineraries.map(({ itinerary, text, warnings }) => (
        <div key={itinerary.id}>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{text}</pre>
          {warnings.length ? <p><small>Ojo: {warnings.join('; ')}.</small></p> : null}
        </div>
      ))}
      {view.itineraries.length ? (
        <p>
          <input aria-label="Qué añadir al itinerario" placeholder="Cena en Alfama" value={itemTitle} onChange={(event) => setItemTitle(event.target.value)} />{' '}
          <input aria-label="Día" type="date" value={itemDay} onChange={(event) => setItemDay(event.target.value)} />{' '}
          <input aria-label="Hora" type="time" value={itemTime} onChange={(event) => setItemTime(event.target.value)} />{' '}
          <button
            type="button"
            className="chip"
            onClick={() => itemTitle.trim() && itemDay && void send({ action: 'ideasBItineraryItem', day: itemDay, time: itemTime || undefined, kind: 'actividad', title: itemTitle.trim() }, 'Al itinerario.')}
          >
            Añadir
          </button>
        </p>
      ) : null}

      <h2>Objetivo de ahorro</h2>
      {view.savings.map((plan) => (
        <div key={plan.goal.id}>
          <p>{plan.verdict}</p>
          {plan.missing.length ? <p><small>Falta: {plan.missing.join('; ')}.</small></p> : null}
          {plan.cuts.length ? (
            <ul className="failures">
              {plan.cuts.map((cut) => (
                <li key={cut.id}>
                  <strong>{cut.label}</strong>: {cut.why} ({cut.status}){' '}
                  <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCut', cut: cut.id, do: 'aceptada' }, 'Recorte aceptado como propuesta; no toco nada sola.')}>
                    Aceptar propuesta
                  </button>{' '}
                  <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCut', cut: cut.id, do: 'descartada' }, 'Recorte descartado.')}>
                    Descartar
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <p>
            <input
              aria-label={`Cuánto apartas para ${plan.goal.name}`}
              placeholder="50"
              inputMode="decimal"
              value={saved[plan.goal.id] ?? ''}
              onChange={(event) => setSaved({ ...saved, [plan.goal.id]: event.target.value })}
            />{' '}
            <button
              type="button"
              className="chip"
              style={big}
              onClick={() => number(saved[plan.goal.id] ?? '') > 0 && void send({ action: 'ideasBSavingsDo', goal: plan.goal.id, do: 'aportar', euros: number(saved[plan.goal.id] ?? '') }, 'Apartado apuntado.')}
            >
              He apartado esto
            </button>
          </p>
        </div>
      ))}
      <p>
        <input aria-label="Para qué ahorras" placeholder="Viaje a Japón" value={goalName} onChange={(event) => setGoalName(event.target.value)} />{' '}
        <input aria-label="Cuánto en total, en euros" placeholder="2000" inputMode="decimal" value={goalTotal} onChange={(event) => setGoalTotal(event.target.value)} />{' '}
        <input aria-label="Para cuándo" type="date" value={goalBy} onChange={(event) => setGoalBy(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() => goalName.trim() && number(goalTotal) > 0 && void send({ action: 'ideasBSavings', name: goalName.trim(), targetEuros: number(goalTotal), byDay: goalBy || undefined }, 'Objetivo creado con recortes de tu gasto real.')}
        >
          Crear objetivo
        </button>
      </p>

      <h2>Factura de internet</h2>
      {view.internet.bill ? (
        <p>
          {view.internet.bill.provider}: {euros(view.internet.bill.monthlyCents)}/mes
          {view.internet.bill.speedMbps ? `, ${view.internet.bill.speedMbps} Mb` : ''}
          {view.internet.bill.includesMobile ? `, con móvil${view.internet.bill.mobileGb ? ` de ${view.internet.bill.mobileGb} GB` : ''}` : ''}
          {view.internet.bill.permanenceUntil ? `, permanencia hasta el ${view.internet.bill.permanenceUntil}` : ''}.
        </p>
      ) : (
        <p className="empty">Sin factura guardada: pégala y leo solo lo que dice.</p>
      )}
      <textarea aria-label="Tu factura de internet" rows={5} style={{ width: '100%' }} value={billText} onChange={(event) => setBillText(event.target.value)} placeholder="Pega aquí tu factura…" />
      <p>
        <button type="button" className="chip" onClick={() => billText.trim() && void send({ action: 'ideasBInternet', text: billText }, 'Factura leída y guardada.')}>
          Leer factura
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => ask('Busca tarifas de internet mejores que la mía, con su enlace, y compáramelas con mi factura')}>
          Buscar y comparar
        </button>
      </p>
      {view.internet.ranked.length ? (
        <ul className="failures">
          {view.internet.ranked.map((offer) => (
            <li key={offer.id}>
              <strong>{offer.provider}</strong>: {offer.why}.{offer.warnings.length ? <> Ojo: {offer.warnings.join('; ')}.</> : null}{' '}
              {offer.url ? (
                <a className="chip" style={big} href={offer.url} target="_blank" rel="noreferrer">
                  Ver la tarifa
                </a>
              ) : null}{' '}
              <button type="button" className="chip" onClick={() => void send({ action: 'ideasBInternetDo', do: 'ya_cambiada', offer: offer.id }, 'Apuntado: ya cambiaste.')}>
                Ya cambié
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <h2>Seguro de coche</h2>
      {view.car.policy ? (
        <p>
          {view.car.policy.insurer}: {euros(view.car.policy.annualCents)}/año
          {view.car.policy.renewalDay ? `, renueva el ${view.car.policy.renewalDay}` : ''}.
        </p>
      ) : (
        <p className="empty">Sin póliza guardada: pégala y comparo campo a campo.</p>
      )}
      <textarea aria-label="Tu póliza de coche" rows={5} style={{ width: '100%' }} value={policyText} onChange={(event) => setPolicyText(event.target.value)} placeholder="Pega aquí tu póliza…" />
      <p>
        <button type="button" className="chip" onClick={() => policyText.trim() && void send({ action: 'ideasBCar', text: policyText }, 'Póliza leída y guardada.')}>
          Leer póliza
        </button>
      </p>
      {view.car.ranked.map((quote) => (
        <div key={quote.id}>
          <p>
            <strong>{quote.insurer}</strong>: {quote.why}.{' '}
            {quote.url ? (
              <a className="chip" style={big} href={quote.url} target="_blank" rel="noreferrer">
                Ver el presupuesto
              </a>
            ) : null}{' '}
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCarDo', do: 'ya_cambiado', quote: quote.id }, 'Apuntado: ya cambiaste.')}>
              Ya cambié
            </button>
          </p>
          <ul className="plain">
            {quote.rows.map((row) => (
              <li key={row.field}>
                {row.label}: ahora {row.current}, con {quote.insurer} {row.offer} ({row.verdict.replace('_', ' ')})
              </li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Romper un hábito</h2>
      {view.habits.map((one) => (
        <div key={one.plan.id}>
          <p>{one.text}</p>
          {one.referral ? <p><small>{one.referral}</small></p> : null}
          <p>
            <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'resistio' }, 'Día resistido, apuntado.')}>
              Hoy he resistido
            </button>{' '}
            <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'recaida' }, 'Recaída apuntada, sin castigo.')}>
              Hoy he recaído
            </button>{' '}
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'pica' }, 'Momento apuntado para el patrón.')}>
              Me pica ahora
            </button>{' '}
            <button
              type="button"
              className="chip"
              onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: one.plan.status === 'activo' ? 'pausar' : 'reanudar' }, one.plan.status === 'activo' ? 'Hábito en pausa.' : 'Hábito reanudado.')}
            >
              {one.plan.status === 'activo' ? 'Pausar' : 'Reanudar'}
            </button>
          </p>
        </div>
      ))}
      <p>
        <input aria-label="Hábito que quieres romper" placeholder="Mirar el móvil en la cama" value={habit} onChange={(event) => setHabit(event.target.value)} />{' '}
        <input aria-label="Horas en las que pica, separadas por comas" placeholder="22:30, 23:30" value={habitTimes} onChange={(event) => setHabitTimes(event.target.value)} />{' '}
        <input aria-label="Contextos, separados por comas" placeholder="en la cama, después de cenar" value={habitContexts} onChange={(event) => setHabitContexts(event.target.value)} />{' '}
        <input aria-label="Qué harás en vez de eso" placeholder="Dejo el móvil cargando fuera" value={habitReplacement} onChange={(event) => setHabitReplacement(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() =>
            habit.trim() &&
            void send(
              {
                action: 'ideasBHabit',
                habit: habit.trim(),
                triggerTimes: split(habitTimes),
                triggerContexts: split(habitContexts),
                replacement: habitReplacement.trim() || undefined,
              },
              'Hábito en marcha: te aviso antes de que pique.',
            )
          }
        >
          Empezar
        </button>
      </p>

      <h2>Lo que falta en viajes, dinero y hábitos</h2>
      <ul className="plain">
        {view.missing.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
}
