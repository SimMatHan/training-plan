import { Check, Circle, CircleHalf, MinusCircle } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { watchRunsFor } from '../../shared/coros';
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { Week } from '../../shared/plan.schema';
import { getSession, planEndDate, weekForDate } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { AddActivityButton } from '../components/AddActivitySheet';
import { CoachNotes } from '../components/CoachNotes';
import { CountdownCard, LatestCard, ReadinessCard, SleepCard, SourcesCard } from '../components/dashboard/Dashboard';
import { GateBox } from '../components/GateBox';
import { GoalProposalBanner } from '../components/GoalBits';
import { MobilityCards } from '../components/MobilityCards';
import { MobilityRounds } from '../components/MobilityRounds';
import { MorningPainCards } from '../components/MorningPainCard';
import { PlanlessLog } from '../components/PlanlessLog';
import { ProposalBanner, ProposalLine } from '../components/ProposalBanner';
import { SyncBadge } from '../components/SyncBadge';
import { BodyTiles } from '../components/today/BodyTiles';
import { MobilityRow, RestCard } from '../components/today/Mobility';
import { monitorStatuses, PainAlert, PainLine, RecentMornings } from '../components/today/PainStatus';
import { WeekStrip } from '../components/today/WeekStrip';
import { TodayCard } from '../components/TodayCard';
import { useCoros, useThresholdHr } from '../data/coros';
import { useWithings } from '../data/withings';
import { useProgressData } from '../data/goals';
import { usePendingMorningChecks, useWorstLights } from '../data/health';
import { useExerciseOverview } from '../data/history';
import { useCoachNotes } from '../data/notes';
import { usePlan } from '../data/plan';
import { useWeekOverrides } from '../data/schedule';
import { statusOf, useWeekWorkouts, type SessionStatus } from '../data/workouts';
import { useMe } from '../lib/auth';
import { withBack } from '../lib/back';
import { formatLong, todayIso, weekday, WEEKDAYS, WEEKDAYS_SHORT } from '../lib/dates';
import { sessionDetail, sessionHref, sessionTitle } from '../lib/sessions';
import { isAlert } from '../logic/today';
import { Avatar } from '../ui/Avatar';
import { Card, Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { Columns, Muted, Screen } from '../ui/Screen';
import { PlanStatus } from './PlanStatus';

/** "Tærskelfase: fokus for ugen" under resten af ugen. */
const weekNote = (week: Week) => [week.phase.replace(/(fase)?$/, 'fase'), week.focus].filter(Boolean).join(': ');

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
  const asked = usePendingMorningChecks().map((p) => p.monitorId);
  if (!active && none && !loading) return <NoPlanYet />;
  if (!active) return <PlanStatus title="I dag" />;

  const { plan } = active;
  const sessions = week ? effectiveSessions(week, overrides ?? []) : [];
  // Dagens sessioner efter evt. flytninger, og resten af ugen.
  const todays = sessions.filter((s) => s.day === weekday(today));
  const rest = sessions.filter((s) => s.day > weekday(today));
  const mobility = plan.mobility && getSession(plan, 'mobilitet');
  // Tjeklisten for runden kun, hvis planen ingen mobilitetssession har at afspille.
  const rounds = !!plan.mobility?.schedule && !mobility;
  const last = new Map<string, ExerciseHistoryEntry>((overview ?? []).map((o) => [o.exerciseId, o.last]));
  // Et løb fra uret i dag, der ikke er logget: dagens løb er lavet og mangler kun smerte og RPE.
  const watchRuns = data ? watchRunsFor({ uuid: '', date: today, distance_km: null, coros_activity_id: null }, data.workouts.filter((w) => w.type === 'løb' && w.finished_at && !w.skipped_at), coros.activities ?? []) : [];
  const accessory = (
    <>
      <SyncBadge quiet />
      <Avatar name={me.user.name} />
    </>
  );

  // Smerten afgør siden: ved gult eller rødt lys fører smertekortet, og dagens pas bliver lavt og neutralt.
  const pain = data ? monitorStatuses(data) : [];
  const alerts = pain.filter((p) => isAlert(p.now?.light));
  const alert = alerts.length > 0;
  // En monitor, der spørges til øverst, får ikke også en linje om, at scoren mangler.
  const lines = pain.filter((p) => !alerts.includes(p) && !(p.now?.light === 'afventer' && asked.includes(p.monitor.id)));
  const painPart = data && (
    <>
      {alerts.map((p) => (
        <PainAlert key={p.monitor.id} status={p} data={data} />
      ))}
      {alerts.map((p) => (
        <RecentMornings key={p.monitor.id} monitor={p.monitor} data={data} named={pain.length > 1} />
      ))}
      {lines.map((p) => (
        <PainLine key={p.monitor.id} status={p} data={data} />
      ))}
    </>
  );
  // Kroppen i dag: to fliser på telefonen; på brede skærme står de fulde kort i sidespalten.
  const tiles = data && coros.uses && (
    <div className="xl:hidden">
      <BodyTiles data={data} coros={coros} />
    </div>
  );
  const body = data && coros.uses && (
    <section aria-label="Kroppen i dag" className="hidden gap-3 xl:grid">
      <ReadinessCard data={data} coros={coros} />
      <SleepCard data={data} coros={coros} />
    </section>
  );
  // Vejen frem: det seneste pas og næste mål.
  const progress = data && (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:items-start">
      <LatestCard data={data} coros={coros} slug={slug} thresholdHr={thresholdHr} />
      <CountdownCard data={data} />
    </div>
  );
  const sources = data && <SourcesCard data={data} coros={coros} withings={withings} slug={slug} />;
  const date = formatLong(today).replace(/^./, (c) => c.toUpperCase());
  // Passets side, hvor man kan se, hvad det går ud på, uden at starte det.
  const passHref = (s: (typeof sessions)[number]) => withBack(sessionHref(s.sessionId, week!.weekNo, s.plannedDay), '/');
  const next = rest[0] && { text: `Næste: ${sessionTitle(getSession(plan, rest[0].sessionId)!)} ${WEEKDAYS[rest[0].day]}`, href: passHref(rest[0]) };

  return (
    <Screen title="I dag" wide={!!week} subtitle={week ? `${date} · uge ${week.weekNo} af ${plan.weeks.length}` : date} accessory={accessory}>
      {week ? (
        <Columns
          asideLabel={coros.uses ? 'Kroppen og resten af ugen' : 'Resten af ugen'}
          main={
            <Stack>
              <MorningPainCards />
              {!alert && <WeekStrip />}
              {painPart}
              {todays.length === 0 ? (
                <>
                  <RestCard title={sessions.length ? 'Hviledag' : 'Ingen planlagt træning'} next={next} plan={plan} />
                  {!sessions.length && (
                    <Card>
                      <Muted>Planen har ingen faste pas i denne uge.{week.focus ? ` ${week.focus}` : ''}</Muted>
                      <AddActivityButton />
                    </Card>
                  )}
                </>
              ) : (
                todays.map((s, i) => (
                  <TodayCard
                    key={`${s.sessionId}-${s.plannedDay}`}
                    look={i > 0 ? 'extra' : alert ? 'calm' : 'hero'}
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
              {!alert && tiles}
              {/* Mobiliteten kan tages hver dag, også ved siden af løb og styrke, når den ikke allerede står som dagens session. */}
              {todays.length > 0 && mobility && !todays.some((s) => s.sessionId === mobility.id) && <MobilityRow plan={plan} instead={alert} />}
              {rounds && <MobilityRounds plan={plan} date={today} className="" />}
              {alert && tiles}
              {alert && <WeekStrip />}
              <ProposalLine />
              {progress}
              <MobilityCards className="" />
            </Stack>
          }
          aside={
            <Stack className="mt-3 xl:mt-0">
              {body}
              <CoachNotes notes={notes} plan={plan} className="" />
              <GateBox plan={plan} week={week} className="" />
              {sessions.length > 0 && (
                <Group title="Resten af ugen" footer={weekNote(week)} className="mt-5 mb-3!">
                  {rest.length > 0 ? (
                    <InsetList>
                      {rest.map((s) => {
                        const session = getSession(plan, s.sessionId)!;
                        const { status } = workouts ? statusOf(workouts, { week, sessionId: s.sessionId, plannedDay: s.plannedDay }, today) : { status: undefined };
                        return (
                          <InsetRow key={`${s.sessionId}-${s.plannedDay}`} href={passHref(s)}>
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
              {sources}
            </Stack>
          }
        />
      ) : (
        // Uden for planens uger (før første uge eller efter sidste): forslag, noter og morgenspørgsmål skal stadig
        // kunne ses, fx en ny plan, der venter på godkendelse, før den nuværende er startet.
        <Stack>
          <MorningPainCards />
          {!alert && <WeekStrip />}
          {painPart}
          <ProposalLine />
          <Card>
            <Muted>
              Planen løber fra {formatLong(plan.startDate)} til {formatLong(plan.raceDate ?? planEndDate(plan))}.
            </Muted>
          </Card>
          {/* Mobiliteten hører til dagen og kan tages, før planen begynder. */}
          {mobility && <MobilityRow plan={plan} />}
          {rounds && today >= plan.startDate && today <= planEndDate(plan) && <MobilityRounds plan={plan} date={today} className="" />}
          {tiles}
          {body}
          <CoachNotes notes={notes} plan={plan} className="" />
          {progress}
          <MobilityCards className="" />
          {sources}
        </Stack>
      )}
    </Screen>
  );
}

/** Kort under hinanden med 12 px imellem. */
const Stack = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`flex flex-col gap-3 ${className}`}>{children}</div>;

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

/** En ny atlet uden plan: appen venter på, at Claude foreslår den første, og at hun godkender den. */
function NoPlanYet() {
  const { slug } = usePlan();
  const me = useMe();
  return (
    <Screen title="Velkommen" subtitle={formatLong(todayIso())} accessory={<Avatar name={me.user.name} />}>
      <MorningPainCards />
      <ProposalBanner />
      <GoalProposalBanner />
      <PlanlessLog title="Din første plan">
        <p>Bed Claude om at lave den i dit claude.ai-projekt. Planen dukker op her som et forslag, som du selv godkender. Indtil da kan du logge løb og anden træning.</p>
        <p className="text-footnote">
          Forbindelsen til Claude: <span className="num break-all text-ink">{`${location.origin}/mcp/${slug}`}</span> (se Indstillinger → Claude).
        </p>
        <p className="text-footnote">Vil du følge smerte eller bevægelighed? Tilføj det under Indstillinger → Overvågning.</p>
      </PlanlessLog>
      <MobilityCards />
    </Screen>
  );
}
