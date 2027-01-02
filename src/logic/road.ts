// Vejen til målet: hvor i dag og milepælene ligger mellem begyndelsen og måldatoen, og hvilke navne der er plads til.
import { MILESTONE_KIND_LABEL, type GoalMilestone, type MilestoneKind } from '../../shared/goals';

export interface RoadStop {
  kind: 'i-dag' | 'mål' | MilestoneKind;
  date: string;
  title: string;
  /** 0 er begyndelsen, 1 er måldatoen. */
  at: number;
  /** Navnet på vejen; null, når der ikke er plads (det står stadig i teksten til VoiceOver). */
  label: string | null;
}

const ms = (d: string) => Date.parse(d + 'T00:00:00Z');
/** Navne, der ikke kan stå under en prik, bliver til slagsen. */
const MAX_LABEL = 13;
/** Hvor bredt et navn fylder, som andel af vejen (ca. 7 px pr. tegn på 310 px). */
const room = (label: string) => (label.length * 7 + 10) / 310;

/** Stoppene på vejen i datoorden. I dag og målet får altid navn; milepælene får det, hvis der er plads, løb og test først. */
export function roadStops(goal: { target_date: string }, start: string, today: string, milestones: readonly GoalMilestone[]): RoadStop[] {
  const t0 = ms(start < today ? start : today);
  const t1 = Math.max(ms(goal.target_date), t0 + 86_400_000);
  const at = (d: string) => Math.min(1, Math.max(0, (ms(d) - t0) / (t1 - t0)));
  const fixed: RoadStop[] = [
    { kind: 'i-dag', date: today, title: 'I dag', at: at(today), label: 'I dag' },
    { kind: 'mål', date: goal.target_date, title: 'Mål', at: 1, label: 'Mål' },
  ];
  const between = milestones
    .filter((m) => !m.deleted_at && m.date > today && m.date < goal.target_date)
    .map<RoadStop>((m) => ({ kind: m.kind, date: m.date, title: m.title, at: at(m.date), label: null }));
  const rank = (k: RoadStop['kind']) => ['løb', 'test', 'blokering', 'checkpoint', 'aftale'].indexOf(k);
  const named = [...fixed];
  for (const s of [...between].sort((a, b) => rank(a.kind) - rank(b.kind) || a.at - b.at)) {
    const label = s.title.length <= MAX_LABEL ? s.title : MILESTONE_KIND_LABEL[s.kind as MilestoneKind];
    if (named.some((n) => Math.abs(n.at - s.at) < (room(n.label!) + room(label)) / 2)) continue;
    s.label = label;
    named.push(s);
  }
  return [...fixed, ...between].sort((a, b) => a.at - b.at || (a.kind === 'i-dag' ? -1 : 1));
}

/** Vejens form i et felt på 326 × 64: den bugter sig op mod målet. */
const CURVE: [number, number][] = [[0, 54], [0.38, 22], [0.72, 40], [1, 12]];

export function roadY(at: number): number {
  const i = Math.max(1, CURVE.findIndex(([x]) => x >= at));
  const [x0, y0] = CURVE[i - 1];
  const [x1, y1] = CURVE[i];
  const k = (at - x0) / (x1 - x0);
  return y0 + (y1 - y0) * (0.5 - Math.cos(Math.PI * k) / 2);
}
