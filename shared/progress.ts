// Fremdrift mod mål. Ren logik uden D1: appen kalder den med data fra IndexedDB (så den virker offline), services og
// MCP med data fra D1. Ingen machine learning: tidsserier pr. metrik, en lineær tendens og en km-rampe.
//
// Grundregler:
//  - Smerte går forud. painNow() fortæller, om en monitor er gul eller rød lige nu; appen viser det før al fremdrift.
//  - Opfind aldrig værdier. Et punkt findes kun, hvor der er data; huller interpoleres ikke.
//  - Er kilderne uenige, vises begge (conflicts), i stedet for stille at vælge én.
import { dayLabel, type Direction, type Goal, type GoalMilestone, type MetricSnapshot, type ProgressState } from './goals';
import { countedSets } from './history';
import { assessPain, type PainLight, type PainMonitor } from './pain';
import { formatMetric, meetsTarget, parseMetricKey, SOURCE_LABEL, sourceRank, STALE_AFTER_DAYS, type PointSource } from './metrics';
import type { Plan, Week } from './plan.schema';
import type { ExerciseNote, MobilityMeasurement, PainScore, ScheduleOverride, SetLog, Workout } from './records.schema';
import { dateOfDay } from './resolve';
import { assignToOccurrences, effectiveSessions, inPlanWeek, occurrenceKey } from './schedule';

