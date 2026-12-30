import { CaretDown } from '@phosphor-icons/react';
import { useState } from 'react';
import { useRoute, useSearch } from 'wouter';
import type { ExerciseHistoryEntry } from '../../shared/history';
import type { ExerciseKind } from '../../shared/plan.schema';
import { getExercise, getSession } from '../../shared/resolve';
import { useViewedAthlete } from '../components/AthletePicker';
import { ExerciseIllustration } from '../components/ExerciseIllustration';
import { useExerciseHistory } from '../data/history';
import { usePlan, type ActivePlan } from '../data/plan';
import { useRemote } from '../data/remote';
import { formatShort, todayIso } from '../lib/dates';
import { summarizeSets } from '../logic/lastTime';
import { formatDecimal } from '../logic/numbers';
import { bestE1rm, bestReps, repsAtTop, totalSeconds } from '../../shared/strength';
import { HeroNumber } from '../ui/HeroNumber';
import { Card, Group, InsetList, InsetRow, RowText, RowValue } from '../ui/InsetList';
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
    { value: 'top', label: 'Vægt', series: { unit: 'kg', label: 'Topvægt', value: (e) => e.topWeight } },
    {
      value: 'reps',
      label: 'Reps',
      series: { unit: 'reps', label: 'Reps ved topvægt', value: repsAtTop, note: 'Flest reps i et sæt med dagens tungeste vægt.' },
    },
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
  { months: 1, label: '1 md' },
  { months: 3, label: '3 mdr' },
  { months: 6, label: '6 mdr' },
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
  // ?atlet=<slug>: trænervisning, hentet fra serveren.
  const viewed = useViewedAthlete(new URLSearchParams(useSearch()).get('atlet'));
  const local = useExerciseHistory(exerciseId);
  const remote = useRemote<ExerciseHistoryEntry[]>(viewed.slug, viewed.own ? null : `/history/exercises/${encodeURIComponent(exerciseId)}`);
  const remotePlan = useRemote<ActivePlan | null>(viewed.slug, viewed.own ? null : '/plan/active');
  const [metric, setMetric] = useState<Metric>();
  const [months, setMonths] = useState<number>(3);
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
  const options = METRICS[kind];
  const chosen = options.find((o) => o.value === metric) ?? options[0];
  const series = chosen.series;
  const toPoints = (list: E[]) => list.map((e) => ({ key: e.workoutUuid, date: e.date, value: series.value(e) })).filter((p): p is { key: string; date: string; value: number } => p.value != null);
  const points = toPoints(inPeriod);
  const all = toPoints(chronological);
  const best = all.length ? Math.max(...all.map((p) => p.value)) : undefined;
  const change = points.length ? points.at(-1)!.value - points[0].value : undefined;
  const back = { href: viewed.own ? '/historik' : `/historik?atlet=${viewed.slug}`, label: 'Historik' };

  const period = (
    <label className="relative inline-flex min-h-11 items-center">
      <span className="sr-only">Periode</span>
      <select
        value={months}
        onChange={(e) => setMonths(Number(e.target.value))}
        className="min-h-9 appearance-none rounded-full bg-fill transition-colors duration-150 hover:bg-fill-strong pr-8 pl-3.5 text-secondary font-semibold text-ink"
      >
        {PERIODS.map((p) => (
          <option key={p.months} value={p.months}>
            {p.label}
          </option>
        ))}
      </select>
      <CaretDown size={14} weight="bold" className="pointer-events-none absolute right-3 text-ink-2" aria-hidden="true" />
    </label>
  );

  const status = history === undefined ? <Muted>Henter …</Muted> : history.length === 0 ? <Muted>Ingen logninger endnu.</Muted> : null;
  const chart = (
    <>
      <Segmented className="mb-5" label="Vis" value={chosen.value} onChange={setMetric} options={options.map(({ value, label }) => ({ value, label }))} />
      {best != null && (
        <div className="mb-4 flex items-start justify-between gap-3 px-1">
          <HeroNumber className="min-w-0" label="Bedste resultat" value={formatDecimal(best)} unit={series.unit} />
          <ExerciseIllustration id={exerciseId} name={name} />
        </div>
      )}

      <Card className="mb-10">
        {points.length > 0 ? (
          <LineChart key={`${chosen.value}-${months}`} label={series.label} unit={series.unit} points={points} />
        ) : (
          <Muted>{all.length ? 'Ingen logninger i perioden.' : kind === 'weight_reps' ? 'Ingen vægt logget endnu.' : 'Intet logget endnu.'}</Muted>
        )}
        {series.note && points.length > 0 && <p className="mt-2 text-footnote text-ink-2">{series.note}</p>}
        {points.length > 0 && (
          <dl className="mt-4 grid grid-cols-3 gap-3 border-t-[0.5px] border-separator pt-3">
            <Stat label="Start" value={formatDecimal(points[0].value)} unit={series.unit} />
            <Stat label="Stigning" value={`${change! > 0 ? '+' : change! < 0 ? '−' : ''}${formatDecimal(Math.abs(change!))}`} unit={series.unit} accent={change! > 0} />
            <Stat label="Pas" value={String(inPeriod.length)} />
          </dl>
        )}
      </Card>

    </>
  );
  const sessions = (
    <Group title="Alle gange">
      <InsetList>
        {history?.map((e) => {
          const session = e.sessionId && active ? getSession(active.plan, e.sessionId) : undefined;
          const v = series.value(e);
          return (
            <InsetRow key={e.workoutUuid} href={viewed.own ? `/session/${e.workoutUuid}` : undefined}>
              <RowText
                title={formatShort(e.date)}
                detail={
                  <>
                    {e.variant && `${e.variant}: `}
                    {summarizeSets(e.sets, kind)}
                    {e.rpe != null && `, RPE ${formatDecimal(e.rpe)}`}
                    {e.note && <span className="block">“{e.note}”</span>}
                  </>
                }
              />
              <RowValue primary={v != null ? `${formatDecimal(v)} ${series.unit}` : '–'} secondary={[e.weekNo && `Uge ${e.weekNo}`, session?.name].filter(Boolean).join(' · ')} />
            </InsetRow>
          );
        })}
      </InsetList>
    </Group>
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
    <Screen wide title={name} back={back} accessory={history?.length ? period : undefined}>
      {!viewed.own && <ReadOnlyNote name={viewed.name} />}
      {status ?? <Columns main={chart} aside={sessions} asideLabel="Alle gange" />}
    </Screen>
  );
}

function Stat({ label, value, unit, accent = false }: { label: string; value: string; unit?: string; accent?: boolean }) {
  return (
    <div>
      <dt className="text-footnote text-ink-2">{label}</dt>
      <dd className={`num text-title ${accent ? 'text-brand-red' : ''}`}>
        {value}
        {unit && <span className="ml-1 text-secondary font-semibold">{unit}</span>}
      </dd>
    </div>
  );
}
