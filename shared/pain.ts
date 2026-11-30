// Smerte-trafiklys pr. monitor (fx "Venstre lyske") over træningerne. Ren logik, brugt af appen, services,
// MCP og kalenderfeedet. Selve reglen og grænserne står i shared/painRules.ts; her samles scorerne pr.
// træning, og lyset beregnes ved læsning, så al historik altid følger den gældende regel.
import { morningTrend, thresholdsOf, trafficLight, type MorningTrend, type PainLight, type PainThresholds } from './painRules';
import type { PainScore, Workout } from './records.schema';

export type { PainLight } from './painRules';

/** Det reglen skal vide om en monitor: id og grænser (uden grænser gælder standardværdierne). */
export interface PainMonitor {
  id: number;
  thresholds?: PainThresholds | null;
}

export interface PainAssessment {
  monitorId: number;
  workoutUuid: string;
  date: string;
  weekNo: number | null;
  plannedSessionId: string | null;
  /** Scoren under træningen; null når kun morgenscoren er givet. */
  during: number | null;
  morning: number | null;
  light: PainLight;
}

export function nextDay(date: string): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
}

const live = (s: PainScore) => !s.deleted_at;

/** Under-scoren for en træning og monitor. */
export const duringScore = (scores: PainScore[], workoutUuid: string, monitorId: number) =>
  scores.find((s) => live(s) && s.kind === 'under' && s.monitor_id === monitorId && s.workout_uuid === workoutUuid);

/** Morgenscoren efter en træning: knyttet til træningen, ellers morgenens score uden træning. */
export function morningScore(scores: PainScore[], w: Pick<Workout, 'uuid' | 'date'>, monitorId: number): PainScore | undefined {
  const morning = scores.filter((s) => live(s) && s.kind === 'morgen' && s.monitor_id === monitorId);
  return morning.find((s) => s.workout_uuid === w.uuid) ?? morning.find((s) => s.date === nextDay(w.date) && !s.workout_uuid);
}

/** Træninger der vurderes: styrke, løb og cardio. */
export const isAssessableWorkout = (w: Workout) => !w.deleted_at && w.type !== 'mobilitet';

const byTime = (a: Workout, b: Workout) => a.date.localeCompare(b.date) || (a.started_at ?? '').localeCompare(b.started_at ?? '');

/**
 * Vurderer én monitor over alle træninger i kronologisk rækkefølge. En træning er med, når den har en score
 * for monitoren (under eller morgen). "Gul to i træk" ser på samme monitors forrige vurderede træning.
 */
export function assessPain(workouts: Workout[], scores: PainScore[], monitor: PainMonitor): PainAssessment[] {
  const t = thresholdsOf(monitor);
  const out: PainAssessment[] = [];
  for (const w of workouts.filter(isAssessableWorkout).sort(byTime)) {
    const during = duringScore(scores, w.uuid, monitor.id)?.score ?? null;
    const morningRecord = morningScore(scores, w, monitor.id);
    const morning = morningRecord?.score ?? null;
    // Uden score under tæller træningen kun, når en morgenscore er knyttet direkte til den (så en løbetur fra
    // Strava uden scorer ikke får "ukendt" for en morgenscore, der hørte til gårsdagens styrke).
    if (during === null && morningRecord?.workout_uuid !== w.uuid) continue;
    const light = trafficLight({ under: during, morning }, t, out.at(-1)?.light);
    out.push({ monitorId: monitor.id, workoutUuid: w.uuid, date: w.date, weekNo: w.week_no, plannedSessionId: w.planned_session_id, during, morning, light });
  }
  return out;
}

/** Alle monitors' vurderinger samlet. */
export const assessAllPain = (workouts: Workout[], scores: PainScore[], monitors: PainMonitor[]) => monitors.flatMap((m) => assessPain(workouts, scores, m));

/** Tendensen i en monitors morgenscorer (shared/painRules.ts): de sidste 7 dage mod de 7 før. */
export const morningTrendFor = (scores: PainScore[], monitorId: number, today: string): MorningTrend =>
  morningTrend(
    scores.filter((s) => live(s) && s.kind === 'morgen' && s.monitor_id === monitorId),
    today,
  );

const SEVERITY: Record<PainLight, number> = { grøn: 0, afventer: 1, ukendt: 2, gul: 3, rød: 4 };

export const worstLight = (lights: PainLight[]): PainLight | undefined =>
  lights.length ? lights.reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a)) : undefined;

/** Det værste lys pr. træning på tværs af monitors (til prikker og status). */
export function worstByWorkout(assessments: PainAssessment[]): Map<string, PainAssessment> {
  const out = new Map<string, PainAssessment>();
  for (const a of assessments) {
    const prev = out.get(a.workoutUuid);
    if (!prev || SEVERITY[a.light] > SEVERITY[prev.light]) out.set(a.workoutUuid, a);
  }
  return out;
}

/**
 * Morgenspørgsmålene i dag: for hver monitor gårsdagens seneste vurderbare træning med en
 * under-score, hvis morgenens score for monitoren ikke er givet endnu.
 */
export function pendingMorningChecks(workouts: Workout[], scores: PainScore[], monitorIds: number[], today: string): { monitorId: number; workout: Workout }[] {
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  const out: { monitorId: number; workout: Workout }[] = [];
  for (const monitorId of monitorIds) {
    if (scores.some((s) => live(s) && s.kind === 'morgen' && s.monitor_id === monitorId && s.date === today)) continue;
    const workout = workouts
      .filter((w) => isAssessableWorkout(w) && w.date === yesterday && duringScore(scores, w.uuid, monitorId))
      .sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))[0];
    if (workout) out.push({ monitorId, workout });
  }
  return out;
}

/** Porten efter rehab: "Port til uge 5: grønt i uge 3 og 4." → { toWeek: 5, weeks: [3, 4] }. */
export function parseGate(gate: string | undefined): { toWeek: number; weeks: number[] } | undefined {
  const m = gate?.match(/Port til uge (\d+)/);
  if (!m) return undefined;
  const toWeek = Number(m[1]);
  const weeks = gate!.match(/grønt i uge (\d+) og (\d+)/)?.slice(1).map(Number) ?? [toWeek - 2, toWeek - 1];
  return { toWeek, weeks };
}
