// /api/a/:slug/goals, /metrics, /coros og /goal-proposals. Træneren kan se alt; mål ændres kun af atleten selv (via
// sync, som kræver ejer) eller som Claudes forslag, som kun atleten kan godkende og afvise.
import { Hono } from 'hono';
import { z } from 'zod';
import { ownerOnly } from '../auth';
import type { AppEnv } from '../env';
import { IsoDate } from '../../shared/plan.schema';
import { GOAL_PROPOSAL_STATUSES } from '../../shared/goals';
import { addDays, mondayOf } from '../../shared/progress';
import { todayInCopenhagen } from '../services/clock';
import { ValidationError } from '../services/errors';
import { getCharts, getGoalDetail, getGoalOverview, getMetricSeries, getTimeline } from '../services/goals';
import { approveGoalProposal, getGoalProposal, listGoalProposals, rejectGoalProposal } from '../services/goals/proposals';
import { corosOverview } from '../services/goals/snapshots';

const uuid = (s: string, what: string) => {
  const r = z.uuid().safeParse(s);
  if (!r.success) throw new ValidationError(`Ugyldigt ${what}: ${s}`);
  return r.data;
};
const date = (s: string | undefined, what: string) => {
  if (s === undefined) return undefined;
  const r = IsoDate.safeParse(s);
  if (!r.success) throw new ValidationError(`Ugyldig ${what}: ${s}`);
  return r.data;
};

export const goalRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await getGoalOverview(c.env.DB, c.var.access.athleteId, todayInCopenhagen())))
  // Standard: 4 uger tilbage og 16 frem fra denne uges mandag (mindst 12 frem, som tidslinjen kræver).
  .get('/timeline', async (c) => {
    const monday = mondayOf(todayInCopenhagen());
    const from = date(c.req.query('from'), 'fra-dato') ?? addDays(monday, -28);
    const to = date(c.req.query('to'), 'til-dato') ?? addDays(monday, 7 * 16 - 1);
    return c.json(await getTimeline(c.env.DB, c.var.access.athleteId, from, to));
  })
  .get('/charts', async (c) => c.json(await getCharts(c.env.DB, c.var.access.athleteId, todayInCopenhagen())))
  .get('/:id', async (c) => c.json(await getGoalDetail(c.env.DB, c.var.access.athleteId, uuid(c.req.param('id'), 'mål-id'), todayInCopenhagen())));

export const metricRoutes = new Hono<AppEnv>().get('/:key', async (c) =>
  c.json(
    await getMetricSeries(c.env.DB, c.var.access.athleteId, c.req.param('key'), todayInCopenhagen(), {
      from: date(c.req.query('from'), 'fra-dato'),
      to: date(c.req.query('to'), 'til-dato'),
    }),
  ),
);

export const corosRoutes = new Hono<AppEnv>().get('/', async (c) => c.json(await corosOverview(c.env.DB, c.var.access.athleteId)));

export const goalProposalRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const status = c.req.query('status');
    const parsed = status ? z.enum(GOAL_PROPOSAL_STATUSES).safeParse(status) : undefined;
    if (parsed && !parsed.success) throw new ValidationError(`Ugyldig status: ${status}`);
    return c.json(await listGoalProposals(c.env.DB, c.var.access.athleteId, { status: parsed?.data }));
  })
  .get('/charts', async (c) => c.json(await getCharts(c.env.DB, c.var.access.athleteId, todayInCopenhagen())))
  .get('/:id', async (c) => c.json(await getGoalProposal(c.env.DB, c.var.access.athleteId, uuid(c.req.param('id'), 'forslags-id'))))
  .post('/:id/approve', async (c) =>
    c.json(await approveGoalProposal(c.env.DB, ownerOnly(c).athleteId, uuid(c.req.param('id'), 'forslags-id'), todayInCopenhagen())),
  )
  .post('/:id/reject', async (c) => c.json(await rejectGoalProposal(c.env.DB, ownerOnly(c).athleteId, uuid(c.req.param('id'), 'forslags-id'))));
