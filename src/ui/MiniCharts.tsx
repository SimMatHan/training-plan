// Små grafer til kortene: uden akser, med tallet ved siden af og hele indholdet i aria-label. Huller i data vises som
// huller, aldrig som en streg hen over dem.
import { useWidth } from './TimeChart';

export interface MiniPoint {
  date: string;
  value: number | null;
}

/** Kurve med valgfrit normalområde bag. Den seneste værdi er en prik. */
export function Spark({ points, band, label, color = 'var(--ink-2)', height = 36 }: { points: MiniPoint[]; band?: { low: number; high: number } | null; label: string; color?: string; height?: number }) {
  const { ref, width } = useWidth<HTMLDivElement>(96);
  const values = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  if (!values.length) return <div ref={ref} style={{ height }} />;
  const lo = Math.min(...values, band?.low ?? Infinity);
  const hi = Math.max(...values, band?.high ?? -Infinity);
  const pad = 4;
  const x = (i: number) => pad + (i / Math.max(1, points.length - 1)) * (width - 2 * pad);
  const y = (v: number) => (hi === lo ? height / 2 : height - pad - ((v - lo) / (hi - lo)) * (height - 2 * pad));
  const runs: [number, number][][] = [[]];
  points.forEach((p, i) => (p.value == null ? runs.push([]) : runs.at(-1)!.push([x(i), y(p.value)])));
  const last = points.findLastIndex((p) => p.value != null);
  return (
    <div ref={ref} style={{ height }}>
      <svg width={width} height={height} role="img" aria-label={label} className="block overflow-visible">
        {band && <rect x={0} y={y(band.high)} width={width} height={Math.max(1, y(band.low) - y(band.high))} rx={6} fill={color} opacity={0.14} />}
        {runs.map((r, i) =>
          r.length > 1 ? (
            <polyline key={i} points={r.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ) : r.length ? (
            <circle key={i} cx={r[0][0]} cy={r[0][1]} r={1.5} fill={color} />
          ) : null,
        )}
        <circle cx={x(last)} cy={y(points[last].value!)} r={4} fill={color} stroke="var(--surface)" strokeWidth={2} />
      </svg>
    </div>
  );
}

/** Søjler fra nul, én pr. dag; en dag uden data er en kort grå streg. */
export function MiniBars({ points, label, color, height = 44, wide = false, format }: { points: MiniPoint[]; label: string; color: string; height?: number; /** Få søjler med luft imellem. */ wide?: boolean; format: (v: number) => string }) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0));
  return (
    <div role="img" aria-label={label} className={`flex items-end ${wide ? 'gap-[7px]' : 'gap-[3px]'}`} style={{ height }}>
      {points.map((p, i) => (
        <span
          key={p.date}
          title={`${p.date.slice(8)}/${p.date.slice(5, 7)}: ${p.value == null ? 'ingen data' : format(p.value)}`}
          className={`min-w-0 flex-1 ${wide ? 'rounded-[4px]' : 'rounded-t-[3px]'}`}
          style={p.value == null ? { height: 2, background: 'var(--ink-3)' } : { height: `${Math.max(4, (p.value / max) * 100)}%`, background: color, opacity: i === points.length - 1 ? 1 : 0.45 }}
        />
      ))}
    </div>
  );
}

/** En vandret bjælke delt i andele (søvnfaser, pulszoner), med 2 px luft mellem delene. */
export function ShareBar({ parts, label }: { parts: { key: string; share: number; color: string; opacity?: number }[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
      {parts.filter((p) => p.share > 0).map((p) => (
        <span key={p.key} style={{ flexGrow: p.share, flexBasis: 0, background: p.color, opacity: p.opacity }} />
      ))}
    </div>
  );
}

/** Dage med og uden data: én celle pr. dag, ældste til venstre. */
export function CoverageStrip({ days, label }: { days: { date: string; has: boolean }[]; label: string }) {
  // Mange dage: ens dage i træk slås sammen til ét stykke, ellers bliver mellemrummene ujævne på små skærme.
  if (days.length > 31) {
    const runs: { from: string; to: string; has: boolean; n: number }[] = [];
    for (const d of days) {
      const last = runs.at(-1);
      if (last?.has === d.has) Object.assign(last, { to: d.date, n: last.n + 1 });
      else runs.push({ from: d.date, to: d.date, has: d.has, n: 1 });
    }
    const short = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
    return (
      <div role="img" aria-label={label} className="flex h-3 overflow-hidden rounded-[3px]">
        {runs.map((r) => (
          <span key={r.from} title={`${short(r.from)}${r.n > 1 ? `–${short(r.to)}` : ''}: ${r.has ? 'data' : 'mangler'}`} style={{ flexGrow: r.n, flexBasis: 0 }} className={r.has ? 'bg-ink-2' : 'bg-fill'} />
        ))}
      </div>
    );
  }
  return (
    <div role="img" aria-label={label} className="flex h-3 gap-0.5">
      {days.map((d) => (
        <span key={d.date} title={`${d.date.slice(8)}/${d.date.slice(5, 7)}: ${d.has ? 'data' : 'mangler'}`} className={`min-w-0 flex-1 rounded-[2px] ${d.has ? 'bg-ink-2' : 'bg-fill'}`} />
      ))}
    </div>
  );
}
