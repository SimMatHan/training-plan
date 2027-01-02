import { useLiveQuery } from 'dexie-react-hooks';
import type { MobilityRound, Session, Side, Week } from '../../shared/plan.schema';
import type { ExerciseNote, MobilityCheck, MobilityRoundCheck, SetLog, Workout, WorkoutType } from '../../shared/records.schema';
import { assignToOccurrences, inPlanWeek, occurrenceKey } from '../../shared/schedule';
import { todayIso } from '../lib/dates';
import { pickLastTime, type LastTime } from '../logic/lastTime';
import { deterministicUuid } from '../logic/uuid';
import { db } from './db';
import { athleteUuid, emptyWorkout, patchRecord, saveRecord, upsertRecord } from './records';

const typeOf = (kind: Session['kind']): WorkoutType => kind;

const alive = <T extends { deleted_at: string | null }>(r: T | undefined): r is T => !!r && !r.deleted_at;

// ─── Træninger ──────────────────────────────────────────────────────────────

const MOBILITY_SESSION = 'mobilitet';

/** Én planlagt session i en uge: sessionen og planens dag (forekomsten, hvis den står flere gange). */
export interface Occurrence {
  week: Week;
  sessionId: string;
  /** Planens dag. Udelades for mobilitetsblokken, der tages dagligt. */
  plannedDay?: number;
}

/**
 * Ugens træning for en planlagt session: mobilitetsblokken pr. dato, alle andre pr. forekomst i ugen
 * (shared/schedule.ts). Står sessionen kun én gang, er det den første træning med sessionens id, som altid.
 */
function findWorkout(workouts: Workout[], o: Occurrence, today: string): Workout | undefined {
  const live = workouts.filter((w) => !w.deleted_at && inPlanWeek(w, o.week));
  if (o.sessionId === MOBILITY_SESSION) return live.find((w) => w.planned_session_id === MOBILITY_SESSION && w.date === today);
  const day = o.plannedDay ?? o.week.sessions.find((s) => s.sessionId === o.sessionId)?.day;
  if (day === undefined) return undefined;
  return assignToOccurrences(
    o.week,
    live,
    (w) => w.planned_session_id,
    (w) => w.planned_day ?? null,
  ).get(occurrenceKey(o.sessionId, day))?.[0];
}

/** Starter (eller genåbner) ugens træning for en planlagt session. Datoen er i dag. */
export async function startSession(opts: { session: Session; week: Week; plannedDay?: number; planVersion: number }): Promise<string> {
  const today = todayIso();
  const weekWorkouts = await db.workouts.where('week_no').equals(opts.week.weekNo).toArray();
  const existing = findWorkout(weekWorkouts, { week: opts.week, sessionId: opts.session.id, plannedDay: opts.plannedDay }, today);
  if (existing) return existing.uuid;
  const draft = emptyWorkout({
    date: today,
    type: typeOf(opts.session.kind),
    planned_session_id: opts.session.id,
    planned_day: opts.session.id === MOBILITY_SESSION ? null : (opts.plannedDay ?? null),
    plan_version: opts.planVersion,
    week_no: opts.week.weekNo,
  });
  await saveRecord('workouts', draft);
  return draft.uuid;
}

export const patchWorkout = (uuid: string, patch: Partial<Workout>) => patchRecord('workouts', uuid, patch);

export const finishWorkout = (uuid: string) => patchWorkout(uuid, { finished_at: new Date().toISOString() });

export function useWorkout(uuid: string | undefined) {
  return useLiveQuery(async () => (uuid ? ((await db.workouts.get(uuid)) ?? null) : null), [uuid]);
}

/** Ugens træninger (til status pr. session), uden en tidligere plans uge med samme nummer. undefined mens de indlæses. */
export function useWeekWorkouts(week: Pick<Week, 'weekNo' | 'startDate'> | undefined): Workout[] | undefined {
  const weekNo = week?.weekNo;
  const start = week?.startDate;
  return useLiveQuery(
    async () => (weekNo && start ? (await db.workouts.where('week_no').equals(weekNo).toArray()).filter((w) => alive(w) && inPlanWeek(w, { weekNo, startDate: start })) : []),
    [weekNo, start],
  );
}

export type SessionStatus = 'ikke-lavet' | 'i-gang' | 'lavet' | 'sprunget-over';

export function statusOf(workouts: Workout[], occurrence: Occurrence, today = todayIso()): { status: SessionStatus; workout?: Workout } {
  const workout = findWorkout(workouts, occurrence, today);
  if (!workout) return { status: 'ikke-lavet' };
  if (workout.skipped_at) return { status: 'sprunget-over', workout };
  return { status: workout.finished_at ? 'lavet' : 'i-gang', workout };
}

/**
 * Markerer en planlagt session som sprunget over, så det logges. Gemmes som en
 * træning uden sæt, dateret til sessionens (evt. flyttede) dag.
 */
export async function skipSession(opts: {
  session: Session;
  weekNo: number;
  plannedDay: number;
  planVersion: number;
  date: string;
  reason: string | null;
  note: string | null;
}) {
  const now = new Date().toISOString();
  await saveRecord(
    'workouts',
    emptyWorkout({
      date: opts.date,
      type: typeOf(opts.session.kind),
      planned_session_id: opts.session.id,
      planned_day: opts.plannedDay,
      plan_version: opts.planVersion,
      week_no: opts.weekNo,
      started_at: null,
      skipped_at: now,
      skip_reason: opts.reason,
      note: opts.note,
    }),
  );
}