// ─── Datoer ─────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(d + 'T00:00:00Z');
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);
/** Mandag i datoens uge. */
export const mondayOf = (d: string) => addDays(d, -((new Date(ms(d)).getUTCDay() + 6) % 7));
/** ISO-ugenummer. */
export function isoWeek(d: string): number {
  const thursday = addDays(mondayOf(d), 3);
  const jan1 = thursday.slice(0, 4) + '-01-01';
  return Math.floor(daysBetween(jan1, thursday) / 7) + 1;
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
const alive = <T extends { deleted_at: string | null }>(r: T) => !r.deleted_at;

// ─── Input ──────────────────────────────────────────────────────────────────

export interface ProgressData {
  /** Dags dato i dansk tid. */
  today: string;
  workouts: Workout[];
  sets: SetLog[];
  painScores: PainScore[];
  monitors: (PainMonitor & { label: string; active: boolean })[];
  mobilityTests: { id: number; name: string; unit: string; per_side: boolean }[];
  measurements: MobilityMeasurement[];
  snapshots: MetricSnapshot[];
  goals: Goal[];
  milestones: GoalMilestone[];
  /** Den aktive plan (planlagte km, gennemførte sessioner, øvelser). */
  plan: Plan | null;
  overrides: ScheduleOverride[];
  /** Øvelsesnoter: den valgte mulighed for en "X eller Y"-øvelse (fremgangen sammenligner kun ens valg). */
  notes?: ExerciseNote[];
  /** Øvelserne atleten følger (Mål → Fremgang), i visningsrækkefølge. */
  followedExercises?: string[];
  /** False: atleten bruger ikke COROS. Så meldes ingen COROS-alder, og løbstiden er dagens længste loggede løb. */
  usesCoros?: boolean;
}

// ─── Tidsserier ─────────────────────────────────────────────────────────────

export interface SeriesPoint {
  date: string;
  value: number;
  source: PointSource;
  /** Kort forklaring, fx "60 kg × 8", "3 af 4 sessioner grønne". */
  detail?: string;
  /** RPE for styrkepunkter (farvetone i grafen). */
  rpe?: number | null;
}

export interface MetricSeries {
  key: string;
  name: string;
  unit: string;
  points: SeriesPoint[];
  /** Hvor kilderne er uenige, fx to løb samme dag (et fra uret, et logget i appen). */
  conflicts: { date: string; text: string }[];
}

const runs = (data: ProgressData) => data.workouts.filter((w) => alive(w) && w.type === 'løb' && !w.skipped_at && w.distance_km != null);

/**
 * Løb med en tid, der kan være løbstiden på en løbsdag: dem fra uret. Uden et ur det længste loggede løb på dagen,
 * så en opvarmning ikke tæller.
 */
function timedRaces(data: ProgressData, raceDays: ReadonlySet<string>): Workout[] {
  const timed = runs(data).filter((w) => w.duration_sec && raceDays.has(w.date));
  if (data.usesCoros !== false) return timed.filter((w) => w.coros_activity_id);
  return timed.filter((w) => !timed.some((o) => o.date === w.date && (o.distance_km! > w.distance_km! || (o.distance_km === w.distance_km && o.uuid < w.uuid))));
}

/** Én værdi pr. dag fra gemte målinger; samme dag vinder manuel over Withings over COROS. */
function dailyStored(snapshots: MetricSnapshot[], key: string): SeriesPoint[] {
  const byDate = new Map<string, MetricSnapshot>();
  for (const s of snapshots.filter((x) => alive(x) && x.metric_key === key)) {
    const prev = byDate.get(s.date);
    if (!prev || sourceRank(s.source) < sourceRank(prev.source)) byDate.set(s.date, s);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((s) => ({ date: s.date, value: s.value, source: s.source }));
}

const sourceName = (s: PointSource) => (s === 'manuel' ? 'manuel' : SOURCE_LABEL[s]);
/** Hvilken af dagens kilder der regnes med. */
function bestText(list: SeriesPoint[]): string {
  const best = [...list].sort((a, b) => sourceRank(a.source) - sourceRank(b.source))[0].source;
  return best === 'manuel' ? 'Den manuelle' : `Den fra ${SOURCE_LABEL[best]}`;
}

/** Uger (mandag) med løb: km i alt, længste løb og hvor kilometerne kom fra. */
function runWeeks(data: ProgressData) {
  const weeks = new Map<string, { km: number; longest: number; coros: number; app: number; dates: Map<string, Workout[]> }>();
  for (const w of runs(data)) {
    const m = mondayOf(w.date);
    const wk = weeks.get(m) ?? { km: 0, longest: 0, coros: 0, app: 0, dates: new Map() };
    wk.km += w.distance_km!;
    wk.longest = Math.max(wk.longest, w.distance_km!);
    if (w.coros_activity_id) wk.coros += w.distance_km!;
    else wk.app += w.distance_km!;
    wk.dates.set(w.date, [...(wk.dates.get(w.date) ?? []), w]);
    weeks.set(m, wk);
  }
  return weeks;
}

/** Mulige dubletter: samme dag både et løb fra uret og et løb logget uden COROS-aktivitet. */
function runConflicts(data: ProgressData): { date: string; text: string }[] {
  const out: { date: string; text: string }[] = [];
  for (const wk of runWeeks(data).values())
    for (const [date, list] of wk.dates) {
      const fromWatch = list.filter((w) => w.coros_activity_id);
      const manual = list.filter((w) => !w.coros_activity_id);
      if (fromWatch.length && manual.length)
        out.push({
          date,
          text: `To løb samme dag: ${fromWatch.map((w) => `${round(w.distance_km!, 1)} km fra uret`).join(', ')} og ${manual.map((w) => `${round(w.distance_km!, 1)} km logget i appen`).join(', ')}. Begge tæller med; er det samme løb, så slet det ene`,
        });
    }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Fra første uge med data til ugen med `until`, uden at springe uger over. */
function weeksFrom(first: string, until: string): string[] {
  const out: string[] = [];
  for (let m = mondayOf(first); m <= mondayOf(until); m = addDays(m, 7)) out.push(m);
  return out;
}

function strengthSeries(data: ProgressData, exerciseId: string, kind: 'e1rm' | 'topsaet_kg' | 'max_reps' | 'max_sek'): SeriesPoint[] {
  const byWorkout = new Map<string, SetLog[]>();
  for (const s of data.sets) if (s.exercise_id === exerciseId) byWorkout.set(s.workout_uuid, [...(byWorkout.get(s.workout_uuid) ?? []), s]);
  const points: SeriesPoint[] = [];
  for (const w of data.workouts.filter((x) => alive(x) && byWorkout.has(x.uuid)).sort((a, b) => a.date.localeCompare(b.date))) {
    const counted = countedSets(byWorkout.get(w.uuid)!);
    const rpes = counted.map((s) => s.rpe).filter((r): r is number => r != null);
    const rpe = rpes.length ? Math.max(...rpes) : null;
    if (kind === 'e1rm') {
      // Epley, kun sæt med 1–10 reps og en vægt.
      const best = counted
        .filter((s) => s.weight_kg != null && s.weight_kg > 0 && s.reps != null && s.reps >= 1 && s.reps <= 10)
        .map((s) => ({ s, e: s.weight_kg! * (1 + s.reps! / 30) }))
        .sort((a, b) => b.e - a.e)[0];
      if (best) points.push({ date: w.date, value: round(best.e, 1), source: 'traeningsnav', detail: `${formatMetric(`topsaet_kg:${exerciseId}`, best.s.weight_kg!)} × ${best.s.reps}`, rpe });
    } else if (kind === 'topsaet_kg') {
      const top = counted.filter((s) => s.weight_kg != null).sort((a, b) => b.weight_kg! - a.weight_kg! || (b.reps ?? 0) - (a.reps ?? 0))[0];
      if (top) points.push({ date: w.date, value: top.weight_kg!, source: 'traeningsnav', detail: `${formatMetric(`topsaet_kg:${exerciseId}`, top.weight_kg!)}${top.reps != null ? ` × ${top.reps}` : ''}`, rpe });
    } else if (kind === 'max_sek') {
      const seconds = counted.map((s) => s.seconds).filter((v): v is number => v != null && v > 0);
      if (seconds.length) points.push({ date: w.date, value: Math.max(...seconds), source: 'traeningsnav', rpe });
    } else {
      const reps = counted.map((s) => s.reps).filter((r): r is number => r != null);
      if (reps.length) points.push({ date: w.date, value: Math.max(...reps), source: 'traeningsnav', rpe });
    }
  }
  return points;
}

const DECIDED: PainLight[] = ['grøn', 'gul', 'rød'];

/** Planlagte (ikke-valgfrie) sessioner frem til i dag og hvor mange af dem der er lavet, pr. planuge. */
function completionByWeek(data: ProgressData): { monday: string; planned: number; done: number }[] {
  const plan = data.plan;
  if (!plan) return [];
  return plan.weeks
    .filter((w) => w.startDate <= data.today)
    .map((week) => {
      const inWeek = data.workouts.filter((w) => alive(w) && inPlanWeek(w, week));
      const byOccurrence = assignToOccurrences(week, inWeek, (w) => w.planned_session_id, (w) => w.planned_day ?? null);
      const due = effectiveSessions(week, data.overrides).filter((s) => !s.optional && dateOfDay(week, s.day) <= data.today);
      const done = due.filter((s) => byOccurrence.get(occurrenceKey(s.sessionId, s.plannedDay))?.some((w) => w.finished_at && !w.skipped_at)).length;
      return { monday: week.startDate, planned: due.length, done };
    });
}

/**
 * Tidsserien for en metrik fra registret, gemt eller beregnet, med kilde pr. punkt, ældste først.
 * `opts.goal`: for loebstid_sek kun løbsdagene for netop det mål.
 */
export function metricSeries(data: ProgressData, key: string, opts: { goal?: string } = {}): MetricSeries {
  const parsed = parseMetricKey(key);
  if (!parsed) throw new Error(`Ukendt metrik: ${key}`);
  const { def, param } = parsed;
  const out: MetricSeries = { key, name: def.name, unit: def.unit, points: [], conflicts: [] };

  if (def.stored) {
    out.points = data.snapshots
      .filter((s) => alive(s) && s.metric_key === key)
      .sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source))
      .map((s) => ({ date: s.date, value: s.value, source: s.source }));
    // Samme dag fra to kilder med forskellige værdier: begge vises, og det står i conflicts.
    const byDate = new Map<string, SeriesPoint[]>();
    for (const p of out.points) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
    for (const [date, list] of byDate)
      // Kun når tallene også ser forskellige ud: 93,82 og 93,8 er den samme vejning.
      if (new Set(list.map((p) => formatMetric(key, p.value))).size > 1)
        out.conflicts.push({ date, text: list.map((p) => `${formatMetric(key, p.value)} (${sourceName(p.source)})`).join(' og ') + (key === 'kropsvaegt_kg' ? `. ${bestText(list)} bruges i beregningen` : '') });
    return out;
  }

  switch (def.key) {
    case 'kropsvaegt_7d_snit': {
      // Snit af de dage med en vejning i de 7 dage til og med dagen. Kun på dage med en vejning; huller fyldes ikke.
      const daily = dailyStored(data.snapshots, 'kropsvaegt_kg');
      out.points = daily.map((p) => {
        const window = daily.filter((q) => q.date <= p.date && q.date > addDays(p.date, -7));
        return { date: p.date, value: round(window.reduce((s, q) => s + q.value, 0) / window.length, 2), source: 'traeningsnav', detail: `snit af ${window.length} vejning${window.length === 1 ? '' : 'er'}` };
      });
      break;
    }
    case 'loebstid_sek': {
      const raceDays = new Set(data.milestones.filter((m) => alive(m) && m.kind === 'løb' && (!opts.goal || m.goal_uuid === opts.goal)).map((m) => m.date));
      out.points = timedRaces(data, raceDays)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((w) => ({ date: w.date, value: w.duration_sec!, source: w.coros_activity_id ? 'coros' : 'traeningsnav', detail: `${round(w.distance_km!, 2)} km` }));
      break;
    }
    case 'km_uge':
    case 'langtur_km': {
      const weeks = runWeeks(data);
      const first = [...weeks.keys()].sort()[0];
      if (!first) break;
      out.points = weeksFrom(first, data.today).map((monday) => {
        const wk = weeks.get(monday);
        if (!wk) return { date: monday, value: 0, source: 'traeningsnav', detail: 'ingen løb logget' };
        const value = round(def.key === 'km_uge' ? wk.km : wk.longest, 1);
        const source: PointSource = wk.app === 0 ? 'coros' : 'traeningsnav';
        const detail = wk.coros && wk.app ? `${round(wk.coros, 1)} km fra uret, ${round(wk.app, 1)} km logget i appen` : undefined;
        return { date: monday, value, source, ...(detail && { detail }) };
      });
      out.conflicts = runConflicts(data);
      break;
    }
    case 'e1rm':
    case 'topsaet_kg':
    case 'max_reps':
    case 'max_sek':
      out.points = strengthSeries(data, param as string, def.key);
      break;
    case 'mobilitet_diff': {
      const test = data.mobilityTests.find((t) => t.id === param);
      out.unit = test?.unit ?? '';
      out.points = data.measurements
        .filter((m) => alive(m) && m.test_id === param && m.value_right != null && m.value_left != null)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((m) => ({ date: m.date, value: round(m.value_right! - m.value_left!, 2), source: 'traeningsnav', detail: `højre ${m.value_right} · venstre ${m.value_left}` }));
      break;
    }
    case 'smerte_groen_andel': {
      const monitor = data.monitors.find((m) => m.id === param);
      if (!monitor) break;
      const decided = assessPain(data.workouts, data.painScores, monitor).filter((a) => DECIDED.includes(a.light));
      if (!decided.length) break;
      // Ugentlige punkter: andelen grønne af de afgjorte sessioner i de 4 uger til og med ugen (eller i dag).
      for (const monday of weeksFrom(decided[0].date, data.today)) {
        const end = addDays(monday, 6) < data.today ? addDays(monday, 6) : data.today;
        const window = decided.filter((a) => a.date <= end && a.date > addDays(end, -28));
        if (!window.length) continue;
        const green = window.filter((a) => a.light === 'grøn').length;
        out.points.push({ date: end, value: round(green / window.length, 3), source: 'traeningsnav', detail: `${green} af ${window.length} sessioner grønne (4 uger)` });
      }
      break;
    }
    case 'gennemfoert_andel': {
      const weeks = completionByWeek(data);
      weeks.forEach((w, i) => {
        const last4 = weeks.slice(Math.max(0, i - 3), i + 1);
        const planned = last4.reduce((s, x) => s + x.planned, 0);
        const done = last4.reduce((s, x) => s + x.done, 0);
        if (planned) out.points.push({ date: addDays(w.monday, 6) < data.today ? addDays(w.monday, 6) : data.today, value: round(done / planned, 3), source: 'traeningsnav', detail: `${done} af ${planned} sessioner (4 uger)` });
      });
      break;
    }
  }
  return out;
}

/** Metrikker med ét tal pr. uge, som først er færdigt, når ugen er. */
const WEEKLY = new Set(['km_uge', 'langtur_km']);

/**
 * Serien fremdriften regnes på: én værdi pr. dag (manuel over Withings over COROS), og for kropsvægt det 7-dages snit,
 * ikke enkeltvejninger. Km pr. uge og længste løb er uden den igangværende uge: en uge, der lige er begyndt, er ikke
 * et fald.
 */
export function progressSeries(data: ProgressData, key: string, opts: { goal?: string } = {}): SeriesPoint[] {
  if (key === 'kropsvaegt_kg') return metricSeries(data, 'kropsvaegt_7d_snit').points;
  if (WEEKLY.has(key)) return metricSeries(data, key, opts).points.filter((p) => p.date < mondayOf(data.today));
  const def = parseMetricKey(key)?.def;
  return def?.stored ? dailyStored(data.snapshots, key) : metricSeries(data, key, opts).points;
}

// ─── Projektion ─────────────────────────────────────────────────────────────

/** Tendensen bygger på de seneste 6 uger og kræver mindst 4 punkter. */
export const PROJECTION_WINDOW_DAYS = 42;
export const PROJECTION_MIN_POINTS = 4;
/** "Tæt på": projektionen mangler højst 2 % af målværdien (hold-mål: højst én tolerance mere). */
export const NEAR_FRACTION = 0.02;

export interface Criterion {
  direction: Direction;
  target: number;
  tolerance?: number | null;
}

export interface Projection {
  state: ProgressState;
  /** Perioden tendensen bygger på. */
  from: string;
  to: string;
  /** Punkterne tendensen bygger på. */
  points: { date: string; value: number }[];
  /** Ændring pr. uge ifølge tendensen. */
  perWeek: number | null;
  /** Værdien på måldatoen ifølge tendensen. */
  projected: number | null;
  /** Forklaring i ord, fx "Tendens over 7 målinger, 9. nov – 19. dec". */
  reason: string;
}

/** Mindste kvadraters rette linje gennem punkterne (x = dage). */
function linearFit(points: { date: string; value: number }[]) {
  const x0 = points[0].date;
  const xs = points.map((p) => daysBetween(x0, p.date));
  const ys = points.map((p) => p.value);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const slope = sxx === 0 ? 0 : xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx;
  return { at: (date: string) => my + slope * (daysBetween(x0, date) - mx), slope };
}

/** Afstanden fra værdien til målet i den forkerte retning (0 = opfyldt). */
function shortfall(c: Criterion, value: number): number {
  if (c.direction === 'min') return Math.max(0, value - c.target);
  if (c.direction === 'max') return Math.max(0, c.target - value);
  return Math.max(0, Math.abs(value - c.target) - (c.tolerance ?? 0));
}

/**
 * Lineær tendens over de seneste 6 uger (mindst 4 punkter), fremskrevet til måldatoen.
 * opnået: seneste værdi opfylder allerede målet (ikke for hold-mål, der skal holdes til datoen).
 */
export function project(series: { date: string; value: number }[], today: string, targetDate: string, c: Criterion): Projection {
  const from = addDays(today, -(PROJECTION_WINDOW_DAYS - 1));
  const points = series.filter((p) => p.date >= from && p.date <= today).map((p) => ({ date: p.date, value: p.value }));
  const base = { from, to: today, points };
  const latest = points.at(-1);
  if (latest && c.direction !== 'hold' && meetsTarget(c.direction, latest.value, c.target))
    return { ...base, state: 'opnået', perWeek: null, projected: latest.value, reason: 'Seneste værdi opfylder allerede målet' };
  if (points.length < PROJECTION_MIN_POINTS)
    return {
      ...base,
      state: 'for lidt data',
      perWeek: null,
      projected: null,
      reason: `${points.length} ${points.length === 1 ? 'måling' : 'målinger'} de seneste 6 uger; tendensen kræver mindst ${PROJECTION_MIN_POINTS}`,
    };
  const fit = linearFit(points);
  const at = targetDate > today ? targetDate : today;
  const projected = round(fit.at(at), 3);
  const gap = shortfall(c, projected);
  const near = c.direction === 'hold' ? (c.tolerance ?? 0) : Math.abs(c.target) * NEAR_FRACTION;
  const state: ProgressState = gap === 0 ? 'på sporet' : gap <= near ? 'tæt på' : 'bagud';
  return { ...base, from: points[0].date, state, perWeek: round(fit.slope * 7, 3), projected, reason: `Tendens over ${points.length} målinger, ${dayLabel(points[0].date, false)} – ${dayLabel(latest!.date, false)}` };
}

// ─── Km-rampe ───────────────────────────────────────────────────────────────

/** Højst så meget mere end forrige uges faktiske km. */
export const RAMP_LIMIT = 0.1;
const LIGHT_WORDS = /aflastning|deload|let uge|restitution|taper/i;

export interface RampWeek {
  monday: string;
  isoWeek: number;
  /** Planens uge, hvis den aktive plan har en. */
  planWeek: number | null;
  planned: number | null;
  plannedLabel: string | null;
  /** Null for uger der ikke er begyndt. */
  actual: number | null;
  /** Forrige uges faktiske km + 10 %. Null uden km i forrige uge. */
  ceiling: number | null;
  over: boolean;
  /** Planen har en lettere uge her (lavere end ugen før, eller fasen siger aflastning/taper). */
  light: boolean;
  /** Fx "34 km fra uret, 6 km logget i appen". */
  detail: string | null;
}

/** Planlagte km i en planuge: tallet i ugeplanens km (fx "21", "~14", "5 + CT", "9 km + 21,1"), ellers summen af løbenes mål. */
export function plannedKm(week: Week, plan: Plan): number | null {
  const label = week.kmLabel?.match(/\d+(?:[.,]\d+)?/)?.[0];
  if (label) {
    // "9 km + 21,1" (løbsugen): led, der kun er et tal, lægges til. "5 + CT" og "6 + 6 × 20 sek" gør ikke.
    const extra = week.kmLabel!.split('+').slice(1).map((t) => t.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:km)?\s*$/)?.[1]);
    return round([label, ...extra].reduce((sum, t) => sum + (t ? Number(t.replace(',', '.')) : 0), 0), 1);
  }
  const km = week.sessions
    .filter((s) => plan.sessions.find((x) => x.id === s.sessionId)?.kind === 'løb' && s.targetKm && !s.optional)
    .reduce((sum, s) => sum + (s.targetKm!.min + s.targetKm!.max) / 2, 0);
  return km || null;
}

