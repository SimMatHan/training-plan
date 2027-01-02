// Mål, milepæle og målinger læst fra D1, og reglerne for dem der kommer fra appen via sync.
// Alt er pr. atlet: hver forespørgsel har athlete_id = ?, og en henvisning (parent_uuid, goal_uuid) skal pege på
// atletens egne poster.
import type { Goal, GoalMilestone, MetricSnapshot } from '../../../shared/goals';
import { parseMetricKey } from '../../../shared/metrics';
import { snapshotUuid } from '../../../shared/uuid';
import { ValidationError } from '../errors';
import { readTable } from '../history';
import { knownExercises } from '../proposals';

/** Ikke-slettede mål, nyeste måldato sidst. */
export async function listGoals(db: D1Database, athleteId: number, opts: { includeDeleted?: boolean } = {}): Promise<Goal[]> {
  const rows = (await readTable(db, athleteId, 'goals', opts.includeDeleted ? '' : 'deleted_at IS NULL')) as Goal[];
  return rows.sort((a, b) => a.target_date.localeCompare(b.target_date) || a.priority.localeCompare(b.priority) || a.created_at.localeCompare(b.created_at));
}

export async function listMilestones(db: D1Database, athleteId: number, opts: { includeDeleted?: boolean } = {}): Promise<GoalMilestone[]> {
  const rows = (await readTable(db, athleteId, 'goal_milestones', opts.includeDeleted ? '' : 'deleted_at IS NULL')) as GoalMilestone[];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
}

export async function listSnapshots(db: D1Database, athleteId: number, metricKey?: string): Promise<MetricSnapshot[]> {
  const rows = (await (metricKey
    ? readTable(db, athleteId, 'metric_snapshots', 'deleted_at IS NULL AND metric_key = ?', metricKey)
    : readTable(db, athleteId, 'metric_snapshots', 'deleted_at IS NULL'))) as MetricSnapshot[];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source));
}

type Row = Record<string, unknown>;

/** En metrik med en monitor eller en mobilitetstest som parameter skal pege på atletens egen. */
export async function checkMetricParams(db: D1Database, athleteId: number, keys: (string | null | undefined)[]): Promise<void> {
  for (const key of new Set(keys)) {
    if (!key) continue;
    const m = parseMetricKey(key);
    if (!m || (m.def.param !== 'monitor' && m.def.param !== 'mobilityTest')) continue;
    const table = m.def.param === 'monitor' ? 'monitors' : 'mobility_tests';
    if (!(await db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND athlete_id = ?`).bind(m.param, athleteId).first()))
      throw new ValidationError(`Ukendt ${m.def.param === 'monitor' ? 'monitor' : 'mobilitetstest'} i ${key}`);
  }
}

/**
 * Tjekker mål, milepæle og målinger fra appen (sync push) mod atletens øvrige data, før noget gemmes:
 *  - en manuel måling har det deterministiske uuid (shared/uuid.ts), og målinger fra COROS og Withings gemmes kun af serveren
 *  - et styrkemåls øvelse har atleten brugt (i en planversion eller i loggen)
 *  - parent_uuid og goal_uuid peger på atletens egne mål (i D1 eller i samme push)
 *  - en metrik med monitor eller test som parameter peger på atletens egen
 *  - et aktivt mål uden tal har mindst ét procesmål
 */
export async function checkGoalPush(
  db: D1Database,
  athlete: { id: number; slug: string },
  rows: { goals: Row[]; goal_milestones: Row[]; metric_snapshots: Row[] },
): Promise<void> {
  for (const s of rows.metric_snapshots) {
    if (s.source !== 'manuel') throw new ValidationError('Målinger fra COROS og Withings gemmes af serveren, ikke fra appen');
    const expected = await snapshotUuid(athlete.slug, s.date as string, s.metric_key as string, 'manuel');
    if (s.uuid !== expected) throw new ValidationError(`Målingen ${s.metric_key} ${s.date} har et forkert id`);
  }
  if (!rows.goals.length && !rows.goal_milestones.length) return;

  const existing = await listGoals(db, athlete.id, { includeDeleted: true });
  const own = new Set(existing.map((g) => g.uuid));
  const inBatch = new Set(rows.goals.map((g) => g.uuid as string));
  // Et mål i samme push er kun atletens eget, hvis uuid'et ikke allerede tilhører en anden atlet (sync overskriver det aldrig).
  const isOwnGoal = async (uuid: string) => own.has(uuid) || (inBatch.has(uuid) && !(await db.prepare('SELECT 1 FROM goals WHERE uuid = ?').bind(uuid).first()));
  const byUuid = new Map<string, Row>(existing.map((g) => [g.uuid, g as unknown as Row]));
  for (const g of rows.goals) if (await isOwnGoal(g.uuid as string)) byUuid.set(g.uuid as string, { ...byUuid.get(g.uuid as string), ...g });

  const exercises = rows.goals.some((g) => g.exercise_id) ? await knownExercises(db, athlete.id) : null;
  for (const g of rows.goals) {
    if (g.exercise_id && !exercises!.has(g.exercise_id as string)) throw new ValidationError(`Ukendt øvelse: ${g.exercise_id}`);
    if (g.parent_uuid && !(await isOwnGoal(g.parent_uuid as string))) throw new ValidationError(`Ukendt mål: ${g.parent_uuid}`);
  }
  await checkMetricParams(db, athlete.id, rows.goals.map((g) => g.metric_key as string | null));
  for (const m of rows.goal_milestones)
    if (m.goal_uuid && !(await isOwnGoal(m.goal_uuid as string))) throw new ValidationError(`Ukendt mål: ${m.goal_uuid}`);

  const live = [...byUuid.values()].filter((g) => !g.deleted_at);
  for (const g of rows.goals) {
    if (g.deleted_at || g.status !== 'aktiv' || g.metric_key !== null) continue;
    if (!live.some((c) => c.parent_uuid === g.uuid && c.kind === 'proces'))
      throw new ValidationError(`"${g.title}" har intet tal: tilføj et procesmål (fx smertefri (grøn) i 85 % af sessionerne)`);
  }
}
