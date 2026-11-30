// Smerte-trafiklysets regel (shared/painRules.ts) og vurderingen over træningerne (shared/pain.ts).
import { describe, expect, it } from 'vitest';
import { assessPain } from '../shared/pain';
import { DEFAULT_THRESHOLDS as D, morningScale, morningTrend, ruleText, thresholdsOf, thresholdsProblem, trafficLight, type PainLight } from '../shared/painRules';
import { PainScore, Workout, type PainScore as PS, type Workout as W } from '../shared/records.schema';

const light = (under: number | null, morning: number | null, previous?: PainLight) => trafficLight({ under, morning }, D, previous);

describe('trafiklyset for én session', () => {
  it('under: 3 er grøn, 4 og 5 gul, 6 rød', () => {
    expect(light(3, 0)).toBe('grøn');
    expect(light(4, 0)).toBe('gul');
    expect(light(5, 0)).toBe('gul');
    expect(light(6, 0)).toBe('rød');
  });

  it('morgen: 2 er grøn, 3 og 4 gul, 5 rød', () => {
    expect(light(0, 2)).toBe('grøn');
    expect(light(0, 3)).toBe('gul');
    expect(light(0, 4)).toBe('gul');
    expect(light(0, 5)).toBe('rød');
  });

  it('det værste af under og morgen afgør farven', () => {
    expect(light(3, 2)).toBe('grøn');
    expect(light(5, 4)).toBe('gul');
    expect(light(2, 6)).toBe('rød');
    expect(light(7, 1)).toBe('rød');
  });

  it('gul efter gul (eller rød) er rød; grøn imellem bryder rækken', () => {
    expect(light(4, 0, 'gul')).toBe('rød');
    expect(light(0, 3, 'rød')).toBe('rød');
    expect(light(4, 0, 'grøn')).toBe('gul');
    expect(light(1, 1, 'gul')).toBe('grøn');
    // Kun gul eller rød lige før tæller med i rækken.
    expect(light(4, 0, 'afventer')).toBe('gul');
  });

  it('mangler morgenscoren: afventer; mangler scoren under: ukendt', () => {
    expect(light(3, null)).toBe('afventer');
    expect(light(null, 2)).toBe('ukendt');
    expect(light(null, null)).toBe('ukendt');
  });

  it('en kendt score i det gule eller røde område tæller, selv om den anden mangler', () => {
    expect(light(5, null)).toBe('gul');
    expect(light(6, null)).toBe('rød');
    expect(light(null, 4)).toBe('gul');
    expect(light(null, 5)).toBe('rød');
    expect(light(5, null, 'gul')).toBe('rød');
  });

  it('bruger monitorens egne grænser', () => {
    const loose = { greenMaxUnder: 4, greenMaxMorning: 3, yellowMaxUnder: 6, yellowMaxMorning: 5 };
    expect(trafficLight({ under: 4, morning: 3 }, loose)).toBe('grøn');
    expect(trafficLight({ under: 6, morning: 0 }, loose)).toBe('gul');
    expect(trafficLight({ under: 0, morning: 6 }, loose)).toBe('rød');
    expect(thresholdsOf({ thresholds: loose })).toBe(loose);
    expect(thresholdsOf({})).toBe(D);
    expect(thresholdsOf(undefined)).toBe(D);
  });

  it('har standardgrænserne 3/2 og 5/4 og afviser ugyldige grænser', () => {
    expect(D).toEqual({ greenMaxUnder: 3, greenMaxMorning: 2, yellowMaxUnder: 5, yellowMaxMorning: 4 });
    expect(thresholdsProblem(D)).toBeNull();
    expect(thresholdsProblem({ ...D, greenMaxUnder: 6 })).toMatch(/under træning/);
    expect(thresholdsProblem({ ...D, greenMaxMorning: 5 })).toMatch(/morgenen/);
    expect(thresholdsProblem({ ...D, yellowMaxMorning: 11 })).toMatch(/0 til 10/);
    expect(thresholdsProblem({ ...D, greenMaxUnder: 2.5 })).toMatch(/hele tal/);
  });

  it('beskriver reglen og morgenskalaen ud fra grænserne', () => {
    expect(ruleText(D)).toEqual({
      grøn: 'under højst 3/10 og morgenen efter højst 2/10',
      gul: 'under 4–5/10 eller morgenen efter 3–4/10',
      rød: 'under mindst 6/10, morgenen efter mindst 5/10, eller gul to sessioner i træk',
    });
    expect(morningScale(D)).toBe('0–2 normal ømhed · 3–4 mere end normalt · 5+ smerte');
    expect(morningScale({ ...D, greenMaxMorning: 3, yellowMaxMorning: 3 })).toBe('0–3 normal ømhed · 4+ smerte');
  });
});

describe('tendens i morgenscorerne', () => {
  const s = (date: string, score: number) => ({ date, score });

  it('er stigende, når de sidste 7 dage ligger mindst 1 over de 7 dage før', () => {
    const t = morningTrend([s('2026-11-17', 0), s('2026-11-19', 1), s('2026-11-24', 1), s('2026-11-27', 2), s('2026-11-30', 2)], '2026-11-30');
    expect(t).toEqual({ recent: 1.67, before: 0.5, rising: true });
  });

  it('er ikke stigende under 1, ved fald, eller uden scorer i begge vinduer', () => {
    expect(morningTrend([s('2026-11-20', 1), s('2026-11-28', 1.5)], '2026-11-30').rising).toBe(false);
    expect(morningTrend([s('2026-11-20', 3), s('2026-11-28', 0)], '2026-11-30').rising).toBe(false);
    expect(morningTrend([s('2026-11-28', 4)], '2026-11-30')).toEqual({ recent: 4, before: null, rising: false });
    expect(morningTrend([s('2026-11-10', 0), s('2026-11-28', 4)], '2026-11-30').rising).toBe(false);
  });

  it('har præcis 7 dage i hvert vindue', () => {
    // 24/11–30/11 er de sidste 7 dage; 17/11–23/11 de 7 før. 16/11 tæller ikke med.
    const t = morningTrend([s('2026-11-16', 9), s('2026-11-17', 0), s('2026-11-23', 0), s('2026-11-24', 1)], '2026-11-30');
    expect(t).toEqual({ recent: 1, before: 0, rising: true });
  });
});