/** Planlagte og faktiske km pr. uge fra `from` til `to`, med loftet +10 % fra forrige uges faktiske km. */
export function kmRamp(data: ProgressData, from: string, to: string): RampWeek[] {
  const weeks = runWeeks(data);
  const out: RampWeek[] = [];
  let prevPlanned: number | null = null;
  // Forrige uges km til loftet for første uge.
  let prevActual: number | null = data.today >= addDays(mondayOf(from), -7) ? round(weeks.get(addDays(mondayOf(from), -7))?.km ?? 0, 1) : null;
  for (const monday of weeksFrom(from, to)) {
    const planWeek = data.plan?.weeks.find((w) => w.startDate === monday) ?? null;
    const planned = planWeek && data.plan ? plannedKm(planWeek, data.plan) : null;
    const before = data.plan?.weeks.find((w) => w.startDate === addDays(monday, -7));
    const plannedBefore = before && data.plan ? plannedKm(before, data.plan) : prevPlanned;
    const light = !!planWeek && ((planned != null && plannedBefore != null && planned < plannedBefore * 0.9) || LIGHT_WORDS.test(`${planWeek.phase} ${planWeek.focus ?? ''}`));
    const started = monday <= data.today;
    const wk = weeks.get(monday);
    const actual = started ? round(wk?.km ?? 0, 1) : null;
    const ceiling = prevActual ? round(prevActual * (1 + RAMP_LIMIT), 1) : null;
    out.push({
      monday,
      isoWeek: isoWeek(monday),
      planWeek: planWeek?.weekNo ?? null,
      planned,
      plannedLabel: planWeek?.kmLabel ?? null,
      actual,
      ceiling,
      over: actual != null && ceiling != null && actual > ceiling + 0.05,
      light,
      detail: wk && wk.coros && wk.app ? `${round(wk.coros, 1)} km fra uret, ${round(wk.app, 1)} km logget i appen` : null,
    });
    prevPlanned = planned;
    prevActual = actual;
  }
  return out;
}

