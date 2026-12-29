// Withings i appen: forbindelsens tilstand, login og hentning. Målingerne selv kommer med synkroniseringen
// (metric_snapshots). Er der gået lidt tid, når appen åbnes eller hentes frem igen, beder den serveren hente.
import { useCallback, useEffect, useState } from 'react';
import type { WithingsState } from '../../shared/withings';
import { athleteApi, OfflineError } from '../lib/api';
import { useRemote } from './goals';
import { runSync } from './sync';

const AUTO_AFTER_MS = 10 * 60_000;

let running = false;
let lastAuto = 0;

export function useWithings(slug: string) {
  const remote = useRemote<WithingsState>(slug, '/withings');
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string>();
  const { value: connection, offline, reload } = remote;

  const sync = useCallback(async () => {
    if (running) return;
    running = true;
    setSyncing(true);
    setError(undefined);
    try {
      await athleteApi<WithingsState>(slug, '/withings/sync', { method: 'POST' });
      await runSync();
      reload();
    } catch (e) {
      setError(e instanceof OfflineError ? 'Ingen forbindelse.' : (e as Error).message);
    } finally {
      running = false;
      setSyncing(false);
    }
  }, [slug, reload]);

  // Appen ligger ofte åben i baggrunden; efter en vejning skal tallet komme, når den hentes frem.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const due = !!connection?.ready && connection.status === 'aktiv' && !offline && (!connection.lastAttempt || Date.now() - Date.parse(connection.lastAttempt) > AUTO_AFTER_MS);
  useEffect(() => {
    // Højst ét automatisk forsøg i minuttet, også når man skifter frem og tilbage mellem sider.
    if (!due || Date.now() - lastAuto < 60_000) return;
    lastAuto = Date.now();
    void sync();
  }, [due, sync]);

  return { connection, offline, loadError: remote.error, syncing, error, sync, reload };
}
export type WithingsData = ReturnType<typeof useWithings>;

/** Sender brugeren til Withings' login. Efter login kommer man tilbage til Datakilder. */
export async function connectWithings(slug: string) {
  const { url } = await athleteApi<{ url: string }>(slug, '/withings/connect', { method: 'POST' });
  location.assign(url);
}

export const disconnectWithings = (slug: string) => athleteApi<WithingsState>(slug, '/withings/connection', { method: 'DELETE' });
