// Mål, milepæle og målinger i appen. Egne mål regnes lokalt fra IndexedDB med de samme rene funktioner som Worker'en
// (shared/progress.ts), så Mål virker uden net; ændringer går i udbakken. En træner ser atletens mål fra API'et.
// Tidslinjens blokke (planversioner) og Claudes målforslag hentes fra API'et og gemmes lokalt med tidspunktet, så de
// kan vises offline med "sidst opdateret".
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import { chartsData, type ChartsData } from '../../shared/charts';
import type { CorosOverview, Goal, GoalMilestone, GoalProposal, MetricSnapshot } from '../../shared/goals';
import { GoalRecord, MilestoneRecord } from '../../shared/goals.schema';
import { getMetric, sourceRank } from '../../shared/metrics';
import { goalDetail, goalOverview, metricSeries, type GoalDetail, type GoalOverview, type MetricSeries, type ProgressData, type Timeline } from '../../shared/progress';
import { snapshotUuid } from '../../shared/uuid';
import { athleteApi, OfflineError } from '../lib/api';
import { ownSlug } from '../lib/auth';
import { todayIso } from '../lib/dates';
import { db, kvGet, kvSet } from './db';
import { usePlan } from './plan';
import { newUuid, writeRecord } from './records';
import { runSync } from './sync';

export type { ChartsData, CorosOverview, Timeline };

// ─── Lokale data (egen atlet) ───────────────────────────────────────────────

/** Alt fremdriften regnes på, fra IndexedDB og den aktive plan. Undefined mens det læses. */
export function useProgressData(): ProgressData | undefined {
  const { active, profile } = usePlan();
  const today = todayIso();
  const monitors = profile?.monitors ?? [];
  const tests = profile?.mobilityTests ?? [];
  const followed = profile?.followedExercises ?? [];
  const key = JSON.stringify([active?.meta.version, monitors.map((m) => [m.id, m.active, m.thresholds]), tests.map((t) => t.id), followed, profile?.usesCoros]);
  return useLiveQuery(
    async () => {
      const [workouts, sets, painScores, measurements, snapshots, goals, milestones, overrides, notes] = await Promise.all([
        db.workouts.toArray(),
        db.set_logs.toArray(),
        db.pain_scores.toArray(),
        db.mobility_measurements.toArray(),
        db.metric_snapshots.toArray(),
        db.goals.toArray(),
        db.goal_milestones.toArray(),
        db.schedule_overrides.toArray(),
        db.exercise_notes.toArray(),
      ]);
      const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
      return {
        today,
        workouts: live(workouts),
        sets: live(sets),
        painScores: live(painScores),
        monitors: monitors.map((m) => ({ id: m.id, label: m.label, active: m.active, thresholds: m.thresholds })),
        mobilityTests: tests.map((t) => ({ id: t.id, name: t.name, unit: t.unit, per_side: t.per_side })),
        measurements: live(measurements),
        snapshots: live(snapshots),
        goals: live(goals),
        milestones: live(milestones),
        plan: active?.plan ?? null,
        overrides: live(overrides).filter((o) => !active?.startedAt || o.updated_at >= active.startedAt),
        notes: live(notes),
        followedExercises: followed,
        usesCoros: profile?.usesCoros,
      } satisfies ProgressData;
    },
    [today, key],
  );
}

// ─── Fra API'et (træner) med lokal kopi ─────────────────────────────────────

interface Cached<T> {
  value: T;
  savedAt: string;
}

