import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CaretLeft, CaretRight, CaretUp, WarningCircle } from '@phosphor-icons/react';
import { useSearch } from 'wouter';
import type { WeeklySummary } from '../../shared/history';
import { parseGate } from '../../shared/pain';
import { TREND_DAYS } from '../../shared/painRules';
import type { Plan, Week } from '../../shared/plan.schema';
import { kmRamp } from '../../shared/progress';
import type { Proposal } from '../../shared/proposals';
import { dateOfDay, planEndDate, weekForDate } from '../../shared/resolve';
import { AthletePicker, useViewedAthlete } from '../components/AthletePicker';
import { GateBox } from '../components/GateBox';
import { KmBars } from '../components/plan/KmBars';
import { PlanViews } from '../components/plan/PlanViews';
import { WeekSection } from '../components/plan/WeekSection';
import { useCalendar } from '../data/calendar';
import { useProgressData } from '../data/goals';
import { useMorningTrends, useWorstLights } from '../data/health';
import { usePlan, type ActivePlan } from '../data/plan';
import { useRemote } from '../data/remote';
import { formatLong, formatShort, todayIso } from '../lib/dates';
import { holdAt } from '../lib/hold';
import { addDays } from '../logic/calendar';
import { formatDecimal } from '../logic/numbers';
import { currentWeekNo, planWeeks } from '../logic/weeks';
import { MeAvatar } from '../ui/Avatar';
import { ButtonLink, roundButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { WeekCard } from './HistoryPage';
import { PlanStatus } from './PlanStatus';
import { ReadOnlyNote } from './ProposalPage';

export function WeekPage() {
  const search = new URLSearchParams(useSearch());
  const viewed = useViewedAthlete(search.get('atlet'));
  // ?uge=<n> fra et kalenderlink åbner den uge.
  const linked = Number(search.get('uge')) || undefined;
  return viewed.own ? <OwnWeek linked={linked} /> : <CoachWeek slug={viewed.slug} name={viewed.name} />;
}

/** Forrige/næste uge som to runde knapper ved titlen. */
function WeekNav({ plan, index, onStep }: { plan: Plan; index: number; onStep: (d: number) => void }) {
  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => onStep(-1)} disabled={index === 0} aria-label="Forrige uge" className={roundButton}>
        <CaretLeft size={18} weight="bold" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => onStep(1)} disabled={index === plan.weeks.length - 1} aria-label="Næste uge" className={roundButton}>
        <CaretRight size={18} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

const subtitle = (week: Week) => `${formatShort(week.startDate)}–${formatShort(dateOfDay(week, 7))} · ${week.phase}`;

/**
 * Advarsel når morgenscorerne for en monitor stiger (shared/painRules.ts: de sidste 7 dage mindst 1 over de 7 før).
 * Ikke en farve: trafiklyset pr. session er uændret, men tendensen er værd at holde øje med.
 */
function PainTrendWarning() {
  const rising = useMorningTrends().filter((t) => t.trend.rising);
  if (!rising.length) return null;
  return (
    <div role="status" className="flex flex-col gap-3">
      {rising.map(({ monitor, trend }) => (
        <Card key={monitor.id} className="flex items-start gap-3">
          <WarningCircle size={22} weight="fill" className="mt-0.5 shrink-0 text-status-yellow" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-headline">{monitor.label}: morgenscorerne stiger</p>
            <p className="num text-secondary text-ink-2">
              Snit {formatDecimal(trend.recent)} de sidste {TREND_DAYS} dage mod {formatDecimal(trend.before)} de {TREND_DAYS} dage før. Det er en advarsel, ikke en
              farve: hold øje med det.
            </p>
          </div>
        </Card>
      ))}
    </div>
  );
}

/**
 * Planens uger under hinanden. Siden åbner på denne uge med km pr. uge øverst; de tidligere uger foldes ud over den,
 * uden at det, man ser på, flytter sig. ?uge=<n> (kalenderlinks, tilbage fra et pas) ruller til ugen.
 */
function OwnWeek({ linked }: { linked: number | undefined }) {
  const { active, slug } = usePlan();
  const plan = active?.plan;
  if (!plan) return <PlanStatus title="Plan" picker accessory={<PlanViews value="/uge" />} />;
  return <Weeks key={active.meta.version} plan={plan} slug={slug} linked={linked} />;
}

