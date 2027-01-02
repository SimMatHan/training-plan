import { describe, expect, it } from 'vitest';
import type { ExerciseHistoryEntry } from '../shared/history';
import type { SetLog, Workout } from '../shared/records.schema';
import type { ResolvedSlot } from '../shared/resolve';
import { currentExercise, totalProgress, type ExerciseStep } from '../src/logic/progress';
import { delta, durationOf, plannedRpe, previousSame, sessionRecords, setCountOf, volumeOf } from '../src/logic/summary';
import { bestSet } from '../src/logic/wheel';

const set = (exercise_id: string, set_no: number, over: Partial<SetLog> = {}) =>
  ({ uuid: `${exercise_id}-${set_no}-${over.side ?? ''}`, workout_uuid: 'nu', exercise_id, set_no, side: null, weight_kg: null, reps: null, seconds: null, rpe: null, done: true, updated_at: `2030-01-07T10:${String(set_no).padStart(2, '0')}:00.000Z`, deleted_at: null, ...over }) as SetLog;
const workout = (uuid: string, date: string, over: Partial<Workout> = {}) =>
  ({ uuid, date, type: 'styrke', planned_session_id: 'styrke-a', started_at: `${date}T16:00:00.000Z`, finished_at: `${date}T16:41:00.000Z`, skipped_at: null, deleted_at: null, ...over }) as Workout;

describe('øvelsen, man er nået til', () => {
  const step = (slotId: string, exerciseId: string, done: number, total = 3): ExerciseStep => ({ slotId, exerciseId, no: 1, done, total, nextSet: done < total ? done + 1 : null });

  it('er den første ufærdige, indtil der er logget noget', () => {
    expect(currentExercise([step('1', 'a', 3), step('2', 'b', 0), step('3', 'c', 0)], [])?.exerciseId).toBe('b');
  });
  it('bliver ved den seneste øvelse, også når den tages uden for rækkefølgen', () => {
    expect(currentExercise([step('1', 'a', 1), step('2', 'b', 0), step('3', 'c', 1)], [set('a', 1), set('c', 2)])?.exerciseId).toBe('c');
  });
  it('går videre, når den er færdig, og forfra efter den sidste', () => {
    const steps = [step('1', 'a', 1), step('2', 'b', 3), step('3', 'c', 0)];
    expect(currentExercise(steps, [set('b', 3)])?.exerciseId).toBe('c');
    expect(currentExercise([steps[0], steps[1], step('3', 'c', 3)], [set('c', 3)])?.exerciseId).toBe('a');
    expect(currentExercise([step('1', 'a', 3)], [set('a', 3)])).toBeNull();
  });
  it('skifter mellem øvelserne i et superset', () => {
    const at = (a: number, b: number, last: string) => currentExercise([step('1', 'a', a), step('1', 'b', b), step('2', 'c', 0)], [set(last, 1)])?.exerciseId;
    expect([at(0, 0, 'x'), at(1, 0, 'a'), at(1, 1, 'b'), at(3, 2, 'a'), at(3, 3, 'b')]).toEqual(['a', 'b', 'a', 'b', 'c']);
  });
  it('ser bort fra sæt, der er fortrudt', () => {
    expect(currentExercise([step('1', 'a', 1), step('2', 'b', 0)], [set('a', 1), set('b', 2, { done: false })])?.exerciseId).toBe('a');
  });
  it('lægger fremdriften sammen', () => {
    expect(totalProgress([step('1', 'a', 1), step('2', 'b', 2, 4)])).toEqual({ done: 3, total: 7 });
  });
});

describe('dagens tal', () => {
  it('tæller kun færdige sæt, og begge sider som ét', () => {
    const sets = [set('a', 1, { weight_kg: 50, reps: 8 }), set('a', 2, { weight_kg: 50, reps: 8, done: false }), set('b', 1, { side: 'H', weight_kg: 10, reps: 8 }), set('b', 1, { side: 'V', weight_kg: 10, reps: 8 })];
    expect([volumeOf(sets), setCountOf(sets)]).toEqual([560, 2]);
  });
  it('viser ingen varighed for en træning logget bagefter', () => {
    expect(durationOf(workout('w', '2030-01-07'), 0)).toBe(41 * 60_000);
    expect(durationOf({ started_at: '2030-01-07T16:00:00Z', finished_at: null }, Date.parse('2030-01-07T16:05:00Z'))).toBe(300_000);
    expect(durationOf({ started_at: '2030-01-07T16:00:00Z', finished_at: '2030-01-08T16:00:00Z' }, 0)).toBeNull();
    expect(durationOf({ started_at: null, finished_at: '2030-01-08T16:00:00Z' }, 0)).toBeNull();
  });
});

