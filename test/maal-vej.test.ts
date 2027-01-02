// Vejen til målet og grafernes konklusioner.
import { describe, expect, it } from 'vitest';
import type { GoalMilestone } from '../shared/goals';
import { trendTitle } from '../src/logic/conclusion';
import { roadStops, roadY } from '../src/logic/road';

const ms = (date: string, kind: GoalMilestone['kind'], title: string, deleted_at: string | null = null) => ({ uuid: title, goal_uuid: null, date, end_date: null, kind, title, deleted_at }) as GoalMilestone;
const goal = { target_date: '2027-04-03' };

describe('vejen til målet', () => {
  it('lægger i dag og milepælene, hvor datoerne siger', () => {
    const stops = roadStops(goal, '2026-09-20', '2026-11-02', [ms('2027-02-08', 'blokering', 'Skiferie'), ms('2027-03-10', 'test', 'Testløb'), ms('2027-01-01', 'aftale', 'Slettet', 'x'), ms('2026-10-01', 'test', 'Overstået'), ms('2027-04-03', 'løb', 'Selve løbet')]);
    expect(stops.map((s) => [s.label, Math.round(s.at * 100)])).toEqual([['I dag', 22], ['Skiferie', 72], ['Testløb', 88], ['Mål', 100]].map(([l, a]) => [l === 'Testløb' ? null : l, a]));
  });
  it('bruger slagsen for lange navne, og giver løb og test plads før andre', () => {
    const stops = roadStops(goal, '2026-09-20', '2026-11-02', [ms('2027-01-09', 'checkpoint', 'Checkpoint: 10 km rolig'), ms('2027-01-12', 'test', 'Test på banen med holdet')]);
    expect(stops.map((s) => s.label)).toEqual(['I dag', null, 'Test', 'Mål']);
  });
  it('holder sig på vejen, også på og efter måldagen', () => {
    const stops = roadStops(goal, '2026-09-20', '2027-04-10', []);
    expect(stops.map((s) => s.at)).toEqual([1, 1]);
    expect(roadStops(goal, '2027-01-01', '2026-11-02', [])[0].at).toBe(0);
    for (let i = 0; i <= 20; i++) expect(roadY(i / 20)).toBeGreaterThanOrEqual(12);
    expect([roadY(0), roadY(1)]).toEqual([54, 12]);
  });
});

describe('grafens konklusion', () => {
  const pts = (values: number[], step = 7) => values.map((value, i) => ({ date: new Date(Date.UTC(2026, 8, 20) + i * step * 86_400_000).toISOString().slice(0, 10), value }));
  it('siger, hvad der er sket', () => {
    expect(trendTitle('prognose_halvmaraton_sek', pts([6880, 6840, 6815, 6790, 6720]))).toBe('3 min hurtigere siden 20. sep.');
    expect(trendTitle('taerskeltempo_sek_km', pts([300, 296, 293, 291]))).toBe('9 sek/km hurtigere siden 20. sep.');
    expect(trendTitle('kropsvaegt_kg', pts([82.5, 82.2, 81.9, 81.3]))).toBe('1,2 kg lavere siden 20. sep.');
    expect(trendTitle('smerte_groen_andel:1', pts([0.7, 0.75, 0.8, 0.85]))).toBe('15 procentpoint højere siden 20. sep.');
  });
  it('tier, når data ikke bærer det', () => {
    expect(trendTitle('vo2max', pts([47, 48, 49]))).toBeNull(); // for få
    expect(trendTitle('vo2max', pts([47, 48, 49, 50], 2))).toBeNull(); // for kort tid
    expect(trendTitle('kropsvaegt_kg', pts([82, 82.1, 81.9, 82.3]))).toBeNull(); // støj
    expect(trendTitle('hrv_nat', pts([60, 90, 50, 52, 66]))).toBeNull(); // sidste måling peger den anden vej end resten
  });
});
