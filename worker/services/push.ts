// Påmindelser som Web Push. Indholdet krypteres til enheden (webpush.ts), og service workeren viser det.
// En enhed uden nøgler (slået til før krypteringen kom) får en tom besked, og service workeren viser selv
// "Husk mobilitet". VAPID-nøglen laves første gang og gemmes i app_keys, så der intet skal sættes op.
import { z } from 'zod';
import type { Goal, GoalMilestone } from '../../shared/goals';
import { DEFAULT_REMINDER_DAYS, measurementDue } from '../../shared/mobility';
import type { Plan } from '../../shared/plan.schema';
import type { ScheduleOverride } from '../../shared/records.schema';
import { GOAL_REMINDER_DAYS, REMINDER_KINDS, REMINDERS, type PushMessage, type ReminderKind, type ReminderSettings } from '../../shared/reminders';
import { getSession, planEndDate, weekForDate } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { addDays, todayInCopenhagen } from './clock';
import { ValidationError } from './errors';
import { listGoals, listMilestones } from './goals/records';
import { getScheduleOverrides, findActivePlan } from './plan';
import { getMobilityTrend, type MobilityTrend } from './trends';
import { b64url, encryptPush, fromB64url, type DeviceKeys } from './webpush';

// ─── Nøgler og VAPID ────────────────────────────────────────────────────────

const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

export interface VapidKeys {
  /** Offentlig nøgle (rå P-256-punkt, base64url) — det appen giver til pushManager.subscribe. */
  publicKey: string;
  privateJwk: JsonWebKey;
}

