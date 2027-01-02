// Graferne i Mål. Bygget på TimeChart (én akse pr. graf, kildemærker, referencelinjer) og KmChart (søjler).
import { useState, type ReactNode } from 'react';
import { FORM_KEYS, type ChartsData } from '../../shared/charts';
import { dayLabel } from '../../shared/goals';
import { formatMetric, getMetric, SOURCE_LABEL } from '../../shared/metrics';
import type { MetricSeries, RampWeek, SeriesPoint } from '../../shared/progress';
import { formatShort } from '../lib/dates';
import { formatDecimal } from '../logic/numbers';
import { niceTicks } from '../logic/ticks';
import { Card } from '../ui/InsetList';
import { Segmented } from '../ui/Segmented';
import { Legend, refSwatch, TimeChart, useWidth, type ChartSeries, type RefLine } from '../ui/TimeChart';

const fmt = (key: string) => (v: number) => formatMetric(key, v);
const isTime = (key: string) => ['tid', 'tempo'].includes(getMetric(key)?.format ?? '');
const pct = (v: number) => `${Math.round(v * 100)} %`;

export type ChartId = 'km' | 'form' | 'taerskel' | 'styrke' | 'vaegt' | 'belastning' | 'restitution';

export const CHARTS: { id: ChartId; title: string; empty: string }[] = [
  { id: 'km', title: 'Km pr. uge', empty: 'Ingen løb logget endnu.' },
  { id: 'form', title: 'Løbsform', empty: 'Ingen VO2max eller løbsprognoser fra COROS endnu. Forbind uret under Datakilder.' },
  { id: 'taerskel', title: 'Tærskel', empty: 'Intet tærskeltempo eller -puls fra COROS endnu.' },
  { id: 'styrke', title: 'Styrke pr. øvelse', empty: 'Ingen styrkesæt logget endnu.' },
  { id: 'vaegt', title: 'Vægt', empty: 'Ingen vejninger endnu. Tryk på "Indtast vægt" under Mål.' },
  { id: 'belastning', title: 'Belastning vs. smerte', empty: 'Ingen belastning eller smertescorer endnu.' },
  { id: 'restitution', title: 'Restitution', empty: 'Ingen HRV eller hvilepuls fra COROS endnu.' },
];

/** Graferne, der kan vises. Uden COROS kun dem, der kan få data uden et ur. */
export const chartsFor = (c: ChartsData) => CHARTS.filter((x) => c.coros !== undefined || !['form', 'taerskel', 'restitution'].includes(x.id) || hasData(x.id, c));

export const chartTitle = (id: ChartId) => CHARTS.find((c) => c.id === id)!.title;

export function hasData(id: ChartId, c: ChartsData): boolean {
  switch (id) {
    case 'km':
      return c.km.some((w) => (w.actual ?? 0) > 0 || w.planned != null);
    case 'form':
      return c.form.length > 0;
    case 'taerskel':
      return c.threshold.pace.points.length + c.threshold.hr.points.length > 0;
    case 'styrke':
      return c.strength.some((s) => s.series.points.length > 0);
    case 'vaegt':
      return c.weight.daily.points.length > 0;
    case 'belastning':
      return c.load.load.points.length + c.load.pain.length > 0;
    case 'restitution':
      return c.recovery.hrv.points.length + c.recovery.restingHr.points.length > 0;
  }
}

/** Én graf ud fra sit id. `compact`: mini-udgaven til karrusellen og dashboardet. */
export function ChartById({ id, charts, compact = false }: { id: ChartId; charts: ChartsData; compact?: boolean }) {
  if (!hasData(id, charts)) return <p className="text-secondary text-ink-2">{CHARTS.find((c) => c.id === id)!.empty}</p>;
  switch (id) {
    case 'km':
      return <KmFull charts={charts} compact={compact} />;
    case 'form':
      return <FormChart charts={charts} compact={compact} />;
    case 'taerskel':
      return <ThresholdChart charts={charts} compact={compact} />;
    case 'styrke':
      return <StrengthChart charts={charts} compact={compact} />;
    case 'vaegt':
      return (
        <>
          <WeightChart charts={charts} compact={compact} />
          {!compact && <BodyCharts series={charts.weight.body ?? []} />}
        </>
      );
    case 'belastning':
      return <LoadPainChart charts={charts} compact={compact} />;
    case 'restitution':
      return <RecoveryChart charts={charts} compact={compact} />;
  }
}

