import { useEffect, useState } from 'react';

/**
 * Animated SVG logo loader shown on every full page reload.
 * Draws the KnowledgeAI star emblem with an orbiting gradient ring and smooth fill bloom.
 */
export default function PageIntro({ onRevealStart, onComplete }) {
  const [phase, setPhase] = useState('visible'); // 'visible' | 'leaving' | 'done'

  useEffect(() => {
    const startExit = setTimeout(() => {
      setPhase('leaving');
      onRevealStart?.();
    }, 1050);
    const finish = setTimeout(() => {
      setPhase('done');
      onComplete?.();
    }, 1420);
    return () => {
      clearTimeout(startExit);
      clearTimeout(finish);
    };
  }, [onRevealStart, onComplete]);

  if (phase === 'done') return null;

  return (
    <div
      aria-hidden="true"
      style={{
        backgroundColor: 'rgb(var(--bg-canvas))',
        border: 'none',
        outline: 'none',
      }}
      className={`fixed inset-0 z-[2000] flex flex-col items-center justify-center overflow-hidden transition-all duration-[370ms] ease-out ${
        phase === 'leaving' ? 'pointer-events-none scale-[1.03] opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle pastel backdrop on its own layer so canvas remains solid opaque */}
      <div className="sunset-wash pointer-events-none absolute inset-0" />

      <div className="relative flex flex-col items-center">
        {/* Custom animated SVG emblem — transparent background */}
        <svg
          width="96"
          height="96"
          viewBox="0 0 96 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="overflow-visible"
        >
          <defs>
            <linearGradient id="kaiGrad" x1="12" y1="12" x2="84" y2="84" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#18a0e2" />
              <stop offset="55%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <linearGradient id="kaiArcGrad" x1="0" y1="0" x2="96" y2="96" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#18a0e2" stopOpacity="0.95" />
              <stop offset="65%" stopColor="#8b5cf6" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.08" />
            </linearGradient>
          </defs>

          {/* Subtle faint track circle */}
          <circle
            cx="48"
            cy="48"
            r="36"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-ink-muted/10"
          />

          {/* Orbiting gradient loading arc */}
          <g className="logo-orbit-wrap">
            <path
              d="M48 12 A36 36 0 1 1 16.5 65.5"
              stroke="url(#kaiArcGrad)"
              strokeWidth="2.8"
              strokeLinecap="round"
              className="logo-orbit-arc"
            />
          </g>

          {/* Inner gradient fill bloom */}
          <path
            d="M48 25 C50 38, 58 46, 71 48 C58 50, 50 58, 48 71 C46 58, 38 50, 25 48 C38 46, 46 38, 48 25 Z"
            fill="url(#kaiGrad)"
            className="logo-fill-bloom"
          />

          {/* Crisp animated stroke outline drawing the emblem */}
          <path
            d="M48 25 C50 38, 58 46, 71 48 C58 50, 50 58, 48 71 C46 58, 38 50, 25 48 C38 46, 46 38, 48 25 Z"
            stroke="url(#kaiGrad)"
            strokeWidth="2.2"
            strokeLinejoin="round"
            className="logo-draw-star"
          />

          {/* Two delicate twinkling companion sparks */}
          <circle cx="65" cy="31" r="2.6" fill="#18a0e2" className="logo-twinkle" />
          <circle cx="31" cy="65" r="2" fill="#8b5cf6" className="logo-twinkle logo-twinkle-delay" />
        </svg>

        <div className="splash-logo mt-3 font-display text-xl font-bold tracking-tight text-ink">
          Knowledge<span className="text-accent">AI</span>
        </div>
      </div>
    </div>
  );
}
