// COROS i appen: forbindelsens tilstand, aktiviteter fra uret, pulszoner (skøn) og dækning (dage med data).
// Rene funktioner og typer uden zod, så frontenden kan importere dem.
import type { Workout } from './records.schema';

export type CorosStatus = 'ingen' | 'aktiv' | 'udløbet';

export interface CorosConnection {
  status: CorosStatus;
  connectedAt: string | null;
  /** Seneste hentning, der gav data. */
  lastSuccess: string | null;
  lastAttempt: string | null;
  /** Kort dansk forklaring, når den seneste hentning helt eller delvist fejlede. */
  lastError: string | null;
  /** Historikken: `done` er dage hentet af `total`. Null når den er færdig. */
  backfill: { done: number; total: number } | null;
}

export interface CorosLap {
  /** Distance i meter. */
  m: number;
  sek: number;
  puls: number | null;
  max: number | null;
}

export interface CorosActivity {
  id: string;
  sportType: number;
  name: string;
  date: string;
  startedAt: string | null;
  endedAt: string | null;
  durationSec: number | null;
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  cadence: number | null;
  elevGainM: number | null;
  calories: number | null;
  laps: CorosLap[];
  /** Puls pr. minut fra start; null = ingen måling i minuttet. */
  hr: (number | null)[];
  /** Splits og puls er hentet (ellers er de på vej). */
  detailed: boolean;
  /** Træningen i Træningsnav, aktiviteten er koblet til. */
  workoutUuid: string | null;
}

// ─── Kategori og kobling ────────────────────────────────────────────────────

export type ActivityKind = 'løb' | 'styrke' | 'andet';

/** COROS' sportskoder: 100–103 er løb; 400 (gym cardio) og 402 (styrke) er træning i centret. */
export const activityKind = (sportType: number): ActivityKind => (sportType >= 100 && sportType <= 103 ? 'løb' : sportType === 400 || sportType === 402 ? 'styrke' : 'andet');

const SPORT_NAMES: Record<number, string> = {
  100: 'Løb', 101: 'Løb inde', 102: 'Trailløb', 103: 'Baneløb', 104: 'Vandring', 200: 'Cykling', 201: 'Cykling inde', 203: 'Gravel', 204: 'Mountainbike',
  300: 'Svømning', 301: 'Svømning i åbent vand', 400: 'Træning i center', 401: 'Cardio', 402: 'Styrke', 500: 'Ski', 501: 'Snowboard', 502: 'Langrend', 700: 'Roning', 701: 'Roning inde',
  900: 'Gåtur', 901: 'Sjipning', 902: 'Trapper', 903: 'Crosstrainer', 904: 'Yoga', 905: 'Pilates', 1000: 'Badminton', 1002: 'Basketball', 1003: 'Fodbold', 1004: 'Pickleball', 1005: 'Tennis', 1006: 'Padel',
};
/** Dansk navn; ukendte sportsgrene beholder COROS' eget. */
export const activityName = (a: Pick<CorosActivity, 'sportType' | 'name'>) => SPORT_NAMES[a.sportType] ?? a.name;

const workoutKind = (w: Pick<Workout, 'type'>): ActivityKind => (w.type === 'løb' ? 'løb' : w.type === 'styrke' ? 'styrke' : 'andet');

/**
 * Aktiviteten fra uret, der hører til en træning: den koblede, ellers den eneste af samme slags samme dag.
 * Er der flere at vælge imellem, gættes der ikke.
 */
export function activityFor(w: Pick<Workout, 'uuid' | 'type' | 'date' | 'coros_activity_id'>, activities: readonly CorosActivity[]): CorosActivity | null {
  const linked = activities.find((a) => a.workoutUuid === w.uuid || (w.coros_activity_id != null && a.id === w.coros_activity_id));
  if (linked) return linked;
  if (w.type === 'mobilitet') return null;
  const same = activities.filter((a) => a.date === w.date && activityKind(a.sportType) === workoutKind(w) && !a.workoutUuid);
  return same.length === 1 ? same[0] : null;
}

/** Et løb i loggen og et fra uret er det samme, når dagen er ens og distancen passer inden for 10 % (mindst 300 m). */
export function sameRun(workoutKm: number | null, activityM: number | null): boolean {
  if (workoutKm == null || activityM == null) return true;
  return Math.abs(workoutKm - activityM / 1000) <= Math.max(0.3, (activityM / 1000) * 0.1);
}

/** Entydige par af løb samme dag. Kan et løb passe til flere, kobles ingen af dem. */
export function matchRuns(
  workouts: readonly { uuid: string; date: string; distance_km: number | null }[],
  activities: readonly { id: string; date: string; distanceM: number | null }[],
): { workoutUuid: string; activityId: string }[] {
  const fits = (w: (typeof workouts)[number], a: (typeof activities)[number]) => w.date === a.date && sameRun(w.distance_km, a.distanceM);
  return activities.flatMap((a) => {
    const candidates = workouts.filter((w) => fits(w, a));
    if (candidates.length !== 1) return [];
    return activities.filter((b) => fits(candidates[0], b)).length === 1 ? [{ workoutUuid: candidates[0].uuid, activityId: a.id }] : [];
  });
}

