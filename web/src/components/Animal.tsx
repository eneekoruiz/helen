import type { ReactNode } from 'react';

import type { Animal as Kind, Mood } from '@/lib/cara';

const INK = '#1b2040';
/** The faces with the eyes open. */
const EYES = ['idle', 'listening', 'thinking', 'speaking', 'concerned', 'surprised', 'tired'];

/** Two eyes that take what is said: open, laughing or shut. `x` is how far each one is from the middle. */
function Eyes({ mood, x = 15, y = 60, r = 8.5, iris = INK }: { mood: Mood; x?: number; y?: number; r?: number; iris?: string }) {
  if (!EYES.includes(mood))
    return (
      <g fill="none" stroke={iris} strokeWidth="3.6" strokeLinecap="round">
        {[60 - x, 60 + x].map((cx) => (
          <path key={cx} d={mood === 'sleeping' ? `M${cx - r + 1} ${y}q${r - 1} ${r - 2} ${2 * (r - 1)} 0` : `M${cx - r + 1} ${y + 3}q${r - 1} ${-r - 2} ${2 * (r - 1)} 0`} />
        ))}
      </g>
    );
  const look = mood === 'thinking' ? [2.6, -3] : mood === 'concerned' ? [0, 1.4] : [0, 0];
  const wide = mood === 'surprised' ? 1.16 : mood === 'listening' ? 1.06 : 1;
  return (
    <g className="animal__eyes">
      {[60 - x, 60 + x].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy={y} rx={r * wide} ry={(r + 1) * wide} fill="#fff" />
          <circle className="animal__iris" cx={cx + look[0]!} cy={y + look[1]!} r={mood === 'surprised' ? r * 0.46 : r * 0.62} fill={iris} />
          <circle cx={cx + look[0]! + r * 0.22} cy={y + look[1]! - r * 0.26} r={r * 0.2} fill="#fff" />
        </g>
      ))}
    </g>
  );
}

/** Over the eyes: only when they say something. */
function Brows({ mood, x = 15, y = 46, color = INK }: { mood: Mood; x?: number; y?: number; color?: string }) {
  const tilt = { concerned: 4, tired: 2, thinking: -1, surprised: -1 }[mood as string];
  if (tilt === undefined) return null;
  const up = mood === 'surprised' ? -4 : 0;
  return (
    <g fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round">
      <path d={`M${60 - x - 7} ${y + up + tilt}L${60 - x + 6} ${y + up - tilt}`} />
      <path d={mood === 'thinking' ? `M${60 + x - 6} ${y - 4}L${60 + x + 7} ${y - 3}` : `M${60 + x - 6} ${y + up - tilt}L${60 + x + 7} ${y + up + tilt}`} />
    </g>
  );
}

function Mouth({ mood, y = 78, w = 7, color = INK }: { mood: Mood; y?: number; w?: number; color?: string }) {
  if (mood === 'speaking') return <ellipse className="animal__talk" cx="60" cy={y + 1} rx={w * 0.8} ry="5" fill={color} />;
  if (mood === 'surprised') return <ellipse cx="60" cy={y + 1} rx="3.6" ry="4.6" fill={color} />;
  if (mood === 'happy') return <path d={`M${60 - w - 1} ${y - 2}h${2 * w + 2}q-1 ${w + 4} ${-w - 1} ${w + 4}t${-w - 1} ${-w - 4}z`} fill={color} />;
  const bend = { concerned: -4, tired: 0, sleeping: 2, thinking: 1.5 }[mood as string] ?? 5;
  return <path d={`M${60 - w} ${y + (bend < 0 ? 3 : 0)}q${w} ${bend} ${2 * w} 0`} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />;
}

/** The fox, by day or by night. */
function Fox({ mood, fur, dark, light, shut, children }: { mood: Mood; fur: string; dark: string; light: string; /** The line of its eyes when they are closed. */ shut?: string; children?: ReactNode }) {
  return (
    <>
      <path d="M30 122c0-20 13-30 30-30s30 10 30 30z" fill={fur} />
      <path d="M46 122c0-15 5-24 14-24s14 9 14 24z" fill={light} />
      <g className="animal__ear">
        <path d="M24 52 27 13q1-4 5-1l22 21z" fill={fur} />
        <path d="M31 41 32 22l12 13z" fill={dark} />
      </g>
      <path d="M96 52 93 13q-1-4-5-1L66 33z" fill={fur} />
      <path d="M89 41 88 22 76 35z" fill={dark} />
      <path d="M60 30c22 0 38 13 39 30 1 9-6 13-14 18-8 6-14 20-25 20S43 84 35 78c-8-5-15-9-14-18 1-17 17-30 39-30z" fill={fur} />
      <path d="M21 62c10-3 24 2 31 12 4 5 5 8 8 8s4-3 8-8c7-10 21-15 31-12-1 8-7 11-14 16-8 6-14 20-25 20S43 84 35 78c-7-5-13-8-14-16z" fill={light} />
      <Eyes mood={mood} x={17} y={58} r={7.6} iris={EYES.includes(mood) ? undefined : shut} />
      <Brows mood={mood} x={17} y={45} color={dark} />
      <path d="M53 76q7-4 14 0 0 6-7 8-7-2-7-8z" fill={INK} />
      <Mouth mood={mood} y={89} w={5} />
      {children}
    </>
  );
}

