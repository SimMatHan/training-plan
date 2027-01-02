// Reglerne bag I dag: hvilket smertelys der gælder nu, hvorfor det er rødt, og hvilken farve dagen har. Selve farverne og
// grænserne kommer fra shared/pain.ts og shared/painRules.ts; her vælges kun, hvad siden viser.
import type { PainAssessment } from '../../shared/pain';
import { morningScale, trafficLight, type PainLight, type PainThresholds } from '../../shared/painRules';
import type { Session } from '../../shared/plan.schema';
import type { PainScore } from '../../shared/records.schema';
import type { DayEntry, DayState } from './calendar';

/** Dagens farve: styrke pink, løb orange, mobilitet grøn, hviledag indigo. Gul eller rød smerte: gråt. */
export type Tone = 'strength' | 'run' | 'mobility' | 'rest' | 'pain';

/** Farven for en type pas: styrke pink, løb og cardio orange, mobilitet grøn. */
export const toneOfKind = (kind: Session['kind']): Exclude<Tone, 'rest' | 'pain'> => (kind === 'styrke' ? 'strength' : kind === 'mobilitet' ? 'mobility' : 'run');

const DECIDED: PainLight[] = ['grøn', 'gul', 'rød'];
export const isAlert = (light: PainLight | undefined): light is 'gul' | 'rød' => light === 'gul' || light === 'rød';

/**
 * Det lys, der gælder nu for én monitor: den seneste vurdering med en farve, hvis den er gul eller rød (samme regel som
 * painNow i shared/progress.ts), ellers den seneste vurdering. En gul lyske bliver altså ved med at være gul, mens en ny
 * træning venter på sin morgenscore. `assessments` er én monitors, ældste først.
 */
export function currentAssessment(assessments: readonly PainAssessment[]): PainAssessment | undefined {
  const decided = assessments.findLast((a) => DECIDED.includes(a.light));
  return decided && isAlert(decided.light) ? decided : assessments.at(-1);
}

/** Om lyset er rødt, fordi det var gult to gange i træk, og ikke på grund af scoren selv. */
export const redByStreak = (a: PainAssessment, t: PainThresholds) => a.light === 'rød' && trafficLight({ under: a.during, morning: a.morning }, t) !== 'rød';

/** De seneste morgenscorer for en monitor, ældste først, med farven for hver efter monitorens grænser. */
export function recentMornings(scores: readonly PainScore[], monitorId: number, t: PainThresholds, n = 5): { date: string; score: number; light: PainLight }[] {
  return scores
    .filter((s) => !s.deleted_at && s.kind === 'morgen' && s.monitor_id === monitorId)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-n)
    .map((s) => ({ date: s.date, score: s.score, light: trafficLight({ under: 0, morning: s.score }, t) }));
}

/** Morgenscoren i ord efter monitorens grænser, fx "normal ømhed" (ordene fra morningScale i shared/painRules.ts). */
export function morningWord(score: number, t: PainThresholds): string | undefined {
  for (const part of morningScale(t).split(' · ')) {
    const m = /^(\d+)(?:–(\d+)|(\+))? (.+)$/.exec(part);
    if (m && score >= Number(m[1]) && (m[3] || score <= Number(m[2] ?? m[1]))) return m[4];
  }
  return undefined;
}

/** Dagens farve: gråt ved gul eller rød smerte, ellers dagens første pas; uden pas er det hviledag. */
export function dayTone(kinds: readonly Session['kind'][], lights: readonly (PainLight | undefined)[]): Tone {
  if (lights.some(isAlert)) return 'pain';
  return kinds.length ? toneOfKind(kinds[0]) : 'rest';
}

export type DotKind = 'done' | 'planned' | 'missed';
const DOT: Record<DayState, DotKind> = { lavet: 'done', 'i-gang': 'planned', planlagt: 'planned', misset: 'missed', 'sprunget-over': 'missed' };
const STATE_WORD: Record<DayState, string> = { lavet: 'lavet', 'i-gang': 'i gang', planlagt: 'planlagt', misset: 'misset', 'sprunget-over': 'sprunget over' };

const TYPE_TONE = { styrke: 'strength', løb: 'run', cardio: 'run', mobilitet: 'mobility' } as const;

/** Et pas' farve: planens slags, ellers træningens. */
export const toneOfEntry = (e: DayEntry): Tone => (e.session ? toneOfKind(e.session.kind) : e.workout ? TYPE_TONE[e.workout.type] : 'rest');

/** Prikkerne under en dag i ugebåndet, højst tre, og hele dagen i ord til skærmlæseren. */
export function dayDots(entries: readonly DayEntry[]): { dots: { kind: DotKind; tone: Tone }[]; text: string } {
  return {
    dots: entries.slice(0, 3).map((e) => ({ kind: DOT[e.state], tone: toneOfEntry(e) })),
    text: entries.length ? entries.map((e) => `${e.title} ${STATE_WORD[e.state]}`).join(', ') : 'fri',
  };
}
