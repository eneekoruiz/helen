/** Turns a mood, a voice level and a gaze target into a pose, one time step after another. */
import type { HelenMood, Viseme } from './Helen3D';

type Vec3 = [number, number, number];
export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  lift: number;
  shiftX: number;
  shiftZ: number;
  bodyYaw: number;
  bodyRoll: number;
  lean: number;
  breath: number;
  bunPitch: number;
  bunRoll: number;
  sway: number;
  lidLeft: number;
  lidRight: number;
  lidLower: number;
  eyeSize: number;
  eyeSmile: number;
  pupil: number;
  lookX: number;
  lookY: number;
  browLeft: Vec3;
  browRight: Vec3;
  browWeight: number;
  mouthUp: number;
  mouthDown: number;
  mouthWide: number;
  smile: number;
  teeth: number;
  tongue: number;
  press: number;
  mouthShift: number;
  jaw: number;
  cheeks: number;
  blush: number;
}
/** What a mood asks for before life (blinks, breath, sway, voice) is added on top. */
interface Acting {
  yaw: number;
  pitch: number;
  roll: number;
  lift: number;
  near: number;
  lean: number;
  lids: number;
  lower: number;
  size: number;
  arc: number;
  pupil: number;
  lookX: number;
  lookY: number;
  attention: number;
  browL: Vec3;
  browR: Vec3;
  open: number;
  up: number;
  wide: number;
  smile: number;
  teeth: number;
  tongue: number;
  shift: number;
  blush: number;
  cheeks: number;
  breathRate: number;
  breathDepth: number;
  drift: number;
}

const REST: Acting = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  lift: 0,
  near: 0,
  lean: 0,
  lids: 0.2,
  lower: 0.16,
  size: 1,
  arc: 0.4,
  pupil: 0.43,
  lookX: 0,
  lookY: 0,
  attention: 1,
  browL: [0.006, 0.014, 0.008],
  browR: [0.006, 0.014, 0.008],
  open: 0,
  up: 0,
  wide: 0.155,
  smile: 0.056,
  teeth: 0,
  tongue: 0,
  shift: 0,
  blush: 0.42,
  cheeks: 0.35,
  breathRate: 0.24,
  breathDepth: 0.6,
  drift: 1,
};
const MOODS: Record<HelenMood, Acting> = {
  idle: REST,
  listening: {
    ...REST,
    roll: -0.13,
    pitch: 0.03,
    yaw: 0.05,
    near: 0.1,
    lean: 0.035,
    lids: 0.1,
    lower: 0.08,
    arc: 0.2,
    size: 1.04,
    pupil: 0.48,
    browL: [0.028, 0.04, 0.028],
    browR: [0.02, 0.028, 0.02],
    wide: 0.125,
    smile: 0.044,
    cheeks: 0.25,
    attention: 1.1,
    drift: 0.7,
  },
  thinking: {
    ...REST,
    yaw: 0.2,
    pitch: -0.1,
    roll: 0.07,
    lookX: 0.75,
    lookY: 0.95,
    attention: 0,
    lids: 0.12,
    lower: 0.04,
    arc: 0,
    browL: [-0.012, -0.006, 0],
    browR: [0.045, 0.062, 0.04],
    wide: 0.08,
    smile: 0.008,
    shift: 0.035,
    blush: 0.38,
    cheeks: 0.15,
    drift: 1.3,
  },
  speaking: { ...REST, browL: [0.014, 0.024, 0.014], browR: [0.014, 0.024, 0.014], smile: 0.036, cheeks: 0.25, drift: 1.2 },
  happy: {
    ...REST,
    pitch: -0.05,
    roll: 0.05,
    lift: 0.02,
    lids: 0.1,
    lower: 0.36,
    arc: 1,
    pupil: 0.48,
    browL: [0.03, 0.05, 0.03],
    browR: [0.03, 0.05, 0.03],
    open: 0.1,
    up: 0.004,
    wide: 0.17,
    smile: 0.075,
    teeth: 1,
    tongue: 1,
    blush: 0.75,
    cheeks: 1,
    breathRate: 0.4,
    drift: 1.2,
  },
  concerned: {
    ...REST,
    pitch: 0.07,
    roll: 0.09,
    near: 0.05,
    lids: 0.12,
    lower: 0.02,
    arc: 0,
    lookY: 0.12,
    browL: [0.062, 0.01, -0.035],
    browR: [0.062, 0.01, -0.035],
    wide: 0.098,
    smile: -0.02,
    blush: 0.32,
    cheeks: 0,
    breathRate: 0.28,
  },
  sleeping: {
    ...REST,
    pitch: 0.17,
    roll: -0.15,
    lift: -0.035,
    lids: 1,
    lower: 0,
    arc: 0,
    browL: [-0.012, 0, -0.012],
    browR: [-0.012, 0, -0.012],
    attention: 0,
    open: 0.016,
    up: 0.01,
    wide: 0.05,
    smile: 0.004,
    blush: 0.5,
    cheeks: 0.05,
    breathRate: 0.15,
    breathDepth: 1.25,
    drift: 0.25,
  },
};

