// To atleter med hver sine data mod ALLE API-ruter og ALLE MCP-værktøjer. Skal være grøn før deploy.
//
// Ruterne læses fra app.routes og værktøjerne fra TOOLS. En ny rute eller et nyt værktøj, der ikke står i tabellerne
// nedenfor, får testen til at fejle; det gør en ny tabel med athlete_id uden data i fill() også.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plan } from '../shared/plan.schema';
import { SyncTables, type SyncTable } from '../shared/records.schema';
import { snapshotUuid } from '../shared/uuid';
import { app } from '../worker/index';
import { TOOLS } from '../worker/mcp/tools';
import { getActivePlan } from '../worker/services/plan';
import { pushChanges } from '../worker/services/sync';
import { call, createWorld, fetchWorker, mcpCall, oauthConnect, type Person, type World } from './world';

const NOW = '2026-10-07T10:00:00.000Z';
const T = '2026-10-06T10:00:00.000Z';
const LATER = '2026-10-07T09:00:00.000Z';

interface Fx extends Person {
  /** Står i alle tekster, atleten har gemt. Må aldrig optræde i et svar til den anden. */
  marker: string;
  /** Begyndelsen på alle atletens uuid'er. */
  prefix: string;
  uuid: (n: number) => string;
  /** Målingens id er udledt af atlet, dato, metrik og kilde. */
  snapshotId: string;
  monitorId: number;
  testId: number;
  passkeyId: number;
  castToken: string;
  castCode: string;
  activityId: string;
  calToken: string;
  endpoint: string;
  /** Den anden bruger. */
  otherUserId: number;
}

let w: World;
let simon: Fx;
let karo: Fx;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  // COROS, Withings og push-tjenester må ikke kaldes herfra.
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('intet net i testen');
  });
  w = await createWorld();
  w.env.WITHINGS_CLIENT_ID = 'id';
  w.env.WITHINGS_CLIENT_SECRET = 'hemmelig';
  simon = await fill(w.simon, 'HEMMELIGSIMON', '51a00000', '1111111111', w.karo.userId);
  karo = await fill(w.karo, 'HEMMELIGKARO', 'ca200000', '2222222222', w.simon.userId);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Poster i alle sync-tabeller. Samme dato, uge og session hos begge, så kun id'er og atlet skiller dem. */
function records(f: Pick<Fx, 'marker' | 'uuid' | 'monitorId' | 'testId' | 'snapshotId'>, at: string, text = f.marker): Record<SyncTable, Record<string, unknown>[]> {
  const s = (n: number) => ({ uuid: f.uuid(n), updated_at: at, deleted_at: null });
  const c = (n: number) => ({ ...s(n), created_at: T });
  return {
    workouts: [
      { ...s(1), planned_session_id: 'styrke-a', plan_version: 1, week_no: 1, date: '2026-10-05', started_at: T, finished_at: T, type: 'styrke', rpe: 7, note: text, source: 'app', external_id: null, distance_km: null, duration_sec: 3600, avg_hr: null },
      { ...s(2), planned_session_id: null, plan_version: 1, week_no: 1, date: '2026-10-04', started_at: null, finished_at: T, type: 'løb', rpe: 4, note: text, source: 'app', external_id: null, distance_km: 5, duration_sec: 1800, avg_hr: 140, activity: 'Løb' },
    ],
    set_logs: [{ ...s(3), workout_uuid: f.uuid(1), exercise_id: 'enbens-rdl', set_no: 1, side: 'H', weight_kg: 16, reps: 8, seconds: null, rpe: null, done: true }],
    exercise_notes: [{ ...s(4), workout_uuid: f.uuid(1), exercise_id: 'enbens-rdl', note: text, rpe: 6 }],
    pain_scores: [{ ...s(5), monitor_id: f.monitorId, workout_uuid: f.uuid(1), date: '2026-10-05', kind: 'under', score: 2 }],
    mobility_measurements: [{ ...s(6), test_id: f.testId, date: '2026-10-04', value_right: 8, value_left: 9, note: text }],
    mobility_checks: [{ ...s(7), workout_uuid: f.uuid(1), item_id: 'x', done: true }],
    schedule_overrides: [{ ...s(8), week_no: 1, session_id: 'styrke-a', day: 2, planned_day: 1 }],
    coach_notes: [{ ...c(9), week_no: 1, session_id: null, text, dismissed_at: null }],
    mobility_round_checks: [{ ...s(10), date: '2026-10-05', round: 'morgen', item_id: 'x', done: true }],
    goals: [{ ...c(11), title: text, kind: 'løb', exercise_id: null, priority: 'A', target_date: '2027-03-01', metric_key: 'vo2max', target_value: 55, unit: 'ml/kg/min', direction: 'max', status: 'aktiv', note: text, source: 'app' }],
    goal_milestones: [{ ...c(12), goal_uuid: f.uuid(11), date: '2026-12-01', kind: 'test', title: text, source: 'app' }],
    metric_snapshots: [{ ...c(13), uuid: f.snapshotId, date: '2026-10-05', metric_key: 'vo2max', value: 50, unit: 'ml/kg/min', source: 'manuel', meta_json: JSON.stringify({ kilde: text }) }],
  };
}

