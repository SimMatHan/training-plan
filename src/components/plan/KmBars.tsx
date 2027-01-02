import type { RampWeek } from '../../../shared/progress';
import { formatDecimal } from '../../logic/numbers';

/** Søjlernes højeste punkt i px. */
const HEIGHT = 52;

/**
 * Sidens helte-kort: km pr. uge i planen. Løbet er orange, ugen man står i mørk, og det, der kommer, svagt.
 * Et tryk på en søjle ruller til ugen. Uden km i planen vises kortet ikke.
 */
export function KmBars({ weeks, current, onPick }: { weeks: RampWeek[]; current: number | undefined; onPick: (weekNo: number) => void }) {
  const bars = weeks.filter((w) => w.planWeek !== null).map((w) => ({ no: w.planWeek!, past: w.actual !== null && w.planWeek !== current, km: w.planWeek === current ? Math.max(w.planned ?? 0, w.actual ?? 0) : (w.actual ?? w.planned ?? 0), week: w }));
  const top = Math.max(...bars.map((b) => b.km));
  if (!(top > 0)) return null;
  const now = bars.find((b) => b.no === current)?.week;
  const title = !now
    ? `${bars.length} uger med løb`
    : now.actual && now.planned
      ? `${formatDecimal(now.actual)} af ${formatDecimal(now.planned)} km i denne uge`
      : now.planned || now.actual
        ? `${formatDecimal(now.planned || now.actual)} km i denne uge`
        : 'Intet løb i denne uge';
  const last = bars.at(-1)!.no;

  return (
    <section aria-label="Løb pr. uge" className="glass-hero rounded-hero px-4 pt-3.5 pb-3">
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <p className="num text-headline">{title}</p>
        <p className="shrink-0 text-footnote text-ink-2">Løb pr. uge</p>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
        {bars.map((b) => (
          <button
            key={b.no}
            type="button"
            onClick={() => onPick(b.no)}
            aria-label={`Uge ${b.no}: ${[b.past || b.week.actual ? `${formatDecimal(b.week.actual ?? 0)} km løbet` : '', b.week.planned != null ? `${formatDecimal(b.week.planned)} km planlagt` : ''].filter(Boolean).join(', ') || 'intet løb'}`}
            aria-current={b.no === current ? 'true' : undefined}
            className="relative flex flex-col items-center justify-end before:absolute before:inset-x-0 before:-top-2 before:-bottom-3"
            style={{ height: HEIGHT + 20 }}
          >
            <span
              aria-hidden="true"
              className={`w-[72%] max-w-10 rounded-[5px] ${b.no === current ? 'bg-ink' : b.past ? 'bg-run' : 'bg-run-soft'}`}
              style={{ height: Math.max(3, (b.km / top) * HEIGHT) }}
            />
            <span aria-hidden="true" className={`num h-5 pt-[3px] text-[12px] leading-[15px] ${b.no === current ? 'font-semibold text-ink' : 'text-ink-2'}`}>
              {b.no === current || ((b.no === bars[0].no || b.no === last) && Math.abs(b.no - (current ?? -9)) > 1) ? b.no : ''}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