describe('sammenligning med sidst', () => {
  const now = workout('nu', '2030-01-14', { finished_at: null });
  it('finder det seneste afsluttede pas af samme slags før dette', () => {
    const list = [
      now,
      workout('gammel', '2029-12-31'),
      workout('sidst', '2030-01-07'),
      workout('andet', '2030-01-10', { planned_session_id: 'styrke-b' }),
      workout('åben', '2030-01-11', { finished_at: null }),
      workout('sprunget', '2030-01-12', { skipped_at: 'x' }),
      workout('slettet', '2030-01-12', { deleted_at: 'x' }),
      workout('efter', '2030-01-21'),
    ];
    expect(previousSame(now, list)?.uuid).toBe('sidst');
    expect(previousSame(now, [now])).toBeUndefined();
    expect(previousSame(workout('x', '2030-01-14', { planned_session_id: null }), list)).toBeUndefined();
  });
  it('siger forskellen i ord, og intet uden et tal fra sidst', () => {
    expect([delta.volume(5840, 5520), delta.volume(5000, 6200), delta.volume(5000, 5000), delta.volume(5000, null), delta.volume(5000, 0)]).toEqual(['+320 kg', '−1.200 kg', 'som sidst', null, null]);
    expect([delta.minutes(41 * 60_000, 43 * 60_000), delta.minutes(45 * 60_000, 43 * 60_000), delta.minutes(60_000, 60_400), delta.minutes(null, 1)]).toEqual(['2 min kortere', '2 min længere', 'som sidst', null]);
    expect([delta.sets(17, 17), delta.sets(18, 17), delta.sets(15, 17), delta.sets(15, null)]).toEqual(['som sidst', '1 mere', '2 færre', null]);
  });
});

describe('nye rekorder', () => {
  const entry = (workoutUuid: string, sets: SetLog[], variant: string | null = null) => ({ workoutUuid, sets, variant }) as ExerciseHistoryEntry;
  const kind = () => 'weight_reps' as const;
  const today = [set('a', 1, { weight_kg: 14, reps: 8 }), set('a', 2, { weight_kg: 12, reps: 8 })];

  it('er et sæt, der slår alle tidligere; første gang og uafgjort er ikke', () => {
    const before = [set('a', 1, { weight_kg: 12, reps: 8 })];
    const found = sessionRecords('nu', today, new Map([['a', [entry('nu', today), entry('før', before)]]]), kind);
    expect(found.map((r) => [r.now.weight_kg, r.before.weight_kg])).toEqual([[14, 12]]);
    expect(sessionRecords('nu', today, new Map([['a', [entry('nu', today)]]]), kind)).toEqual([]);
    expect(sessionRecords('nu', today, new Map([['a', [entry('før', today)]]]), kind)).toEqual([]);
    expect(sessionRecords('nu', today.map((s) => ({ ...s, done: false })), new Map([['a', [entry('før', before)]]]), kind)).toEqual([]);
  });
  it('sammenligner kun med samme mulighed for "X eller Y"', () => {
    const histories = new Map([['a', [entry('før', [set('a', 1, { weight_kg: 40, reps: 8 })], 'kabel'), entry('før2', [set('a', 1, { weight_kg: 10, reps: 8 })], 'håndvægt')]]]);
    expect(sessionRecords('nu', today, histories, kind, () => 'håndvægt')).toHaveLength(1);
    expect(sessionRecords('nu', today, histories, kind, () => 'kabel')).toHaveLength(0);
  });
  it('tager det første af de bedste sæt', () => {
    expect(bestSet([set('a', 1, { seconds: 30 }), set('a', 2, { seconds: 45 }), set('a', 3, { seconds: 45 })], 'time')?.set_no).toBe(2);
    expect(bestSet([], 'time')).toBeUndefined();
  });
});

describe('planens RPE', () => {
  const slot = (...doses: object[]) => ({ exercises: doses.map((intensity) => ({ planned: { dose: { intensity } } })) }) as unknown as ResolvedSlot;
  it('går fra øvelsernes laveste til højeste, og mangler, når planen ikke siger det', () => {
    expect(plannedRpe([slot({ kind: 'rpe', min: 7, max: 7 })])).toBe('7');
    expect(plannedRpe([slot({ kind: 'rpe', min: 7, max: 7.5 }, { kind: 'pct1rm', min: 70, max: 80 }), slot({ kind: 'rpe', min: 6, max: 6 })])).toBe('6–7,5');
    expect(plannedRpe([slot({ kind: 'pct1rm', min: 70, max: 80 })])).toBeUndefined();
  });
});
