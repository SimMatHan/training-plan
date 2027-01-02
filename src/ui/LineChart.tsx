import { useId, useState } from 'react';
import { formatShort } from '../lib/dates';
import { formatDecimal } from '../logic/numbers';
import { nearestIndex } from '../logic/wheel';
import { useScrub } from './scrub';
import { useWidth } from './TimeChart';

export interface ChartPoint {
  key: string;
  date: string;
  value: number;
  /** Tekst når punktet er valgt, fx "højre 6 cm · venstre 7 cm". */
  detail?: string;
  /** Kort tekst i tooltippen, fx "3 × 8, 16 kg". Standard er tallet. */
  tip?: string;
}

const H = 176;
const PAD = { top: 48, right: 20, bottom: 28, left: 20 };

/**
 * Én serie over tid: streg i brand-gradienten, flade under og et stort valgt punkt med en tooltip af glas.
 * Træk langs kurven, tryk, eller brug piletasterne. Uden `selected` husker grafen selv valget og skriver det under sig.
 */
export function LineChart({ points, unit, goal, label, selected, onSelect }: { points: ChartPoint[]; unit: string; goal?: number; label: string; /** Det valgte punkt, når siden styrer det; -1 er intet. */ selected?: number; onSelect?: (i: number) => void }) {
  // Rigtige pixels: teksten har samme størrelse på telefon og i en bred spalte.
  const { ref, width: W } = useWidth<HTMLElement>();
  const [own, setOwn] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const index = selected ?? (own != null && own < points.length ? own : points.length - 1);
  const sel = points[index] as ChartPoint | undefined;
  const say = (p: ChartPoint) => p.detail ?? `${formatDecimal(p.value)} ${unit}`;

  const t = points.map((p) => Date.parse(p.date));
  const tMin = Math.min(...t);
  // Få dage trækkes ikke ud over hele bredden; ét punkt står i midten.
  const tMax = Math.max(...t, tMin + 86_400_000 * 14);
  const values = points.map((p) => p.value);
  const lo = Math.min(...values, goal ?? Infinity);
  const hi = Math.max(...values, goal ?? -Infinity);
  const flat = hi === lo;
  const x = (ms: number) => (points.length === 1 ? W / 2 : PAD.left + ((ms - tMin) / (tMax - tMin)) * (W - PAD.left - PAD.right));
  const base = H - PAD.bottom;
  // Lidt luft under det laveste punkt, så kurven ikke står på bunden.
  const y = (v: number) => (flat ? (PAD.top + base) / 2 : PAD.top + ((hi - v) / (hi - lo)) * (base - PAD.top - 18));
  const xy = points.map((p, i) => [x(t[i]), y(p.value)] as const);
  const scrub = useScrub({
    count: points.length,
    selected: index,
    at: (px) => nearestIndex(xy.map(([cx]) => cx), px),
    onPick: onSelect ?? setOwn,
    label: `${label}. Vælg en dag`,
    text: sel ? `${formatShort(sel.date)}: ${say(sel)}` : 'Intet valgt',
  });
  if (points.length === 0) return null;

  const line = xy.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const last = points.at(-1)!;
  const dense = (W - PAD.left - PAD.right) / points.length < 16;
  const tip = sel && (sel.tip ?? `${formatDecimal(sel.value)} ${unit}`);
  const tipW = tip ? Math.max(64, tip.length * 7.2 + 26) : 0;

  return (
    <figure ref={ref}>
      <div {...scrub} className="relative cursor-ew-resize rounded-field">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}l`} gradientUnits="userSpaceOnUse" x1={PAD.left} y1="0" x2={W - PAD.right} y2="0">
              <stop offset="0" style={{ stopColor: 'var(--brand-pink)' }} />
              <stop offset="1" style={{ stopColor: 'var(--brand-red)' }} />
            </linearGradient>
            <linearGradient id={`${uid}a`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--brand-pink)', stopOpacity: 0.26 }} />
              <stop offset="1" style={{ stopColor: 'var(--brand-pink)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {goal !== undefined && (
            <>
              <line x1={0} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="5 4" />
              {/* I den side, hvor kurven er længst fra målet. */}
              <text x={Math.abs(values[0] - goal) >= Math.abs(values.at(-1)! - goal) ? 0 : W} y={y(goal) - 6} textAnchor={Math.abs(values[0] - goal) >= Math.abs(values.at(-1)! - goal) ? 'start' : 'end'} className="num fill-ink-2 text-[12px]">
                Mål {formatDecimal(goal)}
              </text>
            </>
          )}
          <text x={0} y={H - 5} className="num fill-ink-2 text-[12px]">
            {formatShort(points[0].date)}
          </text>
          {points.length > 1 && (
            <text x={W} y={H - 5} textAnchor="end" className="num fill-ink-2 text-[12px]">
              {formatShort(last.date)}
            </text>
          )}
          {points.length > 1 && <path d={`${line} L${xy.at(-1)![0].toFixed(1)},${base} L${xy[0][0].toFixed(1)},${base} Z`} fill={`url(#${uid}a)`} />}
          {sel && <line x1={xy[index][0]} x2={xy[index][0]} y1={34} y2={base} stroke="var(--ink)" strokeWidth={1.5} />}
          {points.length > 1 && <path d={line} fill="none" stroke={`url(#${uid}l)`} strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" />}
          {points.map((p, i) => (dense ? null : <circle key={p.key} cx={xy[i][0]} cy={xy[i][1]} r={5} fill="var(--surface)" stroke={`url(#${uid}l)`} strokeWidth={3} />))}
          {sel && <circle cx={xy[index][0]} cy={xy[index][1]} r={9} fill="var(--brand-red)" stroke="var(--surface)" strokeWidth={3} />}
        </svg>
        {sel && (
          <span
            aria-hidden="true"
            className="glass-float num pointer-events-none absolute top-0 left-0 grid h-8 place-items-center rounded-full text-footnote font-semibold whitespace-nowrap"
            style={{ width: tipW, transform: `translateX(${Math.max(0, Math.min(W - tipW, xy[index][0] - tipW / 2))}px)` }}
          >
            {tip}
          </span>
        )}
      </div>
      {selected === undefined && sel && (
        <figcaption className="num mt-1 text-footnote" aria-live="polite">
          <span className="text-ink-2">{formatShort(sel.date)}:</span> {say(sel)}
        </figcaption>
      )}
    </figure>
  );
}
