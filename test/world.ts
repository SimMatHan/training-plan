// Testverden til fase 5: atleten simon (fra migration og seed) og atleten karo, hver med en
// bruger og en session, plus HTTP-hjælpere der kalder Worker'en som appen gør.
import worker, { app } from '../worker/index';
import { createAthleteForUser } from '../worker/services/athletes';
import { createSession } from '../worker/services/users';
import { createSeededD1 } from './d1';

export const ORIGIN = 'https://traeningsnav.test';

export interface Person {
  userId: number;
  athleteId: number;
  slug: string;
  cookie: string;
}

export interface World {
  db: D1Database;
  simon: Person;
  karo: Person;
  env: Record<string, unknown>;
}

/** Et minimalt KV-namespace i hukommelsen (OAuth-tokens i testene). */
export function memoryKv(): KVNamespace {
  const store = new Map<string, { value: string; expires?: number; metadata?: unknown }>();
  const live = (k: string) => {
    const e = store.get(k);
    if (e?.expires && e.expires < Date.now() / 1000) store.delete(k);
    return store.get(k);
  };
  return {
    async get(key: string, type?: unknown) {
      const e = live(key);
      if (!e) return null;
      const t = typeof type === 'string' ? type : (type as { type?: string } | undefined)?.type;
      return t === 'json' ? JSON.parse(e.value) : e.value;
    },
    async getWithMetadata(key: string, type?: unknown) {
      const e = live(key);
      const t = typeof type === 'string' ? type : (type as { type?: string } | undefined)?.type;
      return { value: e ? (t === 'json' ? JSON.parse(e.value) : e.value) : null, metadata: e?.metadata ?? null };
    },
    async put(key: string, value: string, opts?: { expiration?: number; expirationTtl?: number; metadata?: unknown }) {
      const expires = opts?.expiration ?? (opts?.expirationTtl ? Date.now() / 1000 + opts.expirationTtl : undefined);
      store.set(key, { value: typeof value === 'string' ? value : JSON.stringify(value), expires, metadata: opts?.metadata });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list(opts?: { prefix?: string; limit?: number; cursor?: string }) {
      const keys = [...store.keys()].filter((k) => live(k) && k.startsWith(opts?.prefix ?? '')).sort();
      return { keys: keys.map((name) => ({ name, metadata: store.get(name)?.metadata })), list_complete: true, cacheStatus: null };
    },
  } as unknown as KVNamespace;
}

export async function createWorld(opts: { cleanup?: boolean } = {}): Promise<World> {
  const db = await createSeededD1(opts);
  const simonUser = await db.prepare("SELECT id FROM users WHERE name = 'Simon'").first<number>('id');
  const simonAthlete = await db.prepare("SELECT id FROM athletes WHERE slug = 'simon'").first<number>('id');
  const karoUser = (await db.prepare("INSERT INTO users (name, is_admin, created_at, onboarded_at) VALUES ('Karo', 0, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')").run())
    .meta.last_row_id;
  const karoAthlete = await createAthleteForUser(db, karoUser, 'Karo');
  const cookie = async (userId: number) => `__Host-tn_session=${await createSession(db, userId, 'test')}`;
  return {
    db,
    simon: { userId: simonUser!, athleteId: simonAthlete!, slug: 'simon', cookie: await cookie(simonUser!) },
    karo: { userId: karoUser, athleteId: karoAthlete.id, slug: karoAthlete.slug, cookie: await cookie(karoUser) },
    env: { DB: db, ASSETS: { fetch: async () => new Response('app') }, OAUTH_KV: memoryKv() },
  };
}

/** Kalder /api som appen: session-cookie og Origin = appens domæne. */
export async function call(w: World, who: Person | null, path: string, init: { method?: string; json?: unknown; origin?: string | null } = {}) {
  const headers: Record<string, string> = {};
  if (who) headers.Cookie = who.cookie;
  if (init.origin !== null) headers.Origin = init.origin ?? ORIGIN;
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  return app.request(
    `${ORIGIN}${path}`,
    { method: init.method ?? 'GET', headers, ...(init.json !== undefined && { body: JSON.stringify(init.json) }) },
    w.env,
  );
}

/** Kalder hele Worker'en (fx /mcp, /authorize, /cal). */
export function fetchWorker(w: World, path: string, init: RequestInit = {}) {
  return worker.fetch(new Request(path.startsWith('http') ? path : `${ORIGIN}${path}`, init), w.env as never, { waitUntil() {}, passThroughOnException() {} } as never);
}

// ─── Claude: OAuth og MCP ───────────────────────────────────────────────────

export const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'a'.repeat(64);
const b64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

export interface Connection {
  client: string;
  access: string;
  refresh: string;
}

/** Registrerer en klient, som claude.ai gør det. */
export async function registerClient(w: World): Promise<string> {
  const reg = await fetchWorker(w, '/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [CLAUDE], token_endpoint_auth_method: 'none', client_name: 'Claude' }),
  });
  if (reg.status !== 201) throw new Error(`Registrering: ${reg.status}`);
  return ((await reg.json()) as { client_id: string }).client_id;
}

