// Fase 6, milepæl 4: mål og milepæle i kalenderfeedet.
import ICAL from 'ical.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { approveGoalProposal, createGoalProposal } from '../worker/services/goals/proposals';
import { listGoals, listMilestones } from '../worker/services/goals/records';
import { buildCalendarFeed, setCalendarGoalToggles } from '../worker/services/calendar';
import { call, createWorld, type World } from './world';

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const TODAY = '2026-12-21';
const ORIGIN = 'https://traeningsnav.test';

async function propose(athleteId: number, ops: unknown[], at: string) {
  const p = await createGoalProposal(w.db, athleteId, { summary: 'Test', rationale: 'x', ops }, TODAY, at);
  await approveGoalProposal(w.db, athleteId, p.id, TODAY, at);
}

const PRAG = [
  { op: 'opret_maal', ref: 'prag', titel: 'Prag halvmaraton', type: 'løb', prioritet: 'A', dato: '2027-04-03', metricKey: 'prognose_halvmaraton_sek', maal: 6300 },
  { op: 'opret_milepael', goalRef: 'prag', type: 'løb', dato: '2027-04-03', titel: 'Prag halvmaraton' },
  { op: 'opret_milepael', goalRef: 'prag', type: 'checkpoint', dato: '2027-02-01', titel: 'Halvvejs', kriterie: 'Prognose under 1:47' },
];
const HIP = [{ op: 'opret_maal', titel: 'Hip thrust 120 kg', type: 'styrke', exerciseId: 'hip-thrust', prioritet: 'B', dato: '2027-03-01', metricKey: 'e1rm:hip-thrust', maal: 120 }];
const SKI = [{ op: 'opret_milepael', type: 'blokering', dato: '2027-02-13', slutdato: '2027-02-20', titel: 'Skiferie' }];

async function events(athleteId: number) {
  const ics = await buildCalendarFeed(w.db, athleteId, { origin: ORIGIN, now: new Date('2026-12-21T10:00:00Z') });
  const comp = new ICAL.Component(ICAL.parse(ics));
  return comp.getAllSubcomponents('vevent').map((v) => ({
    uid: v.getFirstPropertyValue('uid') as string,
    summary: v.getFirstPropertyValue('summary') as string,
    description: v.getFirstPropertyValue('description') as string,
    start: String(v.getFirstPropertyValue('dtstart')),
    end: String(v.getFirstPropertyValue('dtend')),
    sequence: Number(v.getFirstPropertyValue('sequence')),
  }));
}
const goalEvents = async (athleteId: number) => (await events(athleteId)).filter((e) => /^(goal|ms)-/.test(e.uid));