/** Atletens egen plan, med mærket i titel og noter. */
async function planFor(marker: string): Promise<Plan> {
  const { plan } = await getActivePlan(w.db, w.simon.athleteId);
  const clean = JSON.parse(JSON.stringify(plan).replace(/HEMMELIG\w+|Simons?/g, 'Atleten')) as Plan;
  return { ...clean, title: marker, readingNotes: [marker] };
}

/** Data i alle tabeller, der hører til en atlet. */
async function fill(p: Person, marker: string, prefix: string, activityId: string, otherUserId: number): Promise<Fx> {
  const uuid = (n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const id = p.athleteId;
  const run = async (sql: string, ...v: unknown[]) => (await w.db.prepare(sql).bind(...v).run()).meta.last_row_id;
  const plan = JSON.stringify(await planFor(marker));
  if (p === w.karo) await run("INSERT INTO plan_versions (athlete_id, version, created_at, source, note, plan_json, is_active, activated_at) VALUES (?, 1, ?, 'claude', ?, ?, 1, ?)", id, T, marker, plan, T);
  else await run('UPDATE plan_versions SET plan_json = ?, note = ? WHERE athlete_id = ?', plan, marker, id);
  const monitorId = await run('INSERT INTO monitors (athlete_id, label, active, sort) VALUES (?, ?, 1, 5)', id, marker);
  const testId = await run("INSERT INTO mobility_tests (athlete_id, name, unit, per_side, active, instructions) VALUES (?, ?, 'cm', 1, 1, ?)", id, marker, marker);
  const castToken = (activityId[0]).repeat(32);
  const castCode = activityId.slice(0, 6);
  const calToken = activityId[0].repeat(43);
  const endpoint = `https://web.push.apple.com/${marker}`;
  const snapshotId = await snapshotUuid(p.slug, '2026-10-05', 'vo2max', 'manuel');
  const f = { ...p, marker, prefix, uuid, snapshotId, monitorId, testId, castToken, castCode, activityId, calToken, endpoint, otherUserId };
  await pushChanges(w.db, id, records(f, T), T, { trusted: true });

  const proposal = (n: number, kind: string, base: number, patch: unknown, payload: unknown) =>
    run(
      'INSERT INTO plan_proposals (uuid, athlete_id, kind, created_at, base_version, summary, rationale, patch_json, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      uuid(n), id, kind, T, base, marker, marker, JSON.stringify(patch), payload && JSON.stringify(payload),
    );
  await proposal(20, 'overvaagning', 0, [], { changes: [{ handling: 'tilfoej_monitor', label: `${marker} ny` }], diff: [marker] });
  await run("INSERT INTO goal_proposals (uuid, athlete_id, created_at, summary, rationale, ops_json, base_json, diff_json) VALUES (?, ?, ?, ?, ?, ?, '{}', ?)",
    uuid(21), id, T, marker, marker, JSON.stringify([{ op: 'opret_milepael', type: 'aftale', dato: '2026-12-05', titel: marker }]), JSON.stringify([marker]));
  const routine = JSON.stringify({ areas: [], transitionSec: 3, poses: [{ poseId: 'barnets-stilling', seconds: 30 }] });
  await run('INSERT INTO cast_sessions (token, code, athlete_id, title, routine_json, state_json, state_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    castToken, castCode, id, marker, routine, JSON.stringify({ playing: false, elapsedMs: 0, tvSound: false }), T, T, '2026-10-08T00:00:00.000Z');
  await run('INSERT INTO push_subscriptions (endpoint, user_id, athlete_id, created_at) VALUES (?, ?, ?, ?)', endpoint, p.userId, id, T);
  await run("INSERT INTO mcp_audit (at, tool, ok, user_id, athlete_id) VALUES (?, 'hent_status', 1, ?, ?)", T, p.userId, id);
  await run("INSERT INTO calendar_settings (athlete_id, session_type, all_day, start_time, duration_min, updated_at) VALUES (?, 'løb', 0, '07:00', 60, ?)", id, T);
  await run("INSERT INTO coros_connections (athlete_id, user_id, server_json, key_id, access_token, token_expires_at, connected_at, backfill_from, backfill_next) VALUES (?, ?, '{}', 'k', ?, ?, ?, '2026-01-01', '2025-12-31')",
    id, p.userId, marker, '2026-12-01T00:00:00.000Z', T);
  await run("INSERT INTO coros_logins (state_hash, athlete_id, user_id, server_json, verifier, redirect_uri, expires_at) VALUES (?, ?, ?, '{}', ?, 'x', '2026-12-01T00:00:00.000Z')", marker, id, p.userId, marker);
  await run("INSERT INTO withings_connections (athlete_id, user_id, key_id, access_token, refresh_token, token_expires_at, connected_at) VALUES (?, ?, 'k', ?, ?, ?, ?)", id, p.userId, marker, marker, '2026-12-01T00:00:00.000Z', T);
  await run("INSERT INTO withings_logins (state_hash, athlete_id, user_id, redirect_uri, expires_at) VALUES (?, ?, ?, 'x', '2026-12-01T00:00:00.000Z')", marker, id, p.userId);
  await run("INSERT INTO coros_activities (athlete_id, label_id, sport_type, name, date, duration_sec, distance_m, avg_hr, updated_at) VALUES (?, ?, 100, ?, '2026-10-06', 1700, 5000, 141, ?)", id, activityId, marker, T);
  const { sha256Hex } = await import('../worker/crypto');
  await run('UPDATE athletes SET cal_token_hash = ?, claude_coros = 1, threshold_hr = 170 WHERE id = ?', await sha256Hex(calToken), id);
  const passkeyId = await run('INSERT INTO passkeys (user_id, credential_id, public_key, label, created_at) VALUES (?, ?, ?, ?, ?)', p.userId, marker, marker, marker, T);
  await run('INSERT INTO passkeys (user_id, credential_id, public_key, label, created_at) VALUES (?, ?, ?, ?, ?)', p.userId, `${marker}2`, marker, marker, T);
  return { ...f, passkeyId };
}

const tablesWithAthlete = async () =>
  (await w.db.prepare("SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND p.name = 'athlete_id' ORDER BY m.name").all<{ name: string }>()).results.map((r) => r.name);

/** Alle rækker, der hører til en person, tabel for tabel. */
async function snapshot(f: Fx, skip: string[] = []): Promise<Record<string, unknown[]>> {
  const rows = async (sql: string, id: number) => (await w.db.prepare(sql).bind(id).all()).results;
  const out: Record<string, unknown[]> = {
    athletes: await rows('SELECT * FROM athletes WHERE id = ?', f.athleteId),
    users: await rows('SELECT * FROM users WHERE id = ?', f.userId),
    passkeys: await rows('SELECT * FROM passkeys WHERE user_id = ? ORDER BY id', f.userId),
  };
  for (const t of await tablesWithAthlete()) if (!skip.includes(t)) out[t] = await rows(`SELECT * FROM ${t} WHERE athlete_id = ? ORDER BY 1, 2, 3`, f.athleteId);
  return out;
}

const leaks = (body: string, other: Fx) => body.includes(other.marker) || body.includes(other.prefix) || body.includes(other.activityId);
const makeCoach = (user: Fx, of: Fx) =>
  w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', ?)").bind(user.userId, of.athleteId, T).run();

// ─── API ────────────────────────────────────────────────────────────────────

interface AthleteRoute {
  /** Stien efter /api/a/<slug>, med id'er fra `f`. */
  path: (f: Fx) => string;
  body?: (f: Fx) => unknown;
  /** Ejerens svar (standard 200). Et andet end 200 skyldes, at testen ikke har net. */
  owner?: number;
  /** Trænerens svar. Standard: 200 for GET, ellers 403. */
  coach?: number;
  /** Svaret, når ejeren bruger den andens id på sin egen atlet (kun ruter med et id, der er unikt på tværs). */
  foreign?: number;
}
const at = (path: string): AthleteRoute => ({ path: () => path });
const ROUTES: Record<string, AthleteRoute> = {
  'GET /profile': at('/profile'),
  'PATCH /profile': { path: () => '/profile', body: () => ({ thresholdHr: 165 }) },
  'POST /monitors': { path: () => '/monitors', body: () => ({ label: 'Knæ' }) },
  'PATCH /monitors/:id': { path: (f) => `/monitors/${f.monitorId}`, body: () => ({ active: false }), foreign: 404 },
  'POST /mobility-tests': { path: () => '/mobility-tests', body: () => ({ name: 'Ankel', unit: 'cm', perSide: true }) },
  'PATCH /mobility-tests/:id': { path: (f) => `/mobility-tests/${f.testId}`, body: () => ({ active: false }), foreign: 404 },
  'GET /sharing': { path: () => '/sharing', coach: 403 },
  'POST /sharing': { path: () => '/sharing', body: (f) => ({ userId: f.otherUserId }), owner: 404 },
  'DELETE /sharing/:userId': { path: (f) => `/sharing/${f.otherUserId}`, owner: 404 }, // adgangen er allerede fjernet her; selve fjernelsen prøves for hvert MCP-værktøj
  'GET /plan/active': at('/plan/active'),
  'GET /plan/versions': at('/plan/versions'),
  'POST /plan/versions': { path: () => '/plan/versions', body: () => ({ baseVersion: 1, note: 'x', plan: {} }), owner: 400 },
  'POST /plan/versions/:version/activate': { path: () => '/plan/versions/1/activate' },
  'GET /plan/weeks/:weekNo': at('/plan/weeks/1'),
  'POST /sync/push': { path: () => '/sync/push', body: (f) => ({ changes: records(f, LATER, 'overskrevet') }) },
  'GET /sync/pull': at('/sync/pull'),
  'GET /trends/pain': at('/trends/pain'),
  'GET /trends/mobility': at('/trends/mobility'),
  'GET /history/exercises': at('/history/exercises'),
  'GET /history/exercises/:exerciseId': at('/history/exercises/enbens-rdl'),
  'GET /history/weeks/:weekNo': at('/history/weeks/1'),
  'GET /export': { path: () => '/export', coach: 403 },
  'GET /calendar': { path: () => '/calendar', coach: 403 },
  'PUT /calendar/goals': { path: () => '/calendar/goals', body: () => ({ showGoals: false }) },
  'POST /calendar/token': at('/calendar/token'),
  'PUT /calendar/settings/:type': { path: () => '/calendar/settings/l%C3%B8b', body: () => ({ all_day: true, start_time: null, duration_min: null }) },
  'GET /proposals': at('/proposals'),
  'GET /proposals/:id': { path: (f) => `/proposals/${f.uuid(20)}`, foreign: 404 },
  'POST /proposals/:id/approve': { path: (f) => `/proposals/${f.uuid(20)}/approve`, foreign: 404 },
  'POST /proposals/:id/reject': { path: (f) => `/proposals/${f.uuid(20)}/reject`, foreign: 404 },
  'GET /goals': at('/goals'),
  'GET /goals/timeline': at('/goals/timeline'),
  'GET /goals/charts': at('/goals/charts'),
  'GET /goals/:id': { path: (f) => `/goals/${f.uuid(11)}`, foreign: 404 },
  'GET /metrics/:key': at('/metrics/vo2max'),
  'GET /goal-proposals': at('/goal-proposals'),
  'GET /goal-proposals/charts': at('/goal-proposals/charts'),
  'GET /goal-proposals/:id': { path: (f) => `/goal-proposals/${f.uuid(21)}`, foreign: 404 },
  'POST /goal-proposals/:id/approve': { path: (f) => `/goal-proposals/${f.uuid(21)}/approve`, foreign: 404 },
  'POST /goal-proposals/:id/reject': { path: (f) => `/goal-proposals/${f.uuid(21)}/reject`, foreign: 404 },
  'GET /coros': at('/coros'),
  'GET /coros/activities': at('/coros/activities'),
  'POST /coros/activities/:id/log': { path: (f) => `/coros/activities/${f.activityId}/log`, foreign: 404 },
  'POST /coros/connect': { path: () => '/coros/connect', owner: 502 },
  'POST /coros/sync': at('/coros/sync'),
  'DELETE /coros/connection': at('/coros/connection'),
  'GET /withings': at('/withings'),
  'POST /withings/connect': at('/withings/connect'),
  'POST /withings/sync': at('/withings/sync'),
  'DELETE /withings/connection': at('/withings/connection'),
  'GET /mcp/audit': { path: () => '/mcp/audit', coach: 403 },
  'POST /cast': { path: () => '/cast', body: () => ({ title: 'Yoga', routine: { areas: [], transitionSec: 3, poses: [{ poseId: 'barnets-stilling', seconds: 30 }] }, state: { playing: false, elapsedMs: 0, tvSound: false } }) },
  'PUT /cast/:token': { path: (f) => `/cast/${f.castToken}`, body: () => ({ playing: true, elapsedMs: 5, tvSound: true }), foreign: 404 },
  'DELETE /cast/:token': { path: (f) => `/cast/${f.castToken}`, foreign: 404 },
};

/** Ruter uden en atlet i stien. Hver gruppe har sin egen test nedenfor (loginflowet i auth.test.ts). */
const OTHER: Record<'åben' | 'session' | 'admin', string[]> = {
  åben: [
    'GET /api/health',
    'POST /api/auth/login/options',
    'POST /api/auth/login/verify',
    'GET /api/auth/invite/:token',
    'POST /api/auth/invite/:token/options',
    'POST /api/auth/invite/:token/verify',
    'POST /api/auth/logout',
    'GET /api/cast/kode/:code',
    'GET /api/cast/:token',
    'GET /api/coros/callback',
    'GET /api/withings/callback',
  ],
  session: [
    'GET /api/me',
    'POST /api/me/onboarding',
    'GET /api/me/passkeys',
    'PATCH /api/me/passkeys/:id',
    'DELETE /api/me/passkeys/:id',
    'POST /api/me/passkeys/options',
    'POST /api/me/passkeys/verify',
    'GET /api/me/push/key',
    'POST /api/me/push/status',
    'POST /api/me/push',
    'DELETE /api/me/push',
    'POST /api/me/push/test',
  ],
  admin: ['GET /api/admin/users', 'POST /api/admin/invites'],
};

const send = (who: Person | null, slug: string, key: string, r: AthleteRoute, ids: Fx) =>
  call(w, who, `/api/a/${slug}${r.path(ids)}`, { method: key.split(' ')[0], json: r.body?.(ids) });

describe('dækning', () => {
  it('alle API-ruter står i tabellen', () => {
    const actual = [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))].sort();
    const covered = [...Object.keys(ROUTES).map((k) => k.replace(' ', ' /api/a/:slug')), ...Object.values(OTHER).flat()].sort();
    expect(actual).toEqual(covered);
  });

  it('alle MCP-værktøjer står i tabellen', () => {
    expect(TOOLS.map((t) => t.name).sort()).toEqual(Object.keys(MCP).sort());
  });

  it('begge atleter har data i alle tabeller med athlete_id og alle sync-tabeller', async () => {
    const tables = await tablesWithAthlete();
    for (const t of Object.keys(SyncTables)) expect(tables).toContain(t);
    for (const f of [simon, karo]) {
      const s = await snapshot(f);
      expect(tables.filter((t) => !s[t].length)).toEqual([]);
    }
  });
});

