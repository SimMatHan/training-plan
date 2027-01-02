import { useEffect } from 'react';
import { useLocation, useRoute, useSearch } from 'wouter';
import { usePlan } from '../data/plan';
import { statusOf, useWeekWorkouts } from '../data/workouts';
import { backFrom, withBack } from '../lib/back';
import { sessionOfWeek } from '../logic/weeks';
import { MobilitySessionPage } from './MobilitySessionPage';
import { PlannedSession } from './PlannedSession';
import { SessionPage } from './SessionPage';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /session/<træningens uuid> åbner logningen; /session/<sessionId>?uge=<n> er et link fra kalenderen
 * (med &dag=<planens dag>, når sessionen står flere gange i ugen). Der oprettes ikke en træning bare ved at åbne linket.
 */
export function SessionRoute() {
  const [, params] = useRoute('/session/:id');
  return params && UUID.test(params.id) ? <SessionPage /> : <SessionLink sessionId={params?.id} />;
}

/** Kalenderlink eller en række på Plan: træningen, hvis den er startet eller lavet, ellers passets egen side. */
function SessionLink({ sessionId }: { sessionId: string | undefined }) {
  const search = new URLSearchParams(useSearch());
  const weekNo = Number(search.get('uge')) || undefined;
  const plannedDay = Number(search.get('dag')) || undefined;
  const [, navigate] = useLocation();
  const { active, loading } = usePlan();
  const pass = active && sessionOfWeek(active.plan, weekNo, sessionId, plannedDay);
  const workouts = useWeekWorkouts(pass?.week);
  const { status, workout } = pass && workouts ? statusOf(workouts, { week: pass.week, sessionId: pass.session.id, plannedDay: pass.scheduled.day }) : {};
  const started = workout && status !== 'sprunget-over' ? workout.uuid : undefined;
  const back = search.get('tilbage');
  // Mobiliteten tages pr. dag og har sin egen side, også når den ikke står i ugen.
  const mobility = !pass && sessionId === 'mobilitet' && !!active?.plan.mobility;

  useEffect(() => {
    if (loading && !active) return;
    if (started) navigate(back ? withBack(`/session/${started}`, back) : `/session/${started}`, { replace: true });
    else if (!pass && !mobility) navigate(weekNo ? `/uge?uge=${weekNo}` : '/uge', { replace: true });
  }, [started, pass, mobility, weekNo, loading, active, navigate, back]);

  if (active && mobility) return <MobilitySessionPage plan={active.plan} back={backFrom(search, { href: '/', label: 'I dag' })} />;
  if (!active || !pass || !workouts || started) return null;
  return <PlannedSession plan={active.plan} {...pass} workouts={workouts} back={backFrom(search, { href: `/uge?uge=${pass.week.weekNo}`, label: 'Plan' })} />;
}
