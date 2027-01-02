import { PencilSimple, Plus, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import type { Exercise, MobilityRound, Plan, Session } from '../../shared/plan.schema';
import { newExerciseId } from '../../shared/planEdit';
import type { MobilityCheck, Workout } from '../../shared/records.schema';
import { warmupRound } from '../../shared/mobility';
import { itemsDone, routineFromMobility } from '../../shared/mobilityRoutine';
import { formatRange, getExercise, getSession, resolveStrengthSession } from '../../shared/resolve';
import { scheduledOf } from '../../shared/schedule';
import { CoachNotes } from '../components/CoachNotes';
import { ExerciseBlock, splitLabel } from '../components/ExerciseBlock';
import { IllustrationSheet } from '../components/ExerciseIllustration';
import { ExercisePicker } from '../components/ExercisePicker';
import { MobilityBlockCard } from '../components/MobilityChecklist';
import { mmss, RestTimer } from '../components/RestTimer';
import { STEP_MOBILITY } from '../components/SessionOverview';
import { RunLog } from '../components/RunLog';
import { ProgressLine, Stage, StageBar, stepStatus, usePassed, type LineStep, type StageItem } from '../components/session/Stage';
import { FinishSection, SummaryHeader } from '../components/session/Summary';
import { SyncBadge } from '../components/SyncBadge';
import { useDuringScores } from '../data/health';
import { useCoachNotes } from '../data/notes';
import { db } from '../data/db';
import { savePlanEdit, usePlan, useShownPlan } from '../data/plan';
import { deleteRecord } from '../data/records';
import { skipTimer, startTimer, useTimer } from '../data/timer';
import { useDayTone } from '../data/today';
import { patchWorkout, setMobilityCheck, setRoundCheck, upsertSet, useRoundChecks, useWorkout, useWorkoutLogs } from '../data/workouts';
import { OfflineError } from '../lib/api';
import { EXTRA_STEP, extraSlots, plannedExerciseIds } from '../logic/extras';
import { moveSlot, orderSlots, parseLayout, serializeLayout, withRemoved, type Layout } from '../logic/layout';
import { formatLong } from '../lib/dates';
import { sessionTitle } from '../lib/sessions';
import { MOBILITY_VIEW_OPTIONS, useMobilityView } from '../lib/mobilityView';
import { useWakeLock } from '../lib/wakeLock';
import { useFixedBottom } from '../lib/viewport';
import { currentExercise, exerciseSteps, isComplete, mobilityProgress, totalProgress, type Progress } from '../logic/progress';
import { plannedRpe } from '../logic/summary';
import { Ambient } from '../ui/Ambient';
import { ButtonLink, PrimaryButton, SecondaryButton, TextButton } from '../ui/Button';
import { HeroNumber } from '../ui/HeroNumber';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';
import { backFrom } from '../lib/back';
import { YogaPage } from './YogaPage';

const MOBILITY = STEP_MOBILITY;
/** Id'et på en plads på siden, så der kan scrolles til den. */
const slotDomId = (slotId: string) => `plads-${slotId}`;

/** Topbaren med den lave scene under er så høj; det, der rulles til, lægger sig under den. */
const BAR = 112;
const SCROLL_MARGIN = 'scroll-mt-32';

/** Runden, en afspillet mobilitetsblok tæller som: aften efter kl. 14, hvis planen har en aftenrunde, ellers den første. */
function roundNow(schedule: MobilityRound[] | undefined): MobilityRound | undefined {
  if (!schedule?.length) return undefined;
  return schedule.includes('aften') && new Date().getHours() >= 14 ? 'aften' : schedule[0];
}

/**
 * Logningen: hele træningen på én side. Øverst scenen med figuren for den øvelse, man er nået til, og fremdriftslinjen;
 * så mobiliteten (hvis planen siger før) og alle øvelserne med deres sættabeller. "Afslut" fører til smerte, RPE og note.
 * Løb og aktiviteter har kun afslutningen.
 */
export function SessionPage() {
  const [, params] = useRoute('/session/:uuid');
  const uuid = params?.uuid;
  const [location, navigate] = useLocation();
  // Luk går tilbage til Plan eller Log, når passet blev åbnet derfra.
  const back = backFrom(new URLSearchParams(useSearch()), { href: '/', label: 'I dag' }).href;
  const { active, slug, refresh } = usePlan();
  const workout = useWorkout(uuid);
  const logs = useWorkoutLogs(uuid);
  const timer = useTimer();
  const weekNotes = useCoachNotes(workout?.week_no ?? undefined);
  const painScores = useDuringScores(uuid);
  const [finishing, setFinishing] = useState(false);
  const [timerCompact, setTimerCompact] = useState(true);
  const [timerPicker, setTimerPicker] = useState(false);
  const [adding, setAdding] = useState(false);
  const [scrollTo, setScrollTo] = useState<string>();
  // En flyttet øvelse: følg med, når den nye rækkefølge er gemt og vist.
  const [follow, setFollow] = useState<{ slotId: string; layout: string | null }>();
  const scrolled = useRef(false);
  const [figure, setFigure] = useState(false);
  const [sheen, setSheen] = useState(0);
  const { ref: lineRef, passed } = usePassed(BAR - 40);
  const { keyboard } = useFixedBottom();
  const tone = useDayTone();
  // Er mobiliteten lavet, når siden åbnes, ligger den nederst, så første øvelse står under scenen.
  const [mobilityLast, setMobilityLast] = useState<boolean>();
  const [mobilityView, setMobilityView] = useMobilityView();
  useWakeLock(true);

  // Uden en plan (en ny atlet) kan løb og cardio stadig logges.
  const plan = useShownPlan();
  const session = plan && workout?.planned_session_id ? getSession(plan, workout.planned_session_id) : undefined;
  const strength = plan && session?.kind === 'styrke' && workout?.week_no ? resolveStrengthSession(plan, session.id, workout.week_no) : undefined;
  const showMobility = !!plan?.mobility && (session?.kind === 'mobilitet' || (session?.kind === 'styrke' && session.mobility === 'before'));
  // Har planen en morgenrunde, er tjeklisten i en styrkesession dagens morgenrunde (samme afkrydsninger som på I dag).
  const warmup = !!plan && session?.kind === 'styrke' && warmupRound(plan);
  const roundChecks = useRoundChecks(warmup ? workout?.date : undefined);
  const stepped = !!strength || session?.kind === 'mobilitet';
  // Mobilitetsblokken som tidsstyret rutine, når den vises i afspilleren i stedet for som tjekliste.
  const mobilityBlock = plan?.mobility;
  const mobilityRoutine = useMemo(() => (mobilityBlock ? routineFromMobility({ mobility: mobilityBlock }) : undefined), [mobilityBlock]);
  const canPlayMobility = session?.kind === 'mobilitet' && !session.yoga && !!mobilityRoutine;
  // Øvelser ud over planen: logget i træningen, men ikke på sessionens pladser i ugen.
  const planned = strength ? plannedExerciseIds(strength.slots) : new Set<string>();
  const extras = plan && strength && logs ? extraSlots(plan, planned, logs.sets) : [];
  // Dagens rækkefølge og fjernede planlagte sæt (workouts.layout).
  const layout = parseLayout(workout?.layout);
  const slots = orderSlots([...(strength?.slots ?? []), ...extras], layout.order);
  const steps = plan && logs ? exerciseSteps(plan, slots, logs.sets, layout.removed) : [];
  const now = logs ? currentExercise(steps, logs.sets) : null;
  const mobilityChecks = warmup ? roundChecks?.filter((c) => c.round === 'morgen') : logs?.mobility;
  const mobility = plan && showMobility && mobilityChecks ? mobilityProgress(plan, mobilityChecks) : undefined;
  const mobilityDone = !!mobility && isComplete(mobility);
  const ready = !!logs && !!plan && !!workout && (!showMobility || !!mobility);

  // Er der allerede logget noget, så til den første ufærdige øvelse, når data er indlæst.
  useEffect(() => {
    if (scrolled.current || !ready) return;
    scrolled.current = true;
    setMobilityLast(mobilityDone && session?.kind === 'styrke');
    if (workout.finished_at || !logs.sets.some((s) => s.done) || !now || now.slotId === slots[0]?.slotId) return;
    requestAnimationFrame(() => document.getElementById(slotDomId(now.slotId))?.scrollIntoView({ block: 'start' }));
  }, [ready]);

  // Tastaturet åbner: scenen bliver lav, så hele øvelsens tabel kan ses over det.
  useEffect(() => {
    if (!keyboard) return;
    const block = document.activeElement?.closest('article');
    if (!block) return;
    const over = block.getBoundingClientRect().top - BAR - 12;
    if (over > 0) window.scrollBy({ top: over });
  }, [keyboard]);

  // En netop tilføjet øvelse: scroll til den, når den er kommet på siden.
  useEffect(() => {
    if (!scrollTo) return;
    const el = document.getElementById(slotDomId(scrollTo));
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setScrollTo(undefined);
  }, [scrollTo, logs]);

  useEffect(() => {
    if (!follow || (workout?.layout ?? null) !== follow.layout) return;
    document.getElementById(slotDomId(follow.slotId))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setFollow(undefined);
  }, [follow, workout?.layout]);

  if (workout === undefined || logs === undefined || !plan) return <main className="pt-safe p-4 text-ink-2">Henter …</main>;
  if (workout === null || workout.deleted_at)
    return (
      <main className="pt-safe p-4">
        <p className="mb-4">Træningen findes ikke.</p>
        <Link href="/" className="underline">
          Til I dag
        </Link>
      </main>
    );

  // En yogarutine har sin egen afspiller (med TV-visning).
  if (session?.kind === 'mobilitet' && session.yoga) return <YogaPage workout={workout} session={{ ...session, yoga: session.yoga }} slug={slug} />;
  // Mobilitetsblokken i afspilleren (valgt på siden). Ved Gem krydses de gennemførte punkter af.
  if (canPlayMobility && mobilityView === 'afspiller')
    return (
      <YogaPage
        workout={workout}
        session={{ ...session, yoga: mobilityRoutine! }}
        slug={slug}
        onChecklist={() => setMobilityView('tjekliste')}
        onSave={async (reached, complete) => {
          const done = itemsDone(plan, reached, complete);
          // Med runder (morgen/aften) krydses også dagens runde af, så den står som lavet på I dag.
          const round = roundNow(plan.mobility?.schedule);
          await Promise.all(done.flatMap((id) => [setMobilityCheck(workout.uuid, id, true), ...(round ? [setRoundCheck(workout.date, round, id, true)] : [])]));
        }}
      />
    );

  const timerFor = timer.state?.workoutUuid === workout.uuid;
  const listing = stepped && !finishing;
  const name = session ? sessionTitle(session) : (workout.activity ?? 'Træning');
  const setCount = totalProgress(steps);
  const jump = (domId: string) => () => document.getElementById(domId)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const exerciseOf = (id: string) => slots.flatMap((s) => s.exercises).find((e) => e.exercise.id === id || e.planned.alternative?.exerciseId === id);
  const labelOf = (id: string) => {
    const e = exerciseOf(id);
    return e && e.exercise.id !== id ? (e.planned.alternative?.label ?? getExercise(plan, id)?.name ?? id) : (e?.label ?? id);
  };
  // Mobiliteten fører, indtil den er lavet, eller det første sæt er.
  const inMobility = !!mobility && !mobilityDone && setCount.done === 0;
  const openItem = inMobility ? plan.mobility!.items.find((i) => !(mobilityChecks ?? []).some((c) => c.item_id === i.id && c.done)) : undefined;
  // Er alt lavet, bliver scenen ved den sidste øvelse.
  const shown = now ?? steps.at(-1);
  const item: StageItem | undefined = openItem
    ? { id: openItem.id, label: openItem.name, status: `${mobility!.done} af ${mobility!.total}` }
    : shown && { id: shown.exerciseId, label: splitLabel(labelOf(shown.exerciseId)).name, status: stepStatus(shown) };
  const lineSteps: LineStep[] = [
    ...(mobility ? [{ ...mobility, key: MOBILITY, label: plan.mobility!.name, mobility: true, onJump: jump(slotDomId(MOBILITY)) }] : []),
    ...steps.map((s) => ({ done: s.done, total: s.total, key: s.exerciseId, label: labelOf(s.exerciseId), onJump: jump(slotDomId(s.slotId)) })),
  ];
  const currentKey = inMobility ? MOBILITY : now?.exerciseId;
  const toggleMobility = (itemId: string, done: boolean) =>
    void (warmup ? setRoundCheck(workout.date, 'morgen', itemId, done) : setMobilityCheck(workout.uuid, itemId, done));

  const about = [name, workout.week_no && `${stepped ? 'uge' : 'Uge'} ${workout.week_no}`, formatLong(workout.date), !session && active && workout.activity && 'uden for planen', workout.finished_at && 'afsluttet']
    .slice(stepped ? 0 : 1)
    .filter(Boolean)
    .join(' · ');

  const toList = () => {
    setFinishing(false);
    window.scrollTo({ top: 0 });
  };
  const toFinish = () => {
    setFinishing(true);
    window.scrollTo({ top: 0 });
  };

  async function remove(kind: 'annuller' | 'slet') {
    const w = workout!;
    const hasData =
      logs!.sets.some((s) => s.done || s.reps != null || s.weight_kg != null || s.seconds != null) ||
      logs!.mobility.some((m) => m.done) ||
      logs!.notes.some((n) => n.note || n.rpe != null) ||
      painScores.length > 0 ||
      [w.distance_km, w.duration_sec, w.avg_hr, w.rpe, w.note].some((v) => v != null && v !== '');
    const question =
      kind === 'annuller' ? 'Annullere sessionen? Det du har logget i den slettes.' : 'Slette denne træning? Alt logget i den forsvinder fra historikken.';
    // En tom session (startet ved en fejl) annulleres uden spørgsmål.
    if ((hasData || kind === 'slet') && !confirm(question)) return;
    await deleteRecord('workouts', w.uuid);
    if (timerFor) skipTimer();
    navigate('/');
  }

  /** Tilføjer en øvelse ud over planen: et tomt første sæt (begge sider), og scroller til den. */
  async function addExtra(exercise: Pick<Exercise, 'id' | 'perSide'>) {
    const sides = exercise.perSide ? (['H', 'V'] as const) : [null];
    await Promise.all(
      sides.map((side) => upsertSet({ workoutUuid: workout!.uuid, exerciseId: exercise.id, side, setNo: 1 }, { done: false, weight_kg: null, reps: null, seconds: null })),
    );
    setScrollTo(`${EXTRA_STEP}${exercise.id}`);
  }

  /** En ny øvelse kommer i planens katalog (ny planversion), før den kan logges. Kræver net. */
  async function createExercise(e: Omit<Exercise, 'id'>) {
    try {
      const logged = (await db.set_logs.orderBy('exercise_id').uniqueKeys()) as string[];
      const exercise = { id: newExerciseId(e.name, [...plan!.exercises.map((x) => x.id), ...logged]), ...e };
      await savePlanEdit(slug, { baseVersion: active!.meta.version, note: `Ny øvelse: ${e.name}`, plan: { ...plan!, exercises: [...plan!.exercises, exercise] } });
      await refresh();
      await addExtra(exercise);
    } catch (err) {
      alert(err instanceof OfflineError ? 'Ingen forbindelse. En ny øvelse kan kun oprettes med net; vælg en fra listen i stedet.' : (err as Error).message);
    }
  }

  /** Fjerner en øvelse ud over planen fra træningen: alle dens sæt og noten. */
  async function removeExtra(exerciseId: string) {
    const own = logs!.sets.filter((s) => s.exercise_id === exerciseId);
    const note = logs!.notes.find((n) => n.exercise_id === exerciseId);
    if ((own.some((s) => s.done || s.reps != null || s.weight_kg != null || s.seconds != null) || note) && !confirm('Fjerne øvelsen fra træningen? Det loggede slettes.')) return;
    await Promise.all([...own.map((s) => deleteRecord('set_logs', s.uuid)), ...(note ? [deleteRecord('exercise_notes', note.uuid)] : [])]);
    // Tilføjes den igen, starter den med alle sine sæt.
    if (layout.removed?.[exerciseId]?.length) await saveLayout({ ...layout, removed: { ...layout.removed, [exerciseId]: [] } });
  }

  const canAdd = !!strength;

  const saveLayout = (next: Layout) => patchWorkout(workout.uuid, { layout: serializeLayout(next) });

  /** Flytter en plads (øvelse eller superset) én op eller ned i dagens rækkefølge, og følger med den. */
  function move(slotId: string, dir: -1 | 1) {
    const next = serializeLayout({ ...layout, order: moveSlot(slots.map((s) => s.slotId), slotId, dir) });
    setFollow({ slotId, layout: next });
    void patchWorkout(workout!.uuid, { layout: next });
  }

  const mobilitySection = mobility && plan.mobility && (
    <MobilitySection plan={plan} checks={mobilityChecks ?? []} onToggle={toggleMobility} progress={mobility} warmup={warmup} />
  );

  return (
    <main className={`mx-auto max-w-xl px-4 lg:max-w-[704px] ${timerFor && listing ? (timerCompact ? 'pb-36' : 'pb-[26rem]') : 'pb-safe'}`}>
      {listing && tone === 'strength' && <Ambient tone="stage" />}
      {listing && (
        <>
          <h1 className="sr-only">{name}</h1>
          <StageBar
            back={back}
            workout={workout}
            sets={logs.sets}
            compact={passed || keyboard}
            item={item}
            steps={lineSteps}
            current={currentKey}
            sheen={sheen}
            onTime={() => (timerFor ? setTimerCompact((c) => !c) : setTimerPicker(true))}
            onFinish={toFinish}
            onFigure={() => setFigure(true)}
          />
          <Stage item={item} onFigure={() => setFigure(true)} />
          <div ref={lineRef} className="mt-3.5 mb-3.5">
            <ProgressLine steps={lineSteps} current={currentKey} />
          </div>
          {item && <IllustrationSheet id={item.id} name={item.label} open={figure} onClose={() => setFigure(false)} />}
        </>
      )}
      {stepped && finishing && (
        <div className="mb-3 flex flex-col gap-3">
          <SummaryHeader plan={plan} workout={workout} name={name} sets={logs.sets} notes={logs.notes} progress={setCount} showSets={!!strength} onBack={toList} />
        </div>
      )}
      {!stepped && (
        <header className="mb-4">
          <div className="flex items-center justify-between pt-5 pb-3.5">
            <Link href={back} aria-label="Luk, det er gemt" className="glass-float grid size-11 place-items-center rounded-full text-ink transition-transform duration-100 ease-ios active:scale-[.97]">
              <X size={20} weight="bold" aria-hidden="true" />
            </Link>
            <SyncBadge quiet />
          </div>
          <h1 className="text-large-title break-words">{name}</h1>
          <p className="text-secondary text-ink-2">{about}</p>
        </header>
      )}

      {listing && (
        <>
          <CoachNotes notes={weekNotes.filter((n) => n.session_id === workout.planned_session_id && n.session_id)} plan={plan} showSession={false} className="mb-5" />

          <div className="flex flex-col gap-9">
            {canPlayMobility && (
              <Segmented label="Vis mobilitetsblokken som" options={MOBILITY_VIEW_OPTIONS} value={mobilityView} onChange={setMobilityView} className="-mb-4" />
            )}
            {!mobilityLast && mobilitySection}

            {slots.map((slot, si) => (
              <section key={slot.slotId} id={slotDomId(slot.slotId)} aria-label={slot.superset ? 'Superset' : undefined} className={`flex flex-col gap-3 ${SCROLL_MARGIN}`}>
                {slot.superset && (
                  <p className="text-footnote">
                    <span className="font-semibold text-brand-ink">Superset</span>
                    <span className="text-ink-2"> · tag dem lige efter hinanden; pause efter anden øvelse</span>
                  </p>
                )}
                {slot.exercises.map((ex, i) => {
                  const step = steps.find((s) => s.slotId === slot.slotId && (s.exerciseId === ex.exercise.id || s.exerciseId === ex.planned.alternative?.exerciseId));
                  return (
                  <ExerciseBlock
                    key={`${slot.slotId}-${ex.exercise.id}`}
                    plan={plan}
                    workoutUuid={workout.uuid}
                    resolved={ex}
                    sets={logs.sets}
                    notes={logs.notes}
                    supersetFirst={slot.superset && i === 0}
                    no={step?.no ?? i + 1}
                    count={steps.length}
                    active={!!now && now === step}
                    onRecord={() => setSheen((n) => n + 1)}
                    onRemove={slot.slotId.startsWith(EXTRA_STEP) ? () => void removeExtra(ex.exercise.id) : undefined}
                    removed={layout.removed}
                    onRemovedChange={(exerciseId, setNo, remove) => saveLayout(withRemoved(layout, exerciseId, setNo, remove))}
                    superset={slot.superset}
                    onMoveUp={si > 0 ? () => move(slot.slotId, -1) : undefined}
                    onMoveDown={si < slots.length - 1 ? () => move(slot.slotId, 1) : undefined}
                  />
                  );
                })}
              </section>
            ))}
            {mobilityLast && mobilitySection}
          </div>

          <div className="mt-9 flex flex-col gap-3">
            {canAdd && (
              <SecondaryButton onClick={() => setAdding(true)} className="gap-1.5">
                <Plus size={18} weight="bold" aria-hidden="true" /> Tilføj øvelse
              </SecondaryButton>
            )}
            <PrimaryButton onClick={toFinish}>{workout.finished_at ? 'Til afslutningen' : 'Afslut træningen'}</PrimaryButton>
            {strength && session && workout.week_no && (
              <ButtonLink small href={`/plan/${session.id}?uge=${workout.week_no}&tilbage=${encodeURIComponent(location)}`} className="gap-1.5 self-start">
                <PencilSimple size={16} weight="bold" aria-hidden="true" />
                Ret øvelserne i planen
              </ButtonLink>
            )}
            <p className="num text-footnote text-ink-2">
              {about}
              {strength && ` · ${setCount.done} af ${setCount.total} sæt`}
            </p>
            <div className="flex items-center justify-between">
              <SyncBadge />
              {!workout.finished_at && (
                <TextButton danger onClick={() => void remove('annuller')}>
                  Annuller session
                </TextButton>
              )}
            </div>
          </div>
        </>
      )}

      {!stepped && session && (session.kind === 'løb' || session.kind === 'cardio') && <RunHeader workout={workout} plan={plan} session={session} />}
      {!stepped && (session?.kind === 'løb' || session?.kind === 'cardio') && (
        <RunLog workout={workout} session={session} scheduled={scheduledOf(plan.weeks.find((w) => w.weekNo === workout.week_no), session.id, workout.planned_day)} />
      )}
      {!stepped && !session && (workout.activity || workout.type === 'løb') && <RunLog workout={workout} />}

      {!listing && (
        <FinishSection
          workout={workout}
          target={strength && plannedRpe(strength.slots)}
          onDone={() => {
            if (timerFor) skipTimer();
            navigate('/');
          }}
          onDelete={() => void remove('slet')}
        />
      )}

      {canAdd && (
        <ExercisePicker
          open={adding}
          onClose={() => setAdding(false)}
          title="Tilføj øvelse"
          catalog={plan.exercises}
          exclude={[...planned, ...extras.map((s) => s.exercises[0].exercise.id)]}
          onPick={(id) => {
            const exercise = getExercise(plan, id);
            if (exercise) void addExtra(exercise);
          }}
          onCreate={(e) => void createExercise(e)}
        />
      )}

      <Sheet open={timerPicker} onClose={() => setTimerPicker(false)} title="Pausetimer">
        <div className="grid grid-cols-3 gap-2">
          {[45, 60, 90, 120, 150, 180].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => {
                startTimer(sec, 'Pause', workout.uuid);
                setTimerCompact(true);
                setTimerPicker(false);
              }}
              className="num min-h-14 rounded-field bg-fill text-headline text-ink transition-transform duration-100 ease-ios active:scale-[.97]"
            >
              {mmss(sec * 1000)}
            </button>
          ))}
        </div>
      </Sheet>

      {timerFor && listing && <RestTimer compact={timerCompact} onCompact={setTimerCompact} nextSet={now ? `${now.exerciseId}-${now.done}` : undefined} />}
    </main>
  );
}