/** Serverens VAPID-nøgle. Laves og gemmes første gang. */
export async function getVapidKeys(db: D1Database, now = new Date().toISOString()): Promise<VapidKeys> {
  const stored = await db.prepare("SELECT value FROM app_keys WHERE name = 'vapid'").first<string>('value');
  if (stored) return JSON.parse(stored) as VapidKeys;
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const keys: VapidKeys = {
    publicKey: b64url((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
    privateJwk: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  };
  // To samtidige kald: kun den første gemmes, og begge bruger den gemte.
  await db.prepare("INSERT INTO app_keys (name, value, created_at) VALUES ('vapid', ?, ?) ON CONFLICT (name) DO NOTHING").bind(JSON.stringify(keys), now).run();
  return JSON.parse((await db.prepare("SELECT value FROM app_keys WHERE name = 'vapid'").first<string>('value'))!) as VapidKeys;
}

/** Authorization-headeren til push-tjenesten: en ES256-signeret JWT for tjenestens origin. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): Promise<string> {
  const header = b64urlText(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64urlText(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${keys.publicKey}`;
}

/** Afsenderen i JWT'en: appens adresse (Apple kræver en gyldig https- eller mailto-adresse). */
const subjectOf = (appOrigin: string | undefined) => appOrigin ?? 'mailto:push@traeningsnav.invalid';

export type PushResult = 'sendt' | 'udløbet' | 'fejl';

export interface PushTarget {
  endpoint: string;
  /** Mangler på enheder, der er slået til før krypteringen kom: de kan kun få en tom besked. */
  keys: DeviceKeys | null;
}

/** Sender en push-besked. 'udløbet': enheden har opsagt abonnementet (fjernes). */
export async function sendPush(target: PushTarget, message: PushMessage, keys: VapidKeys, appOrigin: string | undefined, fetcher: typeof fetch = fetch): Promise<PushResult> {
  const body = target.keys ? await encryptPush(JSON.stringify(message), target.keys) : null;
  const res = await fetcher(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(target.endpoint, keys, subjectOf(appOrigin)),
      // En påmindelse, der ikke er nået frem efter fire timer, er ikke længere relevant.
      TTL: String(4 * 3600),
      Urgency: 'normal',
      ...(body ? { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' } : { 'Content-Length': '0' }),
    },
    ...(body && { body }),
  });
  if (res.status === 404 || res.status === 410) return 'udløbet';
  if (!res.ok) {
    console.error('push fejlede', res.status, await res.text().catch(() => ''));
    return 'fejl';
  }
  return 'sendt';
}

// ─── Abonnementer ───────────────────────────────────────────────────────────

/** Kun kendte push-tjenester, så serveren ikke kan bruges til at kalde vilkårlige adresser. */
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/];

export const PushEndpoint = z
  .url()
  .max(1000)
  .refine((u) => {
    const url = new URL(u);
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  }, 'Ukendt push-tjeneste');

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const bytes = (n: number) => (s: string) => {
  try {
    return fromB64url(s).length === n;
  } catch {
    return false;
  }
};

/** Hvad appen sender, når en enhed slås til eller ændres. Felter der udelades, bevares. */
export const PushSubscribe = z.object({
  endpoint: PushEndpoint,
  keys: z.object({ p256dh: z.string().max(200).refine(bytes(65), 'Ugyldig nøgle'), auth: z.string().max(100).refine(bytes(16), 'Ugyldig nøgle') }).optional(),
  kinds: z.array(z.enum(REMINDER_KINDS)).min(1).max(REMINDER_KINDS.length).optional(),
  until: z.string().refine(isDate, 'Ugyldig dato').optional(),
});
export type PushSubscribe = z.input<typeof PushSubscribe>;

interface SubscriptionRow {
  endpoint: string;
  athlete_id: number;
  p256dh: string | null;
  auth: string | null;
  kinds: string | null;
  repeat_until: string | null;
}
const COLUMNS = 'endpoint, athlete_id, p256dh, auth, kinds, repeat_until';
const kindsOf = (row: Pick<SubscriptionRow, 'kinds'>): ReminderKind[] => (row.kinds ? (JSON.parse(row.kinds) as ReminderKind[]) : ['mobilitet']);
const targetOf = (row: SubscriptionRow): PushTarget => ({ endpoint: row.endpoint, keys: row.p256dh && row.auth ? { p256dh: row.p256dh, auth: row.auth } : null });

const findSubscription = (db: D1Database, userId: number, endpoint: string) =>
  db.prepare(`SELECT ${COLUMNS} FROM push_subscriptions WHERE endpoint = ? AND user_id = ?`).bind(endpoint, userId).first<SubscriptionRow>();

/**
 * Slår enheden til eller ændrer dens valg. Slutdatoen for de faste gentagelser er planens sidste dag, til brugeren
 * vælger en anden; er den passeret, fornyes den kun, når en gentagelse slås til igen.
 */
export async function subscribePush(db: D1Database, userId: number, athleteId: number, raw: PushSubscribe, now = new Date()): Promise<ReminderSettings> {
  const parsed = PushSubscribe.safeParse(raw);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Ugyldigt abonnement');
  const { endpoint, keys, kinds: chosen, until: chosenUntil } = parsed.data;
  const row = await findSubscription(db, userId, endpoint);
  const before = row ? kindsOf(row) : [];
  const kinds = chosen ? REMINDER_KINDS.filter((k) => chosen.includes(k)) : row ? before : (['mobilitet'] as ReminderKind[]);
  if (!keys && !row?.p256dh && kinds.some((k) => k !== 'mobilitet')) throw new ValidationError('Enhedens nøgler mangler. Opdatér appen, og prøv igen.');

  let until = chosenUntil ?? row?.repeat_until ?? null;
  const today = todayInCopenhagen(now);
  if (!chosenUntil && kinds.some((k) => REMINDERS[k].repeats && !before.includes(k)) && (!until || until < today)) {
    const active = await findActivePlan(db, athleteId);
    const end = active && planEndDate(active.plan);
    until = end && end >= today ? end : null;
  }
  await db
    .prepare(
      `INSERT INTO push_subscriptions (endpoint, user_id, athlete_id, created_at, p256dh, auth, kinds, repeat_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, athlete_id = excluded.athlete_id,
         p256dh = COALESCE(excluded.p256dh, p256dh), auth = COALESCE(excluded.auth, auth), kinds = excluded.kinds, repeat_until = excluded.repeat_until`,
    )
    .bind(endpoint, userId, athleteId, now.toISOString(), keys?.p256dh ?? null, keys?.auth ?? null, JSON.stringify(kinds), until)
    .run();
  return { kinds, until };
}

export async function unsubscribePush(db: D1Database, userId: number, endpoint: string) {
  await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).run();
}

/** Enhedens valg, eller null når den ikke er slået til. */
export async function pushSettings(db: D1Database, userId: number, endpoint: string): Promise<ReminderSettings | null> {
  const row = await findSubscription(db, userId, endpoint);
  return row && { kinds: kindsOf(row), until: row.repeat_until };
}

/** En prøvebesked til enheden med det samme, eller null når den ikke er slået til. */
export async function sendTestPush(db: D1Database, userId: number, endpoint: string, appOrigin: string | undefined, fetcher: typeof fetch = fetch): Promise<PushResult | null> {
  const row = await findSubscription(db, userId, endpoint);
  if (!row) return null;
  const message: PushMessage = { title: 'Påmindelser virker', body: 'Sådan ser en påmindelse fra Træningsnav ud.', url: '/', tag: 'proeve' };
  const result = await sendPush(targetOf(row), message, await getVapidKeys(db), appOrigin, fetcher);
  if (result === 'udløbet') await unsubscribePush(db, userId, endpoint);
  return result;
}

