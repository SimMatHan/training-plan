// Fremgang i Mål: km pr. uge mod planen, de øvelser man følger, og vægten. Vises også uden mål; "Sæt mål" åbner
// formularen med metrikken valgt. Tal og datoer kommer altid fra brugeren.
import { Barbell, Path, Scales } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { ChartsData } from '../../shared/charts';
import { activityKind, type CorosActivity } from '../../shared/coros';
import { dayLabel } from '../../shared/goals';
import { formatMetric, getMetric } from '../../shared/metrics';
import { MAX_FOLLOWED, type ExerciseProgress, type ProgressionData, type SetText, type TrackedGoal } from '../../shared/fremgang';
import { MEASURE_UNIT } from '../../shared/strength';
import { logCorosActivity } from '../data/coros';
import { useRemote } from '../data/goals';
import { usePlan } from '../data/plan';
import { useSyncState } from '../data/sync';
import { useRunDays } from '../data/runDays';
import { athleteApi } from '../lib/api';
import { formatDecimal } from '../logic/numbers';
import { PrimaryButton, SmallButton, textLink } from '../ui/Button';
import { ErrorText, Muted } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { Spark } from '../ui/MiniCharts';
import { StateLabel, WeightButton } from './GoalBits';
import { DashCard, Stat } from './dashboard/DashCard';
import { KmChart, WeightChart } from './GoalCharts';

