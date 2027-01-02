// Fase 6, milepæl 2: fremdrift (shared/progress.ts). Ren logik med håndlavede data.
import { describe, expect, it } from 'vitest';
import type { Goal, GoalMilestone, MetricSnapshot } from '../shared/goals';
import type { Plan } from '../shared/plan.schema';
import {
  addDays,
  goalDetail,
  goalOverview,
  goalProgress,
  isoWeek,
  kmRamp,
  metricSeries,
  mondayOf,
  painNow,
  planBlocks,
  plannedKm,
  progressSeries,
  project,
  type ProgressData,
} from '../shared/progress';
import type { PainScore, SetLog, Workout } from '../shared/records.schema';

const TODAY = '2026-12-21'; // mandag
const T = '2026-12-01T00:00:00.000Z';
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const base = { created_at: T, updated_at: T, deleted_at: null };

function workout(date: string, extra: Partial<Workout> = {}): Workout {
  return {
    ...base,
    uuid: id(),
    planned_session_id: null,
    planned_day: null,
    plan_version: null,
    week_no: null,
    date,
    started_at: null,
    finished_at: `${date}T18:00:00.000Z`,
    type: 'løb',
    rpe: null,
    note: null,
    source: 'app',
    external_id: null,
    distance_km: null,
    duration_sec: null,
    avg_hr: null,
    activity: null,
    skipped_at: null,
    skip_reason: null,
    coros_activity_id: null,
    ...extra,
  } as Workout;
}
const run = (date: string, km: number, extra: Partial<Workout> = {}) => workout(date, { distance_km: km, duration_sec: Math.round(km * 330), ...extra });

const snap = (date: string, key: string, value: number, source: MetricSnapshot['source'] = 'coros'): MetricSnapshot =>
  ({ ...base, uuid: id(), date, metric_key: key, value, unit: '', source, meta_json: null }) as MetricSnapshot;

function goal(extra: Partial<Goal> = {}): Goal {
  return {
    ...base,
    uuid: id(),
    title: 'Mål',
    kind: 'løb',
    exercise_id: null,
    parent_uuid: null,
    priority: 'A',
    target_date: '2027-04-03',
    metric_key: 'prognose_halvmaraton_sek',
    target_value: 6300,
    target_tolerance: null,
    unit: 'sek',
    direction: 'min',
    baseline_value: null,
    baseline_date: null,
    status: 'aktiv',
    note: null,
    source: 'claude',
    ...extra,
  };
}

function data(extra: Partial<ProgressData> = {}): ProgressData {
  return {
    today: TODAY,
    workouts: [],
    sets: [],
    painScores: [],
    monitors: [{ id: 1, label: 'Venstre lyske', active: true }],
    mobilityTests: [],
    measurements: [],
    snapshots: [],
    goals: [],
    milestones: [],
    plan: null,
    overrides: [],
    ...extra,
  };
}

describe('datoer', () => {
  it('mandag og ISO-uge', () => {
    expect(mondayOf('2026-12-27')).toBe('2026-12-21');
    expect(isoWeek('2026-12-21')).toBe(52);
    expect(isoWeek('2027-01-04')).toBe(1);
    expect(isoWeek('2026-12-31')).toBe(53);
  });
});

