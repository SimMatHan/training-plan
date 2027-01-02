// Plan-siden: ugernes rækker og deres tekster. Og Log: løb fra uret, der mangler i loggen.
import { describe, expect, it } from 'vitest';
import planJson from '../plan/plan.v1.json';
import type { CorosActivity } from '../shared/coros';
import { PlanSchema } from '../shared/plan.schema';
import type { ScheduleOverride, Workout } from '../shared/records.schema';
import { backFrom, withBack } from '../src/lib/back';
import { dayEntries } from '../src/logic/calendar';
import { agoText, dayText, lastPain, unloggedRuns } from '../src/logic/log';
import { currentWeekNo, planWeeks, rowDetail, rowValue, sessionOfWeek } from '../src/logic/weeks';

const plan = PlanSchema.parse(planJson);
const today = '2026-11-04'; // onsdag i uge 6
let n = 0;
const workout = (w: Partial<Workout> & Pick<Workout, 'date' | 'type'>) =>
  ({ uuid: `w${++n}`, planned_session_id: null, planned_day: null, week_no: 6, started_at: `${w.date}T16:00:00Z`, finished_at: `${w.date}T16:41:00Z`, skipped_at: null, skip_reason: null, distance_km: null, duration_sec: null, activity: null, deleted_at: null, ...w }) as Workout;
const weeks = (workouts: Workout[], overrides: ScheduleOverride[] = []) => planWeeks(plan, dayEntries(plan, workouts, overrides, '2026-09-28', '2027-01-10', today));
const week6 = (workouts: Workout[], overrides: ScheduleOverride[] = []) => weeks(workouts, overrides)[5];
const text = (w: ReturnType<typeof week6>) => w.rows.map((e) => [e.date.slice(8), e.title, rowDetail(e, w.week, today), rowValue(e, w.week)]);

