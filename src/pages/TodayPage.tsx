import { Check, Circle, CircleHalf, MinusCircle } from '@phosphor-icons/react';
import { watchRunsFor } from '../../shared/coros';
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { Plan, Week } from '../../shared/plan.schema';
import { getSession, planEndDate, weekForDate } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { AddActivityButton } from '../components/AddActivitySheet';
import { CoachNotes } from '../components/CoachNotes';
import { CountdownCard, LatestCard, PainCard, ReadinessCard, SleepCard, SourcesCard } from '../components/dashboard/Dashboard';
import { GateBox } from '../components/GateBox';
import { GoalProposalBanner } from '../components/GoalBits';
import { MobilityCards } from '../components/MobilityCards';
import { MobilityRounds } from '../components/MobilityRounds';
import { MorningPainCards } from '../components/MorningPainCard';
import { PlanlessLog } from '../components/PlanlessLog';
import { ProposalBanner } from '../components/ProposalBanner';
import { useSessionOpener } from '../components/SessionAction';
import { SyncBadge } from '../components/SyncBadge';
import { TodayCard } from '../components/TodayCard';
import { useCoros, useThresholdHr } from '../data/coros';
import { useWithings } from '../data/withings';
import { useProgressData } from '../data/goals';
import { useWorstLights } from '../data/health';
import { useExerciseOverview } from '../data/history';
import { useCoachNotes } from '../data/notes';
import { usePlan } from '../data/plan';
import { useWeekOverrides } from '../data/schedule';
import { statusOf, useWeekWorkouts, type SessionStatus } from '../data/workouts';
import { useMe } from '../lib/auth';
import { formatLong, todayIso, weekday, WEEKDAYS_SHORT } from '../lib/dates';
import { sessionDetail, sessionTitle } from '../lib/sessions';
import { Avatar } from '../ui/Avatar';
import { PrimaryButton, SecondaryButton } from '../ui/Button';
import { preferPlayer } from '../lib/mobilityView';
import { Card, Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { Columns, Muted, Screen } from '../ui/Screen';
import { PlanStatus } from './PlanStatus';

/** "Uge 6 af 14, tærskelfase". */
const weekLine = (plan: Plan, week: Week) => `Uge ${week.weekNo} af ${plan.weeks.length}, ${week.phase.toLowerCase().replace(/(fase)?$/, 'fase')}`;

export function TodayPage() {
  const { active, none, loading, slug } = usePlan();
  const me = useMe();
  const coros = useCoros(slug);
  const withings = useWithings(slug);
  const data = useProgressData();
  const thresholdHr = useThresholdHr();
  const today = todayIso();
  const week = active ? weekForDate(active.plan, today) : undefined;
  const workouts = useWeekWorkouts(week);
  const groin = useWorstLights();
  const overrides = useWeekOverrides(week?.weekNo);
  const notes = useCoachNotes(week?.weekNo, { general: true });
  const overview = useExerciseOverview();
  if (!active && none && !loading) return <NoPlanYet />;
  if (!active) return <PlanStatus title="I dag" />;

  const { plan } = active;
  const sessions = week ? effectiveSessions(week, overrides ?? []) : [];
  // Dagens sessioner efter evt. flytninger, og resten af ugen.
  const todays = sessions.filter((s) => s.day === weekday(today));
  const rest = sessions.filter((s) => s.day > weekday(today));
  const mobility = getSession(plan, 'mobilitet');
  // Med runder (morgen/aften) tages mobiliteten i rundekortene, ikke som en session på hviledage.
  const rounds = !!plan.mobility?.schedule;
  const last = new Map<string, ExerciseHistoryEntry>((overview ?? []).map((o) => [o.exerciseId, o.last]));
  // Et løb fra uret i dag, der ikke er logget: dagens løb er lavet og mangler kun smerte og RPE.
  const watchRuns = data ? watchRunsFor({ uuid: '', date: today, distance_km: null, coros_activity_id: null }, data.workouts.filter((w) => w.type === 'løb' && w.finished_at && !w.skipped_at), coros.activities ?? []) : [];
  const accessory = (
    <>
      <SyncBadge quiet />
      <Avatar name={me.user.name} />
    </>
  );

  // Siden fortæller dagen i rækkefølge: smerten (den afgør, om du skal træne), dagens pas, kroppen, resten af ugen og vejen frem.
  const first = (
    <>
      <MorningPainCards />
      {data && data.monitors.some((m) => m.active) && (
        <div className="mb-3">
          <PainCard data={data} />
        </div>
      )}
      <ProposalBanner />
      <GoalProposalBanner className="mb-3" />
    </>
  );
  // Kroppen i dag: to kort ved siden af hinanden på tablet, under hinanden på telefon og i computerens sidespalte.
  const body = data && coros.uses && (
    <section aria-labelledby="kroppen" className="mb-10">
      {/* I computerens sidespalte flugter kortene med dagens pas, så der er overskriften kun til skærmlæsere. */}
      <h2 id="kroppen" className="mb-3 px-1 text-title xl:sr-only">
        Kroppen i dag
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-1">
        <ReadinessCard data={data} coros={coros} />
        <SleepCard data={data} coros={coros} />
      </div>
    </section>
  );
  // Vejen frem: det seneste pas ved siden af næste mål og datakilderne.
  const progress = data && (
    <Group title="Træning og mål">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:items-start xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-x-8">
        <LatestCard data={data} coros={coros} slug={slug} thresholdHr={thresholdHr} />
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <CountdownCard data={data} />
          <SourcesCard data={data} coros={coros} withings={withings} slug={slug} />
        </div>
      </div>
    </Group>
  );
  const date = formatLong(today).replace(/^./, (c) => c.toUpperCase());

  return (
    <Screen title="I dag" wide={!!week} subtitle={week ? `${date} · ${weekLine(plan, week)}` : date} accessory={accessory}>
      {week ? (
        <>
          <Columns
            asideLabel={coros.uses ? 'Kroppen og resten af ugen' : 'Resten af ugen'}
            main={
              <>
                {first}
                {todays.length === 0 ? (
                  <Card className="mb-3">
                    <h2 className="text-title">{sessions.length ? 'Hviledag' : 'Ingen planlagt træning'}</h2>
                    {!sessions.length && (
                      <>
                        <Muted className="mt-0.5">Planen har ingen faste pas i denne uge.{week.focus ? ` ${week.focus}` : ''}</Muted>
                        <AddActivityButton />
                      </>
                    )}
                    {mobility && plan.mobility && !rounds && (
                      <>
                        <Muted className="mt-0.5">Mobilitetsblokken kan tages alene.</Muted>
                        <RestDayMobility session={mobility} week={week} workouts={workouts} />
                      </>
                    )}
                  </Card>
                ) : (
                  todays.map((s) => (
                    <TodayCard
                      key={`${s.sessionId}-${s.plannedDay}`}
                      plan={plan}
                      week={week}
                      scheduled={s}
                      session={getSession(plan, s.sessionId)!}
                      workouts={workouts}
                      groin={groin}
                      last={last}
                      watchRun={watchRuns.length === 1 ? watchRuns[0] : undefined}
                    />
                  ))
                )}
                {/* Mobiliteten kan tages hver dag, også ved siden af løb og styrke, når den ikke allerede står som dagens session. */}
                {todays.length > 0 && mobility && plan.mobility && !rounds && !todays.some((s) => s.sessionId === mobility.id) && (
                  <Card className="mb-3">
                    <h2 className="text-title">{sessionTitle(mobility)}</h2>
                    <Muted className="mt-0.5">Kan tages ved siden af dagens træning.</Muted>
                    <RestDayMobility session={mobility} week={week} workouts={workouts} />
                  </Card>
                )}
                {/* Med runder: kun afspilleren (timer og øvelserne på hele skærmen). Hver dag, også på styrkedage. */}
                {rounds && mobility && (
                  <Card className="mb-3">
                    <h2 className="text-title">{sessionTitle(mobility)}</h2>
                    <Muted className="mt-0.5">Afspiller med timer og øvelserne på hele skærmen.</Muted>
                    <RestDayMobility session={mobility} week={week} workouts={workouts} primary />
                  </Card>
                )}
                {/* Tjeklisten for runden kun, hvis planen ingen mobilitetssession har at afspille. */}
                {rounds && !mobility && <MobilityRounds plan={plan} date={today} />}
                <MobilityCards />
              </>
            }
            aside={
              <>
                {body}
                <CoachNotes notes={notes} plan={plan} />
                <GateBox plan={plan} week={week} />
                {sessions.length > 0 && (
                  <Group title="Resten af ugen" footer={week.focus}>
                    {rest.length > 0 ? (
                      <InsetList>
                        {rest.map((s) => {
                          const session = getSession(plan, s.sessionId)!;
                          const { status } = workouts ? statusOf(workouts, { week, sessionId: s.sessionId, plannedDay: s.plannedDay }, today) : { status: undefined };
                          return (
                            <InsetRow key={`${s.sessionId}-${s.plannedDay}`} href="/uge" chevron={false}>
                              <span className="w-10 shrink-0 text-secondary text-ink-2">{WEEKDAYS_SHORT[s.day].replace(/^./, (c) => c.toUpperCase())}</span>
                              <RowText title={sessionTitle(session)} detail={sessionDetail(s, session) || undefined} />
                              <StatusIcon status={status} />
                            </InsetRow>
                          );
                        })}
                      </InsetList>
                    ) : (
                      <Muted className="px-1">Ikke flere sessioner i denne uge.</Muted>
                    )}
                    <AddActivityButton />
                  </Group>
                )}
              </>
            }
          />
          {progress}
        </>
      ) : (
        // Uden for planens uger (før første uge eller efter sidste): forslag, noter og morgenspørgsmål skal stadig
        // kunne ses, fx en ny plan, der venter på godkendelse, før den nuværende er startet.
        <>
          <Muted className="mb-4">
            Planen løber fra {formatLong(plan.startDate)} til {formatLong(plan.raceDate ?? planEndDate(plan))}.
          </Muted>
          {first}
          {rounds && today >= plan.startDate && today <= planEndDate(plan) && <MobilityRounds plan={plan} date={today} />}
          <MobilityCards />
          {body}
          <CoachNotes notes={notes} plan={plan} />
          {progress}
        </>
      )}
    </Screen>
  );
}

const STATUS_TEXT: Record<SessionStatus, string> = { 'ikke-lavet': 'Ikke lavet', 'i-gang': 'I gang', lavet: 'Lavet', 'sprunget-over': 'Sprunget over' };

/** Status som ikon med skjult tekst: ○ ikke lavet, ◐ i gang, ✓ lavet, ⊖ sprunget over. */
export function StatusIcon({ status }: { status: SessionStatus | undefined }) {
  if (!status) return null;
  const Glyph = status === 'lavet' ? Check : status === 'i-gang' ? CircleHalf : status === 'sprunget-over' ? MinusCircle : Circle;
  return (
    <span className="grid size-6 shrink-0 place-items-center" title={STATUS_TEXT[status]}>
      <Glyph size={22} weight={status === 'lavet' ? 'bold' : 'regular'} className={status === 'lavet' ? 'text-status-green' : 'text-ink-3'} aria-hidden="true" />
      <span className="sr-only">{STATUS_TEXT[status]}</span>
    </span>
  );
}

function RestDayMobility({
  session,
  week,
  workouts,
  primary = false,
}: {
  session: NonNullable<ReturnType<typeof getSession>>;
  week: Week;
  workouts: ReturnType<typeof useWeekWorkouts>;
  primary?: boolean;
}) {
  const { status, open, busy } = useSessionOpener(session, week, workouts);
  const Button = primary ? PrimaryButton : SecondaryButton;
  return (
    <Button
      onClick={() => {
        // "Start mobilitet" åbner altid afspilleren; tjeklisten kan vælges inde i den.
        preferPlayer();
        void open();
      }}
      disabled={busy || !workouts}
      className="mt-4 md:w-auto md:min-w-60"
    >
      {status === 'lavet' ? 'Mobilitet lavet · vis' : status === 'i-gang' ? 'Fortsæt mobilitet' : 'Start mobilitet'}
    </Button>
  );
}

/** En ny atlet uden plan: appen venter på, at Claude foreslår den første, og at hun godkender den. */
function NoPlanYet() {
  const { slug } = usePlan();
  const me = useMe();
  return (
    <Screen title="Velkommen" subtitle={formatLong(todayIso())} accessory={<Avatar name={me.user.name} />}>
      <MorningPainCards />
      <ProposalBanner />
      <GoalProposalBanner />
      <Card className="mb-3">
        <h2 className="mb-2 text-title">Din første plan</h2>
        <p className="mb-3 text-body text-ink-2">
          Appen venter på din første træningsplan. Bed Claude om at lave den i dit claude.ai-projekt. Planen dukker op her som et forslag, som du selv godkender. Indtil da kan du logge løb og anden træning.
        </p>
        <p className="text-footnote text-ink-2">
          Forbindelsen til Claude: <span className="num break-all text-ink">{`${location.origin}/mcp/${slug}`}</span> (se Indstillinger → Claude).
        </p>
        <p className="mt-3 text-footnote text-ink-2">Vil du følge smerte eller bevægelighed? Tilføj det under Indstillinger → Overvågning.</p>
      </Card>
      <PlanlessLog />
      <MobilityCards />
    </Screen>
  );
}
