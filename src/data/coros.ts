// COROS i appen: forbindelsens tilstand og aktiviteterne fra API'et (med lokal kopi, så kortene også virker offline).
// Målingerne selv kommer med synkroniseringen (metric_snapshots). Er der gået noget tid, beder appen serveren hente.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hasWatchValues, watchRunsFor, watchValues, type CorosActivity, type CorosConnection } from '../../shared/coros';
import type { Workout } from '../../shared/records.schema';
import { athleteApi, OfflineError } from '../lib/api';
import { todayIso } from '../lib/dates';
import { db } from './db';
import { useCorosOverview, useRemote } from './goals';
import { usePlan, useUsesCoros } from './plan';
import { runSync } from './sync';
import { patchWorkout } from './workouts';

const AUTO_AFTER_MS = 30 * 60_000;
/** Historikken hentes i bidder; så mange ad gangen, mens appen er åben. */
const MAX_ROUNDS = 5;

/** Den igangværende hentning. Skifter man side undervejs, venter den nye side på den i stedet for at starte sin egen. */
let running: Promise<void> | null = null;
let lastAuto = 0;

export function useCoros(slug: string) {
  const uses = useUsesCoros();
  const overview = useCorosOverview(uses ? slug : undefined);
  const activities = useRemote<CorosActivity[]>(slug, uses ? '/coros/activities' : null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string>();
  const connection = overview.value?.forbindelse;
  const reload = useCallback(() => {
    overview.reload();
    activities.reload();
  }, [overview.reload, activities.reload]);

  const sync = useCallback(async () => {
    setSyncing(true);
    setError(undefined);
    running ??= (async () => {
      for (let i = 0; i < MAX_ROUNDS; i++) {
        const c = await athleteApi<CorosConnection>(slug, '/coros/sync', { method: 'POST' });
        await runSync();
        reload();
        if (c.status !== 'aktiv' || !c.backfill || c.lastError) break;
      }
    })().finally(() => {
      running = null;
    });
    try {
      await running;
    } catch (e) {
      setError(e instanceof OfflineError ? 'Ingen forbindelse.' : (e as Error).message);
    } finally {
      reload();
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

  return { overview: overview.value, connection, activities: activities.value, offline: overview.offline, uses, loadError: overview.error, syncing, error, sync, reload };
}
export type CorosState = ReturnType<typeof useCoros>;

/**
 * Uret i løbeloggen. Er løbet i gang og tomt, og er der præcis ét løb fra uret den dag, udfyldes distance, tid og puls;
 * det, man selv har tastet, overskrives aldrig. Mangler dagens løb, hentes der én gang, når siden åbnes.
 */
export function useWatchRun(slug: string, workout: Workout) {
  const isRun = workout.type === 'løb';
  const coros = useCoros(slug);
  const day = useRemote<CorosActivity[]>(slug, isRun && coros.uses ? `/coros/activities?date=${workout.date}` : null);
  const others = useLiveQuery(async () => (await db.workouts.where('date').equals(workout.date).toArray()).filter((w) => !w.deleted_at && !w.skipped_at && w.type === 'løb'), [workout.date]);
  const runs = isRun && day.value && others ? watchRunsFor(workout, others, day.value) : undefined;
  const { connection, syncing, sync } = coros;

  // Aktiviteterne for dagen hentes for sig, så de skal med, når en hentning er færdig.
  const wasSyncing = useRef(false);
  useEffect(() => {
    if (wasSyncing.current && !syncing) day.reload();
    wasSyncing.current = syncing;
  }, [syncing, day.reload]);

  const open = !workout.finished_at;
  const asked = useRef(false);
  const missing = isRun && open && runs?.length === 0 && workout.date === todayIso() && connection?.status === 'aktiv' && !coros.offline;
  useEffect(() => {
    if (!missing || asked.current) return;
    asked.current = true;
    void sync();
  }, [missing, sync]);

  const filled = useRef(false);
  const only = runs?.length === 1 ? runs[0] : undefined;
  const empty = workout.distance_km == null && workout.duration_sec == null && workout.avg_hr == null;
  useEffect(() => {
    if (!only || !open || !empty || filled.current) return;
    filled.current = true;
    void patchWorkout(workout.uuid, watchValues(only));
  }, [only, open, empty, workout.uuid]);

  return {
    /** Løbet fra uret, hvis tal står i loggen. */
    used: runs?.find((a) => hasWatchValues(workout, a)),
    runs: runs ?? [],
    connection,
    syncing,
    // En delvis fejl (fx søvn) er kun relevant her, når det er aktiviteterne, der mangler.
    error: coros.error ?? (connection?.lastError && (!connection.lastError.startsWith('Kunne ikke hente') || connection.lastError.includes('aktiviteter')) ? connection.lastError : undefined),
    sync,
    use: (a: CorosActivity) => patchWorkout(workout.uuid, watchValues(a)),
  };
}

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