/** Kort med titel, evt. undertitel og grafen. */
export function ChartCard({ title, subtitle, children, action, className = '' }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-headline">{title}</h3>
          {subtitle && <p className="num text-footnote text-ink-2">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

// ─── Km pr. uge ─────────────────────────────────────────────────────────────

/** Søjle med afrundet dataende (4 px) og flad bund mod grundlinjen. */
function barPath(x: number, y: number, w: number, h: number, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
}

function weekText(w: RampWeek): string {
  const parts = [
    w.actual != null ? `${formatDecimal(w.actual)} km løbet` : 'ikke begyndt',
    w.planned != null ? `${formatDecimal(w.planned)} km planlagt${w.plannedLabel && w.plannedLabel !== String(w.planned) ? ` (${w.plannedLabel})` : ''}` : null,
    w.ceiling != null ? `loft ${formatDecimal(w.ceiling)} km` : null,
    w.over ? 'over loftet' : null,
    w.light ? 'let uge' : null,
    w.detail,
  ];
  return parts.filter(Boolean).join(' · ');
}

/**
 * Planlagt (lys søjle bagved) mod faktisk (søjle foran), loftet (forrige uges km + 10 %) som en stiplet streg pr. uge,
 * uger over loftet med ord og mærke, og planens lette uger markeret "let uge".
 */
export function KmChart({ weeks, today, compact = false, height = compact ? 120 : 210, target }: { weeks: RampWeek[]; today: string; compact?: boolean; height?: number; /** Målet for km pr. uge som en vandret linje. */ target?: number }) {
  const { ref, width } = useWidth<HTMLElement>();
  const current = weeks.findIndex((w) => w.monday <= today && today < addDaysIso(w.monday, 7));
  const [picked, setPicked] = useState<number | null>(null);
  if (!weeks.length) return null;
  const sel = picked ?? (current >= 0 ? current : weeks.length - 1);
  const max = Math.max(1, target ?? 0, ...weeks.flatMap((w) => [w.actual ?? 0, w.planned ?? 0, w.ceiling ?? 0]));
  const ticks = niceTicks(0, max, compact ? 2 : 3);
  const yMax = ticks.at(-1)!;
  const PAD = { top: 16, right: 6, bottom: compact ? 18 : 34, left: 28 };
  const W = width;
  const H = height;
  const slot = (W - PAD.left - PAD.right) / weeks.length;
  const barW = Math.min(24, slot - 4);
  const inner = Math.max(3, Math.min(14, barW * 0.55));
  const y = (v: number) => PAD.top + ((yMax - v) / yMax) * (H - PAD.top - PAD.bottom);
  const base = y(0);
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  const anyOver = weeks.some((w) => w.over);
  const anyLight = weeks.some((w) => w.light);
  const anyPlan = weeks.some((w) => w.planned != null);
  const anyCeiling = weeks.some((w) => w.ceiling != null);

  return (
    <figure ref={ref} className="animate-fade">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role="img" aria-label={`Km pr. uge, ${weeks.length} uger. ${weeks.filter((w) => w.over).length} uger over loftet.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--separator)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-ink-2 text-caption">
              {formatDecimal(v)}
            </text>
          </g>
        ))}
        {target != null && (
          <>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(target)} y2={y(target)} stroke="var(--ink)" strokeWidth={1.5} />
            <text x={PAD.left + 2} y={y(target) - 4} className="num fill-ink text-caption font-semibold">
              Mål {formatDecimal(target)} km
            </text>
          </>
        )}
        {weeks.map((w, i) => {
          const x0 = cx(i);
          const isSel = i === sel;
          const showLabel = !compact && (slot >= 22 || i % 2 === 0);
          return (
            <g key={w.monday}>
              {isSel && <rect x={x0 - slot / 2} y={PAD.top - 12} width={slot} height={base - PAD.top + 12} rx={6} fill="var(--fill)" opacity={0.5} />}
              {w.planned != null && <path d={barPath(x0 - barW / 2, y(w.planned), barW, base - y(w.planned))} fill="var(--ink-3)" fillOpacity={0.28} />}
              {w.actual != null && w.actual > 0 && <path d={barPath(x0 - inner / 2, y(w.actual), inner, base - y(w.actual), 3)} fill="var(--brand-red)" />}
              {w.ceiling != null && <line x1={x0 - barW / 2 - 2} x2={x0 + barW / 2 + 2} y1={y(w.ceiling)} y2={y(w.ceiling)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="3 2" />}
              {w.over && <path d={`M${x0},${y(w.actual!) - 11} l4.5,7 h-9 Z`} fill="var(--status-yellow)" stroke="var(--ink)" strokeWidth={0.75} />}
              {i === current && <circle cx={x0} cy={base + 4} r={2} fill="var(--ink)" />}
              {showLabel && (
                <text x={x0} y={base + 15} textAnchor="middle" className={`num text-caption ${i === current ? 'fill-ink font-semibold' : 'fill-ink-2'}`}>
                  {w.isoWeek}
                </text>
              )}
              {!compact &&
                w.light &&
                (slot >= 26 ? (
                  <text x={x0} y={base + 27} textAnchor="middle" className="fill-ink-2 text-caption">
                    {slot >= 44 ? 'let uge' : 'let'}
                  </text>
                ) : (
                  <circle cx={x0} cy={base + 24} r={3} fill="none" stroke="var(--ink-2)" strokeWidth={1.5} />
                ))}
              {!compact && (
                <rect
                  x={x0 - slot / 2}
                  y={PAD.top - 12}
                  width={slot}
                  height={H - PAD.top}
                  fill="transparent"
                  role="button"
                  tabIndex={0}
                  aria-label={`Uge ${w.isoWeek}: ${weekText(w)}`}
                  onPointerEnter={() => setPicked(i)}
                  onClick={() => setPicked(i)}
                  onFocus={() => setPicked(i)}
                />
              )}
            </g>
          );
        })}
      </svg>
      {!compact && (
        <>
          <figcaption className="num mt-1 text-footnote" aria-live="polite">
            <span className="text-ink-2">
              Uge {weeks[sel].isoWeek}
              {weeks[sel].planWeek != null && ` (planuge ${weeks[sel].planWeek})`}, {formatShort(weeks[sel].monday)}:
            </span>{' '}
            {weekText(weeks[sel])}
          </figcaption>
          <Legend
            items={[
              { key: 'a', swatch: <rect x={5} y={1} width={8} height={11} rx={2} fill="var(--brand-red)" />, label: 'Løbet' },
              ...(anyPlan ? [{ key: 'p', swatch: <rect x={2} y={1} width={14} height={11} rx={2} fill="var(--ink-3)" fillOpacity={0.28} />, label: 'Planlagt' }] : []),
              ...(anyCeiling ? [{ key: 'c', swatch: refSwatch(), label: 'Loft: forrige uge + 10 %' }] : []),
              ...(anyOver ? [{ key: 'o', swatch: <path d="M9,1 l5,9 h-10 Z" fill="var(--status-yellow)" stroke="var(--ink)" strokeWidth={0.75} />, label: 'Over loftet' }] : []),
              ...(anyLight ? [{ key: 'l', swatch: slot >= 26 ? <text x={0} y={10} className="fill-ink-2 text-caption">let</text> : <circle cx={9} cy={6} r={3} fill="none" stroke="var(--ink-2)" strokeWidth={1.5} />, label: 'Let uge i planen (let uge)' }] : []),
            ]}
          />
        </>
      )}
    </figure>
  );
}

const addDaysIso = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** Den store km-graf: de seneste 12 uger, eller hele vejen frem gennem planen. */
function KmFull({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const [range, setRange] = useState<'uger' | 'plan'>('uger');
  const target = charts.progression?.km.goal?.target;
  const plan = charts.progression?.km.weeks ?? [];
  if (compact || plan.at(-1)?.monday === charts.km.at(-1)?.monday || !plan.length) return <KmChart weeks={charts.km} today={charts.today} compact={compact} target={target} />;
  return (
    <>
      <Segmented
        className="mb-3 lg:max-w-md"
        label="Periode"
        value={range}
        onChange={setRange}
        options={[
          { value: 'uger', label: 'Seneste 12 uger' },
          { value: 'plan', label: 'Hele planen' },
        ]}
      />
      <KmChart key={range} weeks={range === 'plan' ? plan : charts.km} today={charts.today} target={target} />
    </>
  );
}

// ─── Løbsform, tærskel, styrke, vægt, belastning, restitution ───────────────

function FormChart({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const [key, setKey] = useState<string>(charts.form[0]?.key);
  const series = charts.form.find((s) => s.key === key) ?? charts.form[0];
  return (
    <>
      {!compact && charts.form.length > 1 && (
        <Segmented
          className="mb-3"
          label="Metrik"
          value={series.key}
          onChange={setKey}
          options={FORM_KEYS.filter((k) => charts.form.some((s) => s.key === k)).map((k) => ({ value: k, label: shortName(k) }))}
        />
      )}
      <TimeChart compact={compact} height={compact ? 120 : 200} label={series.name} time={isTime(series.key)} format={fmt(series.key)} series={[{ id: series.key, label: series.name, points: series.points, style: 'line' }]} conflicts={series.conflicts} />
      {!compact && <p className="mt-2 text-footnote text-ink-2">{series.name}. Lavere tid er bedre; prognoserne er COROS' egne.</p>}
    </>
  );
}

const shortName = (k: string) => ({ prognose_halvmaraton_sek: 'Halvmaraton', prognose_10km_sek: '10 km', prognose_5km_sek: '5 km', prognose_maraton_sek: 'Maraton', vo2max: 'VO2max' })[k] ?? k;

function ThresholdChart({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const { pace, hr, profileHr } = charts.threshold;
  const latestHr = hr.points.at(-1);
  const differs = latestHr && profileHr != null && Math.abs(latestHr.value - profileHr) >= 3;
  return (
    <div className="space-y-4">
      {pace.points.length > 0 && (
        <div>
          {!compact && <p className="mb-1 text-footnote text-ink-2">Tærskeltempo (lavere er hurtigere)</p>}
          <TimeChart compact={compact} height={compact ? 110 : 170} label="Tærskeltempo" time format={fmt('taerskeltempo_sek_km')} series={[{ id: 'pace', label: 'Tærskeltempo', points: pace.points, style: 'line' }]} />
        </div>
      )}
      {hr.points.length > 0 && !(compact && pace.points.length > 0) && (
        <div>
          {!compact && <p className="mb-1 text-footnote text-ink-2">Tærskelpuls</p>}
          <TimeChart
            compact={compact}
            height={compact ? 110 : 170}
            label="Tærskelpuls"
            format={fmt('taerskelpuls')}
            series={[{ id: 'hr', label: 'Tærskelpuls', points: hr.points, style: 'line' }]}
            refs={profileHr != null ? [{ value: profileHr, label: `Profilen ${profileHr} bpm` }] : []}
          />
        </div>
      )}
      {differs && (
        <p className="rounded-[10px] bg-surface-2 px-3 py-2 text-footnote">
          <span aria-hidden="true">≠ </span>COROS siger {Math.round(latestHr.value)} bpm ({dayLabel(latestHr.date, false)}), profilen siger {profileHr} bpm. Hvilken er rigtig? Ret profilen under Indstillinger, hvis COROS har ret.
        </p>
      )}
    </div>
  );
}

function StrengthChart({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const withData = charts.strength.filter((s) => s.series.points.length > 0 || s.goal);
  const [id, setId] = useState(withData[0]?.exerciseId);
  const chart = withData.find((s) => s.exerciseId === id) ?? withData[0];
  if (!chart) return null;
  const target = chart.goal?.metric_key === `e1rm:${chart.exerciseId}` && chart.goal.target_value != null ? chart.goal.target_value : null;
  return (
    <>
      {!compact && withData.length > 1 && (
        <label className="mb-3 block">
          <span className="sr-only">Øvelse</span>
          <select value={chart.exerciseId} onChange={(e) => setId(e.target.value)} className="min-h-11 w-full rounded-[10px] bg-fill px-3 text-body">
            {withData.map((s) => (
              <option key={s.exerciseId} value={s.exerciseId}>
                {s.name}
                {s.goal ? ' (mål)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {compact && <p className="mb-1 truncate text-footnote text-ink-2">{chart.name}</p>}
      {chart.series.points.length ? (
        <TimeChart
          compact={compact}
          height={compact ? 110 : 200}
          label={`Beregnet 1RM, ${chart.name}`}
          format={(v) => `${formatDecimal(Math.round(v * 2) / 2)} kg`}
          series={[{ id: 'e1rm', label: 'Beregnet 1RM', points: chart.series.points, style: 'line', rpe: true }]}
          refs={target != null ? [{ value: target, label: `Mål ${formatDecimal(target)} kg` }] : []}
          describe={({ point }) => [`${formatDecimal(point.value)} kg beregnet 1RM`, point.detail, point.rpe != null ? `RPE ${formatDecimal(point.rpe)}` : 'uden RPE'].filter(Boolean).join(' · ')}
        />
      ) : (
        <p className="text-secondary text-ink-2">Ingen sæt logget for {chart.name} endnu.</p>
      )}
      {!compact && <p className="mt-2 text-footnote text-ink-2">Beregnet 1RM (Epley) af det bedste sæt med højst 10 reps pr. træning. Kun fra øvelsens id, aldrig navnet.</p>}
    </>
  );
}

export function WeightChart({ charts, compact }: { charts: { weight: Pick<ChartsData['weight'], 'daily' | 'avg' | 'goal'> }; compact: boolean }) {
  const { daily, avg, goal } = charts.weight;
  const band = goal?.direction === 'hold' && goal.target_value != null ? { lo: goal.target_value - (goal.target_tolerance ?? 0), hi: goal.target_value + (goal.target_tolerance ?? 0) } : null;
  const refs: RefLine[] = goal && goal.direction !== 'hold' && goal.target_value != null ? [{ value: goal.target_value, label: `Mål ${formatDecimal(goal.target_value)} kg` }] : [];
  return (
    <TimeChart
      compact={compact}
      height={compact ? 120 : 210}
      label="Vægt"
      format={(v) => `${formatDecimal(Math.round(v * 10) / 10)}`}
      series={[
        { id: 'daily', label: 'Vejning', points: daily.points, style: 'dots', faint: true },
        { id: 'avg', label: '7-dages snit', points: avg.points, style: 'line', color: 'var(--ink)', plain: true },
      ]}
      refs={refs}
      band={band ? { ...band, label: `Mål ${formatDecimal(band.lo)}–${formatDecimal(band.hi)} kg` } : undefined}
      conflicts={daily.conflicts}
      describe={({ series, point }) => `${formatDecimal(Math.round(point.value * 10) / 10)} kg · ${series.id === 'avg' ? `7-dages snit (${point.detail ?? ''})` : `vejning, ${point.source === 'manuel' ? 'manuel' : SOURCE_LABEL[point.source]}`}`}
    />
  );
}

/** Fedtprocent og muskelmasse under vægten, hver med sin egen akse. */
function BodyCharts({ series }: { series: MetricSeries[] }) {
  if (!series.length) return null;
  return (
    <div className="mt-6 space-y-6">
      {series.map((s) => (
        <div key={s.key}>
          <h4 className="mb-1 text-headline">{s.name}</h4>
          <TimeChart height={150} label={s.name} format={fmt(s.key)} series={[{ id: s.key, label: s.name, points: s.points, style: 'line' }]} conflicts={s.conflicts} />
        </div>
      ))}
      <p className="text-footnote text-ink-2">Vægten skønner fedt og muskler med svag strøm, så enkelte dage svinger med væske og mad. Se på udviklingen over uger.</p>
    </div>
  );
}

const MONITOR_COLORS = ['var(--cat-legs)', 'var(--cat-back)', 'var(--cat-arms)', 'var(--cat-core)'];

function LoadPainChart({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const { load, pain } = charts.load;
  const from = charts.km[0]?.monday;
  const to = charts.today;
  const monitors = [...new Map(pain.map((p) => [p.monitorId, p.label])).entries()];
  const painSeries: ChartSeries[] = monitors.map(([id, labelText], i) => ({
    id: `m${id}`,
    label: labelText,
    style: 'dots',
    color: MONITOR_COLORS[i % MONITOR_COLORS.length],
    points: pain
      .filter((p) => p.monitorId === id && p.during != null)
      .map<SeriesPoint>((p) => ({ date: p.date, value: p.during!, source: 'traeningsnav', detail: `${labelText}: under ${p.during}${p.morning != null ? `, morgen ${p.morning}` : ', morgen mangler'} · ${p.light}` })),
  }));
  const isKm = load.key === 'km_uge';
  return (
    <div className="space-y-4">
      {load.points.length > 0 && (
        <div>
          {!compact && <p className="mb-1 text-footnote text-ink-2">{isKm ? `Km pr. uge${charts.coros === undefined ? '' : ' (ingen træningsbelastning fra COROS endnu)'}` : 'Træningsbelastning, 7 dage (COROS)'}</p>}
          <TimeChart compact={compact} height={compact ? 90 : 150} from={from} to={to} zero label={load.name} format={fmt(load.key)} series={[{ id: 'load', label: load.name, points: load.points, style: 'line' }]} />
        </div>
      )}
      {painSeries.some((s) => s.points.length) && !(compact && load.points.length) && (
        <div>
          {!compact && <p className="mb-1 text-footnote text-ink-2">Smerte under træning (0–10)</p>}
          <TimeChart compact={compact} height={compact ? 90 : 150} from={from} to={to} zero label="Smerte under træning" format={(v) => String(Math.round(v))} series={painSeries.filter((s) => s.points.length)} />
        </div>
      )}
      {!compact && <p className="text-footnote text-ink-2">Samme tidsakse, hver sin y-akse. Smerten går forud for al fremdrift.</p>}
    </div>
  );
}

function RecoveryChart({ charts, compact }: { charts: ChartsData; compact: boolean }) {
  const { hrv, restingHr } = charts.recovery;
  const small = (s: MetricSeries, title: string) =>
    s.points.length > 0 && (
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-footnote text-ink-2">{title}</p>
        <TimeChart compact={compact} height={compact ? 90 : 150} label={title} format={fmt(s.key)} series={[{ id: s.key, label: title, points: s.points, style: 'line' }]} conflicts={s.conflicts} />
      </div>
    );
  return (
    <div className={compact ? 'flex gap-3' : 'space-y-4'}>
      {small(hrv, 'HRV om natten')}
      {small(restingHr, 'Hvilepuls')}
    </div>
  );
}

/** Procesmål: andelen over tid med grænselinjen. */
export function ProcessChart({ series, target, compact = false }: { series: MetricSeries; target: number | null; compact?: boolean }) {
  if (!series.points.length) return <p className="text-secondary text-ink-2">Ingen data endnu.</p>;
  return (
    <TimeChart
      compact={compact}
      height={compact ? 100 : 170}
      label={series.name}
      format={pct}
      series={[{ id: series.key, label: series.name, points: series.points, style: 'line' }]}
      refs={target != null ? [{ value: target, label: `Grænse ${pct(target)}` }] : []}
      describe={({ point }) => `${pct(point.value)} · ${point.detail ?? ''}`}
    />
  );
}

/** Målets egen graf på detaljesiden: kriteriets serie med målet som linje (eller interval) og måldatoen. */
export function GoalMetricChart({
  series,
  trend,
  direction,
  target,
  tolerance,
  targetDate,
  today,
  zoom = false,
}: {
  series: MetricSeries;
  trend: MetricSeries | null;
  direction: 'min' | 'max' | 'hold';
  target: number;
  tolerance: number | null;
  targetDate: string;
  today: string;
  /** Kun målingerne: aksen går ikke frem til måldatoen. */
  zoom?: boolean;
}) {
  const def = getMetric(series.key);
  const format = def?.format === 'andel' ? pct : (v: number) => formatMetric(series.key, v, series.unit || undefined);
  const strength = series.key.startsWith('e1rm:') || series.key.startsWith('topsaet_kg:') || series.key.startsWith('max_reps:') || series.key.startsWith('max_sek:');
  const s: ChartSeries[] = trend
    ? [
        { id: 'daily', label: 'Vejning', points: series.points, style: 'dots', faint: true },
        { id: 'avg', label: '7-dages snit', points: trend.points, style: 'line', color: 'var(--ink)', plain: true },
      ]
    : [{ id: series.key, label: series.name, points: series.points, style: series.key === 'loebstid_sek' ? 'dots' : 'line', rpe: strength }];
  if (!series.points.length) return <p className="text-secondary text-ink-2">Ingen målinger endnu. Intet tal vises, før der er data.</p>;
  const hold = direction === 'hold';
  return (
    <TimeChart
      label={series.name}
      time={isTime(series.key)}
      format={format}
      series={s}
      refs={hold ? [] : [{ value: target, label: `Mål ${format(target)}` }]}
      band={hold ? { lo: target - (tolerance ?? 0), hi: target + (tolerance ?? 0), label: `Mål ${format(target - (tolerance ?? 0))}–${format(target + (tolerance ?? 0))}` } : undefined}
      conflicts={series.conflicts}
      marks={zoom ? [] : [{ date: today, label: 'i dag' }, { date: targetDate, label: 'måldato' }]}
      to={!zoom && targetDate > today ? targetDate : undefined}
    />
  );
}

