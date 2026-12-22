// Login hos COROS (OAuth 2.1 med PKCE). Appen registrerer sig selv første gang; der skal intet sættes op.
// Tokens ligger krypteret i D1, og nøglen i KV, så hverken en database-kopi eller KV alene giver adgang.
import { z } from 'zod';
import { addDays, todayInCopenhagen } from '../clock';
import { pkceChallenge, randomToken, seal, sha256Hex, unseal } from '../../crypto';
import { ConflictError, ValidationError } from '../errors';
import { CorosAuthError, CorosError, corosFetch, corosUrl } from './client';

/** Indgangen; COROS sender os videre til serveren for vores område. */
const ENTRY = 'https://mcp.coros.com';
const SCOPE = 'openid mcp.tools offline_access';
const LOGIN_TTL_MS = 10 * 60_000;
/** Så langt tilbage hentes historikken, og så meget tager den første hentning. */
export const HISTORY_DAYS = 90;
export const FIRST_DAYS = 14;
/** Tokenet fornys i god tid (det gælder 30 dage). */
const REFRESH_BEFORE_MS = 3 * 86_400_000;

const Address = z.string().max(500).transform((s, ctx) => {
  try {
    return corosUrl(s);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Uventet adresse' });
    return z.NEVER;
  }
});
export const CorosServer = z.object({ resource: Address, authorize: Address, token: Address, revoke: Address.nullable(), clientId: z.string().min(1).max(200) });
export type CorosServer = z.infer<typeof CorosServer>;

const Resource = z.object({ resource: Address, authorization_servers: z.array(Address).min(1) });
const Metadata = z.object({ authorization_endpoint: Address, token_endpoint: Address, registration_endpoint: Address, revocation_endpoint: Address.optional() });
const Tokens = z.object({ access_token: z.string().min(1).max(10_000), refresh_token: z.string().min(1).max(10_000).optional(), expires_in: z.number().positive().max(31_536_000).default(3600) });
type Tokens = z.infer<typeof Tokens>;

function parsed<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new CorosError('Uventet svar fra COROS');
  }
}

async function getJson<T>(url: string, schema: z.ZodType<T>, fetcher: typeof fetch): Promise<T> {
  const res = await corosFetch(url, { headers: { Accept: 'application/json' } }, fetcher);
  if (res.status !== 200) throw new CorosError(`COROS svarede ${res.status}`);
  return parsed(schema, res.text);
}

/** Finder COROS' login-server og appens klient-id dér (registreres første gang pr. server og adresse). */
async function discover(db: D1Database, redirectUri: string, fetcher: typeof fetch, now: string): Promise<CorosServer> {
  const res = await getJson(`${ENTRY}/.well-known/oauth-protected-resource/mcp`, Resource, fetcher);
  const issuer = new URL(res.authorization_servers[0]).origin;
  const meta = await getJson(`${issuer}/.well-known/oauth-authorization-server`, Metadata, fetcher);
  const name = `coros-klient:${issuer}:${redirectUri}`;
  const stored = () => db.prepare('SELECT value FROM app_keys WHERE name = ?').bind(name).first<string>('value');
  let clientId = await stored();
  if (!clientId) {
    const reg = await corosFetch(
      meta.registration_endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_name: 'Traeningsnav',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
          scope: SCOPE,
        }),
      },
      fetcher,
    );
    if (reg.status !== 200 && reg.status !== 201) throw new CorosError(`COROS afviste registreringen (${reg.status})`);
    const { client_id } = parsed(z.object({ client_id: z.string().min(1).max(200) }), reg.text);
    await db.prepare('INSERT INTO app_keys (name, value, created_at) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING').bind(name, client_id, now).run();
    clientId = (await stored())!;
  }
  return { resource: res.resource, authorize: meta.authorization_endpoint, token: meta.token_endpoint, revoke: meta.revocation_endpoint ?? null, clientId };
}

