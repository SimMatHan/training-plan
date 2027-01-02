import { Check, DotsThree } from '@phosphor-icons/react';
import { useState, type Ref } from 'react';
import { Link } from 'wouter';
import type { PainAssessment } from '../../../shared/pain';
import type { Plan, Week } from '../../../shared/plan.schema';
import { dateOfDay } from '../../../shared/resolve';
import { plannedKm } from '../../../shared/progress';
import { useCoachNotes } from '../../data/notes';
import { withBack } from '../../lib/back';
import { formatLong, formatShort, fromIsoDate, weekday, WEEKDAYS_SHORT } from '../../lib/dates';
import type { DayEntry } from '../../logic/calendar';
import { formatDecimal } from '../../logic/numbers';
import { toneOfEntry, type Tone } from '../../logic/today';
import { rowDetail, rowValue, type PlanWeek } from '../../logic/weeks';
import { StatusLight } from '../../ui/StatusLight';
import { CoachNotes } from '../CoachNotes';
import { PlannedOptions } from './PlannedOptions';

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export const STRIPE: Record<Tone, string> = { strength: 'var(--cat-legs)', run: 'var(--run)', mobility: 'var(--cat-mobility)', rest: 'var(--ink-3)', pain: 'var(--ink-3)' };

/** "Tærskelfase: fokus for ugen" under ugens pas. */
export const weekNote = (week: Week) => [week.phase.replace(/(fase)?$/, 'fase'), week.focus].filter(Boolean).join(': ');

/** Siden for et pas, der ikke er begyndt: samme adresse som kalenderens links. */
const passHref = (e: DayEntry) => `/session/${e.session!.id}?uge=${e.weekNo}&dag=${e.plannedDay}`;

/** Et pas: dagen, farven for slagsen, navnet og tallet. Hele rækken åbner passet; menuen flytter det eller springer det over. */
function PassRow({ entry: e, week, today, light, showDay, onOptions }: { entry: DayEntry; week: Week; today: string; light: PainAssessment['light'] | undefined; showDay: boolean; onOptions: () => void }) {
  const open = e.workout && e.state !== 'sprunget-over';
  const quiet = e.state === 'misset' || e.state === 'sprunget-over';
  const isToday = e.date === today;
  const value = rowValue(e, week);
  const detail = rowDetail(e, week, today);
  const color = STRIPE[toneOfEntry(e)];
  const planned = !!e.session && !!e.weekNo;
  return (
    <li className="flex min-h-[60px] items-center gap-3">
      <span className="w-9 shrink-0 text-center">
        <span className="sr-only">{formatLong(e.date)}</span>
        {showDay && (
          <span aria-hidden="true">
            <span className="block text-[12px] leading-[15px] text-ink-2">{cap(WEEKDAYS_SHORT[weekday(e.date)])}</span>
            <span className="num block text-headline">{fromIsoDate(e.date).getDate()}</span>
          </span>
        )}
      </span>
      <span
        className="relative flex min-h-12 min-w-0 flex-1 items-center rounded-field bg-fill"
        style={isToday ? { background: `color-mix(in srgb, ${color} 12%, transparent)` } : undefined}
      >
        <Link
          href={withBack(open ? `/session/${e.workout!.uuid}` : passHref(e), `/uge?uge=${week.weekNo}`)}
          aria-current={isToday ? 'date' : undefined}
          className={`flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-field py-1 pl-2 min-[360px]:gap-3 transition-transform duration-100 ease-ios active:scale-[.97] ${planned && !open ? '' : 'pr-3'}`}
        >
          <span aria-hidden="true" className={`h-8 w-[5px] shrink-0 rounded-full ${quiet ? 'opacity-35' : ''}`} style={{ background: color }} />
          <span className="min-w-0 flex-1">
            <span data-title className={`block text-[17px] hyphens-auto [overflow-wrap:anywhere] leading-[21px] font-medium ${quiet ? 'text-ink-2' : ''}`}>{e.title}</span>
            {(detail || light) && (
              <span className="num flex min-w-0 items-center gap-2 text-[13px] leading-[17px] text-ink-2">
                {light && <StatusLight light={light} small />}
                {detail && <span className={e.state === 'sprunget-over' ? '' : 'truncate'}>{detail}</span>}
              </span>
            )}
          </span>
          {e.state === 'lavet' && (
            <>
              <Check size={16} weight="bold" className="shrink-0 text-status-green" aria-hidden="true" />
              <span className="sr-only">Lavet</span>
            </>
          )}
          {value && !quiet && <span className={`num shrink-0 text-secondary font-semibold ${e.state === 'lavet' ? '-ml-1.5' : ''}`}>{value}</span>}
        </Link>
        {planned && !open && (
          <button
            type="button"
            onClick={onOptions}
            aria-label={`Flyt eller spring over: ${e.title}`}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-transform duration-100 ease-ios hover:text-ink active:scale-[.97]"
          >
            <DotsThree size={22} weight="bold" aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  );
}

/** Én uge på Plan: overskrift, hvor langt man er, passene og ugens fokus. */
export function WeekSection({ plan, item, current, today, lights, ref }: { plan: Plan; item: PlanWeek; current: number | undefined; today: string; lights: ReadonlyMap<string, PainAssessment>; ref?: Ref<HTMLElement> }) {
  const { week, rows, done, planned } = item;
  const notes = useCoachNotes(week.weekNo);
  const [options, setOptions] = useState<DayEntry | null>(null);
  const away = current === undefined ? null : week.weekNo - current;
  const title = away === 0 ? 'Denne uge' : away === 1 ? 'Næste uge' : `Uge ${week.weekNo}`;
  const km = plannedKm(week, plan);
  const status = away !== null && away <= 0 ? `${done} af ${planned} pas` : km ? `${formatDecimal(km)} km` : `${planned} pas`;
  const near = away === 0 || away === 1;

  return (
    <section ref={ref} id={`uge-${week.weekNo}`} aria-labelledby={`uge-${week.weekNo}-titel`} className="scroll-mt-16 rounded-card bg-surface px-3 pt-3.5 pb-2">
      <div className="flex items-baseline justify-between gap-3 px-1 pb-1">
        <h2 id={`uge-${week.weekNo}-titel`} className="text-[20px] leading-[26px] font-bold">
          {title}
          {!near && (
            <span className="num ml-2 text-secondary font-normal text-ink-2">
              {formatShort(week.startDate)}–{formatShort(dateOfDay(week, 7))}
            </span>
          )}
        </h2>
        {planned > 0 && <span className="num shrink-0 text-secondary text-ink-2">{status}</span>}
      </div>
      <CoachNotes notes={notes} plan={plan} className="-mx-1 mb-1" />
      {rows.length > 0 ? (
        <ul>
          {rows.map((e, i) => (
            <PassRow
              key={e.key}
              entry={e}
              week={week}
              today={today}
              light={e.workout && lights.get(e.workout.uuid)?.light}
              showDay={rows[i - 1]?.date !== e.date}
              onOptions={() => setOptions(e)}
            />
          ))}
        </ul>
      ) : (
        <p className="px-1 py-2 text-secondary text-ink-2">Ingen faste pas i denne uge.</p>
      )}
      <p className="px-1 pt-1.5 pb-2 text-footnote text-ink-2">{weekNote(week)}</p>
      {options && <PlannedOptions plan={plan} week={week} sessionId={options.session!.id} plannedDay={options.plannedDay!} onClose={() => setOptions(null)} />}
    </section>
  );
}
