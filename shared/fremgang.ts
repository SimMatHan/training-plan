// Fremgang i Mål: km pr. uge mod planen, de øvelser atleten følger, og vægten. Virker uden mål; er der et aktivt mål
// for tallet, følger det med. Rene funktioner over ProgressData, så appen (offline) og API'et (træner) viser det samme.
import type { Goal } from './goals';
import { exerciseHistory } from './history';
import { BODY_METRICS } from './metrics';
import { bestReps, progression, repsAtTop, type Measure, type Trend } from './strength';
import { addDays, goalProgress, kmRamp, metricSeries, mondayOf, progressSeries, type GoalProgress, type ProgressData, type RampWeek, type SeriesPoint } from './progress';

export interface TrackedGoal {
  uuid: string;
  title: string;
  target: number;
  targetDate: string;
  progress: GoalProgress;
}

export interface KmProgress {
  /** 7 hele uger tilbage til planens sidste uge (højst 26 uger), med planlagt og løbet. */
  weeks: RampWeek[];
  thisWeek: RampWeek | null;
  lastWeek: RampWeek | null;
  nextWeek: RampWeek | null;
  /** Snit af de seneste 4 hele uger, og de 4 før. Null, når der ikke er løb så langt tilbage. */
  avg: number | null;
  avgBefore: number | null;
  /** Den største planlagte uge fremover. */
  peak: RampWeek | null;
  goal: TrackedGoal | null;
}

export interface ExerciseProgress {
  exerciseId: string;
  name: string;
  /** Hvor mange gange øvelsen er logget. */
  times: number;
  /** Null med færre end to gange: så er der intet at sammenligne. */
  change: {
    measure: Measure;
    /** Den valgte mulighed for en "X eller Y"-øvelse; kun den sammenlignes. */
    variant: string | null;
    since: string;
    pct: number;
    trend: Trend;
    values: number[];
    first: SetText;
    last: SetText;
  } | null;
  /** Seneste gang, også når der kun er én. */
  latest: ({ date: string } & SetText) | null;
  goal: TrackedGoal | null;
}

/** Bedste sæt som tal: vægt og reps, kun reps, eller sekunder. */
export interface SetText {
  kg: number | null;
  reps: number | null;
  seconds: number | null;
}

/** Fedtprocent eller muskelmasse, som 7-dages snit ligesom vægten. */
export interface BodyProgress {
  key: string;
  value: number;
  /** Ændring over ca. 4 uger. Null uden en måling så langt tilbage. */
  change: number | null;
}

export interface WeightProgress {
  /** 7-dages snittet, ældste først (højst et år). */
  avg: SeriesPoint[];
  latest: SeriesPoint | null;
  /** Ændring i snittet over ca. 4 uger. Null uden en vejning så langt tilbage. */
  change: { kg: number; since: string } | null;
  goal: TrackedGoal | null;
  /** Dem der er målt de seneste 60 dage. */
  body: BodyProgress[];
}

export interface ProgressionData {
  km: KmProgress;
  exercises: ExerciseProgress[];
  /** Sandt, når atleten selv har valgt øvelserne. */
  chosen: boolean;
  weight: WeightProgress;
}

const WEEKS_BACK = 7;
const MAX_WEEKS = 26;
/** Så mange øvelser vises, når atleten ikke har valgt. */
const AUTO_EXERCISES = 4;
export const MAX_FOLLOWED = 8;

const PRIORITY = { A: 0, B: 1, C: 2 } as const;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Det vigtigste aktive mål, der måles på en af nøglerne. */
function trackedGoal(data: ProgressData, match: (g: Goal) => boolean): TrackedGoal | null {
  const g = data.goals
    .filter((x) => !x.deleted_at && x.status === 'aktiv' && x.metric_key != null && x.target_value != null && match(x))
    .sort((a, b) => PRIORITY[a.priority] - PRIORITY[b.priority] || a.target_date.localeCompare(b.target_date))[0];
  return g ? { uuid: g.uuid, title: g.title, target: g.target_value!, targetDate: g.target_date, progress: goalProgress(data, g) } : null;
}

