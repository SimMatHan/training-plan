import { CaretRight, Check } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { routineFromMobility } from '../../../shared/mobilityRoutine';
import type { Plan } from '../../../shared/plan.schema';
import { getSession, weekForDate } from '../../../shared/resolve';
import { routineSeconds } from '../../../shared/yoga';
import { usePlan } from '../../data/plan';
import { startSession, useMobilityToday, type SessionStatus } from '../../data/workouts';
import { withBack } from '../../lib/back';
import { todayIso } from '../../lib/dates';
import { preferPlayer } from '../../lib/mobilityView';
import { illustrationFor } from '../../logic/illustrations';
import { SecondaryButton, SmallButton } from '../../ui/Button';
import { Figure } from '../../ui/Figure';

/** Mobilitetens egen side: øvelserne og knappen til at starte. Virker også uden for planens uger. */
export const MOBILITY_HREF = '/session/mobilitet';

/** Blokkens længde i afspilleren, i hele minutter. */
export function mobilityMinutes(plan: Plan): number | null {
  const routine = routineFromMobility(plan);
  return routine ? Math.round(routineSeconds(routine) / 60) : null;
}

/** "Morgenrunde" eller "Mobilitetsblok" og længden. */
export const mobilityText = (plan: Plan) => {
  const minutes = mobilityMinutes(plan);
  return [plan.mobility?.schedule?.includes('morgen') ? 'Morgenrunde' : 'Mobilitetsblok', minutes && `${minutes} min`].filter(Boolean).join(', ');
};

/** Dagens mobilitet. Den hører til datoen, ikke til en uge, så den kan også tages, før planen begynder og efter den slutter. */
export function useMobility(plan: Plan, back: string) {
  const { active } = usePlan();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const workout = useMobilityToday();
  const status: SessionStatus = !workout ? 'ikke-lavet' : workout.finished_at ? 'lavet' : 'i-gang';

  /** Dagens træning; den oprettes, hvis den ikke findes. */
  const ensure = async () => workout?.uuid ?? (await startSession({ session: getSession(plan, 'mobilitet')!, week: weekForDate(plan, todayIso()), planVersion: active!.meta.version }));

  async function start() {
    if (busy || !active || workout === undefined) return;
    setBusy(true);
    // Åbner altid afspilleren; tjeklisten kan vælges inde i den.
    preferPlayer();
    try {
      navigate(withBack(`/session/${await ensure()}`, back), { replace: location.pathname.startsWith('/session/') });
    } finally {
      setBusy(false);
    }
  }
  return { workout, status, ensure, start, busy: busy || workout === undefined };
}

/** Mobiliteten som én linje under dagens pas. Linjen åbner øvelserne, knappen starter afspilleren. */
export function MobilityRow({ plan, instead = false }: { plan: Plan; /** Gult eller rødt lys: kan tages i stedet for dagens pas. */ instead?: boolean }) {
  const { status, start, busy } = useMobility(plan, '/');
  const minutes = mobilityMinutes(plan);
  const time = minutes ? `${minutes} min` : '';
  const done = status === 'lavet';
  const detail = done ? 'Lavet i dag' : status === 'i-gang' ? 'I gang' : instead ? 'Kan tages i stedet for dagens pas' : mobilityText(plan);
  return (
    <div className="relative flex min-h-[60px] items-center gap-3 rounded-card bg-surface py-2 pr-3 pl-4 transition-transform duration-100 ease-ios has-[a:active]:scale-[.97]">
      {!instead &&
        (done ? <Check size={16} weight="bold" className="shrink-0 text-cat-mobility" aria-hidden="true" /> : <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border-2 border-cat-mobility" />)}
      <span className="min-w-0 flex-1">
        {/* Linket dækker hele linjen; knappen ligger oven på det. */}
        <Link href={withBack(MOBILITY_HREF, '/')} className="inline-flex items-center gap-1 text-headline after:absolute after:inset-0 after:rounded-card">
          <span className="num">{instead ? ['Mobilitet', time].filter(Boolean).join(', ') : 'Mobilitet'}</span>
          <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" aria-hidden="true" />
        </Link>
        <span className="num block text-footnote text-ink-2">{detail}</span>
      </span>
      {!done && (
        <span className="relative shrink-0">
          <SmallButton onClick={() => void start()} disabled={busy} aria-label={`${status === 'i-gang' ? 'Fortsæt' : 'Start'} mobilitet${time && `, ${time}`}`}>
            {status === 'i-gang' ? 'Fortsæt' : 'Start'}
          </SmallButton>
        </span>
      )}
    </div>
  );
}

/** Hviledagens helte-kort: mobilitet som det rolige valg, og hvad der kommer næste gang. */
export function RestCard({ title, next, plan }: { plan: Plan; title: string; /** Det næste pas og linket til dets side. */ next?: { text: string; href: string } }) {
  return (
    <section aria-labelledby="hviledag" className="glass-hero glass-neutral rounded-hero p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="hviledag" className="text-card-title">
            {title}
          </h2>
          {next && (
            <Link href={next.href} className={quietLink}>
              {next.text}
              <CaretRight size={12} weight="bold" className="shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>
        {plan.mobility && <RestFigure plan={plan} />}
      </div>
      {plan.mobility && <RestStart plan={plan} />}
    </section>
  );
}

const quietLink = 'relative inline-flex items-center gap-1 text-secondary text-ink-2 before:absolute before:-inset-x-2 before:-inset-y-3';

function RestFigure({ plan }: { plan: Plan }) {
  const illustration = plan.mobility?.items.map((i) => illustrationFor(i.id, i.name)).find(Boolean);
  return illustration ? <Figure illustration={illustration} label="" className="h-24 w-[120px] shrink-0" /> : null;
}

function RestStart({ plan }: { plan: Plan }) {
  const { status, start, busy } = useMobility(plan, '/');
  const minutes = mobilityMinutes(plan);
  return (
    <>
      <SecondaryButton onClick={() => void start()} disabled={busy} className="mt-3.5">
        {status === 'lavet' ? 'Mobilitet lavet · vis' : status === 'i-gang' ? 'Fortsæt mobilitet' : `Start mobilitet${minutes ? `, ${minutes} min` : ''}`}
      </SecondaryButton>
      {status === 'ikke-lavet' && (
        <p className="mt-3 text-center">
          <Link href={withBack(MOBILITY_HREF, '/')} className={quietLink}>
            Se øvelserne
            <CaretRight size={12} weight="bold" className="shrink-0" aria-hidden="true" />
          </Link>
        </p>
      )}
    </>
  );
}
