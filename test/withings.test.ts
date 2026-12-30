// Direkte forbindelse til Withings mod en falsk server med samme svarformat ({ status, body }) og roterende tokens.
// Alle tal er opdigtede.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chartsData } from '../shared/charts';
import type { MetricSnapshot } from '../shared/goals';
import { metricSeries, progressSeries, type ProgressData } from '../shared/progress';
import worker from '../worker/index';
import { addDays, todayInCopenhagen } from '../worker/services/clock';
import { sendDueReminders } from '../worker/services/push';
import { dailyValues, type MeasureGroup } from '../worker/services/withings/client';
import { syncAllWithings, syncWithings, withingsEnv } from '../worker/services/withings/sync';
import { call, createWorld, fetchWorker, type World } from './world';

const unix = (iso: string) => Date.parse(iso) / 1000;
/** En vejning som Withings sender den: værdi × 10^enhed. */
const weighIn = (at: string, kg: number, fat?: number, muscle?: number, attrib = 0): MeasureGroup => ({
  attrib,
  date: unix(at),
  measures: [
    { type: 1, value: Math.round(kg * 1000), unit: -3 },
    ...(fat != null ? [{ type: 6, value: Math.round(fat * 1000), unit: -3 }] : []),
    ...(muscle != null ? [{ type: 76, value: Math.round(muscle * 100), unit: -2 }] : []),
  ],
});

function fakeWithings() {
  const f = {
    tokens: { access: 'a0', refresh: 'r0' },
    refreshes: 0,
    calls: [] as URLSearchParams[],
    groups: [] as MeasureGroup[],
    pageSize: 100,
    /** Status, som næste måle-kald svarer med. */
    status: 0,
    fetch: null as unknown as typeof fetch,
  };
  const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify({ status, body }), { headers: { 'Content-Type': 'application/json' } });
  f.fetch = vi.fn(async (input: unknown, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://wbsapi.withings.net') throw new Error(`uventet kald til ${url.hostname}`);
    const p = new URLSearchParams(init.body as string);
    if (url.pathname === '/v2/oauth2') {
      if (p.get('client_id') !== 'klient' || p.get('client_secret') !== 'hemmelig') return reply(503);
      if (p.get('grant_type') === 'refresh_token') {
        if (p.get('refresh_token') !== f.tokens.refresh) return reply(503);
        f.refreshes++;
        f.tokens = { access: `a${f.refreshes}`, refresh: `r${f.refreshes}` };
      } else if (p.get('code') !== 'god-kode' || p.get('redirect_uri') !== 'https://traeningsnav.test/api/withings/callback') return reply(503);
      return reply(0, { userid: 12345, access_token: f.tokens.access, refresh_token: f.tokens.refresh, scope: 'user.metrics', expires_in: 10_800, token_type: 'Bearer' });
    }
    if (url.pathname !== '/measure') return new Response('', { status: 404 });
    f.calls.push(p);
    if (new Headers(init.headers).get('Authorization') !== `Bearer ${f.tokens.access}`) return reply(401);
    if (f.status) return reply(f.status);
    const hits = f.groups.filter((g) => g.date >= Number(p.get('startdate')) && g.date <= Number(p.get('enddate')));
    const offset = Number(p.get('offset') ?? 0);
    const more = hits.length > offset + f.pageSize;
    return reply(0, { updatetime: 1, timezone: 'Europe/Copenhagen', measuregrps: hits.slice(offset, offset + f.pageSize), ...(more && { more: 1, offset: offset + f.pageSize }) });
  }) as never;
  return f;
}

let w: World;
let withings: ReturnType<typeof fakeWithings>;
const NOW = new Date('2026-12-28T10:00:00.000Z');
beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  w = await createWorld();
  Object.assign(w.env, { WITHINGS_CLIENT_ID: 'klient', WITHINGS_CLIENT_SECRET: 'hemmelig\n' });
  withings = fakeWithings();
  vi.stubGlobal('fetch', withings.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  };
});

const env = () => withingsEnv(w.env as never)!;
const simon = () => ({ id: w.simon.athleteId, slug: 'simon' });
const state = async (who = w.simon) => (await (await call(w, who, '/api/a/simon/withings')).json()) as Record<string, unknown>;
const saved = async (key = 'kropsvaegt_kg') =>
  (await w.db.prepare("SELECT date, value FROM metric_snapshots WHERE source = 'withings' AND metric_key = ? AND deleted_at IS NULL ORDER BY date").bind(key).all<{ date: string; value: number }>()).results.map((r) => [r.date, r.value]);
