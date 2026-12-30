// /api/a/:slug/withings: forbindelsen til Withings (vægten). En træner kan se tilstanden, men kun atleten selv kan
// forbinde, hente og afbryde. /api/withings/callback er adressen, Withings sender brugeren tilbage til efter login.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { WithingsState } from '../../shared/withings';
import { appOrigin, ownerOnly, sessionIdFrom } from '../auth';
import type { AppEnv } from '../env';
import { ValidationError } from '../services/errors';
import { getSessionUser } from '../services/users';
import { disconnect, finishLogin, startLogin, syncWithings, withingsConnection, withingsEnv } from '../services/withings/sync';

const callbackUrl = (c: Context<AppEnv>) => `${appOrigin(c.env, c.req.url)}/api/withings/callback`;

async function state(c: Context<AppEnv>): Promise<WithingsState> {
  const ready = !!withingsEnv(c.env);
  return { ...(await withingsConnection(c.env.DB, c.var.access.athleteId)), ready, callbackUrl: ready ? null : callbackUrl(c) };
}

function requireEnv(c: Context<AppEnv>) {
  const env = withingsEnv(c.env);
  if (!env) throw new ValidationError('Serveren er ikke sat op til Withings endnu (WITHINGS_CLIENT_ID og WITHINGS_CLIENT_SECRET)');
  return env;
}

export const withingsRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await state(c)))
  .post('/connect', async (c) => {
    const { athleteId, userId } = ownerOnly(c);
    return c.json({ url: await startLogin(requireEnv(c), { athleteId, userId }, callbackUrl(c)) });
  })
  .post('/sync', async (c) => {
    const { athlete } = ownerOnly(c);
    await syncWithings(requireEnv(c), athlete);
    return c.json(await state(c));
  })
  .delete('/connection', async (c) => {
    const { athleteId } = ownerOnly(c);
    await disconnect(c.env.DB, c.env.OAUTH_KV, athleteId);
    return c.json(await state(c));
  });

/** GET fra Withings' login. Svarer med en omdirigering til Datakilder, aldrig med fejlteksten fra adressen. */
export const withingsCallback = new Hono<AppEnv>().get('/callback', async (c) => {
  const back = (result: 'ok' | 'afbrudt' | 'fejl' | 'login') => c.redirect(`/datakilder?withings=${result}`, 303);
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  // Uden parametre er det ikke et login, men et tjek af, at adressen findes (fx når appen oprettes hos Withings).
  if (!Object.keys(c.req.query()).length) return c.text('Træningsnav');
  const query = z.object({ state: z.string().min(20).max(200), code: z.string().min(1).max(4000) }).safeParse({ state: c.req.query('state'), code: c.req.query('code') });
  if (!query.success) return back(c.req.query('error') ? 'afbrudt' : 'fejl');
  const session = sessionIdFrom(c.req.raw);
  const user = session ? await getSessionUser(c.env.DB, session) : null;
  if (!user) return back('login');
  try {
    await finishLogin(requireEnv(c), { ...query.data, userId: user.id });
    return back('ok');
  } catch (e) {
    console.error('withings: callback', (e as Error).message);
    return back('fejl');
  }
});
