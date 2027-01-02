import { CaretDown } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useRoute, useSearch } from 'wouter';
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { ExerciseKind } from '../../shared/plan.schema';
import { getExercise, getSession } from '../../shared/resolve';
import { useViewedAthlete } from '../components/AthletePicker';
import { ExerciseIllustration } from '../components/ExerciseIllustration';
import { useExerciseHistory } from '../data/history';
import { usePlan, type ActivePlan } from '../data/plan';
import { useRemote } from '../data/remote';
import { formatDayMonth, todayIso } from '../lib/dates';
import { bestSetText, summarizeSets } from '../logic/lastTime';
import { formatDecimal } from '../logic/numbers';
import { backFrom } from '../lib/back';
import { sessionTitle } from '../lib/sessions';
import { bestE1rm, bestReps, repsAtTop, totalSeconds } from '../../shared/strength';
import { HeroNumber } from '../ui/HeroNumber';
import { textLink } from '../ui/Button';
import { Card, InsetList } from '../ui/InsetList';
import { LineChart } from '../ui/LineChart';
import { Columns, Muted, Screen } from '../ui/Screen';
import { Segmented } from '../ui/Segmented';
import { PlanStatus } from './PlanStatus';
import { ReadOnlyNote } from './ProposalPage';

type Metric = 'top' | 'reps' | 'styrke' | 'volumen' | 'bedste' | 'alt' | 'laengste';

type E = ExerciseHistoryEntry;
interface Series {
  unit: string;
  label: string;
  value: (e: E) => number | null;
  /** Forklaring under grafen. */
  note?: string;
}

/** Hvad grafen kan vise pr. øvelsestype. Den første er standard. */
const METRICS: Record<ExerciseKind, { value: Metric; label: string; series: Series }[]> = {
  weight_reps: [
    {
      value: 'styrke',
      label: 'Styrke',
      series: {
        unit: 'kg',
        label: 'Beregnet 1RM',
        value: (e) => bestE1rm(e.sets),
        note: 'Beregnet 1RM samler vægt og reps i ét tal: det bedste sæt, vægt × (1 + reps / 30). Det stiger både med flere kilo og med flere reps på samme vægt.',
      },
    },
    { value: 'top', label: 'Vægt', series: { unit: 'kg', label: 'Topvægt', value: (e) => e.topWeight } },
    {
      value: 'reps',
      label: 'Reps',
      series: { unit: 'reps', label: 'Reps ved topvægt', value: repsAtTop, note: 'Flest reps i et sæt med dagens tungeste vægt.' },
    },
    { value: 'volumen', label: 'Volumen', series: { unit: 'kg', label: 'Volumen (vægt × reps)', value: (e) => e.volumeKg } },
  ],
  bodyweight_reps: [
    { value: 'bedste', label: 'Bedste sæt', series: { unit: 'reps', label: 'Reps i bedste sæt', value: (e) => bestReps(e.sets) } },
    { value: 'alt', label: 'I alt', series: { unit: 'reps', label: 'Reps i alt', value: (e) => e.totalReps } },
  ],
  time: [
    { value: 'laengste', label: 'Længste sæt', series: { unit: 'sek', label: 'Længste sæt', value: (e) => e.maxSeconds } },
    { value: 'alt', label: 'I alt', series: { unit: 'sek', label: 'Sekunder i alt', value: (e) => totalSeconds(e.sets) } },
  ],
};
const PERIODS = [
  { months: 1, label: '1 måned' },
  { months: 3, label: '3 måneder' },
  { months: 6, label: '6 måneder' },
  { months: 0, label: 'Alt' },
] as const;

const monthsBack = (iso: string, months: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
};

/** Siden for én øvelse. På brede skærme viser Historik det samme ved siden af listen (`panel`). */
export function ExerciseHistoryPage() {
  const [, params] = useRoute('/historik/oevelse/:id');
  return <ExerciseHistoryView exerciseId={params?.id ?? ''} />;
}

