import type { Plan, Week } from '../../../shared/plan.schema';
import { getSession } from '../../../shared/resolve';
import { effectiveSessions } from '../../../shared/schedule';
import { useWeekOverrides } from '../../data/schedule';
import { statusOf, useWeekWorkouts } from '../../data/workouts';
import { SessionOptionsSheet } from '../SessionOptionsSheet';

/** Flyt eller spring over for et planlagt pas, slået op i ugen. Bruges fra rækkens menu på Plan og fra passets egen side. */
export function PlannedOptions({ plan, week, sessionId, plannedDay, onClose }: { plan: Plan; week: Week; sessionId: string; plannedDay: number; onClose: () => void }) {
  const workouts = useWeekWorkouts(week);
  const overrides = useWeekOverrides(week.weekNo);
  const session = getSession(plan, sessionId);
  const sessions = effectiveSessions(week, overrides ?? []);
  const scheduled = sessions.find((s) => s.sessionId === sessionId && s.plannedDay === plannedDay);
  if (!workouts || !overrides || !session || !scheduled) return null;
  const { status, workout } = statusOf(workouts, { week, sessionId, plannedDay });
  return (
    <SessionOptionsSheet
      open
      onClose={onClose}
      week={week}
      scheduled={scheduled}
      session={session}
      skipped={status === 'sprunget-over' ? workout : undefined}
      taken={sessions.filter((x) => x.sessionId === sessionId && x.plannedDay !== plannedDay).map((x) => x.day)}
    />
  );
}
