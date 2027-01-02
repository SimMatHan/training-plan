// Træninger læst fra D1, og løb logget af Claude. Kaldes af MCP-værktøjerne. Alt er pr. atlet.
import { z } from 'zod';
import { IsoDate } from '../../shared/plan.schema';
import type { PainScore, Workout, WorkoutType } from '../../shared/records.schema';
import { listMonitors } from './athletes';
import { weekForDate } from '../../shared/resolve';
import { assignToOccurrences, effectiveSessions, occurrenceKey } from '../../shared/schedule';
import { todayInCopenhagen } from './clock';
import { ConflictError, ValidationError } from './errors';
import { readTable } from './history';
import { findActivePlan, getScheduleOverrides } from './plan';
import { pushChanges } from './sync';

/** Ikke-slettede træninger, ældste først. */
export async function listWorkouts(
  db: D1Database,
  athleteId: number,
  filter: { from?: string; to?: string; type?: WorkoutType; weekNo?: number } = {},
): Promise<Workout[]> {
  // Faste betingelser med parametre; kun dem med en værdi kommer med.
  const conditions: [string, unknown][] = [
    ['date >= ?', filter.from],
    ['date <= ?', filter.to],
    ['type = ?', filter.type],
    ['week_no = ?', filter.weekNo],
  ];
  const used = conditions.filter(([, v]) => v !== undefined);
  const where = ['deleted_at IS NULL', ...used.map(([sql]) => sql)].join(' AND ');
  const rows = (await readTable(db, athleteId, 'workouts', where, ...used.map(([, v]) => v))) as Workout[];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || (a.started_at ?? '').localeCompare(b.started_at ?? ''));
}

export const RunInput = z.object({
  date: IsoDate,
  distanceKm: z.number().positive().max(100),
  durationSec: z.int().min(60).max(24 * 3600),
  avgHr: z.int().min(30).max(250).nullable().default(null),
  rpe: z.number().min(1).max(10).multipleOf(0.5).nullable().default(null),
  note: z.string().trim().max(1000).nullable().default(null),
  /** Smerte under løbet pr. monitor (fx højre knæ), 0–10. */
  pain: z.array(z.object({ monitorId: z.int().min(1), score: z.int().min(0).max(10) })).max(20).default([]),
  /** Planens løbesession (fx "t1"), hvis løbet er en planlagt session. */
  sessionId: z.string().nullable().default(null),
  /** Aktivitetens id i COROS (labelId). Samme id giver aldrig to løb. */
  corosActivityId: z.string().trim().min(1).max(40).nullable().default(null),
});
export type RunInput = z.input<typeof RunInput>;

/**
 * Opretter et løb med source = 'claude'. Er sessionId sat, knyttes det til ugens planlagte
 * løbesession (der ikke må være logget i forvejen); ellers er det et løb uden for planen.
 * Står sessionen flere gange i ugen, bruges forekomsten på løbets ugedag (efter flytninger),
 * ellers den første, der ikke er logget. Gemmes via sync-servicen, så appen henter det ved næste sync.
 */
/** Dagens planlagte løb (efter flytninger), når det ikke er logget. Null, når der er intet eller flere at vælge imellem. */
export async function openRunSession(db: D1Database, athleteId: number, date: string): Promise<string | null> {
  const active = await findActivePlan(db, athleteId);
  if (!active) return null;
  const { plan, startedAt } = active;
  const week = weekForDate(plan, date);
  if (!week) return null;
  const weekday = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
  const logged = assignToOccurrences(
    week,
    await listWorkouts(db, athleteId, { weekNo: week.weekNo, from: week.startDate }),
    (w) => w.planned_session_id,
    (w) => w.planned_day,
  );
  const open = effectiveSessions(week, await getScheduleOverrides(db, athleteId, week.weekNo, startedAt)).filter(
    (s) => s.day === weekday && plan.sessions.find((x) => x.id === s.sessionId)?.kind === 'løb' && !logged.has(occurrenceKey(s.sessionId, s.plannedDay)),
  );
  return open.length === 1 ? open[0].sessionId : null;
}

