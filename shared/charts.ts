// Graferne i Mål: én samlet pakke data, så appen (egen atlet, offline fra IndexedDB) og API'et (træner) viser det samme.
// Kun data der findes: ingen udglatning ud over 7-dages snittet for vægt, ingen interpolation.
import type { Goal } from './goals';
import { assessPain } from './pain';
import { addDays, corosAge, kmRamp, metricSeries, mondayOf, type CorosAge, type MetricSeries, type ProgressData, type RampWeek } from './progress';
import { BODY_METRICS, metricKey } from './metrics';
import { progressionData, type ProgressionData } from './fremgang';

/** Løbsformens metrikker, i den rækkefølge de vælges. */
export const FORM_KEYS = ['prognose_halvmaraton_sek', 'prognose_10km_sek', 'prognose_5km_sek', 'prognose_maraton_sek', 'vo2max'] as const;

export interface PainPoint {
  date: string;
  monitorId: number;
  label: string;
  /** Score under træning (0–10), hvis der er en. */
  during: number | null;
  morning: number | null;
  light: string;
}

export interface StrengthChart {
  exerciseId: string;
  name: string;
  /** Målet for øvelsen, hvis der er et aktivt styrkemål. */
  goal: Pick<Goal, 'uuid' | 'title' | 'target_value' | 'metric_key' | 'target_date'> | null;
  series: MetricSeries;
}

export interface ChartsData {
  today: string;
  /** Km pr. uge: 12 uger tilbage til 4 frem, med plan, loft (+10 %) og lette uger. */
  km: RampWeek[];
  /** Løbsform: serierne der har data (prognoser og VO2max), i FORM_KEYS-rækkefølge. Målets metrik først. */
  form: MetricSeries[];
  /** Tærskel: tempo og puls fra COROS, og tærskelpulsen i profilen (hent_profil). */
  threshold: { pace: MetricSeries; hr: MetricSeries; profileHr: number | null };
  /** Styrke pr. øvelse (beregnet 1RM): øvelser med et aktivt mål først, så planens øvrige med data. */
  strength: StrengthChart[];
  /** Vægt: enkeltvejninger, 7-dages snit og målet (interval for hold-mål). */
  weight: { daily: MetricSeries; avg: MetricSeries; /** Fedtprocent og muskelmasse, dem der har data. */ body: MetricSeries[]; goal: Pick<Goal, 'uuid' | 'title' | 'direction' | 'target_value' | 'target_tolerance' | 'target_date'> | null };
  /** Belastning vs. smerte: COROS' træningsbelastning (eller km pr. uge uden den) og smertescorerne under træning. */
  load: { load: MetricSeries; pain: PainPoint[] };
  /** Restitution: to små grafer med hver sin akse. */
  recovery: { hrv: MetricSeries; restingHr: MetricSeries };
  /** Fremgang: km mod planen, de fulgte øvelser og vægten. */
  progression: ProgressionData;
  /** Mangler, når atleten ikke bruger COROS. */
  coros?: CorosAge | null;
}

const WEEKS_BACK = 12;
const WEEKS_AHEAD = 4;
const MAX_STRENGTH = 12;

export function chartsData(data: ProgressData, profileThresholdHr: number | null): ChartsData {
  const monday = mondayOf(data.today);
  const from = addDays(monday, -7 * WEEKS_BACK);
  const since = (s: MetricSeries): MetricSeries => ({ ...s, points: s.points.filter((p) => p.date >= addDays(data.today, -365)), conflicts: s.conflicts.filter((c) => c.date >= addDays(data.today, -365)) });
  const active = data.goals.filter((g) => !g.deleted_at && g.status === 'aktiv');
  const nextA = active.filter((g) => g.priority === 'A' && g.target_date >= data.today).sort((a, b) => a.target_date.localeCompare(b.target_date))[0];

  // Løbsform: målets metrik først, hvis det er en af formens.
  const formKeys = [...FORM_KEYS].sort((a, b) => (b === nextA?.metric_key ? 1 : 0) - (a === nextA?.metric_key ? 1 : 0));
  const form = formKeys.map((k) => since(metricSeries(data, k))).filter((s) => s.points.length > 0);

  // Styrke: øvelser med aktive mål, så planens øvrige øvelser med data.
  const goalExercises = active.filter((g) => g.kind === 'styrke' && g.exercise_id).sort((a, b) => a.priority.localeCompare(b.priority) || a.target_date.localeCompare(b.target_date));
  const ids = [...new Set([...goalExercises.map((g) => g.exercise_id!), ...(data.plan?.exercises ?? []).map((e) => e.id)])];
  const strength: StrengthChart[] = [];
  for (const id of ids) {
    if (strength.length >= MAX_STRENGTH) break;
    const series = since(metricSeries(data, metricKey('e1rm', id)));
    const goal = goalExercises.find((g) => g.exercise_id === id) ?? null;
    if (!series.points.length && !goal) continue;
    strength.push({
      exerciseId: id,
      name: data.plan?.exercises.find((e) => e.id === id)?.name ?? id,
      goal: goal && { uuid: goal.uuid, title: goal.title, target_value: goal.target_value, metric_key: goal.metric_key, target_date: goal.target_date },
      series,
    });
  }

  const weightGoal = active.filter((g) => g.metric_key?.startsWith('kropsvaegt') && g.target_value != null).sort((a, b) => a.priority.localeCompare(b.priority) || a.target_date.localeCompare(b.target_date))[0];

  const corosLoad = metricSeries(data, 'traeningsbelastning_7d');
  const pain: PainPoint[] = data.monitors
    .filter((m) => m.active)
    .flatMap((m) =>
      assessPain(data.workouts, data.painScores, m)
        .filter((a) => a.date >= from && (a.during != null || a.morning != null))
        .map((a) => ({ date: a.date, monitorId: m.id, label: m.label, during: a.during, morning: a.morning, light: a.light })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    today: data.today,
    km: kmRamp(data, from, addDays(monday, 7 * WEEKS_AHEAD)),
    form,
    threshold: { pace: since(metricSeries(data, 'taerskeltempo_sek_km')), hr: since(metricSeries(data, 'taerskelpuls')), profileHr: profileThresholdHr },
    strength,
    weight: {
      daily: since(metricSeries(data, 'kropsvaegt_kg')),
      avg: since(metricSeries(data, 'kropsvaegt_7d_snit')),
      body: BODY_METRICS.map((k) => since(metricSeries(data, k))).filter((s) => s.points.length > 0),
      goal: weightGoal ? { uuid: weightGoal.uuid, title: weightGoal.title, direction: weightGoal.direction, target_value: weightGoal.target_value, target_tolerance: weightGoal.target_tolerance, target_date: weightGoal.target_date } : null,
    },
    load: {
      load: corosLoad.points.length ? { ...corosLoad, points: corosLoad.points.filter((p) => p.date >= from) } : { ...metricSeries(data, 'km_uge'), points: metricSeries(data, 'km_uge').points.filter((p) => p.date >= from) },
      pain,
    },
    recovery: { hrv: since(metricSeries(data, 'hrv_nat')), restingHr: since(metricSeries(data, 'hvilepuls')) },
    progression: progressionData(data),
    coros: corosAge(data),
  };
}