const DRAWN: Record<Kind, (mood: Mood, washing?: boolean) => ReactNode> = {
  // The boss: everything in its hands at once.
  pulpo: (mood, washing) => (
    <g transform="translate(5.4 7) scale(0.91)">
      <g fill="none" strokeLinecap="round" stroke="#e25a4b" strokeWidth="13">
        <path d="M42 82c-2 14-10 24-22 27" />
        <path d="M78 82c2 14 10 24 22 27" />
        <path d="M60 84v34" />
      </g>
      <g className="animal__arm animal__arm--left">
        <path d="M35 74C27 90 13 88 13 72" fill="none" stroke="#ff7a68" strokeWidth="12" strokeLinecap="round" />
        <g transform="rotate(-10 14 62)">
          <rect x="1" y="44" width="25" height="30" rx="4" fill="#fff" />
          <path d="m6 53 2 2 3.5-4M6 63l2 2 3.5-4M15 53.5h7M15 63.5h7" fill="none" stroke="#2340c7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
      <g className="animal__arm">
        {washing ? (
          <g transform="rotate(12 107 56)">
            <path d="M99 32h15v22c0 5 3 6 7 8 5 3 3 11-4 11h-9c-6 0-9-4-9-9z" fill="#fff" />
            <path d="M99 32h15v7H99zM99 44h15v4H99z" fill="#2340c7" />
          </g>
        ) : (
          <g transform="rotate(24 107 58)">
            <path d="M103 36h8v26h-8z" fill="#ffc93c" />
            <path d="M103 62h8l-4 9z" fill="#ffe9b8" />
            <path d="M103 30h8v6h-8z" fill="#ff9b8c" />
          </g>
        )}
        <path d="M85 74c8 16 22 14 22-2" fill="none" stroke="#ff7a68" strokeWidth="12" strokeLinecap="round" />
      </g>
      <path d="M50 84c-1 16-6 26-15 34M70 84c1 16 6 26 15 34" fill="none" stroke="#ff7a68" strokeWidth="12" strokeLinecap="round" />
      <path d="M60 14c23 0 37 17 37 39 0 14-5 20-6 28-1 7-9 9-15 6-5-3-10-3-16-3s-11 0-16 3c-6 3-14 1-15-6-1-8-6-14-6-28 0-22 14-39 37-39z" fill="#ff7a68" />
      <path d="M41 24c8-6 20-7 28-4-14 0-26 5-33 18-3 5-7 3-6-1 2-5 6-10 11-13z" fill="#ff9d8e" />
      <Eyes mood={mood} />
      <Brows mood={mood} />
      <circle cx="33" cy="72" r="5" fill="#ff5c4d" opacity="0.55" />
      <circle cx="87" cy="72" r="5" fill="#ff5c4d" opacity="0.55" />
      <Mouth mood={mood} y={74} />
    </g>
  ),
  despertador: (mood) => (
    <g className="animal__ring">
      <path d="m36 100-8 14M84 100l8 14" stroke="#c98a00" strokeWidth="9" strokeLinecap="round" />
      <path d="M60 24V12" stroke="#c98a00" strokeWidth="6" strokeLinecap="round" />
      <path d="M14 40a21 21 0 0 1 34-20zM106 40a21 21 0 0 0-34-20z" fill="#ffc93c" />
      <circle cx="60" cy="66" r="42" fill="#ffb81c" />
      <circle cx="60" cy="66" r="33" fill="#fffaf0" />
      <path d="M60 37v5M60 90v5M31 66h5M84 66h5" stroke="#d9c9a4" strokeWidth="3" strokeLinecap="round" />
      <Eyes mood={mood} x={13} y={61} r={7.5} />
      <Brows mood={mood} x={13} y={48} />
      <Mouth mood={mood} y={77} />
    </g>
  ),
  zorro: (mood) => (
    <Fox mood={mood} fur="#f5852a" dark="#7c3513" light="#fff4e6">
      <path d="M20 60C16 24 38 8 60 8s44 16 40 52" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <rect x="9" y="48" width="17" height="29" rx="8" fill="#2340c7" />
      <rect x="94" y="48" width="17" height="29" rx="8" fill="#2340c7" />
      <path d="M13 56v13M107 56v13" stroke="#8ea6ff" strokeWidth="3" strokeLinecap="round" />
    </Fox>
  ),
  nocturno: (mood) => (
    <>
      <path d="M64 4a11 11 0 1 0 7 17A9 9 0 0 1 64 4z" fill="#ffe08a" />
      <path d="m13 72 1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5zM107 82l1.2 3.2 3.2 1.2-3.2 1.2-1.2 3.2-1.2-3.2-3.2-1.2 3.2-1.2z" fill="#ffe08a" />
      <Fox mood={mood} fur="#454c8c" dark="#23274f" light="#c9cff2" shut="#c9cff2" />
    </>
  ),
  mapache: (mood) => (
    <g transform="translate(6 -1) scale(0.9)">
      <path d="M24 136V122c0-20 15-29 36-29s36 9 36 29v14z" fill="#7d879b" />
      <path d="M44 136V122c0-14 6-22 16-22s16 8 16 22v14z" fill="#dfe4ee" />
      <path d="M88 99 40 118" stroke="#ffc93c" strokeWidth="7" strokeLinecap="round" />
      <rect x="22" y="106" width="28" height="24" rx="6" fill="#e0a512" />
      <path d="M22 114h28" stroke="#ffc93c" strokeWidth="6" />
      <g className="animal__ear">
        <circle cx="29" cy="28" r="14" fill="#7d879b" />
        <circle cx="29" cy="29" r="7.5" fill="#3a4158" />
      </g>
      <circle cx="91" cy="28" r="14" fill="#7d879b" />
      <circle cx="91" cy="29" r="7.5" fill="#3a4158" />
      <path d="M60 18c26 0 41 17 41 38 0 24-19 42-41 42S19 80 19 56c0-21 15-38 41-38z" fill="#97a1b5" />
      <path d="M60 24c-4 8-5 18-4 30h8c1-12 0-22-4-30z" fill="#7d879b" />
      <path d="M22 66c6-17 23-22 34-14 3 3 5 3 8 0 11-8 28-3 34 14-8 12-22 13-30 5-4-4-12-4-16 0-8 8-22 7-30-5z" fill="#343b52" />
      <path d="M25 50c7-7 18-9 27-4M95 50c-7-7-18-9-27-4" fill="none" stroke="#eef1f7" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="60" cy="83" rx="17" ry="14" fill="#eef1f7" />
      <Eyes mood={mood} x={18} y={61} r={7.2} iris={EYES.includes(mood) ? undefined : '#fff'} />
      <Brows mood={mood} x={18} y={47} color="#343b52" />
      <path d="M53 75q7-4 14 0 0 6-7 8-7-2-7-8z" fill={INK} />
      <Mouth mood={mood} y={88} w={5} />
    </g>
  ),
  buho: (mood) => (
    <>
      <path d="M22 34 26 11q1-3 4-1l18 13zM98 34 94 11q-1-3-4-1L72 23z" fill="#6b4a34" />
      <path d="M60 17c27 0 42 17 42 44 0 33-17 55-42 55S18 94 18 61c0-27 15-44 42-44z" fill="#8a6244" />
      <path d="M60 78c17 0 26 9 26 22 0 10-11 17-26 17s-26-7-26-17c0-13 9-22 26-22z" fill="#f0dcc0" />
      <path d="m48 95 5 4 5-4M62 95l5 4 5-4M55 105l5 4 5-4" fill="none" stroke="#c79f74" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M60 40c5-9 14-13 23-13 12 0 17 12 17 25 0 15-9 26-22 26-8 0-14-3-18-9-4 6-10 9-18 9-13 0-22-11-22-26 0-13 5-25 17-25 9 0 18 4 23 13z" fill="#f0dcc0" />
      <Eyes mood={mood} x={19} y={54} r={9.5} />
      <Brows mood={mood} x={19} y={33} color="#6b4a34" />
      <g fill="none" stroke={INK} strokeWidth="3.6">
        <circle cx="41" cy="54" r="16" />
        <circle cx="79" cy="54" r="16" />
        <path d="M57 52q3-2 6 0M25 51l-7-3M95 51l7-3" strokeLinecap="round" />
      </g>
      <g className={mood === 'speaking' ? 'animal__beak' : undefined}>
        <path d="M53 68q7-4 14 0l-7 12z" fill="#ffb52e" />
      </g>
    </>
  ),
  paloma: (mood) => (
    <>
      <path d="M22 122c0-22 14-36 38-36s38 14 38 36z" fill="#93a7cf" />
      <path d="M31 98c8 7 18 9 29 9s21-2 29-9l3 10c-9 6-20 8-32 8s-23-2-32-8z" fill="#56b39a" />
      <path d="M60 13c24 0 37 18 37 40 0 25-14 43-37 43S23 78 23 53c0-22 13-40 37-40z" fill="#b8c7e6" />
      <path d="M42 22c8-6 19-7 27-4-14 1-24 7-30 18-3 5-7 3-6-1 2-5 5-10 9-13z" fill="#d7e1f5" />
      <Eyes mood={mood} x={17} y={52} />
      <Brows mood={mood} x={17} y={38} color="#5a6b93" />
      <path d="M50 65c2-6 18-6 20 0-3 4-17 4-20 0z" fill="#fff" />
      <g className={mood === 'speaking' ? 'animal__beak' : undefined}>
        <path d="M51 67q9-3 18 0l-9 13z" fill="#ff9f45" />
      </g>
      <g transform="translate(0 4) rotate(-6 60 98)">
        <rect x="38" y="82" width="44" height="30" rx="4" fill="#fff" />
        <path d="m39 85 21 15 21-15" fill="none" stroke="#2340c7" strokeWidth="3" strokeLinejoin="round" />
      </g>
    </>
  ),
  pinguino: (mood) => (
    <>
      <path d="M18 122c0-24 16-38 42-38s42 14 42 38z" fill="#262d52" />
      <path d="M38 122c0-18 8-30 22-30s22 12 22 30z" fill="#fff" />
      <path d="M60 12c25 0 40 18 40 41 0 25-16 43-40 43S20 78 20 53c0-23 15-41 40-41z" fill="#262d52" />
      <path d="M60 41c5-8 12-11 18-11 11 0 15 10 15 22 0 21-14 37-33 37S27 73 27 52c0-12 4-22 15-22 6 0 13 3 18 11z" fill="#fff" />
      <Eyes mood={mood} x={16} y={54} r={7.8} />
      <Brows mood={mood} x={16} y={40} />
      <circle cx="35" cy="69" r="4.5" fill="#ffb7a8" opacity="0.8" />
      <circle cx="85" cy="69" r="4.5" fill="#ffb7a8" opacity="0.8" />
      <g className={mood === 'speaking' ? 'animal__beak' : undefined}>
        <path d="M50 67q10-5 20 0-3 10-10 10t-10-10z" fill="#ff9f2e" />
      </g>
      <path d="m48 92 12 8-12 8zM72 92l-12 8 12 8z" fill="#d8323a" />
      <circle cx="60" cy="100" r="4.5" fill="#b01f28" />
    </>
  ),
  conejo: (mood) => (
    <>
      <path d="M26 122c0-20 14-30 34-30s34 10 34 30z" fill="#f3e3d3" />
      <g className="animal__ear">
        <path d="M46 38C32 36 28 4 38 2s20 18 18 34z" fill="#f3e3d3" />
        <path d="M46 32c-7-3-9-20-5-22s9 10 9 21z" fill="#f7b5b0" />
      </g>
      <path d="M74 38c14-2 18-34 8-36S62 20 64 36z" fill="#f3e3d3" />
      <path d="M74 32c7-3 9-20 5-22s-9 10-9 21z" fill="#f7b5b0" />
      <path d="M60 30c24 0 38 14 38 34S82 98 60 98 22 84 22 64s14-34 38-34z" fill="#fff3e6" />
      <Eyes mood={mood} x={18} y={60} r={8} />
      <Brows mood={mood} x={18} y={46} color="#b08968" />
      <circle cx="33" cy="75" r="6" fill="#ffb7ae" opacity="0.7" />
      <circle cx="87" cy="75" r="6" fill="#ffb7ae" opacity="0.7" />
      <path d="M54 72q6-3 12 0-1 5-6 6-5-1-6-6z" fill="#e8837a" />
      <Mouth mood={mood} y={82} w={6} />
      <g transform="rotate(28 88 104)">
        <path d="M80 94h16l-8 26z" fill="#ff8b3d" />
        <path d="M88 95c-9-4-9-12-6-14 4 1 6 5 6 9 0-4 2-8 6-9 3 2 3 10-6 14z" fill="#4fae62" />
      </g>
    </>
  ),
};

/** One of her animals, drawn here and only here: it moves by itself and takes what is going on. `washing`: there is some to hang. */
export default function Animal({ who, mood = 'idle', still, washing, className, label }: { who: Kind; mood?: Mood; still?: boolean; washing?: boolean; className?: string; label?: string }) {
  return (
    <svg className={`animal${className ? ` ${className}` : ''}`} viewBox="0 0 120 120" data-mood={mood} data-still={still || undefined} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <g className="animal__body">{DRAWN[who](mood, washing)}</g>
    </svg>
  );
}
