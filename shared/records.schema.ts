// Logdata. Ét skema pr. D1-tabel. Alle poster har uuid (genereret på klienten)
// og updated_at; sync er last-write-wins pr. post. Sletning sker som tombstone
// (deleted_at), så sletninger også synker.
import { z } from 'zod';
import { IsoDate, IsoTimestamp, MobilityRound, Side, Slug } from './plan.schema';
import { GoalRecord, MilestoneRecord, SnapshotRecord } from './goals.schema';
import type { SYNC_TABLES } from './tables';

export { IsoTimestamp };

const Score = z.int().min(0).max(10);
const Rpe = z.number().min(1).max(10).multipleOf(0.5);

const SyncFields = {
  uuid: z.uuid(),
  updated_at: IsoTimestamp,
  deleted_at: IsoTimestamp.nullable().default(null),
};

export const WorkoutType = z.enum(['styrke', 'løb', 'cardio', 'mobilitet']);
export type WorkoutType = z.infer<typeof WorkoutType>;

/** Hvor træningen kom fra. 'claude' = logget af Claude via MCP-connectoren (fase 3). */
export const WorkoutSource = z.enum(['app', 'strava', 'claude']);

export const Workout = z.object({
  ...SyncFields,
  /** Sessions-id fra planen (fx "styrke-a", "t1"). Null for en ikke-planlagt træning. */
  planned_session_id: Slug.nullable(),
  /**
   * Planens dag (1–7) for sessionen, så to forekomster af samme session i en uge kan skelnes. Null i ældre
   * træninger; de hører til sessionen, når den kun står én gang i ugen (se shared/schedule.ts).
   */
  planned_day: z.int().min(1).max(7).nullable().default(null),
  plan_version: z.int().min(1).nullable(),
  week_no: z.int().min(1).nullable(),
  date: IsoDate,
  started_at: IsoTimestamp.nullable(),
  finished_at: IsoTimestamp.nullable(),
  type: WorkoutType,
  rpe: Rpe.nullable(),
  note: z.string().nullable(),
  // Fase 5: smerte under træningen ligger i pain_scores (pr. monitor), ikke her.
  source: WorkoutSource,
  external_id: z.string().nullable(),
  // Løb og cardio
  distance_km: z.number().nonnegative().nullable(),
  duration_sec: z.int().nonnegative().nullable(),
  avg_hr: z.int().min(30).max(250).nullable(),
  /** Sport for en træning uden for planen, fx "Padel". Null for planens sessioner. */
  activity: z.string().trim().min(1).max(40).nullable().default(null),
  /** Sat når en planlagt session er markeret som sprunget over. */
  skipped_at: IsoTimestamp.nullable().default(null),
  /** Kort årsag til at sessionen blev sprunget over, fx "Lyske/smerte". */
  skip_reason: z.string().trim().min(1).max(60).nullable().default(null),
  /**
   * Dagens opsætning ud over planen som JSON: øvelsernes rækkefølge og fjernede planlagte sæt,
   * fx {"order":["s2","s1"],"removed":{"rdl":[3]}}. Null = som planen. Se src/logic/layout.ts.
   */
  layout: z.string().max(4000).nullable().default(null),
  /**
   * COROS-aktiviteten (labelId) et løb fra uret er logget fra, så samme løb aldrig logges to gange (unik pr. atlet).
   * Sættes kun af Worker'en (log_lob); sync ignorerer værdien fra appen og bevarer den gemte.
   */
  coros_activity_id: z.string().trim().min(1).max(40).nullable().default(null),
});
export type Workout = z.infer<typeof Workout>;

export const SetLog = z.object({
  ...SyncFields,
  workout_uuid: z.uuid(),
  exercise_id: Slug,
  set_no: z.int().min(1),
  side: Side.nullable(),
  weight_kg: z.number().nonnegative().nullable(),
  reps: z.int().nonnegative().nullable(),
  seconds: z.int().nonnegative().nullable(),
  rpe: Rpe.nullable(),
  done: z.boolean(),
});
export type SetLog = z.infer<typeof SetLog>;

/** Note og RPE pr. øvelse pr. træning. */
export const ExerciseNote = z.object({
  ...SyncFields,
  workout_uuid: z.uuid(),
  exercise_id: Slug,
  note: z.string().nullable(),
  rpe: Rpe.nullable(),
  /** Hvilken mulighed der blev taget, når øvelsen hedder "X eller Y" (se shared/choices.ts). Null = ikke valgt. */
  variant: z.string().trim().min(1).max(60).nullable().default(null),
});
export type ExerciseNote = z.infer<typeof ExerciseNote>;