/** Henter `path` for atleten og gemmer svaret lokalt; uden net vises kopien med tidspunktet. */
export function useRemote<T>(slug: string | undefined, path: string | null): { value?: T; savedAt?: string; offline: boolean; error?: string; reload: () => void } {
  const [state, setState] = useState<{ value?: T; savedAt?: string; offline: boolean; error?: string }>({ offline: false });
  const key = slug && path ? `remote:${slug}:${path}` : null;
  const load = useCallback(async () => {
    if (!slug || !path || !key) return;
    const local = db;
    try {
      const value = await athleteApi<T>(slug, path);
      const savedAt = new Date().toISOString();
      setState({ value, savedAt, offline: false });
      await kvSet(key, { value, savedAt } satisfies Cached<T>, local);
    } catch (e) {
      if (e instanceof OfflineError) setState((s) => ({ ...s, offline: true }));
      else setState((s) => ({ ...s, error: (e as Error).message }));
    }
  }, [slug, path, key]);
  useEffect(() => {
    let cancelled = false;
    setState({ offline: false });
    if (key) void kvGet<Cached<T>>(key).then((c) => !cancelled && c && setState((s) => (s.value ? s : { ...s, value: c.value, savedAt: c.savedAt })));
    void load();
    return () => {
      cancelled = true;
    };
  }, [key, load]);
  const reload = useCallback(() => void load(), [load]);
  return { ...state, reload };
}

/** Oversigten: lokalt for egen atlet, fra API'et for en atlet man er træner for. */
export function useGoalOverview(slug: string, own: boolean): { overview?: GoalOverview; data?: ProgressData; savedAt?: string; offline: boolean } {
  const data = useProgressData();
  const remote = useRemote<GoalOverview>(own ? undefined : slug, '/goals');
  if (own) return { overview: data && goalOverview(data), data, offline: false };
  return { overview: remote.value, savedAt: remote.savedAt, offline: remote.offline };
}

export function useGoalDetail(slug: string, own: boolean, uuid: string | undefined): { detail?: GoalDetail | null; data?: ProgressData; savedAt?: string; offline: boolean } {
  const data = useProgressData();
  const remote = useRemote<GoalDetail>(own || !uuid ? undefined : slug, uuid ? `/goals/${uuid}` : null);
  if (!uuid) return { detail: null, offline: false };
  if (own) return { detail: data ? goalDetail(data, uuid) : undefined, data, offline: false };
  return { detail: remote.value, savedAt: remote.savedAt, offline: remote.offline };
}

/** Milepælene på vejen til ét mål (egne fra telefonen, ellers fra API'et), også dem uden mål, fx en ferie. */
export function useGoalMilestones(slug: string, own: boolean, uuid: string | undefined, data?: ProgressData): GoalMilestone[] {
  const { detail } = useGoalDetail(slug, own, own ? undefined : uuid);
  if (!uuid) return [];
  return own ? (data?.milestones ?? []).filter((m) => m.goal_uuid === uuid || m.goal_uuid == null) : (detail?.milestones ?? []);
}

