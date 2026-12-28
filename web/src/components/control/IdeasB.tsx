'use client';

import { Fragment, useState } from 'react';

import { toast } from 'sonner';

import { useAsk } from '@/hooks/useAsk';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { spoken } from '@/lib/dates';
import { capital } from '@/lib/diet';
import { euros, inDays, ITEM_STATUS, MILESTONES, sortedItems } from '@/lib/ideasB';

import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

/** What the first and last day are called, by what he looks for. */
const DAYS = { hotel: ['Entrada', 'Salida'], vuelo: ['Ida', 'Vuelta'], coche: ['Recogida', 'Devolución'] };

/** His trips, his money and his habits. */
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
  /** The habit he has just said he fell into: she asks what set it off, once and without insisting. */
  const [fell, setFell] = useState('');

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };
  const relapse = (habit: string, context?: string) => {
    setFell('');
    void send({ action: 'ideasBHabitDo', habit, do: 'recaida', ...(context ? { context } : {}) }, 'Recaída apuntada, sin castigo.');
  };
  const split = (text: string) =>
    text
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean);
  const number = (text: string) => Number(text.replace(',', '.'));

  if (!view) return null;
  return (
    <>
      <Topics title="Viajes">
        <Topic title="Hoteles, vuelos y coche" text={view.comparisons[0] ? `Lo último: ${view.comparisons[0].to}` : 'Con el precio final, tasas incluidas'}>
          <div className="asks">
            <label className="field">
              Qué buscas
              <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
                <option value="hotel">Hotel</option>
                <option value="vuelo">Vuelo</option>
                <option value="coche">Coche de alquiler</option>
              </select>
            </label>
            {kind === 'vuelo' ? (
              <label className="field">
                Desde dónde
                <input value={from} onChange={(event) => setFrom(event.target.value)} />
              </label>
            ) : null}
            <label className="field">
              Dónde
              <input value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
            <label className="field">
              {DAYS[kind][0]}
              <input type="date" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} />
            </label>
            <label className="field">
              {DAYS[kind][1]}
              <input type="date" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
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
          </div>
          {view.comparisons.map((comparison) => (
            <div key={comparison.id}>
              <h3>
                {comparison.kind.charAt(0).toUpperCase() + comparison.kind.slice(1)} en {comparison.to}, {spoken(comparison.checkIn)}
              </h3>
              {comparison.ranked.length ? (
                <ul className="failures">
                  {comparison.ranked.map((offer) => (
                    <li key={offer.id}>
                      <p>
                        <strong>{offer.name}</strong> con {offer.provider}
                        <small>
                          {offer.why}.{offer.warnings.length ? ` Ojo: ${offer.warnings.join('; ')}.` : ''}
                        </small>
                      </p>
                      <div className="chips">
                        {offer.url ? (
                          <a className="chip" href={offer.url} target="_blank" rel="noreferrer">
                            Ver la oferta
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="chip"
                          onClick={() => void send({ action: 'ideasBBook', comparison: comparison.id, offer: offer.id, do: 'ya_reservada' }, 'Apuntado como reservado por ti.')}
                        >
                          Ya reservé
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </Topic>
        <Topic title="Itinerario" text={view.itineraries[0]?.itinerary.name ?? 'Qué haces cada día'}>
          <p className="empty">{view.modeNote}</p>
          <div className="asks">
            <label className="field">
              Viaje
              <input placeholder="Lisboa" value={tripName} onChange={(event) => setTripName(event.target.value)} />
            </label>
            <label className="field">
              Primer día
              <input type="date" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} />
            </label>
            <label className="field">
              Último día
              <input type="date" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() => tripName.trim() && checkIn && checkOut && void send({ action: 'ideasBItinerary', name: tripName.trim(), fromDay: checkIn, toDay: checkOut }, 'Itinerario guardado.')}
            >
              Crear itinerario
            </button>
          </div>
          {view.itineraries.map(({ itinerary, warnings }) => (
            <div key={itinerary.id}>
              <h3>{itinerary.name}</h3>
              <p className="empty">
                Del {spoken(itinerary.fromDay)} al {spoken(itinerary.toDay)}
              </p>
              <ul className="plain">
                {sortedItems(itinerary)
                  .filter(({ status }) => status !== 'cancelado')
                  .map((item) => (
                    <li key={item.id}>
                      <span className="plain__two">
                        {item.title}
                        <small>{[spoken(item.day), item.time, item.place, item.detail, ITEM_STATUS[item.status]].filter(Boolean).join(', ')}</small>
                      </span>
                    </li>
                  ))}
              </ul>
              {warnings.length ? <p className="error">Ojo: {warnings.join('; ')}.</p> : null}
            </div>
          ))}
          {view.itineraries.length ? (
            <div className="asks">
              <label className="field">
                Qué añades
                <input placeholder="Cena en Alfama" value={itemTitle} onChange={(event) => setItemTitle(event.target.value)} />
              </label>
              <label className="field">
                Día
                <input type="date" value={itemDay} onChange={(event) => setItemDay(event.target.value)} />
              </label>
              <label className="field">
                Hora
                <input type="time" value={itemTime} onChange={(event) => setItemTime(event.target.value)} />
              </label>
              <button
                type="button"
                className="chip"
                onClick={() =>
                  itemTitle.trim() && itemDay && void send({ action: 'ideasBItineraryItem', day: itemDay, time: itemTime || undefined, kind: 'actividad', title: itemTitle.trim() }, 'Al itinerario.')
                }
              >
                Añadir
              </button>
            </div>
          ) : null}
        </Topic>
      </Topics>
      <Topics title="Dinero y hábitos">
        <Topic title="Ahorrar para algo" text={view.savings[0]?.goal.name ?? 'Con recortes de tu gasto real'}>
          {view.savings.map((plan) => (
            <div key={plan.goal.id}>
              <p>{plan.verdict}</p>
              {plan.missing.length ? <p className="empty">Me falta saber: {plan.missing.join('; ')}.</p> : null}
              {plan.cuts.length ? (
                <ul className="failures">
                  {plan.cuts.map((cut) => (
                    <li key={cut.id}>
                      <p>
                        <strong>{cut.label}</strong>
                        <small>{cut.why}</small>
                      </p>
                      <div className="chips">
                        <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCut', cut: cut.id, do: 'aceptada' }, 'Recorte aceptado como propuesta; no toco nada sola.')}>
                          Me vale
                        </button>
                        <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCut', cut: cut.id, do: 'descartada' }, 'Recorte descartado.')}>
                          Descartar
                        </button>
                      </div>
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
                />
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    number(saved[plan.goal.id] ?? '') > 0 && void send({ action: 'ideasBSavingsDo', goal: plan.goal.id, do: 'aportar', euros: number(saved[plan.goal.id] ?? '') }, 'Apartado apuntado.')
                  }
                >
                  He apartado esto
                </button>
              </p>
            </div>
          ))}
          <div className="asks">
            <label className="field">
              Para qué ahorras
              <input placeholder="Viaje a Japón" value={goalName} onChange={(event) => setGoalName(event.target.value)} />
            </label>
            <label className="field">
              Cuánto en total
              <input placeholder="2000" inputMode="decimal" value={goalTotal} onChange={(event) => setGoalTotal(event.target.value)} />
            </label>
            <label className="field">
              Para cuándo
              <input type="date" value={goalBy} onChange={(event) => setGoalBy(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() =>
                goalName.trim() &&
                number(goalTotal) > 0 &&
                void send({ action: 'ideasBSavings', name: goalName.trim(), targetEuros: number(goalTotal), byDay: goalBy || undefined }, 'Objetivo creado con recortes de tu gasto real.')
              }
            >
              Crear objetivo
            </button>
          </div>
        </Topic>
        <Topic title="Internet en casa" text={view.internet.bill ? `${view.internet.bill.provider}, ${euros(view.internet.bill.monthlyCents)} al mes` : 'Compara tu factura'}>
          {view.internet.bill ? (
            <p>
              {view.internet.bill.provider}: {euros(view.internet.bill.monthlyCents)}/mes
              {view.internet.bill.speedMbps ? `, ${view.internet.bill.speedMbps} Mb` : ''}
              {view.internet.bill.includesMobile ? `, con móvil${view.internet.bill.mobileGb ? ` de ${view.internet.bill.mobileGb} GB` : ''}` : ''}
              {view.internet.bill.permanenceUntil ? `, permanencia hasta el ${spoken(view.internet.bill.permanenceUntil)}` : ''}.
            </p>
          ) : (
            <p className="empty">Pega tu factura y la comparo con otras tarifas.</p>
          )}
          <p>
            <textarea aria-label="Tu factura de internet" rows={5} value={billText} onChange={(event) => setBillText(event.target.value)} placeholder="Pega aquí tu factura…" />
          </p>
          <p>
            <button type="button" className="chip" onClick={() => billText.trim() && void send({ action: 'ideasBInternet', text: billText }, 'Factura leída y guardada.')}>
              Leer factura
            </button>
            <button type="button" className="chip" onClick={() => ask('Busca tarifas de internet mejores que la mía, con su enlace, y compáramelas con mi factura')}>
              Buscar y comparar
            </button>
          </p>
          {view.internet.ranked.length ? (
            <ul className="failures">
              {view.internet.ranked.map((offer) => (
                <li key={offer.id}>
                  <p>
                    <strong>{offer.provider}</strong>
                    <small>
                      {offer.why}.{offer.warnings.length ? ` Ojo: ${offer.warnings.join('; ')}.` : ''}
                    </small>
                  </p>
                  <div className="chips">
                    {offer.url ? (
                      <a className="chip" href={offer.url} target="_blank" rel="noreferrer">
                        Ver la tarifa
                      </a>
                    ) : null}
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasBInternetDo', do: 'ya_cambiada', offer: offer.id }, 'Apuntado: ya cambiaste.')}>
                      Ya cambié
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </Topic>
        <Topic title="Seguro del coche" text={view.car.policy ? `${view.car.policy.insurer}, ${euros(view.car.policy.annualCents)} al año` : 'Compara tu póliza'}>
          {view.car.policy ? (
            <p>
              {view.car.policy.insurer}: {euros(view.car.policy.annualCents)}/año
              {view.car.policy.renewalDay ? `, se renueva el ${spoken(view.car.policy.renewalDay)}` : ''}.
            </p>
          ) : (
            <p className="empty">Pega tu póliza y la comparo, cobertura a cobertura, con los presupuestos que me des.</p>
          )}
          <p>
            <textarea aria-label="Tu póliza de coche" rows={5} value={policyText} onChange={(event) => setPolicyText(event.target.value)} placeholder="Pega aquí tu póliza…" />
          </p>
          <p>
            <button type="button" className="chip" onClick={() => policyText.trim() && void send({ action: 'ideasBCar', text: policyText }, 'Póliza leída y guardada.')}>
              Leer póliza
            </button>
          </p>
          {view.car.ranked.map((quote) => (
            <div key={quote.id}>
              <p>
                <strong>{quote.insurer}</strong>: {quote.why}.
              </p>
              <p>
                {quote.url ? (
                  <a className="chip" href={quote.url} target="_blank" rel="noreferrer">
                    Ver el presupuesto
                  </a>
                ) : null}
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCarDo', do: 'ya_cambiado', quote: quote.id }, 'Apuntado: ya cambiaste.')}>
                  Ya cambié
                </button>
              </p>
              <ul className="plain">
                {quote.rows.map((row) => (
                  <li key={row.field}>
                    <span className="plain__two">
                      {row.label}
                      <small>
                        Ahora {row.current}, con {quote.insurer} {row.offer}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Topic>
        <Topic title="Dejar un hábito" text={view.habits.map(({ plan, clean }) => `${capital(plan.habit)}, ${inDays(clean)}`).join('; ') || 'Te aviso antes de que pique'}>
          {view.habits.map((one) => (
            <Fragment key={one.plan.id}>
              <h3>{capital(one.plan.habit)}</h3>
              <div className="fill">
                <span>{one.clean ? `Llevas ${inDays(one.clean)} sin recaídas apuntadas` : 'La cuenta empieza hoy'}</span>
                {one.next && (
                  <div className="fill__track" role="meter" aria-label="Hasta la siguiente marca" aria-valuemin={0} aria-valuemax={one.next} aria-valuenow={one.clean} aria-valuetext={`${one.clean} de ${inDays(one.next)}`}>
                    <span className="fill__bar" style={{ width: `${(one.clean / one.next) * 100}%` }} />
                  </div>
                )}
                <small>
                  {one.next && `Lo siguiente, ${MILESTONES[one.next]!.toLowerCase()}.`}
                  {one.best > one.clean && ` Tu mejor marca, ${inDays(one.best)}.`}
                </small>
              </div>
              <p>{one.plan.ifThen}</p>
              {one.nextTrigger && <p className="empty">Te aviso a las {one.nextTrigger.warnAt}, antes de que pique.</p>}
              {one.referral ? <p className="empty">{one.referral}</p> : null}
              <div className="chips">
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'resistio' }, 'Día resistido, apuntado.')}>
                  Hoy he resistido
                </button>
                <button type="button" className="chip" aria-expanded={fell === one.plan.id} onClick={() => setFell(fell === one.plan.id ? '' : one.plan.id)}>
                  Hoy he recaído
                </button>
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'pica' }, 'Momento apuntado para el patrón.')}>
                  Me pica ahora
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    void send(
                      { action: 'ideasBHabitDo', habit: one.plan.id, do: one.plan.status === 'activo' ? 'pausar' : 'reanudar' },
                      one.plan.status === 'activo' ? 'Hábito en pausa.' : 'Hábito reanudado.',
                    )
                  }
                >
                  {one.plan.status === 'activo' ? 'Pausar' : 'Reanudar'}
                </button>
              </div>
              {fell === one.plan.id && (
                <>
                  <p id="why">¿Qué lo provocó?</p>
                  <div className="chips" role="group" aria-labelledby="why">
                    {[...new Set([...one.plan.triggerContexts, 'Estrés', 'Aburrimiento', 'Estaba con gente', 'Tenía ganas'])].map((why) => (
                      <button key={why} type="button" className="chip" onClick={() => relapse(one.plan.id, why)}>
                        {why}
                      </button>
                    ))}
                    <button type="button" className="chip" onClick={() => relapse(one.plan.id)}>
                      No lo sé
                    </button>
                  </div>
                </>
              )}
            </Fragment>
          ))}
          {view.habits.length > 0 && <h3>Otro hábito</h3>}
          <div className="asks">
            <label className="field">
              Qué quieres dejar
              <input placeholder="Mirar el móvil en la cama" value={habit} onChange={(event) => setHabit(event.target.value)} />
            </label>
            <label className="field">
              A qué horas te pica
              <input placeholder="22:30, 23:30" value={habitTimes} onChange={(event) => setHabitTimes(event.target.value)} />
            </label>
            <label className="field">
              Dónde o cuándo te pasa
              <input placeholder="En la cama, después de cenar" value={habitContexts} onChange={(event) => setHabitContexts(event.target.value)} />
            </label>
            <label className="field">
              Qué harás en su lugar
              <input placeholder="Dejo el móvil cargando fuera" value={habitReplacement} onChange={(event) => setHabitReplacement(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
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
          </div>
        </Topic>
      </Topics>
    </>
  );
}
