// Dagens farve til baggrunden (src/ui/Ambient.tsx): dagens første pas, eller gråt ved gul eller rød smerte.
import { getSession, weekForDate } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { todayIso, weekday } from '../lib/dates';
import { currentAssessment, dayTone, type Tone } from '../logic/today';
import { usePainAssessments } from './health';
import { useMonitors, usePlan } from './plan';
import { useWeekOverrides } from './schedule';

export function useDayTone(): Tone {
  const plan = usePlan().active?.plan;
  const today = todayIso();
  const week = plan && weekForDate(plan, today);
  const overrides = useWeekOverrides(week?.weekNo);
  const monitors = useMonitors();
  const assessments = usePainAssessments();
  const kinds = plan && week ? effectiveSessions(week, overrides ?? []).flatMap((s) => (s.day === weekday(today) ? (getSession(plan, s.sessionId)?.kind ?? []) : [])) : [];
  return dayTone(
    kinds,
    monitors.map((m) => currentAssessment(assessments.filter((a) => a.monitorId === m.id).sort((a, b) => a.date.localeCompare(b.date)))?.light),
  );
}
