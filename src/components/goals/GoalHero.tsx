import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { dayLabel, type GoalMilestone } from '../../../shared/goals';
import type { GoalSummary } from '../../../shared/progress';
import { formatWithYear } from '../../lib/dates';
import { roadStops, roadY, type RoadStop } from '../../logic/road';
import { StateLabel, valueText } from '../GoalBits';

const W = 326;
const X0 = 8;
const X1 = W - 10;
const x = (at: number) => X0 + at * (X1 - X0);
const path = (from: number, to: number) =>
  Array.from({ length: 41 }, (_, i) => from + ((to - from) * i) / 40)
    .map((at, i) => `${i ? 'L' : 'M'}${x(at).toFixed(1)},${roadY(at).toFixed(1)}`)
    .join(' ');

/** Vejen fra begyndelsen til måldatoen, med i dag og milepælene. Ren figur: alt står også i teksten til VoiceOver. */
export function Road({ stops, empty = false }: { stops: RoadStop[]; /** Uden et mål: kun en figur. */ empty?: boolean }) {
  const now = stops.find((s) => s.kind === 'i-dag')!.at;
  const text = stops.map((s) => (s.kind === 'i-dag' ? 'du er her i dag' : `${s.kind === 'mål' ? 'målet' : s.title} ${dayLabel(s.date, false)}`)).join(', ');
  return (
    <svg viewBox={`0 0 ${W} 80`} role="img" aria-label={empty ? 'En vej, der venter på et mål' : `Vejen til målet: ${text}`} className="block h-auto w-full max-w-[560px] overflow-visible">
      {now < 1 && <path d={path(now, 1)} fill="none" stroke="var(--ink-2)" strokeOpacity={0.6} strokeWidth={4} strokeLinecap="round" strokeDasharray="1 9" />}
      {now > 0 && <path d={path(0, now)} fill="none" stroke="var(--brand-red)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />}
      {stops.map((s) => {
        const cx = x(s.at);
        const cy = roadY(s.at);
        // Navnet holder sig inden for feltet.
        const half = ((s.label?.length ?? 0) * 6.6) / 2;
        const tx = Math.min(W - half, Math.max(half, cx));
        return (
          <g key={`${s.kind}-${s.date}-${s.title}`}>
            {s.kind === 'i-dag' ? (
              <>
                <circle cx={cx} cy={cy} r={9} fill="var(--on-brand)" stroke="var(--separator)" strokeWidth={1} />
                <circle cx={cx} cy={cy} r={5} fill="var(--brand-red)" />
              </>
            ) : s.kind === 'mål' ? (
              <circle cx={cx} cy={cy} r={7} fill="none" stroke="var(--ink)" strokeWidth={3} />
            ) : (
              <circle cx={cx} cy={cy} r={s.kind === 'test' || s.kind === 'løb' ? 6 : 5} fill={s.kind === 'test' || s.kind === 'løb' ? 'var(--run)' : 'var(--ink-2)'} />
            )}
            {s.label && (
              <text x={tx} y={cy + 24} textAnchor="middle" className={`text-[12px] ${s.kind === 'i-dag' ? 'fill-ink font-semibold' : 'fill-ink-2'}`}>
                {s.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-footnote text-ink-2">{label}</dt>
      <dd className="num text-[20px] leading-[26px] font-bold whitespace-nowrap max-[359px]:text-[17px]">{children}</dd>
    </div>
  );
}

/** Det næste A-mål: dage igen, vejen dertil, hvor du er nu, målet og status. */
export function GoalHero({ summary, milestones, today, href }: { summary: GoalSummary; milestones: readonly GoalMilestone[]; today: string; href: string }) {
  const { goal, progress } = summary;
  const c = progress.criterion;
  const start = [progress.baseline?.date, goal.created_at.slice(0, 10)].filter((d): d is string => !!d).sort()[0];
  const days = Math.max(0, progress.daysLeft);
  return (
    <Link href={href} className="glass-hero block rounded-hero px-4 pt-[18px] pb-4 transition-transform duration-100 ease-ios active:scale-[.98]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="sr-only">Næste A-mål</p>
          <h2 data-title className="text-card-title hyphens-auto [overflow-wrap:anywhere]">{goal.title}</h2>
          <p className="num text-secondary text-ink-2">{formatWithYear(goal.target_date)}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="num text-gradient block text-[44px] leading-[44px] font-bold tracking-[-0.03em]">{days}</span>
          <span className="block text-footnote text-ink-2">{days === 1 ? 'dag igen' : 'dage igen'}</span>
        </p>
      </div>
      <div className="mt-3.5 mb-2">
        <Road stops={roadStops(goal, start ?? today, today, milestones)} />
      </div>
      {c ? (
        <dl className="grid grid-cols-[auto_auto_auto] justify-between gap-2.5">
          <Cell label={c.metricKey.startsWith('prognose') ? 'Prognose nu' : 'Nu'}>{progress.latest ? valueText(c.metricKey, progress.latest.value, c.unit) : '–'}</Cell>
          <Cell label="Mål">{valueText(c.metricKey, c.target, c.unit)}</Cell>
          <div className="min-w-0">
            <dt className="text-footnote text-ink-2">Status</dt>
            <dd className="flex min-h-[26px] items-center">
              <StateLabel progress={progress} className="text-headline! max-[359px]:text-secondary!" />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-footnote text-ink-2">Fremdriften vises af procesmålene.</p>
      )}
    </Link>
  );
}
