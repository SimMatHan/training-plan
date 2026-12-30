// Henter fra COROS til Træningsnav: målinger (metric_snapshots), aktiviteter (coros_activities), splits og puls, og
// kobler løb til dem, der allerede er logget. Alt er idempotent. Hver kørsel tager de seneste dage og én bid historik
// og stopper ved et loft for kald; resten kommer næste gang. Fejler én kilde, hentes de andre alligevel.
import type { CorosActivity, CorosConnection } from '../../../shared/coros';
import { activityKind, matchRuns, watchValues } from '../../../shared/coros';
import type { CorosRow } from '../../../shared/goals.schema';
import { daysBetween } from '../../../shared/progress';
import type { Env } from '../../env';
import { addDays, todayInCopenhagen } from '../clock';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { saveCorosData } from '../goals/snapshots';
import { findRunByCorosId, listWorkouts, logRun, openRunSession } from '../workouts';
import { CorosAuthError, CorosBudgetError, corosClient, type CorosClient } from './client';
import { accessToken, FIRST_DAYS, getConnection, HISTORY_DAYS, type ConnectionRow } from './oauth';
import { heartRateDuring, parseEvoLab, parseHeartRate, parseHrv, parseLaps, parsePredictions, parseRecords, parseRecovery, parseRestingHr, parseSleep, parseWeight, type SportRecord } from './parse';

const LOCK_MS = 3 * 60_000;
/** Cloudflare tillader 50 eksterne kald pr. kørsel på gratisplanen; login kan bruge et par af dem. */
const BUDGET = 40;
const BACKFILL_DAYS = 30;
const MAX_TRIES = 3;
const DETAILS_PER_RUN = 14;
/** Hvor ofte cron henter fra en forbindelse, når historikken er hentet. */
const CRON_EVERY_MS = 3 * 3_600_000;

type CorosEnv = { db: D1Database; kv: KVNamespace };
type Athlete = { id: number; slug: string };

/** KV'en med nøglerne. Uden den kan appen ikke forbindes. */
export function corosEnv(env: Pick<Env, 'DB' | 'OAUTH_KV'>): CorosEnv {
  if (!env.OAUTH_KV) throw new ValidationError('Serveren mangler OAUTH_KV, så COROS kan ikke forbindes');
  return { db: env.DB, kv: env.OAUTH_KV };
}

const compact = (iso: string) => iso.replaceAll('-', '');
const range = (from: string, to: string) => ({ startDate: compact(from), endDate: compact(to) });

// ─── Forbindelsens tilstand ─────────────────────────────────────────────────

const pendingBackfill = (row: Pick<ConnectionRow, 'backfill_from' | 'backfill_next'>) => row.backfill_next >= row.backfill_from;

export async function corosConnection(db: D1Database, athleteId: number): Promise<CorosConnection> {
  const row = await getConnection(db, athleteId);
  if (!row) return { status: 'ingen', connectedAt: null, lastSuccess: null, lastAttempt: null, lastError: null, backfill: null };
  const connectedDay = todayInCopenhagen(new Date(row.connected_at));
  const total = Math.max(1, daysBetween(row.backfill_from, connectedDay) + 1);
  return {
    status: row.status,
    connectedAt: row.connected_at,
    lastSuccess: row.last_success_at,
    lastAttempt: row.last_attempt_at,
    lastError: row.last_error,
    backfill: pendingBackfill(row) ? { done: Math.max(0, total - daysBetween(row.backfill_from, row.backfill_next) - 1), total } : null,
  };
}

// ─── Hentning ───────────────────────────────────────────────────────────────

/** Kører trinnene hver for sig og samler, hvad der ikke lykkedes. Login- og loftsfejl stopper kørslen. */
class Steps {
  readonly failed: string[] = [];
  ok = 0;
  /** `own`: et trin i vores egen database, der ikke siger noget om COROS. */
  async run(what: string, step: () => Promise<void>, own = false): Promise<boolean> {
    try {
      await step();
      if (!own) this.ok++;
      return true;
    } catch (e) {
      if (e instanceof CorosAuthError || e instanceof CorosBudgetError) throw e;
      console.error('coros:', what, (e as Error).message);
      if (!this.failed.includes(what)) this.failed.push(what);
      return false;
    }
  }
}

