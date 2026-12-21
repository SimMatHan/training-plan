// Mål og milepæle i kalenderfeedet (fase 6). Ren logik uden D1.
//
//   mål          "🎯 Prag halvmaraton (A)" heldag på måldatoen
//   milepæle     🏁 løb, ✅ checkpoint, 📏 test, 📌 aftale; ⛔ blokering over flere dage
//
// Har et mål en løb-milepæl samme dag, vises kun 🏁 (med prioriteten i beskrivelsen), så løbet ikke står to gange.
// UID'er er goal-<uuid> og ms-<uuid> og ændrer sig aldrig; SEQUENCE og LAST-MODIFIED følger updated_at, så en ny
// dato opdaterer eventet. Slettede og droppede mål (og deres milepæle) er ikke i feedet, så kalenderen fjerner dem.
// Procesmål står ikke i kalenderen (de hører til deres mål og har samme dato).
import { dayLabel, MILESTONE_EMOJI, type Goal, type GoalMilestone } from '../../shared/goals';
import { criterionText } from '../../shared/progress';
import { sequenceOf, UID_DOMAIN, type CalendarEvent } from './feed';

export interface GoalFeedInput {
  goals: Goal[];
  milestones: GoalMilestone[];
  showGoals: boolean;
  showMilestones: boolean;
}

export const goalUid = (uuid: string) => `goal-${uuid}@${UID_DOMAIN}`;
export const milestoneUid = (uuid: string) => `ms-${uuid}@${UID_DOMAIN}`;

const ts = (iso: string) => Date.parse(iso);
const PRIORITY_TEXT = { A: 'A-mål', B: 'B-mål', C: 'C-mål' } as const;

const MILESTONE_SUMMARY: Record<GoalMilestone['kind'], (title: string) => string> = {
  løb: (t) => `🏁 ${t}`,
  checkpoint: (t) => `✅ Checkpoint: ${t}`,
  test: (t) => `📏 ${t}`,
  aftale: (t) => `📌 ${t}`,
  blokering: (t) => `${MILESTONE_EMOJI.blokering} ${t}`,
};

function goalLines(g: Goal): string[] {
  const lines = [`${PRIORITY_TEXT[g.priority]}: ${g.title}`];
  if (g.metric_key && g.direction && g.target_value != null) lines.push(`Kriterium: ${criterionText(g.metric_key, g.direction, g.target_value, g.target_tolerance, g.unit ?? undefined)}`);
  if (g.status !== 'aktiv') lines.push(`Status: ${g.status}`);
  if (g.note) lines.push(g.note);
  return lines;
}

export function goalCalendarEvents(input: GoalFeedInput, origin: string): CalendarEvent[] {
  const goals = new Map(input.goals.filter((g) => !g.deleted_at && g.status !== 'droppet').map((g) => [g.uuid, g]));
  const milestones = input.showMilestones
    ? input.milestones.filter((m) => !m.deleted_at && (!m.goal_uuid || goals.has(m.goal_uuid)))
    : [];
  const events: CalendarEvent[] = [];
  const base = { startTime: null, durationMin: null, category: 'Mål', state: 'mål' as const };

  for (const m of milestones) {
    const goal = m.goal_uuid ? goals.get(m.goal_uuid) : undefined;
    const lastModified = Math.max(ts(m.updated_at), goal ? ts(goal.updated_at) : 0);
    const lines = [
      ...(m.end_date ? [`${dayLabel(m.date)} – ${dayLabel(m.end_date)}`] : []),
      ...(m.criteria ? [`Kriterie: ${m.criteria}`] : []),
      ...(m.outcome ? [`Udfald: ${m.outcome}`] : []),
      ...(goal ? ['', ...goalLines(goal)] : []),
    ];
    const url = `${origin}/maal${goal ? `/${goal.uuid}` : ''}`;
    events.push({
      ...base,
      uid: milestoneUid(m.uuid),
      summary: MILESTONE_SUMMARY[m.kind](m.title),
      description: [...lines, '', `Åbn i appen: ${url}`].join('\n').trim(),
      date: m.date,
      endDate: m.end_date,
      lastModified,
      sequence: sequenceOf(lastModified),
      url,
    });
  }

  if (input.showGoals)
    for (const g of goals.values()) {
      if (g.kind === 'proces') continue;
      // Løbet står allerede som 🏁 den dag.
      if (milestones.some((m) => m.goal_uuid === g.uuid && m.kind === 'løb' && m.date === g.target_date)) continue;
      const lastModified = ts(g.updated_at);
      const url = `${origin}/maal/${g.uuid}`;
      events.push({
        ...base,
        uid: goalUid(g.uuid),
        summary: `🎯 ${g.title} (${g.priority})`,
        description: [...goalLines(g), '', `Åbn i appen: ${url}`].join('\n'),
        date: g.target_date,
        lastModified,
        sequence: sequenceOf(lastModified),
        url,
      });
    }
  return events;
}
