import { Check } from '@phosphor-icons/react';
import { routineFromMobility } from '../../../shared/mobilityRoutine';
import type { Plan, Session, Week } from '../../../shared/plan.schema';
import type { Workout } from '../../../shared/records.schema';
import { routineSeconds } from '../../../shared/yoga';
import { preferPlayer } from '../../lib/mobilityView';
import { illustrationFor } from '../../logic/illustrations';
import { SecondaryButton } from '../../ui/Button';
import { Figure } from '../../ui/Figure';
import { useSessionOpener } from '../SessionAction';

/** Blokkens længde i afspilleren, i hele minutter. */
export function mobilityMinutes(plan: Plan): number | null {
  const routine = routineFromMobility(plan);
  return routine ? Math.round(routineSeconds(routine) / 60) : null;
}

interface Props {
  plan: Plan;
  session: Session;
  week: Week;
  workouts: Workout[] | undefined;
}

function useMobility({ session, week, workouts }: Props) {
  const opener = useSessionOpener(session, week, workouts);
  return {
    ...opener,
    // Åbner altid afspilleren; tjeklisten kan vælges inde i den.
    start: () => {
      preferPlayer();
      void opener.open();
    },
  };
}

/** Mobiliteten som én linje under dagens pas. Hele linjen starter afspilleren. */
export function MobilityRow({ instead = false, ...p }: Props & { /** Gult eller rødt lys: kan tages i stedet for dagens pas. */ instead?: boolean }) {
  const { status, start, busy } = useMobility(p);
  const minutes = mobilityMinutes(p.plan);
  const time = minutes ? `${minutes} min` : '';
  const verb = status === 'lavet' ? 'Mobilitet lavet, vis' : status === 'i-gang' ? 'Fortsæt mobilitet' : 'Start mobilitet';
  const round = p.plan.mobility?.schedule?.includes('morgen') ? 'Morgenrunde' : '';
  return (
    <button
      type="button"
      onClick={start}
      disabled={busy || !p.workouts}
      aria-label={`${verb}${time && `, ${time}`}`}
      className={`flex min-h-[52px] w-full items-center gap-3 rounded-card bg-surface px-4 text-left transition-transform duration-100 ease-ios active:scale-[.97] ${instead ? 'py-4' : 'py-2'}`}
    >
      {!instead &&
        (status === 'lavet' ? (
          <Check size={16} weight="bold" className="shrink-0 text-cat-mobility" aria-hidden="true" />
        ) : (
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border-2 border-cat-mobility" />
        ))}
      {instead ? (
        <span className="min-w-0 flex-1">
          <span className="num block text-headline">{['Mobilitet', time].filter(Boolean).join(', ')}</span>
          <span className="block text-footnote text-ink-2">{status === 'lavet' ? 'Lavet i dag' : status === 'i-gang' ? 'I gang' : 'Kan tages i stedet for dagens pas'}</span>
        </span>
      ) : (
        <>
          <span className="text-row">Mobilitet</span>
          <span className="num ml-auto min-w-0 truncate text-secondary text-ink-2">{status === 'lavet' ? 'Lavet i dag' : status === 'i-gang' ? 'Fortsæt' : [round, time].filter(Boolean).join(', ')}</span>
        </>
      )}
    </button>
  );
}

/** Hviledagens helte-kort: mobilitet som det rolige valg, og hvad der kommer næste gang. */
export function RestCard({ title, next, ...p }: Omit<Props, 'session'> & { session: Session | undefined; title: string; next?: string }) {
  return (
    <section aria-labelledby="hviledag" className="glass-hero glass-neutral rounded-hero p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="hviledag" className="text-card-title">
            {title}
          </h2>
          {next && <p className="text-secondary text-ink-2">{next}</p>}
        </div>
        {p.session && <RestFigure plan={p.plan} />}
      </div>
      {p.session && <RestStart {...p} session={p.session} />}
    </section>
  );
}

function RestFigure({ plan }: { plan: Plan }) {
  const illustration = plan.mobility?.items.map((i) => illustrationFor(i.id, i.name)).find(Boolean);
  return illustration ? <Figure illustration={illustration} label="" className="h-24 w-[120px] shrink-0" /> : null;
}

function RestStart(p: Props) {
  const { status, start, busy } = useMobility(p);
  const minutes = mobilityMinutes(p.plan);
  return (
    <SecondaryButton onClick={start} disabled={busy || !p.workouts} className="mt-3.5">
      {status === 'lavet' ? 'Mobilitet lavet · vis' : status === 'i-gang' ? 'Fortsæt mobilitet' : `Start mobilitet${minutes ? `, ${minutes} min` : ''}`}
    </SecondaryButton>
  );
}
