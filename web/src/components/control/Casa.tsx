'use client';

import { useEffect, useRef, useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { ago, dayName } from '@/lib/dates';
import { kitchenSay, validBarcode } from '@/lib/hogar';
import { euros } from '@/lib/money';

import AppleHome from '../AppleHome';
import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

/**
 * The house: what is in the pantry, the shop, the recipe on the go, his news and his papers, and who else can see
 * the menu.
 */
const monthName = (month: string) => {
  const name = new Date(`${month}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'long' });
  return name.charAt(0).toUpperCase() + name.slice(1);
};

export default function Casa({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const view = state.hogar;
  const [code, setCode] = useState('');
  const [productName, setProductName] = useState('');
  const [newItem, setNewItem] = useState('');
  const [topic, setTopic] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestCode, setGuestCode] = useState('');
  const [haUrl, setHaUrl] = useState('');
  const [radio, setRadio] = useState<'parada' | 'leyendo'>('parada');
  const [step, setStep] = useState(1);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };

  useEffect(
    () => () => {
      stream.current?.getTracks().forEach((track) => track.stop());
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    },
    [],
  );

  if (!view) return <p className="empty">Sin datos de casa todavía.</p>;

  const known = view.products.find((product) => product.barcode === code.replace(/[\s-]/g, ''));

  /** BarcodeDetector when the browser has it; typing the code always works. */
  const scan = async () => {
    const Detector = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Este navegador no escanea códigos: escribe el número y lo busco igual.');
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (video.current) {
        video.current.srcObject = stream.current;
        await video.current.play();
      }
      const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
      const until = Date.now() + 30_000;
      while (Date.now() < until && video.current) {
        const found = await detector.detect(video.current).catch(() => []);
        if (found[0]?.rawValue) {
          setCode(found[0].rawValue);
          toast(`Código leído: ${found[0].rawValue}`);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    } catch {
      toast.error('No he podido abrir la cámara. Escribe el código a mano.');
    } finally {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    }
  };

  /** The radio (29): piece after piece with the device voice, without stopping. */
  const playRadio = () => {
    if (!('speechSynthesis' in window)) {
      toast.error('Este navegador no lee en voz alta.');
      return;
    }
    window.speechSynthesis.cancel();
    setRadio('leyendo');
    const lines = view.news.script;
    lines.forEach((line, index) => {
      const utterance = new SpeechSynthesisUtterance(line);
      utterance.lang = 'es-ES';
      if (index === lines.length - 1) utterance.onend = () => setRadio('parada');
      window.speechSynthesis.speak(utterance);
    });
    void send({ action: 'newsHeard' }, 'Radio en marcha.');
  };
  const stopRadio = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setRadio('parada');
  };

  /** Hands-free in the kitchen (74): «siguiente», «repite», «temporizador»… */
  const listenKitchen = () => {
    const Recognition = (
      window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; start(): void } }
    ).webkitSpeechRecognition;
    if (!Recognition) {
      toast.error('Este navegador no escucha sin tocar: usa los botones grandes.');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = 'es-ES';
    recognition.onresult = (event) => {
      const said = event.results[0]?.[0]?.transcript ?? '';
      const what = kitchenSay(said);
      const steps = view.kitchen?.steps ?? [];
      if (what === 'siguiente') setStep((at) => Math.min(steps.length, at + 1));
      else if (what === 'atras') setStep((at) => Math.max(1, at - 1));
      else if (what === 'temporizador' && steps[step - 1]?.timerMinutes)
        void send({ action: 'startTimer', minutes: steps[step - 1]!.timerMinutes!, label: view.kitchen?.recipe ?? 'cocina' }, 'Temporizador puesto.');
      else if (what === 'repite' && 'speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(steps[step - 1]?.text ?? ''));
    };
    recognition.start();
    toast('Te escucho: di «siguiente», «repite» o «temporizador».');
  };

  const guests = view.guests.filter((guest) => !guest.revokedAt);

  return (
    <>
      <Topics title="Cocina">
        <Topic
          title="Despensa"
          text={view.alerts.length ? `Ojo con ${view.alerts.map(({ name }) => name).join(', ')}` : view.pantry.length ? `${view.pantry.length} cosas` : 'Lo que hay y cuándo caduca'}
        >
          {view.alerts.length ? <p className="error">Ojo: {view.alerts.map((alert) => `${alert.name}, ${alert.why}`).join('; ')}.</p> : null}
          {view.pantry.length === 0 ? (
            <p className="empty">Apunta lo que hay y te aviso antes de que caduque.</p>
          ) : (
            <ul className="failures">
              {view.pantry.map((item) => (
                <li key={item.id}>
                  <p>
                    <strong>{item.name}</strong>
                    <small>
                      Quedan {item.qty} {item.unit}
                      {item.state === 'cerrado' ? '' : `, ${item.state}`}
                      {item.expiry ? `. Caduca ${dayName(`${item.expiry}T12:00:00`, now)}` : ''}
                    </small>
                  </p>
                  <p>
                    <button type="button" className="chip" onClick={() => void send({ action: 'pantryTap', id: item.id, do: 'gastado' }, `${item.name}: uno menos.`)}>
                      Gastado
                    </button>
                    <button type="button" className="chip" onClick={() => void send({ action: 'pantryTap', id: item.id, do: 'repuesto' }, `${item.name}: uno más.`)}>
                      Repuesto
                    </button>
                    {item.state !== 'abierto' ? (
                      <button type="button" className="chip" onClick={() => void send({ action: 'pantryState', id: item.id, state: 'abierto' }, `${item.name} abierto: caducidad recalculada.`)}>
                        Lo he abierto
                      </button>
                    ) : null}
                    {item.state !== 'congelado' ? (
                      <button type="button" className="chip" onClick={() => void send({ action: 'pantryState', id: item.id, state: 'congelado' }, `${item.name} al congelador.`)}>
                        Congelar
                      </button>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p>
            <input aria-label="Qué hay en la despensa" placeholder="Qué hay: leche, huevos…" value={newItem} onChange={(event) => setNewItem(event.target.value)} />
            <button
              type="button"
              className="chip"
              onClick={() => {
                if (newItem.trim()) void send({ action: 'pantryAdd', name: newItem.trim() }, 'Apuntado en la despensa.').then(() => setNewItem(''));
              }}
            >
              Apuntar
            </button>
          </p>
        </Topic>
        <Topic title="Código de barras" text={'Apunta un producto con la cámara'}>
          <p>
            <button type="button" className="chip" onClick={() => void scan()}>
              Escanear con la cámara
            </button>
            <input aria-label="Código de barras" inputMode="numeric" placeholder="O escribe el código" value={code} onChange={(event) => setCode(event.target.value)} />
          </p>
          <video ref={video} playsInline muted hidden={!stream.current} />
          {code ? (
            known ? (
              <p>
                Es <strong>{known.name}</strong>
                {known.brand ? ` de ${known.brand}` : ''}.
                <button type="button" className="chip" onClick={() => void send({ action: 'pantryAdd', name: known.name, barcode: known.barcode }, 'A la despensa.')}>
                  A la despensa
                </button>
              </p>
            ) : (
              <p>
                {validBarcode(code) ? 'Todavía no sé qué es.' : 'Ese número no cuadra, repásalo.'}
                <input aria-label="Qué producto es" placeholder="¿Qué es?" value={productName} onChange={(event) => setProductName(event.target.value)} />
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    if (productName.trim()) void send({ action: 'productSave', barcode: code, name: productName.trim() }, 'Producto aprendido.');
                  }}
                >
                  Aprenderlo
                </button>
              </p>
            )
          ) : null}
        </Topic>
        <Topic title="Cocinar paso a paso" text={view.kitchen?.recipe ?? 'Te leo la receta mientras cocinas'}>
          {view.kitchen ? (
            <>
              <p>
                <strong>
                  {view.kitchen.recipe}, para {view.kitchen.servings}
                </strong>
                <small>{view.kitchen.ingredients.map((item) => `${item.amount} ${item.unit} de ${item.name}`).join(', ')}</small>
                {view.kitchen.allergens?.length ? <small className="error">Ojo, lleva {view.kitchen.allergens.join(', ')}</small> : null}
              </p>
              <p className="step-now">
                <small>
                  Paso {Math.min(step, view.kitchen.steps.length)} de {view.kitchen.steps.length}
                </small>
                {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]?.text}
              </p>
              <p>
                <button type="button" className="chip" onClick={() => setStep((at) => Math.max(1, at - 1))}>
                  Atrás
                </button>
                <button type="button" className="chip" onClick={() => setStep((at) => Math.min(view.kitchen!.steps.length, at + 1))}>
                  Siguiente
                </button>
                {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]?.timerMinutes ? (
                  <button
                    type="button"
                    className="chip"

                    onClick={() =>
                      void send(
                        { action: 'startTimer', minutes: view.kitchen!.steps[Math.min(step, view.kitchen!.steps.length) - 1]!.timerMinutes!, label: view.kitchen!.recipe },
                        'Temporizador puesto.',
                      )
                    }
                  >
                    Temporizador {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]!.timerMinutes} min
                  </button>
                ) : null}
                <button type="button" className="chip" onClick={listenKitchen}>
                  Seguir de voz
                </button>
              </p>
            </>
          ) : (
            <p className="empty">Dime «vamos a cocinar la tortilla para dos» y te la voy leyendo paso a paso.</p>
          )}
        </Topic>
        <Topic title="La compra" text={view.prices.length ? 'Marcas, precios y lo que ahorras' : 'Tus marcas y lo que cuesta cada cosa'}>
          {view.likes.length + view.routes.length > 0 && (
            <p className="empty">
              {[
                ...view.likes.map((like) => `${like.what} de ${like.brand}, ${like.liked ? 'sí' : 'no'}`),
                ...(view.routes.length ? [`Me sé el recorrido de ${view.routes.map((route) => route.shop).join(' y ')}`] : []),
              ].join('. ')}
              .
            </p>
          )}
          {view.prices.length ? (
            <ul className="failures">
              {view.prices.slice(0, 8).map((price) => (
                <li key={price.id}>
                  <p>
                    {price.what}
                    {price.brand ? ` de ${price.brand}` : ''}: {euros(price.cents)}
                    <small>
                      {price.shop ? `En ${price.shop}, ` : ''}
                      {dayName(price.at, now)}
                    </small>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Mándame la foto de un ticket y te digo qué ha subido.</p>
          )}
          {view.savings.length ? (
            <ul className="failures">
              {[...view.savings]
                .reverse()
                .slice(0, 6)
                .map((row) => (
                  <li key={row.month}>
                    <p>
                      <strong>{monthName(row.month)}</strong>: {row.savedCents >= 0 ? `ahorraste ${euros(row.savedCents)}` : `gastaste ${euros(-row.savedCents)} de más`}
                      <small>
                        Entraron {euros(row.inCents)} y salieron {euros(row.outCents)}
                      </small>
                    </p>
                  </li>
                ))}
            </ul>
          ) : null}
        </Topic>
      </Topics>
      <Topics title="En casa">
        <Topic title="Noticias" text={radio === 'leyendo' ? 'Leyéndote las de hoy' : view.news.queue.length ? `${view.news.queue.length} para oír` : 'De lo que te interesa'}>
          <p className="empty">
            {view.news.profile.length
              ? `Sigues ${
                  view.news.profile
                    .filter((one) => one.weight >= 0)
                    .map((one) => one.topic)
                    .join(', ') || 'nada todavía'
                }.${
                  view.news.profile.some((one) => one.weight < 0)
                    ? ` Nunca te cuento ${view.news.profile
                        .filter((one) => one.weight < 0)
                        .map((one) => one.topic)
                        .join(', ')}.`
                    : ''
                }`
              : 'Dime de qué quieres saber y de qué no.'}
          </p>
          <p>
            <input aria-label="Tema de noticias" placeholder="Tecnología" value={topic} onChange={(event) => setTopic(event.target.value)} />
            <button type="button" className="chip" onClick={() => topic.trim() && void send({ action: 'newsTopic', topic: topic.trim(), weight: 1 }, 'Tema seguido.')}>
              Seguir
            </button>
            <button type="button" className="chip" onClick={() => topic.trim() && void send({ action: 'newsTopic', topic: topic.trim(), weight: -1 }, 'Ese tema, nunca.')}>
              Nunca
            </button>
          </p>
          {view.news.queue.length ? (
            <>
              <ul className="failures">
                {view.news.queue.slice(0, 8).map((item) => (
                  <li key={item.id}>
                    <p>
                      <strong>{item.headline}</strong>
                      <small>
                        {item.summary}
                        {item.source ? ` (${item.source})` : ''}
                      </small>
                    </p>
                  </li>
                ))}
              </ul>
              <p>
                {radio === 'parada' ? (
                  <button type="button" className="chip" onClick={playRadio}>
                    Poner la radio
                  </button>
                ) : (
                  <button type="button" className="chip" onClick={stopRadio}>
                    Parar la radio
                  </button>
                )}
              </p>
            </>
          ) : (
            <p className="empty">Dime «busca mis noticias» y te las leo seguidas, como la radio.</p>
          )}
        </Topic>
        <Topic title="Tus documentos" text={view.documents.length ? `${view.documents.length}` : 'Pregúntame por lo que ponen'}>
          {view.documents.length ? (
            <ul className="failures">
              {view.documents.map((doc) => (
                <li key={doc.id}>
                  <p>
                    {doc.url ? (
                      <a className="link" href={doc.url} target="_blank" rel="noreferrer">
                        {doc.name}
                      </a>
                    ) : (
                      <strong>{doc.name}</strong>
                    )}
                    <small>{doc.source}</small>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Dime «léete el contrato» y luego pregúntame lo que quieras de él.</p>
          )}
        </Topic>
        {typeof window !== 'undefined' && window.HelenApp?.phone === 'ios' && (
          <Topic title="Casa de Apple" text="Lo que tienes en la app Casa">
            <AppleHome />
          </Topic>
        )}
        <Topic title="Luces y enchufes" text={view.homeAssistant.configured ? 'Conectados' : 'Con Home Assistant'}>
          <p className="empty">
            {view.homeAssistant.configured ? `Conectada en ${view.homeAssistant.url}.` : 'Si tienes Home Assistant, dime en qué dirección está y podré encender luces y enchufes.'}
          </p>
          <p>
            <input aria-label="Dirección de Home Assistant" placeholder="http://192.168.1.50:8123" value={haUrl} onChange={(event) => setHaUrl(event.target.value)} />
            <button type="button" className="chip" onClick={() => haUrl.trim() && void send({ action: 'homeAssistantUrl', url: haUrl.trim() }, 'Dirección guardada.')}>
              Guardar dirección
            </button>
          </p>
          <p className="empty">La clave se pone en el servidor, en HELEN_HOME_ASSISTANT_TOKEN. No la escribas aquí.</p>
        </Topic>
        <Topic title="Familia" text={guests.length ? guests.map(({ name }) => name).join(', ') : 'Que vean el menú y apunten en la compra'}>
          {guests.length ? (
            <ul className="failures">
              {guests.map((guest) => (
                <li key={guest.id}>
                  <p>
                    <strong>{guest.name}</strong>
                    <small>{guest.lastAt ? `Entró ${ago(guest.lastAt, now)}` : 'Todavía no ha entrado'}</small>
                  </p>
                  <button type="button" className="chip" onClick={() => void send({ action: 'guestRevoke', id: guest.id }, `Acceso de ${guest.name} quitado.`)}>
                    Quitar acceso
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Con un código verán el menú y podrán apuntar cosas en la compra. Nada más.</p>
          )}
          <p>
            <input aria-label="Nombre del invitado" placeholder="Mamá" value={guestName} onChange={(event) => setGuestName(event.target.value)} />
            <button
              type="button"
              className="chip"
              onClick={async () => {
                if (!guestName.trim()) return;
                const answer = await send({ action: 'guestAdd', name: guestName.trim() }, 'Acceso creado.');
                if (answer?.guestCode) setGuestCode(answer.guestCode);
              }}
            >
              Dar acceso
            </button>
          </p>
          {guestCode ? (
            <p>
              El código de {guestName} es <strong>{guestCode}</strong>. Apúntalo, no vuelve a salir. Se usa en {window.location.host}/familia.
            </p>
          ) : null}
        </Topic>
      </Topics>
    </>
  );
}
