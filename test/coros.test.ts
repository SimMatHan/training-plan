// Direkte forbindelse til COROS mod en falsk COROS-server med samme protokol (OAuth med PKCE, MCP over HTTP) og samme
// tekstformater. Alle tal er opdigtede.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import { coverage, hasWatchValues, matchRuns, watchRunsFor, watchValues, zoneTimes, activityFor, type CorosActivity } from '../shared/coros';
import { seal, unseal, randomToken } from '../worker/crypto';
import { corosClient, corosUrl } from '../worker/services/coros/client';
import { heartRateDuring, parseEvoLab, parseHeartRate, parseHrv, parseLaps, parsePredictions, parseRecords, parseRecovery, parseRestingHr, parseSleep, parseWeight } from '../worker/services/coros/parse';
import { linkRuns, logActivity, syncCoros, syncDueConnections } from '../worker/services/coros/sync';
import { logRun } from '../worker/services/workouts';
import { getActivePlan } from '../worker/services/plan';
import { pushChanges } from '../worker/services/sync';
import { dateOfDay } from '../shared/resolve';
import { addDays, todayInCopenhagen } from '../worker/services/clock';
import { call, createWorld, fetchWorker, type World } from './world';

const iso = (c: string) => `${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6)}`;
const days = (a: Record<string, any>) => {
  const out: string[] = [];
  for (let d = iso(a.endDate); d >= iso(a.startDate); d = addDays(d, -1)) out.push(d);
  return out;
};
const sleepDay = (d: string) => `${d}\nSleep Score: 81\nDaily Sleep: 7h 40min (incl. naps)\nMain Sleep (asleep): 7h 20min\nMain Sleep Period (incl. awake): 7h 40min\nDeep Sleep Ratio: 18%\nLight Sleep Ratio: 60%\nREM Ratio: 17%\nAwake Ratio: 5%\nAwake Time: 20 min\nNaps Total: 20 min\n`;
const lapReply = JSON.stringify({
  columns: [],
  lapGroups: [
    { type: 2, laps: [{ lapIndex: 1, distance: 100000, time: 330.4, avgHr: 141, maxHr: 150 }, { lapIndex: 2, distance: 100000, time: 320, avgHr: 149, maxHr: 158 }, { lapIndex: 3, distance: 2000, time: 9, avgHr: 150, maxHr: 151 }] },
    { type: -1, laps: [{ lapIndex: 1, distance: 202000, time: 659, avgHr: 145, maxHr: 158, avgCadence: 165.4, elevGain: 12 }] },
  ],
});

interface Fake {
  fetch: typeof fetch;
  calls: { tool: string; args: Record<string, any> }[];
  http: number;
  tokens: { access: string; refresh: string };
  refreshes: number;
  revoked: string[];
  registrations: number;
  /** Værktøjer der svarer med fejl. */
  broken: Set<string>;
  records: { id: string; sport: number; name: string; date: string; start: string; min: number; km: number }[];
  sse: boolean;
  challenge?: string;
}

