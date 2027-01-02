// Karo fra tom app til første log: invitation, passkey, onboarding, løb uden plan, første forslag fra Claude, hendes
// godkendelse og en logget session. Hele vejen gennem de samme ruter som appen og claude.ai bruger.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Plan } from '../shared/plan.schema';
import { dateOfDay, weekForDate } from '../shared/resolve';
import { getActivePlan } from '../worker/services/plan';
import { SoftAuthenticator } from './authenticator';
import { call, createWorld, mcpCall, oauthConnect, ORIGIN, type Person, type World } from './world';

let w: World;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-07T10:00:00.000Z') });
  w = await createWorld();
  // Karo fra testverdenen bruges ikke: her oprettes hun fra bunden.
  await w.db.prepare("UPDATE athletes SET slug = 'anden', name = 'Anden' WHERE slug = 'karo'").run();
});
afterEach(() => void vi.useRealTimers());

const json = async <T = Record<string, unknown>>(res: Response | Promise<Response>) => (await (await res).json()) as T;

async function invited(coach: boolean): Promise<Person> {
  const { url } = await json<{ url: string }>(call(w, w.simon, '/api/admin/invites', { method: 'POST', json: { name: 'Karo' } }));
  const token = url.split('/').at(-1)!;
  const { challengeId, options } = await json<{ challengeId: string; options: { challenge: string } }>(call(w, null, `/api/auth/invite/${token}/options`, { method: 'POST' }));
  const phone = await new SoftAuthenticator(ORIGIN).init();
  const reg = await call(w, null, `/api/auth/invite/${token}/verify`, { method: 'POST', json: { challengeId, response: await phone.register(options as never), label: 'iPhone' } });
  expect(reg.status).toBe(200);
  const cookie = reg.headers.get('Set-Cookie')!.split(';')[0];
  const row = (await w.db.prepare("SELECT a.id, x.user_id FROM athletes a JOIN athlete_access x ON x.athlete_id = a.id WHERE a.slug = 'karo'").first<{ id: number; user_id: number }>())!;
  const karo = { userId: row.user_id, athleteId: row.id, slug: 'karo', cookie };
  const sharing = await json<{ candidates: { name: string }[] }>(call(w, karo, '/api/a/karo/sharing'));
  expect(sharing.candidates.map((c) => c.name)).toEqual(['Simon']);
  // Spørgsmålet om trænerrollen skal besvares aktivt.
  expect((await call(w, karo, '/api/me/onboarding', { method: 'POST', json: { name: 'Karo', thresholdHr: null } })).status).toBe(400);
  expect((await call(w, karo, '/api/me/onboarding', { method: 'POST', json: { name: 'Karo', thresholdHr: null, coach } })).status).toBe(200);
  return karo;
}