describe.each(Object.entries(ROUTES))('/api/a/:slug %s', (key, r) => {
  const isGet = key.startsWith('GET');

  it.each(['karo mod simon', 'simon (admin) mod karo'])('fremmed og uden login: %s', async (dir) => {
    const [actor, victim] = dir.startsWith('karo') ? [karo, simon] : [simon, karo];
    const before = await snapshot(victim);
    expect((await send(null, victim.slug, key, r, victim)).status).toBe(401);
    const res = await send(actor, victim.slug, key, r, victim);
    expect(res.status).toBe(404);
    expect(leaks(await res.text(), victim)).toBe(false);

    // Den andens kendte id'er på ens egen atlet.
    const own = await send(actor, actor.slug, key, r, victim);
    if (r.foreign) expect(own.status).toBe(r.foreign);
    expect(own.status).toBeLessThan(503);
    const body = await own.text();
    expect(leaks(body, victim)).toBe(false);
    expect(await snapshot(victim)).toEqual(before);
  });

  it('træner, fjernet træner og ejer', async () => {
    await makeCoach(simon, karo);
    const before = await snapshot(karo);
    const res = await send(simon, 'karo', key, r, karo);
    expect(res.status).toBe(r.coach ?? (isGet ? 200 : 403));
    expect(await snapshot(karo)).toEqual(before);

    await w.db.prepare('DELETE FROM athlete_access WHERE user_id = ? AND athlete_id = ?').bind(simon.userId, karo.athleteId).run();
    expect((await send(simon, 'karo', key, r, karo)).status).toBe(404);

    // Ejerens samme kald virker, så de afviste ovenfor er afvist på grund af rollen. Intet fra Simon i svaret, og intet ændret hos ham.
    const other = await snapshot(simon);
    const own = await send(karo, 'karo', key, r, karo);
    const text = await own.text();
    expect(own.status, text.slice(0, 300)).toBe(r.owner ?? 200);
    expect(leaks(text, simon)).toBe(false);
    expect(await snapshot(simon)).toEqual(other);
  });
});

