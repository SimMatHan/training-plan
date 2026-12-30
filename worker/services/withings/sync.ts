// Forbindelsen til Withings: login, tokens og hentning af vægt, fedtprocent og muskelmasse til metric_snapshots.
// Samme mønster som COROS (services/coros): engangs-login, krypterede tokens med nøglen i KV, og én hentning ad gangen.
import type { WithingsConnection } from '../../../shared/withings';
import { randomToken, seal, sha256Hex, unseal } from '../../crypto';
import type { Env } from '../../env';
import { addDays, todayInCopenhagen } from '../clock';
import { ConflictError, ValidationError } from '../errors';
import { saveMeasurements } from '../goals/snapshots';
import { AUTHORIZE_URL, dailyValues, exchangeCode, fetchMeasures, refreshTokens, SCOPE, WithingsAuthError, type Tokens, type WithingsApp } from './client';

const LOGIN_TTL_MS = 10 * 60_000;
const LOCK_MS = 2 * 60_000;
const REFRESH_BEFORE_MS = 10 * 60_000;
/** Første gang hentes et år. */
const HISTORY_DAYS = 365;
/** Derefter hentes en måned igen hver gang, så vejninger, vægten først sender senere, rettes og slettes, følger med. */
const OVERLAP_DAYS = 30;

type WithingsEnv = WithingsApp & { db: D1Database; kv: KVNamespace };
type Athlete = { id: number; slug: string };
type Opts = { fetcher?: typeof fetch; now?: Date };

/** Null, når serveren ikke er sat op til Withings (de to secrets eller KV mangler). */
export function withingsEnv(env: Pick<Env, 'DB' | 'OAUTH_KV' | 'WITHINGS_CLIENT_ID' | 'WITHINGS_CLIENT_SECRET'>): WithingsEnv | null {
  const clientId = env.WITHINGS_CLIENT_ID?.trim();
  const clientSecret = env.WITHINGS_CLIENT_SECRET?.trim();
  return clientId && clientSecret && env.OAUTH_KV ? { db: env.DB, kv: env.OAUTH_KV, clientId, clientSecret } : null;
}

interface ConnectionRow {
  athlete_id: number;
  key_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  status: 'aktiv' | 'udløbet';
  connected_at: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

const getConnection = (db: D1Database, athleteId: number) => db.prepare('SELECT * FROM withings_connections WHERE athlete_id = ?').bind(athleteId).first<ConnectionRow>();

export async function withingsConnection(db: D1Database, athleteId: number): Promise<WithingsConnection> {
  const row = await getConnection(db, athleteId);
  if (!row) return { status: 'ingen', connectedAt: null, lastSuccess: null, lastAttempt: null, lastError: null };
  return { status: row.status, connectedAt: row.connected_at, lastSuccess: row.last_success_at, lastAttempt: row.last_attempt_at, lastError: row.last_error };
}

// ─── Login og tokens ────────────────────────────────────────────────────────

const keyName = (id: string) => `withings-noegle:${id}`;
const context = (athleteId: number, what: 'access' | 'refresh') => `withings:${athleteId}:${what}`;
const expiry = (t: Tokens, now: Date) => new Date(now.getTime() + t.expires_in * 1000).toISOString();
const sealTokens = async (key: string, athleteId: number, t: Tokens) => ({
  access: await seal(key, t.access_token, context(athleteId, 'access')),
  refresh: await seal(key, t.refresh_token, context(athleteId, 'refresh')),
});

/** Starter et login og giver adressen hos Withings, brugeren skal sendes til. */
export async function startLogin(env: WithingsEnv, who: { athleteId: number; userId: number }, redirectUri: string, now = new Date()): Promise<string> {
  const state = randomToken();
  await env.db.batch([
    env.db.prepare('DELETE FROM withings_logins WHERE expires_at < ? OR user_id = ?').bind(now.toISOString(), who.userId),
    env.db
      .prepare('INSERT INTO withings_logins (state_hash, athlete_id, user_id, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256Hex(state), who.athleteId, who.userId, redirectUri, new Date(now.getTime() + LOGIN_TTL_MS).toISOString()),
  ]);
  const url = new URL(AUTHORIZE_URL);
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: env.clientId, scope: SCOPE, redirect_uri: redirectUri, state })) url.searchParams.set(k, v);
  return url.href;
}