const workout = (n: number, fields: Record<string, unknown>) => ({
  uuid: `90000000-0000-4000-8000-${String(n).padStart(12, '0')}`, planned_session_id: null, plan_version: null, week_no: null, date: '2026-10-07', started_at: null,
  finished_at: '2026-10-07T09:00:00.000Z', type: 'løb', rpe: 4, note: null, source: 'app', external_id: null, distance_km: 5, duration_sec: 1800, avg_hr: null,
  updated_at: '2026-10-07T09:00:00.000Z', ...fields,
});
const counts = async (athleteId: number) => {
  const { results } = await w.db.prepare("SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND p.name = 'athlete_id'").all<{ name: string }>();
  return Object.fromEntries(await Promise.all(results.map(async ({ name }) => [name, await w.db.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE athlete_id = ?`).bind(athleteId).first<number>('n')])));
};

it('fra invitation til godkendt plan og første log, med Simon som træner', async () => {
  const simonBefore = await counts(w.simon.athleteId);
  const karo = await invited(true);
  const claude = (await oauthConnect(w, karo, 'karo')).access;
  const tool = async (token: string, name: string, args: unknown = {}) => {
    const r = await mcpCall(w, 'karo', token, 'tools/call', { name, arguments: args });
    return { error: !!r.json?.result?.isError, data: JSON.parse(r.json!.result!.content![0].text) as Record<string, never> };
  };

  // Tom: ingen plan, monitors, tests eller mål, og intet fra Simon.
  const empty = await counts(karo.athleteId);
  expect(Object.entries(empty).filter(([, n]) => n).map(([t]) => t).sort()).toEqual(['athlete_access']);
  // Karo bruger ikke COROS, og intet i hendes forbindelse nævner det eller lysketrenden; kun instruktionen advarer mod det fra Claude-kontoen.
  const tools = (await mcpCall(w, 'karo', claude, 'tools/list', {})).json as unknown as { result: { tools: { name: string }[] } };
  expect(JSON.stringify(tools)).not.toMatch(/coros|lysketrend/i);
  expect(tools.result.tools).toHaveLength(21);
  for (const name of ['hent_status', 'hent_profil', 'hent_maal', 'hent_maalfremdrift', 'list_metrikker']) expect(JSON.stringify((await tool(claude, name)).data), name).not.toMatch(/coros/i);
  const profile = await json(call(w, karo, '/api/a/karo/profile'));
  expect(profile).toMatchObject({ monitors: [], mobilityTests: [], claudeCoros: false, usesCoros: false });
  expect(await json(call(w, karo, '/api/a/karo/goals'))).not.toHaveProperty('coros');
  expect(await json(call(w, w.simon, '/api/a/simon/profile'))).toMatchObject({ usesCoros: true });
  expect(await json(call(w, w.simon, '/api/a/simon/goals'))).toHaveProperty('coros');
  for (const name of ['hent_status', 'hent_plan', 'list_ovelser']) {
    const r = await tool(claude, name);
    expect(r.error, name).toBe(false);
    expect(JSON.stringify(r.data), name).toContain('foreslaa_ny_plan');
    expect(JSON.stringify(r.data)).not.toMatch(/coros-connector|simon|lyske/i);
  }
  expect((await tool(claude, 'hent_uge', { uge: 1 })).data).toMatchObject({ plan: expect.stringContaining('foreslaa_ny_plan') });
  expect((await tool(claude, 'hent_maal')).error).toBe(false);
  expect((await tool(claude, 'hent_maalfremdrift')).error).toBe(false);

  // Hun tilføjer selv en monitor og en test.
  const monitor = await json<{ id: number }>(call(w, karo, '/api/a/karo/monitors', { method: 'POST', json: { label: 'Højre knæ' } }));
  const monitorId = monitor.id;
  expect((await call(w, karo, '/api/a/karo/mobility-tests', { method: 'POST', json: { name: 'Ankel', unit: 'cm', perSide: true } })).status).toBe(200);

  // Løb uden plan, fra appen og via Claude.
  const push = await json(call(w, karo, '/api/a/karo/sync/push', { method: 'POST', json: { changes: { workouts: [workout(1, { activity: 'Løb' })] } } }));
  expect(push).toMatchObject({ received: 1, rejected: [] });
  expect((await tool(claude, 'log_lob', { dato: '2026-10-06', distanceKm: 4, tid: '24:00', smerte: [{ monitorId, score: 1 }] })).error).toBe(false);
  expect(JSON.stringify((await tool(claude, 'hent_status')).data)).toContain('træningerSeneste28Dage');
  expect((await tool(claude, 'log_lob', { dato: '2026-10-06', distanceKm: 4, tid: '24:00', sessionId: 'x' })).data).toMatchObject({ fejl: expect.stringContaining('ingen plan endnu') });

  // Den første plan. Simon kan som træner se forslaget, men ikke godkende det.
  const { plan } = await getActivePlan(w.db, w.simon.athleteId);
  const first: Plan = { ...plan, title: 'Karos første plan' };
  const proposed = await tool(claude, 'foreslaa_ny_plan', { summary: 'Første plan', rationale: 'Start', plan: first });
  expect(proposed.error, JSON.stringify(proposed.data)).toBe(false);
  const id = proposed.data.id as string;
  expect(await json(call(w, karo, '/api/a/karo/plan/active'))).toBeNull();
  expect((await call(w, w.simon, `/api/a/karo/proposals/${id}`)).status).toBe(200);
  expect((await call(w, w.simon, `/api/a/karo/proposals/${id}/approve`, { method: 'POST' })).status).toBe(403);
  expect((await call(w, karo, `/api/a/karo/proposals/${id}/approve`, { method: 'POST' })).status).toBe(200);
  const active = await json<{ plan: Plan; meta: { version: number } }>(call(w, karo, '/api/a/karo/plan/active'));
  expect(active).toMatchObject({ meta: { version: 1 }, plan: { title: 'Karos første plan' } });

  // Første session i planen.
  const week = weekForDate(active.plan, '2026-10-07')!;
  const planned = week.sessions.find((s) => active.plan.sessions.find((x) => x.id === s.sessionId)?.kind === 'styrke')!;
  const log = workout(2, { planned_session_id: planned.sessionId, planned_day: planned.day, plan_version: 1, week_no: week.weekNo, date: dateOfDay(week, planned.day), type: 'styrke', distance_km: null, duration_sec: null });
  expect(await json(call(w, karo, '/api/a/karo/sync/push', { method: 'POST', json: { changes: { workouts: [log] } } }))).toMatchObject({ received: 1 });
  const summary = await json<{ sessions: { sessionId: string; status: string }[] }>(call(w, karo, `/api/a/karo/history/weeks/${week.weekNo}`));
  expect(summary.sessions.find((s) => s.sessionId === planned.sessionId)).toMatchObject({ status: 'lavet' });

  expect(await counts(w.simon.athleteId)).toEqual(simonBefore);
});

it('svarer hun nej, kan Simon ikke se noget, før hun selv ændrer det under Deling', async () => {
  const karo = await invited(false);
  expect((await call(w, w.simon, '/api/a/karo/profile')).status).toBe(404);
  expect((await call(w, karo, '/api/a/karo/sharing', { method: 'POST', json: { userId: w.simon.userId } })).status).toBe(200);
  expect((await call(w, w.simon, '/api/a/karo/profile')).status).toBe(200);
});