describe('sync/push med den andens kendte uuid', () => {
  it.each(Object.keys(SyncTables) as SyncTable[])('%s overskrives ikke og meldes afvist', async (table) => {
    for (const [actor, victim] of [[karo, simon], [simon, karo]]) {
      const before = await snapshot(victim);
      const own = await snapshot(actor);
      // Alt gyldigt for afsenderen selv, bortset fra postens id.
      const rows = records({ ...victim, monitorId: actor.monitorId, testId: actor.testId }, LATER, 'overskrevet')[table].map((r) => ('goal_uuid' in r ? { ...r, goal_uuid: null } : r));
      const res = await call(w, actor, `/api/a/${actor.slug}/sync/push`, { method: 'POST', json: { changes: { [table]: rows } } });
      if (table === 'metric_snapshots') expect(res.status).toBe(400);
      else {
        expect(res.status, await res.clone().text()).toBe(200);
        expect(await res.json()).toMatchObject({ received: 0, rejected: rows.map((r) => ({ table, uuid: r.uuid })) });
      }
      expect(await snapshot(victim)).toEqual(before);
      expect(await snapshot(actor)).toEqual(own);
    }
  });
});

describe('ruter uden en atlet i stien', () => {
  const fillIn = (path: string, f: Fx) => path.replace(':id', String(f.passkeyId)).replace(':token', f.castToken).replace(':code', f.castCode);

  it('session og admin kræver login, og admin kræver admin', async () => {
    for (const k of [...OTHER.session, ...OTHER.admin]) {
      const [method, path] = k.split(' ');
      expect((await call(w, null, fillIn(path, simon), { method, json: method === 'GET' ? undefined : {} })).status, k).toBe(401);
    }
    for (const k of OTHER.admin) {
      const [method, path] = k.split(' ');
      expect((await call(w, w.karo, path, { method, json: method === 'GET' ? undefined : { name: 'X' } })).status, k).toBe(403);
    }
  });

  it('Karo kan ikke læse, ændre eller slette Simons passkeys og påmindelser', async () => {
    const before = await snapshot(simon);
    const bodies: Record<string, unknown> = {
      'POST /api/me/push': { endpoint: simon.endpoint, kinds: ['mobilitet'] },
      'DELETE /api/me/push': { endpoint: simon.endpoint },
      'POST /api/me/push/status': { endpoint: simon.endpoint },
      'POST /api/me/push/test': { endpoint: simon.endpoint },
      'PATCH /api/me/passkeys/:id': { label: 'overtaget' },
      'POST /api/me/onboarding': { name: 'Karo', thresholdHr: null, coach: false },
    };
    for (const k of OTHER.session) {
      // At tilmelde samme enhed igen flytter den til den, der er logget ind dér. Det testes i push.test.ts.
      if (k === 'POST /api/me/push') continue;
      const [method, path] = k.split(' ');
      const res = await call(w, w.karo, fillIn(path, simon), { method, json: method === 'GET' ? undefined : (bodies[k] ?? {}) });
      const text = await res.text();
      if (path.includes(':id')) expect(res.status, k).toBe(404);
      expect(leaks(text, simon), k).toBe(false);
    }
    expect(await snapshot(simon)).toEqual(before);
  });

  it('admin ser brugere og adgange, men ingen træningsdata, og kan ikke logge ind som Karo', async () => {
    const users = await (await call(w, w.simon, '/api/admin/users')).text();
    expect(leaks(users, karo)).toBe(false);
    expect((await call(w, w.simon, '/api/admin/invites', { method: 'POST', json: { name: 'Karo', userId: karo.userId } })).status).toBe(403);
  });

  it('de åbne ruter giver kun det, hemmeligheden gælder for', async () => {
    const mine = await (await call(w, null, `/api/cast/${karo.castToken}`)).text();
    expect(mine).toContain(karo.marker);
    expect(leaks(mine, simon)).toBe(false);
    expect((await call(w, null, `/api/cast/${'0'.repeat(32)}`)).status).toBe(404);
    for (const k of ['/api/health', '/api/auth/invite/forkert', '/api/coros/callback', '/api/withings/callback']) expect(leaks(await (await call(w, w.karo, k)).text(), simon), k).toBe(false);
  });

  it('kalenderfeedet: hvert token gælder kun sin egen atlet', async () => {
    const feed = (slug: string, token: string) => fetchWorker(w, `/cal/${slug}/${token}.ics`);
    const own = await feed('karo', karo.calToken);
    expect(own.status).toBe(200);
    const text = (await own.text()).replace(/\r\n /g, '');
    expect(text).toContain(karo.marker);
    expect(leaks(text, simon)).toBe(false);
    expect((await feed('simon', karo.calToken)).status).toBe(404);
    expect((await feed('karo', simon.calToken)).status).toBe(404);
  });
});

