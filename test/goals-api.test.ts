// Fase 6, milepæl 2: API for mål. Karo ser aldrig Simons mål, milepæle eller målinger (404); en træner kan se, men
// ikke godkende eller ændre (403).
import { beforeEach, describe, expect, it } from 'vitest';
import { createGoalProposal } from '../worker/services/goals/proposals';
import { saveCorosData } from '../worker/services/goals/snapshots';
import { call, createWorld, type World } from './world';

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const prague = {
  summary: 'Prag halvmaraton som A-mål',
  rationale: 'x',
  ops: [
    { op: 'opret_maal', ref: 'prag', titel: 'Prag halvmaraton', type: 'løb', prioritet: 'A', dato: '2027-04-03', metricKey: 'prognose_halvmaraton_sek', maal: 6300 },
    { op: 'opret_milepael', goalRef: 'prag', type: 'løb', dato: '2027-04-03', titel: 'Prag halvmaraton' },
  ],
};

async function simonWithGoal() {
  await saveCorosData(w.db, { id: w.simon.athleteId, slug: 'simon' }, { maalinger: [{ date: '2026-12-19', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' }] }, '2026-12-21');
  const p = await createGoalProposal(w.db, w.simon.athleteId, prague, '2026-12-21');
  const res = await call(w, w.simon, `/api/a/simon/goal-proposals/${p.id}/approve`, { method: 'POST' });
  expect(res.status).toBe(200);
  const overview = await (await call(w, w.simon, '/api/a/simon/goals')).json() as any;
  return { proposal: p, goalId: overview.active[0].goal.uuid as string };
}

describe('mål-API', () => {
  it('viser oversigt, detalje, tidslinje, metrik og COROS for atleten selv', async () => {
    const { goalId } = await simonWithGoal();
    const overview = await (await call(w, w.simon, '/api/a/simon/goals')).json() as any;
    expect(overview.next.goal.title).toBe('Prag halvmaraton');
    expect(overview.coros.date).toBe('2026-12-19');
    const detail = await (await call(w, w.simon, `/api/a/simon/goals/${goalId}`)).json() as any;
    expect(detail.milestones).toHaveLength(1);
    expect(detail.ramp.length).toBeGreaterThan(8);
    const tl = await (await call(w, w.simon, '/api/a/simon/goals/timeline?from=2026-11-23&to=2027-04-30')).json() as any;
    expect(tl.goals.map((g: { uuid: string }) => g.uuid)).toEqual([goalId]);
    expect(tl.blocks[0]).toMatchObject({ version: 1, active: true });
    const metric = await (await call(w, w.simon, '/api/a/simon/metrics/vo2max')).json() as any;
    expect(metric.points).toEqual([{ date: '2026-12-19', value: 52, source: 'coros' }]);
    const hr = await (await call(w, w.simon, '/api/a/simon/metrics/taerskelpuls')).json() as any;
    expect(hr).toHaveProperty('profileThresholdHr');
    expect((await call(w, w.simon, '/api/a/simon/metrics/skridt')).status).toBe(400);
    const coros = await (await call(w, w.simon, '/api/a/simon/coros')).json() as any;
    expect(coros.corosSenest).toBe('2026-12-19');
    const charts = await (await call(w, w.simon, '/api/a/simon/goals/charts')).json() as any;
    expect(charts.form.map((s: { key: string }) => s.key)).toContain('vo2max');
    expect(charts.km.length).toBe(17);
    expect(charts.threshold).toHaveProperty('profileHr');
  });

  it('Karo kan hverken læse eller godkende Simons mål, milepæle, målinger eller forslag', async () => {
    const { goalId } = await simonWithGoal();
    const p = await createGoalProposal(w.db, w.simon.athleteId, { ...prague, ops: [{ op: 'saet_status', goalId, status: 'pauset' }] }, '2026-12-21');
    for (const path of ['goals', `goals/${goalId}`, 'goals/timeline', 'goals/charts', 'metrics/vo2max', 'coros', 'goal-proposals', `goal-proposals/${p.id}`])
      expect((await call(w, w.karo, `/api/a/simon/${path}`)).status, path).toBe(404);
    expect((await call(w, w.karo, `/api/a/simon/goal-proposals/${p.id}/approve`, { method: 'POST' })).status).toBe(404);
    // Karos egne ruter kender ikke Simons id'er.
    expect((await call(w, w.karo, `/api/a/${w.karo.slug}/goals/${goalId}`)).status).toBe(404);
    expect((await call(w, w.karo, `/api/a/${w.karo.slug}/goal-proposals/${p.id}`)).status).toBe(404);
    const karo = await (await call(w, w.karo, `/api/a/${w.karo.slug}/goals`)).json() as any;
    expect(karo).toMatchObject({ active: [], next: null });
    expect(karo).not.toHaveProperty('coros'); // hun bruger ikke COROS
    const pull = await (await call(w, w.karo, `/api/a/${w.karo.slug}/sync/pull`)).json() as any;
    expect(pull.changes.goals ?? []).toEqual([]);
    expect(pull.changes.goal_milestones ?? []).toEqual([]);
    expect(pull.changes.metric_snapshots ?? []).toEqual([]);
  });

  it('en træner kan se Simons mål, men ikke godkende eller ændre dem', async () => {
    const { goalId } = await simonWithGoal();
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-12-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    expect((await call(w, w.karo, `/api/a/simon/goals/${goalId}`)).status).toBe(200);
    expect((await call(w, w.karo, '/api/a/simon/goals/charts')).status).toBe(200);
    const p = await createGoalProposal(w.db, w.simon.athleteId, { ...prague, ops: [{ op: 'saet_status', goalId, status: 'pauset' }] }, '2026-12-21');
    expect((await call(w, w.karo, `/api/a/simon/goal-proposals/${p.id}`)).status).toBe(200);
    expect((await call(w, w.karo, `/api/a/simon/goal-proposals/${p.id}/approve`, { method: 'POST' })).status).toBe(403);
    expect((await call(w, w.karo, `/api/a/simon/goal-proposals/${p.id}/reject`, { method: 'POST' })).status).toBe(403);
    expect((await call(w, w.karo, '/api/a/simon/sync/push', { method: 'POST', json: { changes: { goals: [] } } })).status).toBe(403);
  });
});
