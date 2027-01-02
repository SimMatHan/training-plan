import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import type { CSSProperties } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { weekForDate } from '../../shared/resolve';
import { useCalendar } from '../data/calendar';
import { useShownPlan } from '../data/plan';
import { formatLong, fromIsoDate, todayIso } from '../lib/dates';
import { monthGrid, shiftMonth, type DayEntry, type DayState } from '../logic/calendar';
import { formatDecimal } from '../logic/numbers';
import { roundButton, smallButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { Muted, Screen } from '../ui/Screen';
import { STRIPE } from '../components/plan/WeekSection';
import { PlanViews } from '../components/plan/PlanViews';
import { toneOfEntry, type Tone } from '../logic/today';
import { PlanStatus } from './PlanStatus';

const monthName = new Intl.DateTimeFormat('da-DK', { month: 'long' });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const HEAD = ['Man', 'Tir', 'Ons', 'Tor', 'Fre', 'Lør', 'Søn'];

const STATE_TEXT: Record<DayState, string> = { lavet: 'lavet', 'i-gang': 'i gang', planlagt: 'planlagt', misset: 'misset', 'sprunget-over': 'sprunget over' };

/** Et mærke i kalenderen: farven for slagsen som i ugebåndet og på Plan. */
type Mark = { tone: Tone; state: DayEntry['state'] };

/** En prik pr. session: fyldt = lavet, ring i kategoriens farve = planlagt, grå ring = misset eller sprunget over. */
function Dot({ entry }: { entry: Mark }) {
  const color = STRIPE[entry.tone];
  const style: CSSProperties =
    entry.state === 'lavet' || entry.state === 'i-gang'
      ? { background: color, opacity: entry.state === 'i-gang' ? 0.55 : 1 }
      : entry.state === 'planlagt'
        ? { boxShadow: `inset 0 0 0 1.5px ${color}` }
        : { boxShadow: 'inset 0 0 0 1.5px var(--ink-3)' };
  return <span aria-hidden="true" className="inline-block size-[7px] shrink-0 rounded-full" style={style} />;
}

/** En session i en dag på computer: prik og navn. Misset og sprunget over er dæmpet, som i ugelisten. */
function CellLine({ entry, title }: { entry: Mark; title: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 px-1">
      <Dot entry={entry} />
      <span className={`truncate text-footnote ${entry.state === 'misset' || entry.state === 'sprunget-over' ? 'text-ink-2' : 'text-ink'}`}>{title}</span>
    </span>
  );
}

function MonthNav({ month, onStep, showToday }: { month: string; onStep: (n: number) => void; showToday: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {showToday && (
        <button type="button" onClick={() => onStep(0)} className={smallButton('secondary', 'px-3.5')}>
          I dag
        </button>
      )}
      <button type="button" onClick={() => onStep(-1)} aria-label={`Forrige måned (${cap(monthName.format(fromIsoDate(`${shiftMonth(month, -1)}-01`)))})`} className={roundButton}>
        <CaretLeft size={18} weight="bold" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => onStep(1)} aria-label={`Næste måned (${cap(monthName.format(fromIsoDate(`${shiftMonth(month, 1)}-01`)))})`} className={roundButton}>
        <CaretRight size={18} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Hvad skete der, og hvad kommer? Måneden som kalender med en prik pr. session (farve efter kategori,
 * fyldt når den er lavet). Tryk på en dag åbner dagens overblik.
 */
export function CalendarPage() {
  const plan = useShownPlan();
  const [, navigate] = useLocation();
  const today = todayIso();
  const thisMonth = today.slice(0, 7);
  const linked = new URLSearchParams(useSearch()).get('m');
  const month = linked && /^\d{4}-\d{2}$/.test(linked) ? linked : thisMonth;
  const grid = monthGrid(month);
  const data = useCalendar(grid[0][0], grid.at(-1)![6]);
  if (!plan) return <PlanStatus title="Plan" picker accessory={<PlanViews value="/kalender" />} />;

  const step = (n: number) => navigate(n === 0 ? '/kalender' : `/kalender?m=${shiftMonth(month, n)}`, { replace: true });

  // Måneden i tal: lavede træninger (uden mobilitet), løbe-km og dage med mobilitet.
  const inMonth = [...(data?.entries ?? [])].filter(([d]) => d.startsWith(month));
  const done = inMonth.flatMap(([, list]) => list.filter((e) => e.state === 'lavet'));
  const trainings = done.filter((e) => e.workout?.type !== 'mobilitet').length;
  const km = done.reduce((sum, e) => sum + (e.workout?.type === 'løb' ? (e.workout.distance_km ?? 0) : 0), 0);
  const mobilityDays = new Set([
    ...done.filter((e) => e.workout?.type === 'mobilitet').map((e) => e.date),
    ...[...(data?.rounds ?? [])].filter(([d, r]) => d.startsWith(month) && r.some((x) => x.done > 0)).map(([d]) => d),
  ]).size;
  const planned = inMonth.flatMap(([, list]) => list.filter((e) => e.state === 'planlagt')).length;

  const current = weekForDate(plan, today);
  const name = cap(monthName.format(fromIsoDate(`${month}-01`)));

  return (
    <Screen
      wide
      title="Plan"
      subtitle={current ? `Uge ${current.weekNo} af ${plan.weeks.length}` : 'Måned for måned'}
      accessory={<PlanViews value="/kalender" />}
    >
      <Card className="mb-3 px-2 pt-3 pb-2 lg:px-3">
        <div className="mb-3 flex items-center justify-between gap-3 pl-2">
          <h2 className="text-[20px] leading-[26px] font-bold">
            {name} <span className="num font-normal text-ink-2">{month.slice(0, 4)}</span>
          </h2>
          <MonthNav month={month} onStep={step} showToday={month !== thisMonth} />
        </div>
        <div className="grid grid-cols-[22px_repeat(7,minmax(0,1fr))] items-center lg:grid-cols-[36px_repeat(7,minmax(0,1fr))] lg:items-stretch">
          <span className="text-center text-caption text-ink-2" title="Uge i planen">
            Uge
          </span>
          {HEAD.map((d, i) => (
            <span key={i} className="pb-1 text-center text-caption font-semibold text-ink-2 lg:px-2.5 lg:pb-2 lg:text-left lg:text-footnote">
              <span className="lg:hidden" aria-hidden="true">
                {d[0]}
              </span>
              <span className="sr-only lg:not-sr-only">{d}</span>
            </span>
          ))}
          {grid.map((week) => {
            const planWeek = weekForDate(plan, week[0]) ?? weekForDate(plan, week[6]);
            return [
              <span key={`u${week[0]}`} className="num text-center text-caption text-ink-2 lg:pt-3 lg:text-footnote" aria-hidden="true">
                {planWeek?.weekNo ?? ''}
              </span>,
              ...week.map((date) => {
                const entries = data?.entries.get(date) ?? [];
                const rounds = data?.rounds.get(date) ?? [];
                const mobility = rounds.some((r) => r.done > 0);
                const outside = !date.startsWith(month);
                const isToday = date === today;
                const label = [
                  formatLong(date) + (isToday ? ', i dag' : ''),
                  ...entries.map((e) => `${e.title} ${STATE_TEXT[e.state]}`),
                  ...rounds.filter((r) => r.done > 0).map((r) => `mobilitet ${r.round} ${r.done} af ${r.total}`),
                ].join(', ');
                return (
                  <Link
                    key={date}
                    href={`/dag/${date}`}
                    aria-label={label}
                    aria-current={isToday ? 'date' : undefined}
                    className={`flex min-h-[54px] flex-col items-center gap-1 rounded-[10px] pt-1 pb-1.5 transition-colors duration-150 hover:bg-hover active:bg-surface-2 lg:min-h-[104px] lg:items-stretch lg:rounded-none lg:border-t-[0.5px] lg:border-separator lg:p-1.5`}
                  >
                    <span
                      className={`num grid size-8 place-items-center rounded-full ${isToday ? 'bg-brand-button text-body font-semibold text-on-brand' : outside ? 'text-secondary text-ink-2' : 'text-body text-ink'}`}
                    >
                      {Number(date.slice(8))}
                    </span>
                    <span className={`flex h-[7px] items-center gap-[3px] lg:hidden ${outside ? 'opacity-40' : ''}`}>
                      {entries.slice(0, 3).map((e) => (
                        <Dot key={e.key} entry={{ tone: toneOfEntry(e), state: e.state }} />
                      ))}
                      {mobility && entries.length < 3 && <Dot entry={{ tone: 'mobility', state: 'lavet' }} />}
                    </span>
                    {/* Computer: sessionernes navne i stedet for kun prikker. */}
                    <span className={`hidden min-w-0 flex-col gap-0.5 lg:flex ${outside ? '**:text-ink-2' : ''}`}>
                      {entries.slice(0, 3).map((e) => (
                        <CellLine key={e.key} entry={{ tone: toneOfEntry(e), state: e.state }} title={e.title} />
                      ))}
                      {mobility && entries.length < 3 && <CellLine entry={{ tone: 'mobility', state: 'lavet' }} title="Mobilitet" />}
                      {entries.length > 3 && <span className="px-1 text-caption text-ink-2">+{entries.length - 3} mere</span>}
                    </span>
                  </Link>
                );
              }),
            ];
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t-[0.5px] border-separator px-2 pt-2.5 text-footnote text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <Dot entry={{ tone: 'strength', state: 'lavet' }} /> Lavet
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot entry={{ tone: 'strength', state: 'planlagt' }} /> Planlagt
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot entry={{ tone: 'strength', state: 'misset' }} /> Misset eller sprunget over
          </span>
        </div>
      </Card>
      <Muted className="mb-8 px-1 lg:hidden">Tryk på en dag for at se hele dagens træning.</Muted>

      {data && (
        <section aria-label={`${name} i tal`} className="mb-10 lg:mt-8">
          <h2 className="mb-3 px-1 text-title">{name} i tal</h2>
          <Card>
            <dl className="grid grid-cols-3 gap-3">
              <Stat label="Træninger" value={String(trainings)} detail={planned ? `${planned} planlagt` : undefined} />
              <Stat label="Løb" value={formatDecimal(Math.round(km * 10) / 10) || '0'} unit="km" />
              <Stat label="Mobilitet" value={String(mobilityDays)} unit={mobilityDays === 1 ? 'dag' : 'dage'} />
            </dl>
          </Card>
        </section>
      )}
    </Screen>
  );
}

function Stat({ label, value, unit, detail }: { label: string; value: string; unit?: string; detail?: string }) {
  return (
    <div>
      <dt className="text-footnote text-ink-2">{label}</dt>
      <dd className="num text-title">
        {value}
        {unit && <span className="ml-1 text-secondary font-semibold">{unit}</span>}
      </dd>
      {detail && <dd className="num text-footnote text-ink-2">{detail}</dd>}
    </div>
  );
}
