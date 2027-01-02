import { describe, expect, it } from 'vitest';
import type { ScheduledSession, Session } from '../shared/plan.schema';
import { plannedKm, sessionDetail } from '../src/lib/sessions';

const run = (over: object = {}) => ({ id: 'lob', name: 'Løb, roligt', kind: 'løb', code: 'R', workoutType: 'Roligt løb', mainSet: 'Distance efter ugen, roligt', ...over }) as unknown as Session;
const on = (label: string, over: object = {}) => ({ sessionId: 'lob', day: 3, label, optional: false, ...over }) as ScheduledSession;
const km = (label: string, over: object = {}) => plannedKm(on(label, over), run());
const exactly = (n: number) => ({ min: n, max: n });

describe('løbets planlagte kilometer', () => {
  it('læses af ugeplanens tekst', () => {
    expect(km('Rolig 5 km')).toEqual(exactly(5));
    expect(km('Rolig 4 km (før styrke)')).toEqual(exactly(4));
    expect(km('Lang tur 16 km (sidste 3 km i HM-tempo)')).toEqual(exactly(16));
    expect(km('PRAG HALVMARATON 21,1 km')).toEqual(exactly(21.1));
    expect(km('Rolig 5–6 km')).toEqual({ min: 5, max: 6 });
  });
  it('forveksler ikke intervaller, meter og fart med løbets længde', () => {
    expect(km('6 km inkl. 3 × 1,2 km tærskel')).toEqual(exactly(6));
    expect(km('Rolig 6 km + 6 × 100 m stigningsløb')).toEqual(exactly(6));
    expect(km('3 × 1 km tærskel')).toBeNull();
    expect(km('Løb ved 12 km/t')).toBeNull();
    expect(km('2 km + 5 km')).toBeNull();
    expect(km('Tærskel')).toBeNull();
  });
  it('måldistancen går forud, og et mål i minutter får ingen kilometer', () => {
    expect(km('Rolig 5 km', { targetKm: exactly(7) })).toEqual(exactly(7));
    expect(km('30 min (ca. 5 km)', { targetMin: exactly(30) })).toBeNull();
    expect(plannedKm(on('Styrke 5 km'), run({ kind: 'styrke' }))).toBeNull();
  });
});

describe('detaljelinjen for løb', () => {
  it('viser kilometer og intervaller fra teksten', () => {
    expect(sessionDetail(on('Rolig 5 km'), run())).toBe('R · 5 km');
    expect(sessionDetail(on('6 km inkl. 3 × 1 km tærskel'), run({ code: 'T' }))).toBe('T · 6 km · inkl. 3 × 1 km tærskel');
    expect(sessionDetail(on('6 km inkl. 3 × 1 km tærskel'), run({ code: 'T' }), { km: false })).toBe('T · inkl. 3 × 1 km tærskel');
  });
  it('er uændret uden kilometer og med måldistance', () => {
    expect(sessionDetail(on('T2'), run({ code: 'T2', mainSet: '3 × 10 min' }))).toBe('T2 · 3 × 10 min');
    expect(sessionDetail(on('L1+ (11 km)', { targetKm: exactly(11) }), run({ code: 'L1+' }))).toBe('L1+ · 11 km');
  });
});
