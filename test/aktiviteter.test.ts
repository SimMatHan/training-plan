import { describe, expect, it } from 'vitest';
import { activityType } from '../src/logic/log';
import { dayEntries } from '../src/logic/calendar';
import type { Workout } from '../shared/records.schema';
import { PlanSchema } from '../shared/plan.schema';
import planJson from '../plan/plan.v1.json';

describe('aktiviteter uden for planen', () => {
  it('kender løb og mobilitet på navnet, og resten er kondition', () => {
    expect(activityType(' løb ')).toBe('løb');
    expect(activityType('Mobilitet')).toBe('mobilitet');
    expect(activityType('Spinning')).toBe('cardio');
    expect(activityType('Padel')).toBe('cardio');
  });

  it('viser mobilitet, der er taget, før planen begynder', () => {
    const plan = PlanSchema.parse(planJson);
    const date = '2026-09-20';
    expect(date < plan.startDate).toBe(true);
    const w = { uuid: 'a', date, type: 'mobilitet', planned_session_id: 'mobilitet', week_no: null, activity: null, started_at: null, finished_at: `${date}T08:00:00.000Z`, skipped_at: null, deleted_at: null } as unknown as Workout;
    const [entry] = dayEntries(plan, [w], [], date, date, date).get(date) ?? [];
    expect(entry).toMatchObject({ state: 'lavet', category: 'mobility' });
  });
});