function Weeks({ plan, slug, linked }: { plan: Plan; slug: string; linked: number | undefined }) {
  const today = todayIso();
  const lights = useWorstLights();
  // Et pas kan være lavet dagen efter sin uge.
  const calendar = useCalendar(plan.startDate, addDays(planEndDate(plan), 7));
  const data = useProgressData();
  const ramp = useMemo(() => data && kmRamp(data, plan.startDate, plan.weeks.at(-1)!.startDate), [data, plan]);
  const current = weekForDate(plan, today)?.weekNo;
  const from = currentWeekNo(plan, today);
  const gate = parseGate(plan.groin?.gate);
  const [past, setPast] = useState(!!linked && linked < from);
  const here = useRef<HTMLElement>(null);
  const before = useRef<number | null>(null);
  const target = useRef(linked && linked !== from ? linked : undefined);

  const show = (weekNo: number) => {
    target.current = weekNo;
    if (weekNo < from && !past) setPast(true);
    else jump();
  };
  const jump = () => {
    const el = target.current && document.getElementById(`uge-${target.current}`);
    target.current = undefined;
    if (el) el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const ready = !!calendar && !!data;
  // Fra et link: straks til ugen, når passene er læst.
  useEffect(() => {
    const el = ready && target.current && document.getElementById(`uge-${target.current}`);
    if (!el) return;
    target.current = undefined;
    return holdAt(el, parseFloat(getComputedStyle(el).scrollMarginTop));
  }, [ready, past]);
  // De tidligere uger kommer ind over denne uge: bliv ved det, man så på.
  useLayoutEffect(() => {
    if (before.current === null || !here.current) return;
    const top = before.current;
    before.current = null;
    return holdAt(here.current, top);
  }, [past]);

  const weeks = calendar ? planWeeks(plan, calendar.entries) : [];
  const shown = weeks.filter((w) => past || w.week.weekNo >= from);
  const subtitle = current ? `Uge ${current} af ${plan.weeks.length}` : today < plan.startDate ? `Begynder ${formatLong(plan.startDate)}` : `Sluttede ${formatLong(planEndDate(plan))}`;

  return (
    <Screen wide title="Plan" subtitle={subtitle} accessory={<PlanViews value="/uge" />}>
      <AthletePicker value={slug} />
      {/* Telefon: km, advarsel og uger. Computer: ugerne til venstre, resten til højre. */}
      {ready && (
        <div className="flex flex-col gap-3 xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start xl:gap-x-8">
          <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-16 xl:col-start-2 xl:row-start-1">
            {ramp && <KmBars weeks={ramp} current={current} onPick={show} />}
            <PainTrendWarning />
          </div>
          <div className="flex min-w-0 flex-col gap-3 xl:col-start-1 xl:row-start-1">
            {from > plan.weeks[0].weekNo && (
              <button
                type="button"
                aria-expanded={past}
                onClick={() => {
                  before.current = here.current?.getBoundingClientRect().top ?? null;
                  setPast(!past);
                }}
                className="relative -my-1 flex h-7 items-center justify-center gap-1.5 self-center rounded-full px-4 text-footnote font-medium text-ink-2 before:absolute before:-inset-x-4 before:-inset-y-2"
              >
                {past ? 'Skjul tidligere uger' : 'Tidligere uger'}
                <CaretUp size={12} weight="bold" aria-hidden="true" className={past ? 'rotate-180' : ''} />
              </button>
            )}
            {shown.map((w) => (
              <div key={w.week.weekNo} className="flex flex-col gap-3">
                <WeekSection ref={w.week.weekNo === from ? here : undefined} plan={plan} item={w} current={current} today={today} lights={lights} />
                {gate && w.week.weekNo === gate.toWeek - 1 && <GateBox plan={plan} week={w.week} className="" />}
              </div>
            ))}
          </div>
        </div>
      )}
    </Screen>
  );
}

/** Trænervisning: en anden atlets uge, hentet fra serveren og skrivebeskyttet. */
function CoachWeek({ slug, name }: { slug: string; name: string }) {
  const remote = useRemote<ActivePlan | null>(slug, '/plan/active');
  const proposals = useRemote<Proposal[]>(slug, '/proposals?status=afventer');
  const plan = remote.data?.plan;
  const [weekNo, setWeekNo] = useState<number>();
  const shown = plan ? (weekNo && plan.weeks.some((w) => w.weekNo === weekNo) ? weekNo : currentWeekNo(plan, todayIso())) : undefined;
  const summary = useRemote<WeeklySummary>(slug, shown ? `/history/weeks/${shown}` : null);
  const pending = proposals.data?.length ?? 0;

  const header = (
    <>
      <AthletePicker value={slug} />
      <ReadOnlyNote name={name} />
      <ButtonLink href={`/forslag?atlet=${slug}`} className="mb-6">
        Forslag fra Claude{pending > 0 && ` · ${pending} venter`}
      </ButtonLink>
    </>
  );

  if (remote.error) return <Screen title="Plan">{header}<ErrorText>{remote.error}</ErrorText></Screen>;
  if (remote.loading) return <Screen title="Plan">{header}<Muted>Henter …</Muted></Screen>;
  if (!plan || !shown)
    return (
      <Screen title="Plan">
        {header}
        <Muted>{name} har ingen plan endnu.</Muted>
      </Screen>
    );

  const index = plan.weeks.findIndex((w) => w.weekNo === shown);
  const week = plan.weeks[index];
  return (
    <Screen
      title={`Uge ${week.weekNo}`}
      subtitle={`${name} · ${subtitle(week)}`}
      accessory={<><WeekNav plan={plan} index={index} onStep={(d) => setWeekNo(plan.weeks[index + d]?.weekNo ?? shown)} /><MeAvatar /></>}
    >
      {header}
      {week.focus && <Muted className="mb-3 px-1">{week.focus}</Muted>}
      <ErrorText>{summary.error}</ErrorText>
      {summary.data ? (
        <ul>
          <WeekCard key={week.weekNo} week={summary.data} isCurrent plan={plan} readOnly />
        </ul>
      ) : (
        !summary.error && <Muted>Henter …</Muted>
      )}
    </Screen>
  );
}