/** En metriks serie (graferne). */
export function useMetricSeries(slug: string, own: boolean, key: string | null, data?: ProgressData): MetricSeries | undefined {
  const remote = useRemote<MetricSeries>(own || !key ? undefined : slug, key ? `/metrics/${encodeURIComponent(key)}?from=${addDays(todayIso(), -365)}` : null);
  if (!key) return undefined;
  if (own) return data ? metricSeries(data, key) : undefined;
  return remote.value;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** Graferne: lokalt for egen atlet (også offline), fra API'et for en atlet man er træner for. */
export function useCharts(slug: string, own: boolean, data?: ProgressData): { charts?: ChartsData; savedAt?: string; offline: boolean } {
  const { profile } = usePlan();
  const remote = useRemote<ChartsData>(own ? undefined : slug, '/goals/charts');
  if (own) return { charts: data && chartsData(data, profile?.athlete.thresholdHr ?? null), offline: false };
  return { charts: remote.value, savedAt: remote.savedAt, offline: remote.offline };
}

/**
 * Tidslinjen (blokke fra planversionerne, mål og milepæle). Blokkene kommer fra API'et med lokal kopi; for egen atlet
 * tages mål og milepæle fra IndexedDB, så en ændring i appen ses med det samme (også offline).
 */
export function useTimeline(slug: string, own: boolean, from: string, to: string, data?: ProgressData): { timeline?: Timeline; savedAt?: string; offline: boolean } {
  const remote = useRemote<Timeline>(slug, `/goals/timeline?from=${from}&to=${to}`);
  if (!own) return { timeline: remote.value, savedAt: remote.savedAt, offline: remote.offline };
  if (!data) return { offline: remote.offline };
  return {
    timeline: {
      from,
      to,
      blocks: remote.value?.blocks ?? [],
      goals: data.goals.filter((g) => g.target_date >= from && g.target_date <= to),
      milestones: data.milestones.filter((m) => (m.end_date ?? m.date) >= from && m.date <= to),
    },
    savedAt: remote.savedAt,
    offline: remote.offline,
  };
}

export const useCorosOverview = (slug: string | undefined) => useRemote<CorosOverview>(slug, '/coros');

// ─── Claudes målforslag ─────────────────────────────────────────────────────

const PENDING_KEY = 'pendingGoalProposals';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Egne ventende målforslag (banneret på I dag). Uafhængige af planforslagene. */
export function usePendingGoalProposals(): GoalProposal[] {
  const { slug } = usePlan();
  const [list, setList] = useState<GoalProposal[]>([]);
  const load = useCallback(async () => {
    const local = db;
    try {
      const fresh = await athleteApi<GoalProposal[]>(slug, '/goal-proposals?status=afventer');
      setList(fresh);
      await kvSet(PENDING_KEY, fresh, local);
    } catch (e) {
      if (!(e instanceof OfflineError)) console.warn('Målforslag', e);
    }
  }, [slug]);
  useEffect(() => {
    let cancelled = false;
    void kvGet<GoalProposal[]>(PENDING_KEY).then((c) => !cancelled && c && setList(c));
    void load();
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    listeners.add(load);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      listeners.delete(load);
    };
  }, [load]);
  return list;
}

export const fetchGoalProposals = (slug: string) => athleteApi<GoalProposal[]>(slug, '/goal-proposals');
export const fetchGoalProposal = (slug: string, id: string) => athleteApi<GoalProposal>(slug, `/goal-proposals/${encodeURIComponent(id)}`);

/** Godkend eller afvis (kun atleten selv). Bagefter hentes de nye mål med sync. */
export async function decideGoalProposal(slug: string, id: string, decision: 'approve' | 'reject'): Promise<GoalProposal> {
  const result = await athleteApi<GoalProposal>(slug, `/goal-proposals/${encodeURIComponent(id)}/${decision}`, { method: 'POST' });
  notify();
  // De godkendte mål og milepæle hentes med det samme (ellers først ved næste sync).
  if (decision === 'approve') await runSync().catch(() => undefined);
  return result;
}

// ─── Skrivninger (egen atlet, via udbakken) ─────────────────────────────────

export type GoalDraft = Omit<Goal, 'uuid' | 'created_at' | 'updated_at' | 'deleted_at' | 'source'> & { uuid?: string };
export type MilestoneDraft = Omit<GoalMilestone, 'uuid' | 'created_at' | 'updated_at' | 'deleted_at' | 'source' | 'decided_at'> & { uuid?: string };

const PLACEHOLDER = { uuid: '00000000-0000-4000-8000-000000000000', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', source: 'app' } as const;
const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? [] : [...new Set(r.error!.issues.map((i) => i.message))]);

/**
 * Det der skal passe, før et mål gemmes. Samme skema som Worker'en (shared/goals.schema.ts), så sync aldrig afviser
 * et mål fra appen (en afvisning ville stoppe udbakken). Et aktivt mål uden tal skal have et aktivt procesmål
 * (`processGoals`, også nye i samme gem).
 */
