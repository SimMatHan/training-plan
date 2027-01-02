// Fase 6, milepæl 3: MCP-værktøjerne for mål, metrikker og COROS.
import { beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../worker/mcp/tools';
import { getAthlete } from '../worker/services/athletes';
import { listMcpAudit } from '../worker/services/audit';
import { approveGoalProposal } from '../worker/services/goals/proposals';
import { listGoals } from '../worker/services/goals/records';
import { approveProposal } from '../worker/services/proposals';
import { createWorld, type World } from './world';

let w: World;
let db: D1Database;
const NOW = new Date('2026-12-21T10:00:00.000Z');

beforeEach(async () => {
  w = await createWorld();
  db = w.db;
});

const callAs = async (slug: 'simon' | 'karo', role: 'ejer' | 'traener', name: string, args: unknown = {}) => {
  const athleteId = slug === 'simon' ? w.simon.athleteId : w.karo.athleteId;
  const userId = (slug === 'simon') === (role === 'ejer') ? w.simon.userId : w.karo.userId;
  const r = await callTool({ db, now: NOW, athlete: await getAthlete(db, athleteId), userId, role }, name, args);
  return { ...r, json: JSON.parse(r.text) };
};
const call = (name: string, args: unknown = {}) => callAs('simon', 'ejer', name, args);

const COROS = {
  maalinger: [
    { date: '2026-12-19', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' },
    { date: '2026-12-19', metricKey: 'prognose_halvmaraton_sek', value: 6420, unit: 'sek' },
    { date: '2026-12-20', metricKey: 'hvilepuls', value: 47, unit: 'bpm' },
  ],
};

const PRAG = {
  summary: 'Prag halvmaraton som A-mål',
  rationale: 'Simon har meldt sig til løbet',
  ops: [
    { op: 'opret_maal', ref: 'prag', titel: 'Prag halvmaraton', type: 'løb', prioritet: 'A', dato: '2027-04-03', metricKey: 'prognose_halvmaraton_sek', maal: 6300 },
    { op: 'opret_milepael', goalRef: 'prag', type: 'løb', dato: '2027-04-03', titel: 'Prag halvmaraton' },
    { op: 'opret_milepael', goalRef: 'prag', type: 'test', dato: '2026-12-28', titel: '5 km test' },
  ],
};

describe('gem_coros_data', () => {
  it('er idempotent og svarer med tal', async () => {
    const first = await call('gem_coros_data', COROS);
    expect(first.ok).toBe(true);
    expect(first.json).toEqual({ atlet: { slug: 'simon', navn: 'Simon' }, nye: 3, opdaterede: 0, uaendrede: 0, senest: '2026-12-20' });
    const second = await call('gem_coros_data', COROS);
    expect(second.json).toMatchObject({ nye: 0, opdaterede: 0, uaendrede: 3, senest: '2026-12-20' });
    const audit = await listMcpAudit(db, w.simon.athleteId, 5);
    expect(audit.filter((a) => a.tool === 'gem_coros_data')).toHaveLength(2);
  });

  it('afviser ukendte, beregnede og for store kald', async () => {
    const r = await call('gem_coros_data', {
      maalinger: [...COROS.maalinger, { date: '2026-12-20', metricKey: 'e1rm:rdl', value: 100, unit: 'kg' }, { date: '2026-12-20', metricKey: 'skridt', value: 1, unit: 'x' }],
    });
    expect(r.json.nye).toBe(3);
    expect(r.json.afviste.map((a: { grund: string }) => a.grund)).toEqual([expect.stringMatching(/beregnes af Træningsnav/), expect.stringMatching(/Ukendt metrik: skridt/)]);
    const tooMany = await call('gem_coros_data', { maalinger: Array.from({ length: 501 }, () => COROS.maalinger[0]) });
    expect(tooMany).toMatchObject({ ok: false, error: 'ugyldigt-input' });
    const tooBig = await call('gem_coros_data', { maalinger: Array.from({ length: 450 }, () => ({ ...COROS.maalinger[0], meta: { x: 'a'.repeat(200) } })) });
    expect(tooBig).toMatchObject({ ok: false, error: 'ugyldigt-input' });
    expect(tooBig.json.fejl).toMatch(/100 KB/);
  });

  it('kan ikke kaldes af en træner', async () => {
    await db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-12-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    const r = await callAs('simon', 'traener', 'gem_coros_data', COROS);
    expect(r).toMatchObject({ ok: false, error: 'ingen-adgang' });
    expect((await call('hent_metrik', { metricKey: 'vo2max' })).json.punkter).toBeUndefined();
  });
});

describe('log_lob med corosActivityId', () => {
  const run = { dato: '2026-12-20', distanceKm: 8.2, tid: '44:10', puls: 148, corosActivityId: '475839201' };

  it('giver ét løb, også når det logges to gange', async () => {
    const first = await call('log_lob', run);
    expect(first.json.oprettet).toMatchObject({ dato: '2026-12-20', corosActivityId: '475839201' });
    const second = await call('log_lob', run);
    expect(second.ok).toBe(true);
    expect(second.json.findesAllerede.id).toBe(first.json.oprettet.id);
    const { n } = (await db.prepare('SELECT COUNT(*) AS n FROM workouts WHERE athlete_id = ? AND coros_activity_id = ?').bind(w.simon.athleteId, '475839201').first<{ n: number }>())!;
    expect(n).toBe(1);
    // Et løb uden aktivitet er stadig muligt (og tælles som mulig dublet i km-serien).
    expect((await call('log_lob', { ...run, corosActivityId: undefined })).json.oprettet).toBeDefined();
  });
});

describe('mål via MCP', () => {
  it('foreslaa_maal → godkendelse → hent_maal, hent_maalfremdrift, hent_status', async () => {
    await call('gem_coros_data', COROS);
    const p = await call('foreslaa_maal', PRAG);
    expect(p.ok).toBe(true);
    expect(p.json.diff[0]).toBe('Nyt mål: Prag halvmaraton · 3. apr 2027 · A · Prognose halvmaraton ≤ 1:45:00');
    expect(await listGoals(db, w.simon.athleteId)).toHaveLength(0);
    expect((await call('hent_status')).json.ventendeForslag).toContainEqual(expect.objectContaining({ id: p.json.id, slags: 'mål' }));

    await approveGoalProposal(db, w.simon.athleteId, p.json.id, '2026-12-21');
    const maal = (await call('hent_maal')).json;
    expect(maal.naesteAMaal).toMatchObject({
      titel: 'Prag halvmaraton',
      kriterium: 'Prognose halvmaraton ≤ 1:45:00',
      baseline: { vaerdi: 6420, tekst: '1:47:00', dato: '2026-12-19' },
      seneste: { tekst: '1:47:00', kilde: 'COROS', dageGammel: 2 },
      fremdrift: 'for lidt data',
    });
    expect(maal.milepaele.map((m: { tegn: string }) => m.tegn)).toEqual(['📏', '🏁']);

    const f = (await call('hent_maalfremdrift')).json;
    expect(f.maal.id).toBe(maal.naesteAMaal.id);
    expect(f.tendens.punkter).toEqual([{ dato: '2026-12-19', vaerdi: 6420, tekst: '1:47:00' }]);
    expect(f.kmRampe.length).toBeGreaterThan(8);

    const s = (await call('hent_status')).json;
    expect(s.naesteMaal).toMatchObject({ titel: 'Prag halvmaraton', dageTilbage: 103 });
    expect(s.milepaeleNaeste14Dage).toEqual(['📏 28. dec 5 km test']);
    expect(s.corosSenest).toBe('2026-12-20');
  });

  it('hent_status siger det, når COROS-data er gamle eller mangler', async () => {
    expect((await call('hent_status')).json.corosSenest).toBeNull();
    await call('gem_coros_data', { maalinger: [{ date: '2026-12-01', metricKey: 'vo2max', value: 51, unit: 'ml/kg/min' }] });
    expect((await call('hent_status')).json.corosBesked).toMatch(/20 dage gammel/);
  });

  it('hent_metrik og list_metrikker', async () => {
    await call('gem_coros_data', COROS);
    const m = (await call('hent_metrik', { metricKey: 'vo2max' })).json;
    expect(m.punkter).toEqual([{ dato: '2026-12-19', vaerdi: 52, tekst: '52 ml/kg/min', kilde: 'COROS' }]);
    expect((await call('hent_metrik', { metricKey: 'taerskelpuls' })).json.profilensTaerskelpuls).toBeDefined();
    expect((await call('hent_metrik', { metricKey: 'skridt' })).error).toBe('ugyldigt-input');
    const l = (await call('list_metrikker')).json;
    expect(l.metrikker.find((x: { nøgle: string }) => x.nøgle === 'e1rm:<exerciseId>')).toMatchObject({ gemmes: false });
    expect(l.parametre.oevelser.map((e: { id: string }) => e.id)).toContain('hip-thrust');
    expect(l.parametre.monitors).toEqual([expect.objectContaining({ navn: 'Venstre lyske' })]);
  });

  it('et planforslag med maalId sætter målet på planversionen ved godkendelse', async () => {
    const p = await call('foreslaa_maal', PRAG);
    await approveGoalProposal(db, w.simon.athleteId, p.json.id, '2026-12-21');
    const goalId = (await call('hent_maal')).json.naesteAMaal.id;
    const plan = await call('foreslaa_planaendring', { summary: 'Fokus i sidste uge', rationale: 'x', patch: [{ op: 'add', path: '/weeks/13/focus', value: 'Løbet' }], maalId: goalId });
    expect(plan.json.diff).toContain('Planen knyttes til målet: Prag halvmaraton');
    await approveProposal(db, w.simon.athleteId, plan.json.id);
    expect(await db.prepare('SELECT goal_uuid FROM plan_versions WHERE athlete_id = ? AND is_active = 1').bind(w.simon.athleteId).first('goal_uuid')).toBe(goalId);
    // Karos forbindelse kan ikke knytte noget til Simons mål.
    expect((await callAs('karo', 'ejer', 'foreslaa_maal', { summary: 'Snyd', rationale: 'x', ops: [{ op: 'saet_status', goalId, status: 'droppet' }] })).error).toBe('ugyldigt-input');
  });

  it('Karos forbindelse ser ingen af Simons mål eller målinger', async () => {
    await call('gem_coros_data', COROS);
    await approveGoalProposal(db, w.simon.athleteId, (await call('foreslaa_maal', PRAG)).json.id, '2026-12-21');
    const k = (await callAs('karo', 'ejer', 'hent_maal')).json;
    expect(k).toMatchObject({ atlet: { slug: w.karo.slug }, naesteAMaal: 'intet aktivt A-mål' });
    expect(k).not.toHaveProperty('corosSenest'); // hun bruger ikke COROS
    expect(k.aktive).toBeUndefined();
    expect((await callAs('karo', 'ejer', 'hent_metrik', { metricKey: 'vo2max' })).json.punkter).toBeUndefined();
    expect((await callAs('karo', 'ejer', 'hent_maalfremdrift')).json.maal).toContain('Intet aktivt A-mål');
  });
});