/** Small things she does on her own while nobody asks for anything: tilt her head and smile, or check that the pencil is still there. */
const WHIMS: Acting[] = [
  { ...REST, roll: -0.11, yaw: -0.06, lids: 0.36, lower: 0.5, arc: 0.9, wide: 0.17, smile: 0.074, cheeks: 0.8, blush: 0.55 },
  {
    ...REST,
    pitch: -0.07,
    yaw: 0.06,
    lookX: 0.35,
    lookY: 1.05,
    attention: 0,
    lids: 0.08,
    lower: 0,
    arc: 0,
    browL: [0.03, 0.045, 0.03],
    browR: [0.03, 0.045, 0.03],
    wide: 0.12,
    smile: 0.04,
  },
];

interface Lips {
  open: number;
  up: number;
  wide: number;
  teeth: number;
  tongue: number;
  press: number;
}
const VISEMES: Record<Viseme, Lips> = {
  sil: { open: 0, up: 0, wide: 0.12, teeth: 0, tongue: 0, press: 0 },
  a: { open: 0.105, up: 0.03, wide: 0.128, teeth: 0.6, tongue: 1, press: 0 },
  e: { open: 0.05, up: 0.022, wide: 0.158, teeth: 1, tongue: 0.7, press: 0 },
  i: { open: 0.026, up: 0.02, wide: 0.17, teeth: 1, tongue: 0, press: 0 },
  o: { open: 0.062, up: 0.046, wide: 0.068, teeth: 0, tongue: 0.4, press: 0 },
  u: { open: 0.032, up: 0.03, wide: 0.042, teeth: 0, tongue: 0, press: 0 },
  m: { open: 0, up: 0, wide: 0.1, teeth: 0, tongue: 0, press: 1 },
};

export interface Cue {
  mood: HelenMood;
  level: number;
  viseme: Viseme | undefined;
  /** Where the pointer is, from the middle of the face, roughly -1..1. Null when nobody is pointing. */
  target: readonly [number, number] | null;
  calm: boolean;
}

