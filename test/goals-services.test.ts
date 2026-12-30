// Fase 6, milepæl 1: målinger fra COROS, mål og milepæle via sync, og Claudes målforslag.
import { beforeEach, describe, expect, it } from 'vitest';
import { snapshotUuid } from '../shared/uuid';
import { approveGoalProposal, createGoalProposal, getGoalProposal, listGoalProposals, rejectGoalProposal } from '../worker/services/goals/proposals';
import { listGoals, listMilestones, listSnapshots } from '../worker/services/goals/records';
import { corosLatest, corosOverview, saveCorosData } from '../worker/services/goals/snapshots';
import { approveProposal, createProposal, getProposal } from '../worker/services/proposals';
import { pushChanges } from '../worker/services/sync';
import { createWorld, type World } from './world';

let w: World;
let db: D1Database;
const TODAY = '2026-12-21';
const NOW = '2026-12-21T10:00:00.000Z';
const simon = () => ({ id: w.simon.athleteId, slug: w.simon.slug });
const karo = () => ({ id: w.karo.athleteId, slug: w.karo.slug });

beforeEach(async () => {
  w = await createWorld();
  db = w.db;
});

const ts = (n = 0) => new Date(Date.parse(NOW) + n * 1000).toISOString();

function goalRow(uuid: string, extra: Record<string, unknown> = {}) {
  return {
    uuid,
    title: 'Prag halvmaraton',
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
    source: 'app',
    created_at: ts(),
    updated_at: ts(),
    deleted_at: null,
    ...extra,
  };
}

const G1 = '0b6f0c6a-1d6e-4a51-9a3f-6f7c2d1e0a01';
const G2 = '0b6f0c6a-1d6e-4a51-9a3f-6f7c2d1e0a02';

// ─── gem_coros_data ─────────────────────────────────────────────────────────