// ─── Sæt, noter og mobilitet ────────────────────────────────────────────────

export const setUuid = (workoutUuid: string, exerciseId: string, side: Side | null, setNo: number) =>
  deterministicUuid('set', workoutUuid, exerciseId, side, setNo);

export async function upsertSet(
  key: { workoutUuid: string; exerciseId: string; side: Side | null; setNo: number },
  patch: Partial<Pick<SetLog, 'weight_kg' | 'reps' | 'seconds' | 'rpe' | 'done'>>,
) {
  const uuid = await setUuid(key.workoutUuid, key.exerciseId, key.side, key.setNo);
  return upsertRecord(
    'set_logs',
    uuid,
    {
      uuid,
      workout_uuid: key.workoutUuid,
      exercise_id: key.exerciseId,
      set_no: key.setNo,
      side: key.side,
      weight_kg: null,
      reps: null,
      seconds: null,
      rpe: null,
      done: false,
    },
    { ...patch, deleted_at: null },
  );
}

export async function upsertExerciseNote(workoutUuid: string, exerciseId: string, patch: Partial<Pick<ExerciseNote, 'note' | 'rpe' | 'variant'>>) {
  const uuid = await deterministicUuid('note', workoutUuid, exerciseId);
  return upsertRecord('exercise_notes', uuid, { uuid, workout_uuid: workoutUuid, exercise_id: exerciseId, note: null, rpe: null, variant: null }, patch);
}

export async function setMobilityCheck(workoutUuid: string, itemId: string, done: boolean) {
  const uuid = await deterministicUuid('mobility', workoutUuid, itemId);
  return upsertRecord('mobility_checks', uuid, { uuid, workout_uuid: workoutUuid, item_id: itemId, done }, { done });
}

/** Et punkt i en mobilitetsrunde (morgen/aften) på en dato. Én post pr. dato + runde + punkt. */
export async function setRoundCheck(date: string, round: MobilityRound, itemId: string, done: boolean) {
  const uuid = await athleteUuid('mobility_round_checks', 'mobility-round', date, round, itemId);
  return upsertRecord('mobility_round_checks', uuid, { uuid, date, round, item_id: itemId, done }, { done, deleted_at: null });
}

/** Dagens afkrydsninger i mobilitetsrunderne. undefined mens de indlæses. */
export function useRoundChecks(date: string | undefined): MobilityRoundCheck[] | undefined {
  return useLiveQuery(async () => (date ? (await db.mobility_round_checks.where('date').equals(date).toArray()).filter(alive) : []), [date]);
}

/** Alt logget i én træning. */
export function useWorkoutLogs(workoutUuid: string | undefined) {
  return useLiveQuery(
    async () => {
      if (!workoutUuid) return { sets: [] as SetLog[], notes: [] as ExerciseNote[], mobility: [] as MobilityCheck[] };
      const [sets, notes, mobility] = await Promise.all([
        db.set_logs.where('workout_uuid').equals(workoutUuid).toArray(),
        db.exercise_notes.where('workout_uuid').equals(workoutUuid).toArray(),
        db.mobility_checks.where('workout_uuid').equals(workoutUuid).toArray(),
      ]);
      return { sets: sets.filter(alive), notes: notes.filter(alive), mobility: mobility.filter(alive) };
    },
    [workoutUuid],
  );
}

/** "Sidste gang" for en øvelse, set fra den aktuelle træning. Med `variant`: sidste gang den mulighed blev taget. */
export function useLastTime(exerciseId: string, currentWorkoutUuid: string, variant?: string | null): LastTime | undefined {
  return useLiveQuery(async () => {
    const current = await db.workouts.get(currentWorkoutUuid);
    if (!current) return undefined;
    const sets = await db.set_logs.where('exercise_id').equals(exerciseId).toArray();
    const workoutIds = [...new Set(sets.map((s) => s.workout_uuid))].filter((id) => id !== currentWorkoutUuid);
    if (!workoutIds.length) return undefined;
    const [workouts, notes] = await Promise.all([
      db.workouts.bulkGet(workoutIds),
      db.exercise_notes.where('exercise_id').equals(exerciseId).toArray(),
    ]);
    return pickLastTime(exerciseId, current, workouts.filter(alive), sets, notes, variant);
  }, [exerciseId, currentWorkoutUuid, variant]);
}

// ─── Aktiviteter uden for planen (padel o.l.) ───────────────────────────────

/** Starter en aktivitet uden for planen. "Løb" gemmes som løb, resten som cardio (tid, puls, evt. distance) med sportens navn. */
export async function startActivity(opts: { name: string; date: string; weekNo: number | null; planVersion: number | null }): Promise<string> {
  const draft = emptyWorkout({
    date: opts.date,
    type: opts.name.trim().toLowerCase() === 'løb' ? 'løb' : 'cardio',
    activity: opts.name.trim(),
    week_no: opts.weekNo,
    plan_version: opts.planVersion,
  });
  await saveRecord('workouts', draft);
  return draft.uuid;
}

/** Tidligere brugte aktivitetsnavne, mest brugte først (til forslag). */
export function useRecentActivities(): string[] {
  return useLiveQuery(
    async () => {
      const counts = new Map<string, number>();
      for (const w of await db.workouts.toArray()) if (w.activity && !w.deleted_at) counts.set(w.activity, (counts.get(w.activity) ?? 0) + 1);
      return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    },
    [],
    [],
  );
}
