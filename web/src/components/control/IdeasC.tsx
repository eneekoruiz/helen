'use client';

import { useMemo, useRef, useState } from 'react';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { FURNITURE_KINDS, isoProject, LOCAL_KINDS, QUIZ_PROFILES, type Furniture, type QuizProfile, type RoomPlan } from '@/lib/ideasC';
import { pickVoice } from '@/lib/speech';

import { useData } from '../HelenProvider';

/**
 * Ideas C in Control (lote 9): daily crossword playable on screen, daily quiz,
 * topic podcast read with her existing voice, selfie/Christmas games and
 * generated videos as orders to Helen with his yes, year in Instagram as a
 * proposal, rearrangeable room in 2D and simple 3D, a web he likes rebuilt as
 * her own, local news with sources, and the animated tour. Photos stay his:
 * nothing is uploaded to a third party, published or paid for by herself.
 */

const big = { minHeight: 52, fontSize: '1.02rem', padding: '0.65rem 1rem' } as const;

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
  const [roomForm, setRoomForm] = useState({ name: '', widthM: '4', depthM: '3.5', photoRef: '' });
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
      <style>{`
        @keyframes ellen-tour-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @keyframes ellen-tour-blink { 0%,92%,100% { transform: scaleY(1) } 95% { transform: scaleY(0.1) } }
        @keyframes ellen-tour-talk { 0%,100% { transform: scaleY(0.35) } 50% { transform: scaleY(1) } }
      `}</style>

      <h2>Crucigrama de hoy: {crossword.puzzle.themeName}</h2>
      <p>
        Racha de {crossword.streak} {crossword.streak === 1 ? 'día' : 'días'} · {crossword.doneDays} terminados ·{' '}
        {crossword.progress?.solved.length ?? 0} de {crossword.puzzle.entries.length} palabras
        {crossword.progress?.doneAt ? ' · terminado hoy' : ''}
      </p>
      <div
        role="grid"
        aria-label={`Crucigrama de ${crossword.puzzle.themeName}`}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${crossword.puzzle.cols}, minmax(18px, 34px))`,
          gap: 2,
          overflowX: 'auto',
          paddingBottom: 8,
        }}
      >
        {crossword.puzzle.grid.flatMap((row, r) =>
          [...row].map((cell, c) => {
            const start = crossword.puzzle.entries.find((entry) => entry.row === r && entry.col === c);
            return (
              <div
                key={`${r}-${c}`}
                role="gridcell"
                aria-label={cell === '#' ? 'casilla negra' : `fila ${r + 1} columna ${c + 1}`}
                style={{
                  position: 'relative',
                  aspectRatio: '1',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  borderRadius: 4,
                  background: cell === '#' ? 'transparent' : 'var(--surface, rgba(127,127,127,0.14))',
                  border: cell === '#' ? 'none' : '1px solid rgba(127,127,127,0.45)',
                }}
              >
                {start ? <span style={{ position: 'absolute', top: 1, left: 3, fontSize: 9, fontWeight: 400 }}>{start.number}</span> : null}
                {cell === '.' ? (letters.get(`${r},${c}`) ?? '') : ''}
              </div>
            );
          }),
        )}
      </div>
      <ul className="plain">
        {crossword.puzzle.entries.map((entry) => (
          <li key={entry.id}>
            <label>
              {entry.number} {entry.dir === 'h' ? 'horizontal' : 'vertical'} ({entry.length}): {entry.clue}{' '}
              <input
                aria-label={`${entry.number} ${entry.dir === 'h' ? 'horizontal' : 'vertical'}`}
                value={guesses[entry.id] ?? crossword.progress?.guesses[entry.id] ?? ''}
                maxLength={entry.length + 2}
                onChange={(event) => setGuesses((before) => ({ ...before, [entry.id]: event.target.value }))}
                style={{ textTransform: 'uppercase' }}
              />
            </label>{' '}
            {crossword.progress?.solved.includes(entry.id) ? 'bien' : ''}
            {entry.answer ? ` · ${entry.answer}` : ''}
          </li>
        ))}
      </ul>
      <p>
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() => void send({ action: 'ideasCCrossword', guesses: { ...crossword.progress?.guesses, ...guesses } }, 'Crucigrama comprobado.')}
        >
          Comprobar
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasCCrosswordReveal' }, 'Soluciones enseñadas.')}>
          Ver solución
        </button>
      </p>

      <h2>Quiz de hoy</h2>
      {quiz.result ? (
        <p>
          Hoy te ha salido <strong>{QUIZ_PROFILES[quiz.result.profile].name.toLowerCase()}</strong>: {QUIZ_PROFILES[quiz.result.profile].does} Es un juego de
          gustos, no un diagnóstico. {quiz.historyText}
        </p>
      ) : (
        <>
          {quiz.today.questions.map((question) => (
            <fieldset key={question.id} style={{ border: 'none', padding: '0.4rem 0' }}>
              <legend>{question.ask}</legend>
              {question.options.map((option) => (
                <label key={option.profile} style={{ display: 'block', padding: '0.25rem 0' }}>
                  <input
                    type="radio"
                    name={question.id}
                    checked={quizAnswers[question.id] === option.profile}
                    onChange={() => setQuizAnswers((before) => ({ ...before, [question.id]: option.profile }))}
                  />{' '}
                  {option.text}
                </label>
              ))}
            </fieldset>
          ))}
          <p>
            <button
              type="button"
              className="chip"
              style={big}
              disabled={Object.keys(quizAnswers).length < quiz.today.questions.length}
              onClick={() => void send({ action: 'ideasCQuiz', answers: quizAnswers }, 'Quiz hecho.')}
            >
              Ver mi resultado
            </button>
          </p>
        </>
      )}
      {quiz.history.length ? (
        <p className="empty">Historial: {quiz.history.slice(0, 8).map(({ day, profile }) => `${day} ${QUIZ_PROFILES[profile].name.toLowerCase()}`).join(' · ')}</p>
      ) : null}

      <h2>Pódcast de un tema</h2>
      <p>
        <input aria-label="Tema del pódcast" placeholder="Tema, por ejemplo: robótica" value={topic} onChange={(event) => setTopic(event.target.value)} />{' '}
        <label>
          cada <input aria-label="Cada cuántos días" inputMode="numeric" value={cadence} onChange={(event) => setCadence(event.target.value)} style={{ width: 56 }} /> días
        </label>{' '}
        <label>
          <input aria-label="Minutos" inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} style={{ width: 56 }} /> minutos
        </label>{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() => topic.trim() && void send({ action: 'ideasCPodcast', topic: topic.trim(), cadenceDays: number(cadence), minutes: number(minutes) }, 'Pódcast creado.')}
        >
          Crear pódcast
        </button>
      </p>
      {podcast.shows.map((show) => (
        <div key={show.id}>
          <p>
            <strong>{show.title}</strong> · {show.topic} · cada {show.cadenceDays} días · {show.status} · siguiente el {show.nextDay}{' '}
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCPodcastDo', show: show.id, do: 'episodio' }, 'Episodio preparado o encargado.')}>
              Episodio de hoy
            </button>{' '}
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
            <strong>{episode.title}</strong> · {episode.status} · fuentes: {episode.sources.map(({ source, day }) => `${source} (${day})`).join(', ') || 'sin fuentes'}{' '}
            <button type="button" className="chip" onClick={() => speak(episode.script.join(' '))}>
              Escuchar con mi voz
            </button>{' '}
            <button type="button" className="chip" onClick={stopSpeaking}>
              Parar
            </button>{' '}
            {episode.audioUrl ? <a href={episode.audioUrl}>Audio</a> : null}{' '}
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

      <h2>Juegos y vídeos generados</h2>
      <p>
        Helen no tiene modelo de vídeo ni de imagen: prepara el encargo y lo genera Helen de Muse con tu sí. Tu foto o vídeo no se sube a terceros; si el generador lo
        exige o cuesta dinero, te lo dice antes. Nada se publica.
      </p>
      <p>
        <select aria-label="Plantilla" value={template} onChange={(event) => setTemplate(event.target.value)}>
          {allTemplates.map((one) => (
            <option key={`${one.kind}-${one.id}`} value={one.id}>
              {one.group}: {one.name}
            </option>
          ))}
        </select>{' '}
        <input aria-label="Dónde está tu foto o vídeo" placeholder="Dónde está tu foto/vídeo (Drive, móvil, enlace tuyo)" value={inputRef} onChange={(event) => setInputRef(event.target.value)} style={{ minWidth: 260 }} />{' '}
        <input aria-label="Qué quieres" placeholder="Qué quieres, en tus palabras" value={want} onChange={(event) => setWant(event.target.value)} style={{ minWidth: 220 }} />
      </p>
      <p className="empty">
        {chosen.skeleton} {chosen.note}
      </p>
      <label style={{ display: 'block', padding: '0.4rem 0' }}>
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Sí, usa mi foto/vídeo solo para este encargo y
        encárgaselo a Helen.
      </label>
      <p>
        <button
          type="button"
          className="chip"
          style={big}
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
              <strong>{order.title}</strong> · {order.status}
              {order.resultUrl ? (
                <>
                  {' '}
                  · <a href={order.resultUrl}>ver resultado</a>
                </>
              ) : null}
              {order.resultNote ? ` · ${order.resultNote}` : ''}{' '}
              {order.status === 'borrador' ? (
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'encargar' }, 'Encargado a Helen.')}>
                  Encargar con mi sí
                </button>
              ) : null}{' '}
              {order.status === 'listo' ? (
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'publicado' }, 'Apuntado como publicado por ti.')}>
                  Ya lo publiqué yo
                </button>
              ) : null}{' '}
              {order.status !== 'descartado' ? (
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCCreationDo', id: order.id, do: 'descartar' }, 'Descartado.')}>
                  Descartar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Galería vacía: elige una plantilla y lo encargamos.</p>
      )}

      <h2>Resumen del año en Instagram</h2>
      <p>
        <input aria-label="Publicaciones" placeholder="Publicaciones" inputMode="numeric" value={yearForm.posts} onChange={(event) => setYearForm({ ...yearForm, posts: event.target.value })} style={{ width: 130 }} />{' '}
        <input aria-label="Reels" placeholder="Reels" inputMode="numeric" value={yearForm.reels} onChange={(event) => setYearForm({ ...yearForm, reels: event.target.value })} style={{ width: 90 }} />{' '}
        <input aria-label="Historias" placeholder="Historias" inputMode="numeric" value={yearForm.stories} onChange={(event) => setYearForm({ ...yearForm, stories: event.target.value })} style={{ width: 110 }} />{' '}
        <input aria-label="Momentos" placeholder="Momentos, separados por comas" value={yearForm.moments} onChange={(event) => setYearForm({ ...yearForm, moments: event.target.value })} style={{ minWidth: 220 }} />{' '}
        <input aria-label="Temas" placeholder="Temas, separados por comas" value={yearForm.themes} onChange={(event) => setYearForm({ ...yearForm, themes: event.target.value })} style={{ minWidth: 200 }} />{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() =>
            void send(
              {
                action: 'ideasCYear',
                posts: number(yearForm.posts),
                reels: number(yearForm.reels),
                stories: number(yearForm.stories),
                topMoments: yearForm.moments.split(',').map((one) => one.trim()).filter(Boolean),
                themes: yearForm.themes.split(',').map((one) => one.trim()).filter(Boolean),
              },
              'Datos guardados.',
            )
          }
        >
          Guardar datos
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasCYearDo', do: 'reunir' }, 'Encargado a Helen.')}>
          Que lo reúna Helen
        </button>
      </p>
      {year ? (
        <div>
          <p>
            <strong>
              {year.summary.year}
              {year.summary.account ? ` · ${year.summary.account}` : ''}
            </strong>{' '}
            (datos de {year.summary.from === 'helen' ? 'Helen' : 'ti'})
            {year.proposal.missing.length ? ` · falta: ${year.proposal.missing.join('; ')}` : ' · propuesta lista'}
          </p>
          <ol>
            {year.proposal.slides.map((slide) => (
              <li key={slide}>{slide}</li>
            ))}
          </ol>
          <details>
            <summary>Texto de la publicación</summary>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{year.proposal.caption}</pre>
          </details>
          <p>
            <button
              type="button"
              className="chip"
              style={big}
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
        <p className="empty">Sin datos todavía: tráelos tú o que los reúna Helen. Publicar, solo con tu sí.</p>
      )}

      <h2>Habitación reordenable</h2>
      <p>
        <input aria-label="Nombre de la habitación" placeholder="Habitación, por ejemplo: mi cuarto" value={roomForm.name} onChange={(event) => setRoomForm({ ...roomForm, name: event.target.value })} />{' '}
        <label>
          <input aria-label="Ancho en metros" inputMode="decimal" value={roomForm.widthM} onChange={(event) => setRoomForm({ ...roomForm, widthM: event.target.value })} style={{ width: 64 }} /> ×{' '}
          <input aria-label="Fondo en metros" inputMode="decimal" value={roomForm.depthM} onChange={(event) => setRoomForm({ ...roomForm, depthM: event.target.value })} style={{ width: 64 }} /> m
        </label>{' '}
        <input aria-label="Foto de la habitación" placeholder="Foto tuya: dónde está (opcional)" value={roomForm.photoRef} onChange={(event) => setRoomForm({ ...roomForm, photoRef: event.target.value })} style={{ minWidth: 220 }} />{' '}
        <button
          type="button"
          className="chip"
          style={big}
          onClick={() =>
            roomForm.name.trim() &&
            void send(
              { action: 'ideasCRoom', name: roomForm.name.trim(), widthM: number(roomForm.widthM) ?? 0, depthM: number(roomForm.depthM) ?? 0, photoRef: roomForm.photoRef.trim() || undefined, consent: Boolean(roomForm.photoRef.trim()) },
              'Plano creado.',
            )
          }
        >
          Crear plano
        </button>
      </p>
      {rooms.map(({ plan, warnings, text }) => (
        <div key={plan.id}>
          <p>
            <strong>{plan.name}</strong> · {plan.widthM}×{plan.depthM} m{warnings.length ? ` · Ojo: ${warnings.join(' ')}` : ''}{' '}
            <select aria-label="Mueble a añadir" value={pieceKind} onChange={(event) => setPieceKind(event.target.value)}>
              {Object.entries(FURNITURE_KINDS).map(([kind, base]) => (
                <option key={kind} value={kind}>
                  {base.name}
                </option>
              ))}
            </select>{' '}
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomPiece', room: plan.id, kind: pieceKind }, 'Mueble añadido.')}>
              Añadir mueble
            </button>{' '}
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
            style={{ width: '100%', maxWidth: 560, aspectRatio: `${plan.widthM} / ${plan.depthM}`, background: 'rgba(127,127,127,0.10)', borderRadius: 8, touchAction: 'none' }}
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
          <svg viewBox="-4.5 -3.2 9 6.4" role="img" aria-label={`Vista 3D de ${plan.name}`} style={{ width: '100%', maxWidth: 560, background: 'rgba(127,127,127,0.06)', borderRadius: 8 }}>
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
                {piece.name} · {piece.rot === 90 ? piece.d : piece.w}×{piece.rot === 90 ? piece.w : piece.d} m{' '}
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomMove', room: plan.id, piece: piece.id, rot: piece.rot === 90 ? 0 : 90 }, 'Mueble girado.')}>
                  Girar
                </button>{' '}
                <button type="button" className="chip" onClick={() => void send({ action: 'ideasCRoomMove', room: plan.id, piece: piece.id, remove: true }, 'Mueble quitado.')}>
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Clonar una web que te gusta</h2>
      <p>
        <input aria-label="Dirección de la web" placeholder="https://la-web-que-te-gusta…" value={webUrl} onChange={(event) => setWebUrl(event.target.value)} style={{ minWidth: 280 }} />{' '}
        <input aria-label="Para qué la quieres" placeholder="Para qué la quieres" value={webGoal} onChange={(event) => setWebGoal(event.target.value)} style={{ minWidth: 200 }} />{' '}
        <button type="button" className="chip" style={big} onClick={() => webUrl.trim() && void send({ action: 'ideasCWeb', url: webUrl.trim(), goal: webGoal.trim() || undefined }, 'Web guardada.')}>
          Guardar web
        </button>
      </p>
      <p className="empty">Versión propia: sin copiar código, textos, imágenes ni marcas. Construir en rama con tu sí; desplegar, nunca sola.</p>
      {webs.map((clone) => (
        <div key={clone.id}>
          <p>
            <strong>{clone.url}</strong> · {clone.status}
            {clone.goal ? ` · ${clone.goal}` : ''}{' '}
            <button type="button" className="chip" onClick={() => void send({ action: 'ideasCWebDo', id: clone.id, do: 'analizar_helen' }, 'Análisis encargado a Helen.')}>
              Analizar con Helen
            </button>{' '}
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
              Estructura: {clone.analysis.structure.join(', ') || 'sin marcas claras'} · colores: {clone.analysis.colors.join(', ') || 'sin decir'} ·
              tipografías: {clone.analysis.fonts.join(', ') || 'sin decir'}
            </p>
          ) : null}
          {clone.proposal ? (
            <p>
              Propuesta propia: {clone.proposal.sections.join('; ')}. Paleta: {clone.proposal.palette.join(', ')}. {clone.proposal.typography}.
            </p>
          ) : null}
        </div>
      ))}

      <h2>Novedades cerca de ti</h2>
      <p>
        <input aria-label="Tu zona" placeholder={local.area ?? 'Tu zona, por ejemplo: tu barrio o pueblo'} value={area} onChange={(event) => setArea(event.target.value)} style={{ minWidth: 220 }} />{' '}
        <button type="button" className="chip" style={big} onClick={() => area.trim() && void send({ action: 'ideasCLocal', area: area.trim() }, 'Zona guardada.')}>
          Guardar zona
        </button>{' '}
        <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasCLocalDo', do: 'buscar' }, 'Novedades encargadas a Helen.')}>
          Buscar novedades
        </button>
      </p>
      <p>
        <input aria-label="Fuente local" placeholder="Fuente que miras, por ejemplo: ayuntamiento" value={sourceName} onChange={(event) => setSourceName(event.target.value)} style={{ minWidth: 220 }} />{' '}
        <input aria-label="Dirección de la fuente" placeholder="https://… (opcional)" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} style={{ minWidth: 220 }} />{' '}
        <button
          type="button"
          className="chip"
          onClick={() => sourceName.trim() && void send({ action: 'ideasCLocalSource', name: sourceName.trim(), url: sourceUrl.trim() || undefined }, 'Fuente guardada.')}
        >
          Añadir fuente
        </button>
      </p>
      {local.sources.length ? <p className="empty">Fuentes: {local.sources.map(({ name }) => name).join(', ')}</p> : null}
      {local.items.length ? (
        <ul className="plain">
          {local.items.map((item) => (
            <li key={item.id}>
              <strong>{LOCAL_KINDS[item.kind]}: {item.title}</strong>
              {item.eventDay ? ` · ${item.eventDay}` : ''} · {item.detail} · Lo cuenta {item.source}, el {item.day}
              {item.url ? (
                <>
                  {' '}
                  · <a href={item.url}>fuente</a>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin novedades con fuente todavía. Cada una llevará quién lo cuenta y cuándo.</p>
      )}

      <h2>Tour de capacidades</h2>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div
          aria-hidden="true"
          style={{
            width: 96,
            height: 96,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 30%, #ffe3b3, #f2b879)',
            position: 'relative',
            animation: 'ellen-tour-bob 2.4s ease-in-out infinite',
            flex: '0 0 auto',
          }}
        >
          <span style={{ position: 'absolute', top: 34, left: 26, width: 10, height: tourStep.face === 'guino' ? 2 : 12, borderRadius: 6, background: '#333', transformOrigin: 'center', animation: 'ellen-tour-blink 4s infinite' }} />
          <span style={{ position: 'absolute', top: 34, right: 26, width: 10, height: 12, borderRadius: 6, background: '#333', transformOrigin: 'center', animation: 'ellen-tour-blink 4s infinite' }} />
          <span
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 24,
              width: tourStep.face === 'seria' ? 26 : 34,
              height: tourStep.face === 'seria' ? 4 : 14,
              marginLeft: tourStep.face === 'seria' ? -13 : -17,
              borderRadius: tourStep.face === 'seria' ? 2 : '0 0 20px 20px',
              background: '#8a4b2a',
              transformOrigin: 'center',
              animation: 'ellen-tour-talk 0.9s ease-in-out infinite',
            }}
          />
        </div>
        <div style={{ flex: '1 1 260px' }}>
          <p>
            <strong>
              Paso {(tour.progress?.step ?? 0) + 1} de {tour.steps.length}: {tourStep.title}
            </strong>
          </p>
          <p>{tourStep.body}</p>
          <p>
            <button type="button" className="chip" style={big} onClick={() => speak(tourStep.say)}>
              Escuchar
            </button>{' '}
            <button type="button" className="chip" style={big} disabled={(tour.progress?.step ?? 0) === 0} onClick={() => void send({ action: 'ideasCTour', step: (tour.progress?.step ?? 0) - 1 }, 'Paso anterior.')}>
              Anterior
            </button>{' '}
            <button
              type="button"
              className="chip"
              style={big}
              disabled={(tour.progress?.step ?? 0) >= tour.steps.length - 1}
              onClick={() => void send({ action: 'ideasCTour', step: (tour.progress?.step ?? 0) + 1 }, 'Siguiente paso.')}
            >
              Siguiente
            </button>{' '}
            <button type="button" className="chip" style={big} onClick={() => void send({ action: 'ideasCTour', step: 0 }, 'Tour desde el principio.')}>
              Reiniciar
            </button>
          </p>
          {tour.progress?.doneAt ? <p className="empty">Tour terminado. Puedes repetirlo cuando quieras.</p> : null}
        </div>
      </div>
    </>
  );
}