/** Starter et login og giver adressen hos COROS, brugeren skal sendes til. */
export async function startLogin(db: D1Database, who: { athleteId: number; userId: number }, redirectUri: string, fetcher: typeof fetch = fetch, now = new Date()): Promise<string> {
  const server = await discover(db, redirectUri, fetcher, now.toISOString());
  const state = randomToken();
  const verifier = randomToken(48);
  await db.batch([
    db.prepare('DELETE FROM coros_logins WHERE expires_at < ? OR user_id = ?').bind(now.toISOString(), who.userId),
    db
      .prepare('INSERT INTO coros_logins (state_hash, athlete_id, user_id, server_json, verifier, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(state), who.athleteId, who.userId, JSON.stringify(server), verifier, redirectUri, new Date(now.getTime() + LOGIN_TTL_MS).toISOString()),
  ]);
  const url = new URL(server.authorize);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id: server.clientId,
    redirect_uri: redirectUri,
    scope: SCOPE,
    state,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256',
    resource: server.resource,
  }))
    url.searchParams.set(k, v);
  return url.href;
}

async function requestTokens(server: CorosServer, params: Record<string, string>, fetcher: typeof fetch): Promise<Tokens> {
  const res = await corosFetch(
    server.token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ ...params, client_id: server.clientId, resource: server.resource }).toString(),
    },
    fetcher,
  );
  if (res.status === 400 || res.status === 401) throw new CorosAuthError('COROS afviste login');
  if (res.status !== 200) throw new CorosError(`COROS svarede ${res.status}`);
  return parsed(Tokens, res.text);
}

const keyName = (id: string) => `coros-noegle:${id}`;
const context = (athleteId: number, what: 'access' | 'refresh') => `coros:${athleteId}:${what}`;
const expiry = (t: Tokens, now: Date) => new Date(now.getTime() + t.expires_in * 1000).toISOString();

async function sealTokens(key: string, athleteId: number, t: Tokens) {
  return {
    access: await seal(key, t.access_token, context(athleteId, 'access')),
    refresh: t.refresh_token ? await seal(key, t.refresh_token, context(athleteId, 'refresh')) : null,
  };
}

/**
 * Callback fra COROS. `userId` er den bruger, der er logget ind i browseren: kun den, der startede login, kan afslutte
 * det, så et link fra en anden aldrig kan koble en fremmed konto på.
 */
export async function finishLogin(
  env: { db: D1Database; kv: KVNamespace },
  input: { state: string; code: string; userId: number },
  fetcher: typeof fetch = fetch,
  now = new Date(),
): Promise<{ athleteId: number }> {
  const { db, kv } = env;
  const hash = await sha256Hex(input.state);
  const login = await db
    .prepare('SELECT athlete_id, user_id, server_json, verifier, redirect_uri, expires_at FROM coros_logins WHERE state_hash = ?')
    .bind(hash)
    .first<{ athlete_id: number; user_id: number; server_json: string; verifier: string; redirect_uri: string; expires_at: string }>();
  if (!login || login.user_id !== input.userId || login.expires_at < now.toISOString()) throw new ValidationError('Login er udløbet. Prøv igen');
  // Engangs: kun det kald, der sletter rækken, går videre.
  const used = await db.prepare('DELETE FROM coros_logins WHERE state_hash = ?').bind(hash).run();
  if (used.meta.changes !== 1) throw new ConflictError('Login er allerede brugt');

  const server = CorosServer.parse(JSON.parse(login.server_json));
  const tokens = await requestTokens(server, { grant_type: 'authorization_code', code: input.code, redirect_uri: login.redirect_uri, code_verifier: login.verifier }, fetcher);
  const keyId = randomToken(16);
  const key = randomToken(32);
  const sealed = await sealTokens(key, login.athlete_id, tokens);
  await kv.put(keyName(keyId), key);
  const previous = await db.prepare('SELECT key_id FROM coros_connections WHERE athlete_id = ?').bind(login.athlete_id).first<string>('key_id');
  const today = todayInCopenhagen(now);
  await db
    .prepare(
      `INSERT INTO coros_connections (athlete_id, user_id, server_json, key_id, access_token, refresh_token, token_expires_at, status, connected_at, backfill_from, backfill_next)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'aktiv', ?, ?, ?)
       ON CONFLICT (athlete_id) DO UPDATE SET user_id = excluded.user_id, server_json = excluded.server_json, key_id = excluded.key_id,
         access_token = excluded.access_token, refresh_token = excluded.refresh_token, token_expires_at = excluded.token_expires_at,
         status = 'aktiv', connected_at = excluded.connected_at, last_error = NULL, locked_until = NULL`,
    )
    .bind(login.athlete_id, login.user_id, login.server_json, keyId, sealed.access, sealed.refresh, expiry(tokens, now), now.toISOString(), addDays(today, 1 - HISTORY_DAYS), addDays(today, -FIRST_DAYS))
    .run();
  if (previous) await kv.delete(keyName(previous));
  return { athleteId: login.athlete_id };
}