// ─── Smerte lige nu ─────────────────────────────────────────────────────────

export interface PainNow {
  monitorId: number;
  label: string;
  light: 'gul' | 'rød';
  /** Første session i den nuværende række af gule/røde. */
  since: string;
}

/** Monitors der er gule eller røde lige nu (seneste afgjorte session). Står øverst, før al fremdrift. */
export function painNow(data: ProgressData): PainNow[] {
  const out: PainNow[] = [];
  for (const m of data.monitors.filter((x) => x.active)) {
    const decided = assessPain(data.workouts, data.painScores, m).filter((a) => DECIDED.includes(a.light));
    const last = decided.at(-1);
    if (!last || last.light === 'grøn') continue;
    let i = decided.length - 1;
    while (i > 0 && decided[i - 1].light !== 'grøn') i--;
    out.push({ monitorId: m.id, label: m.label, light: last.light as 'gul' | 'rød', since: decided[i].date });
  }
  return out;
}

// ─── Fremdrift pr. mål ──────────────────────────────────────────────────────

/** En vægt-takt over så mange kg pr. uge får en neutral note. */
export const FAST_WEIGHT_RATE = 0.5;

export interface GoalProgress {
  uuid: string;
  daysLeft: number;
  criterion: { metricKey: string; name: string; unit: string; direction: Direction; target: number; tolerance: number | null; text: string } | null;
  baseline: { value: number; date: string; source: PointSource | null } | null;
  latest: { value: number; date: string; source: PointSource; ageDays: number; stale: boolean } | null;
  /** Null for et mål uden tal (dets procesmål viser fremdriften). */
  projection: Projection | null;
  /** Den takt målet kræver fra seneste værdi, pr. uge (fx kg/uge for vægt). */
  requiredPerWeek: number | null;
  /** Faktisk tid på løbsdagen, når løbet er logget (med et ur: med COROS-aktivitet). */
  raceResult: { date: string; durationSec: number; distanceKm: number } | null;
  processGoals: string[];
  milestones: string[];
  /** Neutrale noter, fx "Øvelsen er ikke i den aktive plan" eller "Seneste måling er 19 dage gammel". */
  notes: string[];
}

