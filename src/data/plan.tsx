// Den aktive plan for brugerens egen atlet. Vises straks fra den lokale cache og opdateres fra
// API'et, så appen starter uden net i fitness. En ny atlet har ingen plan, før hun godkender
// Claudes første forslag (`none`).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Profile } from '../../shared/athletes';
import type { Plan } from '../../shared/plan.schema';
import type { PlanVersionMeta } from '../../shared/records.schema';
import { athleteApi, OfflineError } from '../lib/api';
import { db, kvGet, kvSet } from './db';

export interface ActivePlan {
  meta: PlanVersionMeta;
  plan: Plan;
  /** Hvornår planen begyndte; noter og flytninger til en uge fra før er en tidligere plans. Mangler i en ældre cache. */
  startedAt?: string;
}

interface PlanState {
  /** Egen atlets slug. */
  slug: string;
  active?: ActivePlan;
  /** Serveren har svaret, at der ikke er nogen aktiv plan endnu. */
  none: boolean;
  /** Monitors, mobilitetstests og tærskelpuls for egen atlet. */
  profile?: Profile;
  loading: boolean;
  offline: boolean;
  error?: string;
  refresh: () => Promise<void>;
}

/**
 * Står i stedet for planen hos en atlet, der ikke har en endnu, så dage, kalender og logning virker. Kun til visning:
 * den er tom og opfylder ikke PlanSchema.
 */
export const NO_PLAN: Plan = { schemaVersion: 1, title: '', startDate: '', readingNotes: [], exercises: [], sessions: [], weeks: [], runNotes: [], goals: [] };

const PlanContext = createContext<PlanState | null>(null);
const PLAN_KEY = 'activePlan';
const PROFILE_KEY = 'profile';

export function PlanProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const [active, setActive] = useState<ActivePlan>();
  const [none, setNone] = useState(false);
  const [profile, setProfile] = useState<Profile>();
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    // Skifter brugeren, mens kaldet er undervejs, må svaret ikke gemmes i den nye brugers database.
    const local = db;
    try {
      const [fresh, prof] = await Promise.all([athleteApi<ActivePlan | null>(slug, '/plan/active'), athleteApi<Profile>(slug, '/profile')]);
      if (db !== local) return;
      setActive(fresh ?? undefined);
      setNone(!fresh);
      setProfile(prof);
      setOffline(false);
      setError(undefined);
      await kvSet(PLAN_KEY, fresh, local);
      await kvSet(PROFILE_KEY, prof, local);
    } catch (e) {
      if (e instanceof OfflineError) setOffline(true);
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([kvGet<ActivePlan | null>(PLAN_KEY), kvGet<Profile>(PROFILE_KEY)]).then(([cached, prof]) => {
      if (cancelled) return;
      if (prof) setProfile((p) => p ?? prof);
      if (cached !== undefined) {
        setActive((a) => a ?? cached ?? undefined);
        setNone((n) => n || cached === null);
        setLoading(false);
      }
    });
    void refresh();
    const onOnline = () => void refresh();
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [refresh]);

  return <PlanContext.Provider value={{ slug, active, none, profile, loading, offline, error, refresh }}>{children}</PlanContext.Provider>;
}

export function usePlan(): PlanState {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error('usePlan uden PlanProvider');
  return ctx;
}

/** Planen til visning: den aktive, NO_PLAN når der ingen er endnu, og undefined mens den hentes. */
export function useShownPlan(): Plan | undefined {
  const { active, none } = usePlan();
  return active?.plan ?? (none ? NO_PLAN : undefined);
}

/** Aktive monitors (fx "Højre knæ") for egen atlet, i visningsrækkefølge. */
export function useMonitors() {
  return (usePlan().profile?.monitors ?? []).filter((m) => m.active);
}

/** Aktive mobilitetstests for egen atlet. */
export function useMobilityTests() {
  return (usePlan().profile?.mobilityTests ?? []).filter((t) => t.active);
}

/** Bruger atleten COROS? Ellers vises intet om COROS i appen. En profil gemt før feltet fandtes, tæller som ja. */
export function useUsesCoros(): boolean {
  const { profile } = usePlan();
  return !!profile && profile.usesCoros !== false;
}

/** Gemmer en redigeret plan som ny aktiv version (kun egen atlet, kræver net). */
export const savePlanEdit = (slug: string, body: { baseVersion: number; note?: string; plan: Plan }) =>
  athleteApi<{ meta: PlanVersionMeta; plan: Plan; diff: string[] }>(slug, '/plan/versions', { method: 'POST', json: body });