/** Alle daglige målinger og aktiviteter i [from, to]. Sandt, når alt lykkedes. */
async function fetchRange(db: D1Database, athlete: Athlete, client: CorosClient, steps: Steps, from: string, to: string, today: string, now: string): Promise<boolean> {
  const save = async (rows: CorosRow[]) => {
    for (let i = 0; i < rows.length; i += 250) {
      const { afviste } = await saveCorosData(db, athlete, { maalinger: rows.slice(i, i + 250) }, today, now);
      if (afviste.length) console.warn('coros: afviste målinger', afviste.length, afviste[0].grund);
    }
  };
  const results = [
    await steps.run('aktiviteter', async () => saveActivities(db, athlete.id, parseRecords(await client.call('querySportRecords', { ...range(from, to), limit: 200 })), now)),
    await steps.run('søvn', async () => save(parseSleep(await client.call('querySleepOverview', range(from, to))))),
    await steps.run('HRV', async () => {
      // Højst 7 dage pr. kald.
      for (let end = to; end >= from; end = addDays(end, -7)) {
        const start = addDays(end, -6);
        await save(parseHrv(await client.call('querySleepHrv', range(start < from ? from : start, end))));
      }
    }),
    await steps.run('hvilepuls', async () => save(parseRestingHr(await client.call('queryDailyHealthData', { ...range(from, to), metrics: 'heartRate' })))),
    await steps.run('restitution', async () => save(parseRecovery(await client.call('queryEvoLab', { section: 'recovery', ...range(from, to) })))),
    await steps.run('form og belastning', async () => save(parseEvoLab(await client.call('queryEvoLab', { section: 'overview', ...range(from, to) })))),
    await steps.run('vægt', async () => save(parseWeight(await client.call('queryDailyHealthData', { ...range(from, to), metrics: 'weight' })))),
  ];
  return results.every(Boolean);
}

async function saveActivities(db: D1Database, athleteId: number, records: SportRecord[], now: string) {
  const upsert = db.prepare(
    `INSERT INTO coros_activities (athlete_id, label_id, sport_type, name, date, started_at, ended_at, duration_sec, distance_m, avg_hr, calories, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (athlete_id, label_id) DO UPDATE SET sport_type = excluded.sport_type, name = excluded.name, date = excluded.date,
       started_at = excluded.started_at, ended_at = excluded.ended_at, duration_sec = excluded.duration_sec, distance_m = excluded.distance_m,
       avg_hr = excluded.avg_hr, calories = excluded.calories, updated_at = excluded.updated_at`,
  );
  const rows = records.map((r) => upsert.bind(athleteId, r.id, r.sportType, r.name, r.date, r.startedAt, r.endedAt, r.durationSec, r.distanceM, r.avgHr, r.calories, now));
  for (let i = 0; i < rows.length; i += 100) await db.batch(rows.slice(i, i + 100));
}

/** Splits og puls for de nyeste aktiviteter, der mangler dem. Ældre end to uger kun for løb. */
async function fetchDetails(db: D1Database, athleteId: number, client: CorosClient, steps: Steps, today: string, now: string) {
  const { results } = await db
    .prepare(
      `SELECT label_id, sport_type, date, started_at, ended_at FROM coros_activities
       WHERE athlete_id = ? AND details_at IS NULL AND details_tries < ? AND (date >= ? OR sport_type BETWEEN 100 AND 103)
       ORDER BY date DESC, started_at DESC LIMIT ?`,
    )
    .bind(athleteId, MAX_TRIES, addDays(today, -FIRST_DAYS), DETAILS_PER_RUN)
    .all<{ label_id: string; sport_type: number; date: string; started_at: string | null; ended_at: string | null }>();
  const days = new Map<string, [number, number][]>();
  for (const a of results) {
    const done = await steps.run('splits og puls', async () => {
      const detail = parseLaps(await client.call('queryActivityLapData', { labelId: a.label_id, sportType: a.sport_type }));
      let hr: (number | null)[] = [];
      if (a.started_at && a.ended_at) {
        if (!days.has(a.date)) days.set(a.date, parseHeartRate(await client.call('queryHeartRateTimeSeries', { startDate: compact(a.date) }), a.date));
        hr = heartRateDuring(days.get(a.date)!, a.started_at, a.ended_at);
      }
      await db
        .prepare('UPDATE coros_activities SET laps_json = ?, hr_json = ?, max_hr = ?, cadence = ?, elev_gain_m = ?, details_at = ? WHERE athlete_id = ? AND label_id = ?')
        .bind(JSON.stringify(detail.laps), JSON.stringify(hr), detail.maxHr, detail.cadence == null ? null : Math.round(detail.cadence), detail.elevGainM, now, athleteId, a.label_id)
        .run();
    });
    if (!done) await db.prepare('UPDATE coros_activities SET details_tries = details_tries + 1 WHERE athlete_id = ? AND label_id = ?').bind(athleteId, a.label_id).run();
  }
}

