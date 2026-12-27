'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { spoken } from '@/lib/dates';
import { euros, flightWatchText, ITEM_STATUS, sortedItems } from '@/lib/ideasB';

/** What the first and last day are called, by what he looks for. */
const DAYS = { hotel: ['Entrada', 'Salida'], vuelo: ['Ida', 'Vuelta'], coche: ['Recogida', 'Devolución'] };

import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

/**
 * His trips, his money and his habits. Booking and switching wait for his yes: nothing here pays, books,
 * switches or cancels by herself.
 */
export default function IdeasB({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const view = state.ideasB;
  const [kind, setKind] = useState<'hotel' | 'vuelo' | 'coche'>('hotel');
  const [to, setTo] = useState('');
  const [from, setFrom] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [tripName, setTripName] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemDay, setItemDay] = useState('');
  const [itemTime, setItemTime] = useState('');
  const [flightCode, setFlightCode] = useState('');
  const [flightDay, setFlightDay] = useState('');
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
  const split = (text: string) =>
    text
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean);
  const number = (text: string) => Number(text.replace(',', '.'));

  if (!view) return null;
  const watched = view.flightWatches.filter(({ done }) => !done).length;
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
                void send(
                  { action: 'ideasBTravelSearch', kind, to: to.trim(), from: from.trim() || undefined, checkIn, checkOut: checkOut || undefined },
                  'En la cola de Helen: traerá ofertas con el total con tasas. No reserva nada.',
                )
              }
            >
              Buscar con Helen
            </button>
          </div>
          <div className="asks">
            <label className="field">
              Web donde buscar
              <input value={sourceName} onChange={(event) => setSourceName(event.target.value)} />
            </label>
            <label className="field">
              Dirección de su buscador
              <input placeholder="https://viajes.example/buscar?q={q}" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() => sourceName.trim() && void send({ action: 'ideasBTravelSource', name: sourceName.trim(), kind: 'todo', searchUrl: sourceUrl.trim() || undefined }, 'Fuente guardada.')}
            >
              Guardar fuente
            </button>
          </div>
          {view.sources.length ? (
            <p>
              <small>Fuentes: {view.sources.map(({ name }) => name).join(', ')}.</small>
            </p>
          ) : (
            <p className="empty">Busco donde me digas, y siempre con el precio final.</p>
          )}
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
                        <button
                          type="button"
                          className="chip"
                          onClick={() => void send({ action: 'ideasBBook', comparison: comparison.id, offer: offer.id, do: 'helen' }, 'Reserva en la cola de Helen; parará antes de pagar.')}
                        >
                          Reservar con Helen
                        </button>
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
              ) : (
                <p className="empty">Esperando ofertas de Helen.</p>
              )}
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
        <Topic title="Vuelos que vigilo" text={watched === 0 ? 'Te aviso si hay cambios' : watched === 1 ? 'Uno' : `${watched}`}>
          {view.flightWatches.filter(({ done }) => !done).length ? (
            <ul className="plain">
              {view.flightWatches
                .filter(({ done }) => !done)
                .map((watch) => (
                  <li key={watch.id}>
                    <span className="plain__two">{flightWatchText(watch)}</span>
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasBFlightDo', code: watch.code, do: 'revisar' }, 'Revisión en la cola de Helen.')}>
                      Revisar
                    </button>
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasBFlightDo', code: watch.code, do: 'cerrar' }, 'Dejo de vigilarlo.')}>
                      Dejar de vigilar
                    </button>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="empty">Dame el código y te aviso si cambia algo.</p>
          )}
          <div className="asks">
            <label className="field">
              Código del vuelo
              <input placeholder="IB3456" value={flightCode} onChange={(event) => setFlightCode(event.target.value)} />
            </label>
            <label className="field">
              Día
              <input type="date" value={flightDay} onChange={(event) => setFlightDay(event.target.value)} />
            </label>
            <button type="button" className="chip" onClick={() => flightCode.trim() && flightDay && void send({ action: 'ideasBFlight', code: flightCode.trim(), day: flightDay }, 'Vuelo vigilado.')}>
              Vigilar vuelo
            </button>
          </div>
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
            <p className="empty">Pega tu factura y busco una tarifa igual o mejor.</p>
          )}
          <p>
            <textarea aria-label="Tu factura de internet" rows={5} value={billText} onChange={(event) => setBillText(event.target.value)} placeholder="Pega aquí tu factura…" />
          </p>
          <p>
            <button type="button" className="chip" onClick={() => billText.trim() && void send({ action: 'ideasBInternet', text: billText }, 'Factura leída y guardada.')}>
              Leer factura
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasBInternetDo', do: 'buscar' }, 'En la cola de Helen: buscará tarifas igual o mejores.')}>
              Buscar mejor tarifa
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
                    <button
                      type="button"
                      className="chip"
                      onClick={() => void send({ action: 'ideasBInternetDo', do: 'cambiar_helen', offer: offer.id }, 'Cambio en la cola de Helen; parará antes de contratar.')}
                    >
                      Cambiar con Helen
                    </button>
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
            <p className="empty">Pega tu póliza y busco la misma cobertura por menos.</p>
          )}
          <p>
            <textarea aria-label="Tu póliza de coche" rows={5} value={policyText} onChange={(event) => setPolicyText(event.target.value)} placeholder="Pega aquí tu póliza…" />
          </p>
          <p>
            <button type="button" className="chip" onClick={() => policyText.trim() && void send({ action: 'ideasBCar', text: policyText }, 'Póliza leída y guardada.')}>
              Leer póliza
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasBCarDo', do: 'buscar' }, 'En la cola de Helen: misma cobertura por menos.')}>
              Misma cobertura por menos
            </button>
          </p>
          {view.car.ranked.map((quote) => (
            <div key={quote.id}>
              <p>
                <strong>{quote.insurer}</strong>: {quote.why}.
              </p>
              <p>
                <button
                  type="button"
                  className="chip"
                  onClick={() => void send({ action: 'ideasBCarDo', do: 'cambiar_helen', quote: quote.id }, 'Cambio en la cola de Helen; parará antes de contratar o cancelar.')}
                >
                  Cambiar con Helen
                </button>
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
        <Topic title="Dejar un hábito" text={view.habits[0]?.plan.habit ?? 'Te aviso antes de que pique'}>
          {view.habits.map((one) => (
            <div key={one.plan.id}>
              <p>{one.text}</p>
              {one.referral ? <p className="empty">{one.referral}</p> : null}
              <p>
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'resistio' }, 'Día resistido, apuntado.')}>
                  Hoy he resistido
                </button>
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasBHabitDo', habit: one.plan.id, do: 'recaida' }, 'Recaída apuntada, sin castigo.')}>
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
              </p>
            </div>
          ))}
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