// ─── Hvad der skal sendes ───────────────────────────────────────────────────

/** Minutter efter midnat i Danmark. */
function minutesInCopenhagen(now: Date): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':');
  return Number(h) * 60 + Number(m);
}

/** 1 = mandag … 7 = søndag. */
const weekdayOf = (date: string) => ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;

/** Cron kører hvert kvarter. Fejler en afsendelse, prøves den igen indtil en time efter klokkeslættet. */
const WINDOW_MIN = 60;

/** Påmindelserne hvis klokkeslæt og ugedag passer nu. */
export function kindsAt(now: Date): ReminderKind[] {
  const minutes = minutesInCopenhagen(now);
  const day = weekdayOf(todayInCopenhagen(now));
  return REMINDER_KINDS.filter((k) => {
    const { at, days } = REMINDERS[k];
    return minutes >= at && minutes < at + WINDOW_MIN && (!days || days.includes(day));
  });
}

/**
 * Skal atleten mindes om mobilitet på datoen? Kun når planen har en mobilitetsblok, datoen ligger i
 * planen, og dagen ikke har styrketræning (mobilitet og core tages på dage uden styrke).
 */
export function mobilityDay(plan: Plan, date: string, overrides: ScheduleOverride[]): boolean {
  if (!plan.mobility && !getSession(plan, 'mobilitet')) return false;
  const week = weekForDate(plan, date);
  if (!week) return false;
  const today = effectiveSessions(week, overrides).filter((s) => s.day === weekdayOf(date));
  return !today.some((s) => getSession(plan, s.sessionId)?.kind === 'styrke');
}

/**
 * Mål og milepæle 14 og 2 dage før datoen. Falder flere på samme dato, samles de i én besked. En milepæl til et mål
 * med samme dato er den samme begivenhed (fx løbet selv) og nævnes ikke for sig.
 */
export function goalMessages(goals: Goal[], milestones: GoalMilestone[], date: string): PushMessage[] {
  const active = goals.filter((g) => !g.deleted_at && g.status === 'aktiv');
  const open = milestones.filter((m) => !m.deleted_at && !m.decided_at && !active.some((g) => g.uuid === m.goal_uuid && g.target_date === m.date));
  return GOAL_REMINDER_DAYS.flatMap((days) => {
    const on = addDays(date, days);
    const due = [
      ...active.filter((g) => g.target_date === on).sort((a, b) => a.priority.localeCompare(b.priority)).map((g) => ({ title: g.title, race: g.kind === 'løb', url: `/maal/${g.uuid}` })),
      ...open.filter((m) => m.date === on).map((m) => ({ title: m.title, race: m.kind === 'løb', url: '/maal/tidslinje' })),
    ];
    if (!due.length) return [];
    const todo =
      days > 2
        ? 'Se under Mål, om du er på sporet, og log det, der mangler.'
        : due.some((d) => d.race)
          ? 'Gør klar til løbet, og test ikke styrke nu. Log det i appen bagefter.'
          : 'Se status under Mål, og log resultatet i appen.';
    const one = due.length === 1;
    return [
      {
        title: `Om ${days} dage: ${one ? due[0].title : `${due.length} mål og milepæle`}`,
        body: one ? todo : `${due.map((d) => d.title).join(' · ')}. ${todo}`,
        url: one ? due[0].url : '/maal',
        tag: `maal-${days}`,
      },
    ];
  });
}

/** De mobilitetstests, der skal måles nu. */
export function testMessage(trends: MobilityTrend[], date: string, reminderDays: number): PushMessage | null {
  const due = trends.filter(({ points }) => measurementDue(points, date, reminderDays).due).map(({ test }) => test);
  if (!due.length) return null;
  return {
    title: `Mål ${due.map((t) => t.name).join(' og ')}`,
    body: `${due.some((t) => t.per_side) ? 'Mål højre og venstre, før du træner.' : 'Mål, før du træner.'} Log det under Mobilitet.`,
    url: '/mobilitet',
    tag: 'test',
  };
}