/**
 * Kobler løb fra uret til dem, der allerede er logget, når parret er entydigt (samme dag, distance inden for 10 %).
 * Intet andet i træningen ændres. updated_at rykkes 1 ms, så appen henter koblingen, men en rettelse, der venter på
 * telefonen, stadig er nyere og vinder.
 */
export async function linkRuns(db: D1Database, athleteId: number, now: string): Promise<number> {
  const [activities, workouts] = await Promise.all([
    db
      .prepare(
        `SELECT label_id AS id, date, distance_m AS distanceM FROM coros_activities a WHERE athlete_id = ? AND sport_type BETWEEN 100 AND 103
         AND NOT EXISTS (SELECT 1 FROM workouts w WHERE w.athlete_id = a.athlete_id AND w.coros_activity_id = a.label_id)`,
      )
      .bind(athleteId)
      .all<{ id: string; date: string; distanceM: number | null }>(),
    db
      .prepare("SELECT uuid, date, distance_km, updated_at FROM workouts WHERE athlete_id = ? AND type = 'løb' AND deleted_at IS NULL AND skipped_at IS NULL AND finished_at IS NOT NULL AND coros_activity_id IS NULL")
      .bind(athleteId)
      .all<{ uuid: string; date: string; distance_km: number | null; updated_at: string }>(),
  ]);
  const pairs = matchRuns(workouts.results, activities.results);
  if (!pairs.length) return 0;
  const stamp = new Map(workouts.results.map((w) => [w.uuid, new Date(Date.parse(w.updated_at) + 1).toISOString()]));
  await db.batch(
    pairs.map((p) =>
      db
        .prepare('UPDATE workouts SET coros_activity_id = ?, updated_at = ?, server_updated_at = ? WHERE uuid = ? AND athlete_id = ? AND coros_activity_id IS NULL')
        .bind(p.activityId, stamp.get(p.workoutUuid)!, now, p.workoutUuid, athleteId),
    ),
  );
  return pairs.length;
}