describe('mål i kalenderen', () => {
  it('ét event pr. mål og milepæl med stabile UID’er; løbet står kun som 🏁', async () => {
    await propose(w.simon.athleteId, [...PRAG, ...HIP, ...SKI], '2026-12-21T10:00:00.000Z');
    const goals = await listGoals(w.db, w.simon.athleteId);
    const ms = await listMilestones(w.db, w.simon.athleteId);
    const hip = goals.find((g) => g.kind === 'styrke')!;
    const race = ms.find((m) => m.kind === 'løb')!;
    const ski = ms.find((m) => m.kind === 'blokering')!;
    const ev = await goalEvents(w.simon.athleteId);
    expect(ev.map((e) => [e.summary, e.start])).toEqual([
      ['✅ Checkpoint: Halvvejs', '2027-02-01'],
      ['⛔ Skiferie', '2027-02-13'],
      ['🎯 Hip thrust 120 kg (B)', '2027-03-01'],
      ['🏁 Prag halvmaraton', '2027-04-03'],
    ]);
    expect(ev.find((e) => e.uid === `goal-${hip.uuid}@traeningsnav`)).toBeDefined();
    const raceEvent = ev.find((e) => e.uid === `ms-${race.uuid}@traeningsnav`)!;
    expect(raceEvent.description).toContain('A-mål: Prag halvmaraton');
    expect(raceEvent.description).toContain('Kriterium: Prognose halvmaraton ≤ 1:45:00');
    // Blokeringen dækker 13.–20. feb (DTEND er dagen efter).
    expect(ev.find((e) => e.uid === `ms-${ski.uuid}@traeningsnav`)!.end).toBe('2027-02-21');
    // Prag-målet har ingen egen 🎯-event (løbet dækker datoen).
    expect(ev.filter((e) => e.summary.includes('Prag'))).toHaveLength(1);
  });

  it('en ny dato beholder UID’et og får højere SEQUENCE', async () => {
    await propose(w.simon.athleteId, HIP, '2026-12-21T10:00:00.000Z');
    const [before] = await goalEvents(w.simon.athleteId);
    const goal = (await listGoals(w.db, w.simon.athleteId))[0];
    await propose(w.simon.athleteId, [{ op: 'ret_maal', goalId: goal.uuid, dato: '2027-03-15' }], '2026-12-22T09:00:00.000Z');
    const [after] = await goalEvents(w.simon.athleteId);
    expect(after.uid).toBe(before.uid);
    expect(after.start).toBe('2027-03-15');
    expect(after.sequence).toBeGreaterThan(before.sequence);
  });

  it('et droppet mål forsvinder med sine milepæle; et opnået bliver stående', async () => {
    await propose(w.simon.athleteId, [...PRAG, ...HIP], '2026-12-21T10:00:00.000Z');
    const goals = await listGoals(w.db, w.simon.athleteId);
    const prag = goals.find((g) => g.kind === 'løb')!;
    const hip = goals.find((g) => g.kind === 'styrke')!;
    await propose(
      w.simon.athleteId,
      [
        { op: 'saet_status', goalId: prag.uuid, status: 'droppet' },
        { op: 'saet_status', goalId: hip.uuid, status: 'opnået' },
      ],
      '2026-12-22T09:00:00.000Z',
    );
    const ev = await goalEvents(w.simon.athleteId);
    expect(ev.map((e) => e.summary)).toEqual(['🎯 Hip thrust 120 kg (B)']);
    expect(ev[0].description).toContain('Status: opnået');
  });

  it('en slettet milepæl forsvinder', async () => {
    await propose(w.simon.athleteId, SKI, '2026-12-21T10:00:00.000Z');
    const [ski] = await listMilestones(w.db, w.simon.athleteId);
    await propose(w.simon.athleteId, [{ op: 'slet_milepael', milestoneId: ski.uuid }], '2026-12-22T09:00:00.000Z');
    expect(await goalEvents(w.simon.athleteId)).toEqual([]);
  });

  it('"Vis mål" og "Vis milepæle" kan slås fra hver for sig', async () => {
    await propose(w.simon.athleteId, [...PRAG, ...HIP], '2026-12-21T10:00:00.000Z');
    await setCalendarGoalToggles(w.db, w.simon.athleteId, { showMilestones: false });
    // Uden milepæle står Prag som 🎯 på løbsdagen.
    expect((await goalEvents(w.simon.athleteId)).map((e) => e.summary)).toEqual(['🎯 Hip thrust 120 kg (B)', '🎯 Prag halvmaraton (A)']);
    await setCalendarGoalToggles(w.db, w.simon.athleteId, { showGoals: false });
    expect(await goalEvents(w.simon.athleteId)).toEqual([]);
    // Via API'et, kun atleten selv.
    const res = await call(w, w.simon, '/api/a/simon/calendar/goals', { method: 'PUT', json: { showGoals: true, showMilestones: true } });
    expect(await res.json()).toEqual({ showGoals: true, showMilestones: true });
    expect(await (await call(w, w.simon, '/api/a/simon/calendar')).json()).toMatchObject({ showGoals: true, showMilestones: true });
    expect((await call(w, w.karo, '/api/a/simon/calendar/goals', { method: 'PUT', json: { showGoals: false } })).status).toBe(404);
  });

  it('planens eget "Mål: …" udelades, når en 🏁 står samme dag', async () => {
    const before = await events(w.simon.athleteId);
    expect(before.find((e) => e.uid === 'maal-loebet@traeningsnav')).toBeDefined();
    await propose(
      w.simon.athleteId,
      [
        { op: 'opret_maal', ref: 'fem', titel: '5 km sub 20', type: 'løb', prioritet: 'A', dato: '2026-12-31', metricKey: 'prognose_5km_sek', maal: 1200 },
        { op: 'opret_milepael', goalRef: 'fem', type: 'løb', dato: '2026-12-31', titel: '5 km nytårsløb' },
      ],
      '2026-12-21T10:00:00.000Z',
    );
    const after = await events(w.simon.athleteId);
    expect(after.find((e) => e.uid === 'maal-loebet@traeningsnav')).toBeUndefined();
    expect(after.filter((e) => e.start === '2026-12-31' && /Mål|🏁|🎯/.test(e.summary)).map((e) => e.summary)).toEqual(['🏁 5 km nytårsløb']);
  });

  it('Karos feed indeholder ingen af Simons mål, men hendes egne uden en plan', async () => {
    await propose(w.simon.athleteId, [...PRAG, ...SKI], '2026-12-21T10:00:00.000Z');
    expect(await goalEvents(w.karo.athleteId)).toEqual([]);
    await propose(w.karo.athleteId, [{ op: 'opret_milepael', type: 'aftale', dato: '2027-01-10', titel: 'Fysioterapeut' }], '2026-12-21T10:00:00.000Z');
    const karo = await goalEvents(w.karo.athleteId);
    expect(karo.map((e) => e.summary)).toEqual(['📌 Fysioterapeut']);
    expect(karo.some((e) => /Prag|Skiferie/.test(e.summary + e.description))).toBe(false);
  });
});