const SIGN = { min: '≤', max: '≥', hold: '=' } as const;

export function criterionText(metricKey: string, direction: Direction, target: number, tolerance?: number | null, unitOverride?: string): string {
  const def = parseMetricKey(metricKey)?.def;
  const name = def?.name ?? metricKey;
  if (direction === 'hold') return `${name} ${formatMetric(metricKey, target, unitOverride)} ± ${formatMetric(metricKey, tolerance ?? 0, unitOverride).replace(/^(\S+).*$/, '$1')}`;
  return `${name} ${SIGN[direction]} ${formatMetric(metricKey, target, unitOverride)}`;
}

export function goalProgress(data: ProgressData, goal: Goal): GoalProgress {
  const children = data.goals.filter((g) => alive(g) && g.parent_uuid === goal.uuid).map((g) => g.uuid);
  const milestones = data.milestones.filter((m) => alive(m) && m.goal_uuid === goal.uuid).map((m) => m.uuid);
  const notes: string[] = [];
  if (goal.kind === 'styrke' && goal.exercise_id && data.plan && !data.plan.exercises.some((e) => e.id === goal.exercise_id))
    notes.push('Øvelsen er ikke i den aktive plan');

  const raceDays = new Set(data.milestones.filter((m) => alive(m) && m.kind === 'løb' && m.goal_uuid === goal.uuid).map((m) => m.date));
  const race = timedRaces(data, raceDays)[0];
  const base = {
    uuid: goal.uuid,
    daysLeft: daysBetween(data.today, goal.target_date),
    raceResult: race ? { date: race.date, durationSec: race.duration_sec!, distanceKm: race.distance_km! } : null,
    processGoals: children,
    milestones,
    notes,
  };
  if (!goal.metric_key || goal.target_value == null || !goal.direction)
    return { ...base, criterion: null, baseline: null, latest: null, projection: null, requiredPerWeek: null };

  const def = parseMetricKey(goal.metric_key)?.def;
  const unit = goal.unit ?? def?.unit ?? '';
  const c: Criterion = { direction: goal.direction, target: goal.target_value, tolerance: goal.target_tolerance };
  const series = progressSeries(data, goal.metric_key, { goal: goal.uuid });
  // Er målet allerede nået i den igangværende uge, tæller den med.
  if (WEEKLY.has(goal.metric_key) && goal.direction === 'max') {
    const running = metricSeries(data, goal.metric_key).points.find((p) => p.date === mondayOf(data.today));
    if (running && meetsTarget('max', running.value, goal.target_value)) series.push(running);
  }
  const last = series.at(-1);
  const ageDays = last ? daysBetween(last.date, data.today) : 0;
  const stale = !!last && !!def?.stored && ageDays > STALE_AFTER_DAYS;
  if (stale) notes.push(`Seneste måling er ${ageDays} dage gammel`);
  if (!last) notes.push('Ingen målinger endnu');

  const first = series[0];
  const baseline =
    goal.baseline_value != null && goal.baseline_date
      ? { value: goal.baseline_value, date: goal.baseline_date, source: null }
      : first
        ? { value: first.value, date: first.date, source: first.source }
        : null;

  const weeksLeft = base.daysLeft / 7;
  const requiredPerWeek = last && weeksLeft > 0 && goal.direction !== 'hold' ? round((goal.target_value - last.value) / weeksLeft, 3) : null;
  if (goal.metric_key.startsWith('kropsvaegt') && requiredPerWeek != null && Math.abs(requiredPerWeek) > FAST_WEIGHT_RATE)
    notes.push('Det er en hurtig takt ved siden af løbetræning');

  return {
    ...base,
    criterion: {
      metricKey: goal.metric_key,
      name: def?.name ?? goal.metric_key,
      unit,
      direction: goal.direction,
      target: goal.target_value,
      tolerance: goal.target_tolerance,
      text: criterionText(goal.metric_key, goal.direction, goal.target_value, goal.target_tolerance, unit),
    },
    baseline,
    latest: last ? { value: last.value, date: last.date, source: last.source, ageDays, stale } : null,
    projection: project(series, data.today, goal.target_date, c),
    requiredPerWeek,
  };
}