const WEIGH_IN: PushMessage = { title: 'Vej dig', body: 'Før mad og drikke. Log vægten under Mål → Indtast vægt.', url: '/maal', tag: 'vejning' };
const CHECK_IN: PushMessage = { title: 'Ugentligt check-in', body: 'Log det, der mangler fra ugen, og tag check-in med Claude.', url: '/uge', tag: 'checkin' };
const MOBILITY: PushMessage = { title: 'Husk mobilitet', body: 'God morgen! Tag yoga + core i dag.', url: '/', tag: 'mobilitet' };

/** Henter atletens seneste vejning, før påmindelsen sendes (Withings). */
type RefreshWeight = (athleteId: number) => Promise<void>;

/** Atletens beskeder for én slags påmindelse på datoen. `everyDays`: mindst så mange dage mellem to af slagsen. */
async function messagesFor(db: D1Database, athleteId: number, kind: ReminderKind, date: string, refreshWeight?: RefreshWeight): Promise<{ messages: PushMessage[]; everyDays?: number }> {
  if (kind === 'vejning') {
    // Har atleten allerede vejet sig i dag, er der intet at minde om.
    await refreshWeight?.(athleteId).catch((e) => console.error('push: vægt', (e as Error).message));
    const done = await db.prepare("SELECT 1 FROM metric_snapshots WHERE athlete_id = ? AND metric_key = 'kropsvaegt_kg' AND date = ? AND deleted_at IS NULL").bind(athleteId, date).first();
    return { messages: done ? [] : [WEIGH_IN] };
  }
  if (kind === 'checkin') return { messages: [CHECK_IN] };
  if (kind === 'maal') return { messages: goalMessages(await listGoals(db, athleteId), await listMilestones(db, athleteId), date) };
  const active = await findActivePlan(db, athleteId);
  if (kind === 'test') {
    const everyDays = active?.plan.mobility?.measurement?.reminderDays ?? DEFAULT_REMINDER_DAYS;
    const message = testMessage(await getMobilityTrend(db, athleteId), date, everyDays);
    return { messages: message ? [message] : [], everyDays };
  }
  const week = active && weekForDate(active.plan, date);
  if (!active || !week) return { messages: [] };
  const overrides = await getScheduleOverrides(db, athleteId, week.weekNo, active.startedAt);
  return { messages: mobilityDay(active.plan, date, overrides) ? [MOBILITY] : [] };
}

/** Cron-jobbet (hvert kvarter): sender det, der er tid til, til de enheder, der har slået det til. Aldrig to gange. */
export async function sendDueReminders(db: D1Database, appOrigin: string | undefined, now = new Date(), fetcher: typeof fetch = fetch, refreshWeight?: RefreshWeight) {
  const dueKinds = kindsAt(now);
  if (!dueKinds.length) return { sendt: 0 };
  const date = todayInCopenhagen(now);
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM push_subscriptions`).all<SubscriptionRow>();
  const cache = new Map<string, ReturnType<typeof messagesFor>>();
  let vapid: VapidKeys | undefined;
  let sent = 0;
  for (const sub of results) {
    const target = targetOf(sub);
    let gone = false;
    for (const kind of kindsOf(sub).filter((k) => dueKinds.includes(k))) {
      if (gone) break;
      if (REMINDERS[kind].repeats && sub.repeat_until && date > sub.repeat_until) continue;
      const cacheKey = `${sub.athlete_id}|${kind}`;
      if (!cache.has(cacheKey)) cache.set(cacheKey, messagesFor(db, sub.athlete_id, kind, date, refreshWeight));
      const { messages, everyDays } = await cache.get(cacheKey)!;
      for (const message of messages) {
        if (everyDays) {
          const recent = await db.prepare('SELECT 1 FROM push_sent WHERE endpoint = ? AND reminder = ? AND date > ?').bind(sub.endpoint, message.tag, addDays(date, -everyDays)).first();
          if (recent) continue;
        }
        // Noteres før afsendelsen, så to samtidige kørsler ikke begge sender. Slettes igen, hvis den fejler.
        const claim = await db.prepare('INSERT INTO push_sent (endpoint, reminder, date) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(sub.endpoint, message.tag, date).run();
        if (!claim.meta.changes) continue;
        vapid ??= await getVapidKeys(db);
        const result = await sendPush(target, message, vapid, appOrigin, fetcher).catch((e) => (console.error('push fejlede', e), 'fejl' as const));
        if (result === 'sendt') sent++;
        else if (result === 'fejl') await db.prepare('DELETE FROM push_sent WHERE endpoint = ? AND reminder = ? AND date = ?').bind(sub.endpoint, message.tag, date).run();
        else {
          await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run();
          gone = true;
          break;
        }
      }
    }
  }
  return { sendt: sent };
}
