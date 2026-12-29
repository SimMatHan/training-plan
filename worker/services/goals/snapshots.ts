// Målinger fra COROS (direkte eller via Claudes gem_coros_data) og Withings. Kun metrikker der gemmes (shared/metrics.ts); beregnede
// metrikker (km pr. uge, e1RM, 7-dages snit …) gemmes aldrig. Idempotent: samme måling to gange giver ét punkt, fordi
// id'et er deterministisk (atlet, dato, metrik, kilde) og (athlete_id, date, metric_key, source) er UNIQUE.
// Rækkerne tjekkes enkeltvis, så én forkert række ikke afviser resten.
import { CorosInput, CorosRow, MAX_COROS_BYTES, snapshotProblem } from '../../../shared/goals.schema';
import { STORED_METRICS } from '../../../shared/metrics';
import { snapshotUuid } from '../../../shared/uuid';
import type { CorosOverview } from '../../../shared/goals';

export type { CorosOverview };
import { ValidationError } from '../errors';

export interface CorosSaveResult {
  nye: number;
  opdaterede: number;
  uaendrede: number;
  afviste: { raekke: number; dato?: string; metricKey?: string; grund: string }[];
  /** Nyeste dato blandt de gemte (nye eller opdaterede eller uændrede). */
  senest: string | null;
}