/** Den seneste værdi på eller før en dato (baseline for et nyt mål). */
export function latestValue(data: ProgressData, key: string, onOrBefore: string): SeriesPoint | null {
  return progressSeries(data, key).filter((p) => p.date <= onOrBefore).at(-1) ?? null;
}

// ─── Blokke (planversioner) ─────────────────────────────────────────────────

export interface PlanBlock {
  /** Seneste version af blokken. */
  version: number;
  title: string;
  start: string;
  end: string;
  goalUuid: string | null;
  active: boolean;
}

/**
 * Planversioner samlet til blokke: versioner med samme titel og startdato er én blok (en ændring af planen er ikke
 * en ny blok). Blokkens mål er det seneste mål sat på en af dens versioner.
 *
 * Blokkene overlapper aldrig: den aktive plan går forud, derefter den nyeste version. En afløst blok slutter dagen før
 * den nye begynder, og falder helt væk, hvis den først skulle være begyndt inde i den nye.
 */
export function planBlocks(versions: { version: number; title: string; start: string; end: string; goalUuid: string | null; active: boolean }[]): PlanBlock[] {
  const blocks = new Map<string, PlanBlock>();
  for (const v of [...versions].sort((a, b) => a.version - b.version)) {
    const key = `${v.start}|${v.title}`;
    const prev = blocks.get(key);
    blocks.set(key, { ...v, goalUuid: v.goalUuid ?? prev?.goalUuid ?? null, active: v.active || (prev?.active ?? false) });
  }
  const kept: PlanBlock[] = [];
  for (const b of [...blocks.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.version - a.version)) {
    if (kept.some((k) => k.start <= b.start && b.start <= k.end)) continue;
    const next = kept.filter((k) => k.start > b.start && k.start <= b.end).map((k) => k.start).sort()[0];
    kept.push(next ? { ...b, end: addDays(next, -1) } : b);
  }
  return kept.sort((a, b) => a.start.localeCompare(b.start));
}