function kmProgress(data: ProgressData): KmProgress {
  const monday = mondayOf(data.today);
  const from = addDays(monday, -7 * WEEKS_BACK);
  const planEnd = data.plan?.weeks.map((w) => w.startDate).sort().at(-1) ?? monday;
  const to = [planEnd > monday ? planEnd : monday, addDays(from, 7 * (MAX_WEEKS - 1))].sort()[0];
  const weeks = kmRamp(data, from, to);
  const at = (d: string) => weeks.find((w) => w.monday === d) ?? null;
  const all = metricSeries(data, 'km_uge').points.filter((p) => p.date < monday);
  const window = (back: number) => {
    const start = addDays(monday, -7 * (back + 4));
    const list = all.filter((p) => p.date >= start && p.date < addDays(start, 28));
    return list.length === 4 ? round1(mean(list.map((p) => p.value))) : null;
  };
  const ahead = weeks.filter((w) => w.monday > monday && w.planned != null);
  return {
    weeks,
    thisWeek: at(monday),
    lastWeek: at(addDays(monday, -7)),
    nextWeek: at(addDays(monday, 7)),
    avg: window(0),
    avgBefore: window(4),
    peak: ahead.length ? ahead.reduce((a, b) => (b.planned! > a.planned! ? b : a)) : null,
    goal: trackedGoal(data, (g) => g.metric_key === 'km_uge'),
  };
}

function exercises(data: ProgressData): { list: ExerciseProgress[]; chosen: boolean } {
  const plan = data.plan?.exercises ?? [];
  const history = new Map<string, ReturnType<typeof exerciseHistory>>();
  const historyOf = (id: string) => {
    if (!history.has(id)) history.set(id, exerciseHistory(id, data.workouts, data.sets, data.notes ?? []));
    return history.get(id)!;
  };
  const followed = data.followedExercises ?? [];
  const goalOf = (id: string) => trackedGoal(data, (g) => g.kind === 'styrke' && g.exercise_id === id);
  const auto = () => {
    // Øvelser med et aktivt mål først, så de vægtøvelser i planen der er logget flest gange.
    const withGoal = plan.filter((e) => goalOf(e.id)).map((e) => e.id);
    const most = plan
      .filter((e) => e.kind === 'weight_reps' && !withGoal.includes(e.id) && historyOf(e.id).length >= 2 && historyOf(e.id).some((h) => h.topWeight))
      .sort((a, b) => historyOf(b.id).length - historyOf(a.id).length)
      .map((e) => e.id);
    return [...withGoal, ...most].slice(0, Math.max(AUTO_EXERCISES, withGoal.length));
  };
  const text = (h: ReturnType<typeof exerciseHistory>[number]): SetText => ({ kg: h.topWeight || null, reps: h.topWeight ? repsAtTop(h) : bestReps(h.sets), seconds: h.maxSeconds });
  const list = (followed.length ? followed : auto()).map((id): ExerciseProgress => {
    const ex = plan.find((e) => e.id === id);
    const h = historyOf(id);
    const p = progression(id, ex?.kind ?? 'weight_reps', h);
    return {
      exerciseId: id,
      name: ex?.name ?? id,
      times: h.length,
      change: p && { measure: p.measure, variant: p.variant, since: p.first.date, pct: p.changePct, trend: p.trend, values: p.points.map((x) => x.value), first: text(p.first), last: text(p.last) },
      latest: h[0] ? { date: h[0].date, ...text(h[0]) } : null,
      goal: goalOf(id),
    };
  });
  return { list, chosen: followed.length > 0 };
}

function weightProgress(data: ProgressData): WeightProgress {
  const avg = metricSeries(data, 'kropsvaegt_7d_snit').points.filter((p) => p.date >= addDays(data.today, -365));
  const latest = avg.at(-1) ?? null;
  // Sammenlign med snittet for ca. 4 uger siden (4–6 uger før seneste vejning).
  const before = latest && avg.filter((p) => p.date <= addDays(latest.date, -28) && p.date >= addDays(latest.date, -42)).at(-1);
  return {
    avg,
    latest,
    change: latest && before ? { kg: round1(latest.value - before.value), since: before.date } : null,
    goal: trackedGoal(data, (g) => g.metric_key === 'kropsvaegt_kg'),
    body: BODY_METRICS.flatMap((key) => bodyProgress(data, key) ?? []),
  };
}

function bodyProgress(data: ProgressData, key: string): BodyProgress | null {
  const points = progressSeries(data, key);
  const latest = points.at(-1);
  if (!latest || latest.date < addDays(data.today, -60)) return null;
  const average = (end: string) => mean(points.filter((p) => p.date <= end && p.date > addDays(end, -7)).map((p) => p.value));
  const before = points.filter((p) => p.date <= addDays(latest.date, -28) && p.date >= addDays(latest.date, -42)).at(-1);
  const value = round1(average(latest.date));
  return { key, value, change: before ? round1(value - average(before.date)) : null };
}

export function progressionData(data: ProgressData): ProgressionData {
  const { list, chosen } = exercises(data);
  return { km: kmProgress(data), exercises: list, chosen, weight: weightProgress(data) };
}
