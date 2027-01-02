// Plan-siden: ugerne under hinanden med deres pas, og teksten på hver række. Dagene kommer fra logic/calendar.ts.
import type { NumRange, Plan, Session, Week } from '../../shared/plan.schema';
import { dateOfDay, formatRange, getSession, weekForDate } from '../../shared/resolve';
import { routineSeconds } from '../../shared/yoga';
import { plannedKm, sessionDetail } from '../lib/sessions';
import { WEEKDAYS_SHORT } from '../lib/dates';
import type { DayEntry } from './calendar';
import { formatDecimal } from './numbers';
import { durationOf } from './summary';

export interface PlanWeek {
  week: Week;
  /** Ugens pas i datoorden: planens og det, der er logget uden for planen. */
  rows: DayEntry[];
  /** Pas i planen ud over de valgfrie, og hvor mange af dem der er lavet. */
  done: number;
  planned: number;
}

/** Ugen, siden åbner på: den, der er i gang, ellers planens første eller sidste. */
export const currentWeekNo = (plan: Plan, today: string) => weekForDate(plan, today)?.weekNo ?? (today < plan.startDate ? plan.weeks[0].weekNo : plan.weeks.at(-1)!.weekNo);

/** Planens uger med deres rækker. Et pas hører til sin uge i planen, også når det er lavet dagen efter den. */
export function planWeeks(plan: Plan, entries: ReadonlyMap<string, DayEntry[]>): PlanWeek[] {
  const all = [...entries.values()].flat();
  return plan.weeks.map((week) => {
    const end = dateOfDay(week, 7);
    // Mobilitet fra afspilleren er ikke et pas; aktiviteter uden for planen er.
    const rows = all
      .filter((e) => (e.weekNo ? e.weekNo === week.weekNo : e.date >= week.startDate && e.date <= end && !e.workout?.planned_session_id))
      .sort((a, b) => a.date.localeCompare(b.date));
    const own = rows.filter((e) => e.weekNo && !e.optional);
    return { week, rows, done: own.filter((e) => e.state === 'lavet').length, planned: own.length };
  });
}

const km = (n: number) => `${formatDecimal(Math.round(n * 100) / 100)} km`;
/** Midten af et interval, rundet til hele 5 minutter. */
const minutes = (r: NumRange) => `${Math.round((r.min + r.max) / 2 / 5) * 5} min`;
/** "Overkrop, arme og core. Let benarbejde med vilje." → "Overkrop, arme og core" */
const firstSentence = (s: string | undefined) => s?.split(/\.\s|\.$/)[0];

/** Tallet til højre: det, der blev lavet, ellers det, planen siger. Undefined, når ingen af dem har et tal. */
export function rowValue(e: DayEntry, week: Week | undefined): string | undefined {
  const w = e.state === 'lavet' ? e.workout : undefined;
  if (w?.type === 'løb' && w.distance_km != null) return km(w.distance_km);
  const ms = w && (w.duration_sec ? w.duration_sec * 1000 : durationOf(w, 0));
  if (ms) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  const s = e.session;
  if (!s) return undefined;
  const scheduled = week?.sessions.find((x) => x.sessionId === s.id && x.day === e.plannedDay);
  if (s.kind === 'løb' || s.kind === 'cardio') {
    const planned = scheduled && plannedKm(scheduled, s);
    return planned ? formatRange(planned, ' km') : scheduled?.targetMin ? formatRange(scheduled.targetMin, ' min') : s.totalApprox;
  }
  if (s.kind === 'mobilitet' && s.yoga) return `${Math.round(routineSeconds(s.yoga) / 60)} min`;
  return s.durationMin && minutes(s.durationMin);
}

/** Linjen under navnet: først det, der er sket eller ændret, så hvad passet går ud på. */
export function rowDetail(e: DayEntry, week: Week | undefined, today: string): string {
  const skipped = e.state === 'sprunget-over';
  const status = [
    e.date === today && 'I dag',
    skipped && `Sprunget over${e.workout?.skip_reason ? ` (${e.workout.skip_reason.toLowerCase()})` : ''}`,
    e.state === 'misset' && 'Misset',
    e.state === 'i-gang' && 'I gang',
    e.movedFrom && `Flyttet fra ${WEEKDAYS_SHORT[e.movedFrom]}`,
  ];
  const told = status.filter(Boolean);
  const scheduled = week?.sessions.find((x) => x.sessionId === e.session?.id && x.day === e.plannedDay);
  const about = !skipped && e.session && scheduled && describe(e.session, sessionDetail(scheduled, e.session, { km: false }), !!plannedKm(scheduled, e.session), told.length > 0);
  return [...told, about].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase());
}

function describe(session: Session, detail: string, hasKm: boolean, told: boolean): string | undefined {
  // Styrkens beskrivelse viger, når der er noget vigtigere at sige; løbets hovedsæt gør ikke.
  if (session.kind === 'styrke') return detail || (told ? undefined : firstSentence(session.intro));
  if (session.kind === 'mobilitet') return session.yoga ? `${session.yoga.poses.length} stillinger` : detail;
  // Et roligt løb har kilometerne til højre; så siger farten mere end ingenting.
  return [detail, hasKm && session.targetPace && session.targetPace.length <= 16 && session.targetPace].filter(Boolean).join(' · ');
}

export const sessionOfWeek = (plan: Plan, weekNo: number | undefined, sessionId: string | undefined, day?: number) => {
  const week = plan.weeks.find((w) => w.weekNo === weekNo);
  const scheduled = week?.sessions.find((s) => s.sessionId === sessionId && (!day || s.day === day));
  const session = sessionId ? getSession(plan, sessionId) : undefined;
  return week && scheduled && session ? { week, scheduled, session } : undefined;
};