// ─── Oversigt og detalje ────────────────────────────────────────────────────

const PRIORITY_ORDER = { A: 0, B: 1, C: 2 } as const;

export interface GoalSummary {
  goal: Goal;
  progress: GoalProgress;
}

export interface CorosAge {
  date: string;
  ageDays: number;
  /** Ældre end 10 dage: appen og Claude siger det. */
  stale: boolean;
}

export interface GoalOverview {
  today: string;
  /** Gule og røde monitors lige nu. Vises før al fremdrift. */
  pain: PainNow[];
  /** Det nærmeste aktive A-mål (ikke procesmål). */
  next: GoalSummary | null;
  /** Aktive mål (uden procesmål, som hører under deres mål), efter prioritet og dato. */
  active: GoalSummary[];
  /** Opnået, ikke nået eller droppet; nyeste først. */
  closed: GoalSummary[];
  /** Pausede mål. */
  paused: GoalSummary[];
  /** Milepæle de næste 14 dage (inkl. blokeringer der er i gang). */
  upcoming: GoalMilestone[];
  /** Nyeste måling fra COROS. Mangler, når atleten ikke bruger COROS. */
  coros?: CorosAge | null;
}

/** Undefined, når atleten ikke bruger COROS. */
export function corosAge(data: Pick<ProgressData, 'snapshots' | 'today' | 'usesCoros'>): CorosAge | null | undefined {
  if (data.usesCoros === false) return undefined;
  const latest = data.snapshots.filter((s) => alive(s) && s.source === 'coros').reduce<string | null>((max, s) => (!max || s.date > max ? s.date : max), null);
  if (!latest) return null;
  const ageDays = daysBetween(latest, data.today);
  return { date: latest, ageDays, stale: ageDays > STALE_AFTER_DAYS };
}