async function beginLogin() {
  const res = await call(w, w.simon, '/api/a/simon/withings/connect', { method: 'POST' });
  expect(res.status).toBe(200);
  return new URL(((await res.json()) as { url: string }).url);
}
const callback = async (query: string, cookie: string | null = w.simon.cookie) => (await fetchWorker(w, `/api/withings/callback${query}`, { redirect: 'manual', ...(cookie && { headers: { Cookie: cookie } }) })).headers.get('Location');
const connect = async () => expect(await callback(`?code=god-kode&state=${(await beginLogin()).searchParams.get('state')}`)).toBe('/datakilder?withings=ok');

describe('login', () => {
  it('sender til Withings og beder kun om målinger', async () => {
    const url = await beginLogin();
    expect(url.origin + url.pathname).toBe('https://account.withings.com/oauth2_user/authorize2');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'code', client_id: 'klient', scope: 'user.metrics', redirect_uri: 'https://traeningsnav.test/api/withings/callback' });
    await connect();
    expect(await state()).toMatchObject({ status: 'aktiv', ready: true, callbackUrl: null, lastSuccess: null });
  });

  it('gemmer aldrig tokens læsbart, og svaret røber hverken dem eller secreten', async () => {
    await connect();
    const dump = JSON.stringify([(await w.db.prepare('SELECT * FROM withings_connections').all()).results, await state()]);
    for (const secret of ['"a0"', '"r0"', 'hemmelig']) expect(dump).not.toContain(secret);
  });

  it('afviser en anden bruger, manglende session, genbrug, forkert kode og afbrudt login', async () => {
    const q = `?code=god-kode&state=${(await beginLogin()).searchParams.get('state')}`;
    expect(await callback(q, w.karo.cookie)).toBe('/datakilder?withings=fejl');
    expect(await callback(q, null)).toBe('/datakilder?withings=login');
    expect(await callback(q)).toBe('/datakilder?withings=ok');
    expect(await callback(q)).toBe('/datakilder?withings=fejl');
    expect(await callback(`?code=forkert&state=${(await beginLogin()).searchParams.get('state')}`)).toBe('/datakilder?withings=fejl');
    expect(await callback('?error=access_denied')).toBe('/datakilder?withings=afbrudt');
  });

  it('svarer 200 på adressen uden parametre, så Withings kan tjekke den', async () => {
    for (const method of ['GET', 'HEAD']) expect((await fetchWorker(w, '/api/withings/callback', { method })).status).toBe(200);
  });

  it('uden secrets viser appen callback-adressen, og intet kan forbindes', async () => {
    delete w.env.WITHINGS_CLIENT_SECRET;
    expect(await state()).toMatchObject({ status: 'ingen', ready: false, callbackUrl: 'https://traeningsnav.test/api/withings/callback' });
    expect((await call(w, w.simon, '/api/a/simon/withings/connect', { method: 'POST' })).status).toBe(400);
  });

  it('Karo får 404, og en træner kan se, men ikke forbinde, hente eller afbryde', async () => {
    const writes = [['POST', '/connect'], ['POST', '/sync'], ['DELETE', '/connection']] as const;
    for (const [method, path] of [['GET', ''], ...writes]) expect((await call(w, w.karo, `/api/a/simon/withings${path}`, { method })).status, path).toBe(404);
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-12-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    expect((await call(w, w.karo, '/api/a/simon/withings')).status).toBe(200);
    for (const [method, path] of writes) expect((await call(w, w.karo, `/api/a/simon/withings${path}`, { method })).status, path).toBe(403);
  });
});

describe('dagens værdi', () => {
  it('bruger dagens første vejning i dansk tid, og springer usikre og umulige over', () => {
    const rows = dailyValues([
      weighIn('2026-12-20T18:00:00Z', 95.1, 24, 68),
      weighIn('2026-12-20T06:00:00Z', 93.82, 22.4, 67.5),
      weighIn('2026-12-20T05:30:00Z', 14), // et barn
      weighIn('2026-12-20T05:00:00Z', 71, undefined, undefined, 1), // vægten er i tvivl om hvem
      weighIn('2026-12-20T23:30:00Z', 94), // 0.30 dagen efter i Danmark
    ]);
    expect(rows).toEqual([
      { date: '2026-12-20', metricKey: 'kropsvaegt_kg', value: 93.82, unit: 'kg' },
      { date: '2026-12-20', metricKey: 'fedtprocent_pct', value: 22.4, unit: '%' },
      { date: '2026-12-20', metricKey: 'muskelmasse_kg', value: 67.5, unit: 'kg' },
      { date: '2026-12-21', metricKey: 'kropsvaegt_kg', value: 94, unit: 'kg' },
    ]);
  });
});

