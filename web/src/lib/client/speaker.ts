import { pickVoice, speakable, takeSentences, visemeAt, type Viseme } from '../speech';

/** Reads the answer aloud with the voice of the device while it is still being written, and moves the mouth to it. */
export class Speaker {
  readonly viseme: { current: Viseme } = { current: 'sil' };
  readonly level = { current: 0 };
  private buffer = '';
  private pending = 0;
  private open = false;
  private frame = 0;
  private now = { text: '', char: 0, at: 0, pace: 15 };
  private patience: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly options: () => { voice: string | null; rate: number },
    private readonly onChange: (speaking: boolean) => void,
  ) {}

  static get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /** iPhone only lets a page talk after it has talked inside a tap. */
  unlock(): void {
    if (Speaker.supported && !window.speechSynthesis.speaking) window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  }

  say(text: string): void {
    this.open = true;
    this.buffer += text;
    this.flush(false);
  }

  /** Nothing else is coming: say what is left. */
  end(): void {
    this.open = false;
    this.flush(true);
    if (this.pending === 0) this.settle();
  }

  stop(): void {
    this.buffer = '';
    this.open = false;
    this.pending = 0;
    if (Speaker.supported) window.speechSynthesis.cancel();
    this.settle();
  }

  private flush(done: boolean): void {
    const { ready, rest } = takeSentences(this.buffer, done);
    this.buffer = rest;
    for (const sentence of ready) this.queue(speakable(sentence));
  }

  private queue(text: string): void {
    if (!text || !Speaker.supported) return;
    const { voice, rate } = this.options();
    const utterance = new SpeechSynthesisUtterance(text);
    const chosen = pickVoice(window.speechSynthesis.getVoices(), voice);
    utterance.lang = chosen?.lang ?? 'es-ES';
    if (chosen) utterance.voice = chosen;
    utterance.rate = rate;
    utterance.onstart = () => {
      this.now = { text, char: 0, at: performance.now(), pace: 15 * rate };
      this.onChange(true);
      if (!this.frame) this.frame = requestAnimationFrame(this.move);
    };
    // Word by word when the voice reports it, so the mouth never drifts from the sound.
    utterance.onboundary = (event) => {
      this.now.char = event.charIndex;
      this.now.at = performance.now();
    };
    utterance.onend = utterance.onerror = () => {
      this.pending = Math.max(0, this.pending - 1);
      if (this.pending === 0 && !this.open) this.settle();
    };
    this.pending += 1;
    window.speechSynthesis.speak(utterance);
    this.wait(text.length, rate);
  }

  /** Some browsers never say that a phrase has ended, or never start it: she cannot stay talking forever. */
  private wait(letters: number, rate: number): void {
    clearTimeout(this.patience);
    this.patience = setTimeout(() => this.stop(), 8_000 + (letters / (8 * rate)) * 1000 * Math.max(1, this.pending));
  }

  private readonly move = () => {
    const { text, char, at, pace } = this.now;
    const index = Math.floor(char + ((performance.now() - at) / 1000) * pace);
    const mouth = index < text.length ? visemeAt(text, index) : 'sil';
    this.viseme.current = mouth;
    const target = mouth === 'sil' ? 0 : mouth === 'm' ? 0.25 : 0.75;
    this.level.current += (target - this.level.current) * 0.35;
    this.frame = requestAnimationFrame(this.move);
  };

  private settle(): void {
    clearTimeout(this.patience);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.viseme.current = 'sil';
    this.level.current = 0;
    this.onChange(false);
  }
}