describe('ugerne på Plan', () => {
  it('viser planens pas med det, de går ud på, og tallet fra planen', () => {
    expect(text(week6([]))).toEqual([
      ['02', 'Styrke A', 'Misset', expect.stringMatching(/^\d+ min$/)],
      ['04', 'Tærskel', 'I dag · T2 · 3 × 10 min', '~12 km'],
      ['05', 'Styrke B', 'Overkrop, arme og core', expect.stringMatching(/^\d+ min$/)],
      ['07', 'Langt roligt', 'L1+ · 5:20–5:50/km', '11 km'],
      ['08', 'Restitutionsløb', expect.stringContaining('valgfri'), '4 km'],
    ]);
  });

  it('tæller uden de valgfrie pas, og viser det, der blev lavet', () => {
    const w = week6([
      workout({ date: '2026-11-02', type: 'styrke', planned_session_id: 'styrke-a', planned_day: 1 }),
      workout({ date: '2026-11-04', type: 'løb', planned_session_id: 't2', planned_day: 3, distance_km: 12.34, duration_sec: 3600 }),
    ]);
    expect([w.done, w.planned]).toEqual([2, 4]);
    expect(text(w).slice(0, 2)).toEqual([
      ['02', 'Styrke A', 'Posterior kæde, hofte og lyske', '41 min'],
      ['04', 'Tærskel', 'I dag · T2 · 3 × 10 min', '12,34 km'],
    ]);
  });

  it('siger, hvad der er flyttet og sprunget over', () => {
    const w = week6([workout({ date: '2026-11-05', type: 'styrke', planned_session_id: 'styrke-b', planned_day: 4, skipped_at: 'x', started_at: null, finished_at: null, skip_reason: 'Syg' })], [
      { week_no: 6, session_id: 'l1-plus', day: 5, planned_day: 6, deleted_at: null, updated_at: '2026-11-02T10:00:00Z', uuid: 'o' } as ScheduleOverride,
    ]);
    expect(text(w).map((r) => r[2])).toEqual(['Misset', 'I dag · T2 · 3 × 10 min', 'Sprunget over (syg)', 'Flyttet fra lør · L1+ · 5:20–5:50/km', expect.any(String)]);
  });

  it('har aktiviteter uden for planen i den uge, de blev lavet, men ikke mobilitet fra afspilleren', () => {
    const w = weeks([workout({ date: '2026-10-28', type: 'cardio', activity: 'Padel', duration_sec: 5400, week_no: null }), workout({ date: '2026-10-28', type: 'mobilitet', planned_session_id: 'mobilitet' })]);
    expect(w[4].rows.map((e) => e.title)).toContain('Padel');
    expect(w.flatMap((x) => x.rows).filter((e) => e.workout?.type === 'mobilitet')).toEqual([]);
    expect(rowValue(w[4].rows.find((e) => e.title === 'Padel')!, w[4].week)).toBe('90 min');
  });

  it('beholder et pas i sin uge, når det først bliver lavet mandagen efter', () => {
    const w = weeks([workout({ date: '2026-11-02', type: 'løb', planned_session_id: 'l1', planned_day: 6, week_no: 5, distance_km: 10 })]);
    expect(w[4].rows.at(-1)).toMatchObject({ title: 'Langt roligt', date: '2026-11-02', state: 'lavet' });
    expect(w[5].rows.map((e) => e.title)).not.toContain('Langt roligt (uge 5)');
    expect(w[5].rows).toHaveLength(5);
  });

  it('åbner på denne uge, ellers den første eller sidste', () => {
    expect([currentWeekNo(plan, today), currentWeekNo(plan, '2026-01-01'), currentWeekNo(plan, '2028-01-01')]).toEqual([6, 1, plan.weeks.length]);
  });

  it('finder passet bag et link', () => {
    expect(sessionOfWeek(plan, 6, 't2', 3)?.scheduled.label).toBe('T2');
    expect(sessionOfWeek(plan, 6, 't2')?.session.id).toBe('t2');
    expect([sessionOfWeek(plan, 6, 't2', 5), sessionOfWeek(plan, 99, 't2'), sessionOfWeek(plan, 6, 'findes-ikke'), sessionOfWeek(plan, undefined, 't2')]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('tilbage-links', () => {
  const from = (q: string) => backFrom(new URLSearchParams(q), { href: '/x', label: 'X' });
  it('bruger kun adresser i appen', () => {
    expect(from('tilbage=/uge?uge=5')).toEqual({ href: '/uge?uge=5', label: 'Plan' });
    expect([from(''), from('tilbage=//ond.dk'), from('tilbage=https://ond.dk'), from('tilbage=/\\ond.dk')].map((b) => b.href)).toEqual(['/x', '/x', '/x', '/x']);
  });
  it('kan læses igen', () => {
    expect(withBack('/session/t2?uge=6', '/uge?uge=6')).toBe('/session/t2?uge=6&tilbage=%2Fuge%3Fuge%3D6');
  });
});

describe('Log', () => {
  const activity = (id: string, date: string, over: Partial<CorosActivity> = {}) => ({ id, date, sportType: 100, distanceM: 6240, durationSec: 2010, workoutUuid: null, ...over }) as CorosActivity;
  it('tilbyder kun løb fra uret, der ikke er logget, nyeste først', () => {
    const list = [activity('a', '2026-11-02'), activity('b', '2026-11-04'), activity('gammel', '2026-10-20'), activity('styrke', '2026-11-04', { sportType: 402 }), activity('koblet', '2026-11-03', { workoutUuid: 'x' }), activity('uden-distance', '2026-11-01', { distanceM: null })];
    expect(unloggedRuns([], list, today).map((a) => a.id)).toEqual(['b', 'a']);
    expect(unloggedRuns([workout({ date: '2026-11-04', type: 'løb', distance_km: 6.2 })], list, today).map((a) => a.id)).toEqual(['a']);
    expect(unloggedRuns([workout({ date: '2026-11-04', type: 'løb', finished_at: null })], list, today).map((a) => a.id)).toEqual(['a']);
  });
  it('siger, hvornår der sidst blev målt', () => {
    expect([agoText('2026-11-04', today), agoText('2026-11-03', today), agoText('2026-10-27', today)]).toEqual(['i dag', 'i går', 'for 8 dage siden']);
    expect([dayText('2026-11-04', today), dayText('2026-10-31', today), dayText('2026-10-20', today)]).toEqual(['i dag', 'i lørdags', '20. okt.']);
  });
  it('tager den seneste score for hver monitor', () => {
    const s = (monitor_id: number, date: string, score: number, at: string, deleted_at: string | null = null) => ({ monitor_id, date, score, kind: 'under', deleted_at, updated_at: at });
    expect(lastPain([s(1, '2026-11-02', 2, '08'), s(1, '2026-11-02', 3, '18'), s(1, '2026-11-03', 9, '08', 'x'), s(2, '2026-11-04', 5, '08')], 1)?.score).toBe(3);
    expect(lastPain([], 1)).toBeUndefined();
  });
});
