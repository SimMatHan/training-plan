// Grafer over tid til Mål. Ren SVG uden bibliotek, farver fra designets tokens (lys/mørk følger med).
//
// Regler (docs/design.md og dataviz):
//  - Én y-akse pr. graf. To mål med hver sin enhed er to grafer (fx HRV og hvilepuls).
//  - Hvert punkt har et kildemærke (form), og forklaringen står under grafen: cirkel = Træningsnav, firkant = COROS,
//    rombe = manuel, trekant = COROS (FIT).
//  - Kun de data der findes: ingen udglatning, ingen streg hen over et hul på mere end `gapDays`.
//  - Referencelinjer (mål, grænse, loft) er stiplede 1,5 px i --ink-2 med navn og tal. Et målinterval er en svag flade.
//  - Tekst står i tekstfarverne, aldrig i seriens farve. Statusfarver kun for tilstand og altid med ord.
//  - Træk langs kurven, tryk, hold musen over eller brug piletasterne: dato, værdi, kilde og forklaring i linjen under grafen.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { SOURCE_LABEL, type PointSource } from '../../shared/metrics';
import type { SeriesPoint } from '../../shared/progress';
import { formatShort } from '../lib/dates';
import { niceTicks, niceTimeStep } from '../logic/ticks';
import { useScrub } from './scrub';

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(d + 'T00:00:00Z');

/** Bredden af elementet i px (grafen tegnes i rigtige pixels, så tekst og streger har samme størrelse overalt). */
export function useWidth<T extends HTMLElement>(fallback = 358) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e.contentRect.width > 0 && setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

// ─── Kildemærker ────────────────────────────────────────────────────────────

/** Form pr. kilde. Størrelsen er radius; mærket har en 2 px ring i fladens farve, så overlap kan skelnes. */
export function SourceMark({
  source,
  x,
  y,
  r = 4.5,
  fill,
  ring = true,
  opacity = 1,
  outline,
}: {
  source: PointSource;
  x: number;
  y: number;
  r?: number;
  fill: string;
  ring?: boolean;
  opacity?: number;
  /** Kant i seriens farve (RPE-tonede og hule punkter), i stedet for ringen i fladens farve. */
  outline?: string;
}) {
  const common = outline
    ? { fill, fillOpacity: opacity, stroke: outline, strokeWidth: 1.5 }
    : { fill, fillOpacity: opacity, stroke: ring ? 'var(--surface)' : 'none', strokeWidth: ring ? 2 : 0, paintOrder: 'stroke' as const };
  switch (source) {
    case 'coros':
      return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} rx={1.5} {...common} />;
    case 'manuel':
      return <path d={`M${x},${y - r * 1.2} L${x + r * 1.2},${y} L${x},${y + r * 1.2} L${x - r * 1.2},${y} Z`} {...common} />;
    case 'withings':
      return <path d={`M${x},${y + r * 1.15} L${x + r * 1.15},${y - r * 0.85} L${x - r * 1.15},${y - r * 0.85} Z`} {...common} />;
    case 'coros_fit':
      return <path d={`M${x},${y - r * 1.15} L${x + r * 1.15},${y + r * 0.85} L${x - r * 1.15},${y + r * 0.85} Z`} {...common} />;
    default:
      return <circle cx={x} cy={y} r={r} {...common} />;
  }
}

