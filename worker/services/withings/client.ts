// Kald til Withings' API (https://developer.withings.com/api-reference): login-tokens og målinger fra vægten.
// Alle svar har HTTP 200 og en status i indholdet: { status: 0, body: {…} }. Alt derfra er utroværdigt og tjekkes.
import { z } from 'zod';
import type { CorosRow } from '../../../shared/goals.schema';
import { getMetric } from '../../../shared/metrics';
import { todayInCopenhagen } from '../clock';

/** Login virker ikke længere (udløbet eller trukket tilbage). */
export class WithingsAuthError extends Error {}
/** Withings svarede ikke, eller svarede noget uventet. */
export class WithingsError extends Error {}

export interface WithingsApp {
  clientId: string;
  clientSecret: string;
}

export const AUTHORIZE_URL = 'https://account.withings.com/oauth2_user/authorize2';
/** Kun målinger (vægt m.m.), ikke aktivitet, søvn eller profil. */
export const SCOPE = 'user.metrics';
const API = 'https://wbsapi.withings.net';
const TIMEOUT_MS = 20_000;
const MAX_RESPONSE = 1_000_000;
const MAX_PAGES = 10;

const Envelope = z.object({ status: z.number(), body: z.unknown().optional() });

/** Withings' statusfamilier: "Authentication failed" og "Unauthorized". */
const isAuth = (s: number) => (s >= 100 && s <= 102) || [200, 214, 277, 401, 2553, 2555].includes(s);
/** "Invalid params". Ved et login betyder det et ugyldigt token eller en ugyldig kode. */
const isInvalid = (s: number) => (s >= 201 && s <= 304) || (s >= 321 && s <= 353) || (s >= 380 && s <= 400) || (s >= 501 && s <= 511);

async function call(path: string, params: Record<string, string>, opts: { token?: string; login?: boolean; fetcher?: typeof fetch }): Promise<unknown> {
  let res: Response;
  let text: string;
  try {
    res = await (opts.fetcher ?? fetch)(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...(opts.token && { Authorization: `Bearer ${opts.token}` }) },
      body: new URLSearchParams(params).toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch {
    throw new WithingsError('Withings svarer ikke');
  }
  if (res.status === 401) throw new WithingsAuthError('Withings afviste adgangen (HTTP 401)');
  if (res.status !== 200) throw new WithingsError(`Withings svarede HTTP ${res.status}`);
  if (text.length > MAX_RESPONSE) throw new WithingsError('Svaret fra Withings er for stort');
  const { status, body } = parsed(Envelope, text);
  // Teksten fra Withings logges ikke: den kan indeholde det, vi sendte.
  if (isAuth(status) || (opts.login && isInvalid(status))) throw new WithingsAuthError(`Withings afviste adgangen (status ${status})`);
  if (status !== 0) throw new WithingsError(`Withings svarede status ${status}`);
  return body;
}

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  let json = input;
  if (typeof input === 'string') {
    try {
      json = JSON.parse(input);
    } catch {
      throw new WithingsError('Uventet svar fra Withings');
    }
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new WithingsError('Uventet svar fra Withings');
  return r.data;
}

const Tokens = z.object({ access_token: z.string().min(1).max(4000), refresh_token: z.string().min(1).max(4000), expires_in: z.number().positive() });
export type Tokens = z.infer<typeof Tokens>;

const requestTokens = async (app: WithingsApp, params: Record<string, string>, fetcher?: typeof fetch) =>
  parsed(Tokens, await call('/v2/oauth2', { action: 'requesttoken', client_id: app.clientId, client_secret: app.clientSecret, ...params }, { login: true, fetcher }));

/** Koden fra login gælder kun i 30 sekunder. */
export const exchangeCode = (app: WithingsApp, code: string, redirectUri: string, fetcher?: typeof fetch) => requestTokens(app, { grant_type: 'authorization_code', code, redirect_uri: redirectUri }, fetcher);

/** Giver både et nyt adgangs- og et nyt refresh-token; det gamle udløber. */
export const refreshTokens = (app: WithingsApp, refreshToken: string, fetcher?: typeof fetch) => requestTokens(app, { grant_type: 'refresh_token', refresh_token: refreshToken }, fetcher);

// ─── Målinger ───────────────────────────────────────────────────────────────

const Group = z.object({
  attrib: z.number().nullish(),
  /** Unix-tid for målingen. */
  date: z.number().int().positive(),
  measures: z.array(z.object({ type: z.number(), value: z.number(), unit: z.number() })),
});
export type MeasureGroup = z.infer<typeof Group>;
const Page = z.object({ measuregrps: z.array(Group), more: z.union([z.number(), z.boolean()]).nullish(), offset: z.number().nullish() });

/** Withings' målingstyper → vores metrikker. */
const METRIC: Record<number, string> = { 1: 'kropsvaegt_kg', 6: 'fedtprocent_pct', 76: 'muskelmasse_kg' };

/** Alle målinger af vægt, fedtprocent og muskelmasse mellem to tidspunkter (unix-sekunder). */
export async function fetchMeasures(token: string, from: number, to: number, fetcher?: typeof fetch): Promise<MeasureGroup[]> {
  const groups: MeasureGroup[] = [];
  let offset: number | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const params: Record<string, string> = { action: 'getmeas', meastypes: Object.keys(METRIC).join(','), category: '1', startdate: String(from), enddate: String(to), ...(offset != null && { offset: String(offset) }) };
    const page = parsed(Page, await call('/measure', params, { token, fetcher }));
    groups.push(...page.measuregrps);
    if (!page.more) return groups;
    if (page.offset == null || page.offset === offset) break;
    offset = page.offset;
  }
  throw new WithingsError('Withings sendte for mange sider');
}

/**
 * Målt af vægten (0, 8), tastet ind (2) eller bekræftet (7). 1 er en måling, vægten ikke er sikker på hvem ejer, og 4
 * er tallet fra oprettelsen af kontoen; ingen af dem bruges.
 */
const CERTAIN = [0, 2, 7, 8];

/**
 * Én værdi pr. dag og metrik: den første på dagen (morgenvejningen). Umulige værdier (et barn, en taske) springes over,
 * så de ikke skygger for den rigtige.
 */
export function dailyValues(groups: readonly MeasureGroup[]): CorosRow[] {
  const rows = new Map<string, CorosRow>();
  for (const g of [...groups].sort((a, b) => a.date - b.date)) {
    if (g.attrib != null && !CERTAIN.includes(g.attrib)) continue;
    const date = todayInCopenhagen(new Date(g.date * 1000));
    for (const m of g.measures) {
      const def = getMetric(METRIC[m.type] ?? '');
      if (!def) continue;
      const value = Math.round(m.value * 10 ** m.unit * 100) / 100;
      const [lo, hi] = def.range!;
      const key = `${date}|${def.key}`;
      if (!(value >= lo && value <= hi) || rows.has(key)) continue;
      rows.set(key, { date, metricKey: def.key, value, unit: def.unit });
    }
  }
  return [...rows.values()];
}
