import { CaretDown, CaretRight, Check } from '@phosphor-icons/react';
import { useId, useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import type { CorosActivity } from '../../shared/coros';
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { PainAssessment } from '../../shared/pain';
import type { Plan, Session, Week } from '../../shared/plan.schema';
import type { EffectiveSession } from '../../shared/schedule';
import { warmupRound } from '../../shared/mobility';
import { useRoundChecks, useWorkoutLogs } from '../data/workouts';
import { todayIso } from '../lib/dates';
import { withBack } from '../lib/back';
import { useExercisesFolded } from '../lib/folded';
import { useDesktop } from '../lib/media';
import type { Workout } from '../../shared/records.schema';
import { formatDose, formatIntensity, formatRange, resolveStrengthSession } from '../../shared/resolve';
import { plannedKm, sessionDetail, sessionHref, sessionTitle } from '../lib/sessions';
import { CATEGORY_LABEL, exerciseCategory, type Category } from '../logic/category';
import { illustrationFor } from '../logic/illustrations';
import { formatDecimal } from '../logic/numbers';
import { isComplete, mobilityProgress, slotSetProgress } from '../logic/progress';
import { PrimaryButton, SecondaryButton } from '../ui/Button';
import { ExerciseRow, TILE_INSET } from '../ui/ExerciseRow';
import { Figure } from '../ui/Figure';
import { HeroNumber } from '../ui/HeroNumber';
import { InsetList } from '../ui/InsetList';
import { StatusLight } from '../ui/StatusLight';
import { parseLayout } from '../logic/layout';
import { watchLine } from './RunLog';
import { useSessionOpener } from './SessionAction';
import { aboutMinutes, SessionOverview } from './SessionOverview';
import { AREA_SHORT, routineSeconds } from '../../shared/yoga';

/** Udstyret på helte-kortets figur er pink. */
const GEAR = { '--gear': 'var(--brand-pink)' } as CSSProperties;

/** Sidste resultat som heltal + enhed og en linje under ("8 reps"). */
export function lastResult(entry: ExerciseHistoryEntry | undefined, kind: string | undefined) {
  if (!entry) return undefined;
  const top = entry.sets.reduce<ExerciseHistoryEntry['sets'][number] | undefined>((a, s) => (!a || (s.weight_kg ?? 0) > (a.weight_kg ?? 0) ? s : a), undefined);
  if (kind === 'time' && entry.maxSeconds != null) return { value: String(entry.maxSeconds), unit: 'sek', sub: `${entry.sets.length} sæt` };
  if (kind === 'weight_reps' && entry.topWeight != null) return { value: formatDecimal(entry.topWeight), unit: 'kg', sub: top?.reps != null ? `${top.reps} reps` : undefined };
  const reps = Math.max(...entry.sets.map((s) => s.reps ?? 0));
  return { value: String(reps), unit: 'reps', sub: `${entry.sets.length} sæt` };
}

/** Øvelsens navn uden det, der står i parentes: "Rumænsk dødløft (RDL)" → "Rumænsk dødløft". */
const shortName = (label: string) => label.replace(/\s*\(.*?\)/g, '').trim();

/** Ét led pr. øvelse, mobiliteten først og lidt bredere. Er passet i gang, er det, der mangler, svagt. */
function SegmentBar({ parts }: { parts: { key: string; category: Category; done: boolean; wide?: boolean }[] }) {
  return (
    <span aria-hidden="true" className="grid gap-1" style={{ gridTemplateColumns: parts.map((p) => (p.wide ? '1.6fr' : 'minmax(0, 1fr)')).join(' ') }}>
      {parts.map((p) => (
        <span key={p.key} className={`h-1.5 rounded-full ${p.done ? '' : 'opacity-30'}`} style={{ background: `var(--cat-${p.category})` }} />
      ))}
    </span>
  );
}

/**
 * Dagens session. `hero`: sidens ene glaskort med heltetallet (sidste gangs tal på første øvelse, eller løbets mål), figuren
 * og én stor knap. `calm` (gult eller rødt lys): det samme kort, lavt og med neutral knap, så smertekortet fører.
 * `extra`: dagens næste pas, en almindelig flade. Titlen åbner passets side, uden at noget startes, og hele træningen
 * åbnes fra linjen med øvelserne.
 */
export function TodayCard({
  plan,
  week,
  scheduled,
  session,
  workouts,
  groin,
  last,
  watchRun,
  look,
}: {
  plan: Plan;
  week: Week;
  scheduled: EffectiveSession;
  session: Session;
  workouts: Workout[] | undefined;
  groin: Map<string, PainAssessment>;
  /** Seneste gang pr. øvelse. */
  last: Map<string, ExerciseHistoryEntry>;
  /** Dagens løb fra uret, når det ikke er logget. */
  watchRun?: CorosActivity;
  look: 'hero' | 'calm' | 'extra';
}) {
  const { status, workout, open, busy } = useSessionOpener(session, week, workouts, scheduled.plannedDay);
  const [overview, setOverview] = useState(false);
  // Computer: der er plads til øvelserne under kortet. Telefon: de ligger i "Hele træningen".
  const desktop = useDesktop();
  const [folded, toggleFolded] = useExercisesFolded();
  const listId = useId();
  const logs = useWorkoutLogs(workout?.uuid);
  // Med en morgenrunde i planen er sessionens mobilitet dagens morgenrunde.
  const warmup = session.kind === 'styrke' && warmupRound(plan);
  const rounds = useRoundChecks(warmup && workout ? workout.date : warmup ? todayIso() : undefined);
  const strength = session.kind === 'styrke' ? resolveStrengthSession(plan, session.id, week.weekNo) : undefined;
  const exercises = strength?.slots.flatMap((s) => s.exercises) ?? [];
  const light = workout && groin.get(workout.uuid)?.light;
  const layout = workout && !workout.skipped_at ? parseLayout(workout.layout) : undefined;
  const mobilityChecks = warmup ? rounds?.filter((c) => c.round === 'morgen') : logs?.mobility;

  const yoga = session.kind === 'mobilitet' ? session.yoga : undefined;
  const cardio = session.kind === 'løb' || session.kind === 'cardio' ? session : undefined;
  const km = plannedKm(scheduled, session);
  const minutes = !yoga && aboutMinutes(session.durationMin);
  const detail = [
    minutes,
    strength && `${exercises.length} øvelser`,
    yoga && `${yoga.poses.length} stillinger`,
    yoga && yoga.areas.length > 0 && `fokus på ${yoga.areas.map((a) => AREA_SHORT[a]).join(', ')}`,
    sessionDetail(scheduled, session, { km: look !== 'hero', mainSet: false }),
    cardio?.totalApprox && !km && `i alt ${cardio.totalApprox}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const fromWatch = session.kind === 'løb' && (status === 'ikke-lavet' || status === 'i-gang') ? watchRun : undefined;

  const first = exercises[0];
  const firstLast = first && lastResult(last.get(first.exercise.id), first.exercise.kind);
  const hero = strength
    ? firstLast
      ? { label: `${shortName(first.label)}, sidst`, value: firstLast.value, unit: firstLast.unit }
      : first && { label: `${shortName(first.label)}, første gang`, value: formatRange(first.planned.dose.reps ?? first.planned.dose.seconds), unit: first.planned.dose.seconds ? 'sek' : 'reps' }
    : yoga
      ? { label: 'Yoga og mobilitet, kan vises på TV', value: String(Math.round(routineSeconds(yoga) / 60)), unit: 'min' }
      : km
        ? { label: 'Distance', value: formatRange(km), unit: 'km' }
        : scheduled.targetMin
          ? { label: 'Varighed', value: formatRange(scheduled.targetMin), unit: 'min' }
          : undefined;

  const started = status === 'i-gang';
  const showMobility = session.kind === 'styrke' && session.mobility === 'before' && !!plan.mobility;
  const segments = [
    ...(showMobility ? [{ key: 'mobilitet', category: 'mobility' as const, wide: true, done: !started || isComplete(mobilityProgress(plan, mobilityChecks ?? [])) }] : []),
    ...(strength?.slots ?? []).flatMap((slot) => {
      const done = !started || isComplete(slotSetProgress(plan, slot, logs?.sets ?? [], layout?.removed));
      return slot.exercises.map((e) => ({ key: `${slot.slotId}-${e.exercise.id}`, category: exerciseCategory(plan, e.exercise.id), done }));
    }),
  ];
  // "Mobilitet, ben og hofte, core": kun det første med stort.
  const areas = [...new Set(segments.map((p) => CATEGORY_LABEL[p.category]))].map((l, i) => (i ? l.toLowerCase() : l)).join(', ');
  const illustration = first && illustrationFor(first.exercise.id, first.exercise.name);
  const titleId = `pas-${session.id}-${scheduled.plannedDay}`;

  const Main = look === 'hero' ? PrimaryButton : SecondaryButton;
  const action = !workouts ? (
    // Status kendes først, når ugens træninger er læst. Knappen holder pladsen, så intet hopper.
    <Main disabled>Start session</Main>
  ) : status === 'sprunget-over' ? (
    <p className="text-secondary text-ink-2">Sprunget over{workout?.skip_reason && ` · ${workout.skip_reason}`}</p>
  ) : status === 'lavet' ? (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-3 text-body">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Check size={18} weight="bold" className="text-status-green" aria-hidden="true" /> Lavet
        </span>
        {light && <StatusLight light={light} />}
      </p>
      <SecondaryButton onClick={() => void open()} disabled={busy}>
        Vis session
      </SecondaryButton>
    </div>
  ) : (
    <Main onClick={() => void open()} disabled={busy}>
      {fromWatch ? 'Giv smerte og RPE' : started ? (yoga ? 'Fortsæt rutinen' : 'Fortsæt session') : yoga ? 'Start yoga' : 'Start session'}
    </Main>
  );

  const watch = fromWatch && (
    <div className="rounded-field bg-fill p-3">
      <p className="text-footnote text-ink-2">Hentet fra uret</p>
      <p className="num text-secondary font-semibold">{watchLine(fromWatch)}</p>
    </div>
  );
  const opener = 'relative transition-transform duration-100 ease-ios has-[a:active]:scale-[.97]';
  const allButton = 'relative block w-full text-left before:absolute before:-inset-x-2 before:-inset-y-1.5';
  const href = workout && !workout.skipped_at ? `/session/${workout.uuid}` : withBack(sessionHref(session.id, week.weekNo, scheduled.plannedDay), '/');
  // Linket dækker hele den øverste del af kortet (til nærmeste `relative`), ikke kun teksten.
  const title = (
    <>
      <h2 id={titleId} className={look === 'extra' ? 'text-title' : 'text-card-title'}>
        <Link href={href} className="inline-flex items-center gap-1.5 after:absolute after:-inset-2 after:rounded-card">
          <span data-title>{sessionTitle(session)}</span>
          <CaretRight size={18} weight="bold" className="shrink-0 text-ink-3" aria-hidden="true" />
        </Link>
      </h2>
      {detail && <p className="num mt-0.5 text-secondary text-ink-2">{detail}</p>}
    </>
  );

  return (
    <>
      <section aria-labelledby={titleId} className={look === 'extra' ? 'rounded-card bg-surface p-4' : `glass-hero rounded-hero p-4 ${look === 'calm' ? 'glass-neutral' : ''}`}>
        {look === 'hero' ? (
          <div className="flex flex-col gap-3">
            <div className={`${opener} flex justify-between`}>
              <div className="min-w-0 flex-1 pt-0.5">
                {title}
                {hero && <HeroNumber className="mt-5" label={hero.label} value={hero.value} unit={hero.unit} />}
              </div>
              {illustration && (
                <span className="-mr-3.5 -ml-2.5 w-[min(196px,60%)] shrink-0 self-center md:mr-4" style={GEAR}>
                  <Figure illustration={illustration} label="" className="block h-auto w-full" />
                </span>
              )}
            </div>
            {cardio && (
              <div>
                <p className="text-footnote text-ink-2">Hovedsæt</p>
                <p className={`num ${hero ? 'text-body' : 'text-title'}`}>{cardio.mainSet}</p>
                {cardio.targetPace && <p className="num text-secondary text-ink-2">{cardio.targetPace}</p>}
              </div>
            )}
            {watch}
            {strength && segments.length > 0 && (
              <button type="button" onClick={() => setOverview(true)} aria-label="Se hele træningen" className={allButton}>
                <SegmentBar parts={segments} />
                <span className="mt-2 flex items-center justify-between gap-2 text-footnote text-ink-2">
                  {areas}
                  <CaretRight size={12} weight="bold" className="shrink-0" aria-hidden="true" />
                </span>
              </button>
            )}
            {action}
          </div>
        ) : (
          <div className="flex flex-col gap-3.5">
            <div className={`${opener} flex items-center justify-between gap-3`}>
              <div className="min-w-0 flex-1">
                {title}
                {cardio && <p className="num mt-1 text-secondary">{cardio.mainSet}</p>}
              </div>
              {illustration && look === 'calm' && <Figure illustration={illustration} label="" className="h-24 w-[120px] shrink-0" />}
            </div>
            {watch}
            {action}
          </div>
        )}
      </section>

      {desktop && look !== 'extra' && exercises.length > 0 && (
        <section aria-label={`Øvelser i ${sessionTitle(session)}`} className="overflow-hidden rounded-card bg-surface">
          <button
            type="button"
            onClick={toggleFolded}
            aria-expanded={!folded}
            aria-controls={listId}
            className="flex min-h-14 w-full items-center gap-2 px-4 text-left transition-colors duration-150 hover:bg-hover active:bg-surface-2"
          >
            <span className="text-headline">Øvelser</span>
            <span className="num text-secondary text-ink-2">{exercises.length}</span>
            <CaretDown size={18} weight="bold" className={`ml-auto text-ink-3 transition-transform duration-200 ease-ios ${folded ? '' : 'rotate-180'}`} aria-hidden="true" />
          </button>
          <div id={listId} hidden={folded}>
            <InsetList inset={TILE_INSET} className="rounded-none border-t-[0.5px] border-separator">
              {exercises.map((e) => {
                const r = lastResult(last.get(e.exercise.id), e.exercise.kind);
                return (
                  <ExerciseRow
                    key={e.exercise.id}
                    category={exerciseCategory(plan, e.exercise.id)}
                    name={e.label}
                    detail={[formatDose(e.exercise, e.planned.dose), formatIntensity(e.planned.dose)].filter(Boolean).join(', ')}
                    value={r ? `${r.value} ${r.unit}` : '–'}
                    sub={r?.sub}
                    href={`/historik/oevelse/${e.exercise.id}`}
                  />
                );
              })}
            </InsetList>
          </div>
        </section>
      )}

      {strength && look === 'hero' && (
        <SessionOverview
          open={overview}
          onClose={() => setOverview(false)}
          plan={plan}
          session={session}
          weekNo={week.weekNo}
          workoutUuid={workout && !workout.skipped_at ? workout.uuid : undefined}
          sets={logs?.sets}
          mobilityChecks={mobilityChecks}
          layout={layout}
        />
      )}
    </>
  );
}