/** Forklaringen: serier, kilder og referencer. Altid i tekstfarven; mærket ved siden af bærer identiteten. */
export function Legend({ items }: { items: { key: string; swatch: ReactNode; label: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-ink-2" aria-label="Forklaring">
      {items.map((i) => (
        <li key={i.key} className="flex items-center gap-1.5">
          <svg width="18" height="12" aria-hidden="true" className="shrink-0 overflow-visible">
            {i.swatch}
          </svg>
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export const sourceLegend = (sources: Iterable<PointSource>, fill = 'var(--ink-2)') =>
  [...new Set(sources)].sort().map((s) => ({ key: `src-${s}`, swatch: <SourceMark source={s} x={9} y={6} r={4} fill={fill} ring={false} />, label: SOURCE_LABEL[s] }));

export const lineSwatch = (stroke: string) => <line x1={1} x2={17} y1={6} y2={6} stroke={stroke} strokeWidth={2} strokeLinecap="round" />;
export const refSwatch = () => <line x1={1} x2={17} y1={6} y2={6} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="4 3" />;
export const bandSwatch = () => <rect x={1} y={1} width={16} height={10} rx={2} fill="var(--ink)" fillOpacity={0.08} />;
export const conflictSwatch = () => (
  <g>
    <line x1={9} x2={9} y1={0} y2={12} stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="2 2" />
    <circle cx={9} cy={6} r={4} fill="var(--surface)" stroke="var(--ink)" strokeWidth={1.5} />
  </g>
);

// ─── Tidsgraf ───────────────────────────────────────────────────────────────

export interface ChartSeries {
  id: string;
  label: string;
  points: SeriesPoint[];
  /** dots: kun punkter. line: streg og punkter. */
  style: 'dots' | 'line';
  /** Farven (en token). Standard --brand-red. */
  color?: string;
  /** Punkterne tones efter RPE (styrke): lys ≤ 6, mellem 7–8, mørk ≥ 9, hul uden RPE. */
  rpe?: boolean;
  /** Svagere punkter (fx enkeltvejninger under 7-dages snittet). */
  faint?: boolean;
  /** Et beregnet snit: kun stregen med små prikker, uden kildemærker, så de rigtige målinger kan ses. */
  plain?: boolean;
}

export interface RefLine {
  value: number;
  /** Fx "Mål 1:45:00", "Grænse 85 %", "Profil 172 bpm". */
  label: string;
}

const RPE_OPACITY = (rpe: number | null | undefined) => (rpe == null ? 0 : rpe >= 9 ? 1 : rpe >= 7 ? 0.65 : 0.35);

export interface Picked {
  series: ChartSeries;
  point: SeriesPoint;
}

export function TimeChart({
  series,
  format,
  label,
  refs = [],
  band,
  conflicts = [],
  from,
  to,
  height = 200,
  compact = false,
  zero = false,
  gapDays = 21,
  describe,
  extraLegend = [],
  marks = [],
  time = false,
}: {
  series: ChartSeries[];
  /** Værdi → tekst med enhed (akse, tooltip). */
  format: (v: number) => string;
  /** Grafens navn (skærmlæser). */
  label: string;
  refs?: RefLine[];
  band?: { lo: number; hi: number; label: string };
  conflicts?: { date: string; text: string }[];
  from?: string;
  to?: string;
  height?: number;
  /** Mini-graf (karrusel, dashboard): færre etiketter, ingen forklaring. */
  compact?: boolean;
  /** Y-aksen starter i 0. */
  zero?: boolean;
  /** Stregen brydes ved huller på flere dage end dette. */
  gapDays?: number;
  /** Tekst for det valgte punkt (standard: værdi · kilde · detalje). */
  describe?: (p: Picked) => string;
  extraLegend?: { key: string; swatch: ReactNode; label: string }[];
  /** Lodrette markeringer, fx "i dag" eller "måldato". */
  marks?: { date: string; label: string }[];
  /** Værdierne er sekunder: aksen får hele sekunder og minutter. */
  time?: boolean;
}) {
  const { ref, width } = useWidth<HTMLElement>();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const all = series.flatMap((s) => s.points);
  const [picked, setPicked] = useState<{ s: number; i: number } | null>(null);
  if (all.length === 0) return null;

  const values = [...all.map((p) => p.value), ...refs.map((r) => r.value), ...(band ? [band.lo, band.hi] : [])];
  const lo = zero ? Math.min(0, ...values) : Math.min(...values);
  const hi = Math.max(...values);
  const count = compact ? 2 : 3;
  const ticks = niceTicks(lo, hi, count, time && hi > lo ? niceTimeStep((hi - lo) / count) : undefined);
  const yMin = ticks[0];
  const yMax = ticks.at(-1)!;
  const dates = all.map((p) => ms(p.date));
  let t0 = from ? ms(from) : Math.min(...dates, ...marks.map((m) => ms(m.date)));
  let t1 = to ? ms(to) : Math.max(...dates, ...marks.map((m) => ms(m.date)));
  if (t1 - t0 < 14 * DAY) {
    const mid = (t0 + t1) / 2;
    t0 = mid - 7 * DAY;
    t1 = mid + 7 * DAY;
  }

  const labelW = Math.max(...ticks.map((v) => format(v).length)) * 6.4 + 8;
  const PAD = { top: compact ? 8 : 14, right: 12, bottom: compact ? 18 : 24, left: Math.max(26, labelW) };
  const W = width;
  const H = height;
  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + ((yMax - v) / (yMax - yMin || 1)) * (H - PAD.top - PAD.bottom);

  // Standardvalg: det seneste punkt i den første serie med data (vises altid i linjen under grafen).
  const firstWith = series.findIndex((s) => s.points.length > 0);
  const sel = picked && series[picked.s]?.points[picked.i] ? picked : { s: firstWith, i: series[firstWith].points.length - 1 };
  const selSeries = series[sel.s];
  const selPoint = selSeries.points[sel.i];
  const text = describe
    ? describe({ series: selSeries, point: selPoint })
    : [format(selPoint.value), series.length > 1 ? selSeries.label.toLowerCase() : null, SOURCE_LABEL[selPoint.source], selPoint.detail, selPoint.rpe != null ? `RPE ${String(selPoint.rpe).replace('.', ',')}` : null].filter(Boolean).join(' · ');
  const conflictOn = conflicts.find((c) => c.date === selPoint.date);

  // Ligger punkterne tættere end 14 px, bliver mærkerne til små prikker, så kurven stadig kan læses.
  const dense = (W - PAD.left - PAD.right) / Math.max(...series.map((s) => s.points.length)) < 14;

  const xLabels = compact ? [t0, t1] : [t0, t0 + (t1 - t0) / 3, t0 + ((t1 - t0) * 2) / 3, t1];
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

  const linePath = (pts: SeriesPoint[]) => {
    let d = '';
    pts.forEach((p, i) => {
      const gap = i > 0 && (ms(p.date) - ms(pts[i - 1].date)) / DAY > gapDays;
      d += `${i === 0 || gap ? 'M' : 'L'}${x(ms(p.date)).toFixed(1)},${y(p.value).toFixed(1)} `;
    });
    return d.trim();
  };

  // Alle punkter i datoorden: det, man trækker igennem.
  const flat = series.flatMap((s, si) => s.points.map((p, i) => ({ s: si, i, x: x(ms(p.date)), y: y(p.value) }))).sort((a, b) => a.x - b.x || a.s - b.s);

  const sources = new Set(series.flatMap((s) => (s.plain ? [] : s.points.map((p) => p.source))));
  const legend = compact
    ? []
    : [
        ...(series.length > 1 ? series.map((s) => ({ key: s.id, swatch: s.style === 'line' ? lineSwatch(s.color ?? 'var(--brand-red)') : <circle cx={9} cy={6} r={4} fill={s.color ?? 'var(--brand-red)'} fillOpacity={s.faint ? 0.45 : 1} />, label: s.label })) : []),
        // Kun én kilde: den står allerede i linjen under grafen.
        ...(sources.size > 1 ? sourceLegend(sources) : []),
        ...(series.some((s) => s.rpe) ? [{ key: 'rpe', swatch: <RpeSwatch />, label: 'RPE: lys ≤ 6 · mellem 7–8 · mørk ≥ 9 · hul uden' }] : []),
        ...refs.map((r) => ({ key: `ref-${r.label}`, swatch: refSwatch(), label: r.label })),
        ...(band ? [{ key: 'band', swatch: bandSwatch(), label: band.label }] : []),
        ...(conflicts.length ? [{ key: 'conflict', swatch: conflictSwatch(), label: 'Kilderne er uenige' }] : []),
        ...extraLegend,
      ];

  return (
    <figure ref={ref} className="animate-fade">
      <Scrub flat={flat} selected={flat.findIndex((f) => f.s === sel.s && f.i === sel.i)} onPick={(k) => setPicked(flat[k])} label={label} text={`${formatShort(selPoint.date)}: ${text}`} off={compact}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role={compact ? 'img' : undefined} aria-hidden={!compact || undefined} aria-label={compact ? `${label}: ${all.length} punkter, seneste ${format(selPoint.value)}` : undefined}>
        <defs>
          <clipPath id={`${uid}c`}>
            <rect x={PAD.left - 12} y={0} width={W - PAD.left - PAD.right + 24} height={H} />
          </clipPath>
        </defs>
        {/* Svage vandrette linjer og aksetal. */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--separator)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-ink-2 text-caption">
              {format(v)}
            </text>
          </g>
        ))}
        {xLabels.map((t, i) => (
          <text key={i} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'} className="num fill-ink-2 text-caption">
            {formatShort(iso(t))}
          </text>
        ))}
        {band && (
          <g>
            <rect x={PAD.left} width={W - PAD.left - PAD.right} y={y(band.hi)} height={Math.max(1, y(band.lo) - y(band.hi))} fill="var(--ink)" fillOpacity={0.07} />
            {!compact && (
              // Til venstre: de nyeste punkter ligger til højre og skal ikke dækkes.
              <text x={PAD.left + 6} y={y(band.lo) - 5} className="num fill-ink-2 text-caption">
                {band.label}
              </text>
            )}
          </g>
        )}
        {refs.map((r) => (
          <g key={r.label}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(r.value)} y2={y(r.value)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={W - PAD.right - 4} y={y(r.value) - 5} textAnchor="end" className="num fill-ink-2 text-caption">
              {r.label}
            </text>
          </g>
        ))}
        {marks.map((m) => (
          <g key={m.date + m.label}>
            <line x1={x(ms(m.date))} x2={x(ms(m.date))} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="2 3" />
            {!compact && (
              <text x={x(ms(m.date)) + (x(ms(m.date)) > W - 70 ? -4 : 4)} y={PAD.top + 8} textAnchor={x(ms(m.date)) > W - 70 ? 'end' : 'start'} className="fill-ink-2 text-caption">
                {m.label}
              </text>
            )}
          </g>
        ))}
        {conflicts.map((c) => (
          <g key={`c-${c.date}`} aria-hidden="true">
            <line x1={x(ms(c.date))} x2={x(ms(c.date))} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="2 2" />
            <circle cx={x(ms(c.date))} cy={PAD.top} r={4} fill="var(--surface)" stroke="var(--ink)" strokeWidth={1.5} />
          </g>
        ))}
        {/* Valgt punkt: lodret hårlinje (ikke i minigrafer). */}
        {!compact && <line x1={x(ms(selPoint.date))} x2={x(ms(selPoint.date))} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--ink-3)" strokeWidth={1} aria-hidden="true" />}
        <g clipPath={`url(#${uid}c)`}>
          {series.map((s) =>
            s.style === 'line' && s.points.length > 1 ? <path key={`l-${s.id}`} d={linePath(s.points)} fill="none" stroke={s.color ?? 'var(--brand-red)'} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null,
          )}
          {series.map((s, si) =>
            s.points.map((p, i) => {
              const isSel = si === sel.s && i === sel.i;
              const color = s.color ?? 'var(--brand-red)';
              const op = s.rpe ? RPE_OPACITY(p.rpe) : s.faint ? 0.45 : 1;
              const r = isSel && !compact ? 5.5 : dense ? 2 : compact ? 3.5 : 4.5;
              return (
                <g key={`${s.id}-${p.date}-${p.source}-${i}`}>
                  {s.plain ? (
                    <circle cx={x(ms(p.date))} cy={y(p.value)} r={isSel && !compact ? 4 : 2} fill={color} />
                  ) : s.rpe ? (
                    <SourceMark source={p.source} x={x(ms(p.date))} y={y(p.value)} r={r} fill={p.rpe == null ? 'var(--surface)' : color} opacity={p.rpe == null ? 1 : op} outline={color} />
                  ) : (
                    <SourceMark source={p.source} x={x(ms(p.date))} y={y(p.value)} r={r} fill={color} opacity={op} ring={!dense || isSel} />
                  )}
                  {isSel && !compact && <circle cx={x(ms(p.date))} cy={y(p.value)} r={r + 3} fill="none" stroke="var(--ink)" strokeWidth={1.5} />}
                </g>
              );
            }),
          )}
        </g>
      </svg>
      </Scrub>
      {!compact && (
        <figcaption className="num mt-1 min-h-[18px] text-footnote" aria-live="polite">
          <span className="text-ink-2">{formatShort(selPoint.date)}:</span> {text}
          {conflictOn && <span className="block text-ink-2">≠ {conflictOn.text}</span>}
        </figcaption>
      )}
      <Legend items={legend} />
    </figure>
  );
}

/** Feltet over grafen, man trækker i. `off`: en mini-graf inde i et link. */
function Scrub({ flat, selected, onPick, label, text, off, children }: { flat: { x: number; y: number }[]; selected: number; onPick: (i: number) => void; label: string; text: string; off: boolean; children: ReactNode }) {
  const scrub = useScrub({
    count: flat.length,
    selected,
    // Nærmeste dag vinder; ligger flere serier samme dag, den nærmeste i højden.
    at: (px, py) => flat.reduce((best, f, i) => (best < 0 || Math.abs(f.x - px) * 8 + Math.abs(f.y - py) < Math.abs(flat[best].x - px) * 8 + Math.abs(flat[best].y - py) ? i : best), -1),
    onPick,
    label: `${label}. Vælg en dag`,
    text,
  });
  return off ? children : <div {...scrub} className="cursor-ew-resize rounded-field">{children}</div>;
}

function RpeSwatch() {
  return (
    <g>
      {[0.35, 0.65, 1].map((o, i) => (
        <circle key={o} cx={3 + i * 6} cy={6} r={2.6} fill="var(--brand-red)" fillOpacity={o} stroke="var(--brand-red)" strokeWidth={1} />
      ))}
    </g>
  );
}