/** Callback fra Withings. Kun den bruger, der startede login, kan afslutte det (se finishLogin for COROS). */
export async function finishLogin(env: WithingsEnv, input: { state: string; code: string; userId: number }, opts: Opts = {}): Promise<void> {
  const { db, kv } = env;
  const now = opts.now ?? new Date();
  const hash = await sha256Hex(input.state);
  const login = await db
    .prepare('SELECT athlete_id, user_id, redirect_uri, expires_at FROM withings_logins WHERE state_hash = ?')
    .bind(hash)
    .first<{ athlete_id: number; user_id: number; redirect_uri: string; expires_at: string }>();
  if (!login || login.user_id !== input.userId || login.expires_at < now.toISOString()) throw new ValidationError('Login er udløbet. Prøv igen');
  // Engangs: kun det kald, der sletter rækken, går videre.
  const used = await db.prepare('DELETE FROM withings_logins WHERE state_hash = ?').bind(hash).run();
  if (used.meta.changes !== 1) throw new ConflictError('Login er allerede brugt');

  const tokens = await exchangeCode(env, input.code, login.redirect_uri, opts.fetcher);
  const keyId = randomToken(16);
  const key = randomToken(32);
  const sealed = await sealTokens(key, login.athlete_id, tokens);
  await kv.put(keyName(keyId), key);
  const previous = await db.prepare('SELECT key_id FROM withings_connections WHERE athlete_id = ?').bind(login.athlete_id).first<string>('key_id');
  await db
    .prepare(
      `INSERT INTO withings_connections (athlete_id, user_id, key_id, access_token, refresh_token, token_expires_at, status, connected_at)
       VALUES (?, ?, ?, ?, ?, ?, 'aktiv', ?)
       ON CONFLICT (athlete_id) DO UPDATE SET user_id = excluded.user_id, key_id = excluded.key_id, access_token = excluded.access_token,
         refresh_token = excluded.refresh_token, token_expires_at = excluded.token_expires_at, status = 'aktiv',
         connected_at = excluded.connected_at, last_attempt_at = NULL, last_error = NULL, locked_until = NULL`,
    )
    .bind(login.athlete_id, login.user_id, keyId, sealed.access, sealed.refresh, expiry(tokens, now), now.toISOString())
    .run();
  if (previous) await kv.delete(keyName(previous));
}

/** Et gyldigt adgangstoken; fornyes, når det snart udløber eller `force`. Kaldes kun med låsen taget. */
async function accessToken(env: WithingsEnv, row: ConnectionRow, now: Date, opts: Opts & { force?: boolean }): Promise<string> {
  const key = await env.kv.get(keyName(row.key_id));
  if (!key) throw new WithingsAuthError('Nøglen til Withings mangler');
  if (!opts.force && Date.parse(row.token_expires_at) - now.getTime() > REFRESH_BEFORE_MS) return unseal(key, row.access_token, context(row.athlete_id, 'access'));
  const tokens = await refreshTokens(env, await unseal(key, row.refresh_token, context(row.athlete_id, 'refresh')), opts.fetcher);
  // Gemmes, før det nye token bruges: først da holder det gamle op med at virke.
  const sealed = await sealTokens(key, row.athlete_id, tokens);
  await env.db
    .prepare('UPDATE withings_connections SET access_token = ?, refresh_token = ?, token_expires_at = ? WHERE athlete_id = ? AND key_id = ?')
    .bind(sealed.access, sealed.refresh, expiry(tokens, now), row.athlete_id, row.key_id)
    .run();
  return tokens.access_token;
}

/** Afbryder forbindelsen: tokens og nøgle slettes, så ingen kan bruge adgangen. Hentede målinger bliver. */
export async function disconnect(db: D1Database, kv: KVNamespace | undefined, athleteId: number): Promise<void> {
  const row = await getConnection(db, athleteId);
  if (!row) return;
  await db.prepare('DELETE FROM withings_connections WHERE athlete_id = ?').bind(athleteId).run();
  await kv?.delete(keyName(row.key_id));
}

// ─── Hentning ───────────────────────────────────────────────────────────────

