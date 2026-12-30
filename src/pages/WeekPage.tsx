import { useState } from 'react';
import { MeAvatar } from '../ui/Avatar';
import { useSearch } from 'wouter';
import type { WeeklySummary } from '../../shared/history';
import type { Plan } from '../../shared/plan.schema';
import type { Proposal } from '../../shared/proposals';
import { dateOfDay, weekForDate } from '../../shared/resolve';
import { AddActivityButton } from '../components/AddActivitySheet';
import { AthletePicker, useViewedAthlete } from '../components/AthletePicker';
import { CoachNotes } from '../components/CoachNotes';
import { GateBox } from '../components/GateBox';
import { WeekSessions } from '../components/WeekSessions';
import { useMorningTrends, useWorstLights } from '../data/health';
import { TREND_DAYS } from '../../shared/painRules';
import { useWeekOverrides } from '../data/schedule';
import { statusOf, useWeekWorkouts } from '../data/workouts';
import { effectiveSessions } from '../../shared/schedule';
import { formatDecimal } from '../logic/numbers';
import type { PainLight } from '../../shared/painRules';
import type { Week } from '../../shared/plan.schema';
import { CaretLeft, CaretRight, WarningCircle } from '@phosphor-icons/react';
import { ButtonLink, roundButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { Ring } from '../ui/Ring';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { LIGHT_TEXT, StatusDot } from '../ui/StatusLight';
import { useCoachNotes } from '../data/notes';
import { useMonitors, usePlan, type ActivePlan } from '../data/plan';
import { useRemote } from '../data/remote';
import { formatShort, todayIso } from '../lib/dates';
import { WeekCard } from './HistoryPage';
import { PlanStatus } from './PlanStatus';
import { ReadOnlyNote } from './ProposalPage';

const currentWeek = (plan: Plan, today: string) => weekForDate(plan, today)?.weekNo ?? (today < plan.startDate ? 1 : plan.weeks.length);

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

/** Hvordan går ugen? Sessioner lavet ud af planlagte i en ring, løbe-km og lysken. */
function WeekProgress({ week }: { week: Week }) {
  const workouts = useWeekWorkouts(week);
  const overrides = useWeekOverrides(week.weekNo);
  const groin = useWorstLights();
  const monitors = useMonitors();
  if (!workouts) return null;
  const planned = effectiveSessions(week, overrides ?? []).filter((s) => !s.optional);
  const done = planned.filter((s) => statusOf(workouts, { week, sessionId: s.sessionId, plannedDay: s.plannedDay }).status === 'lavet').length;
  const km = workouts.filter((w) => w.type === 'løb').reduce((sum, w) => sum + (w.distance_km ?? 0), 0);
  const lights = workouts.map((w) => groin.get(w.uuid)?.light).filter((l): l is PainLight => !!l);
  const counts = (['grøn', 'gul', 'rød'] as const).map((l) => [l, lights.filter((x) => x === l).length] as const).filter(([, n]) => n > 0);

  return (
    <Card className="mb-8">
      <div className="flex items-center gap-5">
        <Ring progress={planned.length ? done / planned.length : 0} size={112} stroke={11} label={`${done} af ${planned.length} sessioner lavet`}>
          <span>
            <span className="num block text-title">
              {done}/{planned.length}
            </span>
            <span className="block text-footnote text-ink-2">sessioner</span>
          </span>
        </Ring>
        <dl className="min-w-0 flex-1 space-y-3">
          <div>
            <dt className="text-footnote text-ink-2">Løb</dt>
            <dd className="num text-headline">
              {formatDecimal(Math.round(km * 100) / 100)} km{week.kmLabel && <span className="font-normal text-ink-2"> af {week.kmLabel}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-footnote text-ink-2">{monitors.length === 1 ? monitors[0].label : 'Smerte'}</dt>
            <dd className="text-secondary">
              {counts.length === 0 ? (
                <span className="text-ink-2">Ingen målinger endnu</span>
              ) : (
                counts.map(([l, n]) => (
                  <span key={l} className="mr-3 inline-flex items-center gap-1.5">
                    <StatusDot light={l} />
                    <span className="num">
                      {n} {LIGHT_TEXT[l].toLowerCase()}
                    </span>
                  </span>
                ))
              )}
            </dd>
          </div>
        </dl>
      </div>
      {week.focus && (
        <div className="mt-4 border-t-[0.5px] border-separator pt-3">
          <p className="text-footnote text-ink-2">Ugens fokus</p>
          <p className="text-secondary">{week.focus}</p>
        </div>
      )}
    </Card>
  );
}

/**
 * Advarsel når morgenscorerne for en monitor stiger (shared/painRules.ts: de sidste 7 dage mindst 1 over de 7 før).
 * Ikke en farve: trafiklyset pr. session er uændret, men tendensen er værd at holde øje med.
 */
function PainTrendWarning() {
  const rising = useMorningTrends().filter((t) => t.trend.rising);
  if (!rising.length) return null;
  return (
    <div role="status" className="-mt-5 mb-8 flex flex-col gap-2">
      {rising.map(({ monitor, trend }) => (
        <Card key={monitor.id} className="flex items-start gap-3 py-4">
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

function OwnWeek({ linked }: { linked: number | undefined }) {
  const { active, slug } = usePlan();
  const today = todayIso();
  const plan = active?.plan;
  const current = plan ? currentWeek(plan, today) : 1;
  const [weekNo, setWeekNo] = useState<number | undefined>(linked);
  const shown = plan && weekNo && plan.weeks.some((w) => w.weekNo === weekNo) ? weekNo : current;
  const notes = useCoachNotes(shown);
  if (!plan) return <PlanStatus title="Uge" picker />;

  const index = plan.weeks.findIndex((w) => w.weekNo === shown);
  const week = plan.weeks[index];
  const step = (d: number) => setWeekNo(plan.weeks[index + d]?.weekNo ?? shown);

  return (
    <Screen wide title={`Uge ${week.weekNo}`} subtitle={subtitle(week)} accessory={<><WeekNav plan={plan} index={index} onStep={step} /><MeAvatar /></>}>
      <AthletePicker value={slug} />
      {/* Telefon: status, sessioner, port. Computer: sessionerne til venstre, status og port til højre. */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:grid-rows-[auto_1fr] xl:gap-x-8">
        <div className="min-w-0 xl:col-start-2 xl:row-start-1">
          <WeekProgress week={week} />
          {week.weekNo === current && <PainTrendWarning />}
        </div>
        <div className="min-w-0 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          <CoachNotes notes={notes} plan={plan} />
          <WeekSessions plan={plan} week={week} today={today} />
          <AddActivityButton />
        </div>
        <div className="mt-8 min-w-0 xl:col-start-2 xl:row-start-2 xl:mt-0">
          <GateBox plan={plan} week={week} />
        </div>
      </div>
    </Screen>
  );
}

/** Trænervisning: en anden atlets uge, hentet fra serveren og skrivebeskyttet. */
function CoachWeek({ slug, name }: { slug: string; name: string }) {
  const remote = useRemote<ActivePlan | null>(slug, '/plan/active');
  const proposals = useRemote<Proposal[]>(slug, '/proposals?status=afventer');
  const plan = remote.data?.plan;
  const [weekNo, setWeekNo] = useState<number>();
  const shown = plan ? (weekNo && plan.weeks.some((w) => w.weekNo === weekNo) ? weekNo : currentWeek(plan, todayIso())) : undefined;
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

  if (remote.error) return <Screen title="Uge">{header}<ErrorText>{remote.error}</ErrorText></Screen>;
  if (remote.loading) return <Screen title="Uge">{header}<Muted>Henter …</Muted></Screen>;
  if (!plan || !shown)
    return (
      <Screen title="Uge">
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