/** Det, uret udfylder i et løb: distance (km med to decimaler), tid og gennemsnitspuls. */
export type WatchValues = Pick<Workout, 'distance_km' | 'duration_sec' | 'avg_hr'>;
export const watchValues = (a: Pick<CorosActivity, 'distanceM' | 'durationSec' | 'avgHr'>): WatchValues => ({
  distance_km: a.distanceM == null ? null : Math.round(a.distanceM / 10) / 100,
  duration_sec: a.durationSec,
  avg_hr: a.avgHr,
});

export const hasWatchValues = (w: WatchValues, a: CorosActivity) => {
  const v = watchValues(a);
  return w.distance_km === v.distance_km && w.duration_sec === v.duration_sec && w.avg_hr === v.avg_hr;
};

type RunRef = Pick<Workout, 'uuid' | 'date' | 'distance_km' | 'coros_activity_id'>;

/**
 * Løbene fra uret, der kan udfylde et løb i loggen: det koblede, ellers dagens løb, som ikke hører til et andet.
 * `others` er de øvrige løb i loggen; et af dem kan være logget uden at være koblet endnu og optager da det løb fra uret,
 * der passer bedst på distancen.
 */
export function watchRunsFor(run: RunRef, others: readonly RunRef[], activities: readonly CorosActivity[]): CorosActivity[] {
  const linked = activities.find((a) => a.workoutUuid === run.uuid || (run.coros_activity_id != null && a.id === run.coros_activity_id));
  const measured = (a: CorosActivity) => !!a.distanceM && !!a.durationSec;
  if (linked) return measured(linked) ? [linked] : [];
  let free = activities.filter((a) => a.date === run.date && activityKind(a.sportType) === 'løb' && measured(a) && !a.workoutUuid);
  for (const o of others) {
    if (o.uuid === run.uuid || o.date !== run.date || o.distance_km == null) continue;
    const off = (a: CorosActivity) => Math.abs(o.distance_km! - a.distanceM! / 1000);
    const taken = free.filter((a) => (o.coros_activity_id ? a.id === o.coros_activity_id : sameRun(o.distance_km, a.distanceM))).sort((a, b) => off(a) - off(b))[0];
    free = free.filter((a) => a !== taken);
  }
  return free;
}

// ─── Pulszoner (skøn) ───────────────────────────────────────────────────────

/** Fem zoner i procent af tærskelpulsen (Friels grænser for løb). `from` er zonens nederste grænse. */
export const HR_ZONES = [
  { zone: 1, name: 'Rolig', from: 0 },
  { zone: 2, name: 'Let', from: 0.85 },
  { zone: 3, name: 'Moderat', from: 0.9 },
  { zone: 4, name: 'Hård', from: 0.95 },
  { zone: 5, name: 'Over tærskel', from: 1 },
] as const;

export interface ZoneTime {
  zone: number;
  name: string;
  minutes: number;
  share: number;
  /** Grænserne i slag pr. minut; null = åben. */
  low: number | null;
  high: number | null;
}

/** Minutter pr. zone ud fra puls pr. minut. Null uden tærskelpuls eller med under 5 målte minutter. */
export function zoneTimes(hr: readonly (number | null)[], thresholdHr: number | null | undefined): ZoneTime[] | null {
  const samples = hr.filter((v): v is number => v != null);
  if (!thresholdHr || samples.length < 5) return null;
  const lows = HR_ZONES.map((z) => Math.round(z.from * thresholdHr));
  const counts = HR_ZONES.map(() => 0);
  for (const v of samples) counts[lows.findLastIndex((low) => v >= low)]++;
  return HR_ZONES.map((z, i) => ({
    zone: z.zone,
    name: z.name,
    minutes: counts[i],
    share: counts[i] / samples.length,
    low: i === 0 ? null : lows[i],
    high: i === HR_ZONES.length - 1 ? null : lows[i + 1] - 1,
  }));
}

// ─── Dækning ────────────────────────────────────────────────────────────────

/** Målinger uret burde levere hver dag; det er her, et hul betyder noget. */
export const DAILY_METRICS = ['soevn_min', 'hrv_nat', 'hvilepuls', 'restitution_pct', 'traeningsbelastning_7d'] as const;

export interface Coverage {
  metricKey: string;
  /** Én pr. dag, ældste først: er der en måling fra COROS? */
  days: { date: string; has: boolean }[];
  count: number;
  latest: string | null;
}

const shift = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** Dage med data de seneste `days` dage til og med i dag, pr. metrik. */
export function coverage(snapshots: readonly { date: string; metric_key: string; source: string; deleted_at: string | null }[], today: string, days: number, keys: readonly string[] = DAILY_METRICS): Coverage[] {
  const dates = Array.from({ length: days }, (_, i) => shift(today, i - days + 1));
  return keys.map((metricKey) => {
    const have = new Set(snapshots.filter((s) => s.metric_key === metricKey && s.source === 'coros' && !s.deleted_at && s.date <= today).map((s) => s.date));
    const list = dates.map((date) => ({ date, has: have.has(date) }));
    return { metricKey, days: list, count: list.filter((d) => d.has).length, latest: [...have].sort().at(-1) ?? null };
  });
}