const signed = (n: number, digits = 1) => {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${formatDecimal(Math.abs(r))}`;
};
const goalNew = (metric: string) => `/maal/ny?metrik=${encodeURIComponent(metric)}`;

/** Målet for tallet: hvor langt der er igen, og om det går som det skal. Uden mål: et link til at sætte ét. */
function GoalLine({ goal, metric, label, readOnly, query }: { goal: TrackedGoal | null; metric: string; label: string; readOnly: boolean; query: string }) {
  if (!goal)
    return readOnly ? null : (
      <Link href={goalNew(metric)} className={textLink} aria-label={label}>
        Sæt mål
      </Link>
    );
  const c = goal.progress.criterion;
  return (
    <Link href={`/maal/${goal.uuid}${query}`} className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] bg-surface-2 px-3 py-2 transition-colors hover:bg-fill">
      <span className="num min-w-0 text-footnote">
        <span className="font-semibold">Mål: {c?.text ?? goal.title}</span>
        <span className="text-ink-2">
          {' '}
          senest {dayLabel(goal.targetDate)}
          {goal.progress.latest && c ? `, nu ${formatMetric(c.metricKey, goal.progress.latest.value)}` : ''}
        </span>
      </span>
      <StateLabel progress={goal.progress} />
    </Link>
  );
}

function KmCard({ charts, own, readOnly, query, slug }: Props) {
  const { km } = charts.progression;
  const { thisWeek: w, lastWeek, nextWeek, peak } = km;
  const any = km.weeks.some((x) => (x.actual ?? 0) > 0 || x.planned != null);
  const ran = w?.actual ?? 0;
  return (
    <DashCard title="Km pr. uge" icon={Path} href={`/maal/graf/km${query}`} className="lg:col-span-2">
      {any ? (
        <>
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2">
            <Stat label="Denne uge" value={formatDecimal(ran)} unit={w?.planned != null ? `af ${formatDecimal(w.planned)} km` : 'km'} />
            <Stat label="Sidste uge" value={formatDecimal(lastWeek?.actual ?? 0)} unit={lastWeek?.planned != null ? `af ${formatDecimal(lastWeek.planned)} km` : 'km'} />
            {km.avg != null && <Stat label="Snit, 4 uger" value={formatDecimal(km.avg)} unit={km.avgBefore != null ? `km (${signed(km.avg - km.avgBefore)})` : 'km'} />}
          </div>
          <KmChart weeks={km.weeks} today={charts.today} compact height={132} target={km.goal?.target} />
          <p className="num mt-1 text-footnote text-ink-2">
            Rød er løbet, grå er planlagt, og den stiplede streg er forrige uge + 10 %.
            {nextWeek?.planned != null && ` Næste uge: ${formatDecimal(nextWeek.planned)} km.`}
            {peak && peak.monday !== nextWeek?.monday && ` Planen topper i uge ${peak.isoWeek} med ${formatDecimal(peak.planned)} km.`}
          </p>
        </>
      ) : (
        <Muted>Ingen løb logget, og planen har ingen km endnu.</Muted>
      )}
      {own && <MissingRuns slug={slug} />}
      <div className="mt-3">
        <GoalLine goal={km.goal} metric="km_uge" label="Sæt mål for km pr. uge" readOnly={readOnly} query={query} />
      </div>
    </DashCard>
  );
}

/** Løb, der kun ligger på uret, tæller ikke med i km. Kun dage uden et logget løb, så intet kommer med to gange. */
function MissingRuns({ slug }: { slug: string }) {
  const activities = useRemote<CorosActivity[]>(slug, '/coros/activities');
  const logged = useRunDays();
  const synced = useSyncState().lastSyncAt != null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Først når loggen er hentet: ellers ligner et løb, der er logget i hånden, et løb der mangler.
  if (!logged || !synced) return null;
  const missing = (activities.value ?? []).filter((a) => activityKind(a.sportType) === 'løb' && !a.workoutUuid && a.distanceM && !logged.has(a.date));
  if (!missing.length) return null;
  const km = missing.reduce((sum, a) => sum + a.distanceM! / 1000, 0);
  return (
    <div className="mt-3 rounded-[10px] bg-surface-2 p-3">
      <p className="num text-footnote">
        {missing.length === 1 ? `Et løb på uret (${dayLabel(missing[0].date, false)}) er` : `${missing.length} løb på uret er`} ikke i loggen og tæller ikke med: {formatDecimal(Math.round(km * 10) / 10)} km.
      </p>
      <SmallButton
        className="mt-2"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(undefined);
          try {
            for (const a of missing) await logCorosActivity(slug, a.id);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            activities.reload();
            setBusy(false);
          }
        }}
      >
        {busy ? 'Føjer til …' : missing.length === 1 ? 'Føj til loggen' : `Føj ${missing.length} løb til loggen`}
      </SmallButton>
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}

const setText = (s: SetText) => (s.kg != null ? `${formatDecimal(s.kg)} kg × ${s.reps ?? '–'}` : s.reps != null ? `${s.reps} reps` : s.seconds != null ? `${s.seconds} sek` : '–');

/** Metrikken et mål for øvelsen sættes på: vægt, reps eller sekunder efter hvordan den logges. */
const goalMetric = (e: ExerciseProgress) => `${e.change?.measure === 'tid' || (!e.change && e.latest?.seconds != null) ? 'max_sek' : e.change?.measure === 'reps' || (e.latest && e.latest.kg == null) ? 'max_reps' : 'topsaet_kg'}:${e.exerciseId}`;

function ExerciseRow({ e, readOnly, query }: { e: ExerciseProgress; readOnly: boolean; query: string }) {
  const c = e.change;
  return (
    <li className="border-t-[0.5px] border-separator py-3 first:border-t-0 first:pt-0 last:pb-0">
      <Link href={`/historik/oevelse/${e.exerciseId}${query}`} className="-mx-2 flex items-center gap-3 rounded-[10px] px-2 py-1 transition-colors hover:bg-hover active:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block text-row">{e.name}</span>
          <span className="num block text-footnote text-ink-2">
            {c ? `${setText(c.first)} → ${setText(c.last)}` : e.latest ? `${setText(e.latest)}, ${dayLabel(e.latest.date, false)} (logget én gang)` : 'Ikke logget endnu'}
          </span>
        </span>
        {c && (
          <>
            <span className="w-14 shrink-0">
              <Spark height={30} color="var(--brand-red)" points={c.values.map((value, i) => ({ date: String(i), value }))} label={`${e.name}: ${c.values.length} gange, fra ${formatDecimal(c.values[0])} til ${formatDecimal(c.values.at(-1)!)} ${MEASURE_UNIT[c.measure]}`} />
            </span>
            <span className="num w-14 shrink-0 text-right text-headline">{signed(c.pct * 100, 0)} %</span>
          </>
        )}
      </Link>
      <div className={e.goal ? 'mt-1.5' : 'flex items-center justify-between gap-3'}>
        <span className="num text-footnote text-ink-2">
          {c && `${e.times} gange siden ${dayLabel(c.since, false)}`}
          {c?.variant && ` · ${c.variant}`}
        </span>
        <GoalLine goal={e.goal} metric={goalMetric(e)} label={`Sæt mål for ${e.name}`} readOnly={readOnly} query={query} />
      </div>
    </li>
  );
}

function StrengthCard({ charts, own, readOnly, query }: Props) {
  const { exercises, chosen } = charts.progression;
  const [open, setOpen] = useState(false);
  return (
    <DashCard title="Styrke" icon={Barbell} href={`/maal/graf/styrke${query}`}>
      {exercises.length ? (
        <>
          <ul>
            {exercises.map((e) => (
              <ExerciseRow key={e.exerciseId} e={e} readOnly={readOnly} query={query} />
            ))}
          </ul>
          <p className="mt-3 text-footnote text-ink-2">
            Første mod seneste gang. Procenten er beregnet 1RM for vægtøvelser, så både flere kilo og flere reps tæller.
            {!chosen && ' Viser de øvelser, der er logget flest gange.'}
          </p>
        </>
      ) : (
        <Muted>Fremgangen vises, når en øvelse i planen er logget mindst to gange.</Muted>
      )}
      {own && !readOnly && (
        <>
          <SmallButton className="mt-3" onClick={() => setOpen(true)}>
            Vælg øvelser
          </SmallButton>
          {open && <ExercisePickerSheet current={exercises.map((e) => e.exerciseId)} chosen={chosen} onClose={() => setOpen(false)} />}
        </>
      )}
    </DashCard>
  );
}

function ExercisePickerSheet({ current, chosen, onClose }: { current: string[]; chosen: boolean; onClose: () => void }) {
  const { slug, active, profile, refresh } = usePlan();
  const plan = active?.plan.exercises ?? [];
  // En fulgt øvelse, der er gået ud af planen, kan stadig fravælges.
  const gone = (profile?.followedExercises ?? []).filter((id) => !plan.some((e) => e.id === id)).map((id) => ({ id, name: id }));
  // Intet rørt endnu: følg det viste, også hvis data først kommer, mens arket er åbent.
  const [touched, setPicked] = useState<string[]>();
  const picked = touched ?? current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const full = picked.length >= MAX_FOLLOWED;
  const save = async (ids: string[]) => {
    setBusy(true);
    setError(undefined);
    try {
      await athleteApi(slug, '/profile', { method: 'PATCH', json: { followedExercises: ids } });
      await refresh();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title="Følg øvelser">
      <p className="num mb-3 text-secondary text-ink-2">
        Vælg op til {MAX_FOLLOWED}. {picked.length} valgt.
      </p>
      <ul className="mb-4">
        {[...plan, ...gone].map((e) => {
          const on = picked.includes(e.id);
          return (
            <li key={e.id} className="border-t-[0.5px] border-separator first:border-t-0">
              <label className={`flex min-h-11 items-center gap-3 py-2 text-body ${!on && full ? 'opacity-40' : ''}`}>
                <input type="checkbox" className="size-5 shrink-0 accent-[var(--brand-red)]" checked={on} disabled={!on && full} onChange={() => setPicked(on ? picked.filter((x) => x !== e.id) : [...picked, e.id])} />
                {e.name}
              </label>
            </li>
          );
        })}
      </ul>
      <ErrorText className="mb-3">{error}</ErrorText>
      <div className="sticky bottom-0 bg-surface pt-2 pb-2 after:absolute after:inset-x-0 after:top-full after:h-16 after:bg-surface">
        <PrimaryButton disabled={busy || !picked.length} onClick={() => void save(picked)}>
          {busy ? 'Gemmer …' : 'Gem'}
        </PrimaryButton>
        {chosen && (
          <SmallButton className="mt-2 w-full" disabled={busy} onClick={() => void save([])}>
            Vis de mest loggede i stedet
          </SmallButton>
        )}
      </div>
    </Sheet>
  );
}

function WeightCard({ charts, own, readOnly, query }: Props) {
  const { latest, change, goal, body } = charts.progression.weight;
  return (
    <DashCard title="Vægt" icon={Scales} href={`/maal/graf/vaegt${query}`} note={latest ? dayLabel(latest.date, false) : undefined}>
      {latest ? (
        <>
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2">
            <Stat label="7-dages snit" value={formatDecimal(Math.round(latest.value * 10) / 10)} unit="kg" />
            {change && <Stat label={`Siden ${dayLabel(change.since, false)}`} value={signed(change.kg)} unit="kg" />}
          </div>
          {!!body?.length && (
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2">
              {body.map((b) => (
                <Stat key={b.key} label={getMetric(b.key)!.name} value={formatDecimal(b.value)} unit={`${getMetric(b.key)!.unit}${b.change != null ? ` (${signed(b.change)})` : ''}`} />
              ))}
            </div>
          )}
          <WeightChart charts={charts} compact />
        </>
      ) : (
        <Muted>Ingen vejninger endnu. Kurven begynder med den første.</Muted>
      )}
      {own && !readOnly && (
        <div className="mt-3">
          <WeightButton />
        </div>
      )}
      <div className="mt-3">
        <GoalLine goal={goal} metric="kropsvaegt_kg" label="Sæt mål for vægt" readOnly={readOnly} query={query} />
      </div>
    </DashCard>
  );
}

interface Props {
  charts: ChartsData & { progression: ProgressionData };
  slug: string;
  own: boolean;
  readOnly: boolean;
  query: string;
}

export function ProgressionCards(props: Props): ReactNode {
  return (
    <section aria-label="Fremgang" className="mb-10 grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-4">
      <KmCard {...props} />
      <StrengthCard {...props} />
      <WeightCard {...props} />
    </section>
  );
}