/** Henter målingerne fra og med `from` og gemmer den første pr. dag. En vejning, der er slettet hos Withings, slettes også her. */
async function saveFrom(env: WithingsEnv, athlete: Athlete, token: string, from: string, now: Date, fetcher?: typeof fetch) {
  const today = todayInCopenhagen(now);
  // Midnat i Danmark er kl. 22 eller 23 UTC dagen før; overskydende dage sorteres fra bagefter.
  const start = Date.parse(`${from}T00:00:00Z`) / 1000 - 2 * 3600;
  const rows = dailyValues(await fetchMeasures(token, start, Math.ceil(now.getTime() / 1000), fetcher)).filter((r) => r.date >= from && r.date <= today);
  const ts = now.toISOString();
  for (let i = 0; i < rows.length; i += 250) await saveMeasurements(env.db, athlete, { maalinger: rows.slice(i, i + 250) }, 'withings', today, ts);

  const seen = new Set(rows.map((r) => `${r.date}|${r.metricKey}`));
  const { results } = await env.db
    .prepare("SELECT uuid, date, metric_key FROM metric_snapshots WHERE athlete_id = ? AND source = 'withings' AND date >= ? AND deleted_at IS NULL")
    .bind(athlete.id, from)
    .all<{ uuid: string; date: string; metric_key: string }>();
  const gone = results.filter((r) => !seen.has(`${r.date}|${r.metric_key}`));
  const remove = env.db.prepare('UPDATE metric_snapshots SET deleted_at = ?, updated_at = ?, server_updated_at = ? WHERE uuid = ?');
  for (let i = 0; i < gone.length; i += 100) await env.db.batch(gone.slice(i, i + 100).map((r) => remove.bind(ts, ts, ts, r.uuid)));
}

/** Én hentning. Kører der allerede en, sker der intet. Fejl gemmes på forbindelsen og vises i appen. */
export async function syncWithings(env: WithingsEnv, athlete: Athlete, opts: Opts = {}): Promise<WithingsConnection> {
  const { db } = env;
  const now = opts.now ?? new Date();
  const ts = now.toISOString();
  const lock = await db
    .prepare("UPDATE withings_connections SET locked_until = ?, last_attempt_at = ? WHERE athlete_id = ? AND status = 'aktiv' AND (locked_until IS NULL OR locked_until < ?)")
    .bind(new Date(now.getTime() + LOCK_MS).toISOString(), ts, athlete.id, ts)
    .run();
  if (lock.meta.changes !== 1) return withingsConnection(db, athlete.id);

  // Læses under låsen: en tidligere kørsel kan have fornyet tokenet.
  const row = (await getConnection(db, athlete.id))!;
  const today = todayInCopenhagen(now);
  const from = row.last_success_at ? addDays(todayInCopenhagen(new Date(row.last_success_at)), -OVERLAP_DAYS) : addDays(today, -HISTORY_DAYS);
  let status: ConnectionRow['status'] = 'aktiv';
  let error: string | null = null;
  try {
    const token = await accessToken(env, row, now, opts);
    try {
      await saveFrom(env, athlete, token, from, now, opts.fetcher);
    } catch (e) {
      if (!(e instanceof WithingsAuthError)) throw e;
      // Tokenet er trukket tilbage før tid: forny én gang, og prøv igen.
      const fresh = (await getConnection(db, athlete.id))!;
      await saveFrom(env, athlete, await accessToken(env, fresh, now, { ...opts, force: true }), from, now, opts.fetcher);
    }
  } catch (e) {
    console.error('withings:', (e as Error).message);
    if (e instanceof WithingsAuthError) {
      status = 'udløbet';
      error = 'Log ind på Withings igen.';
    } else error = 'Withings svarede ikke. Appen prøver igen senere.';
  }
  // key_id: er der logget ind igen undervejs, skal den nye forbindelse ikke arve den gamles udfald.
  await db
    .prepare('UPDATE withings_connections SET status = ?, last_success_at = COALESCE(?, last_success_at), last_error = ?, locked_until = NULL WHERE athlete_id = ? AND key_id = ?')
    .bind(status, error ? null : ts, error, athlete.id, row.key_id)
    .run();
  return withingsConnection(db, athlete.id);
}

const DUE_SQL = "SELECT c.athlete_id AS id, a.slug FROM withings_connections c JOIN athletes a ON a.id = c.athlete_id WHERE c.status = 'aktiv'";

/** Cron (hver time, kl. 5–23 dansk tid): alle forbindelser, højst 10 pr. kørsel, den der har ventet længst først. */
export async function syncAllWithings(env: WithingsEnv, opts: Opts = {}): Promise<{ hentet: number }> {
  const now = opts.now ?? new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Copenhagen', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < 5) return { hentet: 0 };
  const { results } = await env.db.prepare(`${DUE_SQL} ORDER BY COALESCE(c.last_attempt_at, '') LIMIT 10`).all<Athlete>();
  for (const athlete of results) await syncWithings(env, athlete, { ...opts, now });
  return { hentet: results.length };
}

/** Lige før vejepåmindelsen: hent, så den ikke sendes til en, der allerede har stået på vægten. */
export async function syncBeforeReminder(env: WithingsEnv, athleteId: number, opts: Opts = {}): Promise<void> {
  const athlete = await env.db.prepare(`${DUE_SQL} AND c.athlete_id = ?`).bind(athleteId).first<Athlete>();
  if (athlete) await syncWithings(env, athlete, opts);
}
