// Sync mellem klientens IndexedDB og D1.
//   push: klienten sender hele poster; last-write-wins pr. post på updated_at.
//   pull: serveren sender alle poster ændret siden en cursor (server_updated_at).
// Fase 5: alt er pr. atlet. Hver post gemmes med athlete_id fra ruten (aldrig fra klienten), og en
// eksisterende post med samme uuid men en anden atlet overskrives aldrig.
import { z } from 'zod';
import { IsoTimestamp, SyncTables, type SyncTable } from '../../shared/records.schema';
import { getAthlete } from './athletes';
import { ValidationError } from './errors';
import { checkGoalPush } from './goals/records';

export const TABLES = Object.keys(SyncTables) as SyncTable[];

const BOOLEAN_COLUMNS: Partial<Record<SyncTable, string[]>> = {
  set_logs: ['done'],
  mobility_checks: ['done'],
  mobility_round_checks: ['done'],
};

const columnsOf = (table: SyncTable) => Object.keys(SyncTables[table].shape);

/** Kolonner Worker'en ejer: værdien fra appen ignoreres, og den gemte bevares (fx løbets COROS-aktivitet). */
const SERVER_OWNED: Partial<Record<SyncTable, string[]>> = { workouts: ['coros_activity_id'] };
const GOAL_TABLES = ['goals', 'goal_milestones', 'metric_snapshots'] as const;

export const PushBody = z.object({
  changes: z.partialRecord(z.enum(TABLES as [SyncTable, ...SyncTable[]]), z.array(z.unknown()).max(2000)),
});
export type PushBody = z.infer<typeof PushBody>;

export type SyncRecord = Record<string, unknown> & { uuid: string; updated_at: string };
export type Changes = Partial<Record<SyncTable, SyncRecord[]>>;

const toDb = (v: unknown) => (typeof v === 'boolean' ? (v ? 1 : 0) : (v ?? null));

/** Id'erne (monitors eller mobilitetstests) skal tilhøre atleten. */
async function assertOwnIds(db: D1Database, athleteId: number, table: 'monitors' | 'mobility_tests', ids: Set<number>, what: string) {
  if (!ids.size) return;
  const { results } = await db.prepare(`SELECT id FROM ${table} WHERE athlete_id = ?`).bind(athleteId).all<{ id: number }>();
  const own = new Set(results.map((r) => r.id));
  for (const id of ids) if (!own.has(id)) throw new ValidationError(`Ukendt ${what}: ${id}`);
}

/**
 * Gemmer poster for en atlet. En post overskrives kun hvis den indkomne updated_at er nyere,
 * så gentagne push er idempotente og en gammel enhed ikke overskriver nyere data.
 */
