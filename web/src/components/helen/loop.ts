/** Keeps Helen alive on a canvas: loads her, draws only when somebody can see her and lets the pointer catch her eye. */
import type { RefObject } from 'react';
import type { HelenMood, Viseme } from './Helen3D';
import { Performer } from './performer';
import { faceAt, Stage } from './stage';

export interface Direction {
  mood: HelenMood;
  hour?: number;
  level?: RefObject<number>;
  viseme?: RefObject<Viseme>;
}

/** Pixels are the whole cost on a phone: at most twice the CSS size, and never more than this many. */
const MAX_DENSITY = 2;
const MAX_PIXELS = 1_500_000;
const MIN_DENSITY = 0.75;

let mesh: Promise<ArrayBuffer> | undefined;
const loadMesh = () =>
  (mesh ??= fetch('/helen/helen.mesh')
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`Helen mesh: ${response.status}`))))
    .catch((error: unknown) => {
      mesh = undefined; // the next mount tries again
      throw error;
    }));

const clock = () => {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
};

/** Starts the show and returns how to stop it. `onLive` says whether the canvas has something to look at. */
export function play(canvas: HTMLCanvasElement, direct: () => Direction, onLive: (live: boolean) => void): () => void {
  const performer = new Performer();
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  const listeners = new AbortController();
  const on = { signal: listeners.signal };
  let stage: Stage | undefined,
    frame = 0,
    last = 0,
    drawn = 0,
    visible = true,
    stale = true;
  let density = MAX_DENSITY,
    pace = 16,
    paced = 0,
    settled = false;
  let trial: { from: number; pace: number } | undefined;
  let pointer = { x: 0, y: 0, until: 0 };
  let seen = '';

  const target = (now: number): [number, number] | null => {
    if (now > pointer.until) return null;
    const box = canvas.getBoundingClientRect(),
      face = faceAt(box.width, box.height);
    return [(pointer.x - box.left - face.x) / (face.unit * 1.7), (box.top + face.y - pointer.y) / (face.unit * 1.7)];
  };

  /** A device that cannot keep up gets fewer pixels. If that does not help, something else sets the pace (iPhones in low power mode) and they come back. */
  const adapt = (gap: number) => {
    if (settled || gap > 250) return;
    pace += (gap - pace) * 0.08;
    if (++paced < 50) return;
    paced = 0;
    const before = density;
    if (trial && pace > trial.pace * 0.85) [density, settled] = [trial.from, true];
    else if (pace > 24 && density > MIN_DENSITY) {
      const now = Math.min(density, devicePixelRatio || 1);
      trial = { from: now, pace };
      density = Math.max(MIN_DENSITY, now * 0.7);
    } else trial = undefined;
    stale ||= density !== before;
  };

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const gap = now - last;
    last = now;
    if (!stage) return;
    const { mood, hour = clock(), level, viseme } = direct();
    const calm = quiet.matches;
    // With reduced motion there is nothing to animate: a new picture only when the expression or the light changes.
    const expression = `${mood} ${hour}`;
    if (calm && !stale && expression === seen) return;
    seen = expression;
    // Talking and following a finger need sixty frames a second. Breathing looks the same with thirty.
    const busy = mood === 'speaking' || mood === 'listening' || now < pointer.until;
    if (!calm) adapt(gap);
    if (!stale && now - drawn < (busy ? 12 : 30)) return;

    if (stale) {
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height) return;
      stage.resize(width, height, Math.min(devicePixelRatio || 1, density, Math.sqrt(MAX_PIXELS / (width * height))));
      stale = false;
    }
    const pose = performer.step((now - drawn) / 1000, {
      mood,
      level: level?.current ?? 0,
      viseme: viseme?.current,
      target: calm ? null : target(now),
      calm,
    });
    drawn = now;
    stage.draw(pose, hour);
  };

  const awake = () => {
    const run = visible && !document.hidden && !!stage;
    if (run && !frame) {
      last = drawn = performance.now();
      frame = requestAnimationFrame(tick);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };

  const raise = async () => {
    try {
      const file = await loadMesh();
      if (listeners.signal.aborted) return;
      stage = new Stage(canvas, file);
      stale = true;
      awake();
      requestAnimationFrame(() => onLive(!!stage));
    } catch (error) {
      if (!listeners.signal.aborted) console.warn('Helen stays as a picture:', error);
    }
  };

  const resized = new ResizeObserver(() => (stale = true));
  const inView = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    awake();
  });
  resized.observe(canvas);
  inView.observe(canvas);
  document.addEventListener('visibilitychange', awake, on);
  quiet.addEventListener('change', () => (stale = true), on);
  const look = (event: PointerEvent) =>
    (pointer = { x: event.clientX, y: event.clientY, until: performance.now() + (event.pointerType === 'mouse' ? 5000 : 2200) });
  addEventListener('pointermove', look, { ...on, passive: true });
  addEventListener('pointerdown', look, { ...on, passive: true });
  // iOS takes the context away from pages it puts to sleep.
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      stage = undefined;
      onLive(false);
      awake();
    },
    on,
  );
  canvas.addEventListener('webglcontextrestored', () => void raise(), on);
  void raise();

  return () => {
    listeners.abort();
    resized.disconnect();
    inView.disconnect();
    cancelAnimationFrame(frame);
    stage?.dispose();
    stage = undefined;
  };
}
