import { describe, expect, it } from 'vitest';
import type { PainAssessment } from '../shared/pain';
import { DEFAULT_THRESHOLDS, type PainLight } from '../shared/painRules';
import type { PainScore } from '../shared/records.schema';
import type { DayEntry } from '../src/logic/calendar';
import { currentAssessment, dayDots, dayTone, morningWord, recentMornings, redByStreak } from '../src/logic/today';

const a = (light: PainLight, over: Partial<PainAssessment> = {}): PainAssessment => ({ monitorId: 1, workoutUuid: 'w', date: '2030-01-01', weekNo: 1, plannedSessionId: null, during: 2, morning: 1, light, ...over });

describe('smertelyset på I dag', () => {
  it('er den seneste vurdering, når den seneste farve er grøn', () => {
    expect(currentAssessment([])).toBeUndefined();
    expect(currentAssessment([a('gul'), a('grøn'), a('afventer')])?.light).toBe('afventer');
  });
  it('bliver ved med at være gult eller rødt, mens en ny træning venter på sin morgenscore', () => {
    expect(currentAssessment([a('grøn'), a('gul', { workoutUuid: 'x' }), a('afventer')])).toMatchObject({ light: 'gul', workoutUuid: 'x' });
    expect(currentAssessment([a('rød'), a('ukendt')])?.light).toBe('rød');
  });
  it('kender forskel på rødt af scoren og rødt af gul to gange i træk', () => {
    expect(redByStreak(a('rød', { during: 4, morning: 1 }), DEFAULT_THRESHOLDS)).toBe(true);
    expect(redByStreak(a('rød', { during: 7, morning: null }), DEFAULT_THRESHOLDS)).toBe(false);
    expect(redByStreak(a('gul', { during: 4 }), DEFAULT_THRESHOLDS)).toBe(false);
  });
});

describe('seneste morgener', () => {
  const s = (date: string, score: number, over: object = {}) => ({ date, score, kind: 'morgen', monitor_id: 1, deleted_at: null, ...over }) as unknown as PainScore;
  it('tager de fem nyeste for monitoren, ældste først, med farve efter grænserne', () => {
    const list = recentMornings([s('2030-01-06', 5), s('2030-01-01', 0), s('2030-01-02', 1), s('2030-01-03', 2), s('2030-01-04', 3), s('2030-01-05', 4), s('2030-01-07', 9, { monitor_id: 2 }), s('2030-01-08', 9, { deleted_at: 'x' }), s('2030-01-09', 9, { kind: 'under' })], 1, DEFAULT_THRESHOLDS);
    expect(list.map((m) => [m.score, m.light])).toEqual([[1, 'grøn'], [2, 'grøn'], [3, 'gul'], [4, 'gul'], [5, 'rød']]);
  });
});

describe('morgenscoren i ord', () => {
  it('følger monitorens grænser', () => {
    expect([0, 2, 3, 4, 5, 10].map((n) => morningWord(n, DEFAULT_THRESHOLDS))).toEqual(['normal ømhed', 'normal ømhed', 'mere end normalt', 'mere end normalt', 'smerte', 'smerte']);
    expect(morningWord(1, { ...DEFAULT_THRESHOLDS, greenMaxMorning: 0, yellowMaxMorning: 1 })).toBe('mere end normalt');
  });
});

describe('dagens farve', () => {
  it('følger passet, og er grå ved gul eller rød smerte', () => {
    expect(dayTone(['styrke'], ['grøn'])).toBe('strength');
    expect(dayTone(['cardio', 'styrke'], [undefined])).toBe('run');
    expect(dayTone(['mobilitet'], ['afventer'])).toBe('mobility');
    expect(dayTone([], [])).toBe('rest');
    expect(dayTone(['løb'], ['grøn', 'gul'])).toBe('pain');
  });
});

describe('ugebåndets prikker', () => {
  const e = (title: string, state: DayEntry['state'], kind: string) => ({ title, state, session: { kind } }) as unknown as DayEntry;
  it('er fyldt for lavet, ring for planlagt og grå for misset eller sprunget over', () => {
    expect(dayDots([e('Styrke A', 'lavet', 'styrke'), e('Tærskel', 'planlagt', 'løb'), e('Yoga', 'sprunget-over', 'mobilitet')])).toEqual({
      dots: [{ kind: 'done', tone: 'strength' }, { kind: 'planned', tone: 'run' }, { kind: 'missed', tone: 'mobility' }],
      text: 'Styrke A lavet, Tærskel planlagt, Yoga sprunget over',
    });
    expect(dayDots([])).toEqual({ dots: [], text: 'fri' });
  });
});
