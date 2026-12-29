// Fremgang i Mål (shared/fremgang.ts): km mod planen, fulgte øvelser og vægt.
import { describe, expect, it } from 'vitest';
import { progressionData } from '../shared/fremgang';
import type { Goal } from '../shared/goals';
import { goalProgress, plannedKm, progressSeries, type ProgressData } from '../shared/progress';
import type { Plan, Week } from '../shared/plan.schema';

const TODAY = '2030-01-08'; // tirsdag; ugen begynder mandag 7. januar
let n = 0;
const run = (date: string, km: number) => ({ uuid: `w${++n}`, type: 'løb', date, distance_km: km, duration_sec: km * 360, started_at: null, finished_at: `${date}T10:00:00Z`, skipped_at: null, deleted_at: null, coros_activity_id: null, week_no: null, planned_session_id: null });
const lift = (date: string, ex: string, kg: number | null, reps: number | null, seconds: number | null = null) => {
  const w = { ...run(date, 0), type: 'styrke', distance_km: null };
  return { w, s: { uuid: `s${++n}`, workout_uuid: w.uuid, exercise_id: ex, set_no: 1, side: null, weight_kg: kg, reps, seconds, rpe: 7, done: true, deleted_at: null } };
};
const week = (startDate: string, weekNo: number, kmLabel: string) => ({ weekNo, startDate, phase: 'Opbygning', kmLabel, sessions: [] });
const exercises = [
  { id: 'hip-thrust', name: 'Hip thrust', kind: 'weight_reps' },
  { id: 'row', name: 'Row', kind: 'weight_reps' },
  { id: 'planke', name: 'Planke', kind: 'time' },
];
const plan = { startDate: '2030-01-07', weeks: [week('2030-01-07', 1, '10 km'), week('2030-01-14', 2, '14 km'), week('2030-01-21', 3, '12 km')], sessions: [], exercises } as unknown as Plan;
const make = (over: object = {}) =>
  ({ today: TODAY, workouts: [], sets: [], painScores: [], monitors: [], mobilityTests: [], measurements: [], snapshots: [], goals: [], milestones: [], plan, overrides: [], ...over }) as unknown as ProgressData;
const goal = (over: object) => ({ uuid: 'g', title: 'Mål', kind: 'løb', priority: 'B', status: 'aktiv', target_date: '2030-03-01', target_tolerance: null, unit: null, exercise_id: null, parent_uuid: null, baseline_value: null, baseline_date: null, deleted_at: null, ...over }) as unknown as Goal;
const kmGoal = goal({ metric_key: 'km_uge', target_value: 10, direction: 'max' });
/** Mandage før denne uge, nyeste sidst. */
const RUNS = [run('2029-11-12', 2), run('2029-11-19', 2), run('2029-11-26', 4), run('2029-12-03', 4), run('2029-12-10', 5), run('2029-12-17', 6), run('2029-12-24', 7), run('2029-12-31', 8)];

describe('km pr. uge', () => {
  it('viser denne og sidste uge mod planen, snit af hele uger og planens top', () => {
    const { km } = progressionData(make({ workouts: [...RUNS, run('2030-01-07', 3)] }));
    expect([km.thisWeek?.actual, km.thisWeek?.planned, km.lastWeek?.actual]).toEqual([3, 10, 8]);
    expect([km.avg, km.avgBefore]).toEqual([6.5, 3]);
    expect([km.peak?.monday, km.peak?.planned]).toEqual(['2030-01-14', 14]);
    expect(km.weeks.at(-1)?.monday).toBe('2030-01-21');
  });
  it('har intet snit, før der er fire hele uger', () => {
    expect(progressionData(make({ workouts: [run('2029-12-31', 8)] })).km.avg).toBeNull();
  });
  it('tæller ikke den igangværende uge som et fald i et mål', () => {
    const data = make({ workouts: RUNS, goals: [kmGoal] });
    expect(progressSeries(data, 'km_uge').at(-1)).toMatchObject({ date: '2029-12-31', value: 8 });
    expect(goalProgress(data, kmGoal).latest?.value).toBe(8);
  });
  it('tæller den igangværende uge med, når målet er nået i den', () => {
    const p = goalProgress(make({ workouts: [...RUNS, run('2030-01-07', 11)], goals: [kmGoal] }), kmGoal);
    expect([p.latest?.value, p.projection?.state]).toEqual([11, 'opnået']);
  });
  it('lægger løbet til i løbsugen, men ikke andre led', () => {
    const km = (kmLabel: string) => plannedKm({ sessions: [], kmLabel } as unknown as Week, plan);
    expect(['9 km + 21,1', '5 + CT', '6 + 6 × 20 sek', '~14', 'Ski'].map(km)).toEqual([30.1, 5, 6, 14, null]);
  });
});

describe('styrke', () => {
  const L = [lift('2029-12-01', 'hip-thrust', 70, 10), lift('2029-12-08', 'hip-thrust', 80, 10), lift('2029-12-02', 'planke', null, null, 30), lift('2029-12-09', 'planke', null, null, 45), lift('2029-12-02', 'row', 20, 10)];
  const logged = { workouts: L.map((x) => x.w), sets: L.map((x) => x.s) };
  it('viser de mest loggede vægtøvelser, når intet er valgt', () => {
    const p = progressionData(make(logged));
    expect([p.chosen, p.exercises.map((e) => e.exerciseId)]).toEqual([false, ['hip-thrust']]);
    expect(p.exercises[0].change).toMatchObject({ measure: 'styrke', first: { kg: 70, reps: 10 }, last: { kg: 80, reps: 10 }, since: '2029-12-01' });
    expect(p.exercises[0].change!.pct).toBeCloseTo(1 / 7, 2);
  });
  it('viser de valgte i rækkefølge, også én gang logget og på tid', () => {
    const p = progressionData(make({ ...logged, followedExercises: ['planke', 'row', 'ukendt'] }));
    expect(p.exercises.map((e) => [e.name, e.times, e.change?.measure ?? null, e.latest?.date ?? null])).toEqual([
      ['Planke', 2, 'tid', '2029-12-09'],
      ['Row', 1, null, '2029-12-02'],
      ['ukendt', 0, null, null],
    ]);
  });
  it('viser målet for øvelsen, også et på tid', () => {
    const g = goal({ kind: 'styrke', exercise_id: 'planke', metric_key: 'max_sek:planke', target_value: 60, direction: 'max' });
    const [e] = progressionData(make({ ...logged, goals: [g] })).exercises;
    expect([e.exerciseId, e.goal?.target, e.goal?.progress.latest?.value]).toEqual(['planke', 60, 45]);
  });
});

describe('vægt', () => {
  const w = (date: string, value: number) => ({ uuid: date, date, metric_key: 'kropsvaegt_kg', value, unit: 'kg', source: 'manuel', meta_json: null, deleted_at: null });
  it('er tom uden vejninger', () => {
    expect(progressionData(make()).weight).toEqual({ avg: [], latest: null, body: [], change: null, goal: null });
  });
  it('viser ændringen over ca. fire uger, og kun når der er en vejning så langt tilbage', () => {
    expect(progressionData(make({ snapshots: [w('2029-12-01', 82), w('2030-01-06', 80.5)] })).weight.change).toEqual({ kg: -1.5, since: '2029-12-01' });
    expect(progressionData(make({ snapshots: [w('2029-12-28', 82), w('2030-01-06', 80.5)] })).weight.change).toBeNull();
  });
});