/**
 * Smertescore 0–10 for én monitor (fx "Venstre lyske"): under en træning (kind 'under',
 * knyttet til træningen) eller morgenen efter (kind 'morgen', dateret morgenen).
 */
export const PainScore = z.object({
  ...SyncFields,
  monitor_id: z.int().min(1),
  workout_uuid: z.uuid().nullable(),
  date: IsoDate,
  kind: z.enum(['under', 'morgen']),
  score: Score,
});
export type PainScore = z.infer<typeof PainScore>;

/** En måling i en mobilitetstest: højre og venstre for tests pr. side, ellers value. */
export const MobilityMeasurement = z.object({
  ...SyncFields,
  test_id: z.int().min(1),
  date: IsoDate,
  value_right: z.number().min(-1000).max(10000).nullable().default(null),
  value_left: z.number().min(-1000).max(10000).nullable().default(null),
  value: z.number().min(-1000).max(10000).nullable().default(null),
  note: z.string().nullable(),
});
export type MobilityMeasurement = z.infer<typeof MobilityMeasurement>;

export const MobilityCheck = z.object({
  ...SyncFields,
  workout_uuid: z.uuid(),
  item_id: Slug,
  done: z.boolean(),
});
export type MobilityCheck = z.infer<typeof MobilityCheck>;

/**
 * Et punkt i mobilitetsblokken krydset af i en runde (morgen/aften) på en dato. Bruges når planens
 * mobility.schedule er sat; ellers ligger afkrydsningerne i mobility_checks under en træning.
 */
export const MobilityRoundCheck = z.object({
  ...SyncFields,
  date: IsoDate,
  round: MobilityRound,
  item_id: Slug,
  done: z.boolean(),
});
export type MobilityRoundCheck = z.infer<typeof MobilityRoundCheck>;

/** En planlagt session flyttet til en anden dag i samme uge. Tombstone = tilbage til planens dag. */
export const ScheduleOverride = z.object({
  ...SyncFields,
  week_no: z.int().min(1),
  session_id: Slug,
  /** 1 = mandag … 7 = søndag. */
  day: z.int().min(1).max(7),
  /** Planens dag for den flyttede forekomst, når sessionen står flere gange i ugen. Null i ældre flytninger. */
  planned_day: z.int().min(1).max(7).nullable().default(null),
});
export type ScheduleOverride = z.infer<typeof ScheduleOverride>;

/** Note fra Claude (træneren), knyttet til en uge, en session i en uge eller ingen af delene. */
export const CoachNote = z.object({
  ...SyncFields,
  created_at: IsoTimestamp,
  week_no: z.int().min(1).nullable(),
  /** Planens session-id. Kun sammen med week_no. */
  session_id: Slug.nullable(),
  text: z.string().trim().min(1).max(2000),
  /** Sat når noten er lukket i appen. */
  dismissed_at: IsoTimestamp.nullable().default(null),
});
export type CoachNote = z.infer<typeof CoachNote>;

/** Synkroniserede tabeller og deres skemaer. Fase 2–4 tilføjer, men ændrer ikke. */
export const SyncTables = {
  workouts: Workout,
  set_logs: SetLog,
  exercise_notes: ExerciseNote,
  pain_scores: PainScore,
  mobility_measurements: MobilityMeasurement,
  mobility_checks: MobilityCheck,
  schedule_overrides: ScheduleOverride,
  coach_notes: CoachNote,
  mobility_round_checks: MobilityRoundCheck,
  // Fase 6: mål, milepæle og målinger (skemaerne står i goals.schema.ts).
  goals: GoalRecord,
  goal_milestones: MilestoneRecord,
  metric_snapshots: SnapshotRecord,
} as const;
export type SyncTable = keyof typeof SyncTables;

// SYNC_TABLES (uden zod, til frontenden) skal indeholde præcis de samme tabeller.
type _SameTables = [SyncTable] extends [(typeof SYNC_TABLES)[number]]
  ? [(typeof SYNC_TABLES)[number]] extends [SyncTable]
    ? true
    : never
  : never;
export const _syncTablesMatch: _SameTables = true;

export const PlanVersionSource = z.enum(['seed', 'manual', 'claude']);

export const PlanVersionMeta = z.object({
  id: z.int(),
  version: z.int().min(1),
  created_at: IsoTimestamp,
  source: PlanVersionSource,
  note: z.string().nullable(),
  based_on_version: z.int().nullable(),
  is_active: z.boolean(),
});
export type PlanVersionMeta = z.infer<typeof PlanVersionMeta>;
