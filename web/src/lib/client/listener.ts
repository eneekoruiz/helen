import { joinHeard, silenceToSend } from '../speech';

export interface ListenerEvents {
  /** What it understands so far. Only while dictating: a recording has no text until the server hears it. */
  onHearing(text: string): void;
  onText(text: string): void;
  onAudio(audio: { data: string; mime: string }): void;
  /** It stopped without anything to send. */
  onNothing(reason: 'silence' | 'cancelled' | 'denied' | 'unsupported'): void;
}

/** On the iPhone, an open microphone sends her voice to the earpiece unless the page says it does both. */
function audioFor(use: 'play-and-record' | 'auto'): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = use;
}

const MAX_MS = 90_000;
const FIRST_WORD_MS = 8_000;
const RECORDER_ONLY = 'helen:recorder';

/** The dictation of the iPhone does not work in an app opened from the home screen: record and let the model listen. */
function canDictate(): boolean {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const installedApple = 'standalone' in navigator && navigator.standalone === true;
  // The dictation of the browser needs the network: without it, what he says is recorded and waits.
  return Boolean(Recognition) && navigator.onLine && !installedApple && sessionStorage.getItem(RECORDER_ONLY) === null;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** One turn of listening: from the tap to the text (or the audio) that is sent. */
export class Listener {
  readonly level = { current: 0 };
  private stopNow: ((send: boolean) => void) | null = null;

  constructor(private readonly on: ListenerEvents) {}

  get active(): boolean {
    return this.stopNow !== null;
  }

  /** Call it inside the tap: Safari only opens the microphone there. */
  start(): void {
    if (this.active) return;
    if (canDictate()) this.dictate();
    else void this.record();
  }

  /** Send what there is without waiting for the silence. */
  finish(): void {
    this.stopNow?.(true);
  }

  cancel(): void {
    this.stopNow?.(false);
  }

  private dictate(): void {
    const Recognition = (window.SpeechRecognition ?? window.webkitSpeechRecognition)!;
    const recognition = new Recognition();
    recognition.lang = 'es-ES';
    recognition.continuous = true;
    recognition.interimResults = true;
    let text = '';
    let over = false;
    let quiet = setTimeout(() => close('silence'), FIRST_WORD_MS);
    const limit = setTimeout(() => close('send'), MAX_MS);
    const calm = setInterval(() => (this.level.current *= 0.8), 60);

    const close = (how: 'send' | 'silence' | 'cancelled' | 'record') => {
      if (over) return;
      over = true;
      this.stopNow = null;
      clearTimeout(quiet);
      clearTimeout(limit);
      clearInterval(calm);
      this.level.current = 0;
      recognition.onresult = recognition.onerror = recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // It had already stopped by itself.
      }
      if (how === 'record') void this.record();
      else if (how === 'cancelled') this.on.onNothing('cancelled');
      else if (text) this.on.onText(text);
      else this.on.onNothing('silence');
    };

    recognition.onresult = (event) => {
      text = joinHeard(Array.from({ length: event.results.length }, (_, i) => event.results[i]![0]!.transcript));
      this.level.current = Math.min(1, this.level.current + 0.45);
      this.on.onHearing(text);
      clearTimeout(quiet);
      quiet = setTimeout(() => close('send'), silenceToSend(text));
    };
    recognition.onerror = (event) => {
      const code = (event as Event & { error?: string }).error;
      if (code === 'no-speech' || code === 'aborted') return close(text ? 'send' : 'silence');
      // Blocked, no network or no Spanish here: the recorder also tells a denied microphone apart.
      if (code !== 'network') sessionStorage.setItem(RECORDER_ONLY, '1');
      close(text ? 'send' : 'record');
    };
    recognition.onend = () => close('send');
    this.stopNow = (send) => close(send ? 'send' : 'cancelled');
    try {
      recognition.start();
    } catch {
      close('record');
    }
  }

  private async record(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return this.on.onNothing('unsupported');
    audioFor('play-and-record');
    const context = new AudioContext();
    let cancelled = false;
    this.stopNow = () => (cancelled = true);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      this.stopNow = null;
      audioFor('auto');
      void context.close();
      return this.on.onNothing(error instanceof DOMException && error.name === 'NotFoundError' ? 'unsupported' : 'denied');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
    const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);

    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    void context.resume();
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let floor = 0.01;
    let spokenMs = 0;
    let lastVoice = started;
    let before = started;

    const close = (send: boolean) => {
      if (!this.stopNow) return;
      this.stopNow = null;
      clearInterval(meter);
      this.level.current = 0;
      recorder.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        void context.close();
        audioFor('auto');
        if (!send) return this.on.onNothing('cancelled');
        if (spokenMs < 250) return this.on.onNothing('silence');
        const blob = new Blob(chunks, { type: recorder.mimeType || mime });
        void toBase64(blob).then((data) => this.on.onAudio({ data, mime: blob.type.split(';')[0]! || 'audio/webm' }));
      };
      recorder.stop();
    };

    const meter = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loud = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      const now = performance.now();
      const talking = loud > Math.max(0.012, floor * 2.6);
      if (talking) {
        spokenMs += now - before;
        lastVoice = now;
      } else {
        floor += (loud - floor) * 0.05;
      }
      before = now;
      this.level.current += (Math.min(1, loud * 9) - this.level.current) * 0.4;
      const pause = spokenMs < 2500 ? 1500 : 2400;
      if (spokenMs >= 250 ? now - lastVoice > pause : now - started > FIRST_WORD_MS) close(true);
      else if (now - started > MAX_MS) close(true);
    }, 50);

    recorder.start();
    this.stopNow = close;
    if (cancelled) close(false);
  }
}
