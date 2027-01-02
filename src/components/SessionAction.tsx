import { Check } from '@phosphor-icons/react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import type { PainAssessment } from '../../shared/pain';
import type { Session, Week } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';
import { usePlan } from '../data/plan';
import { startSession, statusOf, type SessionStatus } from '../data/workouts';
import { withBack } from '../lib/back';
import { SmallButton } from '../ui/Button';
import { StatusLight } from '../ui/StatusLight';

/**
 * Status for en planlagt session og en funktion, der starter eller åbner ugens træning.
 * `plannedDay` er planens dag og skelner forekomsterne, når sessionen står flere gange i ugen.
 * `back` er siden, træningen lukker til (ellers I dag); så erstatter den også passets side i historikken.
 */
export function useSessionOpener(session: Session, week: Week, workouts: Workout[] | undefined, plannedDay?: number, back?: string) {
  const { active } = usePlan();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const { status, workout } = statusOf(workouts ?? [], { week, sessionId: session.id, plannedDay });

  async function open() {
    if (busy || !active) return;
    setBusy(true);
    try {
      const uuid = workout?.uuid ?? (await startSession({ session, week, plannedDay, planVersion: active.meta.version }));
      navigate(back ? withBack(`/session/${uuid}`, back) : `/session/${uuid}`, { replace: back !== undefined && location.pathname.startsWith('/session/') });
    } finally {
      setBusy(false);
    }
  }

  return { status, workout, open, busy };
}

export const actionLabel: Record<SessionStatus, string> = { 'ikke-lavet': 'Start', 'i-gang': 'Fortsæt', lavet: 'Vis', 'sprunget-over': 'Vis' };

/** Lille status + knap i en ugerække. */
export function SessionAction({
  session,
  week,
  plannedDay,
  workouts,
  groin,
  highlight = false,
}: {
  session: Session;
  week: Week;
  /** Planens dag for forekomsten. */
  plannedDay: number;
  /** undefined mens ugens træninger indlæses — så vises ingen knap, så en lavet session ikke ligner "Start". */
  workouts: Workout[] | undefined;
  /** Det værste trafiklys pr. træning (alle monitors). */
  groin?: Map<string, PainAssessment>;
  /** Dagens session: Start står som primærknap, så den ikke drukner mellem ugens andre. */
  highlight?: boolean;
}) {
  const { status, workout, open, busy } = useSessionOpener(session, week, workouts, plannedDay);
  if (!workouts) return <div className="min-h-11 min-w-16" />;
  if (status === 'sprunget-over') return null;
  const light = workout && groin?.get(workout.uuid)?.light;

  return (
    <div className="flex shrink-0 items-center gap-2">
      {status === 'lavet' && (
        <span className="flex flex-col items-end gap-0.5">
          <span className="inline-flex items-center gap-1 text-secondary font-medium">
            <Check size={14} weight="bold" className="text-status-green" aria-hidden="true" /> Lavet
          </span>
          {light && <StatusLight light={light} />}
        </span>
      )}
      <SmallButton variant={highlight && status !== 'lavet' ? 'primary' : 'secondary'} onClick={() => void open()} disabled={busy} aria-label={`${actionLabel[status]} ${session.name}`}>
        {actionLabel[status]}
      </SmallButton>
    </div>
  );
}