export async function pushChanges(
  db: D1Database,
  athleteId: number,
  changes: Partial<Record<SyncTable, unknown[]>>,
  now = new Date().toISOString(),
  /** Kun Worker'ens egne kald (fx log_lob): de kolonner Worker'en ejer, gemmes også. */
  opts: { trusted?: boolean } = {},
) {
  const statements: D1PreparedStatement[] = [];
  /** Posten bag hver sætning, i samme rækkefølge. */
  const sent: { table: SyncTable; uuid: string }[] = [];
  const monitorIds = new Set<number>();
  const testIds = new Set<number>();
  const goalRows = { goals: [], goal_milestones: [], metric_snapshots: [] } as Record<(typeof GOAL_TABLES)[number], Record<string, unknown>[]>;
  for (const table of TABLES) {
    const rows = changes[table];
    if (!rows?.length) continue;
    const schema = SyncTables[table];
    const cols = columnsOf(table);
    const serverOwned = opts.trusted ? [] : (SERVER_OWNED[table] ?? []);
    const updates = cols.filter((c) => c !== 'uuid').map((c) => (serverOwned.includes(c) ? `${c} = ${table}.${c}` : `${c} = excluded.${c}`));
    const sql =
      `INSERT INTO ${table} (${cols.join(', ')}, athlete_id, server_updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?) ` +
      `ON CONFLICT (uuid) DO UPDATE SET ${updates.join(', ')}, server_updated_at = excluded.server_updated_at ` +
      `WHERE excluded.updated_at > ${table}.updated_at AND ${table}.athlete_id = excluded.athlete_id`;
    for (const raw of rows) {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new ValidationError(`Ugyldig post i ${table}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      const row = parsed.data as Record<string, unknown>;
      if (table === 'pain_scores') monitorIds.add(row.monitor_id as number);
      if (table === 'mobility_measurements') testIds.add(row.test_id as number);
      if ((GOAL_TABLES as readonly string[]).includes(table)) goalRows[table as (typeof GOAL_TABLES)[number]].push(row);
      statements.push(db.prepare(sql).bind(...cols.map((c) => (serverOwned.includes(c) ? null : toDb(row[c]))), athleteId, now));
      sent.push({ table, uuid: row.uuid as string });
    }
  }
  await assertOwnIds(db, athleteId, 'monitors', monitorIds, 'monitor');
  await assertOwnIds(db, athleteId, 'mobility_tests', testIds, 'mobilitetstest');
  if (GOAL_TABLES.some((t) => goalRows[t].length)) await checkGoalPush(db, await getAthlete(db, athleteId), goalRows);
  const results = statements.length ? await db.batch(statements) : [];
  // En post, der intet ændrede, er enten ældre end serverens (fint) eller har et uuid, der tilhører en anden atlet.
  // Den sidste meldes tilbage, så appen beholder den i stedet for at tro, at den er gemt.
  const rejected = await foreignRecords(
    db,
    athleteId,
    sent.filter((_, i) => results[i].meta.changes === 0),
  );
  return { received: sent.length - rejected.length, rejected, serverTime: now };
}

/** De poster, hvis uuid allerede bruges af en anden atlet. D1 tillader 100 parametre pr. kald. */
async function foreignRecords(db: D1Database, athleteId: number, records: { table: SyncTable; uuid: string }[]) {
  const foreign: { table: SyncTable; uuid: string }[] = [];
  for (const table of TABLES) {
    const uuids = records.filter((r) => r.table === table).map((r) => r.uuid);
    for (let i = 0; i < uuids.length; i += 90) {
      const chunk = uuids.slice(i, i + 90);
      const { results } = await db
        .prepare(`SELECT uuid FROM ${table} WHERE athlete_id <> ? AND uuid IN (${chunk.map(() => '?').join(', ')})`)
        .bind(athleteId, ...chunk)
        .all<{ uuid: string }>();
      foreign.push(...results.map((r) => ({ table, uuid: r.uuid })));
    }
  }
  return foreign;
}

/** Hvor langt tilbage cursoren altid holdes, så samtidige skrivninger i samme millisekund ikke tabes. */
const CURSOR_LAG_MS = 2000;

/** Atletens poster ændret efter `since` (null = alt). Slettede poster (tombstones) kommer med. */
export async function pullChanges(db: D1Database, athleteId: number, since: string | null, now = new Date()) {
  if (since !== null && !IsoTimestamp.safeParse(since).success) throw new ValidationError(`Ugyldig cursor: ${since}`);
  const changes: Changes = {};
  let max = since ?? '';
  for (const table of TABLES) {
    const cols = columnsOf(table);
    const { results } = await db
      .prepare(`SELECT ${cols.join(', ')}, server_updated_at FROM ${table} WHERE athlete_id = ? AND server_updated_at > ? ORDER BY server_updated_at`)
      .bind(athleteId, since ?? '')
      .all<Record<string, unknown>>();
    if (!results.length) continue;
    const bools = BOOLEAN_COLUMNS[table] ?? [];
    changes[table] = results.map(({ server_updated_at, ...row }) => {
      if ((server_updated_at as string) > max) max = server_updated_at as string;
      for (const b of bools) row[b] = row[b] === 1;
      return row as SyncRecord;
    });
  }
  // Nyeste poster hentes igen næste gang (idempotent), så intet tabes på grænsen.
  const lagged = new Date(now.getTime() - CURSOR_LAG_MS).toISOString();
  const cursor = max === '' ? null : max > lagged ? lagged : max;
  return { changes, cursor };
}
