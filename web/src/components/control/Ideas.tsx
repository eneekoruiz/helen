'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { euros } from '@/lib/ideas';

import { useData } from '../HelenProvider';
import IdeasB from './IdeasB';
import IdeasC from './IdeasC';

/**
 * Ideas A in Control (lote 7): panel and printable newspaper, subscriptions
 * with their yearly cost, inbox triage and day plan, comparator with reviews,
 * style and look book, price drop watching and memory import with ticking.
 * Cancelling, buying and claiming buttons are his yes; nothing here pays,
 * cancels or claims by herself.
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
  const [importSource, setImportSource] = useState('ChatGPT');
  const [importText, setImportText] = useState('');
  const [marked, setMarked] = useState<Record<string, boolean>>({});

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };
  const split = (text: string) => text.split(',').map((one) => one.trim()).filter(Boolean);
  const big = { minHeight: 52, fontSize: '1.02rem', padding: '0.65rem 1rem' } as const;

  if (!view) return <p className="empty">Sin datos de Ideas todavía.</p>;
  const waitingImport = view.imports.find(({ status }) => status === 'esperando_eleccion');
  const isMarked = (id: string, fallback: boolean) => marked[id] ?? fallback;

  return (
    <section>
      <h2>Panel de hoy</h2>
      <p>
        <small>Refrescado {new Date(view.panel.refreshedAt).toLocaleString('es-ES')}; se refresca cada mañana.</small>{' '}
        <button type="button" className="chip" onClick={() => void send({ action: 'ideasRefresh' }, 'Panel refrescado.')}>
          Refrescar ahora
        </button>
      </p>
      <ul className="plain">
        {view.panel.lines.map(({ area, text, waiting }) => (
          <li key={area}>
            <strong>{area}:</strong> {text}
            {waiting ? <b> · {waiting} esperando tu sí</b> : null}
          </li>
        ))}
      </ul>

      <h2>Periódico matutino</h2>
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
        {view.newspaper.missing.length ? <p><small>Sin datos hoy: {view.newspaper.missing.join('; ')}.</small></p> : null}
      </div>
      <p>
        <button type="button" className="chip" style={big} onClick={() => window.print()}>
          Imprimir el periódico
        </button>
      </p>

      <h2>Correo importante y plan del día</h2>
      {view.triage.important.length ? (
        <ul className="plain">
          {view.triage.important.map(({ matter, why }) => (
            <li key={matter.id}>
              <strong>{matter.who}:</strong> {matter.what} <small>({why})</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nada importante sin decidir. {view.triage.waitingCount} puede{view.triage.waitingCount === 1 ? '' : 'n'} esperar; no archivo nada por mi cuenta.</p>
      )}
      {view.plan.blocks.map(({ title, lines }) => (
        <div key={title}>
          <h3>{title}</h3>
          <ul className="plain">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Suscripciones</h2>
      <p>
        <strong>{euros(view.subscriptionsYearCents)} al año</strong> en {view.subscriptions.length} detectadas en el correo y en tus cuentas. Las señales son eso, señales: tú decides.
      </p>
      {view.subscriptions.length ? (
        <ul className="failures">
          {view.subscriptions.map((one) => (
            <li key={one.id}>
              <p>
                <strong>{one.who}</strong>
                {one.cents !== undefined ? ` · ${euros(one.cents)}/${one.period}` : ''}
                {one.annualCents ? ` · ${euros(one.annualCents)} al año` : ''}
                {one.nextDue ? ` · renueva el ${one.nextDue}` : ''} · {one.status.replaceAll('_', ' ')}
                <br />
                <small>
                  {one.sources.join(', ')}
                  {one.signals.length ? `. Señales: ${one.signals.join('; ')}` : ''}
                </small>
              </p>
              {one.status !== 'cancelada_por_el' ? (
                <p>
                  <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'queda' }, `${one.who} se queda.`)}>
                    Se queda
                  </button>{' '}
                  <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'cancelar_helen' }, `Cancelación de ${one.who} en la cola de Helen.`)}>
                    Cancelar con Helen
                  </button>{' '}
                  {one.link ? (
                    <a className="chip" style={big} href={one.link} target="_blank" rel="noreferrer">
                      Cancelarla yo
                    </a>
                  ) : (
                    <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'cancelar_yo' }, `${one.who} propuesta para cancelar.`)}>
                      Cancelarla yo
                    </button>
                  )}{' '}
                  <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasSubscription', id: one.id, do: 'ya_cancelada' }, `${one.who} cancelada, apuntado.`)}>
                    Ya la cancelé
                  </button>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Ninguna detectada. Si Google no está conectado, el correo no se lee y solo salen de tus cuentas.</p>
      )}

      <h2>Comparador con reseñas</h2>
      <p>
        <input aria-label="Qué quieres comprar" placeholder="Auriculares con cancelación de ruido" value={search} onChange={(event) => setSearch(event.target.value)} />{' '}
        <button type="button" className="chip" style={big} onClick={() => search.trim() && void send({ action: 'ideasSearch', what: search.trim() }, 'En la cola de Helen: traerá ofertas con reseñas.')}>
          Buscar con Helen
        </button>
      </p>
      <p>
        <input aria-label="Nombre de la fuente" placeholder="Tienda o fuente" value={sourceName} onChange={(event) => setSourceName(event.target.value)} />{' '}
        <input aria-label="Dirección de búsqueda con {q}" placeholder="https://tienda.example/buscar?q={q}" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          onClick={() => sourceName.trim() && void send({ action: 'ideasSource', name: sourceName.trim(), ...(sourceUrl.trim() ? { searchUrl: sourceUrl.trim() } : {}) }, 'Fuente guardada.')}
        >
          Añadir fuente
        </button>
      </p>
      {view.sources.length ? <p><small>Fuentes: {view.sources.map(({ name }) => name).join(', ')}.</small></p> : <p className="empty">Sin fuentes configuradas: las ofertas las trae Helen o las dices tú. No invento precios ni reseñas.</p>}
      {view.comparisons.map((comparison) => (
        <div key={comparison.id}>
          <h3>{comparison.what}</h3>
          <ul className="failures">
            {comparison.ranked.map((offer) => (
              <li key={offer.id}>
                <p>
                  <strong>{offer.what}{offer.brand ? ` de ${offer.brand}` : ''}</strong> en {offer.shop} · {euros(offer.totalCents)} con envío
                  {offer.unitCents !== undefined ? ` · ${euros(offer.unitCents)}/${offer.per}` : ''}
                  <br />
                  <small>{offer.why}. {offer.review.text}</small>
                </p>
                <p>
                  <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasBuy', comparison: comparison.id, offer: offer.id }, 'Compra en la cola de Helen; si el total cambia, te pedirá el sí.')}>
                    Comprar esta con Helen
                  </button>{' '}
                  {offer.url ? (
                    <a className="chip" style={big} href={offer.url} target="_blank" rel="noreferrer">
                      Ver en la tienda
                    </a>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Estilo y look book</h2>
      <p>
        Colores: {view.style.colors.join(', ') || 'sin definir'} · Estilos: {view.style.styles.join(', ') || 'sin definir'}
        {view.style.avoid.length ? ` · A evitar: ${view.style.avoid.join(', ')}` : ''}
      </p>
      <p>
        <input aria-label="Colores que te gustan, separados por comas" placeholder="negro, azul marino" value={colors} onChange={(event) => setColors(event.target.value)} />{' '}
        <input aria-label="Estilos que te gustan, separados por comas" placeholder="minimalista, urbano" value={styles} onChange={(event) => setStyles(event.target.value)} />{' '}
        <button type="button" className="chip" onClick={() => void send({ action: 'ideasStyle', colors: split(colors), styles: split(styles) }, 'Perfil de estilo guardado.')}>
          Guardar perfil
        </button>
      </p>
      <p>
        <input aria-label="Prenda" placeholder="Camiseta lisa" value={garment} onChange={(event) => setGarment(event.target.value)} />{' '}
        <select aria-label="Tipo de prenda" value={garmentKind} onChange={(event) => setGarmentKind(event.target.value as typeof garmentKind)}>
          <option value="arriba">Arriba</option>
          <option value="abajo">Abajo</option>
          <option value="calzado">Calzado</option>
          <option value="abrigo">Abrigo</option>
          <option value="accesorio">Accesorio</option>
          <option value="vestido">Vestido</option>
        </select>{' '}
        <input aria-label="Color de la prenda" placeholder="negro" value={garmentColor} onChange={(event) => setGarmentColor(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          onClick={() => garment.trim() && void send({ action: 'ideasGarment', name: garment.trim(), kind: garmentKind, ...(garmentColor.trim() ? { color: garmentColor.trim() } : {}) }, 'Prenda en el look book.')}
        >
          Añadir prenda
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasOutfits' }, 'Conjuntos propuestos.')}>
          Proponer conjuntos
        </button>
      </p>
      {view.garments.length ? (
        <ul className="plain">
          {view.garments.map((one) => (
            <li key={one.id}>
              {one.photoUrl ? <a href={one.photoUrl} target="_blank" rel="noreferrer">{one.name}</a> : one.name} · {one.kind}{one.color ? ` · ${one.color}` : ''}{one.style ? ` · ${one.style}` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Look book vacío. Las fotos van en tu Drive si Google está conectado; aquí queda el enlace.</p>
      )}
      {view.outfits.length ? (
        <ul className="failures">
          {view.outfits.map((one) => (
            <li key={one.id}>
              <p>
                <strong>{one.name}</strong> <small>({one.why}){one.saved ? ' · guardado' : ''}</small>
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

      <h2>Bajadas de precio</h2>
      <p>
        <input aria-label="Qué compraste" placeholder="Monitor 27 pulgadas" value={watchWhat} onChange={(event) => setWatchWhat(event.target.value)} />{' '}
        <input aria-label="Tienda" placeholder="Tienda" value={watchShop} onChange={(event) => setWatchShop(event.target.value)} />{' '}
        <input aria-label="Cuánto pagaste en euros" placeholder="199,99" inputMode="decimal" value={watchPaid} onChange={(event) => setWatchPaid(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          onClick={() =>
            watchWhat.trim() && watchShop.trim() && Number(watchPaid.replace(',', '.')) > 0 &&
            void send({ action: 'ideasWatch', what: watchWhat.trim(), shop: watchShop.trim(), paidEuros: Number(watchPaid.replace(',', '.')) }, 'Precio vigilado.')
          }
        >
          Vigilar
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasWatchDo', id: 'todas', do: 'revisar' }, 'Revisión en la cola de Helen.')}>
          Revisar con Helen
        </button>
      </p>
      {view.priceWatches.length ? (
        <ul className="failures">
          {view.priceWatches.map((watch) => {
            const drop = view.drops.find(({ watch: one }) => one.id === watch.id);
            return (
              <li key={watch.id}>
                <p>
                  <strong>{watch.what}</strong> en {watch.shop} · pagaste {euros(watch.paidCents)} el {watch.boughtDay}
                  {watch.currentCents !== undefined ? ` · ahora ${euros(watch.currentCents)}` : ' · sin precio de ahora'} · {watch.status.replaceAll('_', ' ')}
                  {drop ? <><br /><small>{drop.why}{drop.worth ? '. Reclamar es propuesta: tu sí primero.' : ''}</small></> : null}
                </p>
                {drop?.worth ? (
                  <p>
                    <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasWatchDo', id: watch.id, do: 'reclamar_helen' }, 'Reclamación en la cola de Helen.')}>
                      Reclamar con Helen
                    </button>{' '}
                    <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasWatchDo', id: watch.id, do: 'ya_reclamada' }, 'Apuntado: reclamada por ti.')}>
                      Ya reclamé
                    </button>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">Sin compras vigiladas. Apunta una y, si baja dentro del plazo de la tienda, te propongo reclamar la diferencia.</p>
      )}

      <h2>Importar memoria de otra IA</h2>
      <p>
        Pega la respuesta de la otra IA a «¿qué sabes de mí?». Sale una lista para marcar; lo de salud o dinero y lo que ya tengo empieza sin marcar, y las contraseñas o códigos quedan fuera sin guardarse.
      </p>
      <p>
        <input aria-label="De qué IA viene" value={importSource} onChange={(event) => setImportSource(event.target.value)} />
      </p>
      <p>
        <textarea aria-label="Respuesta de la otra IA" rows={8} style={{ width: '100%' }} value={importText} onChange={(event) => setImportText(event.target.value)} placeholder="- Le gusta el café sin azúcar&#10;- Estudia ingeniería…" />
      </p>
      <p>
        <button type="button" className="chip" style={big} onClick={() => importText.trim() && void send({ action: 'ideasImport', source: importSource.trim() || 'otra IA', text: importText }, 'Lista preparada para marcar.')}>
          Preparar lista
        </button>
      </p>
      {waitingImport ? (
        <div>
          <h3>De {waitingImport.source}: marca qué recordar</h3>
          {waitingImport.secretsLeftOut ? <p><small>{waitingImport.secretsLeftOut} líneas con pinta de contraseña o código quedaron fuera y no se guardaron.</small></p> : null}
          <ul className="plain">
            {waitingImport.candidates.map((candidate) => (
              <li key={candidate.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={isMarked(candidate.id, candidate.selected)}
                    onChange={(event) => setMarked((before) => ({ ...before, [candidate.id]: event.target.checked }))}
                  />{' '}
                  {candidate.text} <small>({candidate.kind.replaceAll('_', ' ')}{candidate.why ? `; ${candidate.why}` : ''})</small>
                </label>
              </li>
            ))}
          </ul>
          <p>
            <button
              type="button"
              className="chip"
              style={big}
              onClick={() =>
                void send(
                  { action: 'ideasImportChoose', id: waitingImport.id, marked: waitingImport.candidates.filter((candidate) => isMarked(candidate.id, candidate.selected)).map(({ id }) => id) },
                  'Memoria guardada con autor y fecha.',
                )
              }
            >
              Recordar lo marcado
            </button>
          </p>
        </div>
      ) : null}
      {view.imports.filter(({ status }) => status === 'guardada').map((one) => (
        <p key={one.id}>
          Importación de {one.source} guardada ({one.factIds?.length ?? 0} datos, {new Date(one.at).toLocaleDateString('es-ES')}).{' '}
          <button type="button" className="chip" onClick={() => void send({ action: 'ideasImportUndo', id: one.id }, 'Importación deshecha.')}>
            Deshacer
          </button>
        </p>
      ))}

      <IdeasB state={state} />

      <IdeasC state={state} />

      <h2>Lo que falta</h2>
      <ul className="plain">
        {[...view.missing, ...(state.ideasC?.missing ?? [])].map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
