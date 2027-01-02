import { DotsThree } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'wouter';
import type { NumRange, Plan, Session, Week } from '../../shared/plan.schema';
import type { Workout } from '../../shared/records.schema';
import { dateOfDay, formatRange, getSession } from '../../shared/resolve';
import { effectiveSessions, type EffectiveSession } from '../../shared/schedule';
import { useWorstLights } from '../data/health';
import { useWeekOverrides } from '../data/schedule';
import { statusOf, useWeekWorkouts } from '../data/workouts';
import { formatShort, todayIso, weekday, WEEKDAYS_SHORT } from '../lib/dates';
import { plannedKm, sessionDetail, sessionTitle } from '../lib/sessions';
import { sessionCategory } from '../logic/category';
import { formatDecimal } from '../logic/numbers';
import { formatDuration } from '../logic/pace';
import { dayState } from '../logic/progress';
import { IconTile } from '../ui/IconTile';
import { InsetList, InsetRow, RowText } from '../ui/InsetList';
import { StatusLight } from '../ui/StatusLight';
import { SessionAction } from './SessionAction';
import { SessionOptionsSheet } from './SessionOptionsSheet';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Dagen i en ugerække. Med `href` er den et link til dagens overblik. */
function Day({ date, today, href }: { date: string; today: boolean; href?: string }) {
  const content = (
    <>
      <span className={`text-secondary min-[360px]:block ${today ? 'font-semibold text-ink' : 'text-ink-2'}`}>{today ? 'I dag' : cap(WEEKDAYS_SHORT[weekday(date)])}</span>
      <span className={`num text-footnote text-ink-2 min-[360px]:block ${href ? 'underline decoration-separator underline-offset-2' : ''}`}>{formatShort(date)}</span>
    </>
  );
  if (!href) return <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap min-[360px]:block min-[360px]:w-12">{content}</span>;
  return (
    <Link href={href} aria-label={`Se dagen ${formatShort(date)}`} className="-my-2 flex shrink-0 items-baseline gap-1.5 py-2 whitespace-nowrap min-[360px]:block min-[360px]:w-12">
      {content}
    </Link>
  );
}

const kmText = (km: number) => `${formatDecimal(Math.round(km * 100) / 100)} km`;

/** Løbets kilometer: "5 km" før løbet, "5,25 km af 5 km" efter. Null uden distance. */
function RunKm({ planned, run, done, muted }: { planned: NumRange | null; run: number | null; done: boolean; muted: boolean }) {
  const plan = planned && formatRange(planned, ' km');
  const strong = `font-semibold ${muted ? '' : 'text-ink'}`;
  if (run != null)
    return (
      // Egen linje: "5,25 km af 5 km" og koden er for langt til én på en telefon.
      <span className="block">
        <span className={strong}>{kmText(run)}</span>
        {plan && ` af ${plan}`}
      </span>
    );
  // Afsluttet uden distance: tallet er planens, ikke det, der blev løbet.
  return done ? <>{plan} planlagt</> : <span className={strong}>{plan}</span>;
}

/**
 * Ugens sessioner med status, på deres faktiske dag (efter evt. flytning). Trafiklyset pr.
 * session står som prik + tekst. Aktiviteter uden for planen (padel o.l.) står nederst.
 */
