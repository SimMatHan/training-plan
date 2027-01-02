// Adskillelse mellem atleter (fase 5). Skal være grønne før deploy.
import { beforeEach, describe, expect, it } from 'vitest';
import { getActivePlan } from '../worker/services/plan';
import { pushChanges } from '../worker/services/sync';
import { authorizeQuery, call, CLAUDE, createWorld, fetchWorker, mcpCall, oauthConnect, oauthRefresh, oauthRevoke, ORIGIN, registerClient, type Person, type World } from './world';

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const connect = async (who: Person, slug: string) => (await oauthConnect(w, who, slug)).access;
const mcp = (slug: string, token: string, method?: string, params?: unknown) => mcpCall(w, slug, token, method, params);

describe('appen (/api)', () => {
  it("Karos session kan hverken læse eller skrive Simons data (404)", async () => {
    for (const path of ['/plan/active', '/plan/versions', '/profile', '/sync/pull', '/history/exercises', '/proposals', '/trends/pain'])
      expect((await call(w, w.karo, `/api/a/simon${path}`)).status).toBe(404);
    const push = await call(w, w.karo, '/api/a/simon/sync/push', { method: 'POST', json: { changes: {} } });
    expect(push.status).toBe(404);
    expect((await call(w, w.karo, '/api/a/simon/plan/versions/1/activate', { method: 'POST' })).status).toBe(404);
    // Ukendt atlet ser ud som en atlet uden adgang.
    expect((await call(w, w.karo, '/api/a/findes-ikke/profile')).status).toBe(404);
    // Karos egne data er tilgængelige, og hun har ingen plan endnu.
    const own = await call(w, w.karo, '/api/a/karo/plan/active');
    expect(own.status).toBe(200);
    expect(await own.json()).toBeNull();
  });

  it('pull giver kun egne poster, og en post med fremmed uuid overskrives ikke', async () => {
    const workout = {
      uuid: '71000000-0000-4000-8000-000000000001',
      planned_session_id: null,
      plan_version: null,
      week_no: null,
      date: '2026-10-05',
      started_at: null,
      finished_at: null,
      type: 'cardio',
      rpe: null,
      note: 'Simons',
      source: 'app',
      external_id: null,
      distance_km: null,
      duration_sec: null,
      avg_hr: null,
      updated_at: '2026-10-05T10:00:00.000Z',
    };
    await pushChanges(w.db, w.simon.athleteId, { workouts: [workout] });
    // Karo prøver at overskrive Simons træning med en nyere version af samme uuid.
    const res = await call(w, w.karo, '/api/a/karo/sync/push', { method: 'POST', json: { changes: { workouts: [{ ...workout, note: 'Karos', updated_at: '2026-10-06T10:00:00.000Z' }] } } });
    expect(res.status).toBe(200);
    expect(await w.db.prepare('SELECT note, athlete_id FROM workouts WHERE uuid = ?').bind(workout.uuid).first()).toMatchObject({ note: 'Simons', athlete_id: w.simon.athleteId });
    const karoPull = (await (await call(w, w.karo, '/api/a/karo/sync/pull')).json()) as { changes: Record<string, unknown[]> };
    expect(karoPull.changes).toEqual({});
    const simonPull = (await (await call(w, w.simon, '/api/a/simon/sync/pull')).json()) as { changes: { workouts: { note: string }[] } };
    expect(simonPull.changes.workouts.map((x) => x.note)).toEqual(['Simons']);
  });

  it('en træner kan læse, men ikke godkende forslag, logge eller skifte plan', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    expect((await call(w, w.simon, '/api/a/karo/profile')).status).toBe(200);
    expect((await call(w, w.simon, '/api/a/karo/sync/push', { method: 'POST', json: { changes: {} } })).status).toBe(403);
    const id = '72000000-0000-4000-8000-000000000001';
    await w.db
      .prepare("INSERT INTO plan_proposals (uuid, athlete_id, kind, created_at, base_version, summary, rationale, patch_json, payload_json) VALUES (?, ?, 'overvaagning', ?, 0, 'Knæ', 'x', '[]', ?)")
      .bind(id, w.karo.athleteId, '2026-10-07T10:00:00.000Z', JSON.stringify({ changes: [{ handling: 'tilfoej_monitor', label: 'Højre knæ' }], diff: [] }))
      .run();
    expect((await call(w, w.simon, `/api/a/karo/proposals/${id}`)).status).toBe(200);
    expect((await call(w, w.simon, `/api/a/karo/proposals/${id}/approve`, { method: 'POST' })).status).toBe(403);
    expect((await call(w, w.karo, `/api/a/karo/proposals/${id}/approve`, { method: 'POST' })).status).toBe(200);
  });

  it('kun atleten vælger, hvilke øvelser der følges', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    const patch = (who: Person, followedExercises: unknown) => call(w, who, '/api/a/karo/profile', { method: 'PATCH', json: { followedExercises } });
    const followed = async (who: Person) => ((await (await call(w, who, '/api/a/karo/profile')).json()) as { followedExercises: string[] }).followedExercises;
    expect(await followed(w.karo)).toEqual([]);
    expect((await patch(w.karo, ['hip-thrust', 'row', 'hip-thrust'])).status).toBe(200);
    expect(await followed(w.karo)).toEqual(['hip-thrust', 'row']);
    // Træneren ser valget, men kan ikke ændre det.
    expect((await patch(w.simon, ['row'])).status).toBe(403);
    expect(await followed(w.simon)).toEqual(['hip-thrust', 'row']);
    for (const bad of [["x'; DROP TABLE athletes"], Array.from({ length: 9 }, (_, i) => `ex-${i}`), 'row', [1]]) expect((await patch(w.karo, bad)).status).toBe(400);
    expect((await call(w, w.karo, '/api/a/simon/profile', { method: 'PATCH', json: { followedExercises: ['row'] } })).status).toBe(404);
    expect((await patch(w.karo, [])).status).toBe(200);
    expect(await followed(w.karo)).toEqual([]);
  });

  it('afviser mutationer fra et andet domæne og kald uden session', async () => {
    expect((await call(w, w.simon, '/api/a/simon/sync/push', { method: 'POST', json: { changes: {} }, origin: 'https://evil.example' })).status).toBe(403);
    expect((await call(w, w.simon, '/api/a/simon/sync/push', { method: 'POST', json: { changes: {} }, origin: null })).status).toBe(403);
    expect((await call(w, null, '/api/a/simon/plan/active')).status).toBe(401);
    expect((await call(w, null, '/api/me')).status).toBe(401);
  });
});