describe('hentning', () => {
  it('henter et år første gang, side for side, og derefter kun den seneste måned', async () => {
    await connect();
    withings.pageSize = 2;
    withings.groups = [weighIn('2025-11-01T06:00:00Z', 99), weighIn('2026-01-10T06:00:00Z', 97, 25, 66), weighIn('2026-12-21T06:00:00Z', 94), weighIn('2026-12-28T06:00:00Z', 93.4, 22, 67)];
    const res = await call(w, w.simon, '/api/a/simon/withings/sync', { method: 'POST' });
    expect(await res.json()).toMatchObject({ status: 'aktiv', lastError: null, lastSuccess: NOW.toISOString() });
    expect(await saved()).toEqual([['2026-01-10', 97], ['2026-12-21', 94], ['2026-12-28', 93.4]]);
    expect(await saved('fedtprocent_pct')).toEqual([['2026-01-10', 25], ['2026-12-28', 22]]);
    expect(await saved('muskelmasse_kg')).toEqual([['2026-01-10', 66], ['2026-12-28', 67]]);
    expect(withings.calls).toHaveLength(2);
    expect(Object.fromEntries(withings.calls[0])).toMatchObject({ action: 'getmeas', meastypes: '1,6,76', category: '1' });
    await syncWithings(env(), simon());
    expect(Number(withings.calls.at(-1)!.get('startdate'))).toBe(unix('2026-11-27T22:00:00Z'));
  });

  it('følger rettelser: en slettet vejning forsvinder, og ældre end en måned røres ikke', async () => {
    await connect();
    const old = weighIn('2026-01-10T06:00:00Z', 97);
    withings.groups = [old, weighIn('2026-12-27T06:00:00Z', 80), weighIn('2026-12-28T06:00:00Z', 93.4)];
    await syncWithings(env(), simon());
    withings.groups = [weighIn('2026-12-28T06:00:00Z', 93.6)];
    await syncWithings(env(), simon());
    expect(await saved()).toEqual([['2026-01-10', 97], ['2026-12-28', 93.6]]);
    // Kommer den igen, genopstår den som samme række.
    withings.groups.push(weighIn('2026-12-27T06:00:00Z', 93.9));
    await syncWithings(env(), simon());
    expect(await saved()).toHaveLength(3);
  });

  it('fornyer tokenet, før det udløber, og når det er trukket tilbage, og gemmer altid det nye', async () => {
    await connect();
    await syncWithings(env(), simon());
    expect(withings.refreshes).toBe(0);
    await syncWithings(env(), simon(), { now: new Date(NOW.getTime() + 3 * 3_600_000) });
    expect(withings.refreshes).toBe(1);
    withings.tokens = { ...withings.tokens, access: 'udskiftet' };
    expect(await syncWithings(env(), simon(), { now: new Date(NOW.getTime() + 4 * 3_600_000) })).toMatchObject({ status: 'aktiv', lastError: null });
    expect(withings.refreshes).toBe(2);
  });

  it('beder om nyt login, når refresh-tokenet er afvist, og prøver igen senere ved andre fejl', async () => {
    await connect();
    withings.groups = [weighIn('2026-12-28T06:00:00Z', 93.4)];
    await syncWithings(env(), simon());
    for (const status of [601, 522, 2556]) {
      withings.status = status;
      expect(await syncWithings(env(), simon())).toMatchObject({ status: 'aktiv', lastError: 'Withings svarede ikke. Appen prøver igen senere.' });
    }
    expect(await saved()).toHaveLength(1);
    withings.status = 0;
    withings.tokens = { access: 'x', refresh: 'x' };
    expect(await syncWithings(env(), simon())).toMatchObject({ status: 'udløbet', lastError: 'Log ind på Withings igen.' });
    withings.calls.length = 0;
    await syncWithings(env(), simon());
    expect(withings.calls).toHaveLength(0);
    withings.tokens = { access: 'a9', refresh: 'r9' };
    await connect();
    expect(await syncWithings(env(), simon())).toMatchObject({ status: 'aktiv', lastError: null });
  });

  it('afbryder: tokens slettes, og målingerne bliver', async () => {
    await connect();
    withings.groups = [weighIn('2026-12-28T06:00:00Z', 93.4)];
    await syncWithings(env(), simon());
    expect(await (await call(w, w.simon, '/api/a/simon/withings/connection', { method: 'DELETE' })).json()).toMatchObject({ status: 'ingen', ready: true });
    expect((await (w.env.OAUTH_KV as KVNamespace).list({ prefix: 'withings-noegle:' })).keys).toEqual([]);
    expect(await saved()).toHaveLength(1);
  });

  it('cron henter hver time om dagen, men ikke om natten', async () => {
    await connect();
    withings.groups = [weighIn('2026-12-28T06:00:00Z', 93.4)];
    expect(await syncAllWithings(env(), { now: new Date('2026-12-28T02:20:00Z') })).toEqual({ hentet: 0 });
    const jobs: Promise<unknown>[] = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await worker.scheduled({ cron: '20 * * * *' } as never, w.env as never, { waitUntil: (p: Promise<unknown>) => jobs.push(p) } as never);
    await Promise.all(jobs);
    expect(await saved()).toEqual([['2026-12-28', 93.4]]);
  });
});

