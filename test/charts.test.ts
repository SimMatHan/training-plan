import { describe, expect, it } from 'vitest';
import { chartsData } from '../shared/charts';
import type { Goal, MetricSnapshot } from '../shared/goals';
import type { ProgressData } from '../shared/progress';
import { niceTicks, niceTimeStep } from '../src/logic/ticks';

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

describe('aksens trin', () => {
  // Etiketterne har højst én decimal: et trin på 0,25 ville vise 61,75 som 61,8.
  it('kan altid vises med én decimal', () => {
    for (const [lo, hi] of [[61.6, 62.4], [20.7, 22], [78.9, 83.4], [47, 53]])
      for (const t of niceTicks(lo, hi)) expect(Math.round(t * 10) / 10).toBe(t);
  });
  it('dækker værdierne uden at spilde det meste af aksen', () => {
    const t = niceTicks(79, 83.4, 2);
    expect(t[0]).toBeLessThanOrEqual(79);
    expect(t.at(-1)).toBeGreaterThanOrEqual(83.4);
    expect(4.4 / (t.at(-1)! - t[0])).toBeGreaterThan(0.5);
  });
  it('tider får hele sekunder og minutter', () => {
    expect(niceTimeStep(140)).toBe(300);
    expect(niceTimeStep(70)).toBe(120);
    expect(niceTimeStep(4)).toBe(5);
  });
});