describe('saveCorosData', () => {
  const rows = [
    { date: '2026-12-19', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' },
    { date: '2026-12-19', metricKey: 'prognose_halvmaraton_sek', value: 6420, unit: 'sek' },
    { date: '2026-12-20', metricKey: 'hvilepuls', value: 48, unit: 'bpm', meta: { kilde: 'nat' } },
  ];

  it('er idempotent: to ens kald giver ét punkt pr. metrik og dag', async () => {
    const first = await saveCorosData(db, simon(), { maalinger: rows }, TODAY, NOW);
    expect(first).toMatchObject({ nye: 3, opdaterede: 0, uaendrede: 0, afviste: [], senest: '2026-12-20' });
    const second = await saveCorosData(db, simon(), { maalinger: rows }, TODAY, ts(60));
    expect(second).toMatchObject({ nye: 0, opdaterede: 0, uaendrede: 3, afviste: [] });
    const all = await listSnapshots(db, w.simon.athleteId);
    expect(all).toHaveLength(3);
    expect(all.every((s) => s.source === 'coros')).toBe(true);
    expect(all.find((s) => s.metric_key === 'hvilepuls')!.meta_json).toBe('{"kilde":"nat"}');
  });

  it('opdaterer en ændret værdi i stedet for at lave et nyt punkt', async () => {
    await saveCorosData(db, simon(), { maalinger: rows }, TODAY, NOW);
    const r = await saveCorosData(db, simon(), { maalinger: [{ ...rows[0], value: 52.5 }] }, TODAY, ts(60));
    expect(r).toMatchObject({ nye: 0, opdaterede: 1 });
    const vo2 = await listSnapshots(db, w.simon.athleteId, 'vo2max');
    expect(vo2.map((s) => s.value)).toEqual([52.5]);
    expect(vo2[0].uuid).toBe(await snapshotUuid('simon', '2026-12-19', 'vo2max', 'coros'));
  });

  it('afviser ukendte, beregnede, forkerte og fremtidige rækker med en grund, og gemmer resten', async () => {
    const r = await saveCorosData(
      db,
      simon(),
      {
        maalinger: [
          { date: '2026-12-19', metricKey: 'skridt', value: 9000, unit: 'stk' },
          { date: '2026-12-19', metricKey: 'km_uge', value: 30, unit: 'km' },
          { date: '2026-12-19', metricKey: 'e1rm:rdl', value: 90, unit: 'kg' },
          { date: '2026-12-19', metricKey: 'taerskeltempo_sek_km', value: 4.8, unit: 'min/km' },
          { date: '2026-12-19', metricKey: 'vo2max', value: 400, unit: 'ml/kg/min' },
          { date: '2026-12-24', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' },
          { date: '19-12-2026', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' },
          { date: '2026-12-18', metricKey: 'kropsvaegt_kg', value: 79.8, unit: 'kg' },
          { date: '2026-12-18', metricKey: 'kropsvaegt_kg', value: 79.9, unit: 'kg' },
        ],
      },
      TODAY,
      NOW,
    );
    expect(r.nye).toBe(1);
    const reasons = r.afviste.map((a) => `${a.raekke}: ${a.grund}`);
    expect(reasons).toHaveLength(8);
    expect(reasons[0]).toMatch(/^0: Ukendt metrik: skridt/);
    expect(reasons[1]).toMatch(/^1: km_uge beregnes af Træningsnav/);
    expect(reasons[2]).toMatch(/^2: e1rm:rdl beregnes/);
    expect(reasons[3]).toMatch(/^3: Enheden for taerskeltempo_sek_km er sek\/km/);
    expect(reasons[4]).toMatch(/^4: 400 ml\/kg\/min ligger uden for/);
    expect(reasons[5]).toMatch(/^5: 2026-12-24 ligger i fremtiden/);
    expect(reasons[6]).toMatch(/^6: date:/);
    expect(reasons[7]).toMatch(/^8: Samme metrik og dato står to gange/);
    expect((await listSnapshots(db, w.simon.athleteId)).map((s) => s.value)).toEqual([79.8]);
  });

  it('afviser kald over 500 rækker eller 100 KB helt', async () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ date: '2026-12-01', metricKey: 'vo2max', value: 50 + i / 1000, unit: 'ml/kg/min' }));
    await expect(saveCorosData(db, simon(), { maalinger: many }, TODAY, NOW)).rejects.toThrow();
    const big = [{ date: '2026-12-01', metricKey: 'vo2max', value: 50, unit: 'ml/kg/min', meta: { x: 'a'.repeat(200) } }];
    const huge = { maalinger: Array.from({ length: 480 }, () => big[0]) };
    await expect(saveCorosData(db, simon(), huge, TODAY, NOW)).rejects.toThrow(/100 KB/);
    expect(await listSnapshots(db, w.simon.athleteId)).toHaveLength(0);
  });

  it('holder atleterne adskilt', async () => {
    await saveCorosData(db, simon(), { maalinger: rows }, TODAY, NOW);
    const r = await saveCorosData(db, karo(), { maalinger: [rows[0]] }, TODAY, NOW);
    expect(r.nye).toBe(1);
    expect(await listSnapshots(db, w.karo.athleteId)).toHaveLength(1);
    expect(await listSnapshots(db, w.simon.athleteId)).toHaveLength(3);
    expect(await corosLatest(db, w.karo.athleteId)).toBe('2026-12-19');
  });

  it('corosOverview viser seneste værdi pr. metrik og løb fra uret', async () => {
    await saveCorosData(db, simon(), { maalinger: rows }, TODAY, NOW);
    await db
      .prepare(
        "INSERT INTO workouts (uuid, athlete_id, planned_session_id, plan_version, week_no, date, started_at, finished_at, type, rpe, note, source, external_id, distance_km, duration_sec, avg_hr, coros_activity_id, updated_at, deleted_at, server_updated_at) VALUES ('5a0e2b1c-0000-4000-8000-000000000001', ?, NULL, NULL, NULL, '2026-12-20', NULL, NULL, 'løb', NULL, NULL, 'claude', NULL, 8, 2700, 150, '4711', ?, NULL, ?)",
      )
      .bind(w.simon.athleteId, NOW, NOW)
      .run();
    const o = await corosOverview(db, w.simon.athleteId);
    expect(o.corosSenest).toBe('2026-12-20');
    expect(o.metrikker.map((m) => m.metricKey)).toEqual(['vo2max', 'prognose_halvmaraton_sek', 'hvilepuls']);
    expect(o.loebFraUret).toEqual({ antal: 1, senest: '2026-12-20' });
    expect((await corosOverview(db, w.karo.athleteId)).loebFraUret.antal).toBe(0);
  });
});

// ─── Sync ───────────────────────────────────────────────────────────────────

