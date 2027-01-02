import { FlowerLotus, PersonSimpleRun, PersonSimpleTaiChi, Racquet, SoccerBall, TennisBall, Watch, type Icon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import type { CorosActivity } from '../../shared/coros';
import { measurementDue } from '../../shared/mobility';
import { latestValue, type ProgressData } from '../../shared/progress';
import { getSession, weekForDate } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { routineSeconds } from '../../shared/yoga';
import { AddActivitySheet } from '../components/AddActivitySheet';
import { dayName, PainCard } from '../components/dashboard/Dashboard';
import { WeightSheet } from '../components/GoalBits';
import { useReminderDays } from '../components/MobilityCards';
import { MobilityRounds } from '../components/MobilityRounds';
import { MorningPainCards } from '../components/MorningPainCard';
import { useSessionOpener } from '../components/SessionAction';
import { SyncBadge } from '../components/SyncBadge';
import { mobilityMinutes } from '../components/today/Mobility';
import { logCorosActivity, useCoros } from '../data/coros';
import { useProgressData } from '../data/goals';
import { useMobilityTrends } from '../data/health';
import { useMobilityTests, usePlan } from '../data/plan';
import { useWeekOverrides } from '../data/schedule';
import { statusOf, useRecentActivities, useWeekWorkouts } from '../data/workouts';
import { withBack } from '../lib/back';
import { todayIso, weekday } from '../lib/dates';
import { preferPlayer } from '../lib/mobilityView';
import { sessionTitle } from '../lib/sessions';
import { agoText, dayText, lastPain, unloggedRuns } from '../logic/log';
import { formatDecimal } from '../logic/numbers';
import { formatDuration } from '../logic/pace';
import { InsetList, InsetRow } from '../ui/InsetList';
import { ErrorText, Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import type { Plan, Session, Week } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';

const YOGA = 'Yoga';
const ACTIVITY_ICON: Record<string, Icon> = { Padel: Racquet, Tennis: TennisBall, Fodbold: SoccerBall };

const press = 'transition-transform duration-100 ease-ios active:scale-[.97]';

/**
 * Alt, der kan logges, ét sted: et løb fra uret, der mangler, de fire slags træning og kroppens målinger.
 * Der vises kun det, brugeren har: intet fra uret uden COROS, ingen smerte uden en monitor.
 */
export function LogPage() {
  const { active, slug } = usePlan();
  const data = useProgressData();
  const today = todayIso();
  const week = active ? weekForDate(active.plan, today) : undefined;

  return (
    <Screen title="Log" subtitle="Hvad har du lavet?" accessory={<SyncBadge quiet />}>
      <div className="flex flex-col gap-3">
        {data && <WatchRun slug={slug} data={data} />}
        <Tiles plan={active?.plan} week={week} today={today} />
        {data && <Body data={data} />}
      </div>
    </Screen>
  );
}

// ─── Fra uret ───────────────────────────────────────────────────────────────

/** Sidens helte-kort: det nyeste løb fra uret, der ikke er logget. Ét tryk føjer det til og åbner det til smerte og RPE. */
function WatchRun({ slug, data }: { slug: string; data: ProgressData }) {
  const coros = useCoros(slug);
  const run = unloggedRuns(data.workouts, coros.activities ?? [], data.today)[0];
  return coros.uses && run ? <WatchRunCard key={run.id} slug={slug} run={run} today={data.today} /> : null;
}

function WatchRunCard({ slug, run, today }: { slug: string; run: CorosActivity; today: string }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function log() {
    setBusy(true);
    setError(undefined);
    try {
      const { workoutUuid } = await logCorosActivity(slug, run.id);
      navigate(withBack(`/session/${workoutUuid}`, '/log'));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="glass-hero rounded-hero">
      <button type="button" onClick={() => void log()} disabled={busy} className={`flex w-full items-center gap-3.5 rounded-hero p-4 text-left ${press}`}>
        <span aria-hidden="true" className="grid size-[52px] shrink-0 place-items-center rounded-full bg-run-deep text-on-brand">
          <Watch size={28} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="num block text-headline">Løb fra uret: {formatDecimal(Math.round(run.distanceM! / 10) / 100)} km</span>
          <span className="num block text-secondary text-ink-2">
            {dayName(run.date, today).replace(/^./, (c) => c.toUpperCase())} · {formatDuration(run.durationSec!)}
          </span>
        </span>
        <span className="shrink-0 text-secondary font-semibold">{busy ? 'Føjer til …' : 'Log det'}</span>
      </button>
      <ErrorText className="px-4 pb-4">{error}</ErrorText>
    </div>
  );
}

// ─── Fliserne ───────────────────────────────────────────────────────────────

function Tile({ look, icon: Glyph, title, detail, onClick, disabled }: { look: string; icon: Icon; title: string; detail: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex min-h-[104px] flex-col justify-between gap-2 rounded-card p-3.5 text-left text-on-brand last:odd:col-span-2 ${look} ${press}`}>
      <Glyph size={30} aria-hidden="true" />
      <span>
        <span className="block text-[17px] leading-[21px] font-semibold">{title}</span>
        <span className="num block text-[13px] leading-[17px]">{detail}</span>
      </span>
    </button>
  );
}

function Tiles({ plan, week, today }: { plan: Plan | undefined; week: Week | undefined; today: string }) {
  const [sheet, setSheet] = useState<{ preset: string; only: boolean } | null>(null);
  const [rounds, setRounds] = useState(false);
  const workouts = useWeekWorkouts(week);
  const overrides = useWeekOverrides(week?.weekNo);
  // Den aktivitet, man plejer at lave, står på flisen.
  const activity = useRecentActivities().find((a) => a !== 'Løb' && a !== YOGA) ?? 'Padel';

  const sessions = week && plan ? effectiveSessions(week, overrides ?? []).map((s) => ({ ...s, session: getSession(plan, s.sessionId)! })) : [];
  const open = (s: (typeof sessions)[number]) => !!week && !!workouts && ['ikke-lavet', 'i-gang'].includes(statusOf(workouts, { week, sessionId: s.sessionId, plannedDay: s.plannedDay }).status);
  // Dagens planlagte løb skal logges som planens, ikke som et ekstra.
  const run = sessions.find((s) => s.session.kind === 'løb' && s.day === weekday(today) && open(s));
  const yogas = sessions.filter((s) => s.session.kind === 'mobilitet' && s.session.yoga);
  const yoga = yogas.find((s) => s.day >= weekday(today) && open(s)) ?? yogas.find(open) ?? yogas[0];
  const yogaRoutine = yoga?.session.kind === 'mobilitet' ? yoga.session.yoga : undefined;
  const [, navigate] = useLocation();
  const pass = (s: (typeof sessions)[number]) => withBack(`/session/${s.sessionId}?uge=${week!.weekNo}&dag=${s.plannedDay}`, '/log');

  const block = plan?.mobility && getSession(plan, 'mobilitet');
  const minutes = plan && mobilityMinutes(plan);
  const mobilityText = [plan?.mobility?.schedule?.includes('morgen') ? 'Morgenrunde' : 'Mobilitetsblok', minutes && `${minutes} min`].filter(Boolean).join(', ');

  return (
    <div className="grid grid-cols-2 gap-3">
      <Tile look="tile-run" icon={PersonSimpleRun} title="Løb" detail="Distance, tid, RPE" onClick={() => setSheet({ preset: 'Løb', only: true })} />
      <Tile look="tile-activity" icon={ACTIVITY_ICON[activity] ?? SoccerBall} title={activity} detail="Og anden aktivitet" onClick={() => setSheet({ preset: activity, only: false })} />
      {plan?.mobility &&
        (block && week ? (
          <MobilityTile session={block} week={week} workouts={workouts} detail={mobilityText} />
        ) : plan.mobility.schedule && week ? (
          <Tile look="tile-mobility" icon={PersonSimpleTaiChi} title="Mobilitet" detail={mobilityText} onClick={() => setRounds(true)} />
        ) : null)}
      <Tile
        look="tile-yoga"
        icon={FlowerLotus}
        title={YOGA}
        detail={yogaRoutine ? `Planens rutine, ${Math.round(routineSeconds(yogaRoutine) / 60)} min` : 'Tid og RPE'}
        onClick={() => (yoga ? navigate(pass(yoga)) : setSheet({ preset: YOGA, only: true }))}
      />

      <AddActivitySheet open={!!sheet} onClose={() => setSheet(null)} preset={sheet?.preset} only={sheet?.only}>
        {sheet?.preset === 'Løb' && run && (
          <InsetList className="mb-4 bg-fill!">
            <InsetRow href={pass(run)}>
              <span className="min-w-0 flex-1">
                <span className="block text-footnote text-ink-2">Planens løb i dag</span>
                <span className="block text-row">{sessionTitle(run.session)}</span>
              </span>
            </InsetRow>
          </InsetList>
        )}
      </AddActivitySheet>
      {plan && (
        <Sheet open={rounds} onClose={() => setRounds(false)} title="Mobilitet">
          <MobilityRounds plan={plan} date={today} className="" />
        </Sheet>
      )}
    </div>
  );
}

/** Dagens mobilitet i afspilleren med ét tryk. */
function MobilityTile({ session, week, workouts, detail }: { session: Session; week: Week; workouts: Workout[] | undefined; detail: string }) {
  const { status, open, busy } = useSessionOpener(session, week, workouts, undefined, '/log');
  return (
    <Tile
      look="tile-mobility"
      icon={PersonSimpleTaiChi}
      title="Mobilitet"
      detail={status === 'lavet' ? 'Lavet i dag' : status === 'i-gang' ? 'I gang, fortsæt' : detail}
      disabled={busy || !workouts}
      onClick={() => {
        preferPlayer();
        void open();
      }}
    />
  );
}

// ─── Kroppen ────────────────────────────────────────────────────────────────

function BodyRow({ title, value, href, onClick }: { title: string; value: ReactNode; href?: string; onClick?: () => void }) {
  return (
    <InsetRow href={href} onClick={onClick} className="min-h-[60px]!">
      {/* Er der ikke plads til begge (smal skærm, stor tekst), går målingen ned under navnet. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-row">{title}</span>
        <span className="num text-secondary text-ink-2">{value}</span>
      </span>
    </InsetRow>
  );
}

function Body({ data }: { data: ProgressData }) {
  const [sheet, setSheet] = useState<'smerte' | 'vægt' | null>(null);
  const tests = useMobilityTrends(useMobilityTests()) ?? [];
  const reminderDays = useReminderDays();
  const { today } = data;
  const weight = latestValue(data, 'kropsvaegt_kg', today);

  return (
    <section aria-labelledby="kroppen" className="mt-2.5">
      <h2 id="kroppen" className="mb-3 px-1 text-title">
        Kroppen
      </h2>
      <InsetList>
        {data.monitors
          .filter((m) => m.active)
          .map((m) => {
            const last = lastPain(data.painScores, m.id);
            return <BodyRow key={m.id} title={m.label} value={last ? `Smerte ${last.score}/10 ${dayText(last.date, today)}` : 'Ingen smertescore endnu'} onClick={() => setSheet('smerte')} />;
          })}
        {tests.map(({ test, points }) => {
          const { due, last } = measurementDue(points, today, reminderDays);
          return <BodyRow key={test.id} title={test.name} value={last ? `${due ? 'Tid til måling, sidst' : 'Målt'} ${agoText(last.date, today)}` : 'Ikke målt endnu'} href={`/mobilitet?tilbage=/log#test-${test.id}`} />;
        })}
        <BodyRow title="Vægt" value={weight ? `${formatDecimal(weight.value)} kg ${agoText(weight.date, today)}` : 'Ikke vejet endnu'} onClick={() => setSheet('vægt')} />
      </InsetList>
      <Sheet open={sheet === 'smerte'} onClose={() => setSheet(null)} title="Smerte">
        <div className="flex flex-col gap-3">
          <MorningPainCards />
          <PainCard data={data} />
          <p className="px-1 text-secondary text-ink-2">
            Scoren under træning gives, når du afslutter et pas. Morgenscoren spørger appen om dagen efter.{' '}
            <Link href="/historik" className="font-medium text-ink underline underline-offset-2">
              Se historikken
            </Link>
          </p>
        </div>
      </Sheet>
      <WeightSheet open={sheet === 'vægt'} onClose={() => setSheet(null)} />
    </section>
  );
}
