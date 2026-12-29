// Fase 6, første leverance: migration 0015, metrikregistret og skemaerne for mål, milepæle, målinger og forslag.
// Værdierne her er testdata, ikke rigtige mål.
import { beforeEach, describe, expect, it } from 'vitest';
import { CorosRow, GoalProposalInput, GoalRecord, goalProblems, MilestoneRecord, snapshotProblem, SnapshotRecord, type GoalFields } from '../shared/goals.schema';
import { formatMetric, getMetric, meetsTarget, METRICS, metricKey, parseMetricKey, STORED_METRICS } from '../shared/metrics';
import { createWorld, type World } from './world';

const T = '2026-12-21T10:00:00.000Z';
const u = (n: number) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

// ─── Migration ──────────────────────────────────────────────────────────────

function insertGoal(athleteId: number, uuid: string, fields: Record<string, unknown> = {}) {
  const row = {
    uuid,
    athlete_id: athleteId,
    title: 'Testmål',
    kind: 'løb',
    exercise_id: null,
    priority: 'A',
    target_date: '2027-04-03',
    metric_key: 'prognose_halvmaraton_sek',
    target_value: 6000,
    unit: 'sek',
    direction: 'min',
    status: 'aktiv',
    source: 'app',
    created_at: T,
    updated_at: T,
    server_updated_at: T,
    ...fields,
  };
  const cols = Object.keys(row);
  return w.db
    .prepare(`INSERT INTO goals (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(...Object.values(row))
    .run();
}

function insertSnapshot(athleteId: number, uuid: string, source = 'coros', date = '2026-12-19') {
  return w.db
    .prepare(
      'INSERT INTO metric_snapshots (uuid, athlete_id, date, metric_key, value, unit, source, created_at, updated_at, server_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(uuid, athleteId, date, 'vo2max', 52, 'ml/kg/min', source, T, T, T)
    .run();
}

function insertRun(athleteId: number, uuid: string, corosId: string, deleted: string | null = null) {
  return w.db
    .prepare(
      "INSERT INTO workouts (uuid, date, type, source, updated_at, deleted_at, server_updated_at, athlete_id, coros_activity_id, distance_km, duration_sec) VALUES (?, '2026-12-20', 'løb', 'claude', ?, ?, ?, ?, ?, 10, 3000)",
    )
    .bind(uuid, T, deleted, T, athleteId, corosId)
    .run();
}

describe('migration 0015', () => {
  it('opretter tabellerne og de nye kolonner uden at røre eksisterende data', async () => {
    for (const t of ['goals', 'goal_milestones', 'goal_proposals', 'metric_snapshots'])
      expect(await w.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?").bind(t).first('n')).toBe(1);
    const athlete = await w.db.prepare('SELECT cal_show_goals, cal_show_milestones FROM athletes WHERE id = ?').bind(w.simon.athleteId).first();
    expect(athlete).toEqual({ cal_show_goals: 1, cal_show_milestones: 1 });
    expect(await w.db.prepare('SELECT goal_uuid FROM plan_versions WHERE athlete_id = ? AND is_active = 1').bind(w.simon.athleteId).first('goal_uuid')).toBeNull();
  });

  it('afviser mål der ikke hænger sammen', async () => {
    await expect(insertGoal(w.simon.athleteId, u(1))).resolves.toBeDefined();
    await expect(insertGoal(w.simon.athleteId, u(2), { kind: 'styrke' })).rejects.toThrow(/CHECK/); // styrke uden øvelse
    await expect(insertGoal(w.simon.athleteId, u(3), { target_value: null })).rejects.toThrow(/CHECK/); // metrik uden målværdi
    await expect(insertGoal(w.simon.athleteId, u(4), { direction: 'hold' })).rejects.toThrow(/CHECK/); // hold uden tolerance
    await expect(insertGoal(w.simon.athleteId, u(5), { status: 'færdig' })).rejects.toThrow(/CHECK/);
    await expect(insertGoal(w.simon.athleteId, u(6), { metric_key: null, target_value: null, direction: null, unit: null })).resolves.toBeDefined(); // uden tal
  });

  it('én måling pr. atlet, dato, metrik og kilde', async () => {
    await insertSnapshot(w.simon.athleteId, u(10));
    await expect(insertSnapshot(w.simon.athleteId, u(11))).rejects.toThrow(/UNIQUE/);
    await expect(insertSnapshot(w.simon.athleteId, u(12), 'manuel')).resolves.toBeDefined();
    await expect(insertSnapshot(w.simon.athleteId, u(13), 'coros_fit')).resolves.toBeDefined(); // fase 4 uden migration
    await expect(insertSnapshot(w.karo.athleteId, u(14))).resolves.toBeDefined();
  });

  it('samme COROS-aktivitet kun én gang pr. atlet, og en slettet træning blokerer ikke', async () => {
    await insertRun(w.simon.athleteId, u(20), '476512');
    await expect(insertRun(w.simon.athleteId, u(21), '476512')).rejects.toThrow(/UNIQUE/);
    await expect(insertRun(w.karo.athleteId, u(22), '476512')).resolves.toBeDefined();
    await insertRun(w.simon.athleteId, u(23), '999', T);
    await expect(insertRun(w.simon.athleteId, u(24), '999')).resolves.toBeDefined();
  });

  it('milepælens slutdato kan ikke ligge før startdatoen', async () => {
    const insert = (uuid: string, end: string) =>
      w.db
        .prepare(
          "INSERT INTO goal_milestones (uuid, athlete_id, date, end_date, kind, title, source, created_at, updated_at, server_updated_at) VALUES (?, ?, '2027-02-06', ?, 'blokering', 'Skiuge', 'app', ?, ?, ?)",
        )
        .bind(uuid, w.simon.athleteId, end, T, T, T)
        .run();
    await expect(insert(u(30), '2027-02-13')).resolves.toBeDefined();
    await expect(insert(u(31), '2027-02-01')).rejects.toThrow(/CHECK/);
  });
});

// ─── Metrikregistret ────────────────────────────────────────────────────────

describe('metrikregistret', () => {
  it('har hver nøgle én gang, og alle gemte har et interval', () => {
    expect(new Set(METRICS.map((m) => m.key)).size).toBe(METRICS.length);
    for (const m of STORED_METRICS) expect(m.range, m.key).toBeDefined();
    for (const m of METRICS.filter((x) => !x.stored)) expect(m.range, m.key).toBeUndefined();
  });

  it('har præcis fasens metrikker, med de rigtige gemt', () => {
    expect(STORED_METRICS.map((m) => m.key).sort()).toEqual(
      [
        'fedtprocent_pct', 'muskelmasse_kg', 'vo2max', 'prognose_5km_sek', 'prognose_10km_sek', 'prognose_halvmaraton_sek', 'prognose_maraton_sek', 'taerskeltempo_sek_km', 'taerskelpuls',
        'hvilepuls', 'hrv_nat', 'soevn_min', 'kropsvaegt_kg', 'traeningsbelastning_7d', 'belastningsratio', 'soevn_score', 'restitution_pct',
      ].sort(),
    );
    expect(METRICS.filter((m) => !m.stored).map((m) => m.key).sort()).toEqual(
      ['kropsvaegt_7d_snit', 'loebstid_sek', 'topsaet_kg', 'max_reps', 'max_sek', 'km_uge', 'langtur_km', 'e1rm', 'mobilitet_diff', 'smerte_groen_andel', 'gennemfoert_andel'].sort(),
    );
  });

  it('læser nøgler med og uden parameter', () => {
    expect(parseMetricKey('vo2max')).toMatchObject({ def: { key: 'vo2max' }, param: null });
    expect(parseMetricKey('e1rm:bulgarian-split-squat')).toMatchObject({ def: { key: 'e1rm' }, param: 'bulgarian-split-squat' });
    expect(parseMetricKey('smerte_groen_andel:3')).toMatchObject({ param: 3 });
    for (const bad of ['e1rm', 'vo2max:1', 'e1rm:Hip Thrust', 'smerte_groen_andel:abc', 'mobilitet_diff:0', 'ukendt', ''])
      expect(parseMetricKey(bad), bad).toBeNull();
    expect(metricKey('e1rm', 'hip-thrust')).toBe('e1rm:hip-thrust');
    expect(getMetric('max_reps:chins')?.name).toBe('Flest reps');
  });

  it('formatterer på dansk', () => {
    expect(formatMetric('prognose_halvmaraton_sek', 6270)).toBe('1:44:30');
    expect(formatMetric('taerskeltempo_sek_km', 292)).toBe('4:52/km');
    expect(formatMetric('kropsvaegt_kg', 79.45)).toBe('79,5 kg');
    expect(formatMetric('vo2max', 52)).toBe('52 ml/kg/min');
    expect(formatMetric('smerte_groen_andel:1', 0.857)).toBe('86 %');
    expect(formatMetric('soevn_min', 445)).toBe('7 t 25 min');
    expect(formatMetric('hvilepuls', 47.6)).toBe('48 bpm');
    expect(formatMetric('belastningsratio', 1.234)).toBe('1,23');
  });

  it('afgør om en værdi opfylder målet', () => {
    expect(meetsTarget('min', 6250, 6300)).toBe(true);
    expect(meetsTarget('min', 6310, 6300)).toBe(false);
    expect(meetsTarget('max', 120, 120)).toBe(true);
    expect(meetsTarget('hold', 80.9, 80, 1)).toBe(true);
    expect(meetsTarget('hold', 81.2, 80, 1)).toBe(false);
  });
});

// ─── Skemaer ────────────────────────────────────────────────────────────────

const base: GoalFields = {
  kind: 'løb',
  exercise_id: null,
  parent_uuid: null,
  metric_key: 'prognose_halvmaraton_sek',
  target_value: 6000,
  target_tolerance: null,
  direction: 'min',
  unit: 'sek',
  baseline_value: null,
  baseline_date: null,
  target_date: '2027-04-03',
};

describe('regler for et mål', () => {
  it('godtager de tre hovedtyper og et procesmål', () => {
    expect(goalProblems(base)).toEqual([]);
    expect(goalProblems({ ...base, kind: 'styrke', exercise_id: 'hip-thrust', metric_key: 'e1rm:hip-thrust', target_value: 120, direction: 'max', unit: 'kg' })).toEqual([]);
    expect(goalProblems({ ...base, kind: 'vægt', metric_key: 'kropsvaegt_7d_snit', target_value: 80, direction: 'hold', target_tolerance: 1, unit: 'kg' })).toEqual([]);
    expect(goalProblems({ ...base, kind: 'proces', parent_uuid: u(1), metric_key: 'smerte_groen_andel:1', target_value: 0.85, direction: 'max', unit: 'andel' })).toEqual([]);
    expect(goalProblems({ ...base, metric_key: null, target_value: null, direction: null, unit: null })).toEqual([]);
  });

  it('afviser det der ikke hænger sammen', () => {
    const problems = (g: Partial<GoalFields>) => goalProblems({ ...base, ...g }).join(' ');
    expect(problems({ direction: 'max' })).toMatch(/lavere er bedre/);
    expect(problems({ unit: 'min' })).toMatch(/Enheden/);
    expect(problems({ kind: 'styrke', exercise_id: 'rdl', metric_key: 'e1rm:hip-thrust', direction: 'max', unit: 'kg' })).toMatch(/gælder hip-thrust/);
    expect(problems({ kind: 'vægt', metric_key: 'kropsvaegt_kg', direction: 'hold', unit: 'kg' })).toMatch(/tolerance/);
    expect(problems({ kind: 'vægt' })).toMatch(/kan ikke være kriterium/);
    expect(problems({ kind: 'proces', metric_key: null, target_value: null, direction: null })).toMatch(/procesmål skal have en metrik/);
    expect(problems({ parent_uuid: u(1) })).toMatch(/Kun procesmål/);
    expect(problems({ baseline_value: 6600 })).toMatch(/Baseline/);
  });

  it('en hel post valideres med de samme regler', () => {
    const goal = { uuid: u(1), created_at: T, updated_at: T, title: 'Test', priority: 'A', status: 'aktiv', source: 'claude', note: null, ...base };
    expect(GoalRecord.safeParse(goal).success).toBe(true);
    expect(GoalRecord.safeParse({ ...goal, direction: 'max' }).success).toBe(false);
    expect(GoalRecord.safeParse({ ...goal, metric_key: 'prognose_9km' }).success).toBe(false);
  });

  it('milepæle', () => {
    const m = { uuid: u(2), created_at: T, updated_at: T, goal_uuid: null, date: '2027-02-06', end_date: '2027-02-13', kind: 'blokering', title: 'Skiuge', source: 'app' };
    expect(MilestoneRecord.safeParse(m).success).toBe(true);
    expect(MilestoneRecord.safeParse({ ...m, end_date: '2027-02-01' }).success).toBe(false);
    expect(MilestoneRecord.safeParse({ ...m, kind: 'ferie' }).success).toBe(false);
  });
});

describe('målinger', () => {
  it('gemmer kun gemte metrikker i registrets enhed og interval', () => {
    expect(snapshotProblem({ metricKey: 'vo2max', value: 52, unit: 'ml/kg/min', date: '2026-12-20' }, '2026-12-21')).toBeNull();
    expect(snapshotProblem({ metricKey: 'vo2', value: 52, unit: 'ml/kg/min' })).toMatch(/Ukendt metrik/);
    expect(snapshotProblem({ metricKey: 'km_uge', value: 30, unit: 'km' })).toMatch(/beregnes af Træningsnav/);
    expect(snapshotProblem({ metricKey: 'e1rm:rdl', value: 90, unit: 'kg' })).toMatch(/beregnes/);
    expect(snapshotProblem({ metricKey: 'prognose_halvmaraton_sek', value: 104, unit: 'min' })).toMatch(/Enheden/);
    expect(snapshotProblem({ metricKey: 'prognose_halvmaraton_sek', value: 104, unit: 'sek' })).toMatch(/uden for det mulige/);
    expect(snapshotProblem({ metricKey: 'hvilepuls', value: 48, unit: 'bpm', date: '2026-12-22' }, '2026-12-21')).toMatch(/fremtiden/);
  });

  it('en post og en række fra COROS', () => {
    const s = { uuid: u(3), created_at: T, updated_at: T, date: '2026-12-20', metric_key: 'kropsvaegt_kg', value: 80.2, unit: 'kg', source: 'manuel' };
    expect(SnapshotRecord.safeParse(s).success).toBe(true);
    expect(SnapshotRecord.safeParse({ ...s, source: 'garmin' }).success).toBe(false);
    expect(SnapshotRecord.safeParse({ ...s, metric_key: 'kropsvaegt_7d_snit' }).success).toBe(false);
    expect(CorosRow.safeParse({ date: '2026-12-20', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min', meta: { niveau: 'Avanceret' } }).success).toBe(true);
    expect(CorosRow.safeParse({ date: '20261220', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' }).success).toBe(false);
  });
});

describe('målforslag', () => {
  const ops = [
    { op: 'opret_maal', ref: 'hm', titel: 'Halvmaraton', type: 'løb', prioritet: 'A', dato: '2027-04-03', metricKey: 'loebstid_sek', maal: 6000, retning: 'min' },
    { op: 'opret_maal', titel: 'Lysken grøn', type: 'proces', parentRef: 'hm', prioritet: 'A', dato: '2027-04-03', metricKey: 'smerte_groen_andel:1', maal: 0.85 },
    { op: 'opret_milepael', goalRef: 'hm', type: 'løb', dato: '2027-04-03', titel: 'Halvmaraton' },
    { op: 'opret_milepael', type: 'blokering', dato: '2027-02-06', slutdato: '2027-02-13', titel: 'Skiuge' },
    { op: 'opret_milepael', goalRef: 'hm', type: 'checkpoint', dato: '2027-01-28', titel: 'Efter osteopat', kriterie: 'Lysken grøn i 4 uger → videre' },
  ];
  const input = (o: unknown[]) => ({ summary: 'Nyt A-mål', rationale: 'Test', ops: o });

  it('godtager gyldige operationer med referencer bagud', () => {
    expect(GoalProposalInput.safeParse(input(ops)).success).toBe(true);
    expect(GoalProposalInput.safeParse(input([{ op: 'saet_status', goalId: u(1), status: 'droppet' }, { op: 'slet_milepael', milestoneId: u(2) }])).success).toBe(true);
  });

  it('afviser ukendte operationer, forkerte referencer og for store forslag', () => {
    const fails = (o: unknown[]) => !GoalProposalInput.safeParse(input(o)).success;
    expect(fails([{ op: 'slet_maal', goalId: u(1) }])).toBe(true);
    expect(fails([ops[2]])).toBe(true); // goalRef uden opret_maal før
    expect(fails([ops[2], ops[0]])).toBe(true); // reference fremad
    expect(fails([ops[0], ops[0]])).toBe(true); // samme ref to gange
    expect(fails([{ ...ops[3], slutdato: '2027-02-01' }])).toBe(true);
    expect(fails([])).toBe(true);
    expect(fails(Array.from({ length: 51 }, () => ops[3]))).toBe(true);
    expect(fails(Array.from({ length: 40 }, () => ({ ...ops[4], kriterie: 'x'.repeat(900) })))).toBe(true); // > 20 KB
  });
});