export function upcomingMilestones(data: Pick<ProgressData, 'milestones' | 'today'>, days = 14): GoalMilestone[] {
  const end = addDays(data.today, days);
  return data.milestones.filter((m) => alive(m) && m.date <= end && (m.end_date ?? m.date) >= data.today).sort((a, b) => a.date.localeCompare(b.date));
}

export function goalOverview(data: ProgressData): GoalOverview {
  const goals = data.goals.filter(alive);
  const summary = (g: Goal): GoalSummary => ({ goal: g, progress: goalProgress(data, g) });
  const top = goals.filter((g) => !g.parent_uuid);
  const active = top
    .filter((g) => g.status === 'aktiv')
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.target_date.localeCompare(b.target_date))
    .map(summary);
  const next = active.filter((s) => s.goal.priority === 'A' && s.goal.target_date >= data.today).sort((a, b) => a.goal.target_date.localeCompare(b.goal.target_date))[0] ?? null;
  return {
    today: data.today,
    pain: painNow(data),
    next,
    active,
    closed: top
      .filter((g) => g.status === 'opnået' || g.status === 'ikke nået' || g.status === 'droppet')
      .sort((a, b) => b.target_date.localeCompare(a.target_date))
      .map(summary),
    paused: top.filter((g) => g.status === 'pauset').map(summary),
    upcoming: upcomingMilestones(data),
    coros: corosAge(data),
  };
}

export interface GoalDetail extends GoalSummary {
  pain: PainNow[];
  /** Kriteriets serie (for kropsvægt: enkeltvejningerne; 7-dages snittet ligger i `trend`). */
  series: MetricSeries | null;
  /** 7-dages snit for vægtmål. */
  trend: MetricSeries | null;
  processGoals: GoalSummary[];
  milestones: GoalMilestone[];
  /** Km-rampe for løbsmål: 8 uger tilbage til måldatoen (højst 30 uger). */
  ramp: RampWeek[] | null;
  coros?: CorosAge | null;
}

export function goalDetail(data: ProgressData, uuid: string): GoalDetail | null {
  const goal = data.goals.find((g) => alive(g) && g.uuid === uuid);
  if (!goal) return null;
  const series = goal.metric_key ? metricSeries(data, goal.metric_key, { goal: goal.uuid }) : null;
  const rampFrom = addDays(mondayOf(data.today), -7 * 8);
  const rampTo = [goal.target_date, addDays(rampFrom, 7 * 30)].sort()[0];
  return {
    goal,
    progress: goalProgress(data, goal),
    pain: painNow(data),
    series,
    trend: goal.metric_key === 'kropsvaegt_kg' ? metricSeries(data, 'kropsvaegt_7d_snit') : null,
    processGoals: data.goals.filter((g) => alive(g) && g.parent_uuid === goal.uuid).map((g) => ({ goal: g, progress: goalProgress(data, g) })),
    milestones: data.milestones.filter((m) => alive(m) && m.goal_uuid === goal.uuid).sort((a, b) => a.date.localeCompare(b.date)),
    ramp: goal.kind === 'løb' ? kmRamp(data, rampFrom, rampTo < rampFrom ? rampFrom : rampTo) : null,
    coros: corosAge(data),
  };
}

/** Tidslinjen: blokke, mål og milepæle der overlapper [from, to]. */
export interface Timeline {
  from: string;
  to: string;
  blocks: PlanBlock[];
  goals: Goal[];
  milestones: GoalMilestone[];
}