// ─── Over træningerne ───────────────────────────────────────────────────────

const ts = '2026-11-01T10:00:00.000Z';
let n = 0;
const id = () => `80000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const LYSKE = { id: 1 };

const workout = (date: string, type: W['type'] = 'styrke', hour = 16): W =>
  Workout.parse({
    uuid: id(),
    planned_session_id: null,
    plan_version: 1,
    week_no: null,
    date,
    started_at: `${date}T${String(hour).padStart(2, '0')}:00:00.000Z`,
    finished_at: `${date}T${String(hour + 1).padStart(2, '0')}:00:00.000Z`,
    type,
    rpe: null,
    note: null,
    source: 'app',
    external_id: null,
    distance_km: null,
    duration_sec: null,
    avg_hr: null,
    updated_at: ts,
  });
const nextDay = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
/** En træning med score under og morgenen efter (null = ikke givet). */
function session(date: string, u: number | null, m: number | null, type: W['type'] = 'styrke', hour = 16): { w: W; scores: PS[] } {
  const w = workout(date, type, hour);
  const scores: PS[] = [];
  if (u != null) scores.push(PainScore.parse({ uuid: id(), monitor_id: 1, workout_uuid: w.uuid, date, kind: 'under', score: u, updated_at: ts }));
  if (m != null) scores.push(PainScore.parse({ uuid: id(), monitor_id: 1, workout_uuid: w.uuid, date: nextDay(date), kind: 'morgen', score: m, updated_at: ts }));
  return { w, scores };
}
const assess = (list: { w: W; scores: PS[] }[], monitor = LYSKE) =>
  assessPain(
    list.map((x) => x.w),
    list.flatMap((x) => x.scores),
    monitor,
  ).map((a) => `${a.date} ${a.light}`);

describe('trafiklyset over træningerne', () => {
  it('gul → gul er rød, gul → grøn → gul er ikke', () => {
    expect(assess([session('2026-11-02', 4, 0), session('2026-11-04', 0, 3)])).toEqual(['2026-11-02 gul', '2026-11-04 rød']);
    expect(assess([session('2026-11-02', 4, 0), session('2026-11-04', 1, 1), session('2026-11-06', 0, 3)])).toEqual([
      '2026-11-02 gul',
      '2026-11-04 grøn',
      '2026-11-06 gul',
    ]);
  });

  it('manglende morgenscore giver afventer (også når dagen er gået)', () => {
    expect(assess([session('2026-11-02', 2, null)])).toEqual(['2026-11-02 afventer']);
  });

  it('en træning med kun morgenscore er ukendt; en uden scorer er ikke med', () => {
    expect(assess([session('2026-11-02', null, 1), session('2026-11-03', null, null)])).toEqual(['2026-11-02 ukendt']);
  });

  it('bruger grænserne fra monitoren', () => {
    const strict = { id: 1, thresholds: { greenMaxUnder: 3, greenMaxMorning: 0, yellowMaxUnder: 5, yellowMaxMorning: 4 } };
    expect(assess([session('2026-11-02', 1, 1)], strict)).toEqual(['2026-11-02 gul']);
    expect(assess([session('2026-11-02', 1, 1)])).toEqual(['2026-11-02 grøn']);
  });

  it('Simons november for venstre lyske er grøn efter den nye regel (uge 6 og 17/11 og 19/11)', () => {
    // Scorerne som i appen pr. 30/11 (under/morgen). Under den gamle regel var 10/11, 17/11, 22/11 og 28/11 gule
    // og 19/11 og 29/11 røde.
    const november = [
      session('2026-11-02', 1, 0),
      session('2026-11-05', 1, 0),
      session('2026-11-10', 1, 1),
      session('2026-11-12', 0, 0),
      session('2026-11-14', 1, 0),
      session('2026-11-15', 3, 0, 'løb'),
      session('2026-11-17', 0, 1),
      session('2026-11-19', 1, 1, 'styrke', 8),
      session('2026-11-19', 0, null, 'løb', 17),
      session('2026-11-21', 1, 0),
      session('2026-11-22', 3, 1, 'løb'),
      session('2026-11-24', 0, 0),
      session('2026-11-26', 1, 0),
      session('2026-11-28', 1, 1),
      session('2026-11-29', 3, 1, 'løb'),
    ];
    expect(assess(november)).toEqual([
      '2026-11-02 grøn',
      '2026-11-05 grøn',
      '2026-11-10 grøn',
      '2026-11-12 grøn',
      '2026-11-14 grøn',
      '2026-11-15 grøn',
      '2026-11-17 grøn',
      '2026-11-19 grøn',
      // Løbet 19/11 fik aldrig en morgenscore.
      '2026-11-19 afventer',
      '2026-11-21 grøn',
      '2026-11-22 grøn',
      '2026-11-24 grøn',
      '2026-11-26 grøn',
      '2026-11-28 grøn',
      '2026-11-29 grøn',
    ]);
  });
});
