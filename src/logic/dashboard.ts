// Udvalget bag kortene på I dag: næste løb eller mål, og den seneste træning. Rene funktioner; gætter aldrig.
import { activityFor, type CorosActivity } from '../../shared/coros';
import type { ProgressData } from '../../shared/progress';
import { daysBetween } from '../../shared/progress';
import type { Workout } from '../../shared/records.schema';

export interface NextEvent {
  date: string;
  title: string;
  daysLeft: number;
  /** Hvor datoen kommer fra: målet, milepælen eller planens løbsdato. */
  from: 'mål' | 'milepæl' | 'plan';
  href: string;
}

/**
 * De kommende løb og mål, nærmeste først: aktive mål (ikke procesmål), milepæle af typen løb og planens løbsdato. Står
 * samme dag flere steder, vises den én gang, og målets navn går forud for milepælens og planens.
 */
export function upcomingEvents(data: Pick<ProgressData, 'goals' | 'milestones' | 'plan' | 'today'>): NextEvent[] {
  const { today, plan } = data;
  const all: Omit<NextEvent, 'daysLeft'>[] = [
    ...data.goals.filter((g) => !g.deleted_at && g.status === 'aktiv' && g.kind !== 'proces').map((g) => ({ date: g.target_date, title: g.title, from: 'mål' as const, href: `/maal/${g.uuid}` })),
    ...data.milestones.filter((m) => !m.deleted_at && m.kind === 'løb').map((m) => ({ date: m.date, title: m.title, from: 'milepæl' as const, href: m.goal_uuid ? `/maal/${m.goal_uuid}` : '/maal' })),
    ...(plan?.raceDate ? [{ date: plan.raceDate, title: 'Løbsdag', from: 'plan' as const, href: '/uge' }] : []),
  ];
  const seen = new Set<string>();
  const unique = all.filter((e) => {
    if (e.date < today) return false;
    // To mål samme dag er begge rigtige; kun milepæl og plan viger for noget, der allerede står der.
    if (e.from !== 'mål' && seen.has(e.date)) return false;
    seen.add(e.date);
    return true;
  });
  return unique.sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ ...e, daysLeft: daysBetween(today, e.date) }));
}

export interface LatestTraining {
  date: string;
  /** Træningen i loggen, hvis den er logget. */
  workout: Workout | null;
  /** Målingen fra uret, hvis den findes. */
  activity: CorosActivity | null;
}

const time = (s: string | null) => s ?? '';

/** Den nyeste afsluttede træning (ikke mobilitet) i loggen eller fra uret, med den anden del, når de hører sammen. */
export function latestTraining(workouts: readonly Workout[], activities: readonly CorosActivity[]): LatestTraining | null {
  const done = workouts
    .filter((w) => !w.deleted_at && !w.skipped_at && w.finished_at && w.type !== 'mobilitet')
    .sort((a, b) => b.date.localeCompare(a.date) || time(b.started_at ?? b.finished_at).localeCompare(time(a.started_at ?? a.finished_at)));
  const workout = done[0];
  const activity = [...activities].sort((a, b) => b.date.localeCompare(a.date) || time(b.startedAt).localeCompare(time(a.startedAt)))[0];
  if (activity && (!workout || activity.date > workout.date)) return { date: activity.date, workout: done.find((w) => w.uuid === activity.workoutUuid) ?? null, activity };
  return workout ? { date: workout.date, workout, activity: activityFor(workout, activities) } : null;
}
