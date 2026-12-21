// Mål og fremdrift samlet til API og MCP. Selve beregningerne er rene funktioner i shared/progress.ts (som appen også
// bruger offline); her hentes data fra D1 for én atlet. Alt er pr. atlet.
import { chartsData, type ChartsData } from '../../../shared/charts';
import { parseMetricKey } from '../../../shared/metrics';
import { goalDetail, goalOverview, metricSeries, planBlocks, type GoalDetail, type GoalOverview, type MetricSeries, type PlanBlock, type Timeline } from '../../../shared/progress';
import { planEndDate } from '../../../shared/resolve';
import { getAthlete } from '../athletes';
import { NotFoundError, ValidationError } from '../errors';
import { getPlanVersion, listPlanVersions } from '../plan';
import { loadProgressData } from './data';
import { listGoals, listMilestones } from './records';

export { loadProgressData } from './data';
export type { Timeline };

export async function getGoalOverview(db: D1Database, athleteId: number, today: string): Promise<GoalOverview> {
  return goalOverview(await loadProgressData(db, athleteId, today));
}

export async function getGoalDetail(db: D1Database, athleteId: number, uuid: string, today: string): Promise<GoalDetail> {
  const detail = goalDetail(await loadProgressData(db, athleteId, today), uuid);
  if (!detail) throw new NotFoundError('Målet findes ikke');
  return detail;
}

/** Alle graferne i Mål på én gang (samme beregning som appen laver offline). */
export async function getCharts(db: D1Database, athleteId: number, today: string): Promise<ChartsData> {
  const [data, athlete] = await Promise.all([loadProgressData(db, athleteId, today), getAthlete(db, athleteId)]);
  return chartsData(data, athlete.threshold_hr ?? null);
}

export interface MetricView extends MetricSeries {
  /** Kun tærskelpuls: tærskelpulsen i profilen (hent_profil), så en uoverensstemmelse kan vises. */
  profileThresholdHr?: number | null;
}

/** En metriks serie i et datointerval (begge med). */
export async function getMetricSeries(db: D1Database, athleteId: number, key: string, today: string, range: { from?: string; to?: string } = {}): Promise<MetricView> {
  if (!parseMetricKey(key)) throw new ValidationError(`Ukendt metrik: ${key}. Brug list_metrikker`);
  const series = metricSeries(await loadProgressData(db, athleteId, today), key);
  const inRange = (d: string) => (!range.from || d >= range.from) && (!range.to || d <= range.to);
  const view: MetricView = { ...series, points: series.points.filter((p) => inRange(p.date)), conflicts: series.conflicts.filter((c) => inRange(c.date)) };
  if (key === 'taerskelpuls') view.profileThresholdHr = (await getAthlete(db, athleteId)).threshold_hr ?? null;
  return view;
}

/** Træningsblokke fra planversionerne (versioner med samme titel og start er én blok). */
export async function listPlanBlocks(db: D1Database, athleteId: number): Promise<PlanBlock[]> {
  const versions = await listPlanVersions(db, athleteId);
  const { results } = await db.prepare('SELECT version, goal_uuid FROM plan_versions WHERE athlete_id = ?').bind(athleteId).all<{ version: number; goal_uuid: string | null }>();
  const goalOf = new Map(results.map((r) => [r.version, r.goal_uuid]));
  const out = [];
  for (const v of versions) {
    const { plan } = await getPlanVersion(db, athleteId, v.version);
    if (!plan.weeks.length) continue;
    const start = plan.weeks.reduce((a, b) => (b.startDate < a.startDate ? b : a)).startDate;
    out.push({ version: v.version, title: plan.title, start, end: planEndDate(plan), goalUuid: goalOf.get(v.version) ?? null, active: v.is_active });
  }
  return planBlocks(out);
}

/** Tidslinjen: blokke, mål og milepæle der overlapper [from, to]. */
export async function getTimeline(db: D1Database, athleteId: number, from: string, to: string): Promise<Timeline> {
  if (from > to) throw new ValidationError('from ligger efter to');
  const [blocks, goals, milestones] = await Promise.all([listPlanBlocks(db, athleteId), listGoals(db, athleteId), listMilestones(db, athleteId)]);
  return {
    from,
    to,
    blocks: blocks.filter((b) => b.end >= from && b.start <= to),
    goals: goals.filter((g) => g.target_date >= from && g.target_date <= to),
    milestones: milestones.filter((m) => (m.end_date ?? m.date) >= from && m.date <= to),
  };
}
