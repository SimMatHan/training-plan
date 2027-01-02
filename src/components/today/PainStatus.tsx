// Smerten på I dag. Grøn (og afventer) er én rolig linje; gul og rød er sidens største kort. Farve, ord og handling kommer
// fra shared/painRules.ts, og kortet siger, hvilket pas scoren hører til, men gætter aldrig på årsagen.
import { useState } from 'react';
import { Link } from 'wouter';
import { assessPain, morningTrendFor, type PainAssessment } from '../../../shared/pain';
import { ACTION, thresholdsOf, type PainLight } from '../../../shared/painRules';
import type { ProgressData } from '../../../shared/progress';
import { sessionTitle } from '../../lib/sessions';
import { currentAssessment, isAlert, recentMornings, redByStreak } from '../../logic/today';
import { Sheet } from '../../ui/Sheet';
import { LIGHT_TEXT, StatusDot } from '../../ui/StatusLight';
import { dayName, PainCard } from '../dashboard/Dashboard';

type Monitor = ProgressData['monitors'][number];

export interface MonitorStatus {
  monitor: Monitor;
  now: PainAssessment | undefined;
  rising: boolean;
}

/** Hver aktiv monitors lys lige nu. */
export const monitorStatuses = (data: ProgressData): MonitorStatus[] =>
  data.monitors
    .filter((m) => m.active)
    .map((monitor) => ({ monitor, now: currentAssessment(assessPain(data.workouts, data.painScores, monitor)), rising: morningTrendFor(data.painScores, monitor.id, data.today).rising }));

const RISING = 'Morgenscoren er stigende den seneste uge.';

/** "Venstre lyske: grøn · Fortsæt og progressér". Et tryk viser scorerne bag. */
export function PainLine({ status: { monitor, now, rising }, data }: { status: MonitorStatus; data: ProgressData }) {
  const [open, setOpen] = useState(false);
  const say: Partial<Record<PainLight, string>> = { grøn: ACTION.grøn, afventer: 'Morgenscoren mangler', ukendt: 'Score under træning mangler' };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full flex-wrap items-center gap-x-2.5 rounded-card bg-surface px-3.5 py-2.5 text-left transition-transform duration-100 ease-ios active:scale-[.97]"
      >
        {now && <StatusDot light={now.light} />}
        <span className="text-secondary font-semibold">
          {monitor.label}
          {now && (now.light === 'afventer' ? ': afventer' : `: ${LIGHT_TEXT[now.light].toLowerCase()}`)}
        </span>
        <span className="ml-auto text-secondary text-ink-2">{now ? say[now.light] : 'Ingen score endnu'}</span>
        {rising && <span className="w-full pt-1 text-footnote font-medium">{RISING}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Smerte">
        <PainCard data={data} />
      </Sheet>
    </>
  );
}

/** Gult eller rødt lys: score, dag og handling, og vejen til det pas, scoren hører til. */
export function PainAlert({ status: { monitor, now, rising }, data }: { status: MonitorStatus; data: ProgressData }) {
  if (!now || !isAlert(now.light)) return null;
  const red = now.light === 'rød';
  const workout = data.workouts.find((w) => w.uuid === now.workoutUuid);
  const session = now.plannedSessionId ? data.plan?.sessions.find((s) => s.id === now.plannedSessionId) : undefined;
  const title = session ? sessionTitle(session) : (workout?.activity ?? 'Træningen');
  const scores = [now.during != null && `${now.during} af 10 under træningen`, now.morning != null && `${now.morning} af 10 morgenen efter`].filter(Boolean).join(' og ');
  return (
    <section
      aria-labelledby={`smerte-${monitor.id}`}
      className={`flex flex-col gap-3 rounded-hero px-4 pt-[18px] pb-4 ${red ? 'bg-pain-red text-on-brand' : 'bg-status-yellow text-on-status-yellow'}`}
    >
      <div>
        <p className="text-secondary font-semibold">{monitor.label}</p>
        <h2 id={`smerte-${monitor.id}`} className="mt-0.5 text-card-title">
          {LIGHT_TEXT[now.light]}: {ACTION[now.light].toLowerCase()}
        </h2>
      </div>
      <p className="num text-body">
        {title} {dayName(now.date, data.today)}: {scores}.{redByStreak(now, thresholdsOf(monitor)) && ' Det er gult to sessioner i træk.'}
        {rising && ` ${RISING}`}
      </p>
      <Link
        href={`/session/${now.workoutUuid}`}
        className={`flex min-h-[50px] items-center justify-center rounded-full px-4 text-center text-headline transition-transform duration-100 ease-ios active:scale-[.97] ${red ? 'bg-on-brand text-pain-red focus-visible:outline-on-brand' : 'bg-on-status-yellow text-on-brand focus-visible:outline-on-status-yellow'}`}
      >
        Se, hvad der gav ømheden
      </Link>
    </section>
  );
}

const CHIP: Partial<Record<PainLight, string>> = { grøn: 'bg-status-green text-on-status-green', gul: 'bg-status-yellow text-on-status-yellow', rød: 'bg-status-red text-on-status-red' };

/** De seneste fem morgenscorer, ældste først. Et tryk viser resten. */
export function RecentMornings({ monitor, data, named }: { monitor: Monitor; data: ProgressData; /** Flere monitors: skriv hvilken. */ named: boolean }) {
  const [open, setOpen] = useState(false);
  const mornings = recentMornings(data.painScores, monitor.id, thresholdsOf(monitor));
  if (!mornings.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center justify-between gap-3 rounded-card bg-surface p-4 text-left transition-transform duration-100 ease-ios active:scale-[.97]">
        <span className="min-w-0">
          <span className="block text-headline">Seneste morgener</span>
          <span className="block text-footnote text-ink-2">{named ? `${monitor.label}, 0 til 10` : 'Score 0 til 10'}</span>
        </span>
        <span className="flex shrink-0 items-center gap-[5px]">
          {mornings.map((m) => (
            <span key={m.date} className={`num grid size-[26px] place-items-center rounded-full text-footnote font-bold ${CHIP[m.light]}`}>
              {m.score}
              <span className="sr-only"> {m.light},</span>
            </span>
          ))}
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Smerte">
        <PainCard data={data} />
      </Sheet>
    </>
  );
}