/** Løbet med denne COROS-aktivitet, hvis det allerede er logget. */
export async function findRunByCorosId(db: D1Database, athleteId: number, corosActivityId: string): Promise<Workout | null> {
  const rows = (await readTable(db, athleteId, 'workouts', 'deleted_at IS NULL AND coros_activity_id = ?', corosActivityId)) as Workout[];
  return rows[0] ?? null;
}

export async function logRun(
  db: D1Database,
  athleteId: number,
  raw: RunInput,
  now = new Date(),
  source: 'claude' | 'app' = 'claude',
): Promise<{ workout: Workout; pain: PainScore[]; existing?: boolean }> {
  const input = RunInput.parse(raw);
  if (input.date > todayInCopenhagen(now)) throw new ValidationError('Datoen ligger i fremtiden');
  if (input.corosActivityId) {
    const existing = await findRunByCorosId(db, athleteId, input.corosActivityId);
    if (existing) return { workout: existing, pain: [], existing: true };
  }
  // Uden en plan (en ny atlet) gemmes løbet som et løb uden for planen.
  const active = await findActivePlan(db, athleteId);
  const week = active && weekForDate(active.plan, input.date);

  let plannedDay: number | null = null;
  if (input.sessionId) {
    if (!active) throw new ValidationError('Der er ingen plan endnu. Log løbet uden sessionId');
    const { plan, startedAt } = active;
    if (!week) throw new ValidationError(`${input.date} ligger uden for planen, så løbet kan ikke knyttes til en session`);
    const session = plan.sessions.find((s) => s.id === input.sessionId);
    if (!session || session.kind !== 'løb') throw new ValidationError(`"${input.sessionId}" er ikke en løbesession i planen`);
    const occurrences = effectiveSessions(week, await getScheduleOverrides(db, athleteId, week.weekNo, startedAt)).filter((s) => s.sessionId === input.sessionId);
    if (!occurrences.length) throw new ValidationError(`${session.name} står ikke i uge ${week.weekNo}`);
    const logged = assignToOccurrences(
      week,
      await listWorkouts(db, athleteId, { weekNo: week.weekNo, from: week.startDate }),
      (w) => w.planned_session_id,
      (w) => w.planned_day,
    );
    const free = occurrences.filter((s) => !logged.has(occurrenceKey(s.sessionId, s.plannedDay)));
    if (!free.length) throw new ConflictError(`${session.name} i uge ${week.weekNo} er allerede logget`);
    const weekday = ((new Date(input.date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    plannedDay = (free.find((s) => s.day === weekday) ?? free[0]).plannedDay;
  }

  const ts = now.toISOString();
  const record: Workout = {
    uuid: crypto.randomUUID(),
    planned_session_id: input.sessionId,
    planned_day: plannedDay,
    plan_version: active?.meta.version ?? null,
    week_no: week?.weekNo ?? null,
    date: input.date,
    started_at: null,
    finished_at: ts,
    type: 'løb',
    rpe: input.rpe,
    note: input.note || null,
    source,
    external_id: null,
    distance_km: input.distanceKm,
    duration_sec: input.durationSec,
    avg_hr: input.avgHr,
    activity: input.sessionId ? null : 'Løb',
    skipped_at: null,
    skip_reason: null,
    layout: null,
    coros_activity_id: input.corosActivityId,
    updated_at: ts,
    deleted_at: null,
  };
  const monitors = new Set((await listMonitors(db, athleteId)).filter((m) => m.active).map((m) => m.id));
  for (const p of input.pain) if (!monitors.has(p.monitorId)) throw new ValidationError(`Ukendt monitor: ${p.monitorId}. Brug hent_profil`);
  const pain: PainScore[] = input.pain.map((p) => ({
    uuid: crypto.randomUUID(),
    monitor_id: p.monitorId,
    workout_uuid: record.uuid,
    date: record.date,
    kind: 'under',
    score: p.score,
    updated_at: ts,
    deleted_at: null,
  }));
  try {
    await pushChanges(db, athleteId, { workouts: [record], pain_scores: pain }, ts, { trusted: true });
  } catch (e) {
    // To samtidige kald med samme aktivitet: det unikke indeks afviser det ene; svar med det andet.
    const existing = input.corosActivityId ? await findRunByCorosId(db, athleteId, input.corosActivityId) : null;
    if (existing) return { workout: existing, pain: [], existing: true };
    throw e;
  }
  return { workout: record, pain };
}
