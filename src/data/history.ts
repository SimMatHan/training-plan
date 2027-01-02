// Historik fra den lokale database, så den også virker offline.
import { useLiveQuery } from 'dexie-react-hooks';
import { assessAllPain } from '../../shared/pain';
import { exerciseHistory, weeklySummary, type ExerciseHistoryEntry, type WeeklySummary } from '../../shared/history';
import type { Plan } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';
import { sincePlanStart } from '../../shared/schedule';
import { previousSame } from '../logic/summary';
import { db } from './db';
import { monitorsKey } from './health';
import { useMonitors, usePlan } from './plan';

/** Samme form som serverens /history/exercises (trænervisningen). */
export interface ExerciseOverview {
  exerciseId: string;
  times: number;
  last: ExerciseHistoryEntry;
}

/** Alle øvelser med historik, senest trænede først. */
export function useExerciseOverview(): ExerciseOverview[] | undefined {
  return useLiveQuery(async () => {
    const [workouts, sets, notes] = await Promise.all([db.workouts.toArray(), db.set_logs.toArray(), db.exercise_notes.toArray()]);
    const ids = [...new Set(sets.filter((s) => !s.deleted_at).map((s) => s.exercise_id))];
    return ids
      .map((id) => {
        const entries = exerciseHistory(id, workouts, sets, notes);
        return entries.length ? { exerciseId: id, times: entries.length, last: entries[0] } : null;
      })
      .filter((o): o is ExerciseOverview => o !== null)
      .sort((a, b) => b.last.date.localeCompare(a.last.date));
  }, []);
}

/** Hele historikken for alle loggede øvelser (nyeste først pr. øvelse), til fremgangen. */
export function useAllExerciseHistories(): Map<string, ExerciseHistoryEntry[]> | undefined {
  return useLiveQuery(async () => {
    const [workouts, sets, notes] = await Promise.all([db.workouts.toArray(), db.set_logs.toArray(), db.exercise_notes.toArray()]);
    const ids = [...new Set(sets.filter((s) => !s.deleted_at).map((s) => s.exercise_id))];
    return new Map(ids.map((id) => [id, exerciseHistory(id, workouts, sets, notes)] as const).filter(([, h]) => h.length > 0));
  }, []);
}

export function useExerciseHistory(exerciseId: string): ExerciseHistoryEntry[] | undefined {
  return useLiveQuery(async () => {
    const sets = await db.set_logs.where('exercise_id').equals(exerciseId).toArray();
    const ids = [...new Set(sets.map((s) => s.workout_uuid))];
    const [workouts, notes] = await Promise.all([db.workouts.bulkGet(ids), db.exercise_notes.where('exercise_id').equals(exerciseId).toArray()]);
    return exerciseHistory(exerciseId, workouts.filter((w) => !!w), sets, notes);
  }, [exerciseId]);
}

/** Opsummering af planens uger op til og med `untilWeek`, nyeste først. */
export function useWeeklySummaries(plan: Plan | undefined, untilWeek: number): WeeklySummary[] | undefined {
  const monitors = useMonitors();
  const key = monitorsKey(monitors);
  const startedAt = usePlan().active?.startedAt;
  return useLiveQuery(async () => {
    if (!plan) return undefined;
    const [workouts, sets, scores, overrides] = await Promise.all([
      db.workouts.toArray(),
      db.set_logs.toArray(),
      db.pain_scores.toArray(),
      db.schedule_overrides.toArray(),
    ]);
    const groin = assessAllPain(workouts, scores, monitors);
    return plan.weeks
      .filter((w) => w.weekNo <= untilWeek)
      // En tidligere plans flytninger har samme ugenumre: kun dem fra efter planen begyndte.
      .map((w) => weeklySummary(plan, w.weekNo, workouts, sets, groin, overrides.filter((o) => sincePlanStart(o.updated_at, startedAt))))
      .reverse();
  }, [plan, untilWeek, key, startedAt]);
}

/**
 * Seneste gang for hver af øvelserne, uden den aktuelle træning (så "sidst" ikke er i dag).
 * Ét opslag for hele sessionen, til oversigten over hele træningen.
 */
export function useLastEntries(exerciseIds: string[], excludeWorkoutUuid?: string): Map<string, ExerciseHistoryEntry> | undefined {
  const key = exerciseIds.join(',');
  return useLiveQuery(async () => {
    if (!exerciseIds.length) return new Map<string, ExerciseHistoryEntry>();
    const [sets, notes] = await Promise.all([
      db.set_logs.where('exercise_id').anyOf(exerciseIds).toArray(),
      db.exercise_notes.where('exercise_id').anyOf(exerciseIds).toArray(),
    ]);
    const others = sets.filter((s) => s.workout_uuid !== excludeWorkoutUuid);
    const workouts = (await db.workouts.bulkGet([...new Set(others.map((s) => s.workout_uuid))])).filter((w) => !!w);
    const out = new Map<string, ExerciseHistoryEntry>();
    for (const id of exerciseIds) {
      const latest = exerciseHistory(id, workouts, others, notes)[0];
      if (latest) out.set(id, latest);
    }
    return out;
  }, [key, excludeWorkoutUuid]);
}

/** Til afslutningen: det samme pas sidst med dets sæt, og historikken for øvelserne i denne træning. undefined mens det læses. */
export function useRecap(workout: Workout | null | undefined) {
  return useLiveQuery(async () => {
    if (!workout) return undefined;
    const [workouts, mine] = await Promise.all([db.workouts.toArray(), db.set_logs.where('workout_uuid').equals(workout.uuid).toArray()]);
    const previous = previousSame(workout, workouts);
    const ids = [...new Set(mine.filter((s) => s.done && !s.deleted_at).map((s) => s.exercise_id))];
    const [before, sets, notes] = await Promise.all([
      previous ? db.set_logs.where('workout_uuid').equals(previous.uuid).toArray() : [],
      db.set_logs.where('exercise_id').anyOf(ids).toArray(),
      db.exercise_notes.where('exercise_id').anyOf(ids).toArray(),
    ]);
    const earlier = workouts.filter((w) => w.date <= workout.date);
    return { previous, previousSets: before, histories: new Map(ids.map((id) => [id, exerciseHistory(id, earlier, sets, notes)] as const)) };
  }, [workout?.uuid, workout?.date, workout?.started_at]);
}