describe('projektion', () => {
  const c = { direction: 'min' as const, target: 6300 };

  it('kræver mindst 4 punkter i de seneste 6 uger og siger hvorfor', () => {
    const p = project(
      [
        { date: '2026-10-01', value: 6600 }, // uden for vinduet
        { date: '2026-11-20', value: 6500 },
        { date: '2026-12-01', value: 6480 },
        { date: '2026-12-15', value: 6450 },
      ],
      TODAY,
      '2027-04-03',
      c,
    );
    expect(p.state).toBe('for lidt data');
    expect(p.points).toHaveLength(3);
    expect(p.reason).toMatch(/3 målinger de seneste 6 uger; tendensen kræver mindst 4/);
    expect(p.projected).toBeNull();
  });

  it('fremskriver en kendt lineær serie til måldatoen', () => {
    // −3 sek pr. uge fra 6500 den 16. nov.
    const series = [0, 1, 2, 3, 4, 5].map((w) => ({ date: addDays('2026-11-16', 7 * w), value: 6500 - 3 * w }));
    const p = project(series, TODAY, '2027-04-03', c);
    expect(p.perWeek).toBeCloseTo(-3, 6);
    // 3. apr ligger 138 dage efter 16. nov: 6500 − 3 × 138/7 ≈ 6441, mere end 2 % fra 6300
    expect(p.projected).toBeCloseTo(6500 - (3 * 138) / 7, 2);
    expect(p.state).toBe('bagud');
    expect(p.from).toBe('2026-11-16');
    expect(p.to).toBe(TODAY);
    expect(p.reason).toBe('Tendens over 6 målinger, 16. nov – 21. dec');
  });

  it('på sporet, tæt på og opnået', () => {
    const fall = (perWeek: number) => [0, 1, 2, 3].map((w) => ({ date: addDays('2026-11-30', 7 * w), value: 6500 - perWeek * w }));
    expect(project(fall(20), TODAY, '2027-04-03', c).state).toBe('på sporet');
    // Mangler lidt: 6500 − 9 × (124/7) ≈ 6340, inden for 2 % af 6300.
    expect(project(fall(9), TODAY, '2027-04-03', c).state).toBe('tæt på');
    expect(project([...fall(9), { date: TODAY, value: 6290 }], TODAY, '2027-04-03', c).state).toBe('opnået');
  });

  it('hold-mål: inden for tolerancen på måldatoen', () => {
    const flat = [0, 1, 2, 3].map((w) => ({ date: addDays('2026-11-30', 7 * w), value: 80.2 + (w % 2) * 0.2 }));
    expect(project(flat, TODAY, '2027-03-01', { direction: 'hold', target: 80, tolerance: 1 }).state).toBe('på sporet');
    // hold-mål er aldrig "opnået" før datoen
    expect(project(flat, TODAY, '2027-03-01', { direction: 'hold', target: 80.2, tolerance: 1 }).state).toBe('på sporet');
  });

  it('interpolerer ikke over huller: kun dage med målinger er punkter', () => {
    const d = data({ snapshots: [snap('2026-12-01', 'vo2max', 50), snap('2026-12-20', 'vo2max', 52)] });
    expect(metricSeries(d, 'vo2max').points.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-20']);
  });
});

describe('vægt', () => {
  it('7-dages snit kun på vejedage, og manuel vinder over COROS samme dag', () => {
    const d = data({
      snapshots: [
        snap('2026-12-01', 'kropsvaegt_kg', 81),
        snap('2026-12-03', 'kropsvaegt_kg', 80.4, 'manuel'),
        snap('2026-12-03', 'kropsvaegt_kg', 80.9, 'coros'),
        snap('2026-12-07', 'kropsvaegt_kg', 80),
        // hul fra 8. til 19.
        snap('2026-12-20', 'kropsvaegt_kg', 79.5, 'manuel'),
      ],
    });
    const avg = metricSeries(d, 'kropsvaegt_7d_snit').points;
    expect(avg.map((p) => [p.date, p.value])).toEqual([
      ['2026-12-01', 81],
      ['2026-12-03', 80.7], // (81 + 80,4) / 2
      ['2026-12-07', 80.47], // 1., 3. og 7. (dag D−6 til D)
      ['2026-12-20', 79.5], // ingen andre inden for 7 dage
    ]);
    const raw = metricSeries(d, 'kropsvaegt_kg');
    expect(raw.points).toHaveLength(5);
    expect(raw.conflicts).toEqual([{ date: '2026-12-03', text: '80,9 kg (COROS) og 80,4 kg (manuel). Den manuelle bruges i beregningen' }]);
    expect(progressSeries(d, 'kropsvaegt_kg')).toEqual(avg);
  });

  it('viser den krævede takt og en neutral note over 0,5 kg/uge', () => {
    const snaps = [0, 2, 4, 6].map((i) => snap(addDays('2026-12-14', i), 'kropsvaegt_kg', 82));
    const fast = goal({ kind: 'vægt', metric_key: 'kropsvaegt_kg', unit: 'kg', target_value: 76, direction: 'min', target_date: '2027-02-01' });
    const p = goalProgress(data({ snapshots: snaps, goals: [fast] }), fast);
    expect(p.requiredPerWeek).toBeLessThan(-0.5);
    expect(p.notes).toContain('Det er en hurtig takt ved siden af løbetræning');
    const slow = { ...fast, target_value: 80 };
    expect(goalProgress(data({ snapshots: snaps, goals: [slow] }), slow).notes).not.toContain('Det er en hurtig takt ved siden af løbetræning');
  });
});

describe('styrke', () => {
  const sets = (w: Workout, exercise: string, rows: [number, number, number?][]): SetLog[] =>
    rows.map(([kg, reps, rpe], i) => ({ ...base, uuid: id(), workout_uuid: w.uuid, exercise_id: exercise, set_no: i + 1, side: null, weight_kg: kg, reps, seconds: null, rpe: rpe ?? null, done: true }));

  it('e1RM og topsæt kun fra målets øvelse', () => {
    const a = workout('2026-12-10', { type: 'styrke' });
    const b = workout('2026-12-17', { type: 'styrke' });
    const d = data({
      workouts: [a, b],
      sets: [...sets(a, 'hip-thrust', [[100, 8, 7], [110, 5, 8]]), ...sets(a, 'rdl', [[140, 5]]), ...sets(b, 'rdl', [[150, 3]])],
    });
    expect(metricSeries(d, 'e1rm:hip-thrust').points).toEqual([{ date: '2026-12-10', value: 128.3, source: 'traeningsnav', detail: '110 kg × 5', rpe: 8 }]);
    expect(metricSeries(d, 'topsaet_kg:hip-thrust').points.map((p) => p.value)).toEqual([110]);
    expect(metricSeries(d, 'e1rm:rdl').points.map((p) => p.date)).toEqual(['2026-12-10', '2026-12-17']);
  });

  it('siger det, når øvelsen ikke er i den aktive plan', () => {
    const plan = { exercises: [{ id: 'rdl' }], weeks: [], sessions: [] } as unknown as Plan;
    const g = goal({ kind: 'styrke', exercise_id: 'hip-thrust', metric_key: 'e1rm:hip-thrust', unit: 'kg', target_value: 140, direction: 'max' });
    expect(goalProgress(data({ plan, goals: [g] }), g).notes).toContain('Øvelsen er ikke i den aktive plan');
  });
});

describe('km-rampe', () => {
  const week = (weekNo: number, startDate: string, kmLabel: string, phase = 'Opbygning') => ({ weekNo, startDate, phase, kmLabel, sessions: [] });
  const plan = {
    exercises: [],
    sessions: [],
    weeks: [week(1, '2026-11-30', '20'), week(2, '2026-12-07', '22'), week(3, '2026-12-14', '24'), week(4, '2026-12-21', '16', 'Aflastning'), week(5, '2026-12-28', '~26')],
  } as unknown as Plan;

  it('flager uger over +10 % af forrige uges faktiske km og lette uger', () => {
    const d = data({
      plan,
      workouts: [run('2026-12-01', 10), run('2026-12-04', 10), run('2026-12-08', 12), run('2026-12-11', 10), run('2026-12-15', 14), run('2026-12-18', 14)],
    });
    const r = kmRamp(d, '2026-11-30', '2027-01-03');
    expect(r.map((w) => [w.planned, w.actual, w.ceiling, w.over, w.light])).toEqual([
      [20, 20, null, false, false],
      [22, 22, 22, false, false],
      [24, 28, 24.2, true, false],
      [16, 0, 30.8, false, true],
      [26, null, null, false, false],
    ]);
    expect(r[0].isoWeek).toBe(49);
    expect(plannedKm(plan.weeks[4], plan)).toBe(26);
  });

  it('markerer mulige dubletter mellem uret og appen', () => {
    const d = data({ workouts: [run('2026-12-15', 8, { coros_activity_id: '1' }), run('2026-12-15', 8)] });
    const s = metricSeries(d, 'km_uge');
    expect(s.points.at(-2)).toMatchObject({ date: '2026-12-14', value: 16, detail: '8 km fra uret, 8 km logget i appen' });
    expect(s.conflicts[0].text).toMatch(/To løb samme dag: 8 km fra uret og 8 km logget i appen/);
    // Ugen uden løb er et nul-punkt (km er talt), ikke et hul der fyldes.
    expect(s.points.at(-1)).toMatchObject({ date: '2026-12-21', value: 0 });
  });
});

describe('løbsmål', () => {
  it('den faktiske tid kommer fra løbet med COROS-aktivitet på løbsdagen', () => {
    const g = goal({ target_date: '2026-12-13' });
    const ms: GoalMilestone = { ...base, uuid: id(), goal_uuid: g.uuid, date: '2026-12-13', end_date: null, kind: 'løb', title: 'Løbet', criteria: null, outcome: null, decided_at: null, source: 'claude' };
    const d = data({
      goals: [g],
      milestones: [ms],
      workouts: [run('2026-12-13', 21.1, { duration_sec: 6350 }), run('2026-12-13', 21.2, { duration_sec: 6290, coros_activity_id: '99' })],
    });
    expect(goalProgress(d, g).raceResult).toEqual({ date: '2026-12-13', durationSec: 6290, distanceKm: 21.2 });
    expect(metricSeries(d, 'loebstid_sek', { goal: g.uuid }).points.map((p) => p.value)).toEqual([6290]);
  });

  it('uden COROS er løbstiden dagens længste loggede løb, ikke opvarmningen', () => {
    const g = goal({ target_date: '2026-12-13' });
    const ms: GoalMilestone = { ...base, uuid: id(), goal_uuid: g.uuid, date: '2026-12-13', end_date: null, kind: 'løb', title: 'Løbet', criteria: null, outcome: null, decided_at: null, source: 'app' };
    const workouts = [run('2026-12-13', 1.5, { duration_sec: 600 }), run('2026-12-13', 10, { duration_sec: 3100 })];
    const d = data({ goals: [g], milestones: [ms], workouts, usesCoros: false });
    expect(goalProgress(d, g).raceResult).toEqual({ date: '2026-12-13', durationSec: 3100, distanceKm: 10 });
    expect(metricSeries(d, 'loebstid_sek', { goal: g.uuid }).points).toMatchObject([{ value: 3100, source: 'traeningsnav' }]);
    expect(goalOverview(d).coros).toBeUndefined();
    // Med et ur tæller kun løbet fra uret, som før.
    expect(goalProgress({ ...d, usesCoros: true }, g).raceResult).toBeNull();
  });
});

describe('smerte først', () => {
  const pain = (w: Workout, under: number, morning: number): PainScore[] => [
    { ...base, uuid: id(), monitor_id: 1, workout_uuid: w.uuid, date: w.date, kind: 'under', score: under },
    { ...base, uuid: id(), monitor_id: 1, workout_uuid: w.uuid, date: addDays(w.date, 1), kind: 'morgen', score: morning },
  ];

  it('en gul monitor står øverst med datoen den blev gul', () => {
    const ws = [run('2026-12-14', 8), run('2026-12-18', 8), run('2026-12-20', 6)];
    const d = data({ workouts: ws, painScores: [...pain(ws[0], 1, 1), ...pain(ws[1], 4, 2), ...pain(ws[2], 2, 3)] });
    // 18. gul, 20. gul igen → rød (to i træk)
    expect(painNow(d)).toEqual([{ monitorId: 1, label: 'Venstre lyske', light: 'rød', since: '2026-12-18' }]);
    const g = goal();
    const o = goalOverview({ ...d, goals: [g] });
    expect(o.pain[0].since).toBe('2026-12-18');
    expect(o.next?.goal.uuid).toBe(g.uuid);
  });

  it('grøn eller ingen scorer giver ingen advarsel', () => {
    const ws = [run('2026-12-14', 8)];
    expect(painNow(data({ workouts: ws, painScores: pain(ws[0], 1, 1) }))).toEqual([]);
    expect(painNow(data())).toEqual([]);
  });

  it('andel grønne sessioner over 4 uger', () => {
    const ws = [run('2026-12-01', 5), run('2026-12-08', 5), run('2026-12-15', 5), run('2026-12-17', 5)];
    const d = data({ workouts: ws, painScores: [...pain(ws[0], 1, 1), ...pain(ws[1], 4, 1), ...pain(ws[2], 1, 1), ...pain(ws[3], 1, 1)] });
    const s = metricSeries(d, 'smerte_groen_andel:1').points;
    expect(s.at(-1)).toMatchObject({ date: TODAY, value: 0.75, detail: '3 af 4 sessioner grønne (4 uger)' });
  });
});

describe('oversigt', () => {
  it('sorterer aktive mål efter prioritet, viser COROS-alder og kommende milepæle', () => {
    const a = goal({ priority: 'A' });
    const b = goal({ priority: 'B', target_date: '2027-01-15' });
    const done = goal({ priority: 'A', status: 'opnået', target_date: '2026-10-01' });
    const proces = goal({ kind: 'proces', parent_uuid: a.uuid, metric_key: 'gennemfoert_andel', unit: 'andel', target_value: 0.8, direction: 'max' });
    const ms: GoalMilestone = { ...base, uuid: id(), goal_uuid: null, date: '2026-12-26', end_date: '2027-01-02', kind: 'blokering', title: 'Jul', criteria: null, outcome: null, decided_at: null, source: 'app' };
    const o = goalOverview(data({ goals: [b, a, done, proces], milestones: [ms], snapshots: [snap('2026-12-05', 'vo2max', 51)] }));
    expect(o.active.map((s) => s.goal.uuid)).toEqual([a.uuid, b.uuid]);
    expect(o.closed.map((s) => s.goal.uuid)).toEqual([done.uuid]);
    expect(o.coros).toEqual({ date: '2026-12-05', ageDays: 16, stale: true });
    expect(o.upcoming).toHaveLength(1);
    const detail = goalDetail(data({ goals: [a, proces] }), a.uuid)!;
    expect(detail.processGoals.map((s) => s.goal.uuid)).toEqual([proces.uuid]);
    expect(detail.ramp).not.toBeNull();
  });

  it('samler planversioner til blokke', () => {
    expect(
      planBlocks([
        { version: 1, title: '5 km', start: '2026-09-28', end: '2026-12-31', goalUuid: null, active: false },
        { version: 2, title: '5 km', start: '2026-09-28', end: '2027-01-03', goalUuid: 'g', active: true },
        { version: 3, title: 'Halvmaraton', start: '2027-01-04', end: '2027-04-04', goalUuid: null, active: false },
      ]),
    ).toEqual([
      { version: 2, title: '5 km', start: '2026-09-28', end: '2027-01-03', goalUuid: 'g', active: true },
      { version: 3, title: 'Halvmaraton', start: '2027-01-04', end: '2027-04-04', goalUuid: null, active: false },
    ]);
  });

  it('lader en ny plan afløse den gamle, så blokkene ikke overlapper', () => {
    const v = (version: number, title: string, start: string, end: string, active = false) => ({ version, title, start, end, goalUuid: null, active });
    const short = (blocks: ReturnType<typeof planBlocks>) => blocks.map((b) => [b.version, b.start, b.end]);
    expect(
      short(
        planBlocks([
          v(4, 'Træningsplan', '2026-09-28', '2026-12-31'),
          v(5, 'Bækken, første udgave', '2026-10-26', '2026-12-20'),
          v(22, 'Bækken', '2026-10-19', '2026-12-20'),
          v(23, 'Mod Prag, første udgave', '2026-12-28', '2027-04-03'),
          v(27, 'Mod Prag', '2026-12-21', '2027-04-03', true),
        ]),
      ),
    ).toEqual([
      [4, '2026-09-28', '2026-10-18'],
      [22, '2026-10-19', '2026-12-20'],
      [27, '2026-12-21', '2027-04-03'],
    ]);
    // Den aktive plan går forud for en nyere, der ikke er i brug.
    expect(short(planBlocks([v(1, 'A', '2026-10-05', '2026-12-20', true), v(2, 'B', '2026-11-02', '2027-01-31')]))).toEqual([[1, '2026-10-05', '2026-12-20']]);
  });
});
