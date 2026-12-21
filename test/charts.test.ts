import { describe, expect, it } from 'vitest';
import { chartsData } from '../shared/charts';
import type { Goal, MetricSnapshot } from '../shared/goals';
import type { ProgressData } from '../shared/progress';

const snap = (date: string, metric_key: string, value: number, source: MetricSnapshot['source'] = 'coros'): MetricSnapshot => ({
  uuid: `${date}-${metric_key}-${source}`,
  date,
  metric_key,
  value,
  unit: '',
  source,
  meta_json: null,
  created_at: `${date}T07:00:00.000Z`,
  updated_at: `${date}T07:00:00.000Z`,
  deleted_at: null,
});

const base: ProgressData = { today: '2026-12-21', workouts: [], sets: [], painScores: [], monitors: [], mobilityTests: [], measurements: [], snapshots: [], goals: [], milestones: [], plan: null, overrides: [] };

describe('grafernes data', () => {
  it('viser kun data der findes: ingen serier uden målinger', () => {
    const c = chartsData(base, 172);
    expect(c.form).toEqual([]);
    expect(c.weight.daily.points).toEqual([]);
    expect(c.strength).toEqual([]);
    expect(c.coros).toBeNull();
    expect(c.threshold.profileHr).toBe(172);
  });

  it('løbsform: målets metrik først, og uenige kilder står i conflicts', () => {
    const goal = { uuid: 'g', title: 'X', kind: 'løb', priority: 'A', target_date: '2027-04-03', metric_key: 'prognose_10km_sek', status: 'aktiv', deleted_at: null, parent_uuid: null } as Goal;
    const c = chartsData(
      {
        ...base,
        goals: [goal],
        snapshots: [snap('2026-12-01', 'vo2max', 48), snap('2026-12-01', 'prognose_10km_sek', 2900), snap('2026-12-10', 'kropsvaegt_kg', 81, 'manuel'), snap('2026-12-10', 'kropsvaegt_kg', 81.6)],
      },
      null,
    );
    expect(c.form.map((s) => s.key)).toEqual(['prognose_10km_sek', 'vo2max']);
    expect(c.weight.daily.points).toHaveLength(2);
    expect(c.weight.daily.conflicts[0].text).toMatch(/manuelle bruges/);
    expect(c.weight.avg.points).toEqual([expect.objectContaining({ date: '2026-12-10', value: 81 })]);
    expect(c.coros).toEqual({ date: '2026-12-10', ageDays: 11, stale: true });
  });
});
