'use client';

import { useEffect, useRef, useState } from 'react';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { kitchenSay, validBarcode } from '@/lib/hogar';
import { euros } from '@/lib/money';

import { useData } from '../HelenProvider';

/**
 * Phases 7 (rest) and 8 in Control: pantry with the big tablet buttons (21),
 * barcode scanner with manual entry (23), expiry at a glance (61), news radio
 * read in a chain (29), own documents (27), prices and savings (18/20, 75),
 * Home Assistant (31), family guests (73) and kitchen mode (74).
 * The tablet itself is hardware he does not have yet: this screen is ready for
 * it, big buttons and all, on any browser.
 */
export default function Casa({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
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

  useEffect(() => () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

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
    const Recognition = (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; start(): void } }).webkitSpeechRecognition;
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

  const big = { minHeight: 56, fontSize: '1.05rem', padding: '0.7rem 1.1rem' } as const;

  return (
    <section>
      <h2>Despensa</h2>
      {view.alerts.length ? (
        <p>
          <strong>Ojo:</strong> {view.alerts.map((alert) => `${alert.name}: ${alert.why}`).join('. ')}.
        </p>
      ) : null}
      {view.pantry.length === 0 ? (
        <p className="empty">Nada apuntado. Dime «en la despensa hay 2 litros de leche, caduca el viernes» o apúntalo aquí abajo. Cuando tengas la tablet, esta pantalla es la suya: botones grandes de gastado y repuesto.</p>
      ) : (
        <ul className="failures">
          {view.pantry.map((item) => (
            <li key={item.id}>
              <p>
                <strong>{item.name}</strong>
                {item.brand ? ` de ${item.brand}` : ''} · quedan {item.qty} {item.unit} · {item.state}
                {item.expiry ? ` · caduca el ${item.expiry}${item.days !== undefined ? ` (${item.days < 0 ? `hace ${-item.days} días` : item.days === 0 ? 'hoy' : `en ${item.days} días`})` : ''}` : ''}
                {item.low ? ' · queda poco' : ''}
              </p>
              <p>
                <button type="button" className="chip" style={big} onClick={() => void send({ action: 'pantryTap', id: item.id, do: 'gastado' }, `${item.name}: uno menos.`)}>
                  Gastado
                </button>{' '}
                <button type="button" className="chip" style={big} onClick={() => void send({ action: 'pantryTap', id: item.id, do: 'repuesto' }, `${item.name}: uno más.`)}>
                  Repuesto
                </button>{' '}
                {item.state !== 'abierto' ? (
                  <button type="button" className="chip" onClick={() => void send({ action: 'pantryState', id: item.id, state: 'abierto' }, `${item.name} abierto: caducidad recalculada.`)}>
                    Lo he abierto
                  </button>
                ) : null}{' '}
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
        <input aria-label="Qué hay en la despensa" placeholder="Qué hay: leche, huevos…" value={newItem} onChange={(event) => setNewItem(event.target.value)} />{' '}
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

      <h2>Código de barras</h2>
      <p>
        <button type="button" className="chip" style={big} onClick={() => void scan()}>
          Escanear con la cámara
        </button>{' '}
        <input aria-label="Código de barras" inputMode="numeric" placeholder="O escribe el código" value={code} onChange={(event) => setCode(event.target.value)} />
      </p>
      <video ref={video} playsInline muted style={{ maxWidth: '100%', display: stream.current ? 'block' : 'none' }} />
      {code ? (
        known ? (
          <p>
            Es <strong>{known.name}</strong>
            {known.brand ? ` de ${known.brand}` : ''}.{' '}
            <button type="button" className="chip" style={big} onClick={() => void send({ action: 'pantryAdd', name: known.name, barcode: known.barcode }, 'A la despensa.')}>
              A la despensa
            </button>
          </p>
        ) : (
          <p>
            {validBarcode(code) ? 'Código válido, pero aún no lo conozco.' : 'Ese código no cuadra: revísalo dígito a dígito.'}{' '}
            <input aria-label="Qué producto es" placeholder="¿Qué es?" value={productName} onChange={(event) => setProductName(event.target.value)} />{' '}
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

      <h2>Noticias y radio</h2>
      <p>{view.news.profile.length ? `Sigues: ${view.news.profile.map((one) => `${one.topic}${one.weight < 0 ? ' (nunca)' : one.weight >= 2 ? ' (mucho)' : ''}`).join(', ')}.` : 'Sin perfil de temas: dime «de tecnología sí, de fútbol nunca».'}</p>
      <p>
        <input aria-label="Tema de noticias" placeholder="Tema: tecnología, tu ciudad…" value={topic} onChange={(event) => setTopic(event.target.value)} />{' '}
        <button type="button" className="chip" onClick={() => topic.trim() && void send({ action: 'newsTopic', topic: topic.trim(), weight: 1 }, 'Tema seguido.')}>
          Seguir
        </button>{' '}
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
                  {item.source ? ` · ${item.source}` : ''}
                  {item.heard ? ' · oída' : ''}
                </p>
                <p>
                  <small>{item.summary}</small>
                </p>
              </li>
            ))}
          </ul>
          <p>
            {radio === 'parada' ? (
              <button type="button" className="chip" style={big} onClick={playRadio}>
                Poner la radio
              </button>
            ) : (
              <button type="button" className="chip" style={big} onClick={stopRadio}>
                Parar la radio
              </button>
            )}
          </p>
        </>
      ) : (
        <p className="empty">Sin noticias en cola. Pídeme «busca mis noticias y pon la radio» y las dejo aquí en tu orden.</p>
      )}

      <h2>Tus documentos</h2>
      {view.documents.length ? (
        <ul className="failures">
          {view.documents.map((doc) => (
            <li key={doc.id}>
              <p>
                <strong>«{doc.name}»</strong> · {doc.source} · {doc.parts} partes
                {doc.url ? (
                  <>
                    {' · '}
                    <a href={doc.url} target="_blank" rel="noreferrer">
                      abrir
                    </a>
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Ninguno indexado. Dime «indexa el contrato» y luego pregúntame de varios a la vez: te contesto con fuentes.</p>
      )}

      <h2>Compra: marcas, precios y ahorro</h2>
      {view.likes.length ? <p>Marcas: {view.likes.map((like) => `${like.what} de ${like.brand} (${like.liked ? 'ese sí' : 'ese no'})`).join('; ')}.</p> : null}
      {view.routes.length ? <p>Recorridos aprendidos: {view.routes.map((route) => `${route.shop} (${route.trips} viajes)`).join(', ')}.</p> : null}
      {view.prices.length ? (
        <ul className="failures">
          {view.prices.slice(0, 8).map((price) => (
            <li key={price.id}>
              <p>
                {price.what}
                {price.brand ? ` de ${price.brand}` : ''} · {euros(price.cents)}
                {price.shop ? ` en ${price.shop}` : ''} · {price.at.slice(0, 10)} ({price.from})
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin precios apuntados. Dime uno o mándame la foto de un ticket y los guardo línea a línea.</p>
      )}
      {view.savings.length ? (
        <ul className="failures">
          {[...view.savings].reverse().slice(0, 6).map((row) => (
            <li key={row.month}>
              <p>
                <strong>{row.month}</strong>: {row.savedCents >= 0 ? `ahorrados ${euros(row.savedCents)}` : `faltaron ${euros(-row.savedCents)}`} (entraron {euros(row.inCents)}, salieron {euros(row.outCents)}
                {row.setAsideCents ? `, apartados ${euros(row.setAsideCents)}` : ''})
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      <h2>Cocina</h2>
      {view.kitchen ? (
        <>
          <p>
            <strong>{view.kitchen.recipe}</strong> para {view.kitchen.servings}. {view.kitchen.ingredients.map((item) => `${item.name} ${item.amount} ${item.unit}`).join(', ')}.
            {view.kitchen.allergens?.length ? ` Ojo: lleva ${view.kitchen.allergens.join(', ')}, de los que vigilas.` : ''}
          </p>
          <p style={{ fontSize: '1.6rem', lineHeight: 1.35 }}>
            Paso {Math.min(step, view.kitchen.steps.length)} de {view.kitchen.steps.length}: {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]?.text}
          </p>
          <p>
            <button type="button" className="chip" style={big} onClick={() => setStep((at) => Math.max(1, at - 1))}>
              Atrás
            </button>{' '}
            <button type="button" className="chip" style={big} onClick={() => setStep((at) => Math.min(view.kitchen!.steps.length, at + 1))}>
              Siguiente
            </button>{' '}
            {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]?.timerMinutes ? (
              <button
                type="button"
                className="chip"
                style={big}
                onClick={() => void send({ action: 'startTimer', minutes: view.kitchen!.steps[Math.min(step, view.kitchen!.steps.length) - 1]!.timerMinutes!, label: view.kitchen!.recipe }, 'Temporizador puesto.')}
              >
                Temporizador {view.kitchen.steps[Math.min(step, view.kitchen.steps.length) - 1]!.timerMinutes} min
              </button>
            ) : null}{' '}
            <button type="button" className="chip" style={big} onClick={listenKitchen}>
              Escucharme
            </button>
          </p>
        </>
      ) : (
        <p className="empty">Sin receta en marcha. Dime «modo cocina con la tortilla para dos» y te la pongo en pasos grandes.</p>
      )}

      <h2>Casa conectada</h2>
      <p>{view.homeAssistant.configured ? `Home Assistant en ${view.homeAssistant.url}.` : view.homeAssistant.missing}</p>
      <p>
        <input aria-label="Dirección de Home Assistant" placeholder="http://192.168.1.50:8123" value={haUrl} onChange={(event) => setHaUrl(event.target.value)} />{' '}
        <button type="button" className="chip" onClick={() => haUrl.trim() && void send({ action: 'homeAssistantUrl', url: haUrl.trim() }, 'Dirección guardada.')}>
          Guardar dirección
        </button>
      </p>
      <p>
        <small>El token de larga duración va solo en el entorno del servidor (HELEN_HOME_ASSISTANT_TOKEN), nunca aquí ni en el chat.</small>
      </p>

      <h2>Familia</h2>
      {view.guests.filter((guest) => !guest.revokedAt).length ? (
        <ul className="failures">
          {view.guests
            .filter((guest) => !guest.revokedAt)
            .map((guest) => (
              <li key={guest.id}>
                <p>
                  <strong>{guest.name}</strong> · solo menú y compra{guest.lastAt ? ` · entró el ${guest.lastAt.slice(0, 10)}` : ''}
                </p>
                <button type="button" className="chip" onClick={() => void send({ action: 'guestRevoke', id: guest.id }, `Acceso de ${guest.name} quitado.`)}>
                  Quitar acceso
                </button>
              </li>
            ))}
        </ul>
      ) : (
        <p className="empty">Nadie con acceso limitado. Con un código verán solo el menú y podrán apuntar en la compra, en /familia.</p>
      )}
      <p>
        <input aria-label="Nombre del invitado" placeholder="Quién: mamá, tu hermana…" value={guestName} onChange={(event) => setGuestName(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          onClick={async () => {
            if (!guestName.trim()) return;
            const answer = await send({ action: 'guestAdd', name: guestName.trim() }, 'Acceso creado.');
            if (answer?.guestCode) setGuestCode(answer.guestCode);
          }}
        >
          Dar acceso limitado
        </button>
      </p>
      {guestCode ? (
        <p>
          Código para {guestName}: <strong>{guestCode}</strong>. Dáselo tú; se enseña solo ahora.
        </p>
      ) : null}
    </section>
  );
}
