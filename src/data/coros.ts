// COROS i appen: forbindelsens tilstand og aktiviteterne fra API'et (med lokal kopi, så kortene også virker offline).
// Målingerne selv kommer med synkroniseringen (metric_snapshots). Er der gået noget tid, beder appen serveren hente.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import type { CorosActivity, CorosConnection } from '../../shared/coros';
import { athleteApi, OfflineError } from '../lib/api';
import { db } from './db';
import { useCorosOverview, useRemote } from './goals';
import { usePlan } from './plan';
import { runSync } from './sync';

const AUTO_AFTER_MS = 30 * 60_000;
/** Historikken hentes i bidder; så mange ad gangen, mens appen er åben. */
const MAX_ROUNDS = 5;

let running = false;
let lastAuto = 0;

export function useCoros(slug: string) {
  const overview = useCorosOverview(slug);
  const activities = useRemote<CorosActivity[]>(slug, '/coros/activities');
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string>();
  const connection = overview.value?.forbindelse;
  const reload = useCallback(() => {
    overview.reload();
    activities.reload();
  }, [overview.reload, activities.reload]);

  const sync = useCallback(async () => {
    if (running) return;
    running = true;
    setSyncing(true);
    setError(undefined);
    try {
      for (let i = 0; i < MAX_ROUNDS; i++) {
        const c = await athleteApi<CorosConnection>(slug, '/coros/sync', { method: 'POST' });
        await runSync();
        reload();
        if (c.status !== 'aktiv' || !c.backfill || c.lastError) break;
      }
    } catch (e) {
      setError(e instanceof OfflineError ? 'Ingen forbindelse.' : (e as Error).message);
    } finally {
      running = false;
      setSyncing(false);
    }
  }, [slug, reload]);

  const due = connection?.status === 'aktiv' && !overview.offline && (!connection.lastAttempt || Date.now() - Date.parse(connection.lastAttempt) > AUTO_AFTER_MS || (!!connection.backfill && !connection.lastError));
  useEffect(() => {
    // Højst ét automatisk forsøg i minuttet, også når man skifter frem og tilbage mellem sider.
    if (!due || Date.now() - lastAuto < 60_000) return;
    lastAuto = Date.now();
    void sync();
  }, [due, sync]);

  return { overview: overview.value, connection, activities: activities.value, offline: overview.offline, loadError: overview.error, syncing, error, sync, reload };
}
export type CorosState = ReturnType<typeof useCoros>;

/** Aktiviteterne fra uret på én dag (dagssiden). */
export const useDayActivities = (slug: string, date: string) => useRemote<CorosActivity[]>(slug, `/coros/activities?date=${date}`).value;

/** Tærskelpulsen til pulszonerne: profilens, ellers den seneste måling. Null, når ingen af dem findes. */
export function useThresholdHr(): number | null {
  const own = usePlan().profile?.athlete.thresholdHr;
  const measured = useLiveQuery(async () => {
    const rows = (await db.metric_snapshots.where('metric_key').equals('taerskelpuls').toArray()).filter((r) => !r.deleted_at);
    return rows.sort((a, b) => b.date.localeCompare(a.date))[0]?.value ?? null;
  }, []);
  return own ?? measured ?? null;
}

/** Sender brugeren til COROS' login. Efter login kommer man tilbage til Datakilder. */
export async function connectCoros(slug: string) {
  const { url } = await athleteApi<{ url: string }>(slug, '/coros/connect', { method: 'POST' });
  location.assign(url);
}

export const disconnectCoros = (slug: string) => athleteApi<CorosConnection>(slug, '/coros/connection', { method: 'DELETE' });

export async function logCorosActivity(slug: string, id: string) {
  const r = await athleteApi<{ workoutUuid: string }>(slug, `/coros/activities/${id}/log`, { method: 'POST' });
  await runSync();
  return r;
}