function fakeCoros(): Fake {
  const f: Fake = { calls: [], http: 0, tokens: { access: 'a0', refresh: 'r0' }, refreshes: 0, revoked: [], registrations: 0, broken: new Set(), records: [], sse: false, fetch: null as never };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const tool = (name: string, a: Record<string, any>): string => {
    switch (name) {
      case 'querySleepOverview': return `Sleep Overview\n========================\n\n${days(a).map(sleepDay).join('\n')}`;
      case 'querySleepHrv':
        expect(days(a).length).toBeLessThanOrEqual(7);
        return `Sleep HRV — x\n\nHRV Assessment\n===\n\n${days(a).map((d) => `${d}:\n  HRV Avg: 61 ms — Normal\n  Normal Range: 50 - 75 ms\n  Baseline: 62 ms`).join('\n')}\n\nSleep HRV Time Series — x\n===\n\n2026-12-20:\n  timestamp=1, hrv=99 ms`;
      case 'queryDailyHealthData':
        return a.metrics === 'weight' ? 'No weight data found.' : `Daily Health Data\n\n${days(a).map((d) => `--- ${d.replaceAll('-', '')} ---\nHeart Rate: Avg 60 bpm\nTest RHR: 48 bpm\n`).join('\n')}`;
      case 'queryEvoLab':
        if (!a.startDate) return 'Fitness Assessment Overview\n===\n\nVO2max: 50\n5 km Prediction: 22:00\n10 km Prediction: 45:30\nHalf Marathon Prediction: 1:41:00\nMarathon Prediction: 3:40:00';
        return a.section === 'recovery' ? `Recovery — x\n${days(a).map((d) => `${d}: 97 %`).join('\n')}` : `EvoLab — x\n${days(a).map((d) => `${d}: VO2max 50, running level 80.1, threshold pace 4:35 /km, threshold HR 168 bpm, load 6-week 40, load 7-day 20, ratio 0.5`).join('\n')}`;
      case 'querySportRecords': {
        const rows = f.records.filter((r) => r.date >= iso(a.startDate) && r.date <= iso(a.endDate));
        if (!rows.length) return 'No sport records found from x to y.';
        return `Sport Records — x (${rows.length} records)\n===\n\n${rows.map((r, i) => { const s = Date.parse(r.start) / 1000; return `${i + 1}. ${r.name} — ${r.date}\n   Location: Hemmelig Park\n   Start Coordinates: 55.1, 12.1\n   Time Window: startTimestamp=${s} | endTimestamp=${s + r.min * 60}\n   Duration: ${r.min}:00 | Distance: ${r.km.toFixed(2)} km\n   Average Pace: 5:30 /km | Avg HR: 145 bpm | Calories: 1,200 kcal\n   LabelId: ${r.id} | SportType: ${r.sport}`; }).join('\n\n')}`;
      }
      case 'queryActivityLapData': return lapReply;
      case 'queryHeartRateTimeSeries': return `Heart rate ${iso(a.startDate)} (UTC+01:00), 1-minute samples\n${Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00 ${Array.from({ length: 60 }, (_, m) => (m === 3 ? '-' : 140 + (m % 5))).join(' ')}`).join('\n')}`;
      default: throw new Error(`uventet værktøj ${name}`);
    }
  };
  f.fetch = vi.fn(async (input: any, init: any = {}) => {
    f.http++;
    const url = new URL(String(input));
    if (!url.hostname.endsWith('.coros.com')) throw new Error(`uventet kald til ${url.hostname}`);
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json({ resource: 'https://mcpeu.coros.com/mcp', authorization_servers: ['https://mcpeu.coros.com'] });
    if (url.pathname === '/.well-known/oauth-authorization-server')
      return json({ authorization_endpoint: 'https://mcpeu.coros.com/oauth2/authorize', token_endpoint: 'https://mcpeu.coros.com/oauth2/token', registration_endpoint: 'https://mcpeu.coros.com/connect/register', revocation_endpoint: 'https://mcpeu.coros.com/oauth2/revoke' });
    if (url.pathname === '/connect/register') { f.registrations++; return json({ client_id: 'klient-1' }, 201); }
    if (url.pathname === '/oauth2/revoke') { f.revoked.push(new URLSearchParams(init.body).get('token')!); return new Response('', { status: 200 }); }
    if (url.pathname === '/oauth2/token') {
      const p = new URLSearchParams(init.body);
      if (p.get('grant_type') === 'refresh_token') {
        if (p.get('refresh_token') !== f.tokens.refresh) return json({ error: 'invalid_grant' }, 400);
        f.refreshes++;
        f.tokens = { access: `a${f.refreshes}`, refresh: `r${f.refreshes}` };
      } else {
        const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.get('code_verifier')!))).toString('base64url');
        if (p.get('code') !== 'god-kode' || digest !== f.challenge) return json({ error: 'invalid_grant' }, 400);
      }
      return json({ access_token: f.tokens.access, refresh_token: f.tokens.refresh, expires_in: 30 * 86400 });
    }
    if (url.pathname !== '/mcp') return new Response('', { status: 404 });
    if (init.headers.Authorization !== `Bearer ${f.tokens.access}`) return new Response('', { status: 401 });
    const body = JSON.parse(init.body);
    if (body.method === 'initialize') return json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'coros', version: '1' } } }, 200, { 'Mcp-Session-Id': 's1' });
    expect(init.headers['Mcp-Session-Id']).toBe('s1');
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    const { name, arguments: args } = body.params;
    f.calls.push({ tool: name, args });
    const text = f.broken.has(name) ? null : tool(name, args);
    const reply = { jsonrpc: '2.0', id: body.id, result: text === null ? { content: [{ type: 'text', text: 'internal error' }], isError: true } : { content: [{ type: 'text', text: text.startsWith('{') ? text : JSON.stringify(text) }] } };
    return f.sse ? new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}\n\nevent: message\ndata: ${JSON.stringify(reply)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }) : json(reply);
  }) as never;
  return f;
}

let w: World;
let coros: Fake;
const today = todayInCopenhagen();
beforeEach(async () => {
  w = await createWorld();
  coros = fakeCoros();
  vi.stubGlobal('fetch', coros.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  };
});

const env = () => ({ db: w.db, kv: w.env.OAUTH_KV as KVNamespace });
const simon = () => ({ id: w.simon.athleteId, slug: 'simon' });
const count = async (sql: string, ...args: unknown[]) => (await w.db.prepare(sql).bind(...args).first<number>('n'))!;

async function beginLogin(who = w.simon) {
  const res = await call(w, who, `/api/a/${who.slug}/coros/connect`, { method: 'POST' });
  expect(res.status).toBe(200);
  const url = new URL(((await res.json()) as { url: string }).url);
  coros.challenge = url.searchParams.get('code_challenge')!;
  return url;
}
const callback = (state: string, cookie: string | null, code = 'god-kode') => fetchWorker(w, `/api/coros/callback?code=${code}&state=${state}`, { redirect: 'manual', ...(cookie && { headers: { Cookie: cookie } }) });
async function connect() {
  const url = await beginLogin();
  expect((await callback(url.searchParams.get('state')!, w.simon.cookie)).headers.get('Location')).toBe('/datakilder?coros=ok');
}
const overview = async (who = w.simon, slug = 'simon') => (await (await call(w, who, `/api/a/${slug}/coros`)).json()) as any;

describe('login', () => {
  it('sender til COROS med PKCE, og callback forbinder', async () => {
    const url = await beginLogin();
    expect(url.origin + url.pathname).toBe('https://mcpeu.coros.com/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: 'klient-1', redirect_uri: 'https://traeningsnav.test/api/coros/callback', code_challenge_method: 'S256', resource: 'https://mcpeu.coros.com/mcp' });
    const res = await callback(url.searchParams.get('state')!, w.simon.cookie);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/datakilder?coros=ok');
    expect((await overview()).forbindelse).toMatchObject({ status: 'aktiv', lastSuccess: null });
    // Næste login genbruger registreringen.
    await beginLogin();
    expect(coros.registrations).toBe(1);
  });

  it('gemmer aldrig tokens eller nøglen læsbart i databasen, og svaret røber dem ikke', async () => {
    await connect();
    const dump = JSON.stringify([(await w.db.prepare('SELECT * FROM coros_connections').all()).results, (await w.db.prepare('SELECT * FROM app_keys').all()).results, await overview()]);
    expect(dump).not.toContain('"a0"');
    expect(dump).not.toContain('"r0"');
    const row = (await w.db.prepare('SELECT key_id FROM coros_connections').first<{ key_id: string }>())!;
    expect(dump).not.toContain(await env().kv.get(`coros-noegle:${row.key_id}`));
    expect(await count('SELECT COUNT(*) AS n FROM coros_logins')).toBe(0);
  });

  it('afviser en anden bruger, manglende session, genbrug, forkert kode og afbrudt login', async () => {
    const state = (await beginLogin()).searchParams.get('state')!;
    expect((await callback(state, w.karo.cookie)).headers.get('Location')).toBe('/datakilder?coros=fejl');
    expect((await callback(state, null)).headers.get('Location')).toBe('/datakilder?coros=login');
    expect((await callback(state, w.simon.cookie)).headers.get('Location')).toBe('/datakilder?coros=ok');
    expect((await callback(state, w.simon.cookie)).headers.get('Location')).toBe('/datakilder?coros=fejl');
    const second = (await beginLogin()).searchParams.get('state')!;
    expect((await callback(second, w.simon.cookie, 'forkert')).headers.get('Location')).toBe('/datakilder?coros=fejl');
    expect((await fetchWorker(w, '/api/coros/callback?error=access_denied', { redirect: 'manual' })).headers.get('Location')).toBe('/datakilder?coros=afbrudt');
  });

  it('afbryder: tokenet trækkes tilbage, forbindelsen slettes, og data bliver', async () => {
    await connect();
    await call(w, w.simon, '/api/a/simon/coros/sync', { method: 'POST' });
    const before = await count('SELECT COUNT(*) AS n FROM metric_snapshots');
    expect(before).toBeGreaterThan(50);
    const res = await call(w, w.simon, '/api/a/simon/coros/connection', { method: 'DELETE' });
    expect(((await res.json()) as any).status).toBe('ingen');
    expect(coros.revoked).toEqual(['r0']);
    expect(await count('SELECT COUNT(*) AS n FROM coros_connections')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM metric_snapshots')).toBe(before);
  });
});

describe('adgang', () => {
  it('Karo får 404, og en træner kan se, men ikke forbinde, hente eller afbryde', async () => {
    for (const [method, path] of [['GET', ''], ['GET', '/activities'], ['POST', '/connect'], ['POST', '/sync'], ['DELETE', '/connection'], ['POST', '/activities/1/log']] as const)
      expect((await call(w, w.karo, `/api/a/simon/coros${path}`, { method })).status, path).toBe(404);
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-12-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    expect((await call(w, w.karo, '/api/a/simon/coros')).status).toBe(200);
    expect((await call(w, w.karo, '/api/a/simon/coros/activities')).status).toBe(200);
    for (const [method, path] of [['POST', '/connect'], ['POST', '/sync'], ['DELETE', '/connection'], ['POST', '/activities/1/log']] as const)
      expect((await call(w, w.karo, `/api/a/simon/coros${path}`, { method })).status, path).toBe(403);
    expect(coros.http).toBe(0);
  });
});

describe('hentning', () => {
  const run = (over: Partial<Fake['records'][number]> = {}) => ({ id: '9001', sport: 100, name: 'Outdoor Run', date: today, start: `${today}T09:00:00.000Z`, min: 11, km: 2.02, ...over });

  it('henter 14 dage først, derefter historikken i bidder til 90 dage', async () => {
    await connect();
    const first = await syncCoros(env(), simon());
    expect(first).toMatchObject({ status: 'aktiv', lastError: null, backfill: { done: 14, total: 90 } });
    expect(await count("SELECT COUNT(*) AS n FROM metric_snapshots WHERE metric_key = 'soevn_min'")).toBe(14);
    let state = first;
    for (let i = 0; i < 3; i++) {
      coros.http = 0;
      state = await syncCoros(env(), simon());
      expect(coros.http).toBeLessThanOrEqual(45);
    }
    expect(state.backfill).toBeNull();
    for (const key of ['soevn_min', 'soevn_score', 'hrv_nat', 'hvilepuls', 'restitution_pct', 'vo2max', 'taerskelpuls', 'traeningsbelastning_7d'])
      expect(await count('SELECT COUNT(*) AS n FROM metric_snapshots WHERE metric_key = ?', key), key).toBe(90);
    const oldest = await w.db.prepare("SELECT MIN(date) AS n FROM metric_snapshots WHERE metric_key = 'hrv_nat'").first<string>('n');
    expect(oldest).toBe(addDays(today, -89));
  });

  it('gemmer værdierne med rigtig betydning', async () => {
    await connect();
    await syncCoros(env(), simon());
    const get = async (key: string) => (await w.db.prepare('SELECT value, unit, meta_json, source FROM metric_snapshots WHERE metric_key = ? AND date = ?').bind(key, today).first<any>())!;
    expect(await get('soevn_min')).toMatchObject({ value: 440, source: 'coros', meta_json: JSON.stringify({ dyb: 18, let: 60, rem: 17, vaagen: 5 }) });
    expect(await get('hrv_nat')).toMatchObject({ value: 61, meta_json: JSON.stringify({ lav: 50, hoej: 75, basis: 62 }) });
    expect((await get('taerskeltempo_sek_km')).value).toBe(275);
    expect((await get('prognose_halvmaraton_sek')).value).toBe(6060);
    expect((await get('traeningsbelastning_7d')).value).toBe(20);
  });

  it('gemmer splits og puls, men aldrig sted, og kobler til det loggede løb uden at ændre det', async () => {
    const { workout } = await logRun(w.db, w.simon.athleteId, { date: today, distanceKm: 2, durationSec: 335, rpe: 4, note: 'Rolig' });
    coros.records = [run(), run({ id: '9002', sport: 1006, name: 'Padel', start: `${today}T15:00:00.000Z`, min: 50, km: 0.1 })];
    await connect();
    await syncCoros(env(), simon());
    const list = (await (await call(w, w.simon, '/api/a/simon/coros/activities')).json()) as CorosActivity[];
    const a = list.find((x) => x.id === '9001')!;
    expect(a).toMatchObject({ distanceM: 2020, durationSec: 660, maxHr: 158, cadence: 165, elevGainM: 12, calories: 1200, detailed: true, workoutUuid: workout.uuid });
    expect(a.laps).toEqual([{ m: 1000, sek: 330, puls: 141, max: 150 }, { m: 1000, sek: 320, puls: 149, max: 158 }, { m: 20, sek: 9, puls: 150, max: 151 }]);
    // 09:00Z er 10:00 i UTC+1; minut 3 har ingen måling.
    expect(a.hr.slice(0, 5)).toEqual([140, 141, 142, null, 144]);
    expect(a.hr).toHaveLength(12);
    expect(JSON.stringify((await w.db.prepare('SELECT * FROM coros_activities').all()).results)).not.toMatch(/Hemmelig|55\.1/);
    const saved = (await w.db.prepare('SELECT * FROM workouts WHERE uuid = ?').bind(workout.uuid).first<any>())!;
    expect(saved).toMatchObject({ coros_activity_id: '9001', distance_km: 2, duration_sec: 335, rpe: 4, note: 'Rolig' });
    expect(Date.parse(saved.updated_at) - Date.parse(workout.updated_at)).toBe(1);
    // Kun løb kobles; padel står frit, og intet nyt er logget.
    expect(await count("SELECT COUNT(*) AS n FROM workouts WHERE date = ?", today)).toBe(1);
  });

  it('kobler ikke, når det er tvetydigt', async () => {
    await logRun(w.db, w.simon.athleteId, { date: today, distanceKm: 2, durationSec: 600 });
    await logRun(w.db, w.simon.athleteId, { date: today, distanceKm: 2.1, durationSec: 600 });
    coros.records = [run()];
    await connect();
    await syncCoros(env(), simon());
    expect(await count('SELECT COUNT(*) AS n FROM workouts WHERE coros_activity_id IS NOT NULL')).toBe(0);
    expect(await linkRuns(w.db, w.simon.athleteId, new Date().toISOString())).toBe(0);
  });

  it('føjer et ulogget løb til loggen præcis én gang', async () => {
    coros.records = [run(), run({ id: '9002', sport: 1006, name: 'Padel' })];
    await connect();
    await syncCoros(env(), simon());
    const log = (id: string) => call(w, w.simon, `/api/a/simon/coros/activities/${id}/log`, { method: 'POST' });
    const a = (await (await log('9001')).json()) as any;
    expect((await (await log('9001')).json()) as any).toEqual(a);
    expect(await w.db.prepare('SELECT distance_km, duration_sec, avg_hr, source FROM workouts WHERE uuid = ?').bind(a.workoutUuid).first()).toEqual({ distance_km: 2.02, duration_sec: 660, avg_hr: 145, source: 'app' });
    expect((await log('9002')).status).toBe(400);
    expect((await log('77')).status).toBe(404);
    expect((await log('x')).status).toBe(400);
  });

  describe('kobling til planen', () => {
    /** Det første planlagte løb i planen, og et løb fra uret på en dato. */
    async function planned() {
      const { plan } = await getActivePlan(w.db, w.simon.athleteId);
      const isRun = (id: string) => plan.sessions.find((s) => s.id === id)!.kind === 'løb';
      const week = plan.weeks.find((x) => x.sessions.some((s) => isRun(s.sessionId)))!;
      const session = week.sessions.find((s) => isRun(s.sessionId))!;
      return { week, session, date: dateOfDay(week, session.day) };
    }
    const watchRun = (id: string, date: string) =>
      w.db.prepare("INSERT INTO coros_activities (athlete_id, label_id, sport_type, name, date, duration_sec, distance_m, avg_hr, updated_at) VALUES (?, ?, 100, 'Outdoor Run', ?, 1764, 5250, 140, ?)").bind(w.simon.athleteId, id, date, `${date}T12:00:00.000Z`).run();
    const saved = (uuid: string) => w.db.prepare('SELECT * FROM workouts WHERE uuid = ?').bind(uuid).first<any>();

    it('knytter løbet til dagens planlagte løb, og et løb mere samme dag står uden for planen', async () => {
      const { week, session, date } = await planned();
      await watchRun('1', date);
      await watchRun('2', date);
      const at = new Date(`${date}T20:00:00Z`);
      const first = await logActivity(w.db, w.simon.athleteId, '1', at);
      expect(await saved(first.workoutUuid)).toMatchObject({ planned_session_id: session.sessionId, planned_day: session.day, week_no: week.weekNo, activity: null, distance_km: 5.25, duration_sec: 1764, avg_hr: 140, coros_activity_id: '1' });
      expect(await logActivity(w.db, w.simon.athleteId, '1', at)).toEqual(first);
      const second = await logActivity(w.db, w.simon.athleteId, '2', at);
      expect(await saved(second.workoutUuid)).toMatchObject({ planned_session_id: null, activity: 'Løb' });
    });

    it('opretter intet, når et løb er i gang den dag', async () => {
      const { date } = await planned();
      await watchRun('1', date);
      const at = new Date(`${date}T20:00:00Z`);
      const { workout } = await logRun(w.db, w.simon.athleteId, { date, distanceKm: 1, durationSec: 600 }, at);
      const later = new Date(at.getTime() + 1000).toISOString();
      await pushChanges(w.db, w.simon.athleteId, { workouts: [{ ...workout, finished_at: null, distance_km: null, duration_sec: null, updated_at: later }] }, later);
      await expect(logActivity(w.db, w.simon.athleteId, '1', at)).rejects.toThrow('allerede et løb i gang');
      expect(await count('SELECT COUNT(*) AS n FROM workouts WHERE date = ?', date)).toBe(1);
    });
  });

  it('viser en delvis fejl, beholder resten og henter hullet næste gang', async () => {
    await connect();
    coros.broken.add('querySleepOverview');
    const partial = await syncCoros(env(), simon());
    expect(partial.lastError).toBe('Kunne ikke hente: søvn.');
    expect(await count("SELECT COUNT(*) AS n FROM metric_snapshots WHERE metric_key = 'hrv_nat'")).toBe(14);
    coros.broken.clear();
    expect((await syncCoros(env(), simon())).lastError).toBeNull();
    expect(await count("SELECT COUNT(*) AS n FROM metric_snapshots WHERE metric_key = 'soevn_min' AND date > ?", addDays(today, -14))).toBe(14);
  });

  it('siger ikke, at der er hentet, når alt fejler', async () => {
    await connect();
    for (const t of ['querySleepOverview', 'querySleepHrv', 'queryDailyHealthData', 'queryEvoLab', 'querySportRecords']) coros.broken.add(t);
    const c = await syncCoros(env(), simon());
    expect(c.lastSuccess).toBeNull();
    expect(c.lastError).toContain('søvn');
  });

  it('fornyer tokenet, når det afvises; mislykkes det, bedes der om nyt login', async () => {
    await connect();
    coros.tokens.access = 'nyt';
    expect((await syncCoros(env(), simon())).lastError).toBeNull();
    expect(coros.refreshes).toBe(1);
    coros.tokens = { access: 'x', refresh: 'x' };
    expect(await syncCoros(env(), simon())).toMatchObject({ status: 'udløbet', lastError: 'Log ind på COROS igen.' });
    const http = coros.http;
    await syncCoros(env(), simon());
    expect(coros.http).toBe(http);
    await connect();
    expect((await overview()).forbindelse).toMatchObject({ status: 'aktiv', lastError: null });
  });

  it('kører kun én hentning ad gangen', async () => {
    await connect();
    await Promise.all([syncCoros(env(), simon()), syncCoros(env(), simon())]);
    expect(coros.calls.filter((c) => c.tool === 'querySleepOverview')).toHaveLength(1);
  });

  it('læser også svar som SSE', async () => {
    coros.sse = true;
    await connect();
    expect((await syncCoros(env(), simon())).lastError).toBeNull();
  });

  it('cron henter hver tredje time om dagen, ikke om natten, og rører ikke påmindelserne', async () => {
    await connect();
    const at = (h: number) => new Date(`2027-01-10T${String(h).padStart(2, '0')}:20:00Z`);
    expect(await syncDueConnections(env(), { now: at(2) })).toEqual({ hentet: 0 });
    for (const h of [5, 6, 7, 8]) await syncDueConnections(env(), { now: at(h) });
    expect((await overview()).forbindelse.backfill).toBeNull();
    expect(await syncDueConnections(env(), { now: at(9) })).toEqual({ hentet: 0 });
    expect(await syncDueConnections(env(), { now: at(12) })).toEqual({ hentet: 1 });
    const waits: Promise<unknown>[] = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await worker.scheduled({ cron: '20 * * * *' } as never, w.env as never, { waitUntil: (p: Promise<unknown>) => void waits.push(p) } as never);
    await Promise.all(waits);
    expect(waits).toHaveLength(1);
  });
});

describe('klient og kryptering', () => {
  it('taler kun https med coros.com', () => {
    expect(corosUrl('https://mcpeu.coros.com/mcp')).toBe('https://mcpeu.coros.com/mcp');
    for (const bad of ['http://mcp.coros.com/', 'https://coros.com.evil.dk/', 'https://evilcoros.com/', 'https://mcp.coros.com:8443/', 'https://a@mcp.coros.com/']) expect(() => corosUrl(bad), bad).toThrow();
  });
  it('afviser et for stort svar', async () => {
    const big = (async () => new Response('x'.repeat(1_000_001))) as never;
    await expect(corosClient('https://mcp.coros.com/mcp', 't', { fetcher: big }).call('queryEvoLab', {})).rejects.toThrow('for stort');
  });
  it('en krypteret tekst kan kun læses med samme nøgle og formål', async () => {
    const key = randomToken();
    const s = await seal(key, 'hemmeligt æøå', 'a');
    expect(await unseal(key, s, 'a')).toBe('hemmeligt æøå');
    await expect(unseal(key, s, 'b')).rejects.toThrow();
    await expect(unseal(randomToken(), s, 'a')).rejects.toThrow();
  });
});

describe('tolkning', () => {
  it('tomme svar giver ingen rækker; ukendte formater er en fejl', () => {
    const empty: [(t: string) => unknown[], string][] = [
      [parseSleep, 'No sleep overview data found.'],
      [parseHrv, 'Sleep HRV — x\n\nNo data found in the last 3 days.\n\nNo sleep HRV time series data found in the last 3 days.'],
      [parseRestingHr, 'No daily health data found for 20200101 to 20200102.'],
      [parseRecovery, 'No recovery data in this range.'],
      [parseRecords, 'No sport records found from 2020-01-01 to 2020-01-03.'],
      [parseWeight, 'No weight data found.'],
      [parseEvoLab, 'No EvoLab data in this range.'],
    ];
    for (const [parse, text] of empty) {
      expect(parse(text)).toEqual([]);
      expect(() => parse('<html>Noget helt andet</html>')).toThrow('Ukendt svar');
    }
    expect(() => parseLaps('Noget andet')).toThrow();
    expect(() => parsePredictions('Noget andet', today)).toThrow();
  });
  it('dage uden hvilepuls springes over', () => {
    expect(parseRestingHr('--- 20261101 ---\nHeart Rate: Avg 50 bpm\nTest RHR: No data\n\n--- 20261102 ---\nTest RHR: 43 bpm')).toEqual([{ date: '2026-11-02', metricKey: 'hvilepuls', value: 43, unit: 'bpm' }]);
  });
  it('læser vægt, meter, timer og en træning uden distance', () => {
    expect(parseWeight('Weight — 2026-09-24 to 2026-12-22 (kg)\n2026-12-13: 80.5')).toEqual([{ date: '2026-12-13', metricKey: 'kropsvaegt_kg', value: 80.5, unit: 'kg' }]);
    const [padel, gym] = parseRecords('Sport Records — x (2 records)\n===\n\n1. Padel — 2026-12-22\n   Duration: 52:45 | Distance: 126 m\n   Average Speed: 0.1 km/h | Avg HR: 114 bpm | Calories: 486 kcal\n   LabelId: 1 | SportType: 1006\n\n2. Gym Cardio — 2026-12-17\n   Duration: 1:03:34\n | Avg HR: 94 bpm | Calories: 422 kcal\n   LabelId: 2 | SportType: 400');
    expect(padel).toMatchObject({ distanceM: 126, durationSec: 3165, avgHr: 114 });
    expect(gym).toMatchObject({ distanceM: null, durationSec: 3814, startedAt: null });
  });
  it('læser puls med flere værdier i et minut og skift af tidszone', () => {
    const s = parseHeartRate('Heart rate 2026-12-19 (UTC+01:00)\n14:00 - 100/110 105+30\nSegment (UTC+02:00)\n16:00 120', '2026-12-19');
    expect(s.map(([t, v]) => [new Date(t).toISOString().slice(11, 16), v])).toEqual([['13:01', 105], ['13:02', 105], ['14:00', 120]]);
    expect(heartRateDuring(s, '2026-12-19T13:01:30Z', '2026-12-19T13:03:10Z')).toEqual([105, 105, null]);
    expect(heartRateDuring(s, '2026-12-19T20:00:00Z', '2026-12-19T20:10:00Z')).toEqual([]);
  });
});

describe('fælles beregninger', () => {
  it('zoner: tæller målte minutter, og intet uden tærskelpuls', () => {
    const z = zoneTimes([140, 144, 145, 153, 161, 170, null], 170)!;
    expect(z.map((x) => x.minutes)).toEqual([2, 1, 2, 0, 1]);
    expect(z.reduce((n, x) => n + x.minutes, 0)).toBe(6);
    expect(z[0]).toMatchObject({ low: null, high: 144 });
    expect(z[4]).toMatchObject({ low: 170, high: null, minutes: 1 });
    expect(zoneTimes([140, 144, 145, 153, 161], null)).toBeNull();
    expect(zoneTimes([140, null, null], 170)).toBeNull();
  });
  it('dækning tæller kun COROS-dage i perioden', () => {
    const s = (date: string, source = 'coros') => ({ date, source, metric_key: 'hrv_nat', deleted_at: null });
    const [c] = coverage([s('2026-12-22'), s('2026-12-20'), s('2026-12-21', 'manuel'), s('2026-12-01')], '2026-12-22', 3, ['hrv_nat']);
    expect(c).toMatchObject({ count: 2, latest: '2026-12-22' });
    expect(c.days.map((d) => d.has)).toEqual([true, false, true]);
  });
  it('urets tal til et løb: det koblede, ellers dagens ledige løb', () => {
    const a = (id: string, over: Partial<CorosActivity> = {}) => ({ id, sportType: 100, date: today, distanceM: 5254, durationSec: 1764, avgHr: 140, workoutUuid: null, ...over }) as CorosActivity;
    const run = (over = {}) => ({ uuid: 'u', date: today, distance_km: null, coros_activity_id: null, ...over });
    const ids = (r: ReturnType<typeof run>, others: ReturnType<typeof run>[], list: CorosActivity[]) => watchRunsFor(r, others, list).map((x) => x.id);
    expect(watchValues(a('1'))).toEqual({ distance_km: 5.25, duration_sec: 1764, avg_hr: 140 });
    expect(hasWatchValues({ distance_km: 5.25, duration_sec: 1764, avg_hr: 140 }, a('1'))).toBe(true);
    expect(hasWatchValues({ distance_km: 5.2, duration_sec: 1764, avg_hr: 140 }, a('1'))).toBe(false);
    // Kun dagens løb med distance og tid, som ikke er koblet til et andet.
    expect(ids(run(), [], [a('1'), a('2', { sportType: 400 }), a('3', { date: '2020-01-01' }), a('4', { workoutUuid: 'x' }), a('5', { distanceM: null })])).toEqual(['1']);
    expect(ids(run(), [], [a('1'), a('2')])).toEqual(['1', '2']);
    expect(ids(run(), [], [a('1'), a('2', { workoutUuid: 'u' })])).toEqual(['2']);
    // Et andet løb, der er logget, men ikke koblet endnu, optager det, der passer bedst.
    expect(ids(run(), [run({ uuid: 'v', distance_km: 5.2 })], [a('1'), a('2', { distanceM: 5000 })])).toEqual(['2']);
    expect(ids(run(), [run({ uuid: 'v', distance_km: 12 })], [a('1')])).toEqual(['1']);
    expect(ids(run({ distance_km: 5.2 }), [run({ distance_km: 5.2 })], [a('1')])).toEqual(['1']);
  });
  it('par af løb og aktiviteten til en træning', () => {
    expect(matchRuns([{ uuid: 'u', date: today, distance_km: 5 }], [{ id: '1', date: today, distanceM: 5400 }, { id: '2', date: today, distanceM: 9000 }])).toEqual([{ workoutUuid: 'u', activityId: '1' }]);
    const a = (id: string, sportType: number) => ({ id, sportType, date: today, workoutUuid: null }) as CorosActivity;
    const wo = { uuid: 'u', type: 'styrke' as const, date: today, coros_activity_id: null };
    expect(activityFor(wo, [a('1', 400), a('2', 100)])?.id).toBe('1');
    expect(activityFor(wo, [a('1', 400), a('2', 402)])).toBeNull();
  });
});