describe('MCP: én forbindelse pr. atlet', () => {
  it('et token til /mcp/karo afvises på /mcp/simon', async () => {
    const token = await connect(w.karo, 'karo');
    const own = await mcp('karo', token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(own.status).toBe(200);
    expect(own.json?.result?.serverInfo?.name).toBe('Træningsnav – Karo');
    expect((await mcp('simon', token)).status).toBe(401);
  });

  it('hvert svar starter med atleten, og Karos forbindelse ser kun Karos data', async () => {
    const token = await connect(w.karo, 'karo');
    const r = await mcp('karo', token, 'tools/call', { name: 'hent_status', arguments: {} });
    expect(r.status).toBe(200);
    const text = r.json!.result!.content![0].text;
    expect(text.startsWith('{"atlet":{"slug":"karo","navn":"Karo"}')).toBe(true);
    expect(text).toContain('Ingen aktiv plan');
    expect((await getActivePlan(w.db, w.simon.athleteId)).meta.version).toBe(1);
  });

  it('fjernes trænerrollen, fejler næste MCP-kald', async () => {
    await call(w, w.karo, '/api/a/karo/sharing', { method: 'GET' });
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    const token = await connect(w.simon, 'karo');
    expect((await mcp('karo', token)).status).toBe(200);
    expect((await call(w, w.karo, `/api/a/karo/sharing/${w.simon.userId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await mcp('karo', token)).status).toBe(404);
  });

  it('en træner kan ikke logge løb via MCP', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    const token = await connect(w.karo, 'simon');
    const r = await mcp('simon', token, 'tools/call', { name: 'log_lob', arguments: { dato: '2026-10-07', distanceKm: 5, tid: '30:00' } });
    expect(r.json?.result?.isError).toBe(true);
    expect(r.json?.result?.content?.[0].text).toContain('ikke som træner');
    expect(await w.db.prepare('SELECT COUNT(*) AS n FROM workouts').first('n')).toBe(0);
  });

  it('samtykke kræver adgang og login; det gamle /mcp er væk', async () => {
    const q = new URLSearchParams({ response_type: 'code', client_id: 'x', redirect_uri: CLAUDE, state: 's', code_challenge: 'x'.repeat(43), code_challenge_method: 'S256', resource: `${ORIGIN}/mcp/simon` });
    const reg = await fetchWorker(w, '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: [CLAUDE], token_endpoint_auth_method: 'none' }) });
    q.set('client_id', ((await reg.json()) as { client_id: string }).client_id);
    const anon = await fetchWorker(w, `/authorize?${q}`);
    expect(anon.status).toBe(302);
    expect(anon.headers.get('Location')).toMatch(/^\/login\?next=%2Fauthorize/);
    const karo = await fetchWorker(w, `/authorize?${q}`, { headers: { Cookie: w.karo.cookie } });
    expect(karo.status).toBe(404);
    expect(await karo.text()).toContain('Skift bruger');
    const simon = await fetchWorker(w, `/authorize?${q}`, { headers: { Cookie: w.simon.cookie } });
    expect(await simon.text()).toContain('Simons</strong> træningsdata');
    expect((await fetchWorker(w, '/mcp', { method: 'POST' })).status).toBe(410);
  });
});

describe('to forbindelser på samme Claude-konto', () => {
  it('virker samtidig, og fornyelse, ny godkendelse eller fjernelse af den ene rører ikke den anden', async () => {
    // Samme Claude-konto = samme klient-id i værste fald.
    const client = await registerClient(w);
    const simon = await oauthConnect(w, w.simon, 'simon', client);
    const karo = await oauthConnect(w, w.karo, 'karo', client);
    const ok = async (slug: string, token: string) => (await mcp(slug, token)).status;
    expect([await ok('simon', simon.access), await ok('karo', karo.access)]).toEqual([200, 200]);
    expect([await ok('karo', simon.access), await ok('simon', karo.access)]).toEqual([401, 401]);

    // Fornyet token gælder stadig kun sin egen atlet.
    const renewed = await oauthRefresh(w, karo, 'karo');
    expect(await ok('karo', renewed.access)).toBe(200);
    expect(await ok('simon', renewed.access)).toBe(401);
    expect(await ok('simon', simon.access)).toBe(200);
    // Og et refresh-token kan ikke veksles til den andens adresse.
    await expect(oauthRefresh(w, renewed, 'simon')).rejects.toThrow();

    // Forbind Simon igen (fx efter fjern og tilføj i claude.ai): Karos forbindelse fortsætter.
    const again = await oauthConnect(w, w.simon, 'simon', client);
    expect(await ok('simon', again.access)).toBe(200);
    expect(await ok('karo', renewed.access)).toBe(200);

    // Fjern Karos: Simons fortsætter, og begge dens tokens er døde.
    await oauthRevoke(w, renewed);
    expect(await ok('karo', renewed.access)).toBe(401);
    expect(await ok('simon', again.access)).toBe(200);
    expect(await ok('simon', (await oauthRefresh(w, again, 'simon')).access)).toBe(200);
  });

  it('samme bruger med begge atleter (Simon som træner) holder også forbindelserne adskilt', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    const client = await registerClient(w);
    const own = await oauthConnect(w, w.simon, 'simon', client);
    const coach = await oauthConnect(w, w.simon, 'karo', client);
    expect((await mcp('simon', own.access)).status).toBe(200);
    expect((await mcp('karo', coach.access)).status).toBe(200);
    expect((await mcp('karo', own.access)).status).toBe(401);
    await oauthRevoke(w, coach);
    expect((await mcp('simon', own.access)).status).toBe(200);
  });
});

describe('samtykke og "Skift bruger"', () => {
  const asForm = (cookie: string, origin: string | null, body: Record<string, string>): RequestInit => ({
    method: 'POST',
    headers: { Cookie: cookie, ...(origin && { Origin: origin }), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });

  it('viser hvis data, hvem der er logget ind, og rollen', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    const q = (await authorizeQuery(w, 'karo')).query;
    const html = async (p: Person) => (await fetchWorker(w, `/authorize?${q}`, { headers: { Cookie: p.cookie } })).text();
    const owner = await html(w.karo);
    for (const t of ['<strong>Karos</strong> træningsdata', 'logget ind som <strong>Karo</strong>', 'Din rolle: <strong>ejer', 'Skift bruger']) expect(owner).toContain(t);
    const coach = await html(w.simon);
    for (const t of ['<strong>Karos</strong> træningsdata', 'logget ind som <strong>Simon</strong>', 'Din rolle: <strong>træner']) expect(coach).toContain(t);
  });

  it('logger kun denne browser ud og kommer tilbage til samme samtykke', async () => {
    const q = (await authorizeQuery(w, 'karo')).query;
    const path = `/authorize?${q}`;
    expect((await fetchWorker(w, path, { headers: { Cookie: w.simon.cookie } })).status).toBe(404);
    // Et andet domæne kan ikke logge nogen ud.
    for (const origin of ['https://evil.example', 'null', null]) expect((await fetchWorker(w, path, asForm(w.simon.cookie, origin, { decision: 'switch' }))).status).toBe(403);
    expect((await call(w, w.simon, '/api/me')).status).toBe(200);

    const res = await fetchWorker(w, path, asForm(w.simon.cookie, ORIGIN, { decision: 'switch' }));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`/login?next=${encodeURIComponent(path)}`);
    expect(res.headers.get('Set-Cookie')).toMatch(/__Host-tn_session=;.*Max-Age=0/);
    expect((await call(w, w.simon, '/api/me')).status).toBe(401);
    expect((await call(w, w.karo, '/api/me')).status).toBe(200);
    expect((await fetchWorker(w, path, { headers: { Cookie: w.karo.cookie } })).status).toBe(200);
  });
});

describe('COROS på en delt Claude-konto', () => {
  const tools = async (slug: string, token: string) =>
    ((await mcp(slug, token, 'tools/list', {})).json as unknown as { result: { tools: { name: string; description: string; inputSchema: { properties: object } }[] } }).result.tools;
  const textOf = (r: Awaited<ReturnType<typeof mcp>>) => r.json!.result!.content![0].text;
  const maaling = { maalinger: [{ date: '2026-10-05', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' }] };

  it('Karos forbindelse viser og gemmer intet fra COROS, før hun selv slår det til', async () => {
    const token = await connect(w.karo, 'karo');
    const list = await tools('karo', token);
    expect(list.map((t) => t.name)).not.toContain('gem_coros_data');
    expect(list.map((t) => t.name)).not.toContain('hent_lysketrend');
    expect(list.find((t) => t.name === 'log_lob')!.inputSchema.properties).not.toHaveProperty('corosActivityId');
    // Intet om Simon, hans smerte eller hans mål i navne, beskrivelser eller skemaer ("lyske" findes som område i yoga).
    expect(JSON.stringify(list)).not.toMatch(/simon|venstre lyske|lysken|lysketrend|prag|corosActivityId|gem_coros_data/i);
    const init = await mcp('karo', token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(JSON.stringify(init.json)).not.toMatch(/simon|lysk|gem_coros_data|corosActivityId/i);

    expect((await mcp('karo', token, 'tools/call', { name: 'gem_coros_data', arguments: maaling })).json).not.toHaveProperty('result.content.0.text', expect.stringContaining('"nye"'));
    expect(await w.db.prepare('SELECT COUNT(*) AS n FROM metric_snapshots').first('n')).toBe(0);

    expect((await call(w, w.karo, '/api/a/karo/profile', { method: 'PATCH', json: { claudeCoros: true } })).status).toBe(200);
    expect((await tools('karo', token)).map((t) => t.name)).toContain('gem_coros_data');
    expect(textOf(await mcp('karo', token, 'tools/call', { name: 'gem_coros_data', arguments: maaling }))).toContain('"nye":1');
  });

  it('en træner kan ikke slå COROS til for atleten', async () => {
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.simon.userId, w.karo.athleteId).run();
    expect((await call(w, w.simon, '/api/a/karo/profile', { method: 'PATCH', json: { claudeCoros: true } })).status).toBe(403);
  });
});

describe('mål og målinger via MCP over HTTP (fase 6, som MCP Inspector)', () => {
  const coros = { maalinger: [{ date: '2026-10-05', metricKey: 'vo2max', value: 52, unit: 'ml/kg/min' }] };
  const text = (r: Awaited<ReturnType<typeof mcp>>) => JSON.parse(r.json!.result!.content![0].text);

  it('tools/list viser værktøjerne med skemaer, og gem_coros_data er idempotent', async () => {
    const token = await connect(w.simon, 'simon');
    const list = (await mcp('simon', token, 'tools/list', {})).json as { result: { tools: { name: string; inputSchema: { properties?: object }; annotations: { readOnlyHint: boolean } }[] } };
    const tools = new Map(list.result.tools.map((t) => [t.name, t]));
    for (const name of ['hent_maal', 'hent_maalfremdrift', 'hent_metrik', 'list_metrikker', 'foreslaa_maal', 'gem_coros_data']) expect(tools.has(name), name).toBe(true);
    expect(Object.keys(tools.get('foreslaa_maal')!.inputSchema.properties!)).toEqual(['summary', 'rationale', 'ops']);
    expect(tools.get('gem_coros_data')!.annotations.readOnlyHint).toBe(false);
    const first = await mcp('simon', token, 'tools/call', { name: 'gem_coros_data', arguments: coros });
    expect(text(first)).toMatchObject({ atlet: { slug: 'simon' }, nye: 1 });
    const second = await mcp('simon', token, 'tools/call', { name: 'gem_coros_data', arguments: coros });
    expect(text(second)).toMatchObject({ nye: 0, uaendrede: 1 });
  });

  it("Karos forbindelse ser ingen af Simons målinger, og en træner kan ikke gemme målinger", async () => {
    const simon = await connect(w.simon, 'simon');
    await mcp('simon', simon, 'tools/call', { name: 'gem_coros_data', arguments: coros });
    const karo = await connect(w.karo, 'karo');
    const metric = text(await mcp('karo', karo, 'tools/call', { name: 'hent_metrik', arguments: { metricKey: 'vo2max', fra: '2026-01-01' } }));
    expect(metric.atlet.slug).toBe('karo');
    expect(metric.punkter).toBeUndefined();
    // Karo som træner for Simon: kan læse målene, men ikke skrive målinger.
    await w.db.prepare("INSERT INTO athlete_access (user_id, athlete_id, role, granted_at) VALUES (?, ?, 'traener', '2026-10-01T00:00:00.000Z')").bind(w.karo.userId, w.simon.athleteId).run();
    const coach = await connect(w.karo, 'simon');
    expect((await mcp('simon', coach, 'tools/call', { name: 'hent_maal', arguments: {} })).json!.result!.isError).toBeUndefined();
    const denied = await mcp('simon', coach, 'tools/call', { name: 'gem_coros_data', arguments: coros });
    expect(denied.json!.result!.isError).toBe(true);
    expect(text(denied).fejl).toMatch(/egen forbindelse/);
  });
});