// ─── MCP ────────────────────────────────────────────────────────────────────

interface McpCase {
  args: (f: Fx) => unknown;
  /** Tabeller værktøjet skriver i. Tom = læser kun. */
  writes: string[];
  ownerOnly?: boolean;
  /** Kald med den andens id skal fejle (ellers skal svaret blot være uden den andens data). */
  foreignFails?: boolean;
}
const read = (args: (f: Fx) => unknown = () => ({}), foreignFails = false): McpCase => ({ args, writes: [], foreignFails });
const rationale = 'Test';
const MCP: Record<string, McpCase> = {
  hent_status: read(),
  hent_profil: read(),
  hent_plan: read(() => ({ version: 1, sti: '' })),
  hent_uge: read(() => ({ uge: 1 })),
  hent_ovelseshistorik: read(() => ({ exerciseId: 'enbens-rdl' })),
  list_ovelser: read(),
  hent_smertetrend: read(),
  hent_lysketrend: read(),
  hent_mobilitet: read(),
  hent_lob: read(() => ({ fra: '2026-10-01' })),
  list_yogastillinger: read(),
  hent_maal: read(),
  hent_maalfremdrift: read((f) => ({ maalId: f.uuid(11) }), true),
  hent_metrik: read(() => ({ metricKey: 'vo2max', fra: '2026-01-01' })),
  list_metrikker: read(),
  foreslaa_planaendring: { args: () => ({ summary: 'Ny titel', rationale, patch: [{ op: 'replace', path: '/title', value: 'Ny titel' }] }), writes: ['plan_proposals'] },
  foreslaa_ny_plan: { args: (f) => ({ summary: 'Ny plan', rationale, plan: planArg, maalId: f.uuid(11) }), writes: ['plan_proposals'], foreignFails: true },
  foreslaa_overvaagning: { args: (f) => ({ summary: 'Stop', rationale, aendringer: [{ handling: 'deaktiver_monitor', monitorId: f.monitorId }] }), writes: ['plan_proposals'], foreignFails: true },
  foreslaa_yogarutine: { args: () => ({ minutter: 10, omraader: ['hofter'], gangePrUge: 1, rationale }), writes: ['plan_proposals'] },
  foreslaa_maal: { args: (f) => ({ summary: 'Drop målet', rationale, ops: [{ op: 'saet_status', goalId: f.uuid(11), status: 'droppet' }] }), writes: ['goal_proposals'], foreignFails: true },
  log_lob: { args: (f) => ({ dato: '2026-10-07', distanceKm: 5, tid: '30:00', smerte: [{ monitorId: f.monitorId, score: 1 }] }), writes: ['workouts', 'pain_scores'], ownerOnly: true, foreignFails: true },
  skriv_note: { args: () => ({ tekst: 'Godt gået' }), writes: ['coach_notes'], ownerOnly: true },
  gem_coros_data: { args: (f) => ({ maalinger: [{ date: '2026-10-06', metricKey: 'vo2max', value: f.slug === 'karo' ? 51 : 52, unit: 'ml/kg/min' }] }), writes: ['metric_snapshots'], ownerOnly: true },
};
let planArg: unknown;

