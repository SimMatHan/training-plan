import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ACTION, thresholdsOf, trafficLight, type PainLight } from '../../../shared/painRules';
import type { Plan } from '../../../shared/plan.schema';
import type { ExerciseNote, SetLog, Workout } from '../../../shared/records.schema';
import { getExercise } from '../../../shared/resolve';
import { saveDuringScore, useDuringScores, usePainAssessments } from '../../data/health';
import { useRecap } from '../../data/history';
import { useMonitors } from '../../data/plan';
import { finishWorkout, patchWorkout } from '../../data/workouts';
import { formatLong } from '../../lib/dates';
import { illustrationFor } from '../../logic/illustrations';
import { isComplete, type Progress } from '../../logic/progress';
import { delta, durationOf, formatKg, sessionRecords, setCountOf, volumeOf } from '../../logic/summary';
import { PrimaryButton, SecondaryButton, TextButton } from '../../ui/Button';
import { Figure } from '../../ui/Figure';
import { Card } from '../../ui/InsetList';
import { ScoreSlider } from '../../ui/ScoreSlider';
import { LIGHT_TEXT } from '../../ui/StatusLight';
import { splitLabel } from '../ExerciseBlock';
import { NoteField } from '../NoteField';
import { RpePicker } from '../RpePicker';
import { describeSet } from '../SetRow';

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Toppen af afslutningen: tilbage til øvelserne, hvad der er lavet, og dagens tal mod det samme pas sidst. */
export function SummaryHeader({
  plan,
  workout,
  name,
  sets,
  notes,
  progress,
  showSets,
  onBack,
}: {
  plan: Plan;
  workout: Workout;
  name: string;
  sets: SetLog[];
  notes: ExerciseNote[];
  progress: Progress;
  /** Passet har sæt (styrke). Mobilitet viser kun tiden. */
  showSets: boolean;
  onBack: () => void;
}) {
  const recap = useRecap(workout);
  const before = recap?.previous;
  const time = durationOf(workout, Date.now());
  const volume = volumeOf(sets);
  const left = progress.total - progress.done;
  const records = recap ? sessionRecords(workout.uuid, sets, recap.histories, (id) => getExercise(plan, id)?.kind, (id) => notes.find((n) => n.exercise_id === id)?.variant ?? null) : [];
  const complete = showSets && isComplete(progress);

  const stat = (label: string, value: string, unit: string, sub: string | null) => (
    <div className="min-w-0">
      <dt className="text-footnote text-ink-2">{label}</dt>
      <dd>
        <span className="num block text-[24px] leading-[30px] font-bold whitespace-nowrap">
          {value} {unit && <span className="text-footnote font-normal text-ink-2">{unit}</span>}
        </span>
        {sub && <span className="num block text-footnote text-ink-2">{sub}</span>}
      </dd>
    </div>
  );

  return (
    <>
      <div className="pt-5">
        <button type="button" onClick={onBack} aria-label="Tilbage til øvelserne" className="glass-float grid size-11 place-items-center rounded-full text-ink transition-transform duration-100 ease-ios active:scale-[.97]">
          <CaretLeft size={20} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <header>
        <h1 className="text-large-title break-words">{complete ? `${name} er i hus` : `Afslut ${name}`}</h1>
        <p className="text-secondary text-ink-2">{showSets && before ? `Sammenlignet med ${formatLong(before.date)}` : formatLong(workout.date)}</p>
      </header>
      {showSets && (
        <dl aria-label="Træningens tal" className="glass-hero relative grid grid-cols-[1.2fr_1fr_1fr] gap-2.5 overflow-clip rounded-hero px-4 py-[18px]">
          {records.length > 0 && <span aria-hidden="true" className="animate-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3" />}
          {stat('Volumen', formatKg(volume), 'kg', before ? delta.volume(volume, volumeOf(recap.previousSets)) : null)}
          {stat('Tid', time === null ? '–' : String(Math.round(time / 60_000)), time === null ? '' : 'min', before ? delta.minutes(time, durationOf(before, 0)) : null)}
          {stat('Sæt', String(progress.done), `af ${progress.total}`, left > 0 ? `${left} mangler` : ((before && delta.sets(setCountOf(sets), setCountOf(recap.previousSets))) ?? 'alle'))}
        </dl>
      )}
      {records.length > 0 && (
        <ul aria-label="Nye rekorder" className="flex flex-col gap-3">
          {records.map((r) => {
            const exercise = getExercise(plan, r.exerciseId)!;
            const illustration = illustrationFor(exercise.id, exercise.name);
            return (
              <li key={r.exerciseId}>
                <Link href={`/historik/oevelse/${encodeURIComponent(r.exerciseId)}`} className="flex items-center gap-3 rounded-card bg-surface py-3 pr-4 pl-3 transition-transform duration-100 ease-ios active:scale-[.97]">
                  {illustration && (
                    <span className="grid h-[62px] w-19 shrink-0 place-items-center rounded-[16px] bg-fill">
                      <Figure illustration={illustration} label="" className="h-[53px] w-[66px]" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-footnote font-semibold text-brand-ink">Ny rekord</span>
                    <span className="block text-headline">{splitLabel(exercise.name).name}</span>
                    <span className="num block text-secondary text-ink-2">
                      <span key={r.now.uuid} className="animate-roll inline-block">
                        {describeSet(r.now, exercise.kind)}
                      </span>
                      , før {describeSet(r.before, exercise.kind)}
                    </span>
                  </span>
                  <CaretRight size={18} weight="bold" className="shrink-0 text-ink-3" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Smerten under træningen for én monitor. Gemmes med det samme; et urørt felt gemmes aldrig. */
function DuringScore({ monitor, workout, saved, missing }: { monitor: ReturnType<typeof useMonitors>[number]; workout: Workout; saved: number | null; missing: boolean }) {
  const limits = thresholdsOf(monitor);
  // Følger fingeren, også før databasen har svaret.
  const [picked, setPicked] = useState<number | null>(null);
  const value = picked ?? saved;
  const assessed = usePainAssessments().find((a) => a.workoutUuid === workout.uuid && a.monitorId === monitor.id);
  const alone = value === null ? undefined : trafficLight({ under: value, morning: 0 }, limits);
  // Gul efter gul er rød: det ved kun vurderingen, som kender passet før.
  const light: PainLight | undefined = alone === 'gul' && assessed?.during === value && assessed.light === 'rød' ? 'rød' : alone;
  const words: ReactNode =
    light === 'grøn' ? `${LIGHT_TEXT.grøn}, hvis den også er højst ${limits.greenMaxMorning} i morgen tidlig.` : light && `${LIGHT_TEXT[light]}: ${lower(ACTION[light as 'gul' | 'rød'])}.`;
  return (
    <div id={`smerte-${monitor.id}`} className={missing ? 'rounded-card outline-2 outline-danger' : ''}>
      <Card>
        <ScoreSlider
          label={`Hvordan var ${lower(monitor.label)} under træningen?`}
          value={value}
          onChange={(v) => {
            setPicked(v);
            void saveDuringScore(workout, monitor.id, v);
          }}
          light={light}
          words={words}
        />
        {missing && (
          <p role="alert" className="mt-2 text-secondary text-danger">
            Angiv {lower(monitor.label)}, før du afslutter.
          </p>
        )}
      </Card>
    </div>
  );
}

/** Smerte, RPE og note, og knappen der afslutter. Ens for styrke, løb og aktiviteter. */
export function FinishSection({ workout, target, onDone, onDelete }: { workout: Workout; /** Planens RPE, fx "7–8". */ target?: string; onDone: () => void; onDelete: () => void }) {
  const monitors = useMonitors();
  const scores = useDuringScores(workout.uuid);
  const [asked, setAsked] = useState(false);
  // Smerten vurderes pr. monitor efter alle styrke-, løbe- og cardiosessioner.
  const asksPain = workout.type !== 'mobilitet' && monitors.length > 0;
  const scoreOf = (monitorId: number) => scores.find((p) => p.monitor_id === monitorId)?.score ?? null;

  async function finish() {
    const missing = asksPain ? monitors.find((m) => scoreOf(m.id) === null) : undefined;
    if (missing) {
      setAsked(true);
      document.getElementById(`smerte-${missing.id}`)?.scrollIntoView({ block: 'center' });
      return;
    }
    await finishWorkout(workout.uuid);
    onDone();
  }

  return (
    <section aria-label="Afslutning" className="flex flex-col gap-3">
      {asksPain && monitors.map((m) => <DuringScore key={m.id} monitor={m} workout={workout} saved={scoreOf(m.id)} missing={asked && scoreOf(m.id) === null} />)}
      <Card>
        <RpePicker label="Hvor hårdt var det?" target={target && `Planen sagde RPE ${target}`} value={workout.rpe} onChange={(rpe) => void patchWorkout(workout.uuid, { rpe })} />
      </Card>
      <Card className="p-3!">
        <NoteField slim label="Note til sessionen" value={workout.note} onSave={(note) => void patchWorkout(workout.uuid, { note })} />
      </Card>
      {!workout.finished_at ? (
        // Altid inden for rækkevidde, også når kortene fylder mere end skærmen.
        <div className="sticky bottom-[max(18px,calc(var(--safe-bottom)-10px))] z-10 mt-3 mb-6">
          <PrimaryButton onClick={() => void finish()}>Gem og afslut</PrimaryButton>
        </div>
      ) : (
        <>
          <SecondaryButton className="mt-3" onClick={() => void patchWorkout(workout.uuid, { finished_at: null })}>
            Genåbn session
          </SecondaryButton>
          <TextButton danger onClick={onDelete} className="self-start">
            Slet træningen
          </TextButton>
        </>
      )}
    </section>
  );
}
