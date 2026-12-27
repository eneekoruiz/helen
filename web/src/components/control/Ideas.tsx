'use client';

import { useState } from 'react';

import { ChevronDown, Printer } from 'lucide-react';
import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { spoken } from '@/lib/dates';
import { capital } from '@/lib/diet';
import { euros, forgotten } from '@/lib/ideas';

import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';
import IdeasB from './IdeasB';
import IdeasC from './IdeasC';

/**
 * What she can look into for him: his day, his shopping, his trips, his money and what is only for fun.
 * Cancelling, buying and claiming wait for his yes; nothing here pays, cancels or claims by herself.
 */
export default function Ideas({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const view = state.ideas;
  const [search, setSearch] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [colors, setColors] = useState('');
  const [styles, setStyles] = useState('');
  const [garment, setGarment] = useState('');
  const [garmentKind, setGarmentKind] = useState<'arriba' | 'abajo' | 'calzado' | 'abrigo' | 'accesorio' | 'vestido'>('arriba');
  const [garmentColor, setGarmentColor] = useState('');
  const [watchWhat, setWatchWhat] = useState('');
  const [watchShop, setWatchShop] = useState('');
  const [watchPaid, setWatchPaid] = useState('');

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

  if (!view) return <p className="empty">Sin datos de Ideas todavía.</p>;

  const important = view.triage.important.length;
  const missing = [...view.missing, ...(state.ideasB?.missing ?? []), ...(state.ideasC?.missing ?? [])];

  return (
    <>
      <Topics title="Hoy">
        <Topic title="El periódico de hoy" text={'Lo tuyo y las noticias, para leer o imprimir'}>
          <div className="newspaper">
            <h3>{view.newspaper.title}</h3>
            {view.newspaper.sections.map(({ title, lines }) => (
              <div key={title}>
                <h4>{title}</h4>
                <ul>
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p>
            <button type="button" className="chip" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Imprimirlo
            </button>
          </p>
        </Topic>
        <Topic title="El plan de hoy" text={important ? (important === 1 ? 'Un correo importante' : `${important} correos importantes`) : 'Sin correos importantes'} n={important}>
          {view.triage.important.length ? (
            <ul className="plain">
              {view.triage.important.map(({ matter, why }) => (
                <li key={matter.id}>
                  <strong>{matter.who}:</strong> {matter.what} <small>({why})</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Nada importante. {view.triage.waitingCount === 1 ? 'Uno puede' : `${view.triage.waitingCount} pueden`} esperar.</p>
          )}
          {view.plan.blocks
            .filter(({ title }) => title !== 'Correo importante')
            .map(({ title, lines }) => (
              <div key={title}>
                <h3>{title}</h3>
                <ul className="plain">
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
        </Topic>
      </Topics>
      <Topics title="Compras">
        <Topic
          title="Suscripciones"
          text={view.subscriptions.length ? `${euros(view.subscriptionsYearCents)} al año entre ${view.subscriptions.length === 1 ? 'una' : view.subscriptions.length}` : 'Ninguna a la vista'}
          n={view.subscriptions.filter(forgotten).length}
        >
          {view.subscriptions.length ? (
            <ul className="failures">
              {view.subscriptions.map((one) => (
                <li key={one.id}>
                  <p>
                    <strong>{one.who}</strong>
                    {one.annualCents
                      ? `, ${euros(one.annualCents)} al año`
                      : one.cents !== undefined
                        ? `, ${euros(one.cents)}${one.period === 'desconocido' ? '' : ` ${one.period === 'semana' ? 'a la semana' : one.period === 'mes' ? 'al mes' : 'al año'}`}`
                        : ''}
                    <small>
                      {[one.nextDue ? `Se renueva el ${spoken(one.nextDue)}` : '', ...one.signals.filter((signal) => !signal.startsWith('se renueva')).map(capital)].filter(Boolean).join('. ') ||
                        one.sources.join(', ')}
                    </small>
                  </p>
                  {one.status !== 'cancelada_por_el' ? (
                    <p>
                      <button type="button" className="chip" onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'queda' }, `${one.who} se queda.`)}>
                        Se queda
                      </button>
                      <button
                        type="button"
                        className="chip"
                        onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'cancelar_helen' }, `Cancelación de ${one.who} en la cola de Helen.`)}
                      >
                        Cancelar con Helen
                      </button>
                      {one.link ? (
                        <a className="chip" href={one.link} target="_blank" rel="noreferrer">
                          Cancelarla yo
                        </a>
                      ) : (
                        <button type="button" className="chip" onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'cancelar_yo' }, `${one.who} propuesta para cancelar.`)}>
                          Cancelarla yo
                        </button>
                      )}
                      <button type="button" className="chip" onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'ya_cancelada' }, `${one.who} cancelada, apuntado.`)}>
                        Ya la cancelé
                      </button>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">No veo ninguna en tu correo ni en tus cuentas.</p>
          )}
        </Topic>
        <Topic title="Comparar antes de comprar" text={view.comparisons[0] ? `Lo último: ${view.comparisons[0].what}` : 'Precio con envío y reseñas'}>
          <p>
            <input aria-label="Qué quieres comprar" placeholder="Auriculares con cancelación de ruido" value={search} onChange={(event) => setSearch(event.target.value)} />
            <button type="button" className="chip" onClick={() => search.trim() && void send({ action: 'ideasSearch', what: search.trim() }, 'En la cola de Helen: traerá ofertas con reseñas.')}>
              Buscar con Helen
            </button>
          </p>
          <div className="asks">
            <label className="field">
              Tienda
              <input value={sourceName} onChange={(event) => setSourceName(event.target.value)} />
            </label>
            <label className="field">
              Dirección de su buscador
              <input placeholder="https://tienda.example/buscar?q={q}" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() => sourceName.trim() && void send({ action: 'ideasSource', name: sourceName.trim(), ...(sourceUrl.trim() ? { searchUrl: sourceUrl.trim() } : {}) }, 'Fuente guardada.')}
            >
              Añadir fuente
            </button>
          </div>
          {view.sources.length ? (
            <p>
              <small>Fuentes: {view.sources.map(({ name }) => name).join(', ')}.</small>
            </p>
          ) : (
            <p className="empty">Busco donde me digas. Solo enseño precios y reseñas que haya visto.</p>
          )}
          {view.comparisons.map((comparison) => (
            <div key={comparison.id}>
              <h3>{comparison.what}</h3>
              <ul className="failures">
                {comparison.ranked.map((offer) => (
                  <li key={offer.id}>
                    <p>
                      <strong>
                        {offer.what}
                        {offer.brand ? ` de ${offer.brand}` : ''}
                      </strong>{' '}
                      en {offer.shop} · {euros(offer.totalCents)} con envío
                      {offer.unitCents !== undefined ? ` · ${euros(offer.unitCents)}/${offer.per}` : ''}
                      <small>
                        {offer.why}. {offer.review.text}
                      </small>
                    </p>
                    <p>
                      <button
                        type="button"
                        className="chip"
                        onClick={() => void send({ action: 'ideasBuy', comparison: comparison.id, offer: offer.id }, 'Compra en la cola de Helen; si el total cambia, te pedirá el sí.')}
                      >
                        Comprar esta con Helen
                      </button>
                      {offer.url ? (
                        <a className="chip" href={offer.url} target="_blank" rel="noreferrer">
                          Ver en la tienda
                        </a>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Topic>
        <Topic
          title="Bajadas de precio"
          text={view.drops.some(({ worth }) => worth) ? 'Hay una que puedes reclamar' : view.priceWatches.length ? `Vigilo ${view.priceWatches.length}` : 'Por si puedes reclamar la diferencia'}
          n={view.drops.filter(({ worth }) => worth).length}
        >
          <div className="asks">
            <label className="field">
              Qué compraste
              <input placeholder="Monitor 27 pulgadas" value={watchWhat} onChange={(event) => setWatchWhat(event.target.value)} />
            </label>
            <label className="field">
              En qué tienda
              <input value={watchShop} onChange={(event) => setWatchShop(event.target.value)} />
            </label>
            <label className="field">
              Cuánto pagaste
              <input placeholder="199,99" inputMode="decimal" value={watchPaid} onChange={(event) => setWatchPaid(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() =>
                watchWhat.trim() &&
                watchShop.trim() &&
                Number(watchPaid.replace(',', '.')) > 0 &&
                void send({ action: 'ideasWatch', what: watchWhat.trim(), shop: watchShop.trim(), paidEuros: Number(watchPaid.replace(',', '.')) }, 'Precio vigilado.')
              }
            >
              Vigilar
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasWatchDo', id: 'todas', do: 'revisar' }, 'Revisión en la cola de Helen.')}>
              Revisar con Helen
            </button>
          </div>
          {view.priceWatches.length ? (
            <ul className="failures">
              {view.priceWatches.map((watch) => {
                const drop = view.drops.find(({ watch: one }) => one.id === watch.id);
                return (
                  <li key={watch.id}>
                    <p>
                      <strong>{watch.what}</strong> en {watch.shop}
                      <small>
                        Pagaste {euros(watch.paidCents)} el {spoken(watch.boughtDay)}
                        {watch.currentCents !== undefined ? ` y ahora está a ${euros(watch.currentCents)}` : ''}
                        {drop ? `. ${drop.why}` : ''}
                      </small>
                    </p>
                    {drop?.worth ? (
                      <p>
                        <button type="button" className="chip" onClick={() => void send({ action: 'ideasWatchDo', id: watch.id, do: 'reclamar_helen' }, 'Reclamación en la cola de Helen.')}>
                          Reclamar con Helen
                        </button>
                        <button type="button" className="chip" onClick={() => void send({ action: 'ideasWatchDo', id: watch.id, do: 'ya_reclamada' }, 'Apuntado: reclamada por ti.')}>
                          Ya reclamé
                        </button>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty">Apunta lo que has comprado y, si baja dentro del plazo de la tienda, te propongo reclamar la diferencia.</p>
          )}
        </Topic>
        <Topic title="Tu ropa" text={view.garments.length ? `${view.garments.length} prendas` : 'Conjuntos con lo que tienes'}>
          {view.style.colors.length + view.style.styles.length > 0 && (
            <p className="empty">
              Te gusta: {[...view.style.colors, ...view.style.styles].join(', ')}.{view.style.avoid.length ? ` Evitas: ${view.style.avoid.join(', ')}.` : ''}
            </p>
          )}
          <div className="asks">
            <label className="field">
              Colores que te gustan
              <input placeholder="negro, azul marino" value={colors} onChange={(event) => setColors(event.target.value)} />
            </label>
            <label className="field">
              Tu estilo
              <input placeholder="minimalista, urbano" value={styles} onChange={(event) => setStyles(event.target.value)} />
            </label>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasStyle', colors: split(colors), styles: split(styles) }, 'Perfil de estilo guardado.')}>
              Guardar perfil
            </button>
          </div>
          <div className="asks">
            <label className="field">
              Prenda
              <input placeholder="Camiseta lisa" value={garment} onChange={(event) => setGarment(event.target.value)} />
            </label>
            <label className="field">
              Tipo
              <select value={garmentKind} onChange={(event) => setGarmentKind(event.target.value as typeof garmentKind)}>
                <option value="arriba">Arriba</option>
                <option value="abajo">Abajo</option>
                <option value="calzado">Calzado</option>
                <option value="abrigo">Abrigo</option>
                <option value="accesorio">Accesorio</option>
                <option value="vestido">Vestido</option>
              </select>
            </label>
            <label className="field">
              Color
              <input placeholder="negro" value={garmentColor} onChange={(event) => setGarmentColor(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() =>
                garment.trim() &&
                void send({ action: 'ideasGarment', name: garment.trim(), kind: garmentKind, ...(garmentColor.trim() ? { color: garmentColor.trim() } : {}) }, 'Prenda en el look book.')
              }
            >
              Añadir prenda
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasOutfits' }, 'Conjuntos propuestos.')}>
              Proponer conjuntos
            </button>
          </div>
          {view.garments.length ? (
            <ul className="plain">
              {view.garments.map((one) => (
                <li key={one.id}>
                  <span className="plain__two">
                    {one.photoUrl ? (
                      <a className="link" href={one.photoUrl} target="_blank" rel="noreferrer">
                        {one.name}
                      </a>
                    ) : (
                      one.name
                    )}
                    <small>{[one.kind, one.color, one.style].filter(Boolean).join(', ')}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Apunta unas cuantas prendas y te propongo conjuntos.</p>
          )}
          {view.outfits.length ? (
            <ul className="failures">
              {view.outfits.map((one) => (
                <li key={one.id}>
                  <p>
                    <strong>{one.name}</strong>
                    <small>
                      {one.why}
                      {one.saved ? ', guardado' : ''}
                    </small>
                  </p>
                  {!one.saved ? (
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasOutfitSave', id: one.id }, 'Conjunto guardado.')}>
                      Guardar conjunto
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Topic>
      </Topics>
      <IdeasB state={state} />
      <IdeasC state={state} />
      {missing.length > 0 && (
        <details className="fold">
          <summary>
            Qué me hace falta para hacer más <ChevronDown aria-hidden="true" />
          </summary>
          <ul className="plain">
            {missing.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