/** Mobilitetsblokken i logningen. `warmup`: det er dagens morgenrunde. */
function MobilitySection({
  plan,
  checks,
  onToggle,
  progress,
  warmup,
}: {
  plan: Plan;
  checks: Pick<MobilityCheck, 'item_id' | 'done'>[];
  onToggle: (itemId: string, done: boolean) => void;
  progress: Progress;
  warmup: boolean;
}) {
  return (
    <section id={slotDomId(MOBILITY)} className={SCROLL_MARGIN}>
      <MobilityBlockCard plan={plan} title={plan.mobility!.name} kicker={warmup ? 'Morgenrunden' : undefined} checks={checks} onToggle={onToggle} progress={progress} />
    </section>
  );
}

/** Løb: målet som heltetal. */
function RunHeader({ workout, plan, session }: { workout: Workout; plan: Plan; session: Session }) {
  const scheduled = scheduledOf(plan.weeks.find((w) => w.weekNo === workout.week_no), session.id, workout.planned_day);
  const km = scheduled?.targetKm;
  const min = scheduled?.targetMin;
  if (!km && !min) return null;
  return <HeroNumber className="mb-4 px-1" label="Mål" value={km ? formatRange(km) : formatRange(min)} unit={km ? 'km' : 'min'} />;
}
