// Afslutningen af en træning: dagens tal, det samme pas sidst og nye rekorder. Regnes af det loggede; gemmes ikke.
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { Exercise } from '../../shared/plan.schema';
import type { SetLog, Workout } from '../../shared/records.schema';
import type { ResolvedSlot } from '../../shared/resolve';
import { formatDecimal } from './numbers';
import { bestSet, setScore } from './wheel';

const alive = (s: SetLog) => s.done && !s.deleted_at;

/** Volumen: kg × reps i færdige sæt. */
export const volumeOf = (sets: readonly SetLog[]) => sets.filter(alive).reduce((sum, s) => sum + (s.weight_kg ?? 0) * (s.reps ?? 0), 0);

/** Færdige sæt; højre og venstre i samme sæt er ét. */
export const setCountOf = (sets: readonly SetLog[]) => new Set(sets.filter(alive).map((s) => `${s.exercise_id}|${s.set_no}`)).size;

/** Varigheden i ms. Null for en træning logget bagefter eller over flere dage: der siger tallet intet. */
export function durationOf(w: Pick<Workout, 'started_at' | 'finished_at'>, now: number): number | null {
  const ms = (w.finished_at ? Date.parse(w.finished_at) : now) - Date.parse(w.started_at ?? '');
  return Number.isFinite(ms) && ms >= 0 && ms < 12 * 3_600_000 ? ms : null;
}

/** Det samme pas sidste gang: seneste afsluttede træning med samme session før denne. */
export function previousSame(workout: Workout, workouts: readonly Workout[]): Workout | undefined {
  const at = (w: Workout) => `${w.date} ${w.started_at ?? ''}`;
  if (!workout.planned_session_id) return undefined;
  return workouts
    .filter((w) => w.uuid !== workout.uuid && !w.deleted_at && !w.skipped_at && w.finished_at && w.planned_session_id === workout.planned_session_id && at(w) < at(workout))
    .reduce<Workout | undefined>((a, w) => (!a || at(w) > at(a) ? w : a), undefined);
}

const whole = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 });
export const formatKg = (kg: number) => whole.format(kg);

/** Forskellen til sidst i ord. Null, når der ikke er noget at sammenligne med. */
export const delta = {
  volume: (now: number, before: number | null) => (!before || !now ? null : Math.round(now) === Math.round(before) ? 'som sidst' : `${now > before ? '+' : '−'}${whole.format(Math.abs(now - before))} kg`),
  minutes: (now: number | null, before: number | null) => {
    if (now === null || before === null) return null;
    const diff = Math.round(now / 60_000) - Math.round(before / 60_000);
    return diff === 0 ? 'som sidst' : `${Math.abs(diff)} min ${diff > 0 ? 'længere' : 'kortere'}`;
  },
  sets: (now: number, before: number | null) => (!before ? null : now === before ? 'som sidst' : `${Math.abs(now - before)} ${now < before ? 'færre' : now - before === 1 ? 'mere' : 'flere'}`),
};

export interface SessionRecord {
  exerciseId: string;
  now: SetLog;
  before: SetLog;
}

/** Øvelserne, hvor et færdigt sæt slår alle tidligere (vægt × reps, ellers reps eller sekunder). Første gang er ikke en rekord. */
export function sessionRecords(
  workoutUuid: string,
  sets: readonly SetLog[],
  histories: ReadonlyMap<string, readonly ExerciseHistoryEntry[]>,
  kindOf: (exerciseId: string) => Exercise['kind'] | undefined,
  /** Den valgte mulighed for en "X eller Y"-øvelse: der sammenlignes kun med samme mulighed. */
  variantOf: (exerciseId: string) => string | null = () => null,
): SessionRecord[] {
  return [...new Set(sets.filter(alive).map((s) => s.exercise_id))].flatMap((exerciseId) => {
    const kind = kindOf(exerciseId);
    if (!kind) return [];
    const variant = variantOf(exerciseId);
    const earlier = (histories.get(exerciseId) ?? []).filter((e) => e.workoutUuid !== workoutUuid && (!variant || e.variant === variant)).flatMap((e) => e.sets);
    const now = bestSet(sets.filter((s) => alive(s) && s.exercise_id === exerciseId), kind);
    const before = bestSet(earlier, kind);
    return now && before && setScore(before, kind) > 0 && setScore(now, kind) > setScore(before, kind) ? [{ exerciseId, now, before }] : [];
  });
}

/** Planens RPE for passet: fra den laveste til den højeste i øvelserne. Undefined, når planen ikke siger det. */
export function plannedRpe(slots: readonly ResolvedSlot[]): string | undefined {
  const targets = slots.flatMap((s) => s.exercises.flatMap((e) => (e.planned.dose.intensity?.kind === 'rpe' ? [e.planned.dose.intensity] : [])));
  if (!targets.length) return undefined;
  const min = Math.min(...targets.map((t) => t.min));
  const max = Math.max(...targets.map((t) => t.max));
  return min === max ? formatDecimal(min) : `${formatDecimal(min)}–${formatDecimal(max)}`;
}