describe('påmindelsen om vejning', () => {
  it('sendes ikke, når vægten allerede har målt i dag', async () => {
    await connect();
    const sent = vi.fn(async () => new Response(null, { status: 201 }));
    await w.db.prepare("INSERT INTO push_subscriptions (endpoint, user_id, athlete_id, created_at, kinds) VALUES ('https://web.push.apple.com/y', ?, ?, '2026-12-01T00:00:00.000Z', '[\"vejning\"]')").bind(w.simon.userId, w.simon.athleteId).run();
    const refresh = (now: Date) => async () => void (await syncWithings(env(), simon(), { now }));
    const at = new Date('2026-12-28T06:00:00Z'); // mandag kl. 7
    withings.groups = [weighIn('2026-12-28T05:50:00Z', 93.4)];
    expect(await sendDueReminders(w.db, undefined, at, sent as never, refresh(at))).toEqual({ sendt: 0 });
    expect(sent).not.toHaveBeenCalled();
    const next = new Date('2026-12-30T06:00:00Z'); // onsdag: ingen vejning endnu, og Withings svarer ikke
    expect(await sendDueReminders(w.db, undefined, next, sent as never, async () => { throw new Error('nede'); })).toEqual({ sendt: 1 });
  });
});

describe('i graferne', () => {
  const snap = (date: string, metric_key: string, value: number, source: MetricSnapshot['source']): MetricSnapshot => ({ uuid: `${date}${metric_key}${source}`, date, metric_key, value, unit: 'kg', source, meta_json: null, created_at: '', updated_at: '', deleted_at: null });
  const today = todayInCopenhagen(NOW);
  const data = (snapshots: MetricSnapshot[]) =>
    ({ today, plan: null, goals: [], milestones: [], snapshots, workouts: [], sets: [], notes: [], painScores: [], monitors: [], mobilityTests: [], measurements: [], overrides: [], followedExercises: [] }) as unknown as ProgressData;

  it('manuel vinder over Withings, som vinder over COROS, uanset rækkefølgen', () => {
    const all = [snap(today, 'kropsvaegt_kg', 94.2, 'coros'), snap(today, 'kropsvaegt_kg', 93.5, 'withings')];
    for (const list of [all, [...all].reverse()]) expect(progressSeries(data(list), 'kropsvaegt_kg')[0].value).toBe(93.5);
    expect(metricSeries(data(all), 'kropsvaegt_kg').conflicts[0].text).toBe('94,2 kg (COROS) og 93,5 kg (Withings). Den fra Withings bruges i beregningen');
    expect(progressSeries(data([...all, snap(today, 'kropsvaegt_kg', 93, 'manuel')]), 'kropsvaegt_kg')[0].value).toBe(93);
    // Samme vejning med flere decimaler er ikke uenighed.
    expect(metricSeries(data([snap(today, 'kropsvaegt_kg', 93.8, 'coros'), snap(today, 'kropsvaegt_kg', 93.82, 'withings')]), 'kropsvaegt_kg').conflicts).toEqual([]);
  });

  it('viser fedtprocent og muskelmasse med ændringen over fire uger', () => {
    const c = chartsData(
      data([
        snap(addDays(today, -30), 'fedtprocent_pct', 24, 'withings'),
        snap(addDays(today, -2), 'fedtprocent_pct', 22.8, 'withings'),
        snap(today, 'fedtprocent_pct', 22.2, 'withings'),
        snap(today, 'muskelmasse_kg', 67.4, 'withings'),
      ]),
      null,
    );
    expect(c.weight.body.map((s) => [s.key, s.points.length])).toEqual([['fedtprocent_pct', 3], ['muskelmasse_kg', 1]]);
    expect(c.progression.weight.body).toEqual([
      { key: 'fedtprocent_pct', value: 22.5, change: -1.5 },
      { key: 'muskelmasse_kg', value: 67.4, change: null },
    ]);
  });
});