export function draftProblems(g: GoalDraft, processGoals: Pick<Goal, 'status'>[]): string[] {
  const p = messages(GoalRecord.safeParse({ ...PLACEHOLDER, ...g, uuid: g.uuid ?? PLACEHOLDER.uuid }));
  if (g.status === 'aktiv' && g.kind !== 'proces' && g.metric_key === null && !processGoals.some((c) => c.status === 'aktiv'))
    p.push('Et mål uden tal skal have et procesmål, der viser fremdriften (fx smertefri (grøn) i 85 % af sessionerne)');
  return p;
}

export const milestoneProblems = (m: MilestoneDraft): string[] => messages(MilestoneRecord.safeParse({ ...PLACEHOLDER, ...m, uuid: m.uuid ?? PLACEHOLDER.uuid }));

/** Gemmer et eller flere mål på én gang (fx et mål uden tal og dets procesmål), så de synkes sammen. */
export async function saveGoals(drafts: GoalDraft[]): Promise<Goal[]> {
  const now = new Date().toISOString();
  const saved: Goal[] = [];
  for (const d of drafts) {
    const uuid = d.uuid ?? newUuid();
    saved.push(await writeRecord('goals', uuid, (prev) => ({ ...d, uuid, created_at: prev?.created_at ?? now, source: prev?.source ?? 'app' })));
  }
  return saved;
}

export async function saveMilestone(d: MilestoneDraft): Promise<GoalMilestone> {
  const uuid = d.uuid ?? newUuid();
  const now = new Date().toISOString();
  return writeRecord('goal_milestones', uuid, (prev) => ({
    ...d,
    uuid,
    created_at: prev?.created_at ?? now,
    source: prev?.source ?? 'app',
    decided_at: d.outcome ? (prev?.decided_at ?? now) : null,
  }));
}

/** Sletter et mål med dets procesmål og milepæle (de forsvinder også fra kalenderen). */
export async function deleteGoal(uuid: string): Promise<void> {
  const now = new Date().toISOString();
  const children = (await db.goals.toArray()).filter((g) => g.parent_uuid === uuid && !g.deleted_at);
  const milestones = (await db.goal_milestones.toArray()).filter((m) => m.goal_uuid === uuid && !m.deleted_at);
  for (const c of children) await writeRecord('goals', c.uuid, (prev) => ({ ...prev!, deleted_at: now }));
  for (const m of milestones) await writeRecord('goal_milestones', m.uuid, (prev) => ({ ...prev!, deleted_at: now }));
  await writeRecord('goals', uuid, (prev) => {
    if (!prev) throw new Error('Målet findes ikke lokalt');
    return { ...prev, deleted_at: now };
  });
}

export const deleteMilestone = (uuid: string) =>
  writeRecord('goal_milestones', uuid, (prev) => {
    if (!prev) throw new Error('Milepælen findes ikke lokalt');
    return { ...prev, deleted_at: new Date().toISOString() };
  });

/** Manuel måling (fx vægt fra talhjulet). Én pr. dag og metrik; samme id som Worker'en forventer. */
export async function saveManualMeasurement(date: string, metricKey: string, value: number): Promise<MetricSnapshot> {
  const slug = ownSlug();
  if (!slug) throw new Error('Ingen egen atlet: log ind igen');
  const def = getMetric(metricKey);
  if (!def?.stored) throw new Error(`${metricKey} kan ikke indtastes`);
  const uuid = await snapshotUuid(slug, date, metricKey, 'manuel');
  const now = new Date().toISOString();
  return writeRecord('metric_snapshots', uuid, (prev) => ({ uuid, date, metric_key: metricKey, value, unit: def.unit, source: 'manuel' as const, meta_json: null, created_at: prev?.created_at ?? now }));
}

/** Seneste vejning (talhjulet starter der). */
export function useLastWeight(): number | null | undefined {
  return useLiveQuery(async () => {
    const rows = (await db.metric_snapshots.where('metric_key').equals('kropsvaegt_kg').toArray()).filter((r) => !r.deleted_at).sort((a, b) => a.date.localeCompare(b.date) || sourceRank(b.source) - sourceRank(a.source));
    return rows.at(-1)?.value ?? null;
  }, []);
}