/** Forespørgslen til /authorize for /mcp/<slug>. */
export async function authorizeQuery(w: World, slug: string, client?: string) {
  const client_id = client ?? (await registerClient(w));
  const code_challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER)));
  const resource = `${ORIGIN}/mcp/${slug}`;
  return { client: client_id, resource, query: new URLSearchParams({ response_type: 'code', client_id, redirect_uri: CLAUDE, state: 'st', code_challenge, code_challenge_method: 'S256', resource }) };
}

async function token(w: World, client: string, body: Record<string, string>): Promise<Connection> {
  const res = await fetchWorker(w, '/oauth/token', { method: 'POST', headers: FORM, body: new URLSearchParams({ client_id: client, ...body }) });
  if (res.status !== 200) throw new Error(`Token: ${res.status} ${await res.text()}`);
  const t = (await res.json()) as { access_token: string; refresh_token: string };
  return { client, access: t.access_token, refresh: t.refresh_token };
}

/** Hele OAuth-flowet som claude.ai: registrering, samtykke med app-session, token til /mcp/<slug>. */
export async function oauthConnect(w: World, who: Person, slug: string, clientId?: string): Promise<Connection> {
  const { client, resource, query } = await authorizeQuery(w, slug, clientId);
  const page = await fetchWorker(w, `/authorize?${query}`, { headers: { Cookie: who.cookie } });
  if (page.status !== 200) throw new Error(`Samtykke: ${page.status}`);
  const html = await page.text();
  const handle = html.match(/name="handle" value="([^"]+)"/)![1];
  const consent = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const post = await fetchWorker(w, `/authorize?${query}`, {
    method: 'POST',
    headers: { Cookie: `${who.cookie}; ${consent}`, Origin: ORIGIN, ...FORM },
    body: new URLSearchParams({ handle, decision: 'approve' }),
  });
  if (post.status !== 302) throw new Error(`Godkendelse: ${post.status}`);
  const code = new URL(post.headers.get('Location')!).searchParams.get('code')!;
  return token(w, client, { grant_type: 'authorization_code', code, redirect_uri: CLAUDE, code_verifier: VERIFIER, resource });
}

export const oauthRefresh = (w: World, c: Connection, slug: string) =>
  token(w, c.client, { grant_type: 'refresh_token', refresh_token: c.refresh, resource: `${ORIGIN}/mcp/${slug}` });

/** Som når forbindelsen fjernes i claude.ai. */
export async function oauthRevoke(w: World, c: Connection) {
  const res = await fetchWorker(w, '/oauth/token', { method: 'POST', headers: FORM, body: new URLSearchParams({ client_id: c.client, token: c.refresh, token_type_hint: 'refresh_token' }) });
  if (res.status !== 200) throw new Error(`Fjern: ${res.status} ${await res.text()}`);
}

export async function mcpCall(w: World, slug: string, accessToken: string, method = 'tools/call', params: unknown = { name: 'hent_profil', arguments: {} }) {
  const res = await fetchWorker(w, `/mcp/${slug}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = await res.text();
  const json = body.startsWith('{') ? body : (body.match(/^data: (.*)$/m)?.[1] ?? '');
  return { status: res.status, json: json ? (JSON.parse(json) as { result?: { content?: { text: string }[]; isError?: boolean; serverInfo?: { name: string } } }) : null };
}