/** Bliver jeg stærkere? Bedste resultat som heltetal, grafen og alle gange. */
export function ExerciseHistoryView({ exerciseId, panel = false }: { exerciseId: string; panel?: boolean }) {
  const { active: ownPlan } = usePlan();
  const search = new URLSearchParams(useSearch());
  // ?atlet=<slug>: trænervisning, hentet fra serveren.
  const viewed = useViewedAthlete(search.get('atlet'));
  const local = useExerciseHistory(exerciseId);
  const remote = useRemote<ExerciseHistoryEntry[]>(viewed.slug, viewed.own ? null : `/history/exercises/${encodeURIComponent(exerciseId)}`);
  const remotePlan = useRemote<ActivePlan | null>(viewed.slug, viewed.own ? null : '/plan/active');
  const [metric, setMetric] = useState<Metric>();
  const [months, setMonths] = useState<number>(3);
  /** Træningen, der er valgt på kurven eller i listen. Uden valg: den bedste. */
  const [picked, setPicked] = useState<string>();
  const history = viewed.own ? local : remote.data;
  const active = viewed.own ? ownPlan : (remotePlan.data ?? undefined);
  if (!active && viewed.own) return <PlanStatus title="Historik" />;
  if (!viewed.own && (remote.error || remotePlan.error)) return <PlanStatus title="Historik" />;

  const exercise = active && getExercise(active.plan, exerciseId);
  const name = exercise?.name ?? exerciseId;
  const kind = exercise?.kind ?? 'weight_reps';
  const from = months ? monthsBack(todayIso(), months) : '';
  const chronological = [...(history ?? [])].reverse();
  const inPeriod = chronological.filter((e) => e.date >= from);

  // Vægtøvelser: topvægt, reps ved topvægt, beregnet 1RM eller volumen. Kropsvægt: reps. Tid: sekunder.
  const toPoints = (list: E[], of: Series) => list.map((e) => ({ key: e.workoutUuid, date: e.date, value: of.value(e), tip: bestSetText(e.sets, kind) })).filter((p): p is { key: string; date: string; value: number; tip: string } => p.value != null);
  const options = METRICS[kind];
  const chosen = options.find((o) => o.value === metric) ?? options.find((o) => toPoints(chronological, o.series).length > 0) ?? options[0];
  const series = chosen.series;
  const points = toPoints(inPeriod, series);
  const all = toPoints(chronological, series);
  const top = (list: typeof all) => list.reduce<(typeof all)[number] | undefined>((best, x) => (!best || x.value >= best.value ? x : best), undefined);
  const best = top(all);
  const shown = all.find((x) => x.key === picked) ?? top(points) ?? best;
  const change = points.length > 1 ? points.at(-1)!.value - points[0].value : undefined;
  const back = { href: viewed.own ? '/historik' : `/historik?atlet=${viewed.slug}`, label: 'Historik' };

  const period = (
    <label className="glass-float relative inline-flex min-h-11 items-center rounded-full">
      <span className="sr-only">Periode</span>
      <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className="min-h-11 appearance-none rounded-full bg-transparent pr-9 pl-[18px] text-secondary font-semibold text-ink">
        {PERIODS.map((p) => (
          <option key={p.months} value={p.months}>
            {p.label}
          </option>
        ))}
      </select>
      <CaretDown size={14} weight="bold" className="pointer-events-none absolute right-3.5 text-ink-2" aria-hidden="true" />
    </label>
  );

  const status = history === undefined ? <Muted>Henter …</Muted> : history.length === 0 ? <Muted>Ingen logninger endnu.</Muted> : null;
  const signed = change && `${change > 0 ? '+' : '−'}${formatDecimal(Math.round(Math.abs(change) * 10) / 10)} ${series.unit}`;
  const chart = (
    <div className="flex flex-col gap-3">
      {shown && (
        // Et kort navn giver figuren plads op ved siden af sig, som i designet.
        <div className={`flex items-end justify-between gap-3 ${!panel && name.length <= 12 ? '-mt-8' : ''}`}>
          <HeroNumber className="min-w-0" label={`${shown.value === best?.value ? 'Bedste resultat, ' : ''}${formatDayMonth(shown.date)}`} value={formatDecimal(shown.value)} unit={series.unit} />
          <ExerciseIllustration id={exerciseId} name={name} size="lg" />
        </div>
      )}

      <Card>
        {points.length > 0 ? (
          <>
            <h2 className="num text-[20px] leading-[26px] font-bold">
              {points.length < 2 ? series.label : signed ? `${signed} siden ${formatDayMonth(points[0].date)}` : `Uændret siden ${formatDayMonth(points[0].date)}`}
            </h2>
            <p className="mb-2 text-footnote text-ink-2">{points.length < 2 ? 'Kurven begynder med næste gang.' : `${series.label}. Træk langs kurven.`}</p>
            <LineChart key={`${chosen.value}-${months}`} label={series.label} unit={series.unit} points={points} selected={points.findIndex((x) => x.key === shown?.key)} onSelect={(i) => setPicked(points[i].key)} />
          </>
        ) : (
          <Muted>{all.length ? 'Ingen logninger i perioden.' : kind === 'weight_reps' ? 'Ingen vægt logget endnu.' : 'Intet logget endnu.'}</Muted>
        )}
        <Segmented className="mt-4" label="Vis" value={chosen.value} onChange={setMetric} options={options.map(({ value, label }) => ({ value, label }))} />
        {series.note && points.length > 0 && <p className="mt-3 text-footnote text-ink-2">{series.note}</p>}
      </Card>
    </div>
  );
  const sessions = (
    <section aria-labelledby="alle-gange" className="mt-5 mb-10 lg:mt-0">
      <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
        <h2 id="alle-gange" className="text-title">
          Alle gange
        </h2>
        <span className="num text-secondary text-ink-2">{history?.length}</span>
      </div>
      <InsetList>
        {history?.map((e) => {
          const session = e.sessionId && active ? getSession(active.plan, e.sessionId) : undefined;
          const v = series.value(e);
          const on = e.workoutUuid === shown?.key;
          const where = [e.weekNo && `Uge ${e.weekNo}`, session && sessionTitle(session), e.rpe != null && `RPE ${formatDecimal(e.rpe)}`].filter(Boolean).join(' · ');
          return (
            <li key={e.workoutUuid} className="px-4">
              {/* Et tryk vælger dagen på kurven; træningen åbnes fra den valgte række. */}
              <button type="button" aria-expanded={on} onClick={() => setPicked(e.workoutUuid)} className="flex min-h-14 w-full flex-wrap items-center gap-x-2 py-2 text-left">
                <span className={`flex-1 text-row whitespace-nowrap ${on ? 'font-bold' : 'font-normal'}`}>{formatDayMonth(e.date)}</span>
                <span className="num text-secondary text-ink-2">{bestSetText(e.sets, kind)}</span>
                <span className="num ml-auto min-w-[4.5rem] text-right text-headline">{v != null ? `${formatDecimal(v)} ${series.unit}` : '–'}</span>
              </button>
              {on && (
                <div className="num animate-fade pb-3 text-secondary text-ink-2">
                  <p>
                    {e.variant && `${e.variant}: `}
                    {summarizeSets(e.sets, kind)}
                  </p>
                  {where && <p>{where}</p>}
                  {e.note && <p>“{e.note}”</p>}
                  {viewed.own && (
                    <Link href={`/session/${e.workoutUuid}?tilbage=${encodeURIComponent(panel ? `/historik?oevelse=${exerciseId}` : `/historik/oevelse/${exerciseId}`)}`} className={`${textLink} mt-1`}>
                      Åbn træningen
                    </Link>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </InsetList>
    </section>
  );

  if (panel)
    return (
      <>
        <div className="mb-4 flex min-h-11 items-center justify-between gap-3 px-1">
          <h2 className="text-title">{name}</h2>
          {history?.length ? period : null}
        </div>
        {status ?? (
          <>
            {chart}
            {sessions}
          </>
        )}
      </>
    );
  return (
    <Screen wide title={name} back={backFrom(search, back)} accessory={history?.length ? period : undefined}>
      {!viewed.own && <ReadOnlyNote name={viewed.name} />}
      {status ?? <Columns main={chart} aside={sessions} asideLabel="Alle gange" />}
    </Screen>
  );
}