interface Existing {
  date: string;
  metric_key: string;
  value: number;
  meta_json: string | null;
  deleted_at: string | null;
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;
/** D1 tåler store batches, men en grænse holder hver transaktion lille. */
const BATCH = 100;

export const saveCorosData = (db: D1Database, athlete: { id: number; slug: string }, raw: unknown, today: string, now?: string) => saveMeasurements(db, athlete, raw, 'coros', today, now);

export async function saveMeasurements(
  db: D1Database,
  athlete: { id: number; slug: string },
  raw: unknown,
  source: 'coros' | 'withings',
  today: string,
  now = new Date().toISOString(),
): Promise<CorosSaveResult> {
  if (byteLength(JSON.stringify(raw ?? null)) > MAX_COROS_BYTES) throw new ValidationError(`Kaldet er større end ${MAX_COROS_BYTES / 1000} KB. Del det op`);
  const { maalinger } = CorosInput.parse(raw);

  const result: CorosSaveResult = { nye: 0, opdaterede: 0, uaendrede: 0, afviste: [], senest: null };
  const valid: (CorosRow & { metaJson: string | null })[] = [];
  const seen = new Set<string>();
  maalinger.forEach((r, i) => {
    const parsed = CorosRow.safeParse(r);
    if (!parsed.success) {
      const row = r as Partial<Record<string, unknown>> | null;
      result.afviste.push({
        raekke: i,
        ...(typeof row?.date === 'string' && { dato: row.date.slice(0, 10) }),
        ...(typeof row?.metricKey === 'string' && { metricKey: row.metricKey.slice(0, 100) }),
        grund: parsed.error.issues.map((x) => `${x.path.join('.') || '(række)'}: ${x.message}`).join('; '),
      });
      return;
    }
    const row = parsed.data;
    const reject = (grund: string) => result.afviste.push({ raekke: i, dato: row.date, metricKey: row.metricKey, grund });
    const problem = snapshotProblem(row, today);
    if (problem) return reject(problem);
    const key = `${row.date}|${row.metricKey}`;
    if (seen.has(key)) return reject('Samme metrik og dato står to gange i kaldet');
    seen.add(key);
    const metaJson = row.meta && Object.keys(row.meta).length ? JSON.stringify(row.meta) : null;
    if (metaJson && metaJson.length > 2000) return reject('meta er for stor (højst 2000 tegn)');
    valid.push({ ...row, metaJson });
  });
  if (!valid.length) return result;

  const dates = valid.map((r) => r.date).sort();
  const { results } = await db
    .prepare("SELECT date, metric_key, value, meta_json, deleted_at FROM metric_snapshots WHERE athlete_id = ? AND source = ? AND date >= ? AND date <= ?")
    .bind(athlete.id, source, dates[0], dates.at(-1))
    .all<Existing>();
  const existing = new Map(results.map((r) => [`${r.date}|${r.metric_key}`, r]));

  const statements: D1PreparedStatement[] = [];
  const upsert = db.prepare(
    `INSERT INTO metric_snapshots (uuid, athlete_id, date, metric_key, value, unit, source, meta_json, created_at, updated_at, deleted_at, server_updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
     ON CONFLICT (athlete_id, date, metric_key, source) DO UPDATE SET
       value = excluded.value, unit = excluded.unit, meta_json = excluded.meta_json, updated_at = excluded.updated_at,
       deleted_at = NULL, server_updated_at = excluded.server_updated_at`,
  );
  for (const r of valid) {
    const prev = existing.get(`${r.date}|${r.metricKey}`);
    if (prev && !prev.deleted_at && prev.value === r.value && prev.meta_json === r.metaJson) result.uaendrede++;
    else {
      if (prev) result.opdaterede++;
      else result.nye++;
      const uuid = await snapshotUuid(athlete.slug, r.date, r.metricKey, source);
      statements.push(upsert.bind(uuid, athlete.id, r.date, r.metricKey, r.value, r.unit, source, r.metaJson, now, now, now));
    }
    if (!result.senest || r.date > result.senest) result.senest = r.date;
  }
  for (let i = 0; i < statements.length; i += BATCH) await db.batch(statements.slice(i, i + BATCH));
  return result;
}

/** Nyeste dato med en måling fra COROS, eller null. Claude henter fra dagen efter (hent_status.corosSenest). */
export async function corosLatest(db: D1Database, athleteId: number): Promise<string | null> {
  return db
    .prepare("SELECT MAX(date) AS d FROM metric_snapshots WHERE athlete_id = ? AND source = 'coros' AND deleted_at IS NULL")
    .bind(athleteId)
    .first<string | null>('d');
}


/** Indstillinger → COROS: seneste værdi pr. metrik og antal løb fra uret. */
export async function corosOverview(db: D1Database, athleteId: number): Promise<CorosOverview> {
  const [latest, runs] = await Promise.all([
    db
      .prepare(
        `SELECT s.metric_key, s.date, s.value, s.source FROM metric_snapshots s
         JOIN (SELECT metric_key, source, MAX(date) AS d FROM metric_snapshots WHERE athlete_id = ? AND deleted_at IS NULL GROUP BY metric_key, source) m
           ON m.metric_key = s.metric_key AND m.source = s.source AND m.d = s.date
         WHERE s.athlete_id = ? AND s.deleted_at IS NULL`,
      )
      .bind(athleteId, athleteId)
      .all<{ metric_key: string; date: string; value: number; source: string }>(),
    db
      .prepare('SELECT COUNT(*) AS n, MAX(date) AS d FROM workouts WHERE athlete_id = ? AND coros_activity_id IS NOT NULL AND deleted_at IS NULL')
      .bind(athleteId)
      .first<{ n: number; d: string | null }>(),
  ]);
  const order = new Map(STORED_METRICS.map((m, i) => [m.key, i]));
  const metrikker = latest.results
    .map((r) => ({ metricKey: r.metric_key, dato: r.date, vaerdi: r.value, kilde: r.source }))
    .sort((a, b) => (order.get(a.metricKey) ?? 99) - (order.get(b.metricKey) ?? 99) || a.kilde.localeCompare(b.kilde));
  const coros = metrikker.filter((m) => m.kilde === 'coros').map((m) => m.dato).sort();
  return { corosSenest: coros.at(-1) ?? null, metrikker, loebFraUret: { antal: runs?.n ?? 0, senest: runs?.d ?? null } };
}