/** Én hentning. Kører der allerede en, sker der intet. Fejl gemmes på forbindelsen og vises i appen. */
export async function syncCoros(env: CorosEnv, athlete: Athlete, opts: { fetcher?: typeof fetch; now?: Date } = {}): Promise<CorosConnection> {
  const { db } = env;
  const now = opts.now ?? new Date();
  const ts = now.toISOString();
  const today = todayInCopenhagen(now);
  const row = await getConnection(db, athlete.id);
  if (!row || row.status !== 'aktiv') return corosConnection(db, athlete.id);
  const lock = await db
    .prepare("UPDATE coros_connections SET locked_until = ?, last_attempt_at = ? WHERE athlete_id = ? AND status = 'aktiv' AND (locked_until IS NULL OR locked_until < ?)")
    .bind(new Date(now.getTime() + LOCK_MS).toISOString(), ts, athlete.id, ts)
    .run();
  if (lock.meta.changes !== 1) return corosConnection(db, athlete.id);

  const steps = new Steps();
  let status: ConnectionRow['status'] = 'aktiv';
  let error: string | null = null;
  let next = row.backfill_next;
  let complete = false;
  try {
    // Læs igen under låsen: en anden kørsel kan have fornyet tokenet.
    const fresh = (await getConnection(db, athlete.id))!;
    next = fresh.backfill_next;
    let { server, token } = await accessToken(env, fresh, { fetcher: opts.fetcher, now });
    let client = corosClient(server.resource, token, { fetcher: opts.fetcher, budget: BUDGET });
    const predictions = async () => {
      const rows = parsePredictions(await client.call('queryEvoLab', { section: 'overview' }), today);
      if (rows.length) await saveCorosData(db, athlete, { maalinger: rows }, today, ts);
    };
    try {
      await steps.run('prognoser', predictions);
    } catch (e) {
      if (!(e instanceof CorosAuthError)) throw e;
      // Tokenet er trukket tilbage før tid: forny én gang, og prøv igen.
      ({ server, token } = await accessToken(env, fresh, { force: true, fetcher: opts.fetcher, now }));
      client = corosClient(server.resource, token, { fetcher: opts.fetcher, budget: BUDGET });
      await steps.run('prognoser', predictions);
    }

    // De seneste dage: fra to dage før sidste komplette hentning (værdier kan rettes bagefter), første gang to uger.
    const oldest = addDays(today, 1 - HISTORY_DAYS);
    const resume = fresh.last_complete_at ? addDays(todayInCopenhagen(new Date(fresh.last_complete_at)), -2) : addDays(today, 1 - FIRST_DAYS);
    complete = await fetchRange(db, athlete, client, steps, resume < oldest ? oldest : resume, today, today, ts);
    await steps.run('kobling af løb', async () => void (await linkRuns(db, athlete.id, ts)), true);
    // Første gang vises de seneste træninger, før historikken hentes.
    if (fresh.last_success_at && pendingBackfill(fresh)) {
      const start = addDays(next, 1 - BACKFILL_DAYS);
      const from = start < fresh.backfill_from ? fresh.backfill_from : start;
      if (await fetchRange(db, athlete, client, steps, from, next, today, ts)) next = addDays(from, -1);
      await steps.run('kobling af løb', async () => void (await linkRuns(db, athlete.id, ts)), true);
    }
    await fetchDetails(db, athlete.id, client, steps, today, ts);
  } catch (e) {
    if (e instanceof CorosAuthError) {
      status = 'udløbet';
      error = 'Log ind på COROS igen.';
    } else if (!(e instanceof CorosBudgetError)) {
      console.error('coros:', (e as Error).message);
      error = 'COROS svarede ikke. Appen prøver igen senere.';
    }
  }
  if (!error && steps.failed.length) error = `Kunne ikke hente: ${steps.failed.join(', ')}.`;
  // key_id: er der logget ind igen undervejs, skal den nye forbindelse ikke arve den gamles udfald.
  await db
    .prepare('UPDATE coros_connections SET status = ?, last_success_at = COALESCE(?, last_success_at), last_complete_at = COALESCE(?, last_complete_at), last_error = ?, backfill_next = ?, locked_until = NULL WHERE athlete_id = ? AND key_id = ?')
    .bind(status, steps.ok ? ts : null, complete ? ts : null, error, next, athlete.id, row.key_id)
    .run();
  return corosConnection(db, athlete.id);
}

/** Cron (hver time, kl. 5–23 dansk tid): forbindelser, der ikke er hentet i 3 timer eller mangler historik. */
export async function syncDueConnections(env: CorosEnv, opts: { fetcher?: typeof fetch; now?: Date } = {}): Promise<{ hentet: number }> {
  const now = opts.now ?? new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Copenhagen', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < 5) return { hentet: 0 };
  // Én pr. kørsel, den der har ventet længst: så holder hver sig under loftet for kald.
  const due = await env.db
    .prepare(
      `SELECT c.athlete_id AS id, a.slug FROM coros_connections c JOIN athletes a ON a.id = c.athlete_id
       WHERE c.status = 'aktiv' AND (c.last_attempt_at IS NULL OR c.last_attempt_at < ? OR (c.backfill_next >= c.backfill_from AND c.last_error IS NULL))
       ORDER BY COALESCE(c.last_attempt_at, '') LIMIT 1`,
    )
    .bind(new Date(now.getTime() - CRON_EVERY_MS).toISOString())
    .first<Athlete>();
  if (!due) return { hentet: 0 };
  await syncCoros(env, due, { fetcher: opts.fetcher, now });
  return { hentet: 1 };
}

