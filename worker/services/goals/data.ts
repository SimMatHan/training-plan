// Samler det fremdriften regnes på (shared/progress.ts) for én atlet fra D1. Alt er pr. atlet.
import type { ProgressData } from '../../../shared/progress';
import type { ExerciseNote, MobilityMeasurement, PainScore, ScheduleOverride, SetLog } from '../../../shared/records.schema';
import { followedExercises, getAthlete, listMobilityTests, listMonitors } from '../athletes';
import { readPainScores, readTable } from '../history';
import { findActivePlan } from '../plan';
import { listWorkouts } from '../workouts';
import { listGoals, listMilestones, listSnapshots } from './records';

export async function loadProgressData(db: D1Database, athleteId: number, today: string): Promise<ProgressData> {
  const [workouts, sets, painScores, monitors, tests, measurements, snapshots, goals, milestones, active, notes, athlete] = await Promise.all([
    listWorkouts(db, athleteId),
    readTable(db, athleteId, 'set_logs', 'deleted_at IS NULL') as Promise<SetLog[]>,
    readPainScores(db, athleteId) as Promise<PainScore[]>,
    listMonitors(db, athleteId),
    listMobilityTests(db, athleteId),
    readTable(db, athleteId, 'mobility_measurements', 'deleted_at IS NULL') as Promise<MobilityMeasurement[]>,
    listSnapshots(db, athleteId),
    listGoals(db, athleteId),
    listMilestones(db, athleteId),
    findActivePlan(db, athleteId),
    readTable(db, athleteId, 'exercise_notes', 'deleted_at IS NULL') as Promise<ExerciseNote[]>,
    getAthlete(db, athleteId),
  ]);
  // Flytninger fra efter den aktive plan begyndte (en tidligere plans "uge 3" har samme nummer).
  const overrides = active
    ? ((await readTable(db, athleteId, 'schedule_overrides', 'deleted_at IS NULL AND updated_at >= ?', active.startedAt)) as ScheduleOverride[])
    : [];
  return {
    today,
    workouts,
    sets,
    painScores,
    monitors: monitors.map((m) => ({ id: m.id, label: m.label, active: m.active, thresholds: m.thresholds })),
    mobilityTests: tests.map((t) => ({ id: t.id, name: t.name, unit: t.unit, per_side: t.per_side })),
    measurements,
    snapshots,
    goals,
    milestones,
    plan: active?.plan ?? null,
    overrides,
    notes,
    followedExercises: followedExercises(athlete),
    usesCoros: athlete.uses_coros === 1,
  };
}