/** Damped spring with a fixed cost, stable for any time step because it is integrated exactly enough in slices. */
class Spring {
  value = 0;
  velocity = 0;
  private readonly speed: number;
  private readonly damping: number;
  constructor(speed: number, damping: number) {
    this.speed = speed;
    this.damping = damping;
  }
  step(target: number, dt: number): number {
    const slices = Math.ceil(dt * 120);
    for (let i = 0, h = dt / slices; i < slices; i++) {
      this.velocity += (this.speed * this.speed * (target - this.value) - 2 * this.damping * this.speed * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class Performer {
  private time = 0;
  private mood: HelenMood = 'idle';
  private since = 0;
  private acting: Acting = structuredClone(REST);
  private blinkAt = 1.8;
  private blinkClock = 9;
  private glance: [number, number] = [0, 0];
  private glanceAt = 2.6;
  private focus = 0;
  private aim: [number, number] = [0, 0];
  private lips: Lips = { ...VISEMES.sil };
  private voice = 0;
  private talk = 0;
  private whim: Acting | undefined;
  private whimAt = 7;
  private breathPhase = 0;
  private readonly yaw = new Spring(7, 0.85);
  private readonly pitch = new Spring(7, 0.85);
  private readonly roll = new Spring(6, 0.8);
  private readonly lift = new Spring(11, 0.45);
  private readonly near = new Spring(6, 0.9);
  private readonly lean = new Spring(5, 0.9);
  private readonly gazeX = new Spring(34, 0.9);
  private readonly gazeY = new Spring(34, 0.9);
  private readonly bunRoll = new Spring(15, 0.22);
  private readonly bunPitch = new Spring(15, 0.22);
  private readonly sway = new Spring(9, 0.25);

  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  step(dt: number, cue: Cue): Pose {
    const { calm } = cue;
    dt = calm ? 1 : Math.min(Math.max(dt, 0), 0.1); // calm goes straight to the final expression
    this.time += dt;
    this.since += dt;
    if (cue.mood !== this.mood) {
      this.mood = cue.mood;
      this.since = 0;
      if (!calm && cue.mood === 'happy') this.lift.velocity += 1.1;
      if (!calm && (cue.mood === 'listening' || cue.mood === 'happy')) this.blinkClock = 0;
    }
    if (this.time > this.whimAt) {
      this.whim = this.whim ? undefined : WHIMS[Math.floor(this.random() * WHIMS.length)];
      this.whimAt = this.time + (this.whim ? 1.7 : 9 + this.random() * 9);
    }
    const goal = (cue.mood === 'idle' && !cue.target && !calm && this.whim) || MOODS[cue.mood],
      a = this.acting,
      k = calm ? 1 : ease(9, dt);
    for (const key of Object.keys(goal) as (keyof Acting)[]) {
      const to = goal[key],
        from = a[key];
      if (Array.isArray(to) && Array.isArray(from)) for (let i = 0; i < 3; i++) from[i]! += (to[i]! - from[i]!) * k;
      else (a[key] as number) += ((to as number) - (from as number)) * k;
    }
    const t = this.time,
      wave = (speed: number, phase: number) => Math.sin(t * speed + phase);
    const live = calm ? 0 : a.drift;

    // Voice: a quick attack and a slower release feel like breath behind the words.
    const level = cue.mood === 'speaking' || cue.mood === 'listening' ? Math.min(1, Math.max(0, cue.level || 0)) : 0;
    this.voice += (level - this.voice) * ease(level > this.voice ? 26 : 9, dt);
    const talking = cue.mood === 'speaking' ? 1 : 0;
    this.talk += (talking - this.talk) * (calm ? 1 : ease(14, dt));

    // Gaze: the pointer wins, then small glances that mostly come back to whoever is looking.
    if (t > this.glanceAt) {
      const away = this.random();
      this.glance = away < 0.55 ? [0, 0] : [(this.random() - 0.5) * 0.9, (this.random() - 0.5) * 0.5];
      this.glanceAt = t + 0.9 + this.random() * 2.6;
    }
    this.focus += ((cue.target && !calm ? 1 : 0) - this.focus) * ease(6, dt);
    if (cue.target) this.aim = [cue.target[0], cue.target[1]];
    const attend = Math.min(1, a.attention),
      follow = this.focus * attend,
      idle = (1 - this.focus) * attend * (calm ? 0 : 1);
    const reach = (v: number) => Math.tanh(v * 1.1);
    const headX = reach(this.aim[0]) * follow,
      headY = reach(this.aim[1]) * follow;
    const yaw = this.yaw.step(
      (calm ? 0 : a.yaw) +
        headX * 0.36 +
        this.glance[0] * idle * 0.1 +
        (wave(0.43, 0) * 0.022 + wave(0.71, 2) * 0.014) * live +
        wave(5.1, 1) * 0.02 * this.voice * talking,
      dt,
    );
    const pitch = this.pitch.step(
      (calm ? 0 : a.pitch) -
        headY * 0.2 -
        this.glance[1] * idle * 0.06 +
        (wave(0.51, 1) * 0.014 + wave(0.93, 4) * 0.008) * live +
        this.voice * talking * 0.05 * wave(6.3, 0) +
        (cue.mood === 'listening' ? this.voice * 0.05 : 0),
      dt,
    );
    const roll = this.roll.step(
      (calm ? 0 : a.roll) + wave(0.37, 3) * 0.016 * live - headX * 0.05 + wave(3.4, 0) * 0.022 * this.voice * talking,
      dt,
    );
    // The eyes get there first and the head catches up, so the pupils end up centred again.
    const lookX = this.gazeX.step(
      a.lookX + (reach(this.aim[0]) * follow + this.glance[0] * idle) * 1.05 - this.yaw.value * attend * 0.75,
      dt,
    );
    const lookY = this.gazeY.step(
      a.lookY + (reach(this.aim[1]) * follow + this.glance[1] * idle) * 1.05 + this.pitch.value * attend * 0.75,
      dt,
    );

    // Blink: down fast, up slower. Never while asleep or with reduced motion.
    this.blinkClock += dt;
    if (!calm && t > this.blinkAt && cue.mood !== 'sleeping') {
      this.blinkClock = 0;
      this.blinkAt = t + (this.random() < 0.16 ? 0.26 : 2 + this.random() * 3.8);
    }
    const b = this.blinkClock,
      blink = calm ? 0 : b < 0.07 ? b / 0.07 : b < 0.11 ? 1 : b < 0.27 ? 1 - (b - 0.11) / 0.16 : 0;
    const shut = blink * blink * (3 - 2 * blink);

    // Finishing something: she lands with closed, smiling eyes and then opens them.
    const beam =
      cue.mood === 'happy' ? (calm ? 0 : this.since < 1.15 ? Math.min(1, this.since * 9) : Math.max(0, 1 - (this.since - 1.15) * 5)) : 0;
    const lids = Math.max(a.lids + (lookY < 0 ? -lookY * 0.12 : 0), shut, beam);

    // Mouth: the viseme says the shape, the level how far it opens.
    const viseme = calm ? 'e' : (cue.viseme ?? (this.voice > 0.05 ? 'a' : 'sil'));
    const shape = talking ? (VISEMES[viseme] ?? VISEMES.sil) : VISEMES.sil;
    const loud = calm ? 1 : cue.viseme === undefined ? this.voice : 0.72 + 0.38 * this.voice,
      m = this.lips,
      mk = calm ? 1 : ease(24, dt);
    m.open += (shape.open * loud - m.open) * mk;
    m.up += (shape.up * loud - m.up) * mk;
    for (const key of ['wide', 'teeth', 'tongue', 'press'] as const) m[key] += (shape[key] - m[key]) * mk;
    const mouth = (rest: number, said: number) => rest + (said - rest) * this.talk;
    const mouthDown = mouth(a.open, m.open),
      mouthUp = mouth(a.up, m.up);

    const rate = a.breathRate * (1 + this.voice * 0.3);
    this.breathPhase += rate * dt * Math.PI * 2;
    const breath = calm ? 0 : (0.5 - 0.5 * Math.cos(this.breathPhase - 0.35 * Math.sin(this.breathPhase))) * a.breathDepth;

    const twirl = cue.mood === 'thinking' && !calm ? Math.sin(this.since * 2.3) * 0.05 : 0;
    const lively = calm ? 0 : 1;
    return {
      yaw,
      pitch,
      roll,
      lift: this.lift.step(calm ? 0 : a.lift, dt),
      shiftX: calm ? 0 : a.roll * -0.18,
      shiftZ: this.near.step(calm ? 0 : a.near, dt),
      bodyYaw: yaw * 0.16,
      bodyRoll: wave(0.29, 1) * 0.006 * live - roll * 0.06,
      lean: this.lean.step(calm ? 0 : a.lean, dt),
      breath,
      bunRoll: this.bunRoll.step(-(this.roll.velocity * 0.05 + this.yaw.velocity * 0.03) * lively, dt) + twirl,
      bunPitch: this.bunPitch.step(-(this.pitch.velocity * 0.06 + this.lift.velocity * 0.12) * lively, dt),
      sway: this.sway.step(-(this.yaw.velocity * 0.05 + this.roll.velocity * 0.04) * lively, dt),
      lidLeft: lids,
      lidRight: lids,
      lidLower: Math.max(a.lower, beam),
      eyeSize: a.size,
      eyeSmile: Math.max(beam, a.arc * (1 - shut * (1 - a.arc))),
      pupil: a.pupil,
      lookX,
      lookY,
      browLeft: this.brow(a.browL, talking),
      browRight: this.brow(a.browR, talking),
      browWeight: 1,
      mouthUp,
      mouthDown,
      mouthWide: mouth(a.wide, m.wide),
      smile: a.smile,
      teeth: mouth(a.teeth, m.teeth),
      tongue: mouth(a.tongue, m.tongue),
      press: mouth(0, m.press),
      mouthShift: a.shift,
      jaw: (mouthDown + mouthUp) * 0.38,
      cheeks: a.cheeks,
      blush: a.blush,
    };
  }

  private brow(base: Vec3, talking: number): Vec3 {
    // brows go up with every stressed word, hers or the one she is listening to
    const accent = this.voice * (talking ? 0.022 : 0.014) - (this.blinkClock < 0.2 ? 0.008 : 0);
    return [base[0] + accent, base[1] + accent, base[2] + accent * 0.7];
  }
}