describe('alle MCP-værktøjer', () => {
  beforeEach(async () => {
    planArg = { ...(await planFor('Ny plan')), startDate: (await planFor('x')).startDate };
    // Værktøjet under det gamle navn vises kun med en lyske-monitor (Simon har en fra planen).
    await w.db.prepare("INSERT INTO monitors (athlete_id, label, active, sort) VALUES (?, 'Højre lyske', 1, 9)").bind(karo.athleteId).run();
  });
  const tool = async (slug: string, token: string, name: string, args: unknown) => {
    const r = await mcpCall(w, slug, token, 'tools/call', { name, arguments: args });
    const text = r.json?.result?.content?.[0].text ?? JSON.stringify(r.json);
    return { status: r.status, error: r.json?.result?.isError === true || !r.json?.result, text };
  };

  it.each(Object.entries(MCP))('%s: ejer, den andens id, den andens forbindelse, træner og fjernet adgang', async (name, c) => {
    const def = TOOLS.find((t) => t.name === name)!;
    expect(!!def.ownerOnly).toBe(!!c.ownerOnly);
    expect(def.readOnly).toBe(c.writes.length === 0);

    await makeCoach(simon, karo);
    const own = (await oauthConnect(w, karo, 'karo')).access;
    const coach = (await oauthConnect(w, simon, 'karo')).access;
    const simonBefore = await snapshot(simon);

    // Karos forbindelse på Simons adresse, og omvendt.
    expect((await tool('simon', own, name, c.args(simon))).status).toBe(401);
    expect((await tool('karo', (await oauthConnect(w, simon, 'simon')).access, name, c.args(karo))).status).toBe(401);

    // Simons kendte id'er på Karos forbindelse.
    const karoBefore = await snapshot(karo, ['mcp_audit']);
    const foreign = await tool('karo', own, name, c.args(simon));
    // En fejl må gentage det id, Karo selv sendte, men intet andet.
    expect(leaks(foreign.text.replaceAll(simon.uuid(11), ''), simon), foreign.text.slice(0, 300)).toBe(false);
    if (c.foreignFails) {
      expect(foreign.error, foreign.text.slice(0, 300)).toBe(true);
      expect(await snapshot(karo, ['mcp_audit'])).toEqual(karoBefore);
    }

    // Træneren: læse og foreslå, aldrig skrive i loggen eller ændre noget direkte.
    const beforeCoach = await snapshot(karo, ['mcp_audit']);
    const asCoach = await tool('karo', coach, name, c.args(karo));
    expect(asCoach.error, asCoach.text.slice(0, 300)).toBe(!!c.ownerOnly);
    const changed = (a: Record<string, unknown[]>, b: Record<string, unknown[]>) => Object.keys(a).filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t]));
    expect(changed(beforeCoach, await snapshot(karo, ['mcp_audit'])).sort()).toEqual(c.ownerOnly ? [] : [...c.writes].sort());

    // Ejeren: virker, skriver kun hvor det skal, og svaret siger først, hvem det handler om.
    const beforeOwner = await snapshot(karo, ['mcp_audit']);
    const r = await tool('karo', own, name, c.args(karo));
    expect(r.error, r.text.slice(0, 400)).toBe(false);
    expect(r.text.startsWith('{"atlet":{"slug":"karo","navn":"Karo"}')).toBe(true);
    expect(leaks(r.text, simon)).toBe(false);
    expect(r.text).not.toMatch(/simon/i);
    expect(changed(beforeOwner, await snapshot(karo, ['mcp_audit'])).sort()).toEqual([...c.writes].sort());

    // Fjernet adgang virker fra næste kald, og Simons data er urørt hele vejen.
    expect((await call(w, karo, `/api/a/karo/sharing/${simon.userId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await tool('karo', coach, name, c.args(karo))).status).toBe(404);
    expect(await snapshot(simon)).toEqual(simonBefore);
  });
});