describe('sync af mål, milepæle og målinger', () => {
  it('bevarer løbets COROS-aktivitet, når appen gemmer løbet igen', async () => {
    const uuid = '5a0e2b1c-0000-4000-8000-000000000002';
    await db
      .prepare(
        "INSERT INTO workouts (uuid, athlete_id, date, type, source, distance_km, duration_sec, coros_activity_id, updated_at, server_updated_at) VALUES (?, ?, '2026-12-20', 'løb', 'claude', 8, 2700, '4711', ?, ?)",
      )
      .bind(uuid, w.simon.athleteId, NOW, NOW)
      .run();
    const fromApp = {
      uuid,
      planned_session_id: null,
      plan_version: null,
      week_no: null,
      date: '2026-12-20',
      started_at: null,
      finished_at: null,
      type: 'løb',
      rpe: 6,
      note: 'Fin tur',
      source: 'claude',
      external_id: null,
      distance_km: 8,
      duration_sec: 2700,
      avg_hr: null,
      coros_activity_id: null,
      updated_at: ts(60),
    };
    await pushChanges(db, w.simon.athleteId, { workouts: [fromApp] }, ts(61));
    const row = await db.prepare('SELECT note, coros_activity_id FROM workouts WHERE uuid = ?').bind(uuid).first();
    expect(row).toEqual({ note: 'Fin tur', coros_activity_id: '4711' });
  });

  it('tager kun manuelle målinger med det deterministiske id fra appen', async () => {
    const manual = async (extra: Record<string, unknown> = {}) => ({
      uuid: await snapshotUuid('simon', '2026-12-20', 'kropsvaegt_kg', 'manuel'),
      date: '2026-12-20',
      metric_key: 'kropsvaegt_kg',
      value: 79.6,
      unit: 'kg',
      source: 'manuel',
      meta_json: null,
      created_at: ts(),
      updated_at: ts(),
      ...extra,
    });
    await pushChanges(db, w.simon.athleteId, { metric_snapshots: [await manual()] }, ts(1));
    expect((await listSnapshots(db, w.simon.athleteId)).map((s) => s.value)).toEqual([79.6]);
    await expect(pushChanges(db, w.simon.athleteId, { metric_snapshots: [await manual({ source: 'coros' })] })).rejects.toThrow(/gemmes af serveren/);
    await expect(pushChanges(db, w.simon.athleteId, { metric_snapshots: [await manual({ uuid: crypto.randomUUID() })] })).rejects.toThrow(/forkert id/);
    // Karos app kan ikke skrive en måling med Simons id.
    await expect(pushChanges(db, w.karo.athleteId, { metric_snapshots: [await manual()] })).rejects.toThrow(/forkert id/);
    await expect(pushChanges(db, w.simon.athleteId, { metric_snapshots: [await manual({ metric_key: 'km_uge', unit: 'km' })] })).rejects.toThrow(/beregnes/);
  });

  it('kræver et procesmål for et aktivt mål uden tal', async () => {
    const noNumber = goalRow(G1, { title: 'Løb uden smerte', metric_key: null, target_value: null, direction: null, unit: null });
    await expect(pushChanges(db, w.simon.athleteId, { goals: [noNumber] })).rejects.toThrow(/intet tal: tilføj et procesmål/);
    const monitorId = await db.prepare('SELECT id FROM monitors WHERE athlete_id = ?').bind(w.simon.athleteId).first<number>('id');
    const proces = goalRow(G2, {
      title: 'Lysken grøn',
      kind: 'proces',
      parent_uuid: G1,
      priority: 'A',
      metric_key: `smerte_groen_andel:${monitorId}`,
      target_value: 0.85,
      unit: 'andel',
      direction: 'max',
    });
    await pushChanges(db, w.simon.athleteId, { goals: [noNumber, proces] }, ts(1));
    expect((await listGoals(db, w.simon.athleteId)).map((g) => g.title)).toEqual(['Løb uden smerte', 'Lysken grøn']);
  });

  it('holder Karos mål adskilt fra Simons', async () => {
    await pushChanges(db, w.simon.athleteId, { goals: [goalRow(G1)] }, ts(1));
    // Karo kan ikke hænge et procesmål eller en milepæl på Simons mål …
    const monitor = await db.prepare("INSERT INTO monitors (athlete_id, label, active, sort) VALUES (?, 'Knæ', 1, 0)").bind(w.karo.athleteId).run();
    const karoMonitor = monitor.meta.last_row_id;
    const proces = goalRow(G2, { kind: 'proces', parent_uuid: G1, metric_key: `smerte_groen_andel:${karoMonitor}`, target_value: 0.8, unit: 'andel', direction: 'max' });
    await expect(pushChanges(db, w.karo.athleteId, { goals: [proces] })).rejects.toThrow(/Ukendt mål/);
    const ms = { uuid: crypto.randomUUID(), goal_uuid: G1, date: '2027-04-03', end_date: null, kind: 'løb', title: 'Prag', criteria: null, outcome: null, decided_at: null, source: 'app', created_at: ts(), updated_at: ts() };
    await expect(pushChanges(db, w.karo.athleteId, { goal_milestones: [ms] })).rejects.toThrow(/Ukendt mål/);
    // … og et mål med Simons uuid overskriver ikke hans.
    await pushChanges(db, w.karo.athleteId, { goals: [goalRow(G1, { title: 'Karos', updated_at: ts(100) })] }, ts(101));
    expect((await listGoals(db, w.simon.athleteId))[0].title).toBe('Prag halvmaraton');
    expect(await listGoals(db, w.karo.athleteId)).toHaveLength(0);
    // Et procesmål på Simons monitor afvises for Karo.
    const simonMonitor = await db.prepare('SELECT id FROM monitors WHERE athlete_id = ?').bind(w.simon.athleteId).first<number>('id');
    const g = goalRow(crypto.randomUUID(), { kind: 'proces', metric_key: `smerte_groen_andel:${simonMonitor}`, target_value: 0.8, unit: 'andel', direction: 'max' });
    await expect(pushChanges(db, w.karo.athleteId, { goals: [g] })).rejects.toThrow(/Ukendt monitor/);
  });

  it('kræver en kendt øvelse for et styrkemål', async () => {
    const strength = (exercise: string) =>
      goalRow(crypto.randomUUID(), { title: 'Hip thrust', kind: 'styrke', exercise_id: exercise, metric_key: `e1rm:${exercise}`, target_value: 120, unit: 'kg', direction: 'max' });
    await pushChanges(db, w.simon.athleteId, { goals: [strength('hip-thrust')] }, ts(1));
    await expect(pushChanges(db, w.simon.athleteId, { goals: [strength('ukendt-oevelse')] })).rejects.toThrow(/Ukendt øvelse/);
  });
});