// ─── Aktiviteter til appen ──────────────────────────────────────────────────

interface ActivityRow {
  label_id: string; sport_type: number; name: string; date: string; started_at: string | null; ended_at: string | null; duration_sec: number | null; distance_m: number | null;
  avg_hr: number | null; max_hr: number | null; cadence: number | null; elev_gain_m: number | null; calories: number | null; laps_json: string | null; hr_json: string | null;
  details_at: string | null; workout_uuid: string | null;
}

const toActivity = (r: ActivityRow): CorosActivity => ({
  id: r.label_id,
  sportType: r.sport_type,
  name: r.name,
  date: r.date,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  durationSec: r.duration_sec,
  distanceM: r.distance_m,
  avgHr: r.avg_hr,
  maxHr: r.max_hr,
  cadence: r.cadence,
  elevGainM: r.elev_gain_m,
  calories: r.calories,
  laps: r.laps_json ? JSON.parse(r.laps_json) : [],
  hr: r.hr_json ? JSON.parse(r.hr_json) : [],
  detailed: r.details_at != null,
  workoutUuid: r.workout_uuid,
});

const ACTIVITY_SQL = `SELECT a.*, w.uuid AS workout_uuid FROM coros_activities a
  LEFT JOIN workouts w ON w.athlete_id = a.athlete_id AND w.coros_activity_id = a.label_id AND w.deleted_at IS NULL
  WHERE a.athlete_id = ?`;

/** Aktiviteterne på én dag, eller de nyeste. */
export async function listActivities(db: D1Database, athleteId: number, filter: { date?: string; limit?: number } = {}): Promise<CorosActivity[]> {
  const order = 'ORDER BY a.date DESC, a.started_at DESC LIMIT ?';
  const limit = filter.limit ?? 20;
  const query = filter.date ? db.prepare(`${ACTIVITY_SQL} AND a.date = ? ${order}`).bind(athleteId, filter.date, limit) : db.prepare(`${ACTIVITY_SQL} ${order}`).bind(athleteId, limit);
  return (await query.all<ActivityRow>()).results.map(toActivity);
}

/**
 * "Føj til loggen": et løb fra uret, der ikke er logget. Har planen et løb samme dag, der ikke er logget, knyttes det til
 * det. Samme aktivitet giver aldrig to løb, og er et løb i gang den dag, skal urets tal ind i det i stedet.
 */
export async function logActivity(db: D1Database, athleteId: number, id: string, now = new Date()): Promise<{ workoutUuid: string }> {
  const row = await db.prepare(`${ACTIVITY_SQL} AND a.label_id = ?`).bind(athleteId, id).first<ActivityRow>();
  if (!row) throw new NotFoundError('Aktiviteten findes ikke');
  if (activityKind(row.sport_type) !== 'løb') throw new ValidationError('Kun løb kan føjes til loggen herfra');
  if (!row.distance_m || !row.duration_sec || row.duration_sec < 60) throw new ValidationError('Løbet mangler distance eller tid');
  const existing = await findRunByCorosId(db, athleteId, row.label_id);
  if (existing) return { workoutUuid: existing.uuid };
  const started = (await listWorkouts(db, athleteId, { from: row.date, to: row.date, type: 'løb' })).some((w) => !w.finished_at && !w.skipped_at);
  if (started) throw new ConflictError('Du har allerede et løb i gang den dag. Åbn det, så udfylder uret tallene.');
  const values = watchValues({ distanceM: row.distance_m, durationSec: row.duration_sec, avgHr: row.avg_hr });
  const sessionId = await openRunSession(db, athleteId, row.date);
  const { workout } = await logRun(db, athleteId, { date: row.date, distanceKm: values.distance_km!, durationSec: row.duration_sec, avgHr: values.avg_hr, sessionId, corosActivityId: row.label_id }, now, 'app');
  return { workoutUuid: workout.uuid };
}
