import { useState } from 'react';
import type { Plan, ScheduledSession, Session, Week } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';
import { dateOfDay } from '../../shared/resolve';
import { effectiveSessions } from '../../shared/schedule';
import { AREA_SHORT, routineSeconds } from '../../shared/yoga';
import { CoachNotes } from '../components/CoachNotes';
import { MobilityContent } from '../components/MobilityContent';
import { PlannedOptions } from '../components/plan/PlannedOptions';
import { PainRuleNote, RunPlan } from '../components/RunPlan';
import { useSessionOpener } from '../components/SessionAction';
import { RoutineList } from '../components/RoutineList';
import { SessionOutline } from '../components/SessionOverview';
import { useCoachNotes } from '../data/notes';
import { useUsesCoros } from '../data/plan';
import { useWeekOverrides } from '../data/schedule';
import { useDayTone } from '../data/today';
import type { Back } from '../lib/back';
import { formatLong, todayIso } from '../lib/dates';
import { sessionTitle } from '../lib/sessions';
import { toneOfKind } from '../logic/today';
import { Ambient } from '../ui/Ambient';
import { PrimaryButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { Screen } from '../ui/Screen';

/** Et planlagt pas, der ikke er begyndt: hvad det går ud på, og knapperne til at begynde, flytte eller springe det over. */
export function PlannedSession({ plan, week, scheduled, session, workouts, back }: { plan: Plan; week: Week; scheduled: ScheduledSession; session: Session; workouts: Workout[]; back: Back }) {
  const { status, workout, open, busy } = useSessionOpener(session, week, workouts, scheduled.day, back.href);
  const overrides = useWeekOverrides(week.weekNo);
  const notes = useCoachNotes(week.weekNo).filter((n) => n.session_id === session.id);
  const usesCoros = useUsesCoros();
  const tone = useDayTone();
  const [options, setOptions] = useState(false);
  const day = effectiveSessions(week, overrides ?? []).find((s) => s.sessionId === session.id && s.plannedDay === scheduled.day)?.day ?? scheduled.day;
  const date = dateOfDay(week, day);
  const skipped = status === 'sprunget-over';
  const run = session.kind === 'løb' || session.kind === 'cardio' ? session : undefined;
  const yoga = session.kind === 'mobilitet' && session.yoga;

  return (
    <Screen
      title={sessionTitle(session)}
      subtitle={`${date === todayIso() ? 'I dag' : formatLong(date).replace(/^./, (c) => c.toUpperCase())} · uge ${week.weekNo}`}
      back={back}
      tabbar={false}
      accessory={
        <button type="button" onClick={() => setOptions(true)} className="glass-float min-h-11 rounded-full px-[18px] text-secondary font-semibold transition-transform duration-100 ease-ios active:scale-[.97]">
          {skipped ? 'Ret' : 'Flyt'}
        </button>
      }
    >
      {/* Passets egen farve, medmindre smerten gør siden grå. */}
      {tone !== 'pain' && <Ambient own tone={toneOfKind(session.kind)} />}
      <div className="flex flex-col gap-3">
        {skipped && (
          <Card>
            <p className="text-headline">Sprunget over</p>
            <p className="text-secondary text-ink-2">{[workout?.skip_reason, workout?.note].filter(Boolean).join(' · ') || 'Ingen årsag angivet.'}</p>
          </Card>
        )}
        <CoachNotes notes={notes} plan={plan} showSession={false} className="" />
        {run ? (
          <>
            <RunPlan session={run} scheduled={scheduled} />
            {run.kind === 'løb' && <PainRuleNote />}
          </>
        ) : yoga ? (
          <>
            <p className="num text-secondary text-ink-2">
              {[`${Math.round(routineSeconds(yoga) / 60)} min`, `${yoga.poses.length} stillinger`, yoga.areas.length > 0 && `fokus på ${yoga.areas.map((a) => AREA_SHORT[a]).join(', ')}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <RoutineList routine={yoga} />
          </>
        ) : session.kind === 'mobilitet' ? (
          <MobilityContent plan={plan} />
        ) : (
          <SessionOutline bare plan={plan} session={session} weekNo={week.weekNo} />
        )}
      </div>
      {!skipped && (
        <div className="sticky bottom-[max(18px,calc(var(--safe-bottom)-10px))] z-10 mt-3">
          <PrimaryButton onClick={() => void open()} disabled={busy}>
            {run ? (run.kind === 'løb' ? 'Log løbet' : `Log ${sessionTitle(run).toLowerCase()}`) : yoga ? 'Start yoga' : session.kind === 'mobilitet' ? 'Start mobilitet' : 'Start session'}
          </PrimaryButton>
        </div>
      )}
      {run?.kind === 'løb' && !skipped && usesCoros && <p className="mt-3 text-center text-footnote text-ink-2">Distance, tid og puls hentes fra uret</p>}
      {options && <PlannedOptions plan={plan} week={week} sessionId={session.id} plannedDay={scheduled.day} onClose={() => setOptions(false)} />}
    </Screen>
  );
}
