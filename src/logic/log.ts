import { watchRunsFor, type CorosActivity } from '../../shared/coros';
import { daysBetween } from '../../shared/progress';
import type { Workout } from '../../shared/records.schema';
import { formatShort, weekday, WEEKDAYS } from '../lib/dates';

/** Hvor langt tilbage et løb fra uret tilbydes. Ældre løb kan stadig føjes til fra dagens side. */
export const WATCH_DAYS = 7;

/** Løb fra uret den seneste uge, som ikke er logget, nyeste først. Samme regler som i løbeloggen (watchRunsFor). */
export function unloggedRuns(workouts: readonly Workout[], activities: readonly CorosActivity[], today: string): CorosActivity[] {
  const runs = workouts.filter((w) => w.type === 'løb' && !w.deleted_at && !w.skipped_at);
  const dates = [...new Set(activities.map((a) => a.date))].filter((d) => d <= today && daysBetween(d, today) < WATCH_DAYS);
  return dates
    .sort((a, b) => b.localeCompare(a))
    // Et løb, der er i gang i loggen den dag, henter selv tallene, når det åbnes.
    .filter((date) => !runs.some((w) => w.date === date && !w.finished_at))
    .flatMap((date) => watchRunsFor({ uuid: '', date, distance_km: null, coros_activity_id: null }, runs, activities));
}

/** "i dag", "i går", "i lørdags" (inden for en uge) eller "7. okt.". */
export function dayText(date: string, today: string): string {
  const days = daysBetween(date, today);
  return days === 0 ? 'i dag' : days === 1 ? 'i går' : days > 1 && days < 7 ? `i ${WEEKDAYS[weekday(date)]}s` : formatShort(date);
}

/** "i dag", "i går", "for 8 dage siden". */
export const agoText = (date: string, today: string) => {
  const days = daysBetween(date, today);
  return days <= 0 ? 'i dag' : days === 1 ? 'i går' : `for ${days} dage siden`;
};

export interface LastPain {
  date: string;
  score: number;
}

/** Den seneste score for en monitor; på samme dag går morgenen efter forud for den under træningen dagen før. */
export function lastPain(scores: readonly { monitor_id: number; date: string; kind: string; score: number; deleted_at: string | null; updated_at: string }[], monitorId: number): LastPain | undefined {
  return scores
    .filter((s) => s.monitor_id === monitorId && !s.deleted_at)
    .sort((a, b) => a.date.localeCompare(b.date) || a.updated_at.localeCompare(b.updated_at))
    .at(-1);
}

/** Slagsen for en aktivitet uden for planen: løb tæller i km, mobilitet som en mobilitetsdag, resten er kondition. */
export function activityType(name: string): 'løb' | 'mobilitet' | 'cardio' {
  const n = name.trim().toLowerCase();
  return n === 'løb' || n === 'mobilitet' ? n : 'cardio';
}
