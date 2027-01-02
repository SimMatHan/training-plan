import type { Plan } from '../../shared/plan.schema';
import type { MobilityCheck, SetLog } from '../../shared/records.schema';
import { getExercise, setRows, type ResolvedSlot, type SetRow } from '../../shared/resolve';
import { keptRows } from './layout';
import { toRounds } from './rounds';

export interface Progress {
  done: number;
  total: number;
}

export const isComplete = (p: Progress) => p.total > 0 && p.done >= p.total;

/** Fjernede planlagte sætnumre pr. øvelse i dagens træning (workouts.layout). */
export type Removed = Record<string, number[]> | undefined;

/** Øvelsen og sætrækkerne der faktisk logges: alternativets, hvis det er logget, uden fjernede sæt. */
function inUse(plan: Plan, ex: ResolvedSlot['exercises'][number], sets: SetLog[], removed: Removed) {
  const alt = ex.planned.alternative;
  const altExercise = alt && getExercise(plan, alt.exerciseId);
  const useAlt = !!alt && !!altExercise && sets.some((s) => s.exercise_id === alt.exerciseId && !s.deleted_at);
  const exercise = useAlt ? altExercise! : ex.exercise;
  return { exercise, rows: keptRows(useAlt ? setRows(altExercise!, alt!.dose) : ex.rows, removed?.[exercise.id]) };
}

const isDone = (sets: SetLog[], exerciseId: string, r: SetRow) =>
  sets.some((s) => s.exercise_id === exerciseId && s.side === r.side && s.set_no === r.setNo && s.done && !s.deleted_at);

export interface ExerciseStep extends Progress {
  slotId: string;
  exerciseId: string;
  /** Øvelsens plads i dagens træning fra 1, talt pr. øvelse (et superset er to). */
  no: number;
  /** Det første sæt, der ikke er lavet (uden valgfrie), eller null. */
  nextSet: number | null;
}

/** Træningens øvelser i dagens rækkefølge med fremdrift pr. sæt: højre og venstre i samme sæt tæller som ét. */
export function exerciseSteps(plan: Plan, slots: ResolvedSlot[], sets: SetLog[], removed?: Removed): ExerciseStep[] {
  return slots
    .flatMap((slot) => slot.exercises.map((ex) => ({ slotId: slot.slotId, ...inUse(plan, ex, sets, removed) })))
    .map(({ slotId, exercise, rows }, i) => {
      const rounds = toRounds(rows).filter((r) => !r.optional);
      const open = rounds.filter((r) => !r.rows.every((row) => isDone(sets, exercise.id, row)));
      return { slotId, exerciseId: exercise.id, no: i + 1, done: rounds.length - open.length, total: rounds.length, nextSet: open[0]?.setNo ?? null };
    });
}

/**
 * Øvelsen, man er nået til: bliv ved den seneste øvelse, til den er færdig (i et superset skiftes der mellem de to), og så
 * den næste ufærdige, også forfra. Uden loggede sæt den første ufærdige. Null, når alt er lavet.
 */
export function currentExercise(steps: readonly ExerciseStep[], sets: readonly SetLog[]): ExerciseStep | null {
  const last = sets.filter((s) => s.done && !s.deleted_at).reduce<SetLog | undefined>((a, s) => (!a || s.updated_at >= a.updated_at ? s : a), undefined);
  const at = last ? steps.findIndex((s) => s.exerciseId === last.exercise_id) : -1;
  const open = (s: ExerciseStep) => s.nextSet !== null;
  const first = at < 0 ? steps.find(open) : (steps.find((s) => s.slotId === steps[at].slotId && open(s)) ?? [...steps.slice(at + 1), ...steps.slice(0, at)].find(open));
  if (!first) return null;
  // Superset: den øvelse, der er længst tilbage; står de lige, den første.
  return steps.filter((s) => s.slotId === first.slotId && open(s)).reduce((a, s) => (s.nextSet! < a.nextSet! ? s : a));
}

/** Færdige sæt ud af de planlagte på tværs af øvelserne. */
export const totalProgress = (steps: readonly Progress[]): Progress => steps.reduce((a, p) => ({ done: a.done + p.done, total: a.total + p.total }), { done: 0, total: 0 });

/** Som slotProgress, men pr. sæt: højre og venstre i samme sæt tæller som ét, som i oversigten. */
export const slotSetProgress = (plan: Plan, slot: ResolvedSlot, sets: SetLog[], removed?: Removed): Progress => totalProgress(exerciseSteps(plan, [slot], sets, removed));

/** Fremdrift i mobilitetsblokken: afkrydsninger fra en træning (mobility_checks) eller en runde (mobility_round_checks). */
export function mobilityProgress(plan: Plan, checks: Pick<MobilityCheck, 'item_id' | 'done' | 'deleted_at'>[]): Progress {
  const done = new Set(checks.filter((c) => c.done && !c.deleted_at).map((c) => c.item_id));
  const items = plan.mobility?.items ?? [];
  return { done: items.filter((i) => done.has(i.id)).length, total: items.length };
}

/** Hvor en planlagt dag ligger i forhold til i dag (begge 'YYYY-MM-DD'). */
export const dayState = (date: string, today: string): 'past' | 'today' | 'future' => (date < today ? 'past' : date === today ? 'today' : 'future');