export function WeekSessions({ plan, week, today = todayIso() }: { plan: Plan; week: Week; today?: string }) {
  const workouts = useWeekWorkouts(week);
  const overrides = useWeekOverrides(week.weekNo);
  const groin = useWorstLights();
  const [options, setOptions] = useState<{ scheduled: EffectiveSession; session: Session; skipped?: Workout; taken: number[] } | null>(null);
  const sessions = effectiveSessions(week, overrides ?? []);
  const extras = (workouts ?? []).filter((w) => !w.planned_session_id).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <>
      <InsetList label="Ugens sessioner">
        {sessions.map((s) => {
          const session = getSession(plan, s.sessionId)!;
          const date = dateOfDay(week, s.day);
          const state = dayState(date, today);
          const { status, workout } = workouts ? statusOf(workouts, { week, sessionId: s.sessionId, plannedDay: s.plannedDay }, today) : { status: undefined, workout: undefined };
          const missed = state === 'past' && !s.optional && status === 'ikke-lavet';
          const skipped = status === 'sprunget-over';
          const light = workout && groin.get(workout.uuid)?.light;
          const notes = [
            skipped && `Sprunget over${workout?.skip_reason ? ` · ${workout.skip_reason}` : ''}`,
            missed && 'Misset',
            s.moved && `Flyttet fra ${WEEKDAYS_SHORT[s.plannedDay]}`,
            status === 'i-gang' && 'I gang',
            !skipped && sessionDetail(s, session, { km: false }),
          ].filter(Boolean);
          const planned = plannedKm(s, session);
          const run = session.kind === 'løb' || session.kind === 'cardio' ? (workout?.distance_km ?? null) : null;
          const showKm = !skipped && (run != null || planned != null);
          return (
            <InsetRow key={`${s.sessionId}-${s.plannedDay}`} current={state === 'today'} chevron={false} className="gap-2.5">
              {/* Under 360 px (lille iPhone) står dagen over titlen, så navnet får plads. */}
              <span className="flex min-w-0 flex-1 flex-col min-[360px]:flex-row min-[360px]:items-center min-[360px]:gap-2.5">
                <Day date={date} today={state === 'today'} href={`/dag/${date}?tilbage=${encodeURIComponent(`/uge?uge=${week.weekNo}`)}`} />
                <RowText
                  muted={missed || skipped}
                  title={sessionTitle(session)}
                  detail={
                    <>
                      {showKm && <RunKm planned={planned} run={run} done={status === 'lavet'} muted={missed} />}
                      {showKm && run == null && notes.length > 0 && ' · '}
                      {notes.join(' · ')}
                      {light && (
                        <span className="mt-0.5 block">
                          <StatusLight light={light} label="Lysken" />
                        </span>
                      )}
                    </>
                  }
                />
              </span>
              {(status === 'ikke-lavet' || skipped) && (
                <button
                  type="button"
                  onClick={() =>
                    setOptions({
                      scheduled: s,
                      session,
                      skipped: skipped ? workout : undefined,
                      taken: sessions.filter((x) => x.sessionId === s.sessionId && x.plannedDay !== s.plannedDay).map((x) => x.day),
                    })
                  }
                  aria-label={`Muligheder for ${sessionTitle(session)}`}
                  className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-150 hover:bg-fill"
                >
                  <DotsThree size={24} weight="bold" aria-hidden="true" />
                </button>
              )}
              <SessionAction session={session} week={week} plannedDay={s.plannedDay} workouts={workouts} highlight={state === 'today'} />
            </InsetRow>
          );
        })}
      </InsetList>

      {extras.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 px-1 text-headline">Andre aktiviteter</h3>
          <InsetList>
            {extras.map((w) => {
              const light = groin.get(w.uuid)?.light;
              return (
                <InsetRow key={w.uuid} href={`/session/${w.uuid}`} className="gap-2.5">
                  <Day date={w.date} today={w.date === today} />
                  <IconTile category={sessionCategory({ kind: 'cardio', colorKey: 'run' })} />
                  <RowText title={w.activity ?? 'Anden aktivitet'} detail={
                      <>
                        {w.type === 'løb' && w.distance_km != null && <span className="font-semibold text-ink">{kmText(w.distance_km)}</span>}
                        {w.type === 'løb' && w.distance_km != null && ' · '}
                        {w.duration_sec ? formatDuration(w.duration_sec) : w.finished_at ? 'Lavet' : 'I gang'}
                      </>
                    }
                  />
                  {light && <StatusLight light={light} />}
                </InsetRow>
              );
            })}
          </InsetList>
        </>
      )}

      {options && (
        <SessionOptionsSheet
          open
          onClose={() => setOptions(null)}
          week={week}
          scheduled={options.scheduled}
          session={options.session}
          skipped={options.skipped}
          taken={options.taken}
        />
      )}
    </>
  );
}
