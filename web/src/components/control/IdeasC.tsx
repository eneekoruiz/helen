'use client';

import { useMemo, useRef, useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { dayName } from '@/lib/dates';
import { FURNITURE_KINDS, isoProject, LOCAL_KINDS, QUIZ_PROFILES, type Furniture, type QuizProfile, type RoomPlan } from '@/lib/ideasC';
import { pickVoice } from '@/lib/speech';

import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

/**
 * For fun and for him: the crossword and the test of the day, a podcast, videos, his year, his room and the web he
 * likes. His photos stay his: nothing is uploaded to anybody, published or paid for by herself.
 */

function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(window.speechSynthesis.getVoices(), null);
  utterance.lang = voice?.lang ?? 'es-ES';
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}
const stopSpeaking = () => {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
};

export default function IdeasC({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const view = state.ideasC;
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, QuizProfile>>({});
  const [topic, setTopic] = useState('');
  const [cadence, setCadence] = useState('7');
  const [minutes, setMinutes] = useState('5');
  const [template, setTemplate] = useState('baile');
  const [inputRef, setInputRef] = useState('');
  const [want, setWant] = useState('');
  const [consent, setConsent] = useState(false);
  const [yearForm, setYearForm] = useState({ posts: '', reels: '', stories: '', moments: '', themes: '' });
  const [roomForm, setRoomForm] = useState({ name: '', widthM: '4', depthM: '3,5', photoRef: '' });
  const [pieceKind, setPieceKind] = useState('sofa');
  const [webUrl, setWebUrl] = useState('');
  const [webGoal, setWebGoal] = useState('');
  const [area, setArea] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [drag, setDrag] = useState<Record<string, { x: number; y: number }>>({});
  const dragging = useRef<{ room: RoomPlan; piece: Furniture; dx: number; dy: number; svg: SVGSVGElement } | null>(null);

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };

  const letters = useMemo(() => {
    const map = new Map<string, string>();
    if (!view) return map;
    for (const entry of view.crossword.puzzle.entries) {
      const word = (guesses[entry.id] ?? view.crossword.progress?.guesses[entry.id] ?? entry.answer ?? '').toUpperCase();
      [...word].forEach((letter, i) => {
        const row = entry.row + (entry.dir === 'v' ? i : 0);
        const col = entry.col + (entry.dir === 'h' ? i : 0);
        if (letter.trim()) map.set(`${row},${col}`, letter);
      });
    }
    return map;
  }, [view, guesses]);

  if (!view) return null;
  const { crossword, quiz, podcast, creations, templates, year, rooms, webs, local, tour } = view;
  const allTemplates = [
    ...templates.video.map((one) => ({ ...one, kind: 'video' as const, group: 'Vídeo' })),
    ...templates.selfie.map((one) => ({ ...one, kind: 'juego_selfie' as const, group: 'Juego con selfie' })),
    ...templates.navidad.map((one) => ({ ...one, kind: 'juego_navidad' as const, group: 'Juego navideño' })),
  ];
  const chosen = allTemplates.find(({ id }) => id === template) ?? allTemplates[0]!;
  const tourStep = tour.steps[tour.progress?.step ?? 0] ?? tour.steps[0]!;
  const number = (text: string) => (text.trim() ? Number(text.replace(',', '.')) : undefined);

  const onDragMove = (event: React.PointerEvent) => {
    const current = dragging.current;
    if (!current) return;
    const rect = current.svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * current.room.widthM - current.dx;
    const y = ((event.clientY - rect.top) / rect.height) * current.room.depthM - current.dy;
    setDrag((before) => ({ ...before, [current.piece.id]: { x, y } }));
  };
  const onDragEnd = () => {
    const current = dragging.current;
    dragging.current = null;
    if (!current) return;
    const at = drag[current.piece.id];
    if (at) void send({ action: 'ideasCRoomMove', room: current.room.id, piece: current.piece.id, x: at.x, y: at.y }, 'Mueble movido.');
  };

  return (
    <>
      <Topics title="Para un rato">
        <Topic
          title="Crucigrama de hoy"
          text={
            crossword.progress?.doneAt
              ? 'Terminado'
              : `${crossword.puzzle.themeName}, ${crossword.progress?.solved.length ?? 0} de ${crossword.puzzle.entries.length}${crossword.streak > 1 ? `, ${crossword.streak} días seguidos` : ''}`
          }
        >
          <div role="grid" aria-label={`Crucigrama de ${crossword.puzzle.themeName}`} className="cross" style={{ gridTemplateColumns: `repeat(${crossword.puzzle.cols}, minmax(18px, 34px))` }}>
            {crossword.puzzle.grid.flatMap((row, r) =>
              [...row].map((cell, c) => {
                const start = crossword.puzzle.entries.find((entry) => entry.row === r && entry.col === c);
                return (
                  <div key={`${r}-${c}`} role="gridcell" aria-label={cell === '#' ? 'casilla negra' : `fila ${r + 1} columna ${c + 1}`} data-black={cell === '#' || undefined}>
                    {start ? <span>{start.number}</span> : null}
                    {cell === '.' ? (letters.get(`${r},${c}`) ?? '') : ''}
                  </div>
                );
              }),
            )}
          </div>
          <ul className="plain">
            {crossword.puzzle.entries.map((entry) => (
              <li key={entry.id}>
                <label className="field">
                  <span>
                    {entry.clue}
                    <small>
                      {entry.number} {entry.dir === 'h' ? 'horizontal' : 'vertical'}, {entry.length} letras
                      {entry.answer ? `: ${entry.answer}` : crossword.progress?.solved.includes(entry.id) ? ', bien' : ''}
                    </small>
                  </span>
                  <input
                    aria-label={`${entry.number} ${entry.dir === 'h' ? 'horizontal' : 'vertical'}`}
                    value={guesses[entry.id] ?? crossword.progress?.guesses[entry.id] ?? ''}
                    maxLength={entry.length + 2}
                    onChange={(event) => setGuesses((before) => ({ ...before, [entry.id]: event.target.value }))}
                    className="cross__word"
                    autoCapitalize="characters"
                    autoComplete="off"
                  />
                </label>
              </li>
            ))}
          </ul>
          <p>
            <button
              type="button"
              className="chip"

              onClick={() => void send({ action: 'ideasCCrossword', guesses: { ...crossword.progress?.guesses, ...guesses } }, 'Crucigrama comprobado.')}
            >
              Comprobar
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCrosswordReveal' }, 'Soluciones enseñadas.')}>
              Ver solución
            </button>
          </p>
        </Topic>
        <Topic title="El test de hoy" text={quiz.result ? QUIZ_PROFILES[quiz.result.profile].name : 'Tres preguntas'}>
          {quiz.result ? (
            <p>
              Hoy te ha salido <strong>{QUIZ_PROFILES[quiz.result.profile].name.toLowerCase()}</strong>: {QUIZ_PROFILES[quiz.result.profile].does} {quiz.historyText}
            </p>
          ) : (
            <>
              {quiz.today.questions.map((question) => (
                <fieldset key={question.id} className="choice choice--long">
                  <legend>{question.ask}</legend>
                  {question.options.map((option) => (
                    <label key={option.profile}>
                      <input
                        type="radio"
                        name={question.id}
                        checked={quizAnswers[question.id] === option.profile}
                        onChange={() => setQuizAnswers((before) => ({ ...before, [question.id]: option.profile }))}
                      />
                      {option.text}
                    </label>
                  ))}
                </fieldset>
              ))}
              <p>
                <button
                  type="button"
                  className="chip"

                  disabled={Object.keys(quizAnswers).length < quiz.today.questions.length}
                  onClick={() => void send({ action: 'ideasCQuiz', answers: quizAnswers }, 'Quiz hecho.')}
                >
                  Ver mi resultado
                </button>
              </p>
            </>
          )}
        </Topic>
        <Topic title="Vídeos y juegos con tus fotos" text={creations.length ? `${creations.length === 1 ? 'Un encargo' : `${creations.length} encargos`}` : 'Bailes, selfis y Navidad'}>
          <p className="empty">Preparo el encargo y lo hace Helen de Muse. Si cuesta dinero o hay que subir tu foto a algún sitio, te lo dice antes. No se publica nada.</p>
          <div className="asks">
            <label className="field">
              Qué preparo
              <select value={template} onChange={(event) => setTemplate(event.target.value)}>
                {allTemplates.map((one) => (
                  <option key={`${one.kind}-${one.id}`} value={one.id}>
                    {one.group}: {one.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Dónde está tu foto o vídeo
              <input placeholder="Drive, el móvil o un enlace" value={inputRef} onChange={(event) => setInputRef(event.target.value)} />
            </label>
            <label className="field">
              Cómo lo quieres
              <input placeholder="Con tus palabras" value={want} onChange={(event) => setWant(event.target.value)} />
            </label>
          </div>
          <p className="empty">
            {chosen.skeleton} {chosen.note}
          </p>
          <label className="field">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Sí, usa mi foto/vídeo solo para este encargo y encárgaselo a Helen.
          </label>
          <p>
            <button
              type="button"
              className="chip"

              onClick={() =>
                void send(
                  { action: 'ideasCCreation', kind: chosen.kind, template: chosen.id, prompt: want.trim() || undefined, inputRef: inputRef.trim() || undefined, consent },
                  consent ? 'Encargado a Helen.' : 'Guardado como borrador.',
                )
              }
            >
              {consent ? 'Encargar a Helen' : 'Guardar borrador'}
            </button>
          </p>
          {creations.length ? (
            <ul className="plain">
              {creations.map((order) => (
                <li key={order.id}>
                  <span className="plain__two">
                    {order.title}
                    <small>
                      {order.status}
                      {order.resultNote ? `. ${order.resultNote}` : ''}
                    </small>
                  </span>
                  {order.resultUrl ? (
                    <a className="chip" href={order.resultUrl}>
                      Verlo
                    </a>
                  ) : null}
                  {order.status === 'borrador' ? (
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'encargar' }, 'Encargado a Helen.')}>
                      Encargar con mi sí
                    </button>
                  ) : null}
                  {order.status === 'listo' ? (
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'publicado' }, 'Apuntado como publicado por ti.')}>
                      Ya lo publiqué yo
                    </button>
                  ) : null}
                  {order.status !== 'descartado' ? (
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'descartar' }, 'Descartado.')}>
                      Descartar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Topic>
        <Topic title="Tu año en Instagram" text={year ? String(year.summary.year) : 'El resumen, listo para publicar'}>
          <div className="asks">
            <label className="field">
              Publicaciones
              <input inputMode="numeric" value={yearForm.posts} onChange={(event) => setYearForm({ ...yearForm, posts: event.target.value })} />
            </label>
            <label className="field">
              Reels
              <input inputMode="numeric" value={yearForm.reels} onChange={(event) => setYearForm({ ...yearForm, reels: event.target.value })} />
            </label>
            <label className="field">
              Historias
              <input inputMode="numeric" value={yearForm.stories} onChange={(event) => setYearForm({ ...yearForm, stories: event.target.value })} />
            </label>
            <label className="field">
              Momentos
              <input placeholder="Separados por comas" value={yearForm.moments} onChange={(event) => setYearForm({ ...yearForm, moments: event.target.value })} />
            </label>
            <label className="field">
              Temas
              <input placeholder="Separados por comas" value={yearForm.themes} onChange={(event) => setYearForm({ ...yearForm, themes: event.target.value })} />
            </label>
            <button
              type="button"
              className="chip"

              onClick={() =>
                void send(
                  {
                    action: 'ideasCYear',
                    posts: number(yearForm.posts),
                    reels: number(yearForm.reels),
                    stories: number(yearForm.stories),
                    topMoments: yearForm.moments
                      .split(',')
                      .map((one) => one.trim())
                      .filter(Boolean),
                    themes: yearForm.themes
                      .split(',')
                      .map((one) => one.trim())
                      .filter(Boolean),
                  },
                  'Datos guardados.',
                )
              }
            >
              Guardar datos
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCYearDo', do: 'reunir' }, 'Encargado a Helen.')}>
              Que lo reúna Helen
            </button>
          </div>
          {year ? (
            <div>
              <p>
                <strong>
                  {year.summary.year}
                  {year.summary.account ? ` · ${year.summary.account}` : ''}
                </strong>
                (datos de {year.summary.from === 'helen' ? 'Helen' : 'ti'}){year.proposal.missing.length ? ` · falta: ${year.proposal.missing.join('; ')}` : ' · propuesta lista'}
              </p>
              <ol>
                {year.proposal.slides.map((slide) => (
                  <li key={slide}>{slide}</li>
                ))}
              </ol>
              <details>
                <summary>Texto de la publicación</summary>
                <pre>{year.proposal.caption}</pre>
              </details>
              <p>
                <button
                  type="button"
                  className="chip"

                  disabled={Boolean(year.proposal.missing.length)}
                  onClick={() => {
                    if (window.confirm('¿Publicar este resumen exacto en Instagram, a través de Helen?')) void send({ action: 'ideasCYearDo', do: 'publicar' }, 'Publicación encargada a Helen.');
                  }}
                >
                  Publicar con mi sí
                </button>
              </p>
            </div>
          ) : (
            <p className="empty">Dime los números o que los reúna Helen. Se publica solo si tú quieres.</p>
          )}
        </Topic>
      </Topics>
      <Topics title="Para ti">
        <Topic title="Un pódcast de lo que quieras" text={podcast.shows.length ? podcast.shows.map(({ title }) => title).join(', ') : 'Con mi voz y sus fuentes'}>
          <div className="asks">
            <label className="field">
              Tema
              <input placeholder="Robótica" value={topic} onChange={(event) => setTopic(event.target.value)} />
            </label>
            <label className="field">
              Cada cuántos días
              <input inputMode="numeric" value={cadence} onChange={(event) => setCadence(event.target.value)} />
            </label>
            <label className="field">
              Minutos
              <input inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"

              onClick={() => topic.trim() && void send({ action: 'ideasCPodcast', topic: topic.trim(), cadenceDays: number(cadence), minutes: number(minutes) }, 'Pódcast creado.')}
            >
              Crear pódcast
            </button>
          </div>
          {podcast.shows.map((show) => (
            <div key={show.id}>
              <p>
                <span className="plain__two">
                  {show.title}
                  <small>{show.status === 'activo' ? `Cada ${show.cadenceDays} días, el siguiente ${dayName(`${show.nextDay}T12:00:00`, now)}` : 'En pausa'}</small>
                </span>
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCPodcastDo', show: show.id, do: 'episodio' }, 'Episodio preparado o encargado.')}>
                  Episodio de hoy
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => void send({ action: 'ideasCPodcastDo', show: show.id, do: show.status === 'activo' ? 'pausar' : 'reanudar' }, 'Pódcast actualizado.')}
                >
                  {show.status === 'activo' ? 'Pausar' : 'Reanudar'}
                </button>
              </p>
            </div>
          ))}
          {podcast.episodes.map((episode) => (
            <div key={episode.id}>
              <p>
                <span className="plain__two">
                  {episode.title}
                  {episode.sources.length > 0 && <small>De {[...new Set(episode.sources.map(({ source }) => source))].join(', ')}</small>}
                </span>
                <button type="button" className="chip" onClick={() => speak(episode.script.join(' '))}>
                  Escuchar
                </button>
                <button type="button" className="chip" onClick={stopSpeaking}>
                  Parar
                </button>
                {episode.audioUrl ? <a href={episode.audioUrl}>Audio</a> : null}
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCPodcastDo', do: 'escuchado' }, 'Apuntado como escuchado.')}>
                  Ya lo he oído
                </button>
              </p>
              <details>
                <summary>Guion</summary>
                {episode.script.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </details>
            </div>
          ))}
        </Topic>
        <Topic title="Novedades cerca de ti" text={local.area ?? 'Dime tu zona'}>
          <p>
            <input aria-label="Tu zona" placeholder={local.area ?? 'Tu barrio o pueblo'} value={area} onChange={(event) => setArea(event.target.value)} />
            <button type="button" className="chip" onClick={() => area.trim() && void send({ action: 'ideasCLocal', area: area.trim() }, 'Zona guardada.')}>
              Guardar zona
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCLocalDo', do: 'buscar' }, 'Novedades encargadas a Helen.')}>
              Buscar novedades
            </button>
          </p>
          <div className="asks">
            <label className="field">
              Fuente que miras
              <input placeholder="Ayuntamiento" value={sourceName} onChange={(event) => setSourceName(event.target.value)} />
            </label>
            <label className="field">
              Su dirección
              <input placeholder="https://… (si la sabes)" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() => sourceName.trim() && void send({ action: 'ideasCLocalSource', name: sourceName.trim(), url: sourceUrl.trim() || undefined }, 'Fuente guardada.')}
            >
              Añadir fuente
            </button>
          </div>
          {local.sources.length ? <p className="empty">Fuentes: {local.sources.map(({ name }) => name).join(', ')}</p> : null}
          {local.items.length ? (
            <ul className="plain">
              {local.items.map((item) => (
                <li key={item.id}>
                  <strong>{item.title}</strong>
                  {item.eventDay ? `, ${dayName(`${item.eventDay}T12:00:00`, now)}` : ''}. {item.detail}
                  <small>
                    {LOCAL_KINDS[item.kind]}. Lo cuenta {item.source}, {dayName(`${item.day}T12:00:00`, now)}
                  </small>
                  {item.url ? (
                    <>
                      · <a href={item.url}>fuente</a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Todavía nada. Cada novedad dirá quién la cuenta.</p>
          )}
        </Topic>
        <Topic title="Mover los muebles de una habitación" text={rooms.length ? rooms.map(({ plan }) => plan.name).join(', ') : 'En plano y en 3D'}>
          <div className="asks">
            <label className="field">
              Habitación
              <input placeholder="Mi cuarto" value={roomForm.name} onChange={(event) => setRoomForm({ ...roomForm, name: event.target.value })} />
            </label>
            <label className="field">
              Ancho en metros
              <input inputMode="decimal" value={roomForm.widthM} onChange={(event) => setRoomForm({ ...roomForm, widthM: event.target.value })} />
            </label>
            <label className="field">
              Fondo en metros
              <input inputMode="decimal" value={roomForm.depthM} onChange={(event) => setRoomForm({ ...roomForm, depthM: event.target.value })} />
            </label>
            <label className="field">
              Foto
              <input placeholder="Dónde está, si quieres usarla" value={roomForm.photoRef} onChange={(event) => setRoomForm({ ...roomForm, photoRef: event.target.value })} />
            </label>
            <button
              type="button"
              className="chip"

              onClick={() =>
                roomForm.name.trim() &&
                void send(
                  {
                    action: 'ideasCRoom',
                    name: roomForm.name.trim(),
                    widthM: number(roomForm.widthM) ?? 0,
                    depthM: number(roomForm.depthM) ?? 0,
                    photoRef: roomForm.photoRef.trim() || undefined,
                    consent: Boolean(roomForm.photoRef.trim()),
                  },
                  'Plano creado.',
                )
              }
            >
              Crear plano
            </button>
          </div>
          {rooms.map(({ plan, warnings, text }) => (
            <div key={plan.id}>
              <p>
                <strong>{plan.name}</strong> · {plan.widthM}×{plan.depthM} m{warnings.length ? ` · Ojo: ${warnings.join(' ')}` : ''}
                <select aria-label="Mueble a añadir" value={pieceKind} onChange={(event) => setPieceKind(event.target.value)}>
                  {Object.entries(FURNITURE_KINDS).map(([kind, base]) => (
                    <option key={kind} value={kind}>
                      {base.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomPiece', room: plan.id, kind: pieceKind }, 'Mueble añadido.')}>
                  Añadir mueble
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    if (window.confirm('¿Encargar a Helen la foto del nuevo diseño? Tu foto solo se usa para esto.'))
                      void send({ action: 'ideasCRoomPhoto', room: plan.id }, 'Foto encargada a Helen.');
                  }}
                >
                  Foto del nuevo diseño
                </button>
              </p>
              <p className="empty">Arrastra los muebles en el plano. {text}</p>
              <svg
                viewBox={`0 0 ${plan.widthM} ${plan.depthM}`}
                role="img"
                aria-label={`Plano de ${plan.name}`}
                className="floor"
                style={{ aspectRatio: `${plan.widthM} / ${plan.depthM}` }}
                onPointerMove={onDragMove}
                onPointerUp={onDragEnd}
              >
                {plan.furniture.map((piece) => {
                  const w = piece.rot === 90 ? piece.d : piece.w;
                  const d = piece.rot === 90 ? piece.w : piece.d;
                  const at = drag[piece.id] ?? piece;
                  return (
                    <g key={piece.id}>
                      <rect
                        x={at.x}
                        y={at.y}
                        width={w}
                        height={d}
                        rx={0.05}
                        fill={piece.kind === 'alfombra' ? 'rgba(180,120,60,0.35)' : 'rgba(70,130,200,0.55)'}
                        stroke="rgba(30,60,110,0.8)"
                        strokeWidth={0.02}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(event) => {
                          const svg = (event.currentTarget as Element).closest('svg') as SVGSVGElement | null;
                          if (!svg) return;
                          const rect = svg.getBoundingClientRect();
                          dragging.current = {
                            room: plan,
                            piece,
                            svg,
                            dx: ((event.clientX - rect.left) / rect.width) * plan.widthM - piece.x,
                            dy: ((event.clientY - rect.top) / rect.height) * plan.depthM - piece.y,
                          };
                          (event.target as Element).setPointerCapture?.(event.pointerId);
                        }}
                      />
                      <text x={at.x + w / 2} y={at.y + d / 2} textAnchor="middle" dominantBaseline="middle" fontSize={0.16} fill="currentColor" pointerEvents="none">
                        {piece.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <svg viewBox="-4.5 -3.2 9 6.4" role="img" aria-label={`Vista 3D de ${plan.name}`} className="floor">
                <polygon
                  points={[isoProject(0, 0, 0), isoProject(plan.widthM, 0, 0), isoProject(plan.widthM, plan.depthM, 0), isoProject(0, plan.depthM, 0)].map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="rgba(160,130,90,0.35)"
                  stroke="rgba(120,90,50,0.7)"
                  strokeWidth={0.03}
                />
                {[...plan.furniture]
                  .sort((a, b) => a.x + a.y - (b.x + b.y))
                  .map((piece) => {
                    const w = piece.rot === 90 ? piece.d : piece.w;
                    const d = piece.rot === 90 ? piece.w : piece.d;
                    const h = piece.kind === 'armario' || piece.kind === 'estanteria' ? 1.8 : piece.kind === 'alfombra' ? 0.03 : piece.kind === 'mesa' || piece.kind === 'escritorio' ? 0.75 : 0.55;
                    const top = [isoProject(piece.x, piece.y, h), isoProject(piece.x + w, piece.y, h), isoProject(piece.x + w, piece.y + d, h), isoProject(piece.x, piece.y + d, h)];
                    const front = [isoProject(piece.x, piece.y + d, h), isoProject(piece.x + w, piece.y + d, h), isoProject(piece.x + w, piece.y + d, 0), isoProject(piece.x, piece.y + d, 0)];
                    const side = [isoProject(piece.x + w, piece.y, h), isoProject(piece.x + w, piece.y + d, h), isoProject(piece.x + w, piece.y + d, 0), isoProject(piece.x + w, piece.y, 0)];
                    const points = (list: Array<[number, number]>) => list.map(([x, y]) => `${x},${y}`).join(' ');
                    return (
                      <g key={piece.id}>
                        <polygon points={points(front)} fill="rgba(70,130,200,0.45)" stroke="rgba(30,60,110,0.6)" strokeWidth={0.02} />
                        <polygon points={points(side)} fill="rgba(70,130,200,0.65)" stroke="rgba(30,60,110,0.6)" strokeWidth={0.02} />
                        <polygon points={points(top)} fill="rgba(110,170,235,0.85)" stroke="rgba(30,60,110,0.6)" strokeWidth={0.02} />
                        <text x={top[0]![0] + (top[2]![0] - top[0]![0]) / 2} y={top[0]![1] + (top[2]![1] - top[0]![1]) / 2} textAnchor="middle" fontSize={0.22} fill="currentColor">
                          {piece.name}
                        </text>
                      </g>
                    );
                  })}
              </svg>
              <ul className="plain">
                {plan.furniture.map((piece) => (
                  <li key={piece.id}>
                    <span className="plain__two">
                      {piece.name}
                      <small>
                        {piece.rot === 90 ? piece.d : piece.w} × {piece.rot === 90 ? piece.w : piece.d} m
                      </small>
                    </span>
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomMove', room: plan.id, piece: piece.id, rot: piece.rot === 90 ? 0 : 90 }, 'Mueble girado.')}>
                      Girar
                    </button>
                    <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomMove', room: plan.id, piece: piece.id, remove: true }, 'Mueble quitado.')}>
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Topic>
        <Topic title="Una web como esa que te gusta" text={webs.length ? `${webs.length === 1 ? 'Una guardada' : `${webs.length} guardadas`}` : 'Pásame la dirección'}>
          <div className="asks">
            <label className="field">
              Su dirección
              <input placeholder="https://la-web-que-te-gusta…" value={webUrl} onChange={(event) => setWebUrl(event.target.value)} />
            </label>
            <label className="field">
              Para qué la quieres
              <input value={webGoal} onChange={(event) => setWebGoal(event.target.value)} />
            </label>
            <button type="button" className="chip" onClick={() => webUrl.trim() && void send({ action: 'ideasCWeb', url: webUrl.trim(), goal: webGoal.trim() || undefined }, 'Web guardada.')}>
              Guardar web
            </button>
          </div>
          <p className="empty">Hago una tuya con esa idea, sin copiar código, textos ni imágenes. Ponerla en marcha lo decides tú.</p>
          {webs.map((clone) => (
            <div key={clone.id}>
              <p>
                <strong>{clone.url}</strong> · {clone.status}
                {clone.goal ? ` · ${clone.goal}` : ''}
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCWebDo', id: clone.id, do: 'analizar_helen' }, 'Análisis encargado a Helen.')}>
                  Analizar con Helen
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    if (window.confirm('¿Encargar a Helen tu versión propia en una rama, sin copiar nada de la original?'))
                      void send({ action: 'ideasCWebDo', id: clone.id, do: 'construir' }, 'Versión propia encargada.');
                  }}
                >
                  Construir la mía
                </button>
              </p>
              {clone.analysis ? (
                <p className="empty">
                  Estructura: {clone.analysis.structure.join(', ') || 'sin marcas claras'} · colores: {clone.analysis.colors.join(', ') || 'sin decir'} · tipografías:{' '}
                  {clone.analysis.fonts.join(', ') || 'sin decir'}
                </p>
              ) : null}
              {clone.proposal ? (
                <p>
                  Propuesta propia: {clone.proposal.sections.join('; ')}. Paleta: {clone.proposal.palette.join(', ')}. {clone.proposal.typography}.
                </p>
              ) : null}
            </div>
          ))}
        </Topic>
        <Topic title="Qué sé hacer" text={`${(tour.progress?.step ?? 0) + 1} de ${tour.steps.length}`}>
          <p>
            <strong>{tourStep.title}</strong>
          </p>
          <p>{tourStep.body}</p>
          <p>
            <button type="button" className="chip" onClick={() => speak(tourStep.say)}>
              Escuchar
            </button>
            <button
              type="button"
              className="chip"
              disabled={(tour.progress?.step ?? 0) === 0}
              onClick={() => void send({ action: 'ideasCTour', step: (tour.progress?.step ?? 0) - 1 }, 'Paso anterior.')}
            >
              Anterior
            </button>
            <button
              type="button"
              className="chip"

              disabled={(tour.progress?.step ?? 0) >= tour.steps.length - 1}
              onClick={() => void send({ action: 'ideasCTour', step: (tour.progress?.step ?? 0) + 1 }, 'Siguiente paso.')}
            >
              Siguiente
            </button>
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCTour', step: 0 }, 'Tour desde el principio.')}>
              Reiniciar
            </button>
          </p>
        </Topic>
      </Topics>
    </>
  );
}
