// /api/a/:slug/coros: forbindelsen til COROS og det, uret har målt. En træner kan se data, men kun atleten selv kan
// forbinde, hente og afbryde. /api/coros/callback er adressen, COROS sender brugeren tilbage til efter login.
import { Hono } from 'hono';
import { z } from 'zod';
import { appOrigin, ownerOnly, sessionIdFrom } from '../auth';
import type { AppEnv } from '../env';
import { IsoDate } from '../../shared/plan.schema';
import { ValidationError } from '../services/errors';
import { CorosError } from '../services/coros/client';
import { disconnect, finishLogin, startLogin } from '../services/coros/oauth';
import { corosConnection, corosEnv, listActivities, logActivity, syncCoros } from '../services/coros/sync';
import { corosOverview } from '../services/goals/snapshots';
import { getSessionUser } from '../services/users';

const ActivityId = z.string().regex(/^\d{1,30}$/);

export const corosRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const [overview, forbindelse] = await Promise.all([corosOverview(c.env.DB, c.var.access.athleteId), corosConnection(c.env.DB, c.var.access.athleteId)]);
    return c.json({ ...overview, forbindelse });
  })
  .get('/activities', async (c) => {
    const date = c.req.query('date');
    if (date !== undefined && !IsoDate.safeParse(date).success) throw new ValidationError(`Ugyldig dato: ${date}`);
    return c.json(await listActivities(c.env.DB, c.var.access.athleteId, { date }));
  })
  .post('/activities/:id/log', async (c) => {
    const { athleteId } = ownerOnly(c);
    const id = ActivityId.safeParse(c.req.param('id'));
    if (!id.success) throw new ValidationError('Ugyldigt aktivitets-id');
    return c.json(await logActivity(c.env.DB, athleteId, id.data));
  })
  .post('/connect', async (c) => {
    const { athleteId, userId } = ownerOnly(c);
    corosEnv(c.env);
    try {
      return c.json({ url: await startLogin(c.env.DB, { athleteId, userId }, `${appOrigin(c.env, c.req.url)}/api/coros/callback`) });
    } catch (e) {
      if (!(e instanceof CorosError)) throw e;
      console.error('coros: login', e.message);
      return c.json({ error: 'COROS svarer ikke lige nu. Prøv igen om lidt.' }, 502);
    }
  })
  .post('/sync', async (c) => {
    const { athlete } = ownerOnly(c);
    return c.json(await syncCoros(corosEnv(c.env), athlete));
  })
  .delete('/connection', async (c) => {
    const { athleteId } = ownerOnly(c);
    await disconnect(corosEnv(c.env), athleteId);
    return c.json(await corosConnection(c.env.DB, athleteId));
  });

/** GET fra COROS' login. Svarer altid med en omdirigering til Datakilder, aldrig med fejlteksten fra adressen. */
export const corosCallback = new Hono<AppEnv>().get('/callback', async (c) => {
  const back = (result: 'ok' | 'afbrudt' | 'fejl' | 'login') => c.redirect(`/datakilder?coros=${result}`, 303);
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  const query = z.object({ state: z.string().min(20).max(200), code: z.string().min(1).max(4000) }).safeParse({ state: c.req.query('state'), code: c.req.query('code') });
  if (!query.success) return back(c.req.query('error') ? 'afbrudt' : 'fejl');
  const session = sessionIdFrom(c.req.raw);
  const user = session ? await getSessionUser(c.env.DB, session) : null;
  if (!user) return back('login');
  try {
    await finishLogin(corosEnv(c.env), { ...query.data, userId: user.id });
    return back('ok');
  } catch (e) {
    console.error('coros: callback', (e as Error).message);
    return back('fejl');
  }
});