// ─── foreslaa_maal ──────────────────────────────────────────────────────────

const prague = {
  summary: 'Prag halvmaraton som A-mål',
  rationale: 'Simon nævnte løbet',
  ops: [
    { op: 'opret_maal', ref: 'prag', titel: 'Prag halvmaraton', type: 'løb', prioritet: 'A', dato: '2027-04-03', metricKey: 'prognose_halvmaraton_sek', maal: 6300 },
    { op: 'opret_milepael', goalRef: 'prag', type: 'løb', dato: '2027-04-03', titel: 'Prag halvmaraton' },
    { op: 'opret_milepael', type: 'blokering', dato: '2027-02-13', slutdato: '2027-02-20', titel: 'Skiferie' },
  ],
};

describe('målforslag', () => {
  it('gemmer et forslag med en læsbar diff og ændrer intet før godkendelse', async () => {
    const p = await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW);
    expect(p.status).toBe('afventer');
    expect(p.diff).toEqual([
      'Nyt mål: Prag halvmaraton · 3. apr 2027 · A · Prognose halvmaraton ≤ 1:45:00',
      'Ny milepæl: 🏁 Løb · 3. apr · Prag halvmaraton (Prag halvmaraton)',
      'Ny milepæl: ⛔ Blokering · 13. feb – 20. feb · Skiferie',
    ]);
    expect(await listGoals(db, w.simon.athleteId)).toHaveLength(0);

    const approved = await approveGoalProposal(db, w.simon.athleteId, p.id, TODAY, ts(60));
    expect(approved.status).toBe('godkendt');
    const goals = await listGoals(db, w.simon.athleteId);
    expect(goals).toMatchObject([{ title: 'Prag halvmaraton', priority: 'A', direction: 'min', unit: 'sek', source: 'claude', status: 'aktiv' }]);
    const ms = await listMilestones(db, w.simon.athleteId);
    expect(ms.map((m) => [m.kind, m.goal_uuid])).toEqual([
      ['blokering', null],
      ['løb', goals[0].uuid],
    ]);
    await expect(approveGoalProposal(db, w.simon.athleteId, p.id, TODAY)).rejects.toThrow(/allerede godkendt/);
  });

  it('sætter baseline til seneste værdi, når Claude ikke angiver den', async () => {
    await saveCorosData(db, simon(), { maalinger: [{ date: '2026-12-19', metricKey: 'prognose_halvmaraton_sek', value: 6420, unit: 'sek' }] }, TODAY, NOW);
    const p = await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW);
    await approveGoalProposal(db, w.simon.athleteId, p.id, TODAY, ts(60));
    expect((await listGoals(db, w.simon.athleteId))[0]).toMatchObject({ baseline_value: 6420, baseline_date: '2026-12-19' });
  });

  it('afviser ugyldige forslag ved oprettelse', async () => {
    const one = (op: Record<string, unknown>) => ({ summary: 'Test', rationale: 'x', ops: [op] });
    await expect(
      createGoalProposal(db, w.simon.athleteId, one({ op: 'opret_maal', titel: 'Squat', type: 'styrke', exerciseId: 'back-squat', prioritet: 'B', dato: '2027-03-01', metricKey: 'e1rm:back-squat', maal: 100 }), TODAY),
    ).rejects.toThrow(/ikke i den aktive plan/);
    await expect(
      createGoalProposal(db, w.simon.athleteId, one({ op: 'opret_maal', titel: 'Vægt', type: 'vægt', prioritet: 'C', dato: '2027-03-01', metricKey: 'kropsvaegt_kg', maal: 78 }), TODAY),
    ).rejects.toThrow(/angiv retning/);
    await expect(createGoalProposal(db, w.simon.athleteId, one({ op: 'opret_maal', titel: 'Smertefri', type: 'andet', prioritet: 'A', dato: '2027-03-01' }), TODAY)).rejects.toThrow(
      /intet tal/,
    );
    await expect(
      createGoalProposal(db, w.simon.athleteId, one({ op: 'opret_maal', titel: '5 km', type: 'løb', prioritet: 'A', dato: '2027-03-01', metricKey: 'prognose_5km_sek', maal: 1200, retning: 'max' }), TODAY),
    ).rejects.toThrow(/lavere er bedre/);
    await expect(createGoalProposal(db, w.simon.athleteId, one({ op: 'saet_status', goalId: G1, status: 'opnået' }), TODAY)).rejects.toThrow(/findes ikke/);
    expect(await listGoalProposals(db, w.simon.athleteId)).toHaveLength(0);
  });

  it('godtager et mål uden tal sammen med dets procesmål', async () => {
    const monitorId = await db.prepare('SELECT id FROM monitors WHERE athlete_id = ?').bind(w.simon.athleteId).first<number>('id');
    const p = await createGoalProposal(
      db,
      w.simon.athleteId,
      {
        summary: 'Smertefri løb',
        rationale: 'x',
        ops: [
          { op: 'opret_maal', ref: 'fri', titel: 'Løb uden lyskesmerter', type: 'andet', prioritet: 'A', dato: '2027-03-01' },
          { op: 'opret_maal', titel: 'Lysken grøn', type: 'proces', parentRef: 'fri', prioritet: 'A', dato: '2027-03-01', metricKey: `smerte_groen_andel:${monitorId}`, maal: 0.85 },
        ],
      },
      TODAY,
      NOW,
    );
    expect(p.diff[0]).toBe('Nyt mål: Løb uden lyskesmerter · 1. mar 2027 · A · uden tal');
    expect(p.diff[1]).toBe('Nyt procesmål for Løb uden lyskesmerter: Lysken grøn · 1. mar 2027 · A · Grønne sessioner ≥ 85 %');
    await approveGoalProposal(db, w.simon.athleteId, p.id, TODAY, ts(60));
    const [parent, child] = await listGoals(db, w.simon.athleteId);
    expect(child.parent_uuid).toBe(parent.uuid);
  });

  it('bliver forældet, når målet er ændret siden', async () => {
    await approveGoalProposal(db, w.simon.athleteId, (await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW)).id, TODAY, ts(1));
    const goal = (await listGoals(db, w.simon.athleteId))[0];
    const later = await createGoalProposal(db, w.simon.athleteId, { summary: 'Ny dato', rationale: 'x', ops: [{ op: 'ret_maal', goalId: goal.uuid, dato: '2027-04-10' }] }, TODAY, ts(2));
    expect(later.diff).toEqual(['Prag halvmaraton: dato 3. apr 2027 → 10. apr 2027']);
    const other = await createGoalProposal(db, w.simon.athleteId, { summary: 'Prioritet', rationale: 'x', ops: [{ op: 'ret_maal', goalId: goal.uuid, prioritet: 'B' }] }, TODAY, ts(3));
    // Det første godkendes; det andet rører samme mål og er nu forældet.
    await approveGoalProposal(db, w.simon.athleteId, later.id, TODAY, ts(4));
    expect((await getGoalProposal(db, w.simon.athleteId, other.id)).status).toBe('forældet');
    await expect(approveGoalProposal(db, w.simon.athleteId, other.id, TODAY)).rejects.toThrow(/allerede forældet/);
    expect((await listGoals(db, w.simon.athleteId))[0]).toMatchObject({ target_date: '2027-04-10', priority: 'A' });
  });

  it('flere uafhængige forslag kan vente og godkendes hver for sig', async () => {
    const a = await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW);
    const b = await createGoalProposal(
      db,
      w.simon.athleteId,
      { summary: 'Hip thrust', rationale: 'x', ops: [{ op: 'opret_maal', titel: 'Hip thrust 120', type: 'styrke', exerciseId: 'hip-thrust', prioritet: 'B', dato: '2027-03-01', metricKey: 'e1rm:hip-thrust', maal: 120 }] },
      TODAY,
      ts(1),
    );
    expect((await listGoalProposals(db, w.simon.athleteId, { status: 'afventer' })).map((p) => p.id)).toEqual([b.id, a.id]);
    await approveGoalProposal(db, w.simon.athleteId, b.id, TODAY, ts(2));
    await rejectGoalProposal(db, w.simon.athleteId, a.id, ts(3));
    expect((await listGoals(db, w.simon.athleteId)).map((g) => g.title)).toEqual(['Hip thrust 120']);
  });

  it('mål- og planforslag gør ikke hinanden forældede', async () => {
    const plan = await createProposal(db, w.simon.athleteId, { summary: 'Fokus', rationale: 'x', patch: [{ op: 'add', path: '/weeks/13/focus', value: 'Løbet' }] }, NOW);
    const goal = await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW);
    await approveGoalProposal(db, w.simon.athleteId, goal.id, TODAY, ts(1));
    expect((await getProposal(db, w.simon.athleteId, plan.id)).status).toBe('afventer');
    const goal2 = await createGoalProposal(db, w.simon.athleteId, { ...prague, ops: [prague.ops[2]] }, TODAY, ts(2));
    await approveProposal(db, w.simon.athleteId, plan.id, ts(3));
    expect((await getGoalProposal(db, w.simon.athleteId, goal2.id)).status).toBe('afventer');
  });

  it('holder atleterne adskilt', async () => {
    const p = await createGoalProposal(db, w.simon.athleteId, prague, TODAY, NOW);
    await expect(approveGoalProposal(db, w.karo.athleteId, p.id, TODAY)).rejects.toThrow(/findes ikke/);
    await expect(rejectGoalProposal(db, w.karo.athleteId, p.id)).rejects.toThrow(/findes ikke/);
    expect(await listGoalProposals(db, w.karo.athleteId)).toHaveLength(0);
    await approveGoalProposal(db, w.simon.athleteId, p.id, TODAY, ts(1));
    const goal = (await listGoals(db, w.simon.athleteId))[0];
    await expect(
      createGoalProposal(db, w.karo.athleteId, { summary: 'Snyd', rationale: 'x', ops: [{ op: 'saet_status', goalId: goal.uuid, status: 'droppet' }] }, TODAY),
    ).rejects.toThrow(/findes ikke/);
    await expect(
      createGoalProposal(db, w.karo.athleteId, { summary: 'Snyd', rationale: 'x', ops: [{ op: 'opret_milepael', goalId: goal.uuid, type: 'test', dato: '2027-01-10', titel: 'x' }] }, TODAY),
    ).rejects.toThrow(/findes ikke/);
  });
});
