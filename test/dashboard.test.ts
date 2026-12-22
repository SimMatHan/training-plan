import { describe, expect, it } from 'vitest';
import type { CorosActivity } from '../shared/coros';
import type { ProgressData } from '../shared/progress';
import type { Workout } from '../shared/records.schema';
import { latestTraining, upcomingEvents } from '../src/logic/dashboard';

const goal = (over: object) => ({ uuid: 'g1', title: 'Mål', kind: 'løb', status: 'aktiv', target_date: '2030-05-01', deleted_at: null, ...over });
const ms = (over: object) => ({ uuid: 'm1', goal_uuid: 'g1', title: 'Milepæl', kind: 'løb', date: '2030-05-01', deleted_at: null, ...over });
const events = (over: object) => upcomingEvents({ today: '2030-04-01', goals: [], milestones: [], plan: null, ...over } as unknown as ProgressData);

describe('næste løb eller mål', () => {
  it('er tom uden mål, løb og løbsdato', () => {
    expect(events({})).toEqual([]);
  });
  it('viser samme dag én gang og foretrækker målets navn', () => {
    const list = events({ goals: [goal({ title: 'Halvmaraton' })], milestones: [ms({ title: 'Løbet' })], plan: { raceDate: '2030-05-01' } });
    expect(list).toEqual([{ date: '2030-05-01', title: 'Halvmaraton', from: 'mål', href: '/maal/g1', daysLeft: 30 }]);
  });
  it('beholder to mål samme dag', () => {
    expect(events({ goals: [goal({}), goal({ uuid: 'g2', title: 'Andet' })] })).toHaveLength(2);
  });
  it('tager det nærmeste først og springer det overståede, droppede og procesmål over', () => {
    const list = events({
      goals: [goal({ target_date: '2030-03-31' }), goal({ status: 'droppet', target_date: '2030-04-02' }), goal({ kind: 'proces', target_date: '2030-04-03' })],
      milestones: [ms({ date: '2030-04-10' }), ms({ kind: 'blokering', date: '2030-04-04' })],
      plan: { raceDate: '2030-04-01' },
    });
    expect(list.map((e) => [e.from, e.daysLeft])).toEqual([
      ['plan', 0],
      ['milepæl', 9],
    ]);
  });
});

const w = (over: object) => ({ uuid: 'w1', type: 'løb', date: '2030-04-01', started_at: null, finished_at: '2030-04-01T10:00:00Z', skipped_at: null, deleted_at: null, coros_activity_id: null, ...over }) as unknown as Workout;
const a = (over: object) => ({ id: '1', sportType: 100, date: '2030-04-01', startedAt: '2030-04-01T09:00:00Z', workoutUuid: null, ...over }) as unknown as CorosActivity;

describe('seneste træning', () => {
  it('er null uden data', () => {
    expect(latestTraining([], [])).toBeNull();
  });
  it('samler loggen og uret, når de hører sammen', () => {
    const r = latestTraining([w({})], [a({ workoutUuid: 'w1' })]);
    expect([r?.workout?.uuid, r?.activity?.id]).toEqual(['w1', '1']);
  });
  it('viser urets træning alene, når den er nyere end loggen', () => {
    const r = latestTraining([w({})], [a({ id: '2', date: '2030-04-02' })]);
    expect([r?.date, r?.workout, r?.activity?.id]).toEqual(['2030-04-02', null, '2']);
  });
  it('tæller ikke igangværende, sprunget over, slettede og mobilitet', () => {
    expect(latestTraining([w({ finished_at: null }), w({ skipped_at: 'x' }), w({ deleted_at: 'x' }), w({ type: 'mobilitet' })], [])).toBeNull();
  });
  it('viser loggen uden måling, når to løb fra uret kan passe', () => {
    const r = latestTraining([w({})], [a({}), a({ id: '2' })]);
    expect([r?.workout?.uuid, r?.activity]).toEqual(['w1', null]);
  });
});