export interface ConnectionRow {
  athlete_id: number;
  server_json: string;
  key_id: string;
  access_token: string;
  refresh_token: string | null;
  token_expires_at: string;
  status: 'aktiv' | 'udløbet';
  connected_at: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_complete_at: string | null;
  last_error: string | null;
  backfill_from: string;
  backfill_next: string;
}

export const getConnection = (db: D1Database, athleteId: number) => db.prepare('SELECT * FROM coros_connections WHERE athlete_id = ?').bind(athleteId).first<ConnectionRow>();

/** Et gyldigt adgangstoken; fornyes, når det snart udløber eller `force`. Kaldes kun med låsen taget. */
export async function accessToken(env: { db: D1Database; kv: KVNamespace }, row: ConnectionRow, opts: { force?: boolean; fetcher?: typeof fetch; now?: Date } = {}): Promise<{ server: CorosServer; token: string }> {
  const now = opts.now ?? new Date();
  const server = CorosServer.parse(JSON.parse(row.server_json));
  const key = await env.kv.get(keyName(row.key_id));
  if (!key) throw new CorosAuthError('Nøglen til COROS mangler');
  const left = Date.parse(row.token_expires_at) - now.getTime();
  if (!opts.force && left > REFRESH_BEFORE_MS) return { server, token: await unseal(key, row.access_token, context(row.athlete_id, 'access')) };
  if (!row.refresh_token) {
    if (!opts.force && left > 60_000) return { server, token: await unseal(key, row.access_token, context(row.athlete_id, 'access')) };
    throw new CorosAuthError('Login hos COROS er udløbet');
  }
  const old = await unseal(key, row.refresh_token, context(row.athlete_id, 'refresh'));
  const tokens = await requestTokens(server, { grant_type: 'refresh_token', refresh_token: old }, opts.fetcher ?? fetch);
  // Uden et nyt refresh-token gælder det gamle fortsat.
  const sealed = await sealTokens(key, row.athlete_id, { ...tokens, refresh_token: tokens.refresh_token ?? old });
  await env.db
    .prepare('UPDATE coros_connections SET access_token = ?, refresh_token = ?, token_expires_at = ? WHERE athlete_id = ? AND key_id = ?')
    .bind(sealed.access, sealed.refresh, expiry(tokens, now), row.athlete_id, row.key_id)
    .run();
  return { server, token: tokens.access_token };
}

/** Afbryder forbindelsen: tokenet trækkes tilbage hos COROS (bedst muligt) og slettes her. Hentede data bliver. */
export async function disconnect(env: { db: D1Database; kv: KVNamespace }, athleteId: number, fetcher: typeof fetch = fetch): Promise<void> {
  const row = await getConnection(env.db, athleteId);
  if (!row) return;
  try {
    const server = CorosServer.parse(JSON.parse(row.server_json));
    const key = await env.kv.get(keyName(row.key_id));
    if (key && server.revoke) {
      const token = await unseal(key, row.refresh_token ?? row.access_token, context(athleteId, row.refresh_token ? 'refresh' : 'access'));
      await corosFetch(
        server.revoke,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token, client_id: server.clientId }).toString() },
        fetcher,
      );
    }
  } catch (e) {
    console.error('coros: tilbagetrækning fejlede', (e as Error).message);
  }
  await env.db.prepare('DELETE FROM coros_connections WHERE athlete_id = ?').bind(athleteId).run();
  await env.kv.delete(keyName(row.key_id));
}
